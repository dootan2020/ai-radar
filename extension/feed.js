/* Halcyon · the site root since 05/10 (owner, 05/10 ~01:30: the feed replaces the bento home).
   Owner, 04/10 20:28: flat like the Edge start page and Google Discover. No borders, no accent bars, every card led by
   a picture. Pictures are the ones each source publishes, or a labelled AI illustration from the pipeline; a story
   without either gets the site's factual cover.

   One function decides every story picture: pickImage(). Screened stories use the pipeline image, then the cover; legacy
   stories walk IMAGE_PROVIDERS before the cover fallback.

   "Đáng đọc" round (owner, 04/10 21:35): what to read first. One score per story from measured signals only (WORTH,
   worthOf), a block of 3 to 5 stories on top with a reason line in real numbers, a reason chip per card, a sort switch,
   and "Biên tập chọn" only from editor-picks.json.

   Carried over from the bento home (retired 09/11), in the feed's own look: the edition and search
   links (static, in index.html), the new / seen marks with the same storage keys, the "N tin mới" pill
   that goes to the first new story, saved stories, the repository lists,
   calendar export, live counters, every source's state, keyboard shortcuts, and every address the bento home answered
   (#tin/<id>, #sap-toi; the retired section anchors land on the home feed). */

import { esc, fmt, avatar, faceOfStory, faceOfSource, hydrateHF, monogram, watchImageErrors, ytIdOf } from './faces.js';
import { ago, dayKey, hhmm, sheetSpan, TZ, streamedAge, scheduleText, eventRange, eventShort, rulerPlan, RULER_MAX } from './time-text.js';
import { KIND, METRIC } from './words.js';
import { shown, uniqCoverage } from './titles.js';
import { headlineShown, hasEditorialSummary, sourceDescriptionMark } from './editorial-headline.js';
import { canCalendar, downloadIcs, gcalURL, verifiedNote, dateStart, nextDay } from './calendar.js';
import { WORTH, fallbackWorth, hotEligible } from './worth-score.js';
import { renderStoryHTML } from './story.js';
import { createArenaView, loadArena, modelName, makerName, scoreText } from './arena.js';
import { createNewsSearch } from './tim-tin.js';
import { cachedSnapshot, normalizeSnapshot } from './snapshot.js';
import { createWeatherCard } from './thoi-tiet.js';
import { createCalendarCard } from './the-lich.js';
const createPlayer = null, playable = () => false, watchURL = () => '#';  // no player in the new tab
import { stylesReady } from './nap-kieu.js';

/* Same-origin JSON only; ?data=data/<file>.json lets a maintainer load another snapshot from site/data/ (as on the
   bento home). The first request matches index.html's preload (same mode, no cache option), so it is reused. */
const qp = new URLSearchParams(location.search).get('data');
const customData = !!qp && /^data\/[\w.-]+\.json$/.test(qp);
const DATA_URL = 'https://radar-ai-vn.pages.dev/data/radar-ui.json';
const SOURCES = [DATA_URL];
/* First load: only the stories inside the ranking window, every other field whole (radar/site_payload.py,
   window_payload). The first screen is drawn from those stories alone, so it paints from about a fifth of the bytes.
   The complete snapshot follows once the page has settled, for sections, saved stories and story addresses outside
   the window. index.html preloads this file. */
const WINDOW_URL = null; // The worker supplies the first snapshot from chrome.storage.local.
let complete = false;    // true once D holds every story of the snapshot
let completeLoad = null;      // the one request for the complete snapshot in flight
const IMAGES_URL = 'https://radar-ai-vn.pages.dev/feed-images.json';
const PACKAGED_IMAGES_URL = 'feed-images.json';
const PICKS_URL = 'https://radar-ai-vn.pages.dev/editor-picks.json';
const PACKAGED_PICKS_URL = 'editor-picks.json';   // the owner's own picks; the only thing allowed to say "Biên tập chọn"
const FIELD_RANKINGS_URL = 'https://radar-ai-vn.pages.dev/data/field-rankings.json';
let FIELD_DATA = null;
let FIELD_MAP = new Map();
/* The bento home's keys, so a returning reader keeps what they read, skipped, saved and chose there. */
const K = { theme: 'air2:theme', read: 'air2:read', skipped: 'air2:skipped', seenAll: 'air2:seenAll', saved: 'air2:saved',
  sort: 'air2:sort', repoView: 'air2:repoView', repoWindow: 'air2:repoWindow', repoTotal: 'air2:repoTotal', areas: 'air2:areas' };
const LEGACY = { read: 'airtl:read', saved: 'airtl:saved', sort: 'airtl:sort' };   // the 04/10 prototype's keys, folded in once
const PAGE_FIRST = 22, PAGE_MORE = 14;   // infinite scroll (Mẫu A): the first screenful, then quiet batches
const EDITION_URL = 'https://hco.news/ban-tin.html';
const SNAPSHOT_EVERY_MS = 180_000;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const safe = u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '#';
const icon = id => `<svg class="i" aria-hidden="true"><use href="#${id}"/></svg>`;
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const EXACT = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeStyle: 'short', timeZone: TZ });
const ms = iso => new Date(iso).getTime() || 0;
const CSSq = s => (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&');
/* Styles the first screen does not draw, asked for by init() rather than in index.html's head so they never hold the
   first paint (Lighthouse, 11/11): the rankings view and the story and player dialogs. The rankings view waits for its
   own (arenaStyles), so an address that opens it (#xep-hang) never shows it unstyled. */
const LATE_STYLES = ['arena.css', 'story.css'];
let arenaStyles = null;       // while arena.css is on its way: the promise of its arrival
/* The address the page's import map gives a file (index.html carries one per deploy, radar/front_lead.py), so a phone
   never keeps last deploy's stylesheet; without a map (the new tab) it is the plain file. */
const versioned = name => {
  try { return JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports[`./${name}`] || name; }
  catch { return name; }
};
function loadLateStyles() {
  for (const href of LATE_STYLES) {
    let link = document.querySelector(`link[rel="stylesheet"][href="${href}"]`);
    if (!link) {
      link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = versioned(href);
      document.head.append(link);
    }
    if (href === 'arena.css' && !link.sheet) {
      arenaStyles = new Promise(done => { link.addEventListener('load', done, { once: true }); link.addEventListener('error', done, { once: true }); })
        .then(() => { arenaStyles = null; });
    }
  }
}
const RM = matchMedia('(prefers-reduced-motion: reduce)');
if (!RM.matches) {
  document.documentElement.classList.add('js-motion');
}
if (RM.addEventListener) {
  RM.addEventListener('change', () => {
    if (RM.matches) document.documentElement.classList.remove('js-motion');
    else document.documentElement.classList.add('js-motion');
  });
}
/* Vietnamese letters with diacritics: a text without any of them is English and is marked lang="en". */
const VI_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
const langAttr = text => VI_RE.test(text || '') ? '' : ' lang="en"';
/* Same formula as faces.js (not exported there), so a cover and its avatar share a tint. */
const monoHue = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

/* localStorage may be absent or throw (private mode, blocked cookies): fall back to memory for this tab. */
const mem = new Map();
let storageOk = true;
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? (mem.has(k) ? mem.get(k) : d) : JSON.parse(v); } catch { storageOk = false; return mem.has(k) ? mem.get(k) : d; } },
  set(k, v) { mem.set(k, v); try { localStorage.setItem(k, JSON.stringify(v)); } catch { storageOk = false; } }
};
const asArray = v => Array.isArray(v) ? v : [];

let D = null;
let SRC = new Map();
const IMG = {};               // verified picture per address: {src, via}
let allStories = [];
let STORY = new Map();
let STORY_ANY = new Map();    // every story in the snapshot, also outside the window (sections, saved, #tin/<id>)
let bigSet = new Set();
let HOT = [];
let filter = 'all';
let arenaView = null;
let sortMode = 'worth';       // 'worth' (Đáng đọc nhất) or 'new' (Mới nhất); the reader's choice is remembered
const PICKS = new Map();      // story id -> {note}, from editor-picks.json, in the file's order
let RAW_PICKS = [];
let PICKLIST = [];            // the "Đáng đọc hôm nay" block: editor picks first, then the highest scores
let seq = [], pos = 0, shownCards = 0, totalCards = 0;
let newsSearch = null;        // the news bar's inline search (tim-tin.js)

/* ---------- new, seen, skipped (the bento home's rules, tests/test_tin_moi.py) ----------
   new: published after the reader's last look; seen: opened; skipped: scrolled past without opening.
   Skipped IDs suppress the new dot without adding a visual mark. Priority: seen, then skipped, then new.
   The last look moves on engagement (five seconds or the first scroll), when the page is hidden or left, and when
   the page takes in a fresh snapshot; never only by a button. */
const read = new Set([...asArray(store.get(K.read, [])), ...asArray(store.get(LEGACY.read, []))]);
const skipped = new Set(asArray(store.get(K.skipped, [])));
let saved = asArray(store.get(K.saved, [])).filter(x => x && typeof x.key === 'string');
for (const id of asArray(store.get(LEGACY.saved, []))) if (typeof id === 'string' && !saved.some(x => x.key === id)) saved.push({ key: id, title: '', url: '', at: new Date().toISOString() });
const savedHas = id => saved.some(x => x.key === id);
let seenAll = store.get(K.seenAll, null);   // set only by "Đánh dấu đã xem": stories that reached Halcyon up to it are never new again
let arrived = new Set();      // stories that came with a fresh snapshot the reader just applied
/* "Mới" lasts NEW_MARK_HOURS from the moment the story reached Halcyon, however often the reader comes by (captain, 14/11
   09:20: "đặt 1 thời gian hiển thị cho nhãn mới"). That moment is appeared_at (radar/appearance.py), not the source's own
   published_at: a story posted last night that reaches the site now is new now (captain, 14/11 15:45: "Sửa luôn"). A
   story without appeared_at falls back to published_at. Opening the story or "Đánh dấu đã xem" ends it sooner. */
const NEW_MARK_HOURS = 6;
const isNew = st => !!ms(st.appeared_at || st.published_at) && ms(st.appeared_at || st.published_at) <= Date.now()
  && Date.now() - ms(st.appeared_at || st.published_at) <= NEW_MARK_HOURS * 36e5
  && !(seenAll && ms(st.appeared_at || st.published_at) <= ms(seenAll));
function storyStatus(id, st) {
  if (!id) return 'none';
  if (read.has(id)) return 'seen';
  if (skipped.has(id)) return 'none';
  if (arrived.has(id) || (st && isNew(st))) return 'new';
  return 'none';
}
const MARK = {
  new: '<span class="new-mark" aria-hidden="true"></span><span class="sr">Mới. </span>',
  seen: `<span class="seen-mark" aria-hidden="true">${icon('i-check')}</span><span class="sr">Đã xem. </span>`,
  none: '',
};
const STATUS_CLASS = { seen: 'is-read', new: 'is-new', none: '' };
const markHTML = st => `<span class="st-mark">${MARK[storyStatus(st.id, st)]}</span>`;
const statusClass = st => STATUS_CLASS[storyStatus(st.id, st)];
/* Every element that stands for a story carries data-sid; its mark and class follow the story's state in place. */
function paintStatus(id) {
  const st = STORY_ANY.get(id), s = storyStatus(id, st);
  $$(`[data-sid="${CSSq(id)}"]`).forEach(el => {
    el.classList.remove('is-read', 'is-new');
    if (STATUS_CLASS[s]) el.classList.add(STATUS_CLASS[s]);
    el.dataset.status = s;
    const m = el.querySelector('.st-mark'); if (m) m.innerHTML = MARK[s];
  });
}
function markRead(id) {
  if (!id || read.has(id)) return;
  read.add(id); arrived.delete(id);
  if (skipped.delete(id)) store.set(K.skipped, [...skipped].slice(-2000));
  store.set(K.read, [...read].slice(-3000));
  paintStatus(id);
}
function markSkipped(id) {
  if (!id || read.has(id) || skipped.has(id) || arrived.has(id)) return;
  skipped.add(id);
  store.set(K.skipped, [...skipped].slice(-2000));
  paintStatus(id);
}
let skipObserver = null;
function observeSkips() {
  if (typeof IntersectionObserver === 'undefined') return;
  if (!skipObserver) skipObserver = new IntersectionObserver(entries => {
    for (const e of entries) {
      const el = e.target, id = el.dataset.sid;
      if (!id || read.has(id)) continue;
      if (e.isIntersecting) el._seen = true;
      else if (el._seen && e.boundingClientRect.bottom <= ($('#bar') ? $('#bar').offsetHeight : 64) + 12) markSkipped(id);
    }
  }, { threshold: [0, 0.2] });
  // The "Vừa đăng" row repeats stories that also have their own place; only that place counts as passed.
  $$('[data-sid]').forEach(el => { if (!el._observed && !el.closest('#fresh-row')) { el._observed = true; skipObserver.observe(el); } });
}

/* ---------- motion: staggered fade-up & blur-up images ---------- */
function markImgLoaded(img) {
  if (img && !img.classList.contains('is-loaded')) {
    img.classList.add('is-loaded');
  }
}

/* A drawn cover is never cropped, so none of its text is cut (captain, 10/11 19:3x, the image fill: our own covers
   keep "Jensen Huang", "NVIDIA Newsroom", "1 triệu token" whole). Its surface is one flat colour that runs to every
   edge of the file (covers/templates), so the whole file is shown and the rest of the slot is painted that colour, read
   from the file's corner pixel: the drawing fills the slot without a visible band. The slot picks the nearer of the
   cover's two files (wide 2.10:1, tall 1:1) so the drawing stays as large as it can. Until the colour is read, or if it
   cannot be, the file fills the slot cropped from its centre, where the template keeps the drawing. */
function fitCover(img) {
  const slot = img.parentElement;
  if (!slot || !img.naturalWidth) return;
  const ratio = slot.clientWidth / Math.max(1, slot.clientHeight);
  const want = img.dataset[ratio >= 1.3 ? 'wide' : 'tall'];   // past 1.3 the wide file's drawing is the larger one
  if (want && img.getAttribute('src') !== want) { img.setAttribute('src', want); return; }   // fitted again on load
  if (!slot.style.getPropertyValue('--cover-edge')) {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 1;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
      const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
      slot.style.setProperty('--cover-edge', `rgb(${r} ${gr} ${b})`);
    } catch { return; }
  }
  img.classList.add('is-whole');
}
let coverRefit = 0;
function watchCoverFit() {
  addEventListener('resize', () => {
    clearTimeout(coverRefit);
    coverRefit = setTimeout(() => document.querySelectorAll('img.is-cover').forEach(img => { if (img.complete) fitCover(img); }), 150);
  });
}

function watchImageLoad() {
  document.addEventListener('load', e => {
    const t = e.target;
    if (t instanceof HTMLImageElement && (t.classList.contains('media-img') || t.closest('.thumb, .bt-frame, .repo-img, .model-img'))) {
      markImgLoaded(t);
    }
    if (t instanceof HTMLImageElement && t.classList.contains('is-cover')) fitCover(t);
  }, true);
  watchCoverFit();
}

function hydrateLoadedImages(root = document) {
  root.querySelectorAll('.media-img, .thumb img, .bt-frame img, .repo-img img, .model-img img').forEach(img => {
    if (img.complete && img.naturalWidth > 0) {
      markImgLoaded(img);
      if (img.classList.contains('is-cover')) fitCover(img);
    }
  });
}

let motionObserver = null;
const STAGGER_STEP = 60;   // ms per card
const STAGGER_CAP = 240;   // max stagger delay so long lists never delay readers
const CARD_ENTER_MS = 280; // duration matching CSS

function observeCardMotion(root = document) {
  if (RM.matches || typeof IntersectionObserver === 'undefined') return;

  const candidates = [...root.querySelectorAll('.feed-card, .tile')]
    .filter(el => !el.classList.contains('motion-entry') && !el.classList.contains('motion-done'));
  if (!candidates.length) return;

  if (!motionObserver) {
    motionObserver = new IntersectionObserver((entries, obs) => {
      const visible = entries
        .filter(e => e.isIntersecting)
        .map(e => e.target)
        .filter(el => el.classList.contains('motion-entry') && !el.classList.contains('is-entered'));

      if (!visible.length) return;

      visible.forEach((el, index) => {
        obs.unobserve(el);
        const delay = Math.min(index * STAGGER_STEP, STAGGER_CAP);
        el.style.transitionDelay = `${delay}ms`;
        requestAnimationFrame(() => {
          el.classList.add('is-entered');
        });
        setTimeout(() => {
          el.classList.remove('motion-entry', 'is-entered');
          el.classList.add('motion-done');
          el.style.transitionDelay = '';
        }, delay + CARD_ENTER_MS + 40);
      });
    }, {
      rootMargin: '300px 0px',
      threshold: 0.05
    });
  }

  // A snapshot taken in place (applyPending) keeps what is on screen still, so only cards further down rise in later.
  const still = card => { const r = card.getBoundingClientRect(); return r.bottom > -300 && r.top < innerHeight + 300; };
  candidates.forEach(card => {
    if (quietRedraw && still(card)) { card.classList.add('motion-done'); return; }
    card.classList.add('motion-entry');
    motionObserver.observe(card);
  });
}

/* ---------- data ---------- */
/* Same-origin requests only, in the default mode, so index.html's preload of the snapshot is reused. */
/* A story opened in place moves the address to tin/<id>/ (openStoryModal); the data files stay beside the home, so a
   poll made meanwhile still finds them. */
