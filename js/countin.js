// Count-in: a big countdown along the bottom of the screen before you start a song, so the first
// line of the tab stays in view while you get ready. Count by beats at the song's tempo (with a
// click) or by seconds; optionally start auto-scroll / playback when it reaches zero.
import { h, icon } from './ui.js';
import * as S from './store.js';
import * as A from './score/audio.js';

let live = null; // the running count, if any
export function stopCountIn() { if (live) live.cancel(); }

// opts: { host, bpm(), beatsPerBar(), thenLabel, onDone() }
export function countInButton(opts) {
  const b = h('button', { class: 'tb countin-btn', type: 'button', title: 'Count-in: a big countdown before you start', 'aria-label': 'Count-in',
    onclick: (e) => { e.stopPropagation(); live ? live.cancel() : openMenu(b, opts); } }, icon('clock'), h('span', {}, live ? 'Cancel' : 'Count-in'));
  return b;
}

let menu = null;
function closeMenu() { if (menu) { menu.remove(); menu = null; document.removeEventListener('pointerdown', away, true); } }
function away(e) { if (menu && !menu.contains(e.target) && !e.target.closest('.countin-btn')) closeMenu(); }

function openMenu(anchor, opts) {
  if (menu) return closeMenu();
  const bpm = opts.bpm(), per = opts.beatsPerBar() || 4;
  const last = S.pref('countin.kind', bpm ? 'b1' : 's5');
  const choices = [
    ['b1', bpm ? `1 bar · ${per} beats` : '1 bar', bpm],
    ['b2', bpm ? `2 bars · ${per * 2} beats` : '2 bars', bpm],
    ['s5', '5 seconds', true], ['s10', '10 seconds', true], ['s15', '15 seconds', true],
  ];
  const then = h('label', { class: 'switch-row' }, h('input', { type: 'checkbox', checked: S.pref('countin.then', true), onchange: (e) => S.setPref('countin.then', e.target.checked) }), h('span', {}, `Then ${opts.thenLabel}`));
  const click = h('label', { class: 'switch-row' }, h('input', { type: 'checkbox', checked: S.pref('countin.click', true), onchange: (e) => S.setPref('countin.click', e.target.checked) }), h('span', {}, 'Click on each count'));
  menu = h('div', { class: 'pop-menu countin-menu', role: 'menu' },
    h('div', { class: 'pop-title' }, 'Count-in — tap one to start'),
    choices.map(([k, label, ok]) => h('button', { type: 'button', class: 'pop-item' + (k === last ? ' on' : ''), disabled: !ok, role: 'menuitem',
      onclick: (e) => { e.stopPropagation(); S.setPref('countin.kind', k); closeMenu(); start(k, opts); } }, label, k === last ? h('small', {}, 'last used') : null)),
    bpm ? null : h('div', { class: 'pop-hint' }, 'Add a BPM to the song to count in beats.'),
    then, click);
  document.body.append(menu);
  const r = anchor.getBoundingClientRect(), w = Math.min(290, window.innerWidth - 16);
  menu.style.cssText = `position:fixed;top:${r.bottom + 6}px;left:${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px;width:${w}px;z-index:80`;
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
}

export function startCountIn(kind, opts) { start(kind || S.pref('countin.kind', opts.bpm() ? 'b1' : 's5'), opts); }
function start(kind, opts) {
  stopCountIn();
  const beats = kind[0] === 'b';
  const per = opts.beatsPerBar() || 4;
  let n = beats ? per * Number(kind.slice(1)) : Number(kind.slice(1));
  const stepMs = beats ? 60000 / (opts.bpm() || 80) : 1000;
  const num = h('span', { class: 'ci-num' });
  const sub = h('span', { class: 'ci-sub' }, beats ? `${opts.bpm()} BPM · tap to cancel` : 'seconds · tap to cancel');
  const el = h('div', { class: 'countin', role: 'timer', 'aria-live': 'assertive', onclick: (e) => { e.stopPropagation(); cancel(); } }, num, sub);
  (opts.host || document.body).append(el);
  let timer = 0, beat = 0;
  const total = n;
  function show() {
    num.textContent = String(n);
    el.classList.toggle('last', n <= (beats ? Math.min(per, total) : 3));
    num.classList.remove('pop'); void num.offsetWidth; num.classList.add('pop');
    if (S.pref('countin.click', true)) A.click(beats ? beat % per === 0 : n <= 3);
  }
  function tick() {
    beat++; n--;
    if (n <= 0) { finish(); return; }
    show(); timer = setTimeout(tick, stepMs);
  }
  function finish() {
    clearTimeout(timer); live = null;
    num.textContent = '▶'; sub.textContent = 'Go!'; el.classList.add('go');
    setTimeout(() => el.remove(), 650);
    opts.refresh && opts.refresh();
    if (opts.force || S.pref('countin.then', true)) opts.onDone && opts.onDone();
  }
  function cancel() { clearTimeout(timer); el.remove(); live = null; opts.refresh && opts.refresh(); }
  live = { cancel };
  show(); timer = setTimeout(tick, stepMs);
  opts.refresh && opts.refresh();
}
