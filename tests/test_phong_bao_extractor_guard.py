"""The newsroom must say which article extractor it used, and a missing one must be loud but never fatal."""

import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from phong_bao.__main__ import main
from phong_bao.cycle import EXTRACTOR_MISSING_WARNING, article_extractor, cycle
from phong_bao.newsroom import FixtureArticles
from phong_bao.registry import load_registry
from phong_bao.runner import FixtureRunner

from tests.test_phong_bao import FAKE_GH, FAKE_GIT

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = Path(__file__).parent / "fixtures" / "phong-bao"
NOW = datetime(2026, 10, 27, 7, tzinfo=timezone.utc)


def fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


class ExtractorGuardTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.tools = load_registry()

    def options(self):
        return dict(snapshot_fetcher=lambda: fixture("snapshot.json"), decisions_path=self.base / "decisions.json",
                    cycles_dir=self.base / "cycles", discovery=fixture("discovery.json"), tools=self.tools,
                    runner=FixtureRunner(fixture("responses.json")), articles=FixtureArticles(fixture("articles.json")),
                    since_hours=200, now=NOW)

    def run_cycle(self, extractor):
        """Run one fixture cycle with the extractor module attribute set as the import would leave it."""
        error = io.StringIO()
        with patch("radar.summary_pipeline.trafilatura", extractor), redirect_stderr(error):
            status = cycle(**self.options())
        stored = json.loads((self.base / "cycles" / "20261027T070000Z" / "status.json").read_text(encoding="utf-8"))
        return status, stored, error.getvalue()

    def test_available_extractor_is_named_and_stays_quiet(self):
        status, stored, warning = self.run_cycle(object())
        self.assertEqual(status["state"], "decided")
        self.assertEqual(status["extractor"], "trafilatura")
        self.assertEqual(stored, status)
        self.assertNotIn("extractor_warning", status)
        self.assertEqual(warning, "")

    def test_missing_extractor_is_named_warned_and_the_cycle_still_decides(self):
        status, stored, warning = self.run_cycle(None)
        self.assertEqual(status["state"], "decided")
        self.assertGreater(status["decided_count"], 0)
        self.assertTrue((self.base / "decisions.json").exists())
        self.assertEqual(status["extractor"], "parser")
        self.assertEqual(status["extractor_warning"], EXTRACTOR_MISSING_WARNING)
        self.assertEqual(stored, status)
        self.assertEqual(warning.splitlines(), [EXTRACTOR_MISSING_WARNING])
        self.assertIn("requirements-summary.txt", EXTRACTOR_MISSING_WARNING)

    def test_both_status_writes_carry_the_extractor(self):
        writes = []
        real = cycle.__globals__["_write_json"]

        def record(path, value):
            if Path(path).name == "status.json":
                writes.append(dict(value))
            real(path, value)

        with patch("radar.summary_pipeline.trafilatura", None), patch("phong_bao.cycle._write_json", record), \
                redirect_stderr(io.StringIO()):
            cycle(**self.options())
        self.assertEqual([row["state"] for row in writes], ["running", "decided"])
        self.assertEqual([row["extractor"] for row in writes], ["parser", "parser"])

    def test_extractor_name_follows_the_pipeline_import(self):
        with patch("radar.summary_pipeline.trafilatura", None):
            self.assertEqual(article_extractor(), "parser")
        with patch("radar.summary_pipeline.trafilatura", object()):
            self.assertEqual(article_extractor(), "trafilatura")

    def test_stdout_is_one_json_document_with_and_without_the_extractor(self):
        for extractor, name in ((object(), "trafilatura"), (None, "parser")):
            with self.subTest(extractor=name):
                self.base = self.base / name
                real = cycle

                def run_fixture(**given):
                    return real(**self.options())

                out, error = io.StringIO(), io.StringIO()
                with patch("radar.summary_pipeline.trafilatura", extractor), \
                        patch("phong_bao.__main__.cycle", run_fixture), redirect_stdout(out), redirect_stderr(error):
                    self.assertEqual(main(["cycle"]), 0)
                printed = json.loads(out.getvalue())
                self.assertEqual(printed["extractor"], name)
                self.assertEqual(printed["state"], "decided")
                self.assertEqual(bool(error.getvalue()), name == "parser")


FAKE_CYCLE = r'''import json, pathlib
pathlib.Path("phong-bao/decisions.json").write_text(json.dumps({"schema_version": 1, "decisions": [{"id": "a"}]}))
print(json.dumps({"state": "decided", "extractor": "%s", "extractor_warning": "WARNING: trafilatura is not installed"}))
'''


@unittest.skipUnless(os.name == "nt" and shutil.which("powershell.exe"), "Windows PowerShell runs the scheduled task")
class ScheduledTaskWarningTests(unittest.TestCase):
    """The scheduled script leaves a durable warning line when the cycle reports the fallback parser."""

    def run_script(self, extractor):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        repo, fake = root / "repo", root / "bin"
        for folder in (repo / "phong-bao" / "cong-cu", repo / "phong-bao" / "cycles", repo / "phong_bao", fake):
            folder.mkdir(parents=True)
        (repo / "phong_bao" / "__init__.py").write_text("", encoding="utf-8")
        (repo / "phong_bao" / "__main__.py").write_text(FAKE_CYCLE % extractor, encoding="utf-8")
        shutil.copy(ROOT / "phong-bao" / "cong-cu" / "run-newsroom-cycle.ps1", repo / "phong-bao" / "cong-cu")
        (fake / "fake_git.py").write_text(FAKE_GIT, encoding="utf-8")
        (fake / "fake_gh.py").write_text(FAKE_GH, encoding="utf-8")
        (fake / "git.cmd").write_text('@python "%~dp0fake_git.py" %*\r\n', encoding="ascii")
        (fake / "gh.cmd").write_text('@python "%~dp0fake_gh.py" %*\r\n', encoding="ascii")
        log = root / "calls.log"
        log.write_text("", encoding="utf-8")
        windows = os.environ.get("SystemRoot", r"C:\Windows")
        path = os.pathsep.join([str(fake), str(Path(sys.executable).parent), os.path.join(windows, "System32"),
                                windows, os.path.join(windows, "System32", "WindowsPowerShell", "v1.0")])
        result = subprocess.run([shutil.which("powershell.exe"), "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                                 str(repo / "phong-bao" / "cong-cu" / "run-newsroom-cycle.ps1")],
                                capture_output=True, text=True, timeout=60, cwd=repo,
                                env={**os.environ, "PATH": path, "FAKE_LOG": str(log)})
        warning = repo / "phong-bao" / "cycles" / "extractor-warning.log"
        return result, warning.read_text(encoding="utf-8-sig") if warning.exists() else ""

    def test_fallback_parser_leaves_a_warning_line_and_still_publishes(self):
        result, logged = self.run_script("parser")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("WARNING: trafilatura is not installed", logged)
        self.assertEqual(len(logged.strip().splitlines()), 1)
        self.assertIn("WARNING: trafilatura is not installed", result.stderr + result.stdout)

    def test_available_extractor_leaves_no_warning(self):
        result, logged = self.run_script("trafilatura")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(logged, "")


if __name__ == "__main__":
    unittest.main()