function homeRelative(url) {
  const home = location.pathname.replace(/\/tin\/[^/]+\/?$/, '/');
  return home === location.pathname || /^[a-z][\w+.-]*:|^\//i.test(url) ? url : home + url;
}
async function fetchJSON(url, init = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(homeRelative(url), { signal: ctl.signal, ...init });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

/* editor-picks.json: {picks: [{id | url, note?, until?}]}. Empty by default. A missing or broken file means no picks. */
async function loadPicks() {
  try {
    const j = await fetchJSON(PICKS_URL, { cache: 'no-cache' }).catch(() => fetchJSON(PACKAGED_PICKS_URL));
    return Array.isArray(j && j.picks) ? j.picks : [];
  } catch (e) { console.warn('editor-picks.json unavailable; no editor picks', e); return []; }
}
/* The field rankings only feed the work-area chips and pools of the repositories tile ("Mã và mô hình"); the trending
   lists the first screen draws come from the snapshot itself. So the file never holds the first paint: it is asked for
   at low priority once the page has settled (sooner when the address opens that section), and the tile is drawn
   again when it arrives (applyFieldRankings). */
async function loadFieldRankings(priority = 'low') {
  try {
    const j = await fetchJSON(FIELD_RANKINGS_URL, { priority });
    if (j && Array.isArray(j.fields)) return j;
  } catch (e) {
    console.warn('field-rankings.json unavailable; area browsing falls back to snapshot repos', e);
  }
  return null;
}
function matchPicks(list) {
  const now = Date.now();
  PICKS.clear();
  for (const p of list) {
    if (PICKS.size >= WORTH.picksMax) { console.info('editor picks beyond the first', WORTH.picksMax, 'are ignored'); break; }
    if (!p || typeof p !== 'object' || (!p.id && !p.url)) continue;
    // "until" must be a readable date in the future; an unreadable one counts as expired rather than pinning forever.
    if (p.until != null && !(Date.parse(p.until) > now)) continue;
    const st = allStories.find(s => (p.id && s.id === p.id) ||
      (p.url && (s.url === p.url || (s.coverage || []).some(c => c.url === p.url))));
    if (!st) { console.info('editor pick not in the current window', p.id || p.url); continue; }
    if (!PICKS.has(st.id)) PICKS.set(st.id, { note: typeof p.note === 'string' ? p.note.trim().slice(0, 240) : '' });
  }
}

async function loadImages() {
  try {
    const j = await fetchJSON(IMAGES_URL).catch(() => fetchJSON(PACKAGED_IMAGES_URL));
    // New format {_meta, images}; the previous round wrote a flat {url: src} map.
    const map = j && j.images ? j.images : (j || {});
    for (const [u, v] of Object.entries(map)) {
      if (u.startsWith('_')) continue;
      if (typeof v === 'string') IMG[u] = { src: v, via: 'og:image' };
      else if (v && v.src) IMG[u] = v;
    }
  } catch (e) { console.warn('feed-images.json unavailable; using feed media and source addresses only', e); }
}

async function loadData(init = {}) {
  let lastErr;
  for (const url of SOURCES) {
    try {
      const j = await fetchJSON(url, init);
      if (j && j.schema_version === 2 && Array.isArray(j.stories)) return normalizeSnapshot(j);
      if (j && Array.isArray(j.updates)) {
        return {
          schema_version: 1, generated_at: j.generated_at, sources: j.sources || [], repos: [], events: [], live: [],
          stories: j.updates.map(u => ({ id: u.id, title: u.title, url: u.url, summary: u.summary, published_at: u.published_at,
            kind: u.kind, source_count: 1, coverage: [{ id: u.id, source: u.source, lab: u.lab, title: u.title, url: u.url, metrics: {} }] }))
        };
      }
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Không nạp được dữ liệu');
}

/* The window file, or the complete snapshot when the window file is missing or unreadable. An address that names a
   section, the saved list or a story opens on the complete snapshot directly: drawing the window feed first and then
   switching view would count the stories on that first screen as scrolled past. */
async function loadFirst() {
  const snapshot = await cachedSnapshot();
  if (!snapshot) throw new Error('No saved radar window yet');
  return snapshot;
}

/* ---------- small readers ---------- */
const SHORT_NAMES = {
  'github-ai': 'GitHub',
  'github-trending': 'GitHub',
  'techcrunch-ai': 'TechCrunch',
  'ars-technica-ai': 'Ars Technica',
  'the-verge-ai': 'The Verge',
  'lobsters-ai': 'Lobsters',
  'hco-huong-dan': 'Halcyon',
};
const srcName = id => SHORT_NAMES[id] || String((SRC.get(id) || {}).name || id || '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
const covName = c => c.author_handle
  ? `${c.author_name || srcName(c.source)} (@${c.author_handle})`
  : srcName(c.source);
const covsOf = st => [...uniqCoverage((st.coverage || []).filter(c => !c.author_handle), srcName),
  ...(st.coverage || []).filter(c => c.author_handle)];
const nSrc = st => Number.isFinite(st.source_count) ? st.source_count
  : new Set(covsOf(st).map(c => c.author_handle
    ? 'x' : String(c.publisher || c.source || '').toLowerCase())).size;
const exact = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? 'không rõ' : EXACT.format(d); };
/* Relative times stay honest while the tab is open: every <time data-ago> is refreshed each minute. */
const timeEl = iso => `<time datetime="${esc(iso)}" data-ago="${esc(iso)}" title="${esc(exact(iso))}">${esc(ago(iso))}</time>`;

/* A measure also names the coverage item and metric it came from ("covId|metric"), so the live counters (live.js, as
   on the bento home) can refresh that number in place. */
/* A card shows a number only when it measures the page the card links to (the item titleOf picks): a story's own
   counters, or a forum thread about that same link. A cluster also holds other items (another outlet's article, a
   social post quoting it) whose counters say nothing about this headline; under it they read as this story's numbers.
   The pipeline's measurement still ranks the whole cluster; it is only not printed on a card it does not belong to.
   One forum can hold two threads in a cluster (one per link), so the measurement is matched by its value too. */
const linkKey = u => String(u || '').trim().replace(/#.*$/, '').replace(/\/+$/, '');
const cardLink = st => { const t = titleOf(st); return t.cov ? t.cov.url : st.url; };
const PREFER = ['points', 'score', 'stars', 'upvotes', 'likes', 'trending_score', 'downloads', 'comments'];
function measureOf(st) {
  const link = linkKey(cardLink(st));
  const own = link ? (st.coverage || []).filter(c => linkKey(c.url) === link) : [];
  const m = st.hot_signals && st.hot_signals.measurement;
  const mc = m && Number.isFinite(m.value) ? own.find(c => c.source === m.source && c.metrics && c.metrics[m.metric] === m.value) : null;
  if (mc) {
    return { value: m.value,
      word: METRIC[m.metric] || m.metric, where: srcName(m.source), live: mc.id ? `${mc.id}|${m.metric}` : null,
      speed: Number.isFinite(m.velocity_per_hour) && m.velocity_per_hour > 0 ? m.velocity_per_hour : null };
  }
  for (const key of PREFER) for (const c of own) {
    const v = c.metrics && c.metrics[key];
    if (typeof v === 'number' && Number.isFinite(v)) return { value: v, word: METRIC[key] || key, where: srcName(c.source), live: c.id ? `${c.id}|${key}` : null, speed: null };
  }
  return null;
}
const numB = m => `<b class="num"${m.live ? ` data-live="${esc(m.live)}"` : ''}>${fmt(m.value)}</b>`;

/* The headline a reader sees: the story's Vietnamese title, else a coverage item's Vietnamese title (paired with that
   item's own original), else the original. The old page skipped the coverage-level translation, so the lead read in
   English while a Vietnamese title sat in the data. When the headline comes from a coverage item, `cov` is that item:
   the card then names that item's source and links to that item's address, so headline, source and link agree. */
function titleOf(st) {
  const ok = (o, v) => typeof v === 'string' && v.trim() && v.trim() !== String(o || '').trim();
  if (hasEditorialSummary(st) && st.editorial_headline_vi) return { text: headlineShown(st), orig: st.title, cov: null };
  if (ok(st.title, st.title_vi)) return { text: headlineShown(st), orig: st.title, cov: null };
  for (const c of st.coverage || []) if (ok(c.title, c.title_vi)) return { text: headlineShown(c), orig: c.title, cov: c };
  return { text: headlineShown(st), orig: null, cov: null };
}
/* Feed metadata identifies machine translations; the reading view carries the original. */
const translationMark = t => !t.orig ? '' :
  `<span class="mt" aria-hidden="true" title="Bản dịch máy">Translated</span><span class="sr" lang="vi">Bản dịch máy. </span>`;

/* ==========================================================================
   "ĐÁNG ĐỌC": WHAT TO READ FIRST
   Owner, 04/10 21:35: "có một tiêu chí gì đó để người dùng nên xem cái nào? các tin tức ở đây có trọng số chưa?"
   One score per story from four signals the feed already carries. Nothing here is typed in by hand.
     attention  hot_score (percentile of the story's number within its own source; see `ranking`
                in the feed). Counted only when the story carries a measurement: without one, the feed's hot_score
                comes from "N nguồn độc lập cùng đưa", which breadth below already counts.
     breadth    independent publishers carrying the same story (uniqCoverage: one entry per publisher).
     freshness  an additional age signal, halving every halfLifeH from the newest coverage publication time.
                The whole score also halves over that period, so renewed coverage makes an older story current again.
      firstHand  a lab publishing the story itself (coverage `lab`), or the researchers' own paper (kind 'paper').
    score = (attention + breadth + freshness) x recency x (firstHand ? WORTH.firstHand : 1)
    firstHand multiplies instead of adding, so a lab's routine post with nothing else going for it (most of the
    window's 24 first-hand stories are AWS and NVIDIA tutorials) never outranks a story people are reading.
    THE WEIGHTS ARE A FIRST GUESS (04/10). They will be calibrated on a week of real snapshots: what readers open,
    what the daily edition keeps, what an editor would have chosen (plans/reports/feed-dang-doc-report.md).
    The "Cách chấm" note on the page is written from this object, so the page and the code cannot disagree.
    ========================================================================== */
/* A source's `lab` names who publishes it. Not for this one: a trending list of other people's models, whose lab
   field names the platform (Hugging Face), not the model's author. */
const NOT_FIRST_HAND = new Set(['hf-trending']);
const LAB_NAME = { openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google', meta: 'Meta', microsoft: 'Microsoft',
  nvidia: 'NVIDIA', amazon: 'Amazon', mistral: 'Mistral', xai: 'xAI', deepseek: 'DeepSeek', qwen: 'Qwen', huggingface: 'Hugging Face' };
const labOf = c => (c && (c.lab || (SRC.get(c.source) || {}).lab)) || '';
function firstHandOf(st) {
  const own = (st.coverage || []).filter(c => labOf(c) && !NOT_FIRST_HAND.has(c.source))
    .sort((a, b) => ms(a.published_at) - ms(b.published_at))[0];
  if (own) { const name = LAB_NAME[labOf(own)] || labOf(own); return { label: `${name} công bố`, why: `${name} công bố trực tiếp` }; }
  if (st.kind === 'paper') return { label: 'Bài báo gốc', why: 'bài báo gốc của nhóm nghiên cứu' };
  return null;
}

let GEN = 0;                  // the snapshot's generated_at: ages count from it, so a score can be recomputed from the file
const WORTHS = new Map();
function worthOf(st) {
  let w = WORTHS.get(st.id);
  if (w) return w;
  const meas = st.hot_signals && st.hot_signals.measurement;
  const hot = meas && Number.isFinite(st.hot_score) ? Math.max(0, st.hot_score) : 0;
  const n = nSrc(st);
  const fh = firstHandOf(st);
  if (typeof st.worth_score === 'number' && st.worth_parts) {
    w = {
      score: st.worth_score,
      parts: st.worth_parts,
      hot,
      n,
      fh,
      metric: meas ? meas.metric : null,
      evidence: !!fh || n >= 2 || hot > 0
    };
    WORTHS.set(st.id, w);
    return w;
  }
  const scored = fallbackWorth(st, GEN, hot, n, fh);
  w = { ...scored, hot, n, fh, metric: meas ? meas.metric : null, evidence: !!fh || n >= 2 || hot > 0 };
  WORTHS.set(st.id, w);
  return w;
}

/* The small label on a card: the one strongest reason it is there, or nothing when the only reason is its age. */
const DISCUSSED = new Set(['points', 'score', 'comments', 'upvotes']);
function reasonOf(st) {
  if (PICKS.has(st.id)) return { text: 'Biên tập chọn', editor: true };
  const w = worthOf(st);
  if (w.fh) return { text: w.fh.label };
  return null;
}
/* Hot is no longer a label but a flame at the start of the headline, the way a news front marks a hot story (owner,
   10/10 19:44: "ngọn lửa đó phải gắn ở tiêu đề bài viết '[ngọn lửa] tiêu đề'"). The flame and the first word stay
   together, so a wrap never leaves the flame alone on a line; a screen reader hears the reason once. */
const isHot = st => worthOf(st).hot >= WORTH.hotLabel;
const FLAME = '<svg class="flame" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="M12.2 1.5c.9 3.1 3.2 4.9 4.9 7.2 1.4 1.9 2.2 3.9 2.2 6a7.3 7.3 0 0 1-14.6 0c0-2.9 1.6-5 3.3-6.7.1 1.9.8 3.2 2.1 3.7-.5-3.7.5-7.2 2.1-10.2zM12 21.2a3.1 3.1 0 0 0 3.1-3.1c0-1.6-.9-2.7-2-3.9-.3 1-.9 1.6-1.6 1.8.1-1.3-.2-2.4-.8-3.4-1.3 1.4-1.9 2.9-1.9 4.5A3.1 3.1 0 0 0 12 21.2z"/></svg>';
function titleHTML(st, text) {
  if (!isHot(st)) return esc(text);
  const why = DISCUSSED.has(worthOf(st).metric) ? 'Đang bàn nhiều' : 'Đang được chú ý';
  const m = /^(\S+)([\s\S]*)$/.exec(String(text));
  return `<span class="sr">${why}: </span><span class="flame-lead">${FLAME}${esc(m ? m[1] : text)}</span>${esc(m ? m[2] : '')}`;
}
const reasonTag = st => {
  const r = reasonOf(st);
  return r ? `<span class="why-tag${r.editor ? ' is-editor' : ''}"${r.why ? ` title="${esc(r.why)}"` : ''}><span class="sr">Vì sao có mặt: </span>${esc(r.text)}</span>` : '';
};

/* A ranked row's facts, each kept whole; the dot between two is drawn by CSS and is clipped when a fact starts a
   line, so a wrap never leaves "·" hanging at either end. */
const whyParts = parts => parts.map(p => `<span class="why-part">${p}</span>`).join('<span class="sr">, </span>');

/* The pipeline sometimes leaves one event as two stories (two outlets, two headlines). In the five-story block that
   reads as a repeat, so a story whose headline shares most of its words with one already picked is skipped there.
   It stays in the feed below. */
const STOP = new Set(('the and for with from that this its are was has have will into over after about says said than '
  + 'then what when your their they them how why who now new via').split(' '));
const WORDS = new Map();
const titleWords = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^a-z0-9]+/).filter(x => x.length >= 3 && !STOP.has(x));
const wordsOf = st => {
  if (!WORDS.has(st.id)) WORDS.set(st.id, new Set(titleWords(st.title)));
  return WORDS.get(st.id);
};
function sameEvent(a, b) {
  const A = wordsOf(a), B = wordsOf(b);
  if (!A.size || !B.size) return false;
  let k = 0;
  A.forEach(x => { if (B.has(x)) k++; });
  return k / (A.size + B.size - k) >= WORTH.sameEvent;
}

const rankTime = st => ms(st.latest_coverage_at || st.published_at);
const byWorth = (a, b) => (Number.isFinite(b.importance_weight) ? b.importance_weight : worthOf(b).score)
  - (Number.isFinite(a.importance_weight) ? a.importance_weight : worthOf(a).score)
  || rankTime(b) - rankTime(a);
const byNew = (a, b) => rankTime(b) - rankTime(a);
const pinFirst = (a, b) => (PICKS.has(b.id) ? 1 : 0) - (PICKS.has(a.id) ? 1 : 0);
/* Every list on the page goes through here: editor picks first, then the reader's chosen order. */
const ordered = list => [...list].sort((a, b) => pinFirst(a, b) || (sortMode === 'new' ? byNew : byWorth)(a, b));


/* One event, told once on the first screen (owner, 10/10 21:01): the top row skips any story that is the same event as
   one shown in "Vừa đăng", and its lead and cards are different events among themselves (the higher-ranked one stays;
   the next eligible story fills the place). Same event, strongest signal first:
     1. the pipeline's own identity: the same story id, or one listed in the other's `aliases` (merged clusters);
     2. a shared address: any article or discussion URL that both stories' coverage carries;
     3. the cluster's own wording: at least four of the newer headline's words, and 60% of the shorter word set, appear
        across every headline the other story's coverage carries (each outlet titles one event differently, so one
        title against one title misses it: "Rogue Anthropic AI agent gave police fake tip…" shares 0.20 with
        TechCrunch's title but 0.70 with that cluster's coverage); the block's own title check (sameEvent) also counts. */
const urlsOf = st => new Set([st.url, ...(st.coverage || []).flatMap(c => [c && c.url, c && c.discussion_url])].filter(Boolean));
const coverageWords = st => new Set([st.title, ...(st.coverage || []).map(c => c && c.title)].flatMap(titleWords));
function oneEvent(a, b) {
  if (a.id === b.id || asArray(a.aliases).includes(b.id) || asArray(b.aliases).includes(a.id)) return true;
  const ua = urlsOf(a);
  for (const u of urlsOf(b)) if (ua.has(u)) return true;
  const A = coverageWords(a), B = coverageWords(b);
  let k = 0;
  A.forEach(x => { if (B.has(x)) k++; });
  if (k >= 4 && k / Math.min(A.size, B.size) >= 0.6) return true;
  return sameEvent(a, b);
}

/* ==========================================================================
   THE IMAGE SEAM. Every story picture comes from pickImage(st).
   Returns {src, via, kind}: kind 'photo' (an editorial picture: text may sit on it), 'graphic' (a generated card such
   as GitHub's social preview: text goes below it), or 'cover' (no published picture; drawn from data, see coverFor).
   Screened stories use story.image or a factual cover. IMAGE_PROVIDERS serve unscreened archives only.
   ========================================================================== */
const KIND_OF_VIA = { 'feed-media': 'photo', 'og:image': 'photo', 'linked-article': 'photo', 'youtube': 'photo',
  'github-social': 'graphic', 'hf-thumbnail': 'graphic', 'ai': 'photo' };
const asPick = (src, via) => ({ src, via, kind: KIND_OF_VIA[via] || 'photo' });

function fromVerifiedMap(st) {
  for (const u of [st.url, ...(st.coverage || []).map(c => c.url)]) {
    const v = u && IMG[u];
    if (v && v.src) return asPick(v.src, v.via || 'og:image');
  }
  return null;
}
function fromFeedMedia(st) {
  for (const c of st.coverage || []) for (const m of c.media || []) {
    if ((m.type === 'image' || /^image\//.test(m.mime_type || '')) && /^https:\/\//.test(m.url || '')) return asPick(m.url, 'feed-media');
  }
  return null;
}
/* Pictures a source publishes at a predictable address. The fetcher verified these for the snapshot it saw; the
   client derives them too, so stories that arrived after that run still get them. A broken one falls back to the cover. */
function fromSourceAddress(st) {
  const yt = ytIdOf({ coverage: [{ url: st.url }, ...(st.coverage || [])] });
  if (yt) return asPick(`https://i.ytimg.com/vi/${yt}/hqdefault.jpg`, 'youtube');
  for (const u of [st.url, ...(st.coverage || []).map(c => c.url)]) {
    const g = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(u || '');
    if (g && !['orgs', 'topics', 'features', 'sponsors'].includes(g[1])) return asPick(`https://opengraph.githubassets.com/1/${g[1]}/${g[2]}`, 'github-social');
    const p = /^https:\/\/huggingface\.co\/papers\/([\w.-]+)\/?$/.exec(u || '');
    if (p) return asPick(`https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/${p[1]}.png`, 'hf-thumbnail');
    const h = /^https:\/\/huggingface\.co\/(?:(datasets|spaces)\/)?([\w.-]+)\/([\w.-]+)\/?$/.exec(u || '');
    if (h && !['papers', 'blog', 'docs', 'api'].includes(h[2])) return asPick(`https://cdn-thumbnails.huggingface.co/social-thumbnails/${h[1] || 'models'}/${h[2]}/${h[3]}.png`, 'hf-thumbnail');
  }
  return null;
}
function fromAIProvider(st) {
  if (st.image && st.image.via === 'ai' && st.image.src) return asPick(st.image.src, 'ai');
  const v = IMG[`ai:${st.id}`];
  if (v && v.src) return asPick(v.src, 'ai');
  return null;
}
const IMAGE_PROVIDERS = [fromVerifiedMap, fromFeedMedia, fromSourceAddress, fromAIProvider];
/* An AI or stock provider goes at the end of this list: after every published picture, before the cover. */

const PICKED = new Map();
function pickImage(st) {
  if (PICKED.has(st.id)) return PICKED.get(st.id);
  let r = null;
  if (st.image && st.image.src) {
    r = { src: st.image.src, via: st.image.via, kind: st.image.kind || KIND_OF_VIA[st.image.via] || 'photo' };
    if (r.via === 'cover') { r.kind = 'cover'; r.tall = st.image.tall || st.image.src; }
  } else if (!st.image_screened) {
    for (const p of IMAGE_PROVIDERS) { r = p(st); if (r) break; }
  }
  if (!r) r = coverPick(st);
  PICKED.set(st.id, r);
  return r;
}
const coverPick = st => ({ src: null, via: 'cover', kind: 'cover', cover: coverFor(st) });

/* ---------- covers: an image-sized picture made of the story's own facts ---------- */
/* Source colours (OKLCH hue, chroma, lightness). Dark enough that white text passes contrast. */
const BRAND = {
  'hacker-news': { h: 45, c: 0.15 }, 'lobsters': { h: 27, c: 0.12 }, 'github': { h: 255, c: 0.02, l: 0.30 },
  'huggingface': { h: 88, c: 0.11, l: 0.40 }, 'amazon': { h: 255, c: 0.04, l: 0.32 },
  'openai': { h: 265, c: 0.006, l: 0.24 }, 'wired': { h: 265, c: 0.006, l: 0.24 }, 'bloomberg': { h: 265, c: 0.006, l: 0.24 },
  'techcrunch': { h: 142, c: 0.13 }, 'ars-technica': { h: 40, c: 0.15 }, 'vnexpress': { h: 2, c: 0.13 },
  'google': { h: 260, c: 0.14 }, 'meta': { h: 262, c: 0.16 }, 'nvidia': { h: 128, c: 0.15, l: 0.40 },
};
function coverFor(st) {
  const c0 = covsOf(st)[0] || {};
  const s = SRC.get(c0.source) || {};
  const pub = c0.publisher || s.publisher || '';
  const name = srcName(c0.source) || pub || hostOf(st.url) || 'Halcyon';
  const b = BRAND[pub] || { h: monoHue(name), c: 0.07, l: 0.40 };
  const m = measureOf(st), n = nSrc(st);
  let num = null, word;
  if (m) { num = fmt(m.value); word = `${m.word}${m.where ? ` trên ${m.where}` : ''}`; }
  else if (n > 1) { num = String(n); word = 'nguồn cùng đưa tin'; }
  else word = KIND[st.kind] || 'Bài viết';
  return { face: faceOfStory(st, SRC), name, num, word, glyph: monogram(name), h: b.h, c: b.c, l: b.l ?? 0.42 };
}
const coverStyle = cv => `--cv-l:${cv.l};--cv-c:${cv.c};--cv-h:${cv.h}`;
const miniCover = st => { const cv = coverFor(st); return `<span class="cover is-mini" style="${coverStyle(cv)}" aria-hidden="true"><span class="cover-glyph">${esc(cv.glyph)}</span></span>`; };

/* ---------- calendar: the bento home's targets, the same split control ---------- */
const eventOf = st => asArray(D && D.events).find(e => e.url === st.url || e.title === st.title) || null;
const eventCal = e => ({ uid: e.id, title: String(e.title), url: e.url, location: e.location, timezone: e.timezone,
  startDate: e.start_date, endDate: e.end_date,
  startAt: e.time_precision === 'exact' ? e.start_at : null, endAt: e.time_precision === 'exact' ? e.end_at : null,
  note: verifiedNote(e.verified_at, e.source_url) });
function calOf(st) {
  if (!st) return null;
  const e = eventOf(st);
  if (e) return eventCal(e);
  const c = (st.coverage || []).find(c => c.status === 'upcoming' && c.start_at && c.time_precision !== 'relative');
  return c ? { uid: c.id, title: c.title, url: c.url, startAt: c.start_at, endAt: null, note: c.source ? `Buổi phát trực tiếp của ${srcName(c.source)}` : '' } : null;
}
const liveCal = v => v && v.status === 'upcoming' && v.start_at && v.time_precision !== 'relative'
  ? { uid: v.video_id, title: v.title, url: v.url, startAt: v.start_at, endAt: null, note: v.channel ? `Buổi phát trực tiếp của ${v.channel}` : '' } : null;
/* On the front page's event card (card = true) the Google button is the card's one filled action and names itself in
   Vietnamese: "Google Lịch", with "Thêm vào" before it where the card is wide enough. */
function calButtons(cal, attr, label, card = false) {
  if (!cal || !canCalendar(cal)) return '';
  const google = card ? '<span><span class="calbtn-add">Thêm vào </span>Google Lịch</span>' : '<span>Google<span class="calbtn-long"> Calendar</span></span>';
  return `<span class="calbtn" role="group" aria-label="Thêm ${esc(label)} vào lịch">
    <a class="calbtn-g" href="${esc(gcalURL(cal))}" target="_blank" rel="noopener" aria-label="Thêm vào Google ${card ? 'Lịch' : 'Calendar'}">${icon('i-cal')}${google}</a>
    <button class="calbtn-ics" ${attr} title="Tải tệp .ics cho Apple Calendar, Outlook">.ics</button></span>`;
}
function addToCalendar(ev) {
  if (!ev || !canCalendar(ev)) { toast('Sự kiện này chưa có ngày xác minh nên chưa thêm vào lịch được'); return; }
  try { downloadIcs(ev); } catch { toast('Không tạo được tệp lịch cho sự kiện này'); return; }
  toast('Đã tạo tệp lịch .ics. Mở tệp để thêm vào lịch của bạn');
}

/* ---------- a story's detail: what the bento home's sheet showed, opened in place under the card ---------- */
function metricsHTML(c) {
  return Object.entries(c.metrics || {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
    .map(([k, v]) => `<b class="num" data-live="${esc(c.id)}|${esc(k)}">${fmt(v)}</b> ${esc(METRIC[k] || k)}`).join(' · ');
}
function hotReasonHTML(st) {
  if (!st.hot_reason) return '';
  return esc(st.hot_reason).replace(/([a-z0-9][a-z0-9-]*):\s*/g, (m, id) => SRC.has(id) ? `<b>${esc(srcName(id))}</b> ` : m);
}
function detailHTML(st) {
  const covs = [...covsOf(st)].sort((a, b) => ms(a.published_at) - ms(b.published_at));
  const sum = shown(st.summary, st.summary_vi);
  const e = eventOf(st);
  const facts = [
    st.hot_score != null && st.hot_reason ? `<p class="dt-hot">Nóng vì ${hotReasonHTML(st)}</p>` : '',
    sum ? `<p class="dt-sum"${langAttr(sum)}>${esc(sum)}</p>` : '',
    e ? `<p class="dt-ev">${esc(eventWhen(e))}${e.verified_at ? ` · xác minh ${esc(e.verified_at)}` : ''}</p>` : '',
    st.time_basis === 'repository_created' ? '<p class="dt-ev">Ngày ghi là ngày tạo kho mã, không phải ngày phát hành.</p>' : '',
  ].join('');
  const artifacts = (st.related_artifacts || []).filter(a => a && a.url && a.title);
  const related = artifacts.length ? `<p class="dt-h">Tài nguyên liên quan</p><ul class="dt-src">${artifacts.map(a =>
    `<li><a class="cov-t" href="${esc(safe(a.url))}" target="_blank" rel="noopener">${esc(a.title)}</a></li>`).join('')}</ul>` : '';
  return `${facts}${related}<p class="dt-h">Các nguồn, theo thời gian</p><ul class="dt-src">${covs.map(c => {
    const ct = typeof c.title_vi === 'string' && c.title_vi.trim() ? c.title_vi.trim() : String(c.title || '');
    const mx = metricsHTML(c);
    return `<li><span class="cov-src">${esc(covName(c) || hostOf(c.url))}${c.published_at ? ` · ${timeEl(c.published_at)}` : ''}</span>
      <a class="cov-t" href="${esc(safe(c.url))}" target="_blank" rel="noopener" data-read="${esc(st.id)}"${langAttr(ct)}>${esc(ct)}</a>
      ${mx || c.discussion_url ? `<span class="cov-m">${mx}${mx && c.discussion_url ? ' · ' : ''}${c.discussion_url ? `<a href="${esc(safe(c.discussion_url))}" target="_blank" rel="noopener" data-read="${esc(st.id)}">Thảo luận</a>` : ''}</span>` : ''}</li>`;
  }).join('')}</ul>`;
}
/* ---------- story modal (the captain's approval 06/10 04:50: one way to see detail) ---------- */
let currentModalStoryId = null;
let lastScrollY = 0;
let lastFocusedEl = null;

function syncModalSaveState() {
  if (!currentModalStoryId) return;
  const isSaved = savedHas(currentModalStoryId);
  const btns = [document.getElementById('story-modal-save'), document.getElementById('story-act-save')];
  btns.forEach(b => {
    if (b) {
      b.classList.toggle('is-saved', isSaved);
      b.setAttribute('aria-label', isSaved ? 'Bỏ lưu bài viết' : 'Lưu bài viết');
      b.title = isSaved ? 'Bỏ lưu' : 'Lưu đọc sau (phím S)';
    }
  });
}

function openStoryModal(id, opts = {}) {
  const story = STORY_ANY.get(id);
  if (!story) {
    toast('Tin này không còn trong bản tin hiện tại');
    return;
  }
  const dialog = document.getElementById('story-dialog');
  const body = document.getElementById('story-dialog-body');
  const scroller = document.getElementById('story-dialog-scroller');
  if (!dialog || !body) return;

  currentModalStoryId = id;
  lastScrollY = window.scrollY;
  lastFocusedEl = document.activeElement;

  body.innerHTML = renderStoryHTML(story, SRC, {
    isModal: true,
    isSaved: savedHas(id)
  });

  syncModalSaveState();

  if (scroller) scroller.scrollTop = 0;

  $('#top')?.setAttribute('aria-hidden', 'true');
  $('#bar')?.setAttribute('aria-hidden', 'true');

  if (!dialog.open) {
    dialog.showModal();
  }

  const closeBtn = document.getElementById('story-modal-close');
  if (closeBtn) {
    closeBtn.focus({ preventScroll: true });
  }

  markRead(id);

  if (opts.pushHistory !== false && !opts.fromHistory) {
    const targetUrl = `#tin/${encodeURIComponent(id)}`;
    history.pushState({ storyModal: id, scrollY: lastScrollY }, '', targetUrl);
  }
}

function closeStoryModal(opts = {}) {
  const dialog = document.getElementById('story-dialog');
  if (!dialog || !dialog.open) return;

  dialog.close();
  $('#top')?.removeAttribute('aria-hidden');
  $('#bar')?.removeAttribute('aria-hidden');

  const prevScroll = lastScrollY;
  const prevFocus = lastFocusedEl;
  currentModalStoryId = null;

  if (!opts.fromHistory) {
    if (history.state && history.state.storyModal) {
      history.back();
    } else {
      const cleanUrl = location.pathname.replace(/\/tin\/[^/]+\/?$/, '/') || './';
      history.replaceState(null, '', cleanUrl);
    }
  }

  if (Number.isFinite(prevScroll)) {
    window.scrollTo({ top: prevScroll, behavior: 'instant' });
  }

  if (prevFocus && typeof prevFocus.focus === 'function') {
    prevFocus.focus({ preventScroll: true });
  }
}

function toggleDetail(btn, open) {
  const st = STORY_ANY.get(btn.dataset.cov);
  if (!st) return;
  openStoryModal(btn.dataset.cov);
}

/* ---------- tile: live and upcoming ---------- */
/* Old snapshots without timezone keep their Vietnam fallback. New curated rows
   require IANA zones; each boundary uses its own date's offset, including DST. */
function eventSpan(e) {
  const exact = e.time_precision === 'exact';
  const timezone = e.timezone ?? TZ;
  const start = exact && e.start_at ? Date.parse(e.start_at) : dateStart(e.start_date, timezone);
  let end = exact && e.end_at ? Date.parse(e.end_at) : NaN;
  if (!Number.isFinite(end)) end = dateStart(nextDay(e.end_date || e.start_date), timezone);
  return { start, end };
}
function eventWhen(e) {
  const range = eventRange(e.start_date, e.end_date);
  if (e.time_precision !== 'exact' || !e.start_at) {
    return [range, e.location, 'chưa rõ giờ khai mạc'].filter(Boolean).join(' · ');
  }
  const timezone = e.timezone ?? TZ, start = new Date(e.start_at);
  const localTime = new Intl.DateTimeFormat('vi-VN', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(start);
  const place = String(e.location || timezone).split(',')[0].trim();
  // Include the Vietnam date if conversion crosses a calendar day.
  const vnDate = dayKey(start);
  const vn = `${hhmm(start)}${vnDate !== e.start_date ? ` ngày ${eventRange(vnDate, vnDate)}` : ''} giờ Việt Nam`;
  return `${range} · ${localTime} giờ ${place}${timezone !== TZ ? ` (${vn})` : ''}`;
}
function countdownParts(start, end, now) {
  if (!Number.isFinite(start)) return null;
  if (Number.isFinite(end) && now >= end) return { state: 'over' };
  if (now >= start) return { state: 'on' };
  const t = Math.floor((start - now) / 1000);
  return { state: 'soon', d: Math.floor(t / 86400), h: Math.floor(t % 86400 / 3600), m: Math.floor(t % 3600 / 60), s: t % 60 };
}
// Words, to the minute: what a screen reader hears.
function countdownWords(p, num = x => x) {
  if (p.d) return `${num(p.d)} ngày${p.h ? ` ${num(p.h)} giờ` : ''}`;
  if (p.h) return `${num(p.h)} giờ${p.m ? ` ${num(p.m)} phút` : ''}`;
  return p.m ? `${num(p.m)} phút` : 'dưới 1 phút';
}
const countdownSR = p => p.state === 'on' ? 'Đang diễn ra' : p.state === 'over' ? 'Đã kết thúc' : `Còn ${countdownWords(p)}`;
/* A stream about to start ("Sắp phát"): once its scheduled time has passed and it is still not on air, it says
   exactly that ("due"); it never borrows the events' "on" face, which would claim it is live. */
/* A day or more away, the days are calendar days in Vietnam (cal), as the card's own date line reads them: a stream
   on 14/11 at 03:00 is "3 ngày nữa" on 11/11 at 03:15, although 2 days 23 hours remain. */
function streamParts(start, now) {
  if (Number.isFinite(start) && now >= start) return { state: 'due' };
  const p = countdownParts(start, NaN, now);
  if (p && p.d) p.cal = Math.round((Date.parse(dayKey(new Date(start))) - Date.parse(dayKey(new Date(now)))) / 864e5);
  return p;
}
const streamSR = p => p.state === 'due' ? 'Đã tới giờ phát, chưa lên sóng' : p.cal ? `Còn ${p.cal} ngày` : countdownSR(p);
const streamFace = p => p.state === 'due' ? '<b class="ev-n is-word">Sắp bắt đầu</b>' : heroFace(p.cal ? { ...p, d: p.cal } : p, null, true);
/* One timer for every countdown on the page: each second (each minute when motion is reduced), only while the page
   is visible and a countdown is on it. */
let cdTimer = 0;
function tickCountdowns() {
  const now = Date.now();
  for (const el of document.querySelectorAll('.cd[data-cd]')) {
    const start = Number(el.dataset.cd), end = Number(el.dataset.cdEnd);
    // The front card's large number ("hero"), a stream's ("stream": the same face with its minutes, and its own
    // state past the hour) and the schedule rows ("row") each keep their face.
    const kind = el.dataset.cdKind || '';
    const p = kind === 'stream' ? streamParts(start, now) : countdownParts(start, end, now);
    if (!p) continue;
    const plan = kind === 'hero' ? rulerPlan(start, end, now, el.dataset.cdTz || TZ) : null;
    const face = kind === 'hero' ? heroFace(p, plan) : kind === 'stream' ? streamFace(p) : rowFace(p);
    const sr = kind === 'stream' ? streamSR(p) : countdownSR(p);
    if (el.lastElementChild.dataset.f !== face) { el.lastElementChild.innerHTML = face; el.lastElementChild.dataset.f = face; }
    if (el.firstElementChild.textContent !== sr) el.firstElementChild.textContent = sr;
    el.className = `${kind === 'row' ? 'ev-row-d' : 'ev-count'} cd is-${p.state}`;
    const ruler = kind === 'hero' ? el.nextElementSibling : null;
    if (ruler && ruler.matches('.ev-ruler')) {
      const marks = rulerInner(plan, ruler.dataset.range, ruler.dataset.last);
      if (ruler.dataset.f !== marks) { ruler.innerHTML = marks; ruler.dataset.f = marks; }
    }
  }
}
function scheduleCountdown() {
  clearTimeout(cdTimer);
  cdTimer = 0;
  if (document.hidden || !document.querySelector('.cd[data-cd]')) return;
  tickCountdowns();
  const step = RM.matches ? 60000 : 1000;
  cdTimer = setTimeout(scheduleCountdown, step - (Date.now() % step) + 15);
}
/* ---------- the stream player (trinh-phat.js) ----------
   A stream with a YouTube id plays in Halcyon; its link still points at YouTube, so a new-tab click, a middle click or
   a page without the player keeps today's behaviour. */
// The new tab sets this false (extension/sync-site.py): YouTube refuses an embed whose page sends no referrer, and a
// chrome-extension:// page sends none (the player shows "Video player configuration error"), so there a stream stays
// a link to YouTube.
const PLAYER_ON = false;
let player = null;
const playAttr = it => PLAYER_ON && playable(it) ? ` data-play="${esc(it.video_id)}" aria-haspopup="dialog"` : '';
function playerHTML(it) {
  const live = it.status === 'live';
  const when = live ? '<span class="cd-dot" aria-hidden="true"></span>Trực tiếp'
    : esc(it.status === 'upcoming' ? scheduleText(it.time_text) : streamedAge(it.time_text) || 'Đã phát');
  return `<div class="player-frame" data-player-frame></div>
    <div class="player-text">
      <p class="player-k${live ? ' is-live' : ''}">${when}${it.channel ? ` · ${esc(it.channel)}` : ''}</p>
      <h2 class="player-title" id="player-title"${langAttr(it.title)}>${esc(it.title || 'Video')}</h2>
      <div class="player-acts">
        <a class="player-yt" href="${esc(safe(it.url) === '#' ? watchURL(it) : safe(it.url))}" target="_blank" rel="noopener">${icon('i-out')}Mở trên YouTube</a>
        ${it.status === 'upcoming' ? calButtons(liveCal(it), `data-cal-live="${esc(it.video_id || '')}"`, it.title) : ''}
      </div>
    </div>`;
}
function playStream(id, from) {
  const it = asArray(D && D.live).find(v => v.video_id === id);
  return !!(it && player && player.open(it, playerHTML(it), from));
}
/* ---------- "Sự kiện" (#sap-toi): "Ba thì", live now, coming next, missed this week ----------
   Captain, 11/11 ~01:50: "A duyệt 3 thì" (design/su-kien/trang-su-kien.html). Every item leads with its time. A stream
   on air is the page's one coral surface; a stream about to start and every event speak the "Hai mươi lăm" card's grammar
   (heroFace, rulerInner): a large number of time left, a quiet caption, the calendar pair; the events share one day
   axis, so the editions of one conference read against each other without a word; the replays of the last 7 days close
   it. A phone stacks the same parts: đang, sắp, the events, đã. No stream at all is one calm line. */
const STREAM_KEEP_MS = 7 * 864e5;            // the collector keeps an ended stream for 7 days (radar/youtube.py)
const streamTitle = v => String(v.title_vi || v.title || 'Buổi phát');
const streamThumb = v => v.thumbnail || (v.video_id ? `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg` : '');
/* An ended stream stays while it ended within the last 7 days: by its end, its start, or YouTube's "Streamed 3d ago". */
function streamFresh(v, now) {
  const t = Date.parse(v.end_at || v.start_at || '');
  if (Number.isFinite(t)) return t <= now && now - t <= STREAM_KEEP_MS;
  const m = /^Streamed (\d+)\s*(second|minute|hour|day|s|m|h|d)s? ago$/i.exec(v.time_text || '');
  if (!m) return false;
  const unit = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[m[2][0].toLowerCase()];
  return Number(m[1]) * unit <= STREAM_KEEP_MS;
}
function streamsNow(now = Date.now()) {
  const all = asArray(D && D.live).filter(v => v && (v.title || v.title_vi));
  const at = v => Date.parse(v.start_at || '') || Infinity;
  const ended = v => Date.parse(v.end_at || v.start_at || '') || 0;
  return {
    live: all.filter(v => v.status === 'live'),
    soon: all.filter(v => v.status === 'upcoming').sort((a, b) => at(a) - at(b)),
    past: all.filter(v => v.status === 'ended' && streamFresh(v, now)).sort((a, b) => ended(b) - ended(a)),
  };
}
/* "hôm nay", "ngày mai", "hôm qua", else the date: a stream's day as read in Vietnam. */
function dayWord(t, now) {
  const d = dayKey(new Date(t)), diff = Math.round((Date.parse(d) - Date.parse(dayKey(new Date(now)))) / 864e5);
  return diff === 0 ? 'hôm nay' : diff === 1 ? 'ngày mai' : diff === -1 ? 'hôm qua' : eventRange(d, d);
}
/* A stream's picture: the 16:9 frame whole (YouTube's 4:3 file carries black bars above and below, which the frame
   crops), centred on a dark screen as tall as the space it is given. The one reusable piece this page adds. */
const screenHTML = v => {
  const src = streamThumb(v);
  return `<span class="bt-screen"><span class="bt-frame">${src ? `<img src="${esc(src)}" alt="" width="480" height="360" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span><span class="bt-play" aria-hidden="true">${icon('i-play')}</span></span>`;
};
/* Short rows under a card: the front card's schedule rows (.ev-more), plain text with the wait or the age at the right. */
const rowsHTML = (label, rows) => rows.length ? `<ol class="ev-more" aria-label="${esc(label)}">${rows.map(r =>
  `<li><a class="ev-row list-row" href="${esc(safe(r.url))}" target="_blank" rel="noopener"${r.attr || ''}><span class="ev-row-text"><span class="ev-row-t"${langAttr(r.t)}>${esc(r.t)}</span><span class="ev-row-m">${esc(r.m)}</span></span>${r.d || ''}</a></li>`).join('')}</ol>` : '';

function baLiveHTML(list, now) {
  const [v, ...also] = list;
  const since = x => { const s = Date.parse(x.start_at || ''); return Number.isFinite(s) ? `từ ${hhmm(new Date(s))}${dayWord(s, now) === 'hôm nay' ? '' : ` ${dayWord(s, now)}`}` : ''; };
  const t = streamTitle(v), meta = [v.channel, since(v)].filter(Boolean).join(' · ');
  const more = also.length ? `<ul class="bt-live-more" aria-label="Cũng đang phát">${also.map(x => `<li><a class="bt-live-row" href="${esc(safe(x.url))}" target="_blank" rel="noopener"${playAttr(x)}>
      <span class="bt-live-row-t"${langAttr(streamTitle(x))}><span class="bt-dot" aria-hidden="true"></span><span class="sr">Đang phát: </span>${esc(streamTitle(x))}</span>
      <span class="bt-live-row-m">${esc([x.channel, since(x)].filter(Boolean).join(' · '))}</span></a></li>`).join('')}</ul>` : '';
  return `<article class="bt-live" aria-labelledby="bt-live-h">
    <div class="bt-live-text">
      <p class="bt-eyebrow"><span class="bt-dot" aria-hidden="true"></span>Đang phát</p>
      <h3 class="bt-live-t" id="bt-live-h"${langAttr(t)}>${esc(t)}</h3>
      ${meta ? `<p class="bt-live-m">${esc(meta)}</p>` : ''}
      ${more}
      <a class="bt-live-go" href="${esc(safe(v.url))}" target="_blank" rel="noopener"${playAttr(v)}>${icon('i-play')}Xem ngay</a>
    </div>
    <a class="bt-live-shot" href="${esc(safe(v.url))}" target="_blank" rel="noopener"${playAttr(v)} tabindex="-1" aria-hidden="true">${screenHTML(v)}</a>
  </article>`;
}
function baNextHTML(list, now) {
  const [v, ...rest] = list;
  const t = streamTitle(v), start = Date.parse(v.start_at || '');
  const p = streamParts(start, now);
  const count = p ? `<p class="ev-count cd is-${p.state}" data-cd="${start}" data-cd-end="NaN" data-cd-kind="stream"><span class="sr">${streamSR(p)}</span><span class="cd-face" aria-hidden="true">${streamFace(p)}</span></p>` : '';
  const when = s => Number.isFinite(s) ? `${hhmm(new Date(s))} ${dayWord(s, now)}` : null;
  const meta = [v.channel, when(start) || scheduleText(v.time_text)].filter(Boolean).join(' · ');
  const rows = rest.slice(0, 2).map(x => ({ url: x.url, t: streamTitle(x), attr: playAttr(x),
    m: [x.channel, when(Date.parse(x.start_at || '')) || scheduleText(x.time_text)].filter(Boolean).join(' · ') }));
  return `<article class="msn-card msn-ev bt-next" aria-labelledby="bt-next-h">
    <h3 class="bt-eyebrow">Sắp phát</h3>${count}
    <a class="bt-what" href="${esc(safe(v.url))}" target="_blank" rel="noopener"${playAttr(v)}>
      <span class="bt-thumb">${screenHTML(v)}</span>
      <span class="bt-name" id="bt-next-h"${langAttr(t)}>${esc(t)}</span><span class="bt-meta">${esc(meta)}</span></a>
    ${calButtons(liveCal(v), `data-cal-live="${esc(v.video_id || '')}"`, t, true)}
    ${rowsHTML('Buổi phát tiếp theo', rows)}
  </article>`;
}
function baRecentHTML(list, now) {
  const [v, ...rest] = list;
  const t = streamTitle(v);
  const aired = x => { const s = x.end_at || x.start_at; return s ? ago(s, now) : streamedAge(x.time_text) || 'Đã phát'; };
  const rows = rest.slice(0, 3).map(x => ({ url: x.url, t: streamTitle(x), attr: playAttr(x), m: [x.channel, aired(x)].filter(Boolean).join(' · ') }));
  return `<h2 class="band-title bt-h-recent">Phát gần đây</h2>
    <article class="msn-card bt-recent${rest.length ? ' has-more' : ''}" aria-labelledby="bt-recent-h">
    <h3 class="bt-eyebrow" id="bt-recent-h">Phát gần đây</h3>
    <a class="bt-first" href="${esc(safe(v.url))}" target="_blank" rel="noopener"${playAttr(v)}>${screenHTML(v)}
      <span class="bt-name"${langAttr(t)}>${esc(t)}</span><span class="bt-meta">${esc([v.channel, aired(v)].filter(Boolean).join(' · '))}</span></a>
    ${rowsHTML('Phát trước đó', rows)}
  </article>`;
}
/* The events on one day axis: today is the first tick, every event's own days are coral at their distance from it, and
   one scale holds them all (a day per tick, or a week, or a month past RULER_MAX ticks, as on the front card). */
function baAxisHTML(items) {
  const spans = items.map(x => {
    const on = x.plan.state === 'on';
    return { ...x, from: on ? 0 : x.plan.days, len: on ? x.plan.span - x.plan.day + 1 : x.plan.span, on };
  });
  const days = Math.max(...spans.map(s => s.from + s.len));
  const unit = days <= RULER_MAX ? 1 : Math.ceil(days / 7) <= RULER_MAX ? 7 : 30;
  const at = s => ({ f: s.on ? 0 : Math.max(1, Math.ceil(s.from / unit)), l: Math.max(1, Math.round(s.len / unit)) });
  const total = Math.max(...spans.map(s => { const a = at(s); return a.f + a.l; }));
  const last = items.reduce((m, x) => (x.e.end_date || x.e.start_date) > m ? (x.e.end_date || x.e.start_date) : m, '');
  const scale = unit === 7 ? 'Mỗi vạch 1 tuần' : unit === 30 ? 'Mỗi vạch 1 tháng' : 'Hôm nay';
  return `<ol class="bt-lanes">${spans.map(s => {
    const { f, l } = at(s), e = s.e;
    const ticks = Array.from({ length: total }, (_, i) => i >= f && i < f + l ? '<i class="is-on"></i>' : i === 0 ? '<i class="is-now"></i>' : i >= f + l ? '<i class="is-gap"></i>' : '<i></i>').join('');
    const p = countdownParts(s.start, s.end, Date.now());
    const cal = eventCal(e);
    return `<li class="bt-lane"><a class="bt-lane-n list-row" href="${esc(safe(e.url))}" target="_blank" rel="noopener"><span class="bt-lane-t"${langAttr(e.title)}>${esc(e.title)}</span><span class="bt-lane-m">${esc(e.location || '')}</span></a>
      <span class="ev-ticks bt-ticks" aria-hidden="true">${ticks}</span>
      <span class="bt-lane-d"><b>${esc(eventShort(e.start_date, e.end_date))}</b>${p ? `<span class="ev-row-d cd is-${p.state}" data-cd="${s.start}" data-cd-end="${s.end}" data-cd-kind="row"><span class="sr">${countdownSR(p)}</span><span class="cd-face num" aria-hidden="true">${rowFace(p)}</span></span>` : ''}</span>
      ${canCalendar(cal) ? `<a class="bt-lane-cal" href="${esc(gcalURL(cal))}" target="_blank" rel="noopener" aria-label="Thêm ${esc(e.title)} vào Google Lịch">${icon('i-cal')}</a>` : '<span></span>'}</li>`;
  }).join('')}</ol>
    <div class="ev-legend bt-legend" aria-hidden="true"><span>${scale}</span><span>${esc(eventShort(last))}</span></div>`;
}
function baEventsHTML(now) {
  const items = upcomingEvents().map(e => {
    const { start, end } = eventSpan(e);
    return { e, start, end, plan: rulerPlan(start, end, now, e.timezone ?? TZ) };
  }).filter(x => x.plan);
  if (!items.length) return '<p class="bt-calm" role="status">Chưa có sự kiện nào sắp diễn ra.</p>';
  const { e, start, end, plan } = items[0];
  const st = asArray(D.stories).find(s => s.url === e.url || s.title === e.title);
  const p = countdownParts(start, end, now), zone = e.timezone ?? TZ;
  const range = eventShort(e.start_date, e.end_date), last = eventShort(e.end_date || e.start_date);
  const meta = [eventRange(e.start_date, e.end_date), e.location].filter(Boolean).join(' · ');
  const note = p && p.state === 'soon' ? eventOpens(e) : '';
  return `<article class="msn-card msn-ev bt-events" aria-label="Các sự kiện sắp diễn ra"><div class="bt-ev-in">
    <div class="ev-next bt-lead${st ? ` ${statusClass(st)}` : ''}"${st ? ` data-sid="${esc(st.id)}"` : ''}>
      <p class="ev-count cd is-${p.state}" data-cd="${start}" data-cd-end="${end}" data-cd-kind="hero" data-cd-tz="${esc(zone)}"><span class="sr">${countdownSR(p)}</span><span class="cd-face" aria-hidden="true">${heroFace(p, plan)}</span></p>
      <div class="ev-ruler" aria-hidden="true" data-range="${esc(range)}" data-last="${esc(last)}">${rulerInner(plan, range, last)}</div>
      <a class="ev-link" href="${esc(safe(e.url))}" target="_blank" rel="noopener"${st ? ` data-read="${esc(st.id)}"` : ''}>
        <span class="ev-name"${langAttr(e.title)}>${st ? markHTML(st) : ''}${esc(e.title)}</span><span class="ev-meta">${esc(meta)}</span>${note ? `<span class="ev-note">${esc(note)}</span>` : ''}</a>
      ${calButtons(eventCal(e), st ? `data-cal="${esc(st.id)}"` : `data-cal-ev="${esc(e.id)}"`, e.title, true)}
      ${evMoreHTML(items.slice(1).map(x => x.e))}
    </div>
    <div class="bt-axis">${baAxisHTML(items)}</div>
  </div></article>`;
}
function renderBaThi() {
  if (!D) return '';
  const now = Date.now(), s = streamsNow(now);
  const any = s.live.length || s.soon.length || s.past.length;
  const soon = s.soon;
  const streams = any
    ? `${s.live.length ? baLiveHTML(s.live, now) : ''}${soon.length ? baNextHTML(soon, now) : ''}${s.past.length ? baRecentHTML(s.past, now) : ''}`
    : '<p class="bt-calm" role="status">Tuần này chưa có buổi phát nào.</p>';
  const cards = [s.live.length, soon.length, s.past.length].filter(Boolean).length;
  // Only replays: on a phone they move under the events with their own heading, so "Phát sóng" has nothing under it.
  const replaysOnly = !s.live.length && !soon.length && s.past.length ? ' bt-replays-only' : '';
  return `<section class="bt bt-n${cards}${s.live.length ? ' has-live' : ''}${replaysOnly}" id="su-kien-trang" aria-labelledby="bt-h1">
    <h2 class="band-title" id="bt-h1">Phát sóng</h2>
    ${streams}
    <h2 class="band-title bt-h-events">Sắp diễn ra</h2>
    ${baEventsHTML(now)}
  </section>`;
}

/* ---------- the front page's next event, beside the calendar ----------
   Owner, 09/11: "Đưa sự kiện sắp diễn ra lên phần đầu trang, đặt nó ở vị trí phù hợp." The calendar card says what day
   it is; the cell to its left says what is coming: a stream that is on or about to start, then the nearest verified
   event with its countdown, its calendar export and its source. Every event, and a past stream's replay, are in
   "Sắp diễn ra" (#sap-toi), which the dock's "Sự kiện" opens. Nothing coming: no card, and a story takes the cell. */
const upcomingEvents = () => asArray(D && D.events).filter(e => eventSpan(e).end > Date.now())
  .sort((a, b) => eventSpan(a).start - eventSpan(b).start);
const nextStream = () => { const v = asArray(D && D.live); return v.find(x => x.status === 'live') || v.find(x => x.status === 'upcoming') || null; };
/* The card's countdown, its one large thing: the whole days left ("25 ngày nữa"), the hours or the minutes on the
   last day, the day it is on once it has started ("ngày 3 / 7"; "Hôm nay" for a one-day event). A stream (minutes)
   less than a day away keeps its minutes in the caption, as the approved "Ba thì" mockup reads ("1 / giờ 30 phút nữa");
   an event keeps its one unit. */
function heroFace(p, plan, minutes = false) {
  if (p.state === 'over') return '<b class="ev-n is-word">Đã kết thúc</b>';
  if (p.state === 'on') {
    return plan && plan.span > 1
      ? `<span class="ev-u">ngày</span><b class="ev-n num">${plan.day}</b><span class="ev-u">/ ${plan.span}</span>`
      : '<b class="ev-n is-word">Hôm nay</b>';
  }
  if (minutes && !p.d && p.h && p.m) return `<b class="ev-n num">${p.h}</b><span class="ev-u">giờ ${p.m}<br>phút nữa</span>`;
  const [n, unit] = p.d ? [p.d, 'ngày'] : p.h ? [p.h, 'giờ'] : [p.m || '&lt;1', 'phút'];
  return `<b class="ev-n num${p.d > 99 ? ' is-long' : ''}">${n}</b><span class="ev-u">${unit}<br>nữa</span>`;
}
/* A schedule row's wait, in one unit. */
function rowFace(p) {
  if (p.state === 'on') return '<span class="cd-dot" aria-hidden="true"></span>đang diễn ra';
  if (p.state === 'over') return 'đã kết thúc';
  return p.d ? `${p.d} ngày` : p.h ? `${p.h} giờ` : `${p.m || '&lt;1'} phút`;
}
/* The day ruler under the number (rulerPlan in time-text.js): today in ink, the days of waiting, the event's own days
   in coral; under it what the ends are, and what a tick is worth when it is not a day. */
function rulerInner(plan, range, last) {
  if (!plan) return '';
  const ticks = (cls, n) => `<i${cls ? ` class="${cls}"` : ''}></i>`.repeat(Math.max(0, n));
  const on = plan.state === 'on';
  const marks = on ? ticks('is-done', plan.done) + ticks('is-on', plan.event - plan.done)
    : ticks('is-now', 1) + ticks('', plan.before - 1) + ticks('is-on', plan.event);
  const scale = plan.unit === 7 ? 'Mỗi vạch 1 tuần' : plan.unit === 30 ? 'Mỗi vạch 1 tháng' : 'Hôm nay';
  const left = on ? '<span class="ev-live"><span class="cd-dot"></span>Đang diễn ra</span>' : `<span>${scale}</span>`;
  const right = on && plan.span > 1 ? `đến ${esc(last || '')}` : esc(range || '');
  return `<span class="ev-ticks">${marks}</span><span class="ev-legend">${left}<b>${right}</b></span>`;
}
/* When it opens, as a reader in Vietnam needs it: the hour here, or that no hour is verified yet. */
function eventOpens(e) {
  if (e.time_precision !== 'exact' || !e.start_at) return 'Chưa rõ giờ khai mạc';
  const start = new Date(e.start_at), vnDate = dayKey(start);
  return `Khai mạc ${hhmm(start)}${vnDate !== e.start_date ? ` ngày ${eventRange(vnDate, vnDate)}` : ''}${(e.timezone ?? TZ) !== TZ ? ' giờ Việt Nam' : ''}`;
}
/* The card shows the next event and up to two more as schedule rows; a stream takes the rows' place. */
const EV_ROWS = 2;
function renderNext() {
  const it = nextStream(), events = upcomingEvents(), e = events[0];
  if (!it && !e) return '';
  const live = !!it && it.status === 'live';
  const rows = it ? [] : events.slice(1, 1 + EV_ROWS);
  // The card always leads to "Sự kiện" (captain, 16/11 10:57): from 768 px there is no dock, so when the card already
  // showed every event the desktop had no way in.
  const all = '<a class="ev-all" href="#sap-toi"><span>Xem tất cả<span class="sr"> sự kiện</span></span></a>';
  const stream = it ? `<a class="ev-stream" href="${esc(safe(it.url))}" target="_blank" rel="noopener"${playAttr(it)}>
      <span class="ev-stream-k${live ? ' is-live' : ''}">${live ? '<span class="cd-dot" aria-hidden="true"></span>Trực tiếp' : esc(scheduleText(it.time_text))}${live && it.channel ? ` · ${esc(it.channel)}` : ''}</span>
      <span class="ev-stream-t"${langAttr(it.title)}>${esc(it.title)}</span></a>
    ${!e && !live ? calButtons(liveCal(it), `data-cal-live="${esc(it.video_id || '')}"`, it.title, true) : ''}` : '';
  let event = '';
  if (e) {
    const st = asArray(D.stories).find(s => s.url === e.url || s.title === e.title);
    const { start, end } = eventSpan(e), now = Date.now();
    const zone = e.timezone ?? TZ;
    const p = countdownParts(start, end, now), plan = rulerPlan(start, end, now, zone);
    const range = eventShort(e.start_date, e.end_date), last = eventShort(e.end_date || e.start_date);
    const meta = [eventRange(e.start_date, e.end_date), e.location].filter(Boolean).join(' · ');
    const note = p && p.state === 'soon' ? eventOpens(e) : '';
    const count = p ? `<p class="ev-count cd is-${p.state}" data-cd="${start}" data-cd-end="${end}" data-cd-kind="hero" data-cd-tz="${esc(zone)}"><span class="sr">${countdownSR(p)}</span><span class="cd-face" aria-hidden="true">${heroFace(p, plan)}</span></p>
      <div class="ev-ruler" aria-hidden="true" data-range="${esc(range)}" data-last="${esc(last)}">${rulerInner(plan, range, last)}</div>` : '';
    event = `<div class="ev-next${st ? ` ${statusClass(st)}` : ''}"${st ? ` data-sid="${esc(st.id)}"` : ''}>
      ${count}
      <a class="ev-link list-row" href="${esc(safe(e.url))}" target="_blank" rel="noopener"${st ? ` data-read="${esc(st.id)}"` : ''}>
        <span class="ev-name"${langAttr(e.title)}>${st ? markHTML(st) : ''}${esc(e.title)}</span><span class="ev-meta">${esc(meta)}</span>${note ? `<span class="ev-note">${esc(note)}</span>` : ''}</a>
      ${calButtons(eventCal(e), st ? `data-cal="${esc(st.id)}"` : `data-cal-ev="${esc(e.id)}"`, e.title, true)}
      ${evMoreHTML(rows)}</div>`;
  }
  return `<section class="msn-card msn-ev${it || rows.length ? ' is-dense' : ''}" id="su-kien" aria-labelledby="ev-h">
    <div class="ev-head"><h2 id="ev-h">${live ? 'Đang phát' : 'Sắp diễn ra'}</h2>${all}</div>${stream}${event}</section>`;
}
/* The events after the next one, one short row each (its name, its dates and city, its wait), so a card with several
   events reads as a schedule (captain, 10/11 19:3x: "thẻ "sắp diễn ra" làm đang xấu"). The front page shows at most two. */
function evMoreHTML(list) {
  if (!list.length) return '';
  return `<ol class="ev-more" aria-label="Tiếp theo">${list.map(e => {
    const { start, end } = eventSpan(e), p = countdownParts(start, end, Date.now());
    const meta = [eventRange(e.start_date, e.end_date).replace(/tháng/g, 'thg'), String(e.location || '').split(',')[0].trim()].filter(Boolean).join(' · ');
    const left = p ? `<span class="ev-row-d cd is-${p.state}" data-cd="${start}" data-cd-end="${end}" data-cd-kind="row"><span class="sr">${countdownSR(p)}</span><span class="cd-face num" aria-hidden="true">${rowFace(p)}</span></span>` : '';
    return `<li><a class="ev-row list-row" href="${esc(safe(e.url))}" target="_blank" rel="noopener"><span class="ev-row-text"><span class="ev-row-t"${langAttr(e.title)}>${esc(e.title)}</span><span class="ev-row-m">${esc(meta)}</span></span>${left}</a></li>`;
  }).join('')}</ol>`;
}

/* ---------- tile: hot, and why ---------- */
function whyHTML(st) {
  const m = measureOf(st), n = nSrc(st), parts = [];
  if (m) parts.push(`${numB(m)} ${esc(m.word)}${m.where ? ` trên ${esc(m.where)}` : ''}`);
  if (m && m.speed) parts.push(`tăng <b class="num">${nf1.format(m.speed)}</b> mỗi giờ`);
  if (n > 1) parts.push(`<b class="num">${n}</b> nguồn cùng đưa`);
  if (!parts.length) parts.push(esc(ago(st.published_at)));
  return whyParts(parts);
}
function renderHot(list = HOT) {
  if (!list.length) return '';
  return `<section class="tile tile-hot" aria-labelledby="hot-h">
    <div class="tile-head"><h2 class="tile-title" id="hot-h">Đang nóng</h2></div>
    <ol class="hot-list">${list.map((st, i) => {
      const img = pickImage(st), t = titleOf(st);
      // A drawn cover (radar/covers.py) fills the square from its tall file; it has no backdrop to sit on.
      const drawn = img.kind === 'cover' && img.src ? `<img class="is-cover" src="${esc(img.tall)}" alt="" width="144" height="144" loading="lazy" decoding="async">` : '';
      return `<li><a class="hot-row list-row ${statusClass(st)}" href="https://hco.news/tin/${esc(st.id)}/" data-sid="${esc(st.id)}" data-read="${esc(st.id)}" data-status="${storyStatus(st.id, st)}">
        <span class="thumb" data-id="${esc(st.id)}">${drawn || (img.src ? `<img src="${esc(img.src)}" alt="" width="144" height="144" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : miniCover(st))}</span>
        <span class="hot-rank num" aria-hidden="true">${i + 1}</span>
        <span class="hot-text"><span class="hot-title"${langAttr(t.text)}>${markHTML(st)}${titleHTML(st, t.text)}</span><span class="hot-why">${translationMark(t)}${whyHTML(st)}</span></span></a></li>`;
    }).join('')}</ol></section>`;
}

/* ---------- tiles: repositories and models ---------- */
const LABEL = { 'dung-ngay': 'Dùng ngay', 'xao-nau': 'Xào nấu được', 'nghien-cuu': 'Nghiên cứu' };
const ghPreview = r => { const v = IMG[r.url]; return v && v.src ? v.src : `https://opengraph.githubassets.com/1/${r.full_name}`; };
const hfPreview = r => { const v = IMG[r.url]; return v && v.src ? v.src : `https://cdn-thumbnails.huggingface.co/social-thumbnails/models/${r.full_name}.png`; };
/* The bento home's repository controls (owner, 03/10 02:11): three lists, the GitHub Trending window or the total,
   and the eight work areas. The orderings come from the pipeline (repos_meta.rankings); the page only picks one.
   Same keys as the bento home, so a reader's choice carries over. */
const AREAS = [
  { id: 'video', label: 'Video và hình ảnh' }, { id: 'agent-code', label: 'Tác tử lập trình' }, { id: 'agents', label: 'Tác tử tự động' },
  { id: 'browser-mcp', label: 'Trình duyệt, MCP' }, { id: 'quant', label: 'Giao dịch, tài chính' }, { id: 'local', label: 'Chạy mô hình trên máy' },
  { id: 'fine-tune', label: 'Tinh chỉnh mô hình' }, { id: 'rag', label: 'Dữ liệu cho RAG' }, { id: 'voice', label: 'Giọng nói, âm thanh' },
  { id: 'robotics', label: 'Người máy, AI thể nghiệm' }, { id: 'evaluation', label: 'Đánh giá mô hình' }, { id: 'translation', label: 'Dịch thuật' },
];
const AREA_FIELDS = {
  'video': ['video', 'images', 'animation'],
  'agent-code': ['coding'],
  'agents': ['agents'],
  'browser-mcp': ['mcp'],
  'quant': ['trading'],
  'local': ['local-models'],
  'fine-tune': ['training'],
  'rag': ['rag', 'ocr'],
  'voice': ['audio', 'music'],
  'robotics': ['robotics'],
  'evaluation': ['evaluation'],
  'translation': ['translation'],
};
function repoAreas(r) {
  if (!r) return [];
  const set = new Set(asArray(r.areas));
  if (r.category) set.add(r.category);
  return Array.from(set);
}
function repoMatchesArea(r) {
  if (!areas.size) return true;
  const a = repoAreas(r);
  for (const id of areas) {
    if (a.includes(id)) return true;
  }
  return false;
}
function areaPool(areaId) {
  if (!FIELD_DATA || !FIELD_MAP.size) return [];
  const fieldIds = AREA_FIELDS[areaId] || [areaId];
  const seen = new Set();
  const list = [];
  let hasRanked = false;

  for (const fid of fieldIds) {
    const f = FIELD_MAP.get(fid);
    if (!f) continue;
    // The pipeline marks a field "ready", "partial" or "stale" (radar/field_rankings.py), never "ranked": the ranked rows
    // themselves say whether the field was measured.
    const isRanked = Array.isArray(f.ranked) && f.ranked.length > 0;
    const pool = isRanked ? f.ranked : asArray(f.tracking);
    if (isRanked) hasRanked = true;
    for (const r of pool) {
      const name = r.full_name || r.id;
      if (!name || seen.has(name)) continue;
      seen.add(name);
      list.push({
        id: r.id || r.repository_id || name,
        full_name: r.full_name || name,
        url: r.url,
        description: r.description || '',
        description_vi: r.description_vi || '',
        stars: r.stars,
        stars_net_7d: r.stars_net_7d,
        field_id: fid,
        is_ranked: isRanked && Number.isFinite(r.stars_net_7d),
      });
    }
  }

  if (hasRanked) {
    list.sort((a, b) => {
      const aR = a.is_ranked ? 1 : 0, bR = b.is_ranked ? 1 : 0;
      if (aR !== bR) return bR - aR;
      if (a.is_ranked) return (b.stars_net_7d || 0) - (a.stars_net_7d || 0);
      return (b.stars || 0) - (a.stars || 0);
    });
  } else {
    list.sort((a, b) => (b.stars || 0) - (a.stars || 0));
  }
  return list;
}

function selectedAreasPool(areaSet) {
  if (!areaSet || !areaSet.size) return [];
  const seen = new Set();
  const list = [];
  let hasRanked = false;

  for (const aid of areaSet) {
    const p = areaPool(aid);
    for (const r of p) {
      if (!seen.has(r.full_name)) {
        seen.add(r.full_name);
        list.push(r);
        if (r.is_ranked) hasRanked = true;
      }
    }
  }

  if (hasRanked) {
    list.sort((a, b) => {
      const aR = a.is_ranked ? 1 : 0, bR = b.is_ranked ? 1 : 0;
      if (aR !== bR) return bR - aR;
      if (a.is_ranked) return (b.stars_net_7d || 0) - (a.stars_net_7d || 0);
      return (b.stars || 0) - (a.stars || 0);
    });
  } else {
    list.sort((a, b) => (b.stars || 0) - (a.stars || 0));
  }
  return list;
}







const REPO_PAGE_SIZE = 6;
const REPO_PAGE_DEFAULT = 4;
const repoPageSize = isArea => (isArea ? REPO_PAGE_SIZE : REPO_PAGE_DEFAULT);
let repoVisibleLimit = REPO_PAGE_DEFAULT;
const REPO_VIEWS = [{ id: 'trending', label: 'Đang lên' }, { id: 'stars', label: 'Nhiều sao' }, { id: 'usable', label: 'Dùng ngay' }];
const WINDOWS = [
  { id: 'day', label: 'Hôm nay', gained: 'sao hôm nay', phrase: 'hôm nay' },
  { id: 'week', label: 'Tuần này', gained: 'sao tuần này', phrase: 'trong tuần' },
  { id: 'month', label: 'Tháng này', gained: 'sao tháng này', phrase: 'trong tháng' },
];
const TOTALS = [{ id: 'stars', label: 'Theo sao', unit: 'sao' }, { id: 'forks', label: 'Theo phân nhánh', unit: 'lượt phân nhánh' }];
const pickOpt = (k, list, d) => { const v = store.get(k, d); return list.some(x => x.id === v) ? v : d; };
let repoView = pickOpt(K.repoView, REPO_VIEWS, 'trending');
let repoWindow = pickOpt(K.repoWindow, WINDOWS, 'day');
let repoTotal = pickOpt(K.repoTotal, TOTALS, 'stars');
const areas = new Set(asArray(store.get(K.areas, [])));
const winOf = id => WINDOWS.find(w => w.id === id);
const totalOf = id => TOTALS.find(t => t.id === id);
let REPO = new Map();         // repository id -> record (labelled GitHub repositories and Hugging Face models)
function rankings() { const rk = D.repos_meta && D.repos_meta.rankings; return rk && rk.trending && rk.usable ? rk : null; }
const rankedList = (rk, view, second) => asArray(view === 'stars' ? rk[second] : (rk[view] || {})[second]).map(id => REPO.get(String(id))).filter(Boolean);
/* Only the lists, windows and totals the pipeline measured are offered: GitHub's daily or weekly trending page can fail
   (repos_meta.windows), and a selected default must never lead to an empty list. The reader's saved choice is kept in
   storage and comes back once its list has data again; until then the first measured one shows. */
function repoOptions() {
  const rk = rankings(); if (!rk) return null;
  const seconds = view => (view === 'stars' ? TOTALS : WINDOWS).filter(x => rankedList(rk, view, x.id).length);
  return { rk, views: REPO_VIEWS.filter(v => seconds(v.id).length), seconds };
}
function settleRepoChoice() {
  const o = repoOptions(); if (!o || !o.views.length) return o;
  if (!o.views.some(v => v.id === repoView)) repoView = o.views[0].id;
  const opts = o.seconds(repoView);
  if (repoView === 'stars') { if (!opts.some(x => x.id === repoTotal)) repoTotal = opts[0].id; }
  else if (!opts.some(x => x.id === repoWindow)) repoWindow = opts[0].id;
  return o;
}
function rankedRepos() {
  const o = settleRepoChoice(); if (!o) return null;
  return rankedList(o.rk, repoView, repoView === 'stars' ? repoTotal : repoWindow);
}

function repoMeasure(r) {
  if (repoView === 'stars') {
    const v = r[repoTotal];
    return Number.isFinite(v) ? `<b class="num">${fmt(v)}</b> ${esc(totalOf(repoTotal).unit)}` : `chưa đo được ${repoTotal === 'forks' ? 'lượt phân nhánh' : 'số sao'}`;
  }
  const g = r.stars_gained ? r.stars_gained[repoWindow] : null;
  return Number.isFinite(g) ? `<b class="num">+${fmt(g)}</b> ${esc(winOf(repoWindow).gained)}` : `chưa đo được số sao tăng ${esc(winOf(repoWindow).phrase)}`;
}

function formatRepoName(fullName) {
  const s = String(fullName || '');
  const slash = s.indexOf('/');
  if (slash > 0) {
    return `${esc(s.slice(0, slash))}/<wbr>${esc(s.slice(slash + 1))}`;
  }
  return esc(s);
}
function repoControls(full, inList) {
  const isArea = areas.size > 0 && FIELD_DATA && FIELD_MAP.size;
  const o = settleRepoChoice();
  const views = o ? o.views : REPO_VIEWS;
  const seconds = o ? o.seconds(repoView) : repoView === 'stars' ? TOTALS : WINDOWS;
  const second = repoView === 'stars'
    ? seconds.map(t => ({ kind: 'total', id: t.id, label: t.label, on: repoTotal === t.id }))
    : seconds.map(w => ({ kind: 'window', id: w.id, label: w.label, on: repoWindow === w.id }));
  // A switch with one position is not a choice: it is left out, and the measure under each card names its window.
  const viewSeg = views.length > 1 ? `<div class="seg" role="group" aria-label="Chọn danh sách kho mã">${views.map(v => `<button class="seg-b" data-repo-view="${v.id}" aria-pressed="${String(repoView === v.id)}">${esc(v.label)}</button>`).join('')}</div>` : '';
  const secondSeg = isArea || second.length < 2 ? '' : `<div class="seg seg-quiet" role="group" aria-label="${repoView === 'stars' ? 'Xếp theo tổng số sao hay lượt phân nhánh' : 'Chọn khung thời gian'}">${second.map(x => `<button class="seg-b" data-repo-${x.kind}="${x.id}" aria-pressed="${x.on}">${esc(x.label)}</button>`).join('')}</div>`;
  // Work areas are offered only once the field rankings arrived, and only those with repositories in them.
  const areaList = FIELD_DATA && FIELD_MAP.size ? AREAS.filter(a => areas.has(a.id) || areaPool(a.id).length) : [];
  return `${viewSeg || secondSeg ? `<div class="repo-ctl">${viewSeg}${secondSeg}</div>` : ''}
  ${areaList.length ? `<div class="area-chips" role="group" aria-label="Chọn mảng bạn quan tâm">${areaList.map(a => `<button class="area-chip" data-area="${a.id}" aria-pressed="${areas.has(a.id)}">${esc(a.label)}</button>`).join('')}</div>` : ''}
  ${isArea ? '<p class="tile-note repo-note"><button class="text-btn" data-area-clear>Hiện mọi mảng</button></p>' : ''}`;
}
function repoCard(r, measure) {
  const desc = r.description_vi || r.description || '';
  const key = `repo:${r.id || r.repository_id || r.full_name}`, on = savedHas(key);
  return `<div class="repo-cell${read.has(key) ? ' is-read' : ''}" data-sid="${esc(key)}"><a class="repo list-row" href="${esc(safe(r.url))}" target="_blank" rel="noopener" data-read="${esc(key)}">
      <span class="repo-img"><img src="${esc(ghPreview(r))}" alt="" width="1200" height="600" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>
      <span class="repo-name" lang="en"><span class="st-mark">${read.has(key) ? MARK.seen : ''}</span>${formatRepoName(r.full_name)}</span>
      <span class="repo-desc"${langAttr(desc)}>${esc(desc)}</span>
      <span class="repo-meta">${LABEL[r.label] ? `<span class="label ${esc(r.label)}">${esc(LABEL[r.label])}</span>` : ''}<span>${measure}</span></span>
    </a><button class="act repo-save${on ? ' is-saved' : ''}" data-act="save" data-id="${esc(key)}" aria-pressed="${on}" aria-label="Lưu kho mã ${esc(r.full_name)}" title="Lưu">${icon('i-bookmark')}</button></div>`;
}
/* full: the "Mã và mô hình" view; otherwise the tile in the feed. */
function renderRepos(full = false) {
  const isArea = areas.size > 0 && FIELD_DATA && FIELD_MAP.size;
  const head = `<div class="tile-head"><h2 class="tile-title" id="repos-h">Kho mã đáng lấy</h2><span class="tile-note">thịnh hành trên GitHub</span></div>`;

  let matching = [];
  if (isArea) {
    matching = selectedAreasPool(areas);
  } else {
    const ranked = rankedRepos();
    if (ranked) {
      matching = ranked;
    } else {
      matching = asArray(D.repos).filter(r => r.source !== 'hf' && (r.label === 'dung-ngay' || r.label === 'xao-nau'));
    }
  }

  const pageSize = repoPageSize(isArea);
  const list = matching.slice(0, repoVisibleLimit);
  const remaining = matching.length - list.length;
  const why = isArea ? 'Không có kho mã nào ở mảng bạn chọn.' : 'Danh sách này chưa có kho mã nào.';
  return `<section class="tile tile-repos${full ? ' is-full' : ''}${isArea ? ' has-area' : ''}" aria-labelledby="repos-h">${head}
    ${repoControls(full, matching)}
    ${list.length ? `<div class="repo-row" id="repos-list">${list.map(r => {
      const measure = isArea
        ? (r.is_ranked ? `<b class="num">+${fmt(r.stars_net_7d)}</b> sao trong 7 ngày` : `<b class="num">${fmt(r.stars || 0)}</b> sao`)
        : repoMeasure(r);
      return repoCard(r, measure);
    }).join('')}</div>`
      : `<p class="tile-note repo-empty">${esc(why)}${areas.size ? ' <button class="text-btn" data-area-clear>Hiện mọi mảng</button>' : ''}</p>`}
    ${remaining > 0 ? `<div class="repo-more"><button class="repo-more-btn" data-repo-more="true" aria-controls="repos-list">Xem thêm kho mã</button></div>` : ''}
    ${full ? '' : `<div class="tile-foot"><button class="text-btn lab-open" type="button" data-lab-open aria-expanded="${labOpen}" aria-controls="lab">${labOpen ? 'Thu gọn' : 'Mở rộng'}</button></div>`}
    <div class="sr" role="status" aria-live="polite" id="repo-status"></div>
  </section>`;
}
function showMoreRepos(moreBtn) {
  const isArea = areas.size > 0 && FIELD_DATA && FIELD_MAP.size;
  const pageSize = repoPageSize(isArea);
  let matching = [];
  if (isArea) {
    matching = selectedAreasPool(areas);
  } else {
    const ranked = rankedRepos();
    matching = ranked ? ranked : asArray(D.repos).filter(r => r.source !== 'hf' && (r.label === 'dung-ngay' || r.label === 'xao-nau'));
  }
  const total = matching.length;
  const start = repoVisibleLimit;
  const end = Math.min(start + pageSize, total);
  const nextSlice = matching.slice(start, end);
  if (!nextSlice.length) {
    const container = moreBtn.closest('.repo-more');
    if (container) container.remove();
    return;
  }
  repoVisibleLimit = end;

  const row = document.getElementById('repos-list') || document.querySelector('.tile-repos .repo-row');
  if (!row) { rerenderRepos(); return; }

  const tmp = document.createElement('div');
  tmp.innerHTML = nextSlice.map(r => {
    const measure = isArea
      ? (r.is_ranked ? `<b class="num">+${fmt(r.stars_net_7d)}</b> sao trong 7 ngày` : `<b class="num">${fmt(r.stars || 0)}</b> sao`)
      : repoMeasure(r);
    return repoCard(r, measure);
  }).join('');
  const newCells = [...tmp.children];
  newCells.forEach(cell => row.appendChild(cell));

  animateNewRepoCells(newCells);

  const remaining = total - repoVisibleLimit;
  const statusEl = document.getElementById('repo-status');
  if (statusEl) statusEl.textContent = 'Đã tải thêm kho mã.';

  if (remaining > 0) {
    moreBtn.focus();
  } else {
    const container = moreBtn.closest('.repo-more');
    if (container) container.remove();
    const firstLink = newCells[0] && newCells[0].querySelector('a.repo');
    if (firstLink) firstLink.focus({ preventScroll: true });
  }
}
function animateNewRepoCells(cells) {
  if (RM.matches || !cells.length) return;
  cells.forEach((cell, idx) => {
    cell.classList.add('motion-entry');
    const delay = Math.min(idx * 40, 200);
    cell.style.transitionDelay = `${delay}ms`;
    requestAnimationFrame(() => {
      cell.classList.add('is-entered');
    });
    setTimeout(() => {
      cell.classList.remove('motion-entry', 'is-entered');
      cell.classList.add('motion-done');
      cell.style.transitionDelay = '';
    }, delay + CARD_ENTER_MS + 40);
  });
}
function setRepo(kind, value) {
  repoVisibleLimit = repoPageSize(areas.size > 0);
  if (kind === 'view' && REPO_VIEWS.some(v => v.id === value)) {
    repoView = value;
    store.set(K.repoView, value);
    if (areas.size > 0) {
      areas.clear();
      store.set(K.areas, []);
    }
  }
  else if (kind === 'window' && WINDOWS.some(w => w.id === value)) { repoWindow = value; store.set(K.repoWindow, value); }
  else if (kind === 'total' && TOTALS.some(t => t.id === value)) { repoTotal = value; store.set(K.repoTotal, value); }
  else return;
  rerenderRepos();
}
/* ---------- Apple-like sliding tab indicator and smooth chip scroll ---------- */
function glideTab(container, activeBtn, { immediate = false } = {}) {
  if (!container || !activeBtn) return;
  const w = activeBtn.offsetWidth, hitHeight = activeBtn.offsetHeight;
  if (w === 0 && hitHeight === 0) return;
  // Header controls retain their hit area while the painted pill hugs the label.
  const inset = parseFloat(getComputedStyle(container).getPropertyValue('--tab-pill-inset')) || 0;
  const h = Math.max(0, hitHeight - inset * 2);

  let pill = container.querySelector(':scope > .tab-pill');
  if (!pill) {
    pill = document.createElement('span');
    pill.className = 'tab-pill';
    pill.setAttribute('aria-hidden', 'true');
    container.prepend(pill);
  }
  container.classList.add('has-pill');

  const x = activeBtn.offsetLeft, y = activeBtn.offsetTop + inset;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (container.classList.contains('sections')) {
    const pad = parseFloat(getComputedStyle(activeBtn).paddingLeft) || 0;
    glideLine(pill, x + pad, Math.max(0, w - 2 * pad), immediate || reduced);
    return;
  }

  if (immediate || reduced || !pill.classList.contains('is-active')) {
    pill.style.transition = 'none';
    pill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    pill.style.width = `${w}px`;
    pill.style.height = `${h}px`;
    pill.classList.add('is-active');
    if (!reduced) {
      pill.getBoundingClientRect();
      pill.style.transition = '';
    }
    return;
  }

  pill.style.transition = '';
  pill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  pill.style.width = `${w}px`;
  pill.style.height = `${h}px`;
}
/* The section tabs' underline glides from the old tab to the new one and takes the new label's width (captain, 11/11
   12:4x: "cái gạch màu dưới mỗi tab đó di chuyển mượt mà từ tab này sang tab kia"). Only its transform moves, so the
   glide runs on the compositor even while the new view is being drawn: in flight it is the old line stretched by
   scaleX, and when it lands it takes its own width at scale 1, so its round ends are never stretched at rest. */
function glideLine(line, x, w, still) {
  const from = parseFloat(line.style.width) || 0;
  line.dataset.to = `${x} ${w}`;
  if (still || !from || !line.classList.contains('is-active')) {
    landLine(line);
    return;
  }
  if (!line.dataset.lands) {
    line.dataset.lands = '1';
    line.addEventListener('transitionend', e => { if (e.propertyName === 'transform') landLine(line); });
  }
  line.style.transform = `translate3d(${x}px, 0, 0) scaleX(${w / from})`;
}
function landLine(line) {
  const [x, w] = (line.dataset.to || '0 0').split(' ').map(Number);
  line.style.transition = 'none';
  line.style.width = `${w}px`;
  line.style.transform = `translate3d(${x}px, 0, 0) scaleX(1)`;
  line.classList.add('is-active');
  line.getBoundingClientRect();
  line.style.transition = '';
}

/* Which edge of the sideways-scrolling section tabs still hides tabs: trang-msn.css fades that edge. */
function markTabOverflow(el) {
  if (!el || !el.dataset) return;
  const max = el.scrollWidth - el.clientWidth, x = Math.abs(el.scrollLeft);
  const more = max <= 1 ? '' : x <= 1 ? 'end' : x >= max - 1 ? 'start' : 'both';
  if (el.dataset.more !== more) el.dataset.more = more;
}

function scrollChipIntoView(container, chip) {
  if (!container || !chip) return;
  const scroller = container.scrollWidth > container.clientWidth + 1
    ? container
    : (container.closest('.feed-navigation') || container);
  const maxScroll = scroller.scrollWidth - scroller.clientWidth;
  if (maxScroll <= 0) return;

  const cRect = scroller.getBoundingClientRect();
  const bRect = chip.getBoundingClientRect();
  const isPartlyOff = bRect.left < cRect.left + 12 || bRect.right > cRect.right - 32;
  if (!isPartlyOff) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const currentScroll = scroller.scrollLeft;
  const chipRelLeft = bRect.left - cRect.left + currentScroll;
  const targetScroll = Math.max(0, Math.min(maxScroll, chipRelLeft - (scroller.clientWidth - chip.offsetWidth) / 2));
  scroller.scrollTo({ left: targetScroll, behavior: reduced ? 'auto' : 'smooth' });
}

function flipRepoPill(container, oldBox, oldVal) {
  if (!container) return;
  const activeBtn = container.querySelector('.seg-b[aria-pressed="true"]');
  if (!activeBtn) return;

  const targetW = activeBtn.offsetWidth, targetH = activeBtn.offsetHeight;
  if (targetW === 0 && targetH === 0) return;
  const targetX = activeBtn.offsetLeft, targetY = activeBtn.offsetTop;

  let pill = container.querySelector(':scope > .tab-pill');
  if (!pill) {
    pill = document.createElement('span');
    pill.className = 'tab-pill';
    pill.setAttribute('aria-hidden', 'true');
    container.prepend(pill);
  }
  container.classList.add('has-pill');

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reduced || !oldBox) {
    pill.style.transition = 'none';
    pill.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
    pill.style.width = `${targetW}px`;
    pill.style.height = `${targetH}px`;
    pill.classList.add('is-active');
    if (!reduced) {
      pill.getBoundingClientRect();
      pill.style.transition = '';
    }
    return;
  }

  const newBox = activeBtn.getBoundingClientRect();
  const dx = oldBox.left - newBox.left;
  const dy = oldBox.top - newBox.top;

  if (Math.abs(dx) < 1 && Math.abs(oldBox.width - targetW) < 1) {
    pill.style.transition = 'none';
    pill.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
    pill.style.width = `${targetW}px`;
    pill.style.height = `${targetH}px`;
    pill.classList.add('is-active');
    return;
  }

  activeBtn.style.transition = 'none';
  activeBtn.style.color = 'var(--color-ink-2)';
  if (oldVal) {
    const oldBtn = container.querySelector(`[data-repo-view="${CSSq(oldVal)}"],[data-repo-window="${CSSq(oldVal)}"],[data-repo-total="${CSSq(oldVal)}"]`);
    if (oldBtn) {
      oldBtn.style.transition = 'none';
      oldBtn.style.color = 'var(--color-ink)';
    }
  }

  // Invert: position pill at old location without animation
  pill.style.transition = 'none';
  pill.style.transform = `translate3d(${targetX + dx}px, ${targetY + dy}px, 0)`;
  pill.style.width = `${oldBox.width}px`;
  pill.style.height = `${targetH}px`;
  pill.classList.add('is-active');

  pill.getBoundingClientRect(); // force reflow of inverted state

  // Play: glide smoothly to target location
  requestAnimationFrame(() => {
    pill.style.transition = 'transform var(--motion-tab-glide, 280ms) var(--ease-flow), width var(--motion-tab-glide, 280ms) var(--ease-flow)';
    pill.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
    pill.style.width = `${targetW}px`;

    activeBtn.style.transition = 'color var(--motion-tab-glide, 280ms) var(--ease-flow)';
    activeBtn.style.color = '';
    if (oldVal) {
      const oldBtn = container.querySelector(`[data-repo-view="${CSSq(oldVal)}"],[data-repo-window="${CSSq(oldVal)}"],[data-repo-total="${CSSq(oldVal)}"]`);
      if (oldBtn) {
        oldBtn.style.transition = 'color var(--motion-tab-glide, 280ms) var(--ease-flow)';
        oldBtn.style.color = '';
      }
    }
  });
}

function initRepoPills(scope = document) {
  const tile = scope.querySelector('.tile-repos');
  if (!tile) return;
  const viewSeg = tile.querySelector('.seg:not(.seg-quiet)');
  if (viewSeg) {
    const active = viewSeg.querySelector('.seg-b[aria-pressed="true"]');
    if (active) glideTab(viewSeg, active, { immediate: true });
  }
  const winSeg = tile.querySelector('.seg.seg-quiet');
  if (winSeg) {
    const active = winSeg.querySelector('.seg-b[aria-pressed="true"]');
    if (active) glideTab(winSeg, active, { immediate: true });
  }
}

/* Redraw only the tile, and put focus back on the control the reader used. */
function rerenderRepos() {
  const old = $('.tile-repos'); if (!old) return;
  const oldViewSeg = old.querySelector('.seg:not(.seg-quiet)');
  const oldViewBtn = oldViewSeg ? oldViewSeg.querySelector('.seg-b[aria-pressed="true"]') : null;
  const oldViewPill = oldViewSeg ? oldViewSeg.querySelector('.tab-pill') : null;
  const oldViewBox = (oldViewPill && oldViewPill.classList.contains('is-active')) ? oldViewPill.getBoundingClientRect() : (oldViewBtn ? oldViewBtn.getBoundingClientRect() : null);
  const oldViewVal = oldViewBtn ? oldViewBtn.dataset.repoView : null;

  const oldWinSeg = old.querySelector('.seg.seg-quiet');
  const oldWinBtn = oldWinSeg ? oldWinSeg.querySelector('.seg-b[aria-pressed="true"]') : null;
  const oldWinPill = oldWinSeg ? oldWinSeg.querySelector('.tab-pill') : null;
  const oldWinBox = (oldWinPill && oldWinPill.classList.contains('is-active')) ? oldWinPill.getBoundingClientRect() : (oldWinBtn ? oldWinBtn.getBoundingClientRect() : null);
  const oldWinVal = oldWinBtn ? (oldWinBtn.dataset.repoWindow || oldWinBtn.dataset.repoTotal) : null;

  const a = document.activeElement;
  const attr = a && a.dataset ? ['area', 'repoView', 'repoWindow', 'repoTotal'].find(k => a.dataset[k] != null) : null;
  const value = attr ? a.dataset[attr] : null;
  const tmp = document.createElement('div');
  tmp.innerHTML = renderRepos(old.classList.contains('is-full'));
  const next = tmp.firstElementChild;
  if (next) old.replaceWith(next); else old.remove();

  if (next) {
    const nextViewSeg = next.querySelector('.seg:not(.seg-quiet)');
    if (nextViewSeg) flipRepoPill(nextViewSeg, oldViewBox, oldViewVal);
    const nextWinSeg = next.querySelector('.seg.seg-quiet');
    if (nextWinSeg) flipRepoPill(nextWinSeg, oldWinBox, oldWinVal);
    const repoCtl = next.querySelector('.repo-ctl');
    const activeSeg = repoCtl && repoCtl.querySelector('.seg-b[aria-pressed="true"]');
    if (repoCtl && activeSeg) scrollChipIntoView(repoCtl, activeSeg);
  }

  if (next && areas.size) {
    const chipContainer = next.querySelector('.area-chips');
    const activeChip = chipContainer && chipContainer.querySelector('.area-chip[aria-pressed="true"]');
    if (chipContainer && activeChip) scrollChipIntoView(chipContainer, activeChip);
  }

  if (attr && next) {
    const name = 'data-' + attr.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
    const el = next.querySelector(`[${name}="${CSSq(value)}"]`);
    if (el) el.focus({ preventScroll: true });
  }
  fitBandLists();
}
const MODEL_LIMIT = 8;
function getTrendingModels() {
  const sig = r => r.signals || {};
  const reposHf = (D.repos || []).filter(r => r.source === 'hf').map(r => ({
    full_name: r.full_name || r.name || r.id,
    url: r.url,
    likes: sig(r).likes ?? r.stars,
    downloads: sig(r).downloads,
    hf_score: sig(r).hf_score ?? r.hf_score ?? 0,
  }));
  const trendingHf = ((D.trending && D.trending.huggingface) || [])
    .filter(x => x.type === 'model' || !x.type)
    .map(x => ({
      full_name: x.id || x.name,
      url: x.url || `https://huggingface.co/${x.id}`,
      likes: x.likes,
      downloads: x.downloads,
      hf_score: x.likes ?? 0,
    }));
  const map = new Map();
  for (const m of [...reposHf, ...trendingHf]) {
    if (m.full_name && !map.has(m.full_name)) {
      map.set(m.full_name, m);
    }
  }
  return [...map.values()]
    .sort((a, b) => (b.hf_score ?? 0) - (a.hf_score ?? 0) || (b.likes ?? 0) - (a.likes ?? 0))
    .slice(0, MODEL_LIMIT);
}

function renderModels() {
  const models = getTrendingModels();
  if (!models.length) return '';
  return `<section class="tile tile-models" aria-labelledby="models-h">
    <div class="tile-head"><h2 class="tile-title" id="models-h">Mô hình đáng thử</h2></div>
    <p class="tile-note">thịnh hành trên Hugging Face</p>
    <div class="model-list">${models.map(r => {
      const likes = r.likes, dl = r.downloads;
      return `<a class="model list-row" href="${esc(safe(r.url))}" target="_blank" rel="noopener">
        <span class="model-img"><img src="${esc(hfPreview(r))}" alt="" width="1200" height="648" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>
        <span class="model-name" lang="en">${formatRepoName(r.full_name)}</span>
        <span class="model-meta">${Number.isFinite(likes) ? `<span><b class="num">${fmt(likes)}</b> lượt thích</span>` : ''}${Number.isFinite(dl) ? `<span><b class="num">${fmt(dl)}</b> lượt tải</span>` : ''}</span>
      </a>`;
    }).join('')}</div>${filter === 'all' ? '<div class="tile-foot"><button class="text-btn" type="button" data-filter-go="code">Xem tất cả</button></div>' : ''}</section>`;
}

/* ==========================================================================
   THE FRONT PAGE: five bands (captain, 10/11 17:51: "Duyệt, giao sửa", approving the coordinator's bento audit). Top
   to bottom, each under one heading style:
     1. Hôm nay: the lead carousel, "Vừa đăng" and the weather;
     2. Điểm nhấn: "Chuyện lớn", the most notable story ("Đáng chú ý"), the next event and the calendar;
     3. Tin mới: two rows, each one double card and singles, or singles only;
     4. Mô hình và mã nguồn: the Arena leaders, "Kho mã đáng lấy" and "Mô hình đáng thử";
     5. Tin khác: whole rows of cards that grow by scrolling, then the older days under their headings.
   At most five columns (trang-msn.css, --bento-cols). Cards in a row are the same height and every row is full: the
   spans per column count are in the CSS, the two story bands are built here from the live column count, and a day's
   last short row is shared by wider cards. Every story appears once on the page.
   ========================================================================== */
const C = (st, size = '', opts = {}) => ({ t: 'card', st, size, opts });
const storyHref = st => `https://hco.news/tin/${esc(st.id)}/`;
const hasPhoto = st => { const p = pickImage(st); return !!p.src && p.kind === 'photo'; };
const TIER = { top: 3, notable: 2 };
const frontScore = st => (TIER[st.importance_tier] || 0) + (st.hot_score || 0) / 20 + Math.min(worthOf(st).score, 8) / 4;
const isBig = st => hasPhoto(st) && (st.importance_tier === 'top' || st.importance_tier === 'notable' || (st.hot_score || 0) >= 15 || worthOf(st).score >= 3);
const isWide = st => st.importance_tier === 'notable' || (st.hot_score || 0) >= 8 || worthOf(st).score >= 1;
let FRONT_TOP = [];           // "Chuyện lớn", the second band since 10/11
let FRONT_IDS = new Set();    // stories the front page already shows above the river (carousel, list, tiles)
let weatherCard = null, calendarCard = null;   // built once; the same elements return to the grid on every redraw

/* The carousel takes the editor's picks first, then the strongest stories with a photograph; "Chuyện lớn" the next
   four of the big ones. One event is told once. */
/* The carousel sits under "Hôm nay", so it takes stories dated within LEAD.hours by the clock the card prints (pubTime);
   owner, 04/12: "hiển thị tin cũ quá, có những tin 2 ngày trước". Ranked by importance alone, a top story of two days
   ago kept its slide until it left the 72-hour window. The owner's own picks are his choice at any age. When fewer than
   four such stories carry a photograph the carousel reaches back to LEAD.maxHours, then to the whole window, fresh
   ones first, so it is never short while the page has news.
   "Chuyện lớn" and "Đáng chú ý" climb the same ladder (owner, 04/12: "tự quyết cho hợp lý"): today's stories, the
   big ones first, then two days, then the window. Held to two days alone, three of the four rows still read "2 ngày
   trước": the big set is the hottest stories, heat gathers over days, and on 04/12 two of its eleven were of the last
   day while nine strong stories of that day stood outside the carousel. */
const LEAD = { hours: 24, maxHours: 48 };
function chooseFront() {
  const ranked = [...allStories].sort((a, b) => pinFirst(a, b) || frontScore(b) - frontScore(a) || rankTime(b) - rankTime(a));
  const lead = [], top = [];
  const distinct = (list, st) => !list.some(o => oneEvent(o, st));
  const within = hours => st => PICKS.has(st.id) || GEN - pubTime(st) <= hours * 36e5;
  const pools = [ranked.filter(within(LEAD.hours)), ranked.filter(within(LEAD.maxHours)), ranked];
  for (const pool of pools) {
    for (const st of pool) { if (lead.length >= 4) break; if (hasPhoto(st) && !lead.includes(st) && distinct(lead, st)) lead.push(st); }
  }
  for (const pool of pools) {
    for (const st of [...pool.filter(st => bigSet.has(st.id)), ...pool]) { if (top.length >= 4) break; if (!top.includes(st) && distinct([...lead, ...top], st)) top.push(st); }
  }
  return { lead, top };
}

/* The columns the front page's bands have now (trang-msn.css sets --bento-cols per width: 5, 4, 3, or 1 on a phone). */
const bentoCols = () => Math.max(1, parseInt(getComputedStyle(document.documentElement).getPropertyValue('--bento-cols'), 10) || 1);
const NEWS_ROWS = 2;          // "Tin mới": two rows
let FRONT = null;             // { notable, river, older: [{ key, list }], groups, sheets, drawn }

/* "Đáng chú ý" is taken out of the river: a big story of today, else of two days, else any big one, else a wide one,
   else the first. */
function takeNotable(river) {
  const fresh = hours => st => GEN - pubTime(st) <= hours * 36e5;
  const wanted = [st => isBig(st) && fresh(LEAD.hours)(st), st => isBig(st) && fresh(LEAD.maxHours)(st), isBig, isWide];
  let at = -1;
  for (const want of wanted) { at = river.findIndex(want); if (at >= 0) break; }
  return river.length ? river.splice(Math.max(at, 0), 1)[0] : null;
}
/* Who goes where. "Đáng chú ý" is the most notable story after the carousel, "Chuyện lớn" and "Vừa đăng"; the rest
   is the river, in the reader's order, that "Tin mới" and "Tin khác" share (frontNews). */
function buildFront() {
  const used = new Set([...PICKLIST, ...FRONT_TOP].map(st => st.id));
  FRONT_IDS = new Set(used);
  // The tile shows the whole list and scrolls to it, so the river leaves out every row the tile holds (one cut).
  const fresh = D ? newestStories().list : [];
  fresh.forEach(st => used.add(st.id));
  const river = ordered(allStories.filter(st => !used.has(st.id)));
  const notable = takeNotable(river);
  PLACED = new Set([...used, ...allStories.map(st => st.id)]);
  return { notable, river, older: olderGroups(olderItems()), groups: [], sheets: 0, drawn: 0 };
}
/* The older days, one group per day (newest first), each under its day's heading in "Tin khác". */
function olderGroups(items) {
  const groups = [];
  for (const it of items) {
    if (it.t === 'day') groups.push({ key: it.key, list: [] });
    else if (it.t === 'card' && groups.length) groups[groups.length - 1].list.push(it.st);
  }
  return groups.filter(g => g.list.length);
}
/* "Tin mới": each row is one double card and singles, or singles only, so every row is full at every column count; the
   double alternates sides. A phone takes the four-column pattern (a double is a full-width picture card there). */
function frontNews(river, cols) {
  const c = cols < 3 ? 4 : cols, pool = river.slice(), items = [];
  for (let r = 0; r < NEWS_ROWS; r++) {
    // A double from the next few stories: a notable one with a photograph first, then any notable one.
    const look = pool.slice(0, c + 2), bi = look.findIndex(st => isBig(st) || (isWide(st) && hasPhoto(st)));
    const di = bi >= 0 ? bi : look.findIndex(st => isWide(st));
    if (di >= 0 && pool.length >= c - 1) {
      const dbl = C(pool.splice(di, 1)[0], 'wide');
      const row = pool.splice(0, c - 2).map(st => C(st));
      if (r % 2) row.push(dbl); else row.unshift(dbl);
      items.push(...row);
    } else if (pool.length >= c) items.push(...pool.splice(0, c).map(st => C(st)));
  }
  return { items, rest: pool };
}
/* "Tin khác" reads as a calm newspaper page (captain, 15/11 20:57, approving mockup A, "trang báo tĩnh": "Mẫu A, nhưng
   hiện giờ chưa có quảng cáo nên ẩn phần quảng cáo đi"). The stories come in stretches of thirteen, each one sheet: the
   strongest story leads with the section's loudest headline, the next three sit beside it as medium stories, and the
   rest follow as "Điểm nhanh", compact rows read down three columns. Type and white space carry the hierarchy, not
   picture size. The stretches take the groups in order: the rest of the window's river in the reader's order, then each
   older day under its heading. A group's last few stories, too few for a lead and its three, join the stretch before
   them as rows, so every story appears once. It grows by itself as the reader nears its end (captain, 10/11 ~18:5x: "bỏ
   cái nút 'Xem thêm tin' thay bằng cuộn để tải tin"): each load adds one stretch. The sheets are siblings in #more-box,
   so a band can later stand between two stretches. */
const STRETCH = 13, STRETCH_FRONT = 4;   // a stretch: the lead and three medium stories, then up to nine rows
const OTHER_STEP = 1;                    // stretches shown at first, and added by each load
/* Every stretch the groups make now, in order. A group's stories are fixed once it is built (an older day arrives as a
   new group), so a plan always begins with the stretches already drawn and a load only appends. */
function otherPlan() {
  const out = [];
  for (const g of FRONT.groups) {
    const first = out.length;
    for (let i = 0; i < g.list.length; i += STRETCH) {
      const list = g.list.slice(i, i + STRETCH);
      if (list.length < STRETCH_FRONT && out.length > first) out[out.length - 1].list.push(...list);
      else out.push({ key: g.key, head: !i && !!g.key, list });
    }
  }
  return out;
}
const CLOCK = new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const dayMonth = d => { const [, m, dd] = dayKey(d).split('-').map(Number); return `${dd}/${m}`; };
/* The sheet's dateline, from its stories' own times: the day and the hours they span, or each end with its own day when
   they cross midnight (time-text.js, sheetSpan). Under an older day's heading the day is already named, so the line
   keeps the hours only. */
function datelineOf(s) {
  const times = s.list.map(pubTime).filter(Boolean).sort((a, b) => a - b);
  if (!times.length) return '';
  const lo = times[0], hi = times[times.length - 1];
  return sheetSpan(lo, hi, s.key ? '' : dayLabel(dayKey(new Date(hi))));
}
const tkMeta = st => { const s = srcOf(st); return `<p class="tk-meta">${markHTML(st)}<b class="tk-src">${esc(s.name)}</b><span aria-hidden="true">·</span>${timeEl(st.published_at)}</p>`; };
const tkAttrs = (st, cls) => `class="tk-story ${cls} ${statusClass(st)}" data-id="${esc(st.id)}" data-sid="${esc(st.id)}" data-status="${storyStatus(st.id, st)}"`;
/* The text under a lead's or a medium story's headline: the source's own description, labelled as such, or else the
   first line of Halcyon's summary of the story. */
const tkDeck = (st, t) => {
  const d = dekOf(st, t);
  if (d) return `${sourceDescriptionMark()}${esc(d)}`;
  const k = asArray(st.key_points).find(x => typeof x === 'string' && VI_RE.test(x) && x.trim() !== t.text.trim());
  return k ? esc(k) : '';
};
const tkLink = (st, t) =>`<a class="story-link" href="${storyHref(st)}" data-id="${esc(st.id)}">${esc(t.text)}</a>`;
/* The lead shows a photograph only. A drawn cover sets the story's name in large type, and beside the lead's headline it
   read as a second headline (mockup A, "Kitesurf" beside "Cloudflare mở mã nguồn Kitesurf"): the lead's deck takes the
   width instead. */
function tkLeadHTML(st) {
  const t = titleOf(st), img = pickImage(st), sum = tkDeck(st, t);
  const pic = img.src && img.kind !== 'cover' ? `<span class="tk-pic media">${mediaHTML(img, 'tk-lead')}</span>` : '';
  return `<article ${tkAttrs(st, `tk-lead${pic ? '' : ' no-pic'}`)}>
    ${tkMeta(st)}
    <h3 class="tk-lead-title"${langAttr(t.text)}>${tkLink(st, t)}</h3>
    <div class="tk-lead-body">${sum ? `<p class="tk-deck">${sum}</p>` : ''}${pic}</div>
  </article>`;
}
/* A medium story: its headline, two lines of its summary, the source; its picture as a stamp beside it. */
function tkSecondHTML(st) {
  const t = titleOf(st), img = pickImage(st), sum = tkDeck(st, t);
  const pic = img.src ?`<span class="tk-stamp media">${mediaHTML(img, 'tk-stamp')}</span>` : '';
  return `<article ${tkAttrs(st, `tk-second${pic ? '' : ' no-pic'}`)}>
    <div class="tk-second-text"><h4 class="tk-second-title"${langAttr(t.text)}>${tkLink(st, t)}</h4>${sum ? `<p class="tk-sum">${sum}</p>` : ''}${tkMeta(st)}</div>${pic}
  </article>`;
}
/* A row of "Điểm nhanh": the clock time in the margin (the date when the story is from another day than the sheet's
   newest), the headline, the source. top: the row opens a column of the three-column set. */
function tkRowHTML(st, day, top) {
  const t = titleOf(st), s = srcOf(st), at = new Date(pubTime(st));
  const when = dayKey(at) === day ? CLOCK.format(at) : dayMonth(at);
  return `<article ${tkAttrs(st, `tk-row${top ? ' tk-col-top' : ''}`)}>
    <time class="tk-clock" datetime="${esc(st.published_at)}" title="${esc(exact(st.published_at))}">${esc(when)}</time>
    <div class="tk-row-text"><h4 class="tk-row-title"${langAttr(t.text)}>${tkLink(st, t)}</h4><p class="tk-meta">${markHTML(st)}<span class="tk-src">${esc(s.name)}</span></p></div>
  </article>`;
}
/* One sheet. n counts the sheets drawn: every second one sets its lead on the right, so a run of sheets does not read
   as one stamp repeated. */
function stretchHTML(s, n) {
  const ranked = [...s.list].sort((a, b) => pinFirst(a, b) || frontScore(b) - frontScore(a) || rankTime(b) - rankTime(a));
  const lead = ranked[0], seconds = ranked.slice(1, STRETCH_FRONT);
  const rows = s.list.filter(st => st !== lead && !seconds.includes(st));   // the rows keep the reader's order
  const times = s.list.map(pubTime).filter(Boolean);
  const day = dayKey(new Date(times.length ? Math.max(...times) : Date.now()));
  const perCol = Math.ceil(rows.length / 3);
  const line = datelineOf(s);
  return `<section class="tk-sheet${n % 2 ? ' is-flip' : ''}"${line ? ` aria-labelledby="tk-d-${n}"` : ''}>
    ${line ? `<p class="tk-dateline" id="tk-d-${n}">${esc(line)}</p>` : ''}
    <div class="tk-front">${tkLeadHTML(lead)}${seconds.length ? `<div class="tk-seconds">${seconds.map(tkSecondHTML).join('')}</div>` : ''}</div>
    ${rows.length ? `<div class="tk-briefs"><p class="tk-briefs-label">Điểm nhanh</p><div class="tk-rows" style="--tk-rows: ${perCol}">${rows.map((st, i) => tkRowHTML(st, day, i % perCol === 0)).join('')}</div></div>` : ''}
  </section>`;
}
function renderOtherBand() {
  const box = $('#more-box');
  if (!box || !FRONT) return;
  if (!FRONT.sheets) FRONT.sheets = OTHER_STEP;
  const all = otherPlan(), plan = all.slice(0, FRONT.sheets);
  // Draw only what is new; the sheets before it are unchanged.
  let html = '', added = 0;
  plan.slice(FRONT.drawn).forEach((s, k) => {
    if (s.head) html += `<h3 class="band-title day-line" id="day-${esc(s.key)}"><time datetime="${esc(s.key)}">${esc(dayLabel(s.key))}</time></h3>`;
    html += stretchHTML(s, FRONT.drawn + k);
    added += s.list.length;
  });
  if (html) box.insertAdjacentHTML('beforeend', html);
  FRONT.drawn = plan.length;
  const ended = plan.length >= all.length && (complete || olderUnavailable);
  $('#band-more').hidden = !plan.length;
  if (added && FRONT.announce) $('#more-status').textContent = `Đã tải thêm ${added} tin.`;
  FRONT.announce = true;
  hydrateHF(box); observeSkips(); observeCardMotion(box); hydrateLoadedImages(box);
  FRONT.ended = ended;
  updateMore();
}
/* The next stretch, when the reader nears the end of "Tin khác" (the sentinel under it, watchScroll). When the window's
   stories run out, the complete snapshot's older days follow, under their headings. */
let frontLoading = false;
function loadMoreFront() {
  if (!FRONT || frontLoading || FRONT.ended) return;
  if (FRONT.sheets >= otherPlan().length) {
    if (complete || olderUnavailable) { FRONT.ended = true; updateMore(); return; }
    frontLoading = true;
    $('#feed-status').innerHTML = '<p class="loading-line"><span class="spinner" aria-hidden="true"></span>Đang tải thêm tin</p>';
    loadComplete().then(() => {
      frontLoading = false;
      $('#feed-status').innerHTML = '';
      if (!complete) olderUnavailable = true;
      if (FRONT) { FRONT.sheets += OTHER_STEP; renderOtherBand(); }
      requestAnimationFrame(() => { if (nearEnd()) loadMore(); });
    });
    return;
  }
  FRONT.sheets += OTHER_STEP;
  renderOtherBand();
  requestAnimationFrame(() => { if (nearEnd()) loadMore(); });
}
/* The band layout depends on the column count: a breakpoint change rebuilds "Tin mới" and "Tin khác" only. */
let frontColsSeen = 0;
function watchBentoCols() {
  if (watchBentoCols.on) return;
  watchBentoCols.on = true;
  const check = () => { if (filter === 'all' && FRONT && bentoCols() !== frontColsSeen) renderNewsBands(); };
  for (const q of ['(min-width: 768px)', '(min-width: 1024px)', '(min-width: 1440px)']) {
    const m = matchMedia(q); if (m.addEventListener) m.addEventListener('change', check);
  }
}
function renderNewsBands() {
  const box = $('#news-grid'); if (!box || !FRONT) return;
  const cols = bentoCols();
  frontColsSeen = cols;
  const news = frontNews(FRONT.river, cols);
  box.innerHTML = news.items.map(renderItem).join('');
  $('#band-news').hidden = !news.items.length;
  // "Tin khác" is drawn again from its first stretch with the stories "Tin mới" leaves at the new column count, as many
  // stretches as were loaded.
  FRONT.groups = [{ key: '', list: news.rest }, ...FRONT.older];
  $('#more-box').innerHTML = '';
  FRONT.drawn = 0; FRONT.ended = false; FRONT.announce = false;
  renderOtherBand();
  hydrateHF(box); observeSkips(); observeCardMotion(box); hydrateLoadedImages(box);
}
/* aside: a control that belongs to the band's own list, drawn on the heading's row ("Tin mới" carries the order). */
const bandHTML = (id, title, body, aside = '') => {
  const h = `<h2 class="band-title" id="band-${id}-h">${title}</h2>`;
  return `<section class="band band-${id}" id="band-${id}" aria-labelledby="band-${id}-h">${aside ? `<div class="band-head">${h}${aside}</div>` : h}${body}</section>`;
};
/* The order control lives on "Tin mới", the list it orders, while the front page is drawn, and waits hidden in
   #sort-home otherwise; parking it before every redraw keeps the one element (and its listeners) alive. */
const parkSortSwitch = () => { const s = $('#sort-switch'), home = $('#sort-home'); if (s && home && s.parentElement !== home) home.append(s); };
const placeSortSwitch = grid => { const slot = grid.querySelector('[data-slot="sort"]'), s = $('#sort-switch'); if (slot && s) slot.replaceWith(s); };
function frontHTML() {
  const { notable } = FRONT;
  return bandHTML('today', 'Hôm nay', `<div class="band-cells">${leadHTML(PICKLIST)}${freshTileHTML()}<i data-slot="wx"></i></div>`)
    + bandHTML('focus', 'Điểm nhấn', `<div class="band-cells">${topListHTML(FRONT_TOP)}${notable ? msnCard(notable, 'wide', true) : ''}${renderNext()}<i data-slot="cal"></i></div>`)
    + bandHTML('news', 'Tin mới', '<div class="band-cells" id="news-grid"></div>', '<i data-slot="sort"></i>')
    + renderLab()
    + bandHTML('more', 'Tin khác', '<div class="more-box" id="more-box"></div><p class="sr" id="more-status" role="status" aria-live="polite"></p>');
}

/* ---------- older days (captain, 09/11 13:16: scrolling replaces the sections) ----------
   When the ranked window runs out, the stream goes on into every other story the snapshot keeps, newest first, under a
   quiet line naming the day (Vietnam's calendar). Each story once: PLACED holds what the ranked part already shows.
   Each day has a grid of its own (placeChunk), so a story never slips above its day's line into a gap of the dense grid. */
let PLACED = new Set();
const WEEKDAY = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', timeZone: TZ });
const pubTime = st => ms(st.published_at) || rankTime(st);
function dayLabel(key) {
  const days = Math.round((new Date(dayKey(new Date())) - new Date(key)) / 864e5);
  if (days <= 0) return 'Hôm nay';
  if (days === 1) return 'Hôm qua';
  const [, m, d] = key.split('-').map(Number);
  const name = WEEKDAY.format(new Date(key + 'T12:00:00+07:00'));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${d}/${m}`;
}
function olderItems() {
  // Only from the complete snapshot, so the older days are built once, in one order (the window file may hold a few).
  if (!complete) return [];
  const rest = asArray(D && D.stories).filter(st => st && st.id && !PLACED.has(st.id)).sort((a, b) => pubTime(b) - pubTime(a));
  const out = [];
  let day = '';
  for (const st of rest) {
    PLACED.add(st.id);
    const k = dayKey(new Date(pubTime(st)));
    if (k !== day) { day = k; out.push({ t: 'day', key: k }); }
    out.push({ ...C(st), older: true });
  }
  return out;
}
const dayLineHTML = key => `<h2 class="day-line" id="day-${esc(key)}"><time datetime="${esc(key)}">${esc(dayLabel(key))}</time></h2>`;
/* The complete snapshot arrived under the same front page: its older days join the end of the stream. */
function appendOlder() {
  if (filter === 'all' && FRONT) {
    // The front page: the older days join "Tin khác", each under its heading, as the reader scrolls on.
    const add = olderGroups(olderItems());
    FRONT.older.push(...add); FRONT.groups.push(...add);
    FRONT.ended = false;
    renderOtherBand();
    requestAnimationFrame(() => { if (nearEnd()) loadMore(); });
    return;
  }
  if (filter !== 'all' || !seq.length) return;
  const more = olderItems();
  if (!more.length) { updateMore(); return; }
  seq.push(...more);
  totalCards += more.filter(x => x.t === 'card').length;
  updateMore();
  requestAnimationFrame(() => { if (nearEnd()) loadMore(); });
}

/* ---------- the first row's cards ---------- */
/* A hand-written guide wears its label on the source line of every card and row: "Hướng dẫn · Halcyon". */
const srcOf = st => { const t = titleOf(st), c = t.cov || covsOf(st)[0] || {}; const name = covName(c) || hostOf(st.url); return { name: st.kind === 'huong-dan' ? `Hướng dẫn · ${name}` : name, face: faceOfSource(c, SRC) }; };
/* Who and when. The source name is never cut (captain, 10/11: "Anthropi…"): when the line is full the time wraps
   under it. A machine-translated headline is not labelled on the front page (captain, 10/11 17:51): the label lives in
   the story page's and the story modal's footer. */
const metaHTML = st => { const s = srcOf(st); return `<p class="nc-meta">${markHTML(st)}<span class="nc-who"><span class="nc-fav" aria-hidden="true">${avatar(s.face, 'xs')}</span><span class="nc-src">${esc(s.name)}</span></span><span class="nc-when"><span class="nc-dot" aria-hidden="true"></span>${timeEl(st.published_at)}</span></p>`; };
const aiBadgeHTML = img => img.via === 'ai' ? '<span class="ai-badge" title="Ảnh minh hoạ do AI tạo"><span class="sr">Loại ảnh: </span>Ảnh minh hoạ do AI tạo</span>' : '';
/* A publisher's picture at the width its slot needs, asked of the publisher's own image server (no copy, no proxy of
   ours). The feeds link full-size originals: one Semafor lead was a 6000x4000 JPEG of 2.0 MB, which a 412 px phone
   drew at 412 px wide (Lighthouse, 11/11). These servers resize on request, each checked live on 11/11: Sanity
   (Semafor, Anthropic) and WordPress/Jetpack (`w`), Condé Nast (Wired, a path segment). Any other address keeps its
   one file. */
const RESIZERS = [
  [u => u.hostname === 'img.semafor.com' || u.hostname === 'cdn.sanity.io' || (u.hostname === 'www-cdn.anthropic.com' && u.pathname.startsWith('/images/')),
    (u, w) => { u.searchParams.set('w', w); return u; }],
  [u => /^i[0-3]\.wp\.com$/.test(u.hostname) || u.pathname.includes('/wp-content/uploads/'),
    (u, w) => { u.searchParams.set('w', w); return u; }],
  [u => u.hostname === 'media.wired.com' && u.pathname.includes('/master/pass/'),
    (u, w) => { u.pathname = u.pathname.replace('/master/pass/', `/master/w_${w},c_limit/`); return u; }],
];
function sizedSrc(src, w) {
  let u;
  try { u = new URL(src); } catch { return null; }
  const r = RESIZERS.find(([match]) => match(u));
  return r ? r[1](u, w).href : null;
}
const WIDTHS = { lead: [480, 828, 1280], card: [240, 640, 960] };
/* The slot's width (trang-msn.css, --bento-cols): on a phone the lead and a wide card run across the screen and a card's
   picture is the square beside its headline, at most 112 px (--story-card-pic); from 768 to 1023 px (three columns) the lead
   has the first row to itself, a card a third of it and a wide card's picture half of it; from 1024 px (four or five
   columns) the lead spans two columns, at most half the panel, and a card's picture a column. */
const SIZES = { lead: '(max-width: 1023px) 100vw, 50vw', wide: '(max-width: 767px) 100vw, (max-width: 1023px) 50vw, 25vw',
  // "Tin khác": the lead's picture (across a phone, a quarter of the sheet beside the deck) and a medium story's stamp.
  'tk-lead': '(max-width: 767px) 100vw, 25vw', 'tk-stamp': '(max-width: 767px) 72px, 88px',
  card: '(max-width: 767px) 112px, (max-width: 1023px) 34vw, 25vw' };
function srcsetAttrs(src, size, defer) {
  const cands = WIDTHS[size === 'lead' ? 'lead' : 'card'].map(w => [sizedSrc(src, w), w]);
  const a = defer ? 'data-' : '';
  if (!cands[0][0]) return `${a}src="${esc(src)}"`;
  return `${a}srcset="${esc(cands.map(([u, w]) => `${u} ${w}w`).join(', '))}" sizes="${SIZES[size] || SIZES.card}" ${a}src="${esc(cands[1][0])}"`;
}
/* A card's picture fills the slot Mẫu A gives it (captain, 10/11 19:3x: "phần hiển thị hình ảnh của thẻ phải dùng hết,
   ảnh gốc có thể bị xén bị che anh không quan tâm"): cropped, never banded.
   size: 'lead' (the first slide: the page's largest picture, fetched first), 'slide' (slides 2 and on: no address
   until the slide is about to show, wakeSlides), 'wide' or 'card' (lazy). */
function mediaHTML(img, size) {
  // Every picture but the lead's waits in data-src: slides for the carousel (wakeSlides), cards until they come near
  // the screen (watchCardPictures). A browser's own loading="lazy" fetches anything within 1250 px of a phone's screen,
  // so a 412 px phone fetched the pictures of the cards two and three screens down with the page (11/11: a 470 KB PNG).
  const defer = size !== 'lead';
  const loading = size === 'lead' ? 'eager' : 'lazy';
  // A cover (drawn from the story's facts, radar/covers.py) keeps its text: fitCover picks the file and the fit for the
  // slot it lands in. The wide card's half is usually narrow, so it starts on the tall file.
  if (img.kind === 'cover') return `<img class="media-img nc-img is-cover" ${defer ? 'data-' : ''}src="${esc(size === 'wide' ? img.tall : img.src)}" data-wide="${esc(img.src)}" data-tall="${esc(img.tall || img.src)}" alt="" width="640" height="360" loading="${loading}" decoding="async">`;
  const big = size === 'lead' || size === 'slide';
  const [w, h] = big ? [1280, 720] : [640, 360];
  return `<img class="media-img nc-img" ${srcsetAttrs(img.src, big ? 'lead' : size, defer)} alt="" width="${w}" height="${h}" loading="${loading}" decoding="async" referrerpolicy="no-referrer"${size === 'lead' ? ' fetchpriority="high"' : ''}>${aiBadgeHTML(img)}`;
}
/* A card's picture gets its address once the card is within about one screen of view. One observer for the page;
   cards drawn later (more stories, a redrawn tile) are found as they are added. Slides stay with wakeSlides. */
const CARD_PICTURE_MARGIN = '600px 0px';
function wakePicture(img) {
  if (img.dataset.srcset) { img.setAttribute('srcset', img.dataset.srcset); delete img.dataset.srcset; }
  if (img.dataset.src) { img.setAttribute('src', img.dataset.src); delete img.dataset.src; }
}
function watchCardPictures() {
  const seen = new WeakSet();
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); wakePicture(e.target); }
  }, { rootMargin: CARD_PICTURE_MARGIN }) : null;
  const take = root => {
    const list = root.matches && root.matches('img[data-src]') ? [root] : root.querySelectorAll ? root.querySelectorAll('img[data-src]') : [];
    for (const img of list) {
      if (seen.has(img) || img.closest('.slide')) continue;
      seen.add(img);
      if (io) io.observe(img); else wakePicture(img);
    }
  };
  new MutationObserver(records => { for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) take(n); })
    .observe(document.body, { childList: true, subtree: true });
  take(document.body);
  // A printed page shows every picture, also those of cards and slides the reader never came near.
  addEventListener('beforeprint', () => document.querySelectorAll('img[data-src]').forEach(wakePicture));
}
/* Slides 2 and on carry their picture's address in data-src (and data-srcset) until a reader is about to see them:
   the carousel stacks every slide in one place, so a lazy picture there counts as on screen and loads at once (11/11:
   three of the four pictures fetched with the page were hidden slides). */
function wakeSlides(slides) {
  for (const slide of slides) for (const img of slide.querySelectorAll('img[data-src]')) {
    if (img.dataset.srcset) { img.setAttribute('srcset', img.dataset.srcset); delete img.dataset.srcset; }
    img.setAttribute('src', img.dataset.src);
    delete img.dataset.src;
  }
}
/* A pointer over the carousel, a touch on it or focus inside it: the reader may move on, so every slide's picture loads. */
function onLeadIntent(e) {
  const lead = e.target instanceof Element && e.target.closest('.msn-lead');
  if (lead) wakeSlides(lead.querySelectorAll('.slide'));
}
function leadHTML(list) {
  if (!list.length) return '';
  const n = list.length;
  const slides = list.map((st, i) => {
    const img = pickImage(st), t = titleOf(st);
    return `<article class="slide${i ? '' : ' is-active'} ${statusClass(st)}" data-id="${esc(st.id)}" data-sid="${esc(st.id)}" data-status="${storyStatus(st.id, st)}" aria-roledescription="slide" aria-label="${i + 1} trên ${n}"${i ? ' inert' : ''}>
      <div class="slide-media media">${mediaHTML(img, i ? 'slide' : 'lead')}</div>
      <div class="slide-box"><p class="nc-kicker">Tin nổi bật</p><h2 class="slide-title"${langAttr(t.text)}><a class="story-link" href="${storyHref(st)}" data-id="${esc(st.id)}">${esc(t.text)}</a></h2>${metaHTML(st)}</div></article>`;
  }).join('');
  const nav = n > 1 ? `<div class="lead-dots pager-dots" role="group" aria-label="Chọn tin nổi bật">${list.map((st, i) => `<button type="button" data-slide="${i}" aria-label="Tin nổi bật ${i + 1}" aria-current="${i === 0}"></button>`).join('')}</div>` : '';
  return `<section class="msn-card msn-lead" id="lead" aria-roledescription="carousel" aria-label="Tin nổi bật">${slides}${nav}</section>`;
}
function showSlide(lead, n) {
  const slides = [...lead.querySelectorAll('.slide')];
  if (!slides.length) return;
  const k = (n + slides.length) % slides.length;
  wakeSlides([slides[k], slides[(k + 1) % slides.length]]);   // the one shown and the next a reader would move to
  slides.forEach((el, i) => { el.classList.toggle('is-active', i === k); el.inert = i !== k; });
  lead.querySelectorAll('.lead-dots button').forEach((b, i) => b.setAttribute('aria-current', String(i === k)));
  lead.dataset.slide = String(k);
}
/* The dots answer a finger the way iOS page dots do (captain, 16/11 10:57): a touch on the left half of the row goes back
   one story, on the right half forward one, so nobody has to land on a 16 px dot. The row and the strip under it
   (trang-msn.css, .lead-dots::after) are 44 px tall and reach the card's edge. A mouse click on a dot, and Enter or Space
   on a focused one, still pick that story; a mouse click beside the dots steps as a touch does. */
let dotsPointer = 'mouse';
function onDotsClick(e, t, dots) {
  const lead = dots.closest('.msn-lead'), dot = t.closest('button');
  if (dot && (!e.detail || (e.pointerType || dotsPointer) === 'mouse')) { showSlide(lead, +dot.dataset.slide); return; }
  const r = dots.getBoundingClientRect();
  showSlide(lead, (+lead.dataset.slide || 0) + (e.clientX < r.left + r.width / 2 ? -1 : 1));
}
/* With no prev/next buttons, a horizontal swipe on the card moves one story (left = next); a vertical one still scrolls. */
const SWIPE_MIN = 40;
let swipe = null;
function onLeadTouchStart(e) {
  const lead = e.touches.length === 1 && e.target instanceof Element && e.target.closest('.msn-lead');
  swipe = lead ? { lead, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
}
function onLeadTouchEnd(e) {
  if (!swipe) return;
  const { lead, x, y } = swipe; swipe = null;
  const t = e.changedTouches[0], dx = t.clientX - x, dy = t.clientY - y;
  if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > Math.abs(dy)) showSlide(lead, (+lead.dataset.slide || 0) + (dx < 0 ? 1 : -1));
}
function topListHTML(list) {
  if (!list.length) return '';
  return `<section class="msn-card msn-toplist" id="top-list" aria-labelledby="top-list-h"><h2 id="top-list-h">Chuyện lớn</h2><ol>${list.map((st, i) => {
    const t = titleOf(st), s = srcOf(st), img = pickImage(st);
    // The story's picture, shown only on a phone's ranked card (trang-msn.css); hidden elsewhere, so it never loads there.
    const pic = img.src ? `<span class="top-pic">${mediaHTML(img, 'card')}</span>` : '';
    return `<li class="list-row ${statusClass(st)}" data-sid="${esc(st.id)}" data-status="${storyStatus(st.id, st)}"><b class="num" aria-hidden="true">${i + 1}</b><span class="top-text"><a class="story-link top-title" href="${storyHref(st)}" data-id="${esc(st.id)}"${langAttr(t.text)}>${esc(t.text)}</a><span class="top-meta">${markHTML(st)}<span class="top-who"><span class="top-src">${esc(s.name)}</span><span aria-hidden="true">·</span>${timeEl(st.published_at)}</span></span></span>${pic}</li>`;
  }).join('')}</ol></section>`;
}

/* ---------- the story card: a picture over the source line and the headline; notable ones carry their dek ---------- */
/* A story's dek: its Vietnamese summary, unless it only repeats the headline. */
const dekOf = (st, t) => {
  const sumRaw = shown(st.summary, st.summary_vi);
  return sumRaw && VI_RE.test(sumRaw) && sumRaw.trim() !== t.text.trim() ? sumRaw : '';
};
function msnCard(st, size = '', kicker = false, extra = '') {
  const img = pickImage(st), t = titleOf(st);
  const pic = !!img.src;
  const tid = `t-${esc(st.id)}`;
  const sum = dekOf(st, t);
  const cls = ['msn-card', 'nc', size ? `nc-${size}` : '', extra, pic ? 'has-photo' : 'no-photo', statusClass(st)].filter(Boolean).join(' ');
  return `<article class="${cls}" data-id="${esc(st.id)}" data-sid="${esc(st.id)}" data-status="${storyStatus(st.id, st)}" data-via="${esc(img.via)}">
  ${pic ? `<div class="nc-photo media">${mediaHTML(img, size === 'wide' ? 'wide' : 'card')}</div>` : ''}
  <div class="nc-body">
    ${kicker ? '<p class="nc-kicker">Đáng chú ý</p>' : ''}
    ${metaHTML(st)}
    <h3 class="nc-title" id="${tid}"${langAttr(t.text)}><a class="story-link" href="${storyHref(st)}" data-id="${esc(st.id)}">${esc(t.text)}</a></h3>
    ${sum ? `<p class="nc-sum">${sourceDescriptionMark()}${esc(sum)}</p>` : ''}
  </div>
</article>`;
}

const FILTERS = {
  code: st => st.kind === 'repository' || st.kind === 'model',
};
/* "Sắp diễn ra", the one section left as a view of its own; its list comes from the snapshot's sections (the pipeline's
   choice), so it may reach outside the window. The other chapters of the bento home, and the section tabs, went when
   scrolling into older days replaced them (captain, 09/11 13:16): their old addresses land on the home feed. */
const SECTIONS = {
  'sap-toi': { sec: 'upcoming', label: 'Sự kiện', order: 'date' },
};
const RETIRED_VIEWS = new Set(['hom-nay', 'model', 'paper', 'nghe', 'chuyen-gia', 'cong-dong', 'nong']);
const secOf = f => f.startsWith('sec:') ? SECTIONS[f.slice(4)] : null;
const savedStories = () => saved.slice().reverse().map(x => STORY_ANY.get(x.key)).filter(Boolean);
function listFor(f) {
  if (f === 'all') return allStories;
  if (f === 'saved') return savedStories();
  const s = secOf(f);
  if (s) return asArray(D.sections && D.sections[s.sec]).map(id => STORY_ANY.get(id)).filter(Boolean);
  return allStories.filter(FILTERS[f] || (() => false));
}
/* A section, a filter or the saved list (Mẫu A): every matching story once, as ordinary cards, without the front
   page's first row; the view's own tiles (the repositories and models, the events, saved links) lead or close it. */
function buildFiltered(f) {
  const s = secOf(f);
  if (f === 'saved') {
    // Saved stories in the order the reader saved them (newest first); anything no longer in the snapshot follows as links.
    const out = savedStories().map(st => C(st));
    if (saved.some(x => !STORY_ANY.has(x.key))) out.push({ t: 'saved-rest' });
    return out;
  }
  if (s) {
    const list = listFor(f);
    const river = s.order === 'date'
      ? list.slice().sort((a, b) => String((eventOf(a) || {}).start_date || a.published_at).localeCompare(String((eventOf(b) || {}).start_date || b.published_at)))
      : list.slice().sort(byNew);
    if (s.sec !== 'upcoming') return river.map(st => C(st));
    // "Sự kiện": the "Ba thì" page first, then the stories the pipeline filed under upcoming events.
    return [{ t: 'ba-thi' }, ...river.map(st => C(st))];
  }
  // "Mã và mô hình" is the two lists only: a news story about a repository is told on the home stream, and here it stood
  // alone under the lists, one card in an otherwise empty row (owner, 09/11).
  if (f === 'code') return [{ t: 'repos-full' }, { t: 'models' }];
  return ordered(listFor(f)).map(st => C(st));
}
/* Saved items that left the snapshot (and saved repositories): the title and address kept at save time. */
function renderSavedRest() {
  const rest = saved.slice().reverse().filter(x => !STORY_ANY.has(x.key));
  if (!rest.length) return '';
  return `<section class="tile tile-saved" aria-labelledby="saved-h">
    <div class="tile-head"><h2 class="tile-title" id="saved-h">Đã lưu trước đây</h2><span class="tile-note">không còn trong bản tin hiện tại, chỉ lưu trên máy này</span></div>
    <ul class="saved-list">${rest.map(x => `<li><a href="${esc(safe(x.url))}" target="_blank" rel="noopener">${esc(x.title || x.url || x.key)}</a>
      <span class="saved-at">${x.at ? timeEl(x.at) : ''}</span>
      <button class="act is-saved" data-act="save" data-id="${esc(x.key)}" aria-pressed="true" aria-label="Bỏ lưu ${esc(x.title || '')}" title="Bỏ lưu">${icon('i-close')}</button></li>`).join('')}</ul></section>`;
}

/* ---------- tile: the Arena leaders, woven into the front page; the full table is the "Xếp hạng" view ---------- */
let ARENA_DATA = null;
const arenaChange = r => r.change_status === 'unlisted' ? '<small>mới vào bảng</small>'
  : r.change_status !== 'compared' || !Number.isInteger(r.rank_change) ? '<small>chưa đủ dữ liệu</small>'
  : !r.rank_change ? '<small>giữ hạng</small>'
  : r.rank_change > 0 ? `<small class="up"><span aria-hidden="true">↑ </span>tăng <span class="num">${r.rank_change}</span></small>`
  : `<small><span aria-hidden="true">↓ </span>giảm <span class="num">${-r.rank_change}</span></small>`;
function arenaTileBody(data) {
  const rows = data && data.categories && Array.isArray(data.categories.overall) ? data.categories.overall.slice(0, 5) : [];
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec((data && data.published_at) || '');
  const head = `<div class="tile-head"><h2 class="tile-title" id="arena-tile-h">Mô hình dẫn đầu</h2><span class="tile-note">LMArena${date ? ` · <span class="num">${+date[3]}/${+date[2]}</span>` : ''}</span></div>`;
  if (!rows.length) return `${head}<p class="tile-note arena-tile-empty" role="status">${data === false ? 'Chưa tải được bảng xếp hạng.' : 'Đang tải bảng xếp hạng…'}</p>
    <div class="tile-foot"><button class="text-btn" type="button" data-filter-go="rankings">Mở bảng xếp hạng</button></div>`;
  // Each leader opens the full table, so its row answers the pointer like every other list's row.
  return `${head}<ol class="arena-list">${rows.map(r => `<li class="arena-row"><button class="arena-go list-row" type="button" data-filter-go="rankings"><span class="arena-rank num">${esc(r.rank)}</span>
      <span class="arena-name"><b lang="en">${esc(modelName(r.id))}</b><span>${esc(makerName(r.maker))}${Number.isFinite(r.vote_count) ? ` · <span class="num">${fmt(r.vote_count)}</span> lượt bình chọn` : ''}</span></span>
      <span class="arena-score num">${esc(scoreText(r.score))}${arenaChange(r)}</span></button></li>`).join('')}</ol>
    <div class="tile-foot"><span>Điểm theo bình chọn, bảng tổng</span><button class="text-btn" type="button" data-filter-go="rankings">Xem đủ 10 mô hình</button></div>`;
}
function renderArenaTile() {
  if (!ARENA_DATA) loadArena().then(d => { ARENA_DATA = d; }, () => { ARENA_DATA = false; }).then(() => {
    const el = $('#arena-tile'); if (el) { el.innerHTML = arenaTileBody(ARENA_DATA); fitBandLists(); }
  });
  return `<section class="tile tile-arena" id="arena-tile" aria-labelledby="arena-tile-h">${arenaTileBody(ARENA_DATA)}</section>`;
}

/* The models and code band: the Arena leaders, "Kho mã đáng lấy" and "Mô hình đáng thử", equal tiles side by side. */
let labOpen = false;          // "Kho mã đáng lấy" opened: every filter and the whole list (captain, 10/11: one filter row)
function renderLab() {
  const tiles = renderArenaTile() + renderRepos() + (getTrendingModels().length ? renderModels() : '');
  return `<section class="band band-lab tile-band${labOpen ? ' is-open' : ''}" id="lab" aria-labelledby="lab-h"><h2 class="band-title" id="lab-h">Mô hình và mã nguồn</h2><div class="band-grid">${tiles}</div></section>`;
}
function toggleLab(btn) {
  labOpen = !labOpen;
  const band = $('#lab'); if (!band) return;
  band.classList.toggle('is-open', labOpen);
  band.querySelectorAll('[data-lab-open]').forEach(b => { b.setAttribute('aria-expanded', String(labOpen)); b.textContent = labOpen ? 'Thu gọn' : 'Mở rộng'; });
  fitBandLists();
  if (!labOpen) band.scrollIntoView({ block: 'nearest', behavior: RM.matches ? 'auto' : 'smooth' });
  btn.focus({ preventScroll: true });
}
/* A list in a tile of fixed height shows only the rows that fit whole (captain, 10/11: nothing cut mid-line); the
   rest are a click away ("Xem tất cả", "Mở rộng"). Where the tile grows with its rows (a phone, an opened band),
   every row shows. */
const FIT_LISTS = '.band-lab .arena-list, .band-lab .repo-row, .band-lab .model-list, .band-focus .msn-toplist ol';
let fitRO = null;
function fitBandLists() {
  const lists = $$(FIT_LISTS);
  if (!fitRO && 'ResizeObserver' in window) {
    const seen = new WeakMap();
    fitRO = new ResizeObserver(es => {
      if (es.some(e => { const h = Math.round(e.contentRect.height), w = Math.round(e.contentRect.width), k = seen.get(e.target); seen.set(e.target, `${w}x${h}`); return k !== `${w}x${h}`; })) requestAnimationFrame(fitBandLists);
    });
  }
  for (const list of lists) {
    if (fitRO && !list._fitObserved) { fitRO.observe(list); list._fitObserved = true; }
    const rows = [...list.children];
    rows.forEach(r => { r.hidden = false; });
    if (getComputedStyle(list).overflow !== 'hidden') continue;   // the list grows with its rows here
    const bottom = list.getBoundingClientRect().bottom + 0.5;
    let cut = false;
    rows.forEach((r, i) => { if (cut || (i > 0 && r.getBoundingClientRect().bottom > bottom)) { cut = true; r.hidden = true; } });
  }
}

function renderItem(it) {
  if (it.t === 'card') return msnCard(it.st, it.size, !!(it.opts && it.opts.kicker));
  if (it.t === 'ba-thi') return renderBaThi();
  if (it.t === 'hot') return renderHot();
  if (it.t === 'repos') return renderRepos();
  if (it.t === 'repos-full') return renderRepos(true);
  if (it.t === 'models') return renderModels();
  if (it.t === 'arena') return renderArenaTile();
  if (it.t === 'lab') return renderLab();
  if (it.t === 'fresh') return freshTileHTML();
  if (it.t === 'saved-rest') return renderSavedRest();
  return '';
}

/* The next stories: the ranked part goes into the grid itself; the older days into a block at its end, one section per
   day (its line, then its own grid of cards). */
function renderChunk(limit) {
  let html = '';
  const days = [];
  while (pos < seq.length && shownCards < limit) {
    const it = seq[pos];
    if (it.t === 'day' || it.older) days.push(it); else html += renderItem(it);
    if (it.t === 'card') shownCards++;
    pos++;
  }
  return { html, days };
}
const lastDayGrid = grid => [...grid.querySelectorAll(':scope > .msn-days .msn-day-grid')].pop() || null;
function placeChunk(grid, { html, days = [] }) {
  if (html) grid.insertAdjacentHTML('beforeend', html);
  if (!days.length) return;
  let box = grid.querySelector(':scope > .msn-days');
  if (!box) { grid.insertAdjacentHTML('beforeend', '<div class="msn-days"></div>'); box = grid.lastElementChild; }
  let target = lastDayGrid(grid), cards = '';
  const flush = () => { if (cards && target) target.insertAdjacentHTML('beforeend', cards); cards = ''; };
  for (const it of days) {
    if (it.t !== 'day') { cards += renderItem(it); continue; }
    flush();
    box.insertAdjacentHTML('beforeend', `<section class="msn-day" aria-labelledby="day-${esc(it.key)}">${dayLineHTML(it.key)}<div class="msn-day-grid"></div></section>`);
    target = lastDayGrid(grid);
  }
  flush();
}

/* ---------- infinite scroll (Mẫu A: "cuộn để xuống dưới để tải tin") ----------
   A sentinel under the grid asks for the next batch 900 px before the reader reaches it. While a batch is built a row
   of grey cards breathes in its place and "Đang tải thêm tin" is read out. The front page's ranked part runs into the
   older days (olderItems); when nothing is left the stream just ends, with one quiet action under it (captain, 09/11:
   no closing card). */
let scrollWatch = null, loadingMore = false;
const nearEnd = () => { const el = $('#feed-sentinel'); return !!el && el.getBoundingClientRect().top < innerHeight + 900; };
const gridCols = grid => getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
function setLoading(on) {
  const grid = $('#feed-grid');
  grid.querySelectorAll('.msn-sk').forEach(n => n.remove());
  $('#feed-status').innerHTML = on ? '<p class="loading-line"><span class="spinner" aria-hidden="true"></span>Đang tải thêm tin</p>' : '';
  const host = lastDayGrid(grid) || grid;
  if (on) host.insertAdjacentHTML('beforeend', Array.from({ length: gridCols(host) }, () => '<div class="msn-card msn-sk" aria-hidden="true"></div>').join(''));
}
function loadMore() {
  if (filter === 'all') { if (!$('#feed-grid').hidden) loadMoreFront(); return; }   // whole rows of "Tin khác"
  if (loadingMore || pos >= seq.length || filter === 'rankings' || $('#feed-grid').hidden) return;
  loadingMore = true;
  setLoading(true);
  const go = () => {
    setLoading(false);
    more(false);
    loadingMore = false;
    if (pos < seq.length) requestAnimationFrame(() => { if (nearEnd()) loadMore(); });
  };
  // The batch is built when the browser is idle, so the scroll that asked for it stays smooth.
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 300 }); else setTimeout(go, 0);
}
function watchScroll() {
  if (scrollWatch) return;
  if (typeof IntersectionObserver === 'undefined') { scrollWatch = true; return; }
  scrollWatch = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) loadMore(); }, { rootMargin: '0px 0px 900px 0px' });
  scrollWatch.observe($('#feed-sentinel'));
}
/* The ranked part ran out before the complete snapshot (the older days) arrived: ask for it now, with the loading line.
   Without it (offline, a failed request) the stream ends here; a later poll that brings it continues the stream. */
let waitingOlder = false, olderUnavailable = false;
function waitOlder() {
  if (waitingOlder) return;
  waitingOlder = true;
  setLoading(true);
  loadComplete().then(() => {
    waitingOlder = false;
    setLoading(false);
    if (!complete) { olderUnavailable = true; updateMore(); }
  });
}
/* Under the last story, once nothing more can come: the one quiet action, "Đánh dấu đã xem hết". */
function updateMore() {
  const end = $('#feed-end');
  const front = filter === 'all';
  if (front) {
    // The front page ends once "Tin khác" has nothing more to show.
    end.hidden = !FRONT || !FRONT.ended;
    $('#mark-all-btn').textContent = 'Đánh dấu đã xem hết';
    return;
  }
  if (pos < seq.length) { end.hidden = true; if (scrollWatch === true) more(false); return; }
  if (front && D && !complete && !olderUnavailable) { end.hidden = true; waitOlder(); return; }
  end.hidden = !totalCards || filter === 'rankings' || filter === 'code';
  $('#mark-all-btn').textContent = front ? 'Đánh dấu đã xem hết' : 'Đánh dấu nhóm này đã xem';
}

/* The weather and the calendar keep one place at the start of the grid on every section, sort and redraw (captain,
   08/11 19:50: "cố định vị trí thẻ thời tiết và âm lịch"); trang-msn.css pins their cells. They are built once and the
   same elements go back after every redraw, so the city menu, the forecast page and the weather request survive a
   filter or sort change. */
const FIXED_SLOTS = '<i data-slot="wx"></i><i data-slot="cal"></i>';
function placeFixedCards(grid) {
  if (!weatherCard) weatherCard = createWeatherCard();
  if (!calendarCard) calendarCard = createCalendarCard();
  grid.querySelector('[data-slot="wx"]')?.replaceWith(weatherCard);
  grid.querySelector('[data-slot="cal"]')?.replaceWith(calendarCard);
}

/* The build draws the lead's picture into the loading placeholder (radar/front_lead.py), so a phone fetches it with the
   page instead of after the modules and the snapshot. When the carousel's first story is that story, its picture moves
   into the drawn slide: the same element, already decoded, so it is neither fetched nor painted twice. A picture that
   failed (or is a tracking pixel, see watchPictures) is left behind, and the drawn slide asks for its own. */
function adoptEarlyLead(grid, early) {
  const img = early && early.querySelector('img');
  const story = early && early.closest('.slide');
  if (!img || !story || !PICKLIST.length || PICKLIST[0].id !== story.dataset.id) return;
  if (img.complete && img.naturalWidth < 40) return;
  const slot = grid.querySelector('#lead .slide.is-active .slide-media');
  if (slot) slot.replaceWith(early);
}

/* Views already drawn stay drawn (captain, 11/11 12:4x: "chỉ tải lại nội dung, không tải lại toàn bộ"): "Trang nhất"
   and "Mã và mô hình" keep their nodes and their scroll state when the reader opens another tab, and a tab switch puts
   them back as they were. A view is drawn again only when what it shows changed: a new snapshot, another order, or any
   redraw not caused by a tab switch (a save, a mark), which drops every kept view. "Xếp hạng" keeps its own nodes in
   #arena (arena.js). */
const KEPT_VIEWS = new Set(['all', 'code']);
const keptViews = new Map();    // filter -> { nodes, state, data, sort, empty }
let gridView = null;            // { filter, data, sort, empty } of the nodes in #feed-grid
const viewState = () => ({ PICKLIST, FRONT_TOP, FRONT_IDS, FRONT, seq, pos, shownCards, totalCards, frontColsSeen });
/* Take the drawn view out of the grid, whole. The weather, the calendar and the order control are single nodes that
   other views borrow: each leaves a slot behind and goes home, and comes back to its slot when the view returns. */
function keepGridView(grid) {
  if (!gridView || !KEPT_VIEWS.has(gridView.filter)) return;
  const sort = $('#sort-switch');
  for (const [el, slot] of [[weatherCard, 'wx'], [calendarCard, 'cal'], [sort, 'sort']]) {
    if (!el || !grid.contains(el)) continue;
    const i = document.createElement('i');
    i.dataset.slot = slot;
    el.replaceWith(i);
  }
  if (sort && !sort.isConnected) $('#sort-home').append(sort);
  keptViews.set(gridView.filter, { ...gridView, nodes: [...grid.childNodes], state: viewState() });
  gridView = null;
}
function renderFeed({ reuse = false, keepOthers = false } = {}) {
  if (!reuse && !keepOthers) keptViews.clear();
  const skeleton = $('#feed-skeleton');
  const early = skeleton && skeleton.querySelector('.msn-lead .slide-media');
  if (skeleton) skeleton.remove();
  const rankings = filter === 'rankings';
  const grid = $('#feed-grid');
  $('#arena').hidden = !rankings || !!arenaStyles;
  if (rankings && arenaStyles) arenaStyles.then(() => { if (filter === 'rankings') $('#arena').hidden = false; });
  grid.hidden = rankings;
  // "Mã và mô hình" is two lists with their own order controls, so the news order has nothing to sort there.
  const code = filter === 'code';
  $('#sort-switch').hidden = rankings || code || !D;
  $('#feed-status').innerHTML = '';
  if (rankings) {
    for (const id of ['feed-empty', 'filter-context']) $('#' + id).hidden = true;
    $('#top').removeAttribute('aria-busy');
    arenaView.show();
    renderChips();
    renderFrontMeta();
    return;
  }
  if (!D) { $('#feed-empty').hidden = false; renderChips(); return; }
  const front = filter === 'all';
  // A kept view is current while the snapshot and the order are the ones it was drawn from. The complete snapshot of the
  // same edition only adds older days: the front page takes them as it does when they arrive (appendOlder), any other
  // view is drawn again.
  const current = view => view && view.filter === filter && view.data === D.generated_at && view.sort === sortMode
    && (front || view.complete === complete);
  const kept = reuse && keptViews.get(filter);
  if (reuse && current(gridView)) {
    $('#feed-empty').hidden = !gridView.empty;           // the grid still holds this view (Xếp hạng only hid it)
    if (front && !gridView.complete && complete) { gridView.complete = true; appendOlder(); }
  } else if (current(kept)) {
    keepGridView(grid);
    keptViews.delete(filter);
    grid.replaceChildren(...kept.nodes);
    ({ PICKLIST, FRONT_TOP, FRONT_IDS, FRONT, seq, pos, shownCards, totalCards, frontColsSeen } = kept.state);
    gridView = { filter, data: D.generated_at, sort: sortMode, empty: kept.empty, complete };
    grid.classList.toggle('is-front', front);
    $('#feed-empty').hidden = !kept.empty;
    placeSortSwitch(grid);
    if (front && bentoCols() !== frontColsSeen) renderNewsBands();   // the window changed width meanwhile
    if (front && !kept.complete && complete) appendOlder();
  } else drawView(grid, front, early);
  finishView(grid);
}
/* Draw the open view into the grid from the snapshot. */
function drawView(grid, front, early) {
  const code = filter === 'code';
  if (gridView && gridView.filter !== filter) keepGridView(grid);
  ({ lead: PICKLIST, top: FRONT_TOP } = front ? chooseFront() : { lead: [], top: [] });
  grid.classList.toggle('is-front', front);
  let empty = false;
  if (front) {
    // The front page's five bands (buildFront, frontHTML); its two story bands follow the column count.
    seq = []; pos = 0; shownCards = 0; totalCards = 0;
    FRONT = buildFront();
    parkSortSwitch();
    grid.innerHTML = frontHTML();
    placeSortSwitch(grid);
    adoptEarlyLead(grid, early);
    $('#feed-empty').hidden = true;
    renderNewsBands();
    watchBentoCols();
  } else {
    FRONT = null;
    seq = buildFiltered(filter);
    pos = 0; shownCards = 0;
    totalCards = seq.filter(x => x.t === 'card').length;
    const chunk = renderChunk(PAGE_FIRST);
    empty = !chunk.html.trim() && !chunk.days.length;   // tiles with no data render nothing, so judge by the output
    $('#feed-empty').hidden = !empty;
    // The weather and the calendar are the home's furniture; a reader who opened "Mã và mô hình" came for repositories
    // and models (owner, 09/11: "QA các thành phần giao diện có nên hiển thị ở đó hay không"), so that view leaves them
    // out, and so does "Sự kiện", whose page is the approved "Ba thì" alone (11/11).
    parkSortSwitch();
    grid.innerHTML = (code || filter === 'sec:sap-toi' ? '' : FIXED_SLOTS) + chunk.html;
    placeChunk(grid, { html: '', days: chunk.days });
  }
  gridView = { filter, data: D.generated_at, sort: sortMode, empty, complete };
}
/* What every view needs once its nodes are in the grid, drawn now or kept from before. */
function finishView(grid) {
  placeFixedCards(grid);
  renderSub();
  renderChips();
  renderFrontMeta();
  initRepoPills(grid);
  fitFreshTile();
  fitBandLists();
  scheduleCountdown();
  $('#top').removeAttribute('aria-busy');
  hydrateHF(document);
  observeSkips();
  observeCardMotion(grid);
  hydrateLoadedImages(document);
  watchScroll();
  updateMore();
  requestAnimationFrame(() => { if (nearEnd()) loadMore(); });
}

function more(focus = true) {
  const grid = $('#feed-grid');
  const before = grid.querySelectorAll('.nc').length;
  placeChunk(grid, renderChunk(shownCards + PAGE_MORE));
  initRepoPills(grid);
  hydrateHF(document);
  observeSkips();
  observeCardMotion(grid);
  hydrateLoadedImages(grid);
  updateMore();
  // Keep keyboard users in place: focus the first card that just arrived.
  const next = grid.querySelectorAll('.nc')[before];
  if (focus && next) next.querySelector('.story-link').focus({ preventScroll: true });
}
/* Render further chunks until an element for a matching story exists (the first new story, #tin/<id>). */
function revealStory(pred, cardsOnly = false) {
  const sel = cardsOnly ? '#feed-grid .nc[data-sid], #feed-grid .slide[data-sid], #feed-grid .tk-story[data-sid]' : '#feed-grid [data-sid]';
  const find = () => $$(sel).find(el => !el.closest('[hidden]') && pred(el.dataset.sid));
  let el = find();
  while (!el && pos < seq.length) { more(false); el = find(); }
  // The front page: open "Tin khác" stretch by stretch until the story is there.
  while (!el && FRONT && filter === 'all' && FRONT.sheets < otherPlan().length) {
    FRONT.sheets += OTHER_STEP;
    renderOtherBand();
    el = find();
  }
  const lead = el && el.matches('.slide') && el.closest('.msn-lead');   // a carousel story: bring its slide forward
  if (lead) showSlide(lead, [...lead.querySelectorAll('.slide')].indexOf(el));
  return el || null;
}
function focusStory(el) {
  const card = el.closest('.msn-card, .tile');
  if (card && card.classList.contains('motion-entry')) {
    if (motionObserver) motionObserver.unobserve(card);
    card.style.transitionDelay = '0ms';
    card.classList.remove('motion-entry', 'is-entered');
    card.classList.add('motion-done');
  }
  window.scrollTo({ top: Math.max(0, scrollY + el.getBoundingClientRect().top - 16), behavior: RM.matches ? 'auto' : 'smooth' });
  const f = el.matches('a, button') ? el : el.querySelector('.story-link, a');
  if (f) f.focus({ preventScroll: true });
}

/* ---------- head, filters, new items ---------- */
let winH = 72, srcCount = 0;
const LABELS = {};
function renderSub() {
  // A view with a tab (the sections, "Đã lưu") needs no line: its tab is pressed and "Trang nhất" is the way back. A
  // section opened from a link (#sap-toi) has no tab, so it names itself and offers the way back.
  const sub = $('#filter-context');
  const s = secOf(filter);
  sub.hidden = !s;
  sub.innerHTML = s ? `<span class="filter-name">${esc(s.label)}</span><button class="text-btn" data-reset>Về dòng tin</button>` : '';
}
function renderChips() {
  $$('.filter-chip').forEach(b => {
    const f = b.dataset.filter;
    LABELS[f] = LABELS[f] || (b.querySelector('.chip-label') || b).textContent.trim();
    const n = !D ? 0 : f === 'all' ? allStories.length : f === 'saved' ? saved.length : f === 'rankings' ? 0 : listFor(f).length;
    // "Mã và mô hình" and "Xếp hạng" show lists, not stories: their tabs never depend on a story count.
    b.hidden = f !== 'all' && f !== 'rankings' && f !== 'code' && n === 0 && f !== filter;
    b.setAttribute('aria-pressed', String(f === filter));
  });
  const container = $('#feed-filters');
  const active = container ? container.querySelector('.filter-chip[aria-pressed="true"]') : null;
  if (container && active) glideTab(container, active);
  // A view without a tab ("Sự kiện", #sap-toi) has no tab to underline: the line fades out, and the next tab it marks
  // takes it at once instead of gliding from where it was left.
  const line = container && container.querySelector(':scope > .tab-pill');
  if (line) { line.classList.toggle('is-away', !active); if (!active) line.classList.remove('is-active'); }
  markTabOverflow(container);
  syncDock();
}
/* The phone dock (menu-cong-cu.js) marks "Sự kiện" while "Sắp diễn ra" is open and "Dòng tin" the rest of the time. */
function syncDock() {
  const dest = filter === 'sec:sap-toi' ? 'events' : 'feed';
  for (const a of $$('.mobile-nav-link[data-dest]')) {
    if (a.dataset.dest === dest) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}
/* The view's name, for screen readers only: the pressed tab shows it on screen. No update time and no date (captain,
   09/11: the calendar card already carries today's date). */
function renderFrontMeta() {
  const h = $('#front-h');
  if (h) h.textContent = filter === 'all' ? 'Toàn cảnh AI hôm nay' : (LABELS[filter] || '');
}
/* Keep the Arena deep link when its tab is selected; news filters retain their existing URL behavior. */
function setFilter(f, fromHash = false) {
  if (!D && f !== 'rankings' && f !== 'all') return;
  filter = f;
  // Each view has its own address, and choosing one adds a history entry: Back and Forward walk the tabs the reader
  // opened and a reload stays on the tab (route() reads it back).
  if (!fromHash) {
    const url = location.pathname + location.search + viewHash(f);
    if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url);
  }
  // The saved list and a section reach past the window file: draw them from the complete snapshot, never from the
  // window first (the first screen no longer loads it on its own, whenReaderActs).
  if (!complete && (f === 'saved' || f.startsWith('sec:'))) {
    setLoading(true);
    loadComplete().then(() => { setLoading(false); if (filter === f) { renderFeed({ reuse: true }); settleView(); } });
  } else { renderFeed({ reuse: true }); settleView(); }
  // A reader deep in one view starts the next at the panel's top, at once: a smooth scroll across a view that has just
  // been replaced would sweep through content that is no longer there.
  const top = $('#top').getBoundingClientRect().top;
  if (top < 0) window.scrollTo({ top: window.scrollY + top - 8, behavior: 'instant' });
  const container = $('#feed-filters');
  const active = container ? container.querySelector(`.filter-chip[data-filter="${CSSq(f)}"]`) : null;
  if (container && active) scrollChipIntoView(container, active);
}
/* The address of a view; route() reads each one back. The front page has none. */
function viewHash(f) {
  if (f === 'rankings') return '#xep-hang';
  if (f === 'code') return '#repo';
  if (f === 'saved') return '#da-luu';
  if (f.startsWith('sec:')) return '#' + f.slice(4);
  return '';
}
/* The new view arrives with a short fade (opacity only, so nothing moves and nothing shifts); the panel, the header,
   the tabs and the dock stay as they are (captain, 11/11 12:4x: "cố định những thành phần giống nhau ở mỗi tab, chỉ
   tải lại nội dung"). Under reduced motion trang-msn.css draws no fade. */
function settleView() {
  const view = filter === 'rankings' ? $('#arena') : $('#feed-grid');
  if (!view || RM.matches) return;
  view.classList.remove('is-arriving');
  void view.offsetWidth;
  view.classList.add('is-arriving');
  const done = e => {
    if (e.target !== view) return;
    view.classList.remove('is-arriving');
    view.removeEventListener('animationend', done);
  };
  view.addEventListener('animationend', done);
}
/* The window's height that is not panel: the panel's top in the page, its bottom margin and the page's bottom padding.
   trang-msn.css floors the panel at the window's height less this, so a short view fills the window as a long one
   does. It changes only when the window or the top row does. */
function floorPanel() {
  const panel = $('#top');
  if (!panel) return;
  const end = parseFloat(getComputedStyle(panel).marginBottom) || 0, pad = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
  const value = `${Math.round(panel.getBoundingClientRect().top + scrollY + end + pad)}px`;
  if (panel.style.getPropertyValue('--panel-outside') !== value) panel.style.setProperty('--panel-outside', value);
}
function renderSortSwitch() {
  $$('.sort-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sort === sortMode)));
  $('#sort-switch').hidden = false;
  const container = $('#sort-switch');
  const active = container ? container.querySelector('.sort-btn[aria-pressed="true"]') : null;
  if (container && active) glideTab(container, active);
}
function setSort(m) {
  sortMode = m === 'new' ? 'new' : 'worth';
  store.set(K.sort, sortMode);
  renderSortSwitch();
  renderFeed();
}
const newCount = () => allStories.filter(st => storyStatus(st.id, st) === 'new').length;
/* "Vừa đăng" (renamed from "Mới nhất" on 10/10 21:01 so it no longer reads as the sort switch): the top of the home, directly under the header and above "Nhiều nguồn cùng đưa". A reader opening a news
   page wants the newest first (owner, 10/10 19:50: "người dùng vào đọc tin thì luôn muốn xem tin mới trước chứ"), so
   this row holds the stories published in the last NEWEST.hours, newest first; when fewer than NEWEST.min stories are
   that young it reaches back up to NEWEST.maxHours. A newer snapshot lands here by itself (applyPending): the stories it
   brought lead the row (newest first), as many as the tile holds; the rest keep their place below. The row is a view; every story keeps its
   own place in the blocks below and in "Dòng tin", whose order is untouched. */
const NEWEST = { hours: 6, min: 4, maxHours: 24, cap: 8 };
let freshIds = [];            // the stories the last applied snapshot brought, pinned first while unread
// Rows in the tile, never more (captain, 12/11 09:23: "danh sách tin vừa đăng nó dài quá"): a pinned batch leads them,
// and what does not fit stays in its own place below, so a burst of fifty arrivals leaves the tile as calm as one.
const FRESH_TILE_ROWS = 4;
// Each row prints when the story reached Halcyon (appeared_at, else published_at) and the rows are ordered by it, so a story
// that arrives with an old source time leads; later coverage (rankTime) must not lift an older story.
const byPub = (a, b) => (ms(b.appeared_at) || pubTime(b)) - (ms(a.appeared_at) || pubTime(a));
function newestStories() {
  const young = h => allStories.filter(st => GEN - (ms(st.appeared_at) || ms(st.published_at)) <= h * 36e5 && !FRONT_IDS.has(st.id));
  let pool = young(NEWEST.hours), hours = NEWEST.hours;
  if (pool.length < NEWEST.min) { pool = young(NEWEST.maxHours); hours = NEWEST.maxHours; }
  // The unread arrived batch is guaranteed a place in the tile (its newest FRESH_TILE_ROWS), then the tile fills with the
  // newest of the rest; the rows themselves read in arrival order, so a pinned older story never jumps above a newer one.
  // One exception to the front filter (owner, 30/11: "Có, sửa đi"): the story that reached Halcyon last leads the tile even when
  // the carousel or "Chuyện lớn" shows it, so the first row always tells when the site last heard news. Only that one story,
  // and only inside the tile's age window; a tie on the arrival clock picks the first in allStories order.
  const newest = allStories.reduce((a, st) => !a || byPub(st, a) < 0 ? st : a, null);
  const again = newest && FRONT_IDS.has(newest.id) && GEN - (ms(newest.appeared_at) || ms(newest.published_at)) <= hours * 36e5 ? [newest] : [];
  const pinned = [...new Set([...freshIds.filter(id => !read.has(id)).map(id => STORY_ANY.get(id)).filter(Boolean), ...again])].sort(byPub).slice(0, FRESH_TILE_ROWS);
  const rest = pool.slice().sort(byPub).filter(st => !pinned.includes(st));
  const tile = [...pinned, ...rest.slice(0, FRESH_TILE_ROWS - pinned.length)].sort(byPub);
  return { list: [...tile, ...rest.slice(FRESH_TILE_ROWS - pinned.length)].slice(0, NEWEST.cap), hours };
}
/* "Vừa đăng" is a front-page tile (mockup B's "Tin nhanh"): the clock time each story reached Halcyon, then its headline.
   The row prints the arrival because the rows are ordered by it: a reader scanning down sees the times fall, and a story
   that came in at 14:27 reads 14:27, not the source's 22:00 of the night before above an 11:37. The source's own time
   stays in the row's title and on the story page. */
/* "Mới" (isNew): reached Halcyon within the last NEW_MARK_HOURS, or brought by the snapshot that just arrived, and not yet
   opened. Its Hot Coral chip (owner, 10/11: "cực kỳ khó nhận ra đó là thẻ tin mới") shows on every such row; the six-hour
   window is what keeps the count small. The row's headline is the headline alone, with no flame or reason before it. */
function freshItem(st) {
  const t = titleOf(st);
  const pinned = freshIds.includes(st.id) && !read.has(st.id);
  const at = st.appeared_at || st.published_at;
  const when = st.appeared_at ? `Lên Halcyon: ${exact(st.appeared_at)} · Nguồn đăng: ${exact(st.published_at)}` : exact(st.published_at);
  return `<li class="${statusClass(st)}" data-sid="${esc(st.id)}" data-status="${storyStatus(st.id, st)}"${pinned ? ' data-pinned' : ''}><a class="brief fresh-item list-row" href="https://hco.news/tin/${esc(st.id)}/" data-id="${esc(st.id)}" data-read="${esc(st.id)}">
    <time class="num" datetime="${esc(at)}" title="${esc(when)}">${esc(hhmm(new Date(at)))}</time>
    <span class="brief-h"${langAttr(t.text)}>${markHTML(st)}<span class="fresh-new" aria-hidden="true">Mới</span>${esc(t.text)}</span></a></li>`;
}
function freshInnerHTML() {
  const { list } = D && filter === 'all' ? newestStories() : { list: [] };
  if (!list.length) return '';
  // Show the whole batch (up to NEWEST.cap); the tile keeps a calm height and scrolls to the rest (owner, 13/11):
  // the arrived batch leads, then the newest of the rest, and every story still keeps its own place below.
  const shown = list;
  return `<div class="tile-head"><h2 class="tile-title" id="fresh-row-h" tabindex="-1">Vừa đăng</h2></div>
    <ul class="briefs fresh-list" id="fresh-list" data-n="${shown.length}">${shown.map(freshItem).join('')}</ul>`;
}
/* The tile keeps a calm, bounded height (beside the lead it is one grid row tall from 1100 px; on phone/tablet a
   capped height) and its list scrolls to reach the rows past the fold — no pager, no count, every row kept (owner,
   13/11: "làm cuộn, xóa pagination"; "trên mobile ... không cuộn xem thêm được"). CSS owns the height and scroll;
   this only clears any stale row-hiding from an earlier build. */
function fitFreshTile() {
  const ul = $('#fresh-row')?.querySelector('.fresh-list');
  if (!ul) return;
  [...ul.children].forEach(li => { li.hidden = false; });
  // The list scrolls inside the tile: its foot fades (trang-msn.css) while rows wait below, so the row the window cuts
  // reads as "more below", not as a drawing fault; at the end of the list the fade goes.
  const mark = () => { ul.dataset.more = ul.scrollHeight - ul.clientHeight - ul.scrollTop > 1 ? 'end' : ''; };
  if (!ul._moreWatched) { ul.addEventListener('scroll', mark, { passive: true }); ul._moreWatched = true; }
  mark();
}
function freshTileHTML() {
  const inner = freshInnerHTML();
  return inner ? `<section class="tile tile-fresh" id="fresh-row" aria-labelledby="fresh-row-h">${inner}</section>` : '';
}
/* U and #moi: the reader asks for the newest stories. A snapshot still waiting (the reader was down the page) is
   applied now, without the slide (a keyboard action never animates), then the "Vừa đăng" tile comes to the top of the
   window and its heading takes focus, for keyboard and screen-reader users. Without the tile, the first new story. */
function goFirstNew() {
  if (!D) return;
  if (pending) applyPending({ motion: false });
  if (filter !== 'all') setFilter('all', true);
  const tile = $('#fresh-row'), heading = $('#fresh-row-h');
  if (tile && !tile.hidden && heading) {
    // Mẫu A's panel head scrolls away, so the tile lands 16 px under the top of the window.
    window.scrollTo({ top: Math.max(0, scrollY + tile.getBoundingClientRect().top - 16), behavior: RM.matches ? 'auto' : 'smooth' });
    heading.focus({ preventScroll: true });
    return;
  }
  const matches = id => { const st = STORY_ANY.get(id); return !!st && storyStatus(id, st) === 'new'; };
  const el = revealStory(matches);
  if (el) focusStory(el);
  else toast('Chưa có tin mới. Trang tự kiểm mỗi 3 phút');
}
/* "Đánh dấu đã xem": everything published up to this snapshot stops counting as new. */
function markSeen() {
  if (!D) return;
  seenAll = D.generated_at; store.set(K.seenAll, seenAll); arrived = new Set();
  new Set($$('[data-sid]').map(el => el.dataset.sid)).forEach(paintStatus);
  freshIds = [];
  toast('Đã đánh dấu đã xem hết');
}

let toastT = 0;
function toast(msg) {
  const c = $('#toast-container');
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  c.replaceChildren(t);
  clearTimeout(toastT);
  toastT = setTimeout(() => t.remove(), 3200);
}

/* ---------- saving: stories and repositories, under the bento home's key and record shape ---------- */
function toggleSave(key) {
  if (!key) return;
  const st = STORY_ANY.get(key), rp = key.startsWith('repo:') ? REPO.get(key.slice(5)) : null;
  if (savedHas(key)) { saved = saved.filter(x => x.key !== key); toast('Đã bỏ lưu'); }
  else {
    if (!st && !rp) return;
    saved.push({ key, title: st ? titleOf(st).text : rp.full_name, url: st ? st.url : rp.url, at: new Date().toISOString() });
    toast('Đã lưu. Xem lại ở mục Đã lưu');
  }
  store.set(K.saved, saved.slice(-300));
  const on = savedHas(key);
  $$(`[data-act="save"][data-id="${CSSq(key)}"]`).forEach(b => { b.classList.toggle('is-saved', on); b.setAttribute('aria-pressed', String(on)); });
  // The saved view keeps an unsaved item on screen until the reader leaves it, so a mistaken tap can be undone in place.
  renderChips();
  renderSub();
}

/* ---------- a newer snapshot: polled every 3 minutes, taken in by itself while the reader is at the top ----------
   Captain, 13/11 20:1x: "tin mới tự tải, animate mượt mà, user không cần click 'có N tin mới' hoặc tải lại trình
   duyệt". A snapshot that brings new stories waits until the reader is at the top of the front page (the "Vừa đăng"
   tile or the grid's first edge on screen) and not in the middle of something (a story or a dialog open, the search
   open, a finger or button down, a scroll still moving); then the page takes it in place, keyboard focus kept.
   Further down the page it waits until the reader comes back up: changing what sits above them would move the page
   under their hand, and Safari has no scroll anchoring. A snapshot with new numbers but no new story waits for
   one that brings a story, so the page never reshuffles for nothing. */
let pending = null, pendingIds = [];
let applyWatch = 0, scrollMoving = 0, pointerDown = false;
const SCROLL_SETTLE_MS = 200;  // a scroll counts as over once no scroll event came for this long
function pendingNewIds(data) {
  const hours = Number(data.ranking && data.ranking.window_hours) || 72;
  const gen = ms(data.generated_at), from = gen - Math.max(1, hours) * 36e5;
  return asArray(data.stories).filter(st => !STORY_ANY.has(st.id) && !read.has(st.id) && !skipped.has(st.id)
    && ms(st.published_at) >= from && ms(st.published_at) <= Math.min(gen + 3e5, Date.now())).map(st => st.id);
}
async function pollSnapshot() {
  if (document.hidden || !D || !navigator.onLine) return;
  try {
    const j = await loadData({ cache: 'no-cache' });
    // The window file holds every story the new snapshot's window can share with this one, so new stories are
    // judged correctly before the complete snapshot arrives; a poll that brings the same snapshot completes it.
    if (!complete && j && j.generated_at === D.generated_at) { adoptComplete(j); return; }
    if (!j || !j.generated_at || j.generated_at <= (pending || D).generated_at) return;
    pending = j;
    pendingIds = pendingNewIds(j);
    watchPending();
  } catch { /* a failed poll keeps the current snapshot; the next poll tries again */ }
}
/* The reader is in the middle of something the redraw would take from under them. */
function readerBusy() {
  if (currentModalStoryId || document.querySelector('dialog[open]')) return true;
  const search = $('#news-search'), results = $('#ns-results');
  if (search && (search.classList.contains('open') || search.contains(document.activeElement))) return true;
  if (results && !results.hidden) return true;
  return !!(swipe || pointerDown);   // a finger on the carousel, a button held, a drag
}
const barEdge = () => Math.max(0, $('#bar') ? $('#bar').getBoundingClientRect().bottom : 0);
/* The top of the front page is on screen: the "Vừa đăng" tile, or the grid's first edge under the header. */
function readerAtTop() {
  const grid = $('#feed-grid');
  if (filter !== 'all' || !FRONT || !grid || grid.hidden) return false;
  const edge = barEdge(), tile = $('#fresh-row');
  if (tile && !tile.hidden) {
    const r = tile.getBoundingClientRect();
    if (r.height && r.bottom > edge && r.top < innerHeight) return true;
  }
  return grid.getBoundingClientRect().top >= edge;
}
function maybeApply() {
  if (!pending || !pendingIds.length || document.hidden || scrollMoving) return;
  if (readerBusy() || !readerAtTop()) return;
  applyPending();
}
/* While a snapshot waits: look again every second (a dialog closed, focus left, a finger lifted) and as soon as a
   scroll comes to rest. */
function watchPending() {
  if (!applyWatch) applyWatch = setInterval(() => {
    if (pending) maybeApply();
    else { clearInterval(applyWatch); applyWatch = 0; }
  }, 1000);
  maybeApply();
}
// Every scroll is recorded, waiting snapshot or not: a poll that lands mid-scroll must still wait for it to rest.
function onPendingScroll() {
  clearTimeout(scrollMoving);
  scrollMoving = setTimeout(() => { scrollMoving = 0; if (pending) maybeApply(); }, SCROLL_SETTLE_MS);
}
/* Take the waiting snapshot in place. With motion, every story, tile and heading that stays on the page slides from
   where it was to where it is now (FLIP), what is new fades in, and the new rows of "Vừa đăng" glow for a moment; with
   reduced motion (or for the U key, a keyboard action) the page simply changes. Either way the reader's place holds:
   nothing scrolls, and the tile they were reading stays where it was on screen. */
function applyPending({ motion = true } = {}) {
  if (!pending) return;
  const before = motion && !RM.matches ? captureLayout() : null;
  const anchor = tileAnchor(), slide = $('#lead .slide.is-active')?.dataset.sid || null, focus = focusSpot();
  const batch = pendingNewIds(pending);
  arrived = new Set(batch);
  const data = pending; pending = null; pendingIds = [];
  ingest(data);
  complete = true;              // a polled snapshot is always the complete one
  if (filter !== 'all') filter = 'all';
  if (batch.length) freshIds = batch;   // the arrivals lead "Vừa đăng" while unread
  quietRedraw = true;
  try { renderAll(); } finally { quietRedraw = false; }
  keepSlide(slide);
  holdAnchor(anchor);
  restoreFocus(focus);
  wakeNearPictures();
  if (before) playLayout(before, new Set(batch));
  if (batch.length) announce(`Đã thêm ${batch.length} tin mới`);
  setTimeout(() => { arrived = new Set(); }, 3000);
}
/* One polite announcement per batch; emptied first, so a second batch of the same size is read out too. */
function announce(msg) {
  const live = $('#fresh-announcement');
  if (!live) return;
  live.textContent = '';
  requestAnimationFrame(() => { live.textContent = msg; });
}

/* ---------- the page takes a snapshot in place (applyPending) ---------- */
// The pieces that slide: each cell of a band, each band's heading, and each story row of a list. A cell or row is known
// by its story or its id, so the one drawn again is matched with the one it replaces.
const FLIP_ITEMS = '#feed-grid .band-cells > *, #feed-grid .band > .band-title, #feed-grid .band > .band-head, #feed-grid li[data-sid]';
let quietRedraw = false;   // the redraw of a snapshot taken in place: cards on screen keep still, no rise-in again
function flipKey(el) {
  if (el.matches('li[data-sid]')) return `${el.parentElement.closest('[id]')?.id || ''}>${el.dataset.sid}`;
  if (el.parentElement.matches('.band')) return `${el.parentElement.id}^`;
  return el.id ? `#${el.id}` : el.dataset.sid ? `@${el.dataset.sid}` : el;   // a kept node (weather, calendar) is its own key
}
function captureLayout() {
  const grid = $('#feed-grid');
  if (!grid || grid.hidden || typeof grid.animate !== 'function') return null;
  const rects = new Map();
  for (const el of grid.querySelectorAll(FLIP_ITEMS)) {
    const r = el.getBoundingClientRect();
    if (r.width || r.height) rects.set(flipKey(el), r);
  }
  return rects;
}
/* The motion tokens (tokens.css), read where they are set so the page and its CSS keep one timing. */
const motionToken = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
function playLayout(before, batch) {
  const grid = $('#feed-grid');
  const duration = parseFloat(motionToken('--motion-arrive')) || 0, easing = motionToken('--ease-flow') || 'ease-out';
  if (!grid || !duration) return;
  const h = innerHeight, near = r => r.bottom > 0 && r.top < h;
  const moving = new Map();     // element -> the distance it travels, for the rows it carries
  for (const el of grid.querySelectorAll(FLIP_ITEMS)) {
    const now = el.getBoundingClientRect();
    if (!now.width && !now.height) continue;
    const was = before.get(flipKey(el));
    if (!was) { if (near(now)) arrive(el, batch, duration, easing); continue; }
    if (!near(now) && !near(was)) continue;
    const dx = was.left - now.left, dy = was.top - now.top;
    // A row rides on its moving tile: it travels only its own part of the way.
    let x = dx, y = dy;
    for (let p = el.parentElement; p && p !== grid; p = p.parentElement) {
      const m = moving.get(p);
      if (m) { x -= m[0]; y -= m[1]; break; }
    }
    if (Math.abs(x) < 1 && Math.abs(y) < 1) continue;
    // More than a screen away is too far to follow by eye: it fades in where it lands instead.
    if (Math.abs(y) > h) { if (near(now)) arrive(el, batch, duration, easing); continue; }
    moving.set(el, [dx, dy]);
    el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration, easing });
  }
}
/* Something new on screen: a row of "Vừa đăng" comes down from just above its place as the rows below make room, any
   other new piece fades in where it lands; the snapshot's own arrivals then glow for a moment (trang-msn.css). */
function arrive(el, batch, duration, easing) {
  const row = el.matches('#fresh-list > li');
  el.animate([{ opacity: 0, transform: row ? 'translateY(-50%)' : 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration, easing });
  if (row && batch.has(el.dataset.sid)) {
    el.classList.add('is-arriving');
    const done = e => { if (e.animationName === 'fresh-glow') { el.classList.remove('is-arriving'); el.removeEventListener('animationend', done); } };
    el.addEventListener('animationend', done);
  }
}
/* The reader's place: when the "Vừa đăng" tile starts above the window's top edge, its top is held where it was on
   screen, in case anything above it changed height (a page without scroll anchoring would jump). */
function tileAnchor() {
  const tile = $('#fresh-row');
  if (!tile || tile.hidden) return null;
  const top = tile.getBoundingClientRect().top;
  return top < barEdge() ? top : null;
}
function holdAnchor(top) {
  const tile = $('#fresh-row');
  if (top == null || !tile) return;
  const moved = tile.getBoundingClientRect().top - top;
  if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: 'instant' });
}
/* Keyboard focus stays where it was: on the same element when it survives the redraw (the weather, the calendar, the
   order control), else on the same control of the same story drawn again, else on the "Vừa đăng" heading. */
function focusSpot() {
  const a = document.activeElement, grid = $('#feed-grid');
  if (!a || !grid || !grid.contains(a)) return null;
  const host = a.closest('[data-sid]');
  return { el: a, id: a.id, sid: host ? host.dataset.sid : null, tag: a.tagName, index: host ? [...host.querySelectorAll(a.tagName)].indexOf(a) : -1 };
}
function restoreFocus(spot) {
  if (!spot || (document.activeElement && document.activeElement !== document.body)) return;
  let el = spot.el.isConnected ? spot.el : spot.id ? document.getElementById(spot.id) : null;
  if (!el && spot.sid) {
    const host = $(`#feed-grid [data-sid="${CSSq(spot.sid)}"]`);
    el = host && spot.index >= 0 ? host.querySelectorAll(spot.tag)[spot.index] : null;
  }
  (el || $('#fresh-row-h') || $('#top')).focus({ preventScroll: true });
}
/* The carousel stays on the story the reader was looking at, without a crossfade. */
function keepSlide(id) {
  const lead = $('#lead');
  if (!id || !lead) return;
  const i = [...lead.querySelectorAll('.slide')].findIndex(s => s.dataset.sid === id);
  if (i <= 0) return;
  showSlide(lead, i);
  lead.getAnimations({ subtree: true }).forEach(a => a.finish());
}
/* The redrawn cards on screen show their pictures at once (the browser holds them already), rather than waiting a
   frame for the picture observer and sharpening in again. */
function wakeNearPictures() {
  const grid = $('#feed-grid');
  if (!grid) return;
  const h = innerHeight;
  for (const img of grid.querySelectorAll('img[data-src]')) {
    if (img.closest('.slide')) continue;
    const r = img.getBoundingClientRect();
    if (r.bottom > -h && r.top < 2 * h) wakePicture(img);
  }
  hydrateLoadedImages(grid);
}

/* ---------- no footer (captain, 09/11): the snapshot time stays on the grid as data for measurement scripts, never on screen ---------- */
function renderSources() {
  const el = $('#feed-grid');
  if (!el) return;
  el.dataset.generated = D.generated_at || '';
}

/* ---------- live counters (live.js, as on the bento home): the numbers on screen follow the sources ---------- */
function applyLive(updates) {
  for (const u of updates) {
    if (!u.cov.metrics) u.cov.metrics = {};
    u.cov.metrics[u.metric] = u.value;
    $$(`[data-live="${CSSq(u.cov.id + '|' + u.metric)}"]`).forEach(el => { el.textContent = fmt(u.value); });
  }
}

/* ---------- addresses: every one the bento home answered, and the search page links to ---------- */
function openStory(id) {
  const st = STORY_ANY.get(id);
  if (!st) { toast('Tin này không còn trong bản tin hiện tại'); return; }
  revealStory(sid => sid === id, true);
  openStoryModal(id);
}
/* The search page's old addresses land here (tra-cuu.html forwards ?q=): the news bar's search opens with the query
   filled, and the address is cleaned so a reload or a shared link does not reopen it. */
function openSearchFromAddress() {
  const url = new URL(location.href);
  const q = url.searchParams.get('q');
  if (q == null && url.hash !== '#tim') return false;
  url.searchParams.delete('q');
  if (url.hash === '#tim') url.hash = '';
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  if (newsSearch) newsSearch.open(q || '');
  return true;
}
function route() {
  // The view already open is left alone: closing a story's window returns to the view's address, and redrawing the
  // view there would lose the reader's place.
  if (location.hash === '#xep-hang') { if (filter !== 'rankings') setFilter('rankings', true); return; }
  if (location.hash === '#tim') { openSearchFromAddress(); return; }
  if (!D) return;
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === 'top') return;                       // the browser scrolls; a filter the reader chose stays
  // No address is the front page (Back from a tab returns to it); a story's own address (tin/...) is not a view.
  if (!h) { if (filter !== 'all' && !/\/tin\/[^/]+\/?$/.test(location.pathname)) setFilter('all', true); return; }
  if (h === 'moi') { goFirstNew(); return; }
  // A retired section's old link (#hom-nay, #nong...) opens the home feed, which now scrolls on through those stories.
  if (RETIRED_VIEWS.has(h)) { history.replaceState(history.state, '', location.pathname + location.search); if (filter !== 'all') setFilter('all'); return; }
  if (h === 'repo') { if (filter !== 'code') setFilter('code', true); return; }
  if (h === 'da-luu') { if (saved.length && filter !== 'saved') setFilter('saved', true); return; }
  if (h === 'nguon') { location.replace('https://hco.news/nguon.html'); return; }
  if (SECTIONS[h]) { if (filter !== 'sec:' + h) setFilter('sec:' + h, true); return; }
  const m = /^tin\/(.+)$/.exec(h);
  if (m) openStory(m[1]);
}

/* A publisher that blocks hotlinking, a dead address or a picture too small to be one (under 40 px, a tracking pixel)
   never shows as a broken image: the card drops its picture slot and becomes a text card (Mẫu A); a carousel slide
   keeps its dark frame and shows its headline large. */
function dropPhoto(img) {
  const top = img.closest('.top-pic');   // a ranked card ("Chuyện lớn") keeps its text and loses the picture
  if (top) { top.remove(); return; }
  const tk = img.closest('.tk-pic, .tk-stamp');   // so does a story of "Tin khác": its text takes the width
  if (tk) { tk.closest('.tk-story')?.classList.add('no-pic'); tk.remove(); return; }
  const card = img.closest('.nc, .slide');
  if (!card) return;
  const st = STORY_ANY.get(card.dataset.id);
  if (st) { const cv = coverPick(st); PICKED.set(st.id, cv); card.dataset.via = cv.via; }
  card.classList.remove('has-photo');
  card.classList.add('no-photo');
  (img.closest('.nc-photo, .slide-media') || img).remove();
}
/* Failed pictures use the site's factual cover without consulting external providers. */
function watchPictures() {
  document.addEventListener('load', e => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.classList.contains('nc-img') && img.naturalWidth < 40) dropPhoto(img);
  }, true);
  document.addEventListener('error', e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.classList.contains('av-img')) return;
    if (img.classList.contains('nc-img')) { dropPhoto(img); return; }
    const thumb = img.closest('.thumb');
    if (thumb) {
      const st = STORY_ANY.get(thumb.dataset.id);
      if (st && st.image_screened) PICKED.set(st.id, coverPick(st));
      thumb.innerHTML = st ? miniCover(st) : '';
      return;
    }
    if (img.closest('.bt-frame, .repo-img, .model-img')) img.remove();   // a stream keeps its dark screen
  }, true);
}

