// The Gift of Tab — app shell: routing, pop-out menu, offline support.
import { h, icon } from './ui.js';
import * as S from './store.js';
import * as Sync from './sync.js';
import { logo } from './art.js';
import { songScreen } from './song.js';
import { scoreScreen } from './score/screen.js';
import { techScreen } from './score/techscreen.js';
import { tunerScreen } from './tuner.js';
import { learnScreen } from './learn.js';
import { showsScreen } from './shows.js';
import { homeScreen, playlistScreen, calendarScreen, settingsScreen, newSongSheet, importSheet, concertSheet } from './pages.js';

const app = document.getElementById('app');
let cleanup = null;

function nav(hash) { if (location.hash === hash) route(); else location.hash = hash; }

// ---- pop-out menu
const drawer = h('nav', { class: 'drawer', 'aria-label': 'Main menu' });
const scrim = h('div', { class: 'scrim', onclick: closeDrawer });
document.body.append(scrim, drawer);
function closeDrawer() { document.body.classList.remove('drawer-open'); }
window.openDrawer = () => {
  drawer.innerHTML = '';
  const item = (ico, label, fn) => h('button', { type: 'button', class: 'dr-item', onclick: () => { closeDrawer(); fn(); } }, icon(ico), h('span', {}, label));
  const pls = S.playlists();
  drawer.append(...[
    h('div', { class: 'dr-logo' }, logo('md')),
    item('home', 'Home', () => nav('#/')),
    item('plus', 'New tab', () => newSongSheet(nav)),
    item('import', 'Import tab', () => importSheet(nav)),
    item('tuner', 'Tuner', () => nav('#/tuner')),
    item('learn', 'Learn & quizzes', () => nav('#/learn')),
    item('cal', 'Practice calendar', () => nav('#/calendar')),
    item('chart', 'Shows & crowd', () => nav('#/shows')),
    item('star', 'Concert date', () => concertSheet(() => route())),
    item('cloud', 'Sync & settings', () => nav('#/settings')),
    pls.length ? h('div', { class: 'dr-label' }, 'Playlists') : null,
    ...pls.map(p => item('list', p.name, () => nav('#/playlist/' + p.id))),
    h('div', { class: 'dr-foot' }, Sync.isConnected() ? '☁️ Synced via GitHub' : 'Not syncing yet')].filter(Boolean)); // (a bare null would show as the word "null")
  document.body.classList.add('drawer-open');
};
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });

// ---- keep screen awake on tabs (stage!)
let wake = null;
async function setWake(on) {
  try {
    if (on && S.pref('wake', true) && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    if (!on && wake) { await wake.release(); wake = null; }
  } catch { wake = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && location.hash.startsWith('#/song/')) setWake(true); });

// ---- remember where you were scrolled on list screens (home, playlists, Learn…), so coming back
// out of a song puts you back at the same spot instead of the top
const scrollMem = (() => { try { return JSON.parse(sessionStorage.getItem('gotab.scroll') || '{}'); } catch { return {}; } })();
let curKey = null;
const keyOf = (hash) => hash.replace(/^#/, '').split('?')[0] || '/';
function saveScroll() {
  if (!curKey || curKey.startsWith('/song/')) return;
  scrollMem[curKey] = window.scrollY;
  try { sessionStorage.setItem('gotab.scroll', JSON.stringify(scrollMem)); } catch {}
}
function restoreScroll(key) {
  const y = scrollMem[key];
  if (!y || key.startsWith('/song/')) return;
  let moved = false;
  const mark = () => { moved = true; };
  ['touchstart', 'wheel', 'keydown'].forEach(t => window.addEventListener(t, mark, { once: true, passive: true }));
  // try a few times: parts of the page (like the song inbox) can fill in a moment later
  [0, 120, 400, 900].forEach(ms => setTimeout(() => { if (!moved && curKey === key) window.scrollTo(0, Math.min(y, document.documentElement.scrollHeight)); }, ms));
}
window.addEventListener('pagehide', saveScroll);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveScroll(); });

// ---- router
function route() {
  saveScroll();
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  closeDrawer();
  document.querySelectorAll('.sheet-wrap').forEach(s => s.remove());
  app.innerHTML = '';
  window.scrollTo(0, 0);
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const q = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  document.body.dataset.screen = parts[0] || 'home';
  window.setTopColor('#EEF5F1');
  setWake(parts[0] === 'song');
  if (parts[0] === 'song') {
    const sg = S.getSong(parts[1]);
    cleanup = (sg && sg.kind === 'score' ? scoreScreen : sg && sg.kind === 'tech' ? techScreen : songScreen)(app, parts[1], { pl: q.get('pl'), edit: q.get('edit') === '1' }, nav);
  }
  else if (parts[0] === 'playlist') cleanup = playlistScreen(app, parts[1], nav);
  else if (parts[0] === 'tuner') cleanup = tunerScreen(app, nav);
  else if (parts[0] === 'learn') cleanup = learnScreen(app, nav, parts[1]);
  else if (parts[0] === 'calendar') cleanup = calendarScreen(app, nav);
  else if (parts[0] === 'shows') cleanup = showsScreen(app, nav);
  else if (parts[0] === 'settings') cleanup = settingsScreen(app, nav);
  else cleanup = homeScreen(app, nav);
  curKey = keyOf(location.hash);
  restoreScroll(curKey);
}
// Safari tints/fades the area under the status bar to match the page — keep that colour in step
// with what's actually at the top of the screen (menu bar, tab page, or home).
const themeMeta = document.querySelector('meta[name="theme-color"]');
window.setTopColor = (c) => { document.documentElement.style.backgroundColor = c; if (themeMeta) themeMeta.setAttribute('content', c); };
window.addEventListener('hashchange', route);
route();

// When another device's changes arrive, refresh views that aren't mid-edit.
S.onChange((kind) => {
  if (kind !== 'sync') return;
  const scr = document.body.dataset.screen;
  // song stays put mid-performance; home refreshes itself; a quiz or the tuner would lose your
  // streak / microphone if reloaded (the quiz's own practice-time saves set off a sync)
  if (scr === 'song' || scr === 'home' || scr === 'learn' || scr === 'tuner') return;
  route();
});

Sync.syncNow();

// ---- offline support
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
