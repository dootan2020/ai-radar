"""Offline coverage for the dated claude-opus lane: Claude checks and scores its own writing with another model."""

import json
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
import tempfile
import unittest

from phong_bao.cycle import _lanes_available, cycle
from phong_bao.newsroom import FixtureArticles
from phong_bao.registry import load_registry, providers, unexpired
from phong_bao.runner import FixtureRunner
from radar.newsroom_decisions import desk_summary
from tests.test_phong_bao_writer import EXAMPLE, PROSE, SID

FIXTURES = Path(__file__).parent / "fixtures" / "phong-bao"
EXPIRY = datetime(2026, 12, 10, 9, 2, tzinfo=timezone.utc)
BEFORE_EXPIRY = datetime(2026, 12, 5, 10, tzinfo=timezone.utc)
CLAUDE_ONLY = "codex : CẠN\ngemini : CẠN\nclaude : đã dùng 5 giờ 0% · tuần 49%"
AT_RESERVE = "codex : CẠN\ngemini : CẠN\nclaude : đã dùng 5 giờ 0% · tuần 81% · CHẠM DỰ TRỮ ĐIỀU PHỐI (ngưỡng 80%)"
WAIVER_END = datetime(2026, 12, 9, 11, tzinfo=timezone.utc)
AFTER_WAIVER = datetime(2026, 12, 9, 12, tzinfo=timezone.utc)


def fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def model(provider):
    return provider["argv"][provider["argv"].index("--model") + 1]


class RecordingRunner(FixtureRunner):
    def __init__(self, responses):
        super().__init__(responses)
        self.calls = []

    def run(self, desk, rows, provider, instruction):
        self.calls.append((desk, provider["id"], model(provider)))
        return super().run(desk, rows, provider, instruction)