/* ---------- keyboard: the bento home's shortcuts ---------- */
const STORY_SEL = '#feed-grid .story-link, #feed-grid .hot-row, #feed-grid .repo';
const storyEls = () => $$(STORY_SEL).filter(el => el.getClientRects().length && !el.closest('[hidden], [inert]'));
function move(dir) {
  const list = storyEls(); if (!list.length) return;
  let i = list.indexOf(document.activeElement);
  if (i < 0) {
    // Nothing focused yet: start from the first story below the bar, so J lands on what the reader is looking at.
    const top = $('#bar').getBoundingClientRect().bottom;
    const first = list.findIndex(el => el.getBoundingClientRect().top >= top);
    i = (first < 0 ? list.length : first) - (dir > 0 ? 1 : 0);
  }
  const next = list[Math.max(0, Math.min(list.length - 1, i + dir))];
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'nearest', behavior: RM.matches ? 'auto' : 'smooth' });
}
const currentEl = () => { const a = document.activeElement; return a && a.closest ? a.closest('[data-sid]') : null; };
function openCurrent() {
  const el = currentEl(); if (!el) return;
  const a = el.matches('a[href]') ? el : el.querySelector('.story-link, a.repo, a[href]');
  if (!a) return;
  window.open(a.href, '_blank', 'noopener');
  markRead(el.dataset.sid);
}
function onKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  const t = e.target instanceof Element ? e.target : null;
  if (t && t.closest('input,textarea,select,[contenteditable="true"]')) return;
  if ($('#keys').open || (player && player.isOpen())) return;
  const k = e.key;
  const dots = t && t.closest('.lead-dots');
  if (dots && (k === 'ArrowLeft' || k === 'ArrowRight')) {   // the lead's dots: arrows move the story and keep focus on its dot
    e.preventDefault();
    const lead = dots.closest('.msn-lead');
    showSlide(lead, (+lead.dataset.slide || 0) + (k === 'ArrowRight' ? 1 : -1));
    dots.querySelectorAll('button')[+lead.dataset.slide].focus();
    return;
  }

  if (currentModalStoryId) {
    if (k === 'Escape') {
      e.preventDefault();
      closeStoryModal();
      return;
    }
    if (k === 's' || k === 'S') {
      e.preventDefault();
      toggleSave(currentModalStoryId);
      syncModalSaveState();
      return;
    }
    return;
  }

  if (k === 'Escape') {
    const panel = t && t.closest('.cov-list:not([hidden])');
    const card = t && t.closest('.feed-card');
    const btn = card && card.querySelector('.cov-btn[aria-expanded="true"]');
    if (btn && (panel || t === btn)) { toggleDetail(btn, false); btn.focus(); }
    return;
  }
  if (k === 'j' || k === 'J') { e.preventDefault(); move(1); }
  else if (k === 'k' || k === 'K') { e.preventDefault(); move(-1); }
  else if (k === 'o' || k === 'O') openCurrent();
  else if (k === 's' || k === 'S') { const el = currentEl(); if (el) toggleSave(el.dataset.sid); }
  else if (k === 'l' || k === 'L') {
    const el = currentEl(), st = el && STORY_ANY.get(el.dataset.sid), cal = st ? calOf(st) : null;
    if (cal) addToCalendar(cal); else if (el) toast('Tin này không có lịch để thêm');
  }
  else if (k === 'u' || k === 'U') goFirstNew();
  else if (k === 'm' || k === 'M') { if (D && newCount()) markSeen(); }
  else if (k === 'g' || k === 'G') { scrollTo({ top: 0, behavior: RM.matches ? 'auto' : 'smooth' }); }
  else if (k === '/') { e.preventDefault(); if (newsSearch) newsSearch.open(); }
  else if (k === '?') { e.preventDefault(); $('#keys').showModal(); }
}

