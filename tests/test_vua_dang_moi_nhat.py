"""The first row of "Vừa đăng" is the story that reached Halcyon last, even when the lead carousel or "Chuyện lớn" shows
it too (owner, 30/11 10:15: "Có, sửa đi"). Exactly that one story may repeat; every other front story stays out of the
tile (10/10 rule: one event is told once) and the tile never grows past its rows."""
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = (ROOT / "site", ROOT / "extension")

HARNESS = """
import {{ readFileSync }} from 'node:fs';
const src = readFileSync({feed}, 'utf8');
const grab = re => {{ const m = src.match(re); if (!m) throw new Error('missing ' + re); return m[0]; }};
const code = [
  grab(/const ms = [^\\n]*/),
  grab(/const rankTime = [^\\n]*/),
  grab(/const byNew = [^\\n]*/),
  grab(/const pubTime = [^\\n]*/),
  grab(/const NEWEST = [^\\n]*/),
  grab(/const FRESH_TILE_ROWS = [^\\n]*/),
  grab(/const byPub = [^\\n]*/),
  grab(/function newestStories\\(\\) \\{{[\\s\\S]*?\\r?\\n\\}}\\r?\\n/),
].join('\\n');
const mk = (id, at) => ({{ id, appeared_at: at, published_at: at }});
const GEN = Date.parse('2026-11-30T04:00:00Z');
const run = (stories, front, freshIds = [], read = []) => new Function('allStories', 'GEN', 'FRONT_IDS', 'freshIds', 'read', 'STORY_ANY',
  code + '; return newestStories().list.map(s => s.id);')(stories, GEN, new Set(front), freshIds, new Set(read),
  new Map(stories.map(s => [s.id, s])));
const base = [
  mk('n1', '2026-11-30T03:30:00Z'), mk('n2', '2026-11-30T03:00:00Z'), mk('n3', '2026-11-30T02:30:00Z'),
  mk('n4', '2026-11-30T02:00:00Z'), mk('n5', '2026-11-30T01:30:00Z'),
];
const withNewest = id => [mk(id, '2026-11-30T03:45:00Z'), ...base];
const out = {{
  topNewest: run(withNewest('top'), ['top', 'frontOld']),
  leadNewest: run(withNewest('lead'), ['lead']),
  notOnFront: run(withNewest('free'), ['n2']),
  notOnFrontToday: run(withNewest('free'), ['n2', 'n3']),
  tie: run([mk('a', '2026-11-30T03:50:00Z'), mk('b', '2026-11-30T03:50:00Z'), ...base], ['a', 'b']),
  tooOld: run([mk('old', '2026-11-28T03:50:00Z'), mk('older', '2026-11-28T01:00:00Z')], ['old']),
  newestOldOthersYoung: run([mk('old', '2026-11-28T03:50:00Z'), ...base], ['old']),
  frontOthers: run(withNewest('top'), ['top', 'n1', 'n2']),
  pinnedBatch: run(withNewest('top'), ['top'], ['n5', 'n4', 'n3', 'n2'], []),
  samePinned: run(withNewest('top'), ['top'], ['top', 'n1'], []),
}};
process.stdout.write(JSON.stringify(out));
"""


@unittest.skipUnless(shutil.which("node"), "Node required")
class VuaDangMoiNhat(unittest.TestCase):
    def run_harness(self, folder):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "harness.mjs"
            path.write_text(HARNESS.format(feed=json.dumps(str(folder / "feed.js"))), encoding="utf-8", newline="\n")
            res = subprocess.run(["node", str(path)], capture_output=True, text=True, encoding="utf-8", timeout=60)
        self.assertEqual(res.returncode, 0, res.stderr)
        return json.loads(res.stdout)

    def each(self):
        for folder in FOLDERS:
            yield folder.name, self.run_harness(folder)

    def test_newest_story_in_big_stories_leads_the_tile(self):
        for name, out in self.each():
            self.assertEqual(out["topNewest"][0], "top", name)

    def test_newest_story_in_the_lead_carousel_leads_the_tile(self):
        for name, out in self.each():
            self.assertEqual(out["leadNewest"][0], "lead", name)

    def test_newest_story_off_the_front_leaves_the_list_as_before(self):
        for name, out in self.each():
            self.assertEqual(out["notOnFront"], ["free", "n1", "n3", "n4", "n5"], name)
            self.assertEqual(out["notOnFrontToday"], ["free", "n1", "n4", "n5"], name)

    def test_same_arrival_clock_repeats_only_one_of_the_two(self):
        for name, out in self.each():
            self.assertEqual(sum(i in ("a", "b") for i in out["tie"]), 1, name)
            self.assertIn(out["tie"][0], ("a", "b"), name)

    def test_newest_older_than_the_window_changes_nothing(self):
        for name, out in self.each():
            self.assertEqual(out["tooOld"], [], name)
            self.assertNotIn("old", out["newestOldOthersYoung"], name)

    def test_other_front_stories_stay_out_of_the_tile(self):
        for name, out in self.each():
            self.assertEqual(out["frontOthers"], ["top", "n3", "n4", "n5"], name)

    def test_repeated_story_counts_once_and_the_tile_stays_four_rows(self):
        for name, out in self.each():
            self.assertEqual(out["samePinned"].count("top"), 1, name)
            self.assertEqual(out["samePinned"][0], "top", name)
            self.assertLessEqual(len(out["pinnedBatch"][:4]), 4, name)
            self.assertEqual(out["pinnedBatch"][0], "top", name)
            self.assertEqual(out["pinnedBatch"][:4], sorted(out["pinnedBatch"][:4], key=lambda i: i != "top"), name)

    def test_front_builder_keeps_the_repeated_story_out_of_the_river(self):
        for folder in FOLDERS:
            src = (folder / "feed.js").read_text(encoding="utf-8")
            body = src[src.index("function buildFront()"):]
            body = body[: body.index("\n}\n")]
            self.assertIn("fresh.forEach(st => used.add(st.id));", body, folder.name)
            self.assertLess(body.index("FRONT_IDS = new Set(used)"), body.index("newestStories()"), folder.name)


if __name__ == "__main__":
    unittest.main()