class ClaudeOpusLaneTests(unittest.TestCase):
    def setUp(self):
        self.registry = load_registry()
        self.tools = unexpired(self.registry, BEFORE_EXPIRY)
        self.discovery = {**fixture("discovery.json"), "key_names": ["CLAUDE_CODE_OAUTH_TOKEN"], "fuel": CLAUDE_ONLY}

    def lanes(self, capability, desk, **options):
        return [tool["id"] for tool in providers(capability, self.tools, self.discovery, desk=desk, **options)
                if tool.get("runner") == "batch-cli"]

    def test_sonnet_writes_and_opus_reads_when_claude_is_the_only_boat_with_fuel(self):
        for desk, capability in (("reporter", "doc-bai"), ("editor", "bien-tap"), ("writer", "bien-tap")):
            self.assertEqual(self.lanes(capability, desk), ["claude-code"], desk)
        for desk in ("checker", "scorer"):
            self.assertEqual(self.lanes("kiem-chung", desk, boat_exclude={"claude"}), ["claude-opus"], desk)
        by_id = {tool["id"]: tool for tool in self.tools}
        self.assertEqual((model(by_id["claude-code"]), model(by_id["claude-opus"])), ("sonnet", "opus"))
        self.assertEqual(by_id["claude-opus"]["capabilities"], ["kiem-chung"])
        self.assertTrue(_lanes_available(self.tools, self.discovery))

    def test_lane_leaves_the_registry_when_codex_is_due_back(self):
        self.assertEqual(next(tool for tool in self.registry if tool["id"] == "claude-opus")["expires_at"], EXPIRY)
        last_minute = unexpired(self.registry, datetime(2026, 12, 10, 9, 1, tzinfo=timezone.utc))
        self.assertIn("claude-opus", [tool["id"] for tool in last_minute])
        expired = unexpired(self.registry, EXPIRY)
        self.assertEqual([tool["id"] for tool in self.registry if tool not in expired], ["claude-opus"])
        self.assertFalse(_lanes_available(expired, self.discovery))

    def test_claude_code_returns_to_its_default_model_when_the_opus_lane_leaves(self):
        default = ["claude", "-p", "--output-format", "json"]
        loaded = next(tool for tool in self.registry if tool["id"] == "claude-code")
        self.assertEqual((loaded["argv"], loaded["argv_until"]), (default, EXPIRY))
        for when, argv in ((datetime(2026, 12, 10, 9, 1, tzinfo=timezone.utc), loaded["argv_before"]), (EXPIRY, default)):
            lane = next(tool for tool in unexpired(self.registry, when) if tool["id"] == "claude-code")
            self.assertEqual(lane["argv"], argv, when)
        self.assertEqual(loaded["argv"], default)

    def test_lane_spends_the_claude_plan_so_it_stops_at_the_claude_reserve(self):
        self.tools = unexpired(self.registry, AFTER_WAIVER)
        for fuel in (AT_RESERVE, "codex : CẠN\ngemini : CẠN"):
            self.discovery["fuel"] = fuel
            self.assertEqual(self.lanes("kiem-chung", "checker"), [], fuel)

    def test_claude_lanes_run_past_the_reserve_until_the_weekly_reset(self):
        self.discovery["fuel"] = AT_RESERVE
        for when, editors, checkers in ((WAIVER_END.replace(hour=10, minute=59), ["claude-code"], ["claude-opus"]),
                                        (WAIVER_END, [], [])):
            self.tools = unexpired(self.registry, when)
            self.assertEqual(self.lanes("bien-tap", "editor"), editors, when)
            self.assertEqual(self.lanes("kiem-chung", "checker", boat_exclude={"claude"}), checkers, when)
            self.assertEqual(_lanes_available(self.tools, self.discovery), bool(editors), when)
        self.assertEqual({tool["id"] for tool in self.registry if tool.get("reserve_waived_until")},
                         {"claude-code", "claude-opus"})
        self.assertTrue(all(tool["reserve_waived_until"] == WAIVER_END for tool in self.registry
                            if tool.get("reserve_waived_until")))

    def test_a_waiver_never_reopens_a_boat_that_is_out_of_fuel(self):
        self.discovery["fuel"] = "codex : CẠN\ngemini : CẠN\nclaude : CẠN — usage limit"
        self.assertEqual(self.lanes("bien-tap", "editor"), [])

    def test_an_independent_boat_still_checks_first(self):
        self.discovery["fuel"] = "codex : còn\ngemini : CẠN\nclaude : đã dùng 5 giờ 0% · tuần 49%"
        self.assertEqual(self.lanes("kiem-chung", "checker", boat_exclude={"claude"})[0], "codex")

    def run_cycle(self, when):
        snapshot = {"generated_at": "2026-12-05T09:00:00Z", "stories": [{
            "id": SID, "title": EXAMPLE["title"], "url": EXAMPLE["url"],
            "summary": "HelioLab introduced an AI simulation framework.",
            "published_at": "2026-12-05T08:00:00Z",
            "coverage": [{"id": "c1", "url": EXAMPLE["url"], "publisher": EXAMPLE["publisher"]}]}]}
        claims = ["HelioLab introduced CanvasKit, an AI simulation framework for a virtual workshop."]
        responses = {"reporter": {SID: {"id": SID, "selected_url": EXAMPLE["url"], "same_event": True,
                                         "reason": "The article covers CanvasKit."}},
                     "editor": {SID: {"id": SID, "news": True, "content_kind": "event_news",
                                      "reason": "A new AI framework was introduced.", "subject": "CanvasKit",
                                      "event_type": "release", "importance": "standard",
                                      "event_at": "2026-12-05T08:00:00Z", "claims": claims,
                                      "same_event_coverage_ids": ["c1"]}},
                     "checker": {SID: {"id": SID, "verified": True,
                                       "reason": "The article supports the claim.", "supported_claims": claims}},
                     "writer": {SID: deepcopy(PROSE)},
                     "scorer": {SID: {"id": SID, "questions": {
                         name: {"source_answer": "The article supports this point.",
                                "summary_answer": "The summary conveys this point.", "score": 9}
                         for name in ("what", "why", "notable", "meaning")},
                         "hard_errors": [], "findings": []}}}
        articles = FixtureArticles({"articles": {EXAMPLE["url"]: {
            "text": "\n".join(EXAMPLE["paragraphs"]), "reason": None}}})
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            runner = RecordingRunner(responses)
            status = cycle(snapshot_fetcher=lambda: snapshot, decisions_path=base / "decisions.json",
                           cycles_dir=base / "cycles", discovery=self.discovery, tools=self.registry, runner=runner,
                           articles=articles, since_hours=10000, now=when)
            decisions = (json.loads((base / "decisions.json").read_text(encoding="utf-8"))["decisions"]
                         if (base / "decisions.json").exists() else [])
        return status, decisions, runner.calls

    def test_cycle_publishes_a_summary_written_on_sonnet_and_read_on_opus(self):
        status, decisions, calls = self.run_cycle(BEFORE_EXPIRY)
        self.assertEqual(status["state"], "decided")
        self.assertEqual({(desk, lane, name) for desk, lane, name in calls if desk in {"checker", "scorer"}},
                         {("checker", "claude-opus", "opus"), ("scorer", "claude-opus", "opus")})
        self.assertEqual({(lane, name) for desk, lane, name in calls if desk not in {"checker", "scorer"}},
                         {("claude-code", "sonnet")})
        visible = [row for row in decisions if desk_summary(row) is not None]
        self.assertEqual(len(visible), 1)
        self.assertEqual((visible[0]["score"]["writer_boats"], visible[0]["score"]["scorer_boat"]),
                         (["claude"], "claude-opus"))
        self.assertNotIn("same_boat_checker_count", status)

    def test_cycle_waits_for_a_second_boat_once_the_lane_has_expired(self):
        status, decisions, calls = self.run_cycle(EXPIRY)
        self.assertEqual((status["state"], decisions, calls), ("dry_lane", [], []))


if __name__ == "__main__":
    unittest.main()