/* ---------- events ---------- */
function onClick(e) {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;

  // Modal interactions
  if (t.closest('#story-modal-close')) {
    e.preventDefault();
    closeStoryModal();
    return;
  }
  if (t.closest('#story-modal-save, #story-act-save, [data-story-act="save"]')) {
    e.preventDefault();
    if (currentModalStoryId) {
      toggleSave(currentModalStoryId);
      syncModalSaveState();
    }
    return;
  }
  if (t.closest('#story-modal-share, #story-act-share, [data-story-act="share"]')) {
    e.preventDefault();
    if (currentModalStoryId) {
      const u = 'https://hco.news/tin/' + encodeURIComponent(currentModalStoryId) + '/';
      if (navigator.clipboard) {
        navigator.clipboard.writeText(u).then(() => toast('Đã chép liên kết bài viết'), () => toast(u));
      } else {
        toast(u);
      }
    }
    return;
  }
  if (t === document.getElementById('story-dialog')) {
    closeStoryModal();
    return;
  }
  const pl = t.closest('a[data-play]');
  if (pl && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0 && playStream(pl.dataset.play, pl)) {
    e.preventDefault();
    return;
  }

  // Intercept clicks on story links or cards to open modal
  const storyLink = t.closest('.story-link, .hot-row[data-sid], .pick-row[data-sid], .fresh-item[data-id]');
  if (storyLink && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
    const sid = storyLink.dataset.id || storyLink.dataset.sid || storyLink.closest('[data-sid]')?.dataset.sid;
    if (sid && STORY_ANY.has(sid)) {
      e.preventDefault();
      openStoryModal(sid);
      return;
    }
  }

  const act = t.closest('.act');
  if (act && act.dataset.act === 'copy') {
    const u = act.dataset.url;
    (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject(new Error())).then(() => toast('Đã chép liên kết'), () => toast(u));
    return;
  }
  if (act && act.dataset.act === 'save') { toggleSave(act.dataset.id); return; }
  const cov = t.closest('.cov-btn'); if (cov) { toggleDetail(cov); return; }
  const lx = t.closest('[data-lab-open]'); if (lx) { toggleLab(lx); return; }
  const cal = t.closest('[data-cal]'); if (cal) { e.preventDefault(); addToCalendar(calOf(STORY_ANY.get(cal.dataset.cal))); return; }
  const cl = t.closest('[data-cal-live]'); if (cl) { e.preventDefault(); addToCalendar(liveCal(asArray(D.live).find(v => v.video_id === cl.dataset.calLive))); return; }
  const ce = t.closest('[data-cal-ev]');
  if (ce) {
    e.preventDefault();
    const ev = asArray(D.events).find(x => String(x.id) === ce.dataset.calEv);
    if (ev) addToCalendar(eventCal(ev));
    return;
  }
  const area = t.closest('[data-area]');
  if (area) { const a = area.dataset.area; if (areas.has(a)) areas.delete(a); else areas.add(a); store.set(K.areas, [...areas]); repoVisibleLimit = repoPageSize(areas.size > 0); rerenderRepos(); return; }
  if (t.closest('[data-area-clear]')) { areas.clear(); store.set(K.areas, []); repoVisibleLimit = REPO_PAGE_DEFAULT; rerenderRepos(); return; }
  const rc = t.closest('button[data-repo-view],button[data-repo-window],button[data-repo-total]');
  if (rc) {
    const k = ['repoView', 'repoWindow', 'repoTotal'].find(k => rc.dataset[k] != null);
    if (k === 'repoView' && areas.size > 0) {
      areas.clear();
      store.set(K.areas, []);
    }
    repoVisibleLimit = repoPageSize(areas.size > 0);
    setRepo(k.slice(4).toLowerCase(), rc.dataset[k]);
    return;
  }
  const moreBtn = t.closest('[data-repo-more]');
  if (moreBtn) { showMoreRepos(moreBtn); return; }
  if (t.closest('#keys-x')) { $('#keys').close(); return; }
  if (t.closest('[data-reset]')) { setFilter('all'); return; }
  if (t.closest('#mark-all-btn')) {
    if (!D) return;
    // The front page shows every story of the snapshot (the ranked part, then the older days).
    (filter === 'all' ? asArray(D.stories) : listFor(filter)).forEach(st => markRead(st.id));
    if (filter === 'all') markSeen();
    else toast('Đã đánh dấu nhóm này đã xem');
    return;
  }
  const dots = t.closest('.lead-dots');
  if (dots) { onDotsClick(e, t, dots); return; }
  onOpenLink(e);
}
/* Opening a story by any link (left, middle or keyboard) marks it seen. */
function onOpenLink(e) {
  const t = e.target instanceof Element ? e.target : null;
  const a = t && t.closest('a[data-read], a.story-link');
  if (!a) return;
  markRead(a.dataset.read || a.dataset.id);
}
function attachEvents() {
  // The logo is the way back to the very top of the front page (captain, 11/11 14:50: it used to jump to #top, which
  // scrolled the panel to the window's edge and left the search bar touching it, and the address became /#top). The
  // tab, the scroll and the address are set here, with no page load; without script the link is a plain "/". An
  // extension's logo points at the live site and is left to the browser, as is a click with a modifier key.
  $('.feed-brand').addEventListener('click', e => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if ($('.feed-brand').getAttribute('href') !== '/') return;
    e.preventDefault();
    const moved = filter !== 'all';
    if (moved) setFilter('all');
    else if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    window.scrollTo({ top: 0, behavior: moved || RM.matches ? 'instant' : 'smooth' });
  });
  $('#feed-filters').addEventListener('click', e => { const b = e.target.closest('.filter-chip'); if (b) setFilter(b.dataset.filter); });
  $('#feed-filters').addEventListener('scroll', e => markTabOverflow(e.currentTarget), { passive: true });
  if (document.fonts) document.fonts.ready.then(() => markTabOverflow($('#feed-filters')));
  // The order control's pill takes its width from the chosen button, which grows when the site font arrives: follow
  // the control's size, or the raised side stays narrower than its label (measured 9.6 px on a loaded machine).
  if ('ResizeObserver' in window && $('#sort-switch')) {
    new ResizeObserver(() => {
      const sort = $('#sort-switch'), on = sort.querySelector('.sort-btn[aria-pressed="true"]');
      if (on) glideTab(sort, on, { immediate: true });
    }).observe($('#sort-switch'));
  }
  floorPanel();
  addEventListener('resize', floorPanel);
  if ('ResizeObserver' in window && $('#masthead')) new ResizeObserver(floorPanel).observe($('#masthead'));
  // The same for the section tabs' underline: a tab's label grows when the site font arrives.
  if ('ResizeObserver' in window && $('#feed-filters')) {
    const tabs = $('#feed-filters');
    const ro = new ResizeObserver(() => {
      const on = tabs.querySelector('.filter-chip[aria-pressed="true"]');
      if (on) glideTab(tabs, on, { immediate: true });
    });
    tabs.querySelectorAll('.filter-chip').forEach(c => ro.observe(c));
  }
  // Tiles that lead to a view of their own ("Xem đủ 10 mô hình" opens "Xếp hạng").
  document.addEventListener('click', e => {
    const go = e.target instanceof Element && e.target.closest('[data-filter-go]');
    if (go) { setFilter(go.dataset.filterGo); $('#top').focus({ preventScroll: true }); }
  });
  newsSearch = createNewsSearch({
    root: $('#news-search'),
    getStories: () => allStories,
    onOpenStory: id => {
      if (!STORY_ANY.has(id)) return false;
      openStoryModal(id);
      return true;
    },
  });
  // "Tìm tin" beside the field (Mẫu A) runs the search on what is typed, or puts the cursor in the field.
  const go = $('#ns-go');
  if (go) go.addEventListener('click', () => newsSearch.open($('#ns-q').value));
  $('#sort-switch').addEventListener('click', e => {
    const b = e.target.closest('.sort-btn');
    if (!b) return;
    if (b.dataset.sort) setSort(b.dataset.sort);
  });
  $('#reset-filter-btn').addEventListener('click', () => setFilter('all'));
  // A waiting snapshot (applyPending) lets a scroll, a held finger or button finish before it changes the page.
  window.addEventListener('scroll', onPendingScroll, { passive: true });
  document.addEventListener('pointerdown', e => { pointerDown = true; dotsPointer = e.pointerType; }, { capture: true, passive: true });
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { pointerDown = false; }, { capture: true, passive: true });
  window.addEventListener('blur', () => { pointerDown = false; });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measureBar).observe($('#bar'));
  $('#keys').addEventListener('click', e => { if (e.target === $('#keys')) $('#keys').close(); });
  window.addEventListener('resize', () => {
    measureBar();
    const filters = $('#feed-filters');
    if (filters) {
      const activeChip = filters.querySelector('.filter-chip[aria-pressed="true"]');
      if (activeChip) {
        glideTab(filters, activeChip, { immediate: true });
        scrollChipIntoView(filters, activeChip);
      }
      markTabOverflow(filters);
    }
    const sort = $('#sort-switch');
    if (sort) {
      const activeSort = sort.querySelector('.sort-btn[aria-pressed="true"]');
      if (activeSort) glideTab(sort, activeSort, { immediate: true });
    }
    initRepoPills();
  }, { passive: true });
  document.addEventListener('click', onClick);
  document.addEventListener('touchstart', onLeadTouchStart, { passive: true });
  // Kept for the page's life: every new snapshot redraws the carousel with its later slides unaddressed again.
  for (const type of ['pointerover', 'focusin', 'touchstart']) document.addEventListener(type, onLeadIntent, { passive: true });
  document.addEventListener('touchend', onLeadTouchEnd, { passive: true });
  document.addEventListener('auxclick', e => { if (e.button === 1) onOpenLink(e); });
  document.addEventListener('keydown', onKey);

  const playerDialog = document.getElementById('player-dialog');
  if (playerDialog && PLAYER_ON) player = createPlayer(playerDialog);
  const storyDialog = document.getElementById('story-dialog');
  if (storyDialog) {
    storyDialog.addEventListener('cancel', e => {
      e.preventDefault();
      closeStoryModal();
    });
  }
  window.addEventListener('popstate', e => {
    if (e.state && e.state.storyModal) {
      openStoryModal(e.state.storyModal, { pushHistory: false, fromHistory: true });
    } else if (currentModalStoryId) {
      closeStoryModal({ fromHistory: true });
    }
  });
}

