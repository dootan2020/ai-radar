"""The lead carousel sits under "Hôm nay" and shows today's stories (owner, 04/12: "hiển thị tin cũ quá, có những tin
2 ngày trước"). It takes stories dated within 24 hours by the clock the card prints; the owner's own picks at any age;
and only when fewer than four fresh stories carry a photograph does it reach back, fresh ones first. "Chuyện lớn"
and "Đáng chú ý" climb the same ladder (owner, 04/12: "tự quyết cho hợp lý"): today's stories, the big ones first,
then two days, then the window."""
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
  grab(/const pinFirst = [^\\n]*/),
  grab(/const pubTime = [^\\n]*/),
  grab(/const LEAD = [^\\n]*/),
  grab(/function chooseFront\\(\\) \\{{[\\s\\S]*?\\r?\\n\\}}\\r?\\n/),
  grab(/function takeNotable\\(river\\) \\{{[\\s\\S]*?\\r?\\n\\}}\\r?\\n/),
].join('\\n');
const GEN = Date.parse('2026-12-04T05:00:00Z');
const at = hours => new Date(GEN - hours * 36e5).toISOString();
// score stands in for the importance ranking; photo for a photograph; event for "the same event".
const mk = (id, hours, score, extra = {{}}) => ({{ id, published_at: at(hours), score, photo: true, event: id, ...extra }});
const run = (stories, picks = [], big = []) => {{
  const out = new Function('allStories', 'GEN', 'PICKS', 'bigSet', 'frontScore', 'hasPhoto', 'oneEvent',
    code + '; return chooseFront();')(stories, GEN, new Map(picks.map(id => [id, {{}}])), new Set(big),
    st => st.score, st => st.photo, (a, b) => a.event === b.event);
  return {{ lead: out.lead.map(s => s.id), top: out.top.map(s => s.id) }};
}};
// "Đáng chú ý" is taken from the river in the reader's order; big and wide stand in for the page's own tests.
const notable = river => {{
  const st = new Function('GEN', 'isBig', 'isWide', 'river', code + '; return takeNotable(river);')(
    GEN, st => !!st.big, st => !!st.wide, river);
  return {{ took: st ? st.id : null, left: river.map(s => s.id) }};
}};
const old = [mk('old1', 50, 10), mk('old2', 55, 9), mk('old3', 60, 8)];
const fresh = [mk('f1', 2, 4), mk('f2', 6, 3), mk('f3', 12, 2), mk('f4', 23, 1)];
const out = {{
  freshBeatOld: run([...old, ...fresh], [], ['old1', 'old2', 'old3']),
  topUp: run([mk('old1', 60, 10), mk('mid1', 30, 1), mk('f1', 2, 4), mk('f2', 6, 3)]),
  quietDay: run(old),
  pick: run([...old, ...fresh], ['old3']),
  noPhoto: run([...old, mk('f1', 2, 4, {{ photo: false }}), ...fresh.slice(1)]),
  labelClock: run([...old, ...fresh.slice(0, 3), mk('late', 50, 20, {{ appeared_at: at(1) }})]),
  sameEvent: run([...old, ...fresh, mk('f1b', 3, 5, {{ event: 'f1' }})]),
  edge: run([mk('in', 24, 1), mk('out', 24.1, 9), mk('a', 1, 0.5), mk('b', 2, 0.4), mk('c', 3, 0.3)]),
  // "Chuyện lớn": y1 and y2 are big and of the last two days, y3 is of those days but not big, the old ones are bigger.
  bigTwoDays: run([...old, ...fresh, mk('y1', 30, 6), mk('y2', 40, 5), mk('y3', 36, 0.5)], [], ['old1', 'old2', 'y1', 'y2']),
  bigEnough: run([...old, ...fresh, mk('y1', 30, 6), mk('y2', 40, 5), mk('y3', 36, 0.5), mk('y4', 47, 0.2)], [], ['old1', 'y1']),
  bigEdge: run([...fresh, mk('in48', 48, 1), mk('out48', 48.1, 9)], [], ['out48']),
  // Today's stories outside the carousel come before bigger ones of yesterday; today's big one leads them.
  todayFirst: run([...old, ...fresh, mk('y1', 30, 6), mk('y2', 40, 5), mk('t1', 5, 0.9), mk('t2', 20, 0.8), mk('t3', 22, 0.1)],
    [], ['old1', 'y1', 'y2', 't3']),
  notableToday: notable([mk('o', 60, 0, {{ big: true }}), mk('y', 30, 0, {{ big: true }}), mk('w', 1, 0, {{ wide: true }}), mk('t', 20, 0, {{ big: true }})]),
  notableTwoDays: notable([mk('o', 60, 0, {{ big: true }}), mk('w', 1, 0, {{ wide: true }}), mk('y', 30, 0, {{ big: true }})]),
  notableOld: notable([mk('w', 1, 0, {{ wide: true }}), mk('o', 60, 0, {{ big: true }})]),
  notableWide: notable([mk('p', 1, 0), mk('w', 50, 0, {{ wide: true }})]),
  notablePlain: notable([mk('p', 1, 0), mk('q', 2, 0)]),
  notableNone: notable([]),
}};
process.stdout.write(JSON.stringify(out));
"""


@unittest.skipUnless(shutil.which("node"), "Node required")
class LeadCarouselFresh(unittest.TestCase):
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

    def test_todays_stories_fill_the_carousel_before_stronger_older_ones(self):
        for name, out in self.each():
            self.assertEqual(out["freshBeatOld"]["lead"], ["f1", "f2", "f3", "f4"], name)

    def test_with_nothing_else_of_two_days_chuyen_lon_takes_the_older_big_stories(self):
        for name, out in self.each():
            self.assertEqual(out["freshBeatOld"]["top"][:3], ["old1", "old2", "old3"], name)

    def test_chuyen_lon_takes_the_big_stories_of_two_days_before_bigger_older_ones(self):
        # Big ones of two days first, then another story of those days, and an older big one only to fill the list.
        for name, out in self.each():
            self.assertEqual(out["bigTwoDays"]["top"], ["y1", "y2", "y3", "old1"], name)

    def test_chuyen_lon_full_of_two_day_stories_shows_no_older_one(self):
        for name, out in self.each():
            self.assertEqual(out["bigEnough"]["top"], ["y1", "y2", "y3", "y4"], name)

    def test_a_story_of_exactly_two_days_counts_for_chuyen_lon_and_one_past_it_waits(self):
        for name, out in self.each():
            self.assertEqual(out["bigEdge"]["top"], ["in48", "out48"], name)

    def test_chuyen_lon_takes_todays_stories_before_bigger_ones_of_yesterday(self):
        # Held to two days alone, three of its four rows still read "2 ngày trước" on 04/12.
        for name, out in self.each():
            self.assertEqual(out["todayFirst"]["top"], ["t3", "t1", "t2", "y1"], name)

    def test_dang_chu_y_takes_a_big_story_of_today_then_of_two_days_then_any(self):
        for name, out in self.each():
            self.assertEqual(out["notableToday"], {"took": "t", "left": ["o", "y", "w"]}, name)
            self.assertEqual(out["notableTwoDays"], {"took": "y", "left": ["o", "w"]}, name)
            self.assertEqual(out["notableOld"], {"took": "o", "left": ["w"]}, name)

    def test_dang_chu_y_without_a_big_story_takes_a_wide_one_then_the_first(self):
        for name, out in self.each():
            self.assertEqual(out["notableWide"], {"took": "w", "left": ["p"]}, name)
            self.assertEqual(out["notablePlain"], {"took": "p", "left": ["q"]}, name)
            self.assertEqual(out["notableNone"], {"took": None, "left": []}, name)

    def test_a_short_day_is_topped_up_fresh_first_then_two_days_then_the_rest(self):
        for name, out in self.each():
            self.assertEqual(out["topUp"]["lead"], ["f1", "f2", "mid1", "old1"], name)

    def test_a_day_without_news_still_has_a_carousel(self):
        for name, out in self.each():
            self.assertEqual(out["quietDay"]["lead"], ["old1", "old2", "old3"], name)

    def test_the_owners_pick_leads_at_any_age(self):
        for name, out in self.each():
            self.assertEqual(out["pick"]["lead"], ["old3", "f1", "f2", "f3"], name)

    def test_a_fresh_story_without_a_photograph_is_not_a_slide(self):
        for name, out in self.each():
            self.assertEqual(out["noPhoto"]["lead"], ["f2", "f3", "f4", "old1"], name)

    def test_freshness_is_the_date_the_card_prints_not_the_arrival(self):
        # "late" reached the site an hour ago but its card reads two days: it waits behind today's stories.
        for name, out in self.each():
            self.assertEqual(out["labelClock"]["lead"], ["f1", "f2", "f3", "late"], name)

    def test_one_event_takes_one_slide(self):
        for name, out in self.each():
            self.assertEqual(out["sameEvent"]["lead"], ["f1b", "f2", "f3", "f4"], name)

    def test_a_story_of_exactly_one_day_counts_and_one_just_past_it_waits(self):
        for name, out in self.each():
            self.assertEqual(out["edge"]["lead"], ["in", "a", "b", "c"], name)


if __name__ == "__main__":
    unittest.main()