/* ---------- one snapshot in: everything the page derives from it ---------- */
function ingest(data) {
  D = data;
  SRC = new Map(asArray(D.sources).map(s => [s.id, s]));
  winH = Number(D.ranking && D.ranking.window_hours);
  if (!Number.isFinite(winH) || winH <= 0) winH = 72;
  const gen = ms(D.generated_at), from = gen - winH * 36e5;
  GEN = gen || Date.now();
  allStories = asArray(D.stories).filter(st => { const t = rankTime(st); return t && t >= from && t <= gen + 3e5; })
    .sort(byNew);
  STORY = new Map(allStories.map(st => [st.id, st]));
  STORY_ANY = new Map(asArray(D.stories).map(st => [st.id, st]));
  REPO = new Map(asArray(D.repos).filter(r => r && r.id != null && r.full_name).map(r => [String(r.id), r]));
  srcCount = new Set(allStories.flatMap(st => (st.coverage || []).map(c => c.author_handle
    ? 'x' : srcName(c.source)))).size;
  WORTHS.clear(); PICKED.clear(); WORDS.clear();
  const hot = allStories.filter(st => st.hot_score > 0).sort((a, b) => b.hot_score - a.hot_score);
  const k = Math.max(3, Math.min(10, Math.round(allStories.length / 12)));
  bigSet = new Set(hot.slice(0, k).map(st => st.id));
  allStories.forEach(st => { if (nSrc(st) >= 3) bigSet.add(st.id); });
  matchPicks(RAW_PICKS);
  ({ lead: PICKLIST, top: FRONT_TOP } = chooseFront());
}
function renderAll() {
  renderChips();
  renderSortSwitch();
  renderFeed();
  renderSources();
  measureBar();
}
/* The window's scroll padding keeps a jumped-to element clear of the header (feed.css, --feed-bar-height). */
function measureBar() {
  const bar = $('#bar');
  if (bar) document.documentElement.style.setProperty('--feed-bar-height', `${bar.offsetHeight}px`);
}

/* ---------- start ---------- */
const whenIdle = () => new Promise(r => {
  const go = () => 'requestIdleCallback' in window ? requestIdleCallback(() => r(), { timeout: 3000 }) : setTimeout(r, 1000);
  if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
});
function startLifecycle() {
  setInterval(pollSnapshot, SNAPSHOT_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollSnapshot(); });
  document.addEventListener('visibilitychange', scheduleCountdown);   // stops while hidden, catches up on return
  if (RM.addEventListener) RM.addEventListener('change', scheduleCountdown);
  // Relative times stay honest while the tab is open; the source panel uses an absolute date.
  setInterval(() => { $$('[data-ago]').forEach(el => { el.textContent = ago(el.dataset.ago); }); }, 60_000);
  window.storyStatus = storyStatus;
  window.openStoryModal = openStoryModal; window.closeStoryModal = closeStoryModal; window.getStory = id => STORY_ANY.get(id);
}
async function startLiveLayer() {
  await whenIdle();
  try {
    const { startLive } = await import('./live.js');
    startLive({
      getStories: () => D.stories,
      priority: hnId => { const st = asArray(D.stories).find(s => (s.coverage || []).some(c => (c.discussion_url || '').endsWith('=' + hnId))); return st ? (st.hot_score || 0) : 0; },
      onUpdates: applyLive,
      onStatus: () => {},
      // The Hugging Face papers list is 175 KB for a few upvote counters on cards below the first screen: it waits for
      // the reader's first scroll, touch, key or click (whenReaderActs), then for the page to be idle.
      later: { 'hf-papers': whenReaderActs() },
    });
  } catch (e) { console.warn('live counters unavailable; the snapshot numbers stay', e); }
}
/* Field rankings add repositories the snapshot does not carry; every ingest rebuilds REPO from the snapshot. */
function mergeFieldRepos() {
  if (!FIELD_DATA || !Array.isArray(FIELD_DATA.fields)) return;
  for (const f of FIELD_DATA.fields) {
    for (const r of [...asArray(f.ranked), ...asArray(f.tracking)]) {
      const key = String(r.id || r.repository_id || r.full_name);
      if (!REPO.has(key)) REPO.set(key, r);
    }
  }
}
/* The complete snapshot, once, at low priority so it never competes with the first screen's pictures. */
function loadComplete() {
  if (complete || !D || !navigator.onLine) return Promise.resolve();
  if (!completeLoad) {
    completeLoad = loadData({ priority: 'low' }).then(adoptComplete).catch(e => {
      console.warn('complete snapshot unavailable; the feed keeps the window stories and tries again on the next poll', e);
    }).finally(() => { completeLoad = null; });
  }
  return completeLoad;
}
/* The same snapshot as the window file draws the same feed, so the page stays as the reader sees it: only a view that
   reaches outside the window (a section, saved stories) is drawn again. A newer snapshot redraws everything; an older
   one (a deploy still spreading) is dropped and the next poll asks again. */
function adoptComplete(data) {
  if (complete || !data || !data.generated_at || data.generated_at < D.generated_at) return;
  const same = data.generated_at === D.generated_at;
  ingest(data);
  mergeFieldRepos();
  complete = true;
  if (!same) renderAll();
  else if (filter !== 'all' && filter !== 'rankings') renderFeed({ keepOthers: true });
  else { renderChips(); appendOlder(); }
}
/* Addresses that name a section, the saved list or a story outside the window wait for the complete snapshot. */
function needsComplete(beforeData = false) {
  if (complete || (!D && !beforeData)) return false;
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)); } catch { return false; }
  const m = /^tin\/(.+)$/.exec(h);
  return !!SECTIONS[h] || h === 'da-luu' || (!!m && (beforeData || !STORY_ANY.has(m[1])));
}
async function routeWhenReady() {
  if (needsComplete()) await loadComplete();
  route();
}
async function init() {
  loadLateStyles();
  const th = store.get(K.theme, null);
  if (th) document.documentElement.setAttribute('data-theme', th);
  watchImageErrors();
  watchPictures();
  watchImageLoad();
  watchCardPictures();
  attachEvents();
  openSearchFromAddress();
  arenaView = createArenaView($('#arena'));
  addEventListener('hashchange', routeWhenReady);
  route();
  try {
    // A reader who saved work areas sees the repositories tile drawn from them (renderRepos), and the "Mã và mô hình"
    // view offers them: for those two the field rankings are part of the first draw, so the tile never swaps lists.
    const fieldsFirst = needsFieldsFirst();
    const [, data, picks, , fieldData] = await Promise.all([loadImages(), loadFirst(), loadPicks(), stylesReady,
      fieldsFirst ? loadFieldRankings('auto') : null]);
    RAW_PICKS = picks;
    ingest(data);
    if (fieldData) setFieldRankings(fieldData);
    sortMode = store.get(K.sort, store.get(LEGACY.sort, 'worth')) === 'new' ? 'new' : 'worth';
    for (const [k, s] of Object.entries(SECTIONS)) LABELS['sec:' + k] = s.label;
    renderAll();
  } catch (err) {
    console.error('feed load failed', err);
    $('#top').removeAttribute('aria-busy');
    const skeleton = $('#feed-skeleton');
    if (skeleton) skeleton.remove();
    // The news failed, not the weather or the date: those two cards stay in their place. The message and its button
    // come first, above them, so a reader sees on the first screen what happened and how to try again.
    // "Sự kiện" (#sap-toi) never got its view drawn (it waits for the data): it names its own loss.
    const events = location.hash === '#sap-toi';
    const grid = $('#feed-grid');
    grid.innerHTML = FIXED_SLOTS;
    placeFixedCards(grid);
    const em = $('#feed-empty');
    grid.before(em);
    em.classList.add('is-error');
    em.setAttribute('role', 'alert');
    em.querySelector('h2').textContent = events ? 'Chưa nạp được sự kiện' : 'Chưa nạp được dòng tin';
    if (events) {   // no tab is "Sự kiện": none is marked
      $$('.filter-chip').forEach(b => b.setAttribute('aria-pressed', 'false'));
      $('#feed-filters > .tab-pill')?.classList.add('is-away');
    }
    em.querySelector('p').textContent = 'Bạn kiểm tra kết nối mạng rồi thử lại nhé.';
    const b = $('#reset-filter-btn');
    b.textContent = 'Tải lại';
    b.addEventListener('click', () => location.reload());
    em.hidden = filter === 'rankings';
    return;
  }
  const reopen = history.state && history.state.storyModal;
  if (reopen && !STORY_ANY.has(reopen)) await loadComplete();
  if (reopen && STORY_ANY.has(reopen)) {
    openStoryModal(reopen, { pushHistory: false, fromHistory: true });
  } else {
    await routeWhenReady();
  }
  startLifecycle();
  startLiveLayer();
  whenIdle().then(async () => {
    if (!navigator.onLine) return;
    await loadComplete();
    applyFieldRankings(await loadFieldRankings());
  });
}
const needsFieldsFirst = () => false;   // the new tab draws from storage first
function setFieldRankings(fieldData) {
  if (!fieldData || !Array.isArray(fieldData.fields)) return false;
  FIELD_DATA = fieldData;
  FIELD_MAP = new Map(FIELD_DATA.fields.map(f => [f.id, f]));
  mergeFieldRepos();
  return true;
}
function applyFieldRankings(fieldData) {
  if (setFieldRankings(fieldData)) rerenderRepos();
}
/* The complete snapshot (radar-ui.json, 180 KB) holds the stories past the first screen: it waits for the reader's first
   scroll, touch, key or click instead of loading with the page (11/11: it was a sixth of a phone's first load). Every
   view that needs it sooner still asks for it at once (needsComplete, the end of the window, the snapshot poll). */
function whenReaderActs() {
  return new Promise(resolve => {
    const types = ['scroll', 'pointerdown', 'click', 'keydown', 'touchstart', 'focusin', 'wheel'];
    const go = () => { types.forEach(t => removeEventListener(t, go, true)); whenIdle().then(resolve); };
    types.forEach(t => addEventListener(t, go, { capture: true, passive: true }));
  });
}

init();
