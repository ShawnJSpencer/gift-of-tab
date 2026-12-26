// Stage kit: performance and practice helpers shared by every song screen (tabs, Tech tabs,
// sheet music): page-turner pedals, stage notes + retune warnings, set mode and rehearsal,
// singer view, a silent visual metronome, an optional screen lock, section looping with a
// slow-down trainer, recording takes, show-ready status and a per-song practice log.
import { h, icon, btn, sheet, toast, field } from './ui.js';
import * as S from './store.js';
import { startCountIn, stopCountIn } from './countin.js';
import { transposeChord, TUNINGS } from './theory.js';
import * as M from './score/model.js';
import * as A from './score/audio.js';

// ---------- small helpers
export const fmtLen = (s) => { s = Math.max(0, Math.round(s || 0)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
export const fmtDur = (s) => { s = Math.round(s || 0); if (s < 60) return `${s}s`; const hrs = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return hrs ? `${hrs}h ${m}m` : `${m}m`; };
const parseLen = (txt) => { const m = /^\s*(\d+)(?::(\d{1,2}))?\s*$/.exec(txt || ''); if (!m) return null; return m[2] != null ? +m[1] * 60 + +m[2] : +m[1] * 60; };
const ago = (t) => { if (!t) return 'never'; const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
export const STATUS = { learning: ['🌱', 'Learning'], solid: ['🌿', 'Solid'], ready: ['🎤', 'Stage-ready'] };

// How long a song runs: what you set, else what a rehearsal measured, else worked out from the tempo.
export function songLength(song) {
  if (song.length) return song.length;
  if (song.lengthMeasured) return song.lengthMeasured;
  const sc = song.kind === 'tech' ? song.tech : song.kind === 'score' ? song.score : null;
  if (sc && sc.measures && sc.measures.length) {
    try { const tot = M.timeline(sc, () => [60]).total; return Math.round(M.tempoMap(sc, song.bpm || (song.kind === 'tech' ? 90 : 80))(tot)); } catch { return 0; }
  }
  return 0;
}

// ---------- set mode (a playlist performed or rehearsed in order); lives for the session
const SET_KEY = 'gotab.set';
export function setState() { try { return JSON.parse(sessionStorage.getItem(SET_KEY) || 'null'); } catch { return null; } }
function saveSet(st) { try { st ? sessionStorage.setItem(SET_KEY, JSON.stringify(st)) : sessionStorage.removeItem(SET_KEY); } catch {} }
export function startSet(pl, rehearse, nav) {
  if (!pl || !pl.songIds.length) return toast('Add some songs to the playlist first');
  const show = rehearse ? null : S.newShow(pl); // a live set is saved as a show, for crowd ratings
  saveSet({ pl: pl.id, start: Date.now(), rehearse: !!rehearse, times: {}, songStart: {}, show: show ? show.id : null });
  nav(`#/song/${pl.songIds[0]}?pl=${pl.id}`);
}
export function endSet() { saveSet(null); }

// ---------- crowd ratings (1–5) for songs in a show
export const FACES = ['😬', '😐', '🙂', '😃', '🔥'];
export const FACE_WORDS = ['Flat', 'Meh', 'Good', 'Great', 'Crowd went wild'];
export const rateWhen = () => S.pref('show.rateWhen', 'each'); // 'each' | 'end' | 'off'
export function ratingRow(value, onPick, big = false) {
  const row = h('div', { class: 'rate-row' + (big ? ' big' : ''), role: 'radiogroup' });
  const paint = (v) => { row.innerHTML = ''; FACES.forEach((f, i) => row.append(h('button', { type: 'button', class: 'rate-btn' + (v === i + 1 ? ' on' : ''), title: `${i + 1} — ${FACE_WORDS[i]}`, 'aria-label': `${i + 1} — ${FACE_WORDS[i]}`, 'aria-pressed': String(v === i + 1),
    onclick: (e) => { e.stopPropagation(); const nv = v === i + 1 && !big ? 0 : i + 1; paint(nv); onPick(nv); } }, h('span', { class: 'rb-face' }, f), h('span', { class: 'rb-n' }, String(i + 1))))); };
  paint(value || 0);
  return row;
}
// average crowd rating for a song across all shows
export function crowdFor(songId) {
  const rs = S.shows().map(s => s.ratings && s.ratings[songId]).filter(Boolean);
  return rs.length ? { avg: rs.reduce((a, b) => a + b, 0) / rs.length, n: rs.length } : null;
}

// ---------- takes (recordings) — kept on this device only (they're too big to sync)
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('gotab-takes', 1);
    r.onupgradeneeded = () => { const s = r.result.createObjectStore('takes', { keyPath: 'id' }); s.createIndex('song', 'songId'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function takesFor(songId) {
  const d = await idb();
  return new Promise((res) => { const q = d.transaction('takes').objectStore('takes').index('song').getAll(songId); q.onsuccess = () => res((q.result || []).sort((a, b) => b.created - a.created)); q.onerror = () => res([]); });
}
async function putTake(t) { const d = await idb(); return new Promise((res) => { const tx = d.transaction('takes', 'readwrite'); tx.objectStore('takes').put(t); tx.oncomplete = res; tx.onerror = res; }); }
async function delTake(id) { const d = await idb(); return new Promise((res) => { const tx = d.transaction('takes', 'readwrite'); tx.objectStore('takes').delete(id); tx.oncomplete = res; tx.onerror = res; }); }
const MAX_TAKES = 12;

// ---------- lyrics + chords for the singer view
function lyricModel(song) {
  const tp = (c) => (song.transpose ? transposeChord(c, song.transpose, /b/.test(c)) : c);
  const out = []; let line = [];
  const flush = () => { if (line.length) out.push({ segs: line }); line = []; };
  const head = (t) => { flush(); out.push({ head: t }); };
  if (song.kind === 'tech' || song.kind === 'score') {
    const sc = song.kind === 'tech' ? song.tech : song.score;
    (sc.measures || []).forEach((m, mi) => {
      const evs = song.kind === 'tech' ? m.g : [...(m.t || []), ...(m.b || []).filter(e => e.chord)];
      for (const e of evs) {
        if (e.section) head(e.section);
        let ly = e.lyric || '';
        const sec = /^\[(.+)\]$/.exec(ly.trim()); if (sec) { head(sec[1]); ly = ''; }
        if (e.chord || ly) line.push({ ch: e.chord ? tp(e.chord) : '', ly });
      }
      if (mi % 2 === 1) flush();
    });
    flush(); return out;
  }
  for (const b of song.blocks || []) {
    if (b.type === 'section') { head(b.text || ''); continue; }
    if (b.type === 'chords') {
      for (const raw of String(b.text || '').split('\n')) {
        if (!raw.trim()) { flush(); out.push({ gap: true }); continue; }
        const parts = raw.split(/\[([^\]]+)\]/);
        const segs = [];
        if (parts[0]) segs.push({ ch: '', ly: parts[0] });
        for (let i = 1; i < parts.length; i += 2) segs.push({ ch: tp(parts[i]), ly: parts[i + 1] || '' });
        out.push({ segs });
      }
      continue;
    }
    if (b.type === 'tab') {
      b.measures.forEach((m, mi) => {
        for (const c of m.cols) if (c.c || c.l) line.push({ ch: c.c ? tp(c.c) : '', ly: c.l || '' });
        if (mi % 2 === 1) flush();
      });
      flush();
    }
  }
  flush(); return out;
}

// ---------- the kit itself
// o = { kind: 'tab'|'tech'|'score', screen, scroll, song, playlist, plIndex, nav, goPl, isEditing(),
//       bpm(), beatsPerBar(), buildBar(), rerender(), auto?: { isOn(), start(), stop(), setSpeed(v) },
//       play?: { isOn(), playRange(fromT, toT, scale, onEnd), stop(), score() } }
export function stageKit(o) {
  const song = o.song;
  const st0 = setState();
  const inSet = !!(st0 && o.playlist && st0.pl === o.playlist.id);
  const cleanups = [];
  let singer = null, pulseTimer = 0, pulseOn = false, lock = null, rec = null, loop = null, nextTimer = 0;

  // ----- 1. page-turner pedals (they type arrow / page keys or space)
  const scroller = () => (singer ? singer.body : o.scroll);
  function page(dir) {
    const el = scroller();
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 4, atTop = el.scrollTop <= 2;
    if (dir > 0 && atEnd) return o.playlist ? o.goPl(1) : toast('End of the song 🎸');
    if (dir < 0 && atTop) return o.playlist ? o.goPl(-1) : null;
    el.scrollBy({ top: dir * el.clientHeight * 0.8, behavior: 'smooth' });
  }
  const onKey = (e) => {
    if (o.isEditing() || e.target.closest('input,textarea,select,[contenteditable]') || document.querySelector('.sheet-wrap')) return;
    const fwd = ['PageDown', 'ArrowDown', 'ArrowRight'], back = ['PageUp', 'ArrowUp', 'ArrowLeft'];
    if (fwd.includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); page(1); }
    else if (back.includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); page(-1); }
    else if (e.key === 'Enter' && o.playlist) { e.preventDefault(); o.goPl(1); }
    else if (e.key === ' ' && o.kind === 'tab' && o.auto) { e.preventDefault(); o.auto.isOn() ? o.auto.stop() : o.auto.start(); }
  };
  document.addEventListener('keydown', onKey, true);
  cleanups.push(() => document.removeEventListener('keydown', onKey, true));

  // ----- 2. stage note, retune warning, status + practice log (top of the song)
  function retuneInfo() {
    if (!o.playlist || o.plIndex <= 0) return null;
    const prev = S.getSong(o.playlist.songIds[o.plIndex - 1]);
    if (!prev) return null;
    const bits = [];
    if (prev.instrument !== song.instrument) bits.push(`Switch to ${song.instrument === 'piano' ? 'piano' : song.instrument === 'ukulele' ? 'ukulele 🪕' : 'guitar 🎸'}`);
    else if (song.instrument !== 'piano' && (prev.tuning || []).join(' ') !== (song.tuning || []).join(' '))
      bits.push(`Retune: ${prev.tuningName || 'previous'} (${(prev.tuning || []).join(' ')}) → ${song.tuningName || 'this tuning'} (${song.tuning.join(' ')})`);
    if ((prev.capo || 0) !== (song.capo || 0) && song.instrument !== 'piano') bits.push(song.capo ? `Capo ${prev.capo ? 'from fret ' + prev.capo + ' to ' : 'on fret '}${song.capo}` : 'Take the capo off');
    return bits.length ? bits : null;
  }
  function tunerLink() {
    const t = song.tuning || [];
    return `#/tuner?mode=${song.instrument === 'ukulele' ? 'ukulele' : 'guitar'}&t=${encodeURIComponent(song.tuningName || '')}&n=${encodeURIComponent(t.join(','))}&back=${encodeURIComponent(location.hash)}`;
  }
  function banner() {
    const wrap = h('div', { class: 'stage-banners' });
    if (o.isEditing()) return wrap;
    const rt = retuneInfo();
    if (rt) wrap.append(h('div', { class: 'stage-banner retune' }, h('span', { class: 'sbn-ico' }, '🔧'),
      h('div', { class: 'sbn-text' }, rt.map(t => h('div', {}, t))),
      song.instrument !== 'piano' ? btn('Tuner', () => o.nav(tunerLink()), { cls: 'small', icon: 'tuner' }) : null));
    const capoTune = song.instrument !== 'piano' ? [song.capo ? `Capo ${song.capo}` : null, song.tuningName && song.tuningName !== 'Standard' ? song.tuningName : null].filter(Boolean) : [];
    if (song.stageNote || (capoTune.length && !rt)) wrap.append(h('div', { class: 'stage-banner note' }, h('span', { class: 'sbn-ico' }, '🎤'),
      h('div', { class: 'sbn-text big' }, [...capoTune, song.stageNote].filter(Boolean).join(' · '))));
    if (!inSet) {
      const lg = S.songLog(song.id), stt = STATUS[song.status];
      wrap.append(h('div', { class: 'stage-meta' },
        h('button', { type: 'button', class: 'status-chip ' + (song.status || 'none'), title: 'How ready is this song? Tap to change', onclick: (e) => { e.stopPropagation(); cycleStatus(); } },
          stt ? `${stt[0]} ${stt[1]}` : '＋ Readiness'),
        h('span', { class: 'plog' }, lg.secs ? `Practiced ${fmtDur(lg.secs)} · ${Math.max(1, lg.sessions)} time${Math.max(1, lg.sessions) === 1 ? '' : 's'} · last ${ago(lg.last)}` : 'Not practiced yet'),
        songLength(song) ? h('span', { class: 'plog' }, `⏱ ${fmtLen(songLength(song))}${song.length ? '' : song.lengthMeasured ? ' (rehearsed)' : ' (est.)'}`) : null));
    }
    return wrap;
  }
  function cycleStatus() {
    const order = [undefined, 'learning', 'solid', 'ready'];
    song.status = order[(order.indexOf(song.status) + 1) % order.length];
    S.touchSong(song); o.rerender();
    if (song.status === 'ready') toast('🎤 Stage-ready!');
  }

  // ----- 3. set mode HUD (song n of N, set clock, ahead/behind, up next, big prev/next)
  let hud = null, hudTimer = 0;
  if (inSet) {
    const st = setState();
    if (!st.songStart[song.id]) { st.songStart[song.id] = Date.now(); saveSet(st); }
    const ids = o.playlist.songIds, i = o.plIndex, next = ids[i + 1] && S.getSong(ids[i + 1]);
    const info = h('div', { class: 'set-info' });
    hud = h('div', { class: 'set-hud' + (st.rehearse ? ' rehearse' : '') },
      info,
      h('button', { type: 'button', class: 'set-nav prev', 'aria-label': 'Previous song', onclick: (e) => { e.stopPropagation(); o.goPl(-1); } }, icon('back')),
      h('button', { type: 'button', class: 'set-nav next', 'aria-label': next ? 'Next song: ' + next.title : 'End of the set', onclick: (e) => { e.stopPropagation(); if (next) o.goPl(1); else if (rateWhen() === 'each' && showRec() && !myRating()) showRate(finishSet); else finishSet(); } }, next ? icon('next') : icon('check')));
    o.screen.append(hud); o.screen.classList.add('in-set');
    const paint = () => {
      const s2 = setState(); if (!s2) return;
      const el = (Date.now() - s2.start) / 1000;
      let planned = 0, known = true;
      for (let k = 0; k < i; k++) { const L = songLength(S.getSong(ids[k]) || {}); if (!L) known = false; planned += L; }
      const here = (Date.now() - (s2.songStart[song.id] || Date.now())) / 1000, myLen = songLength(song);
      const diff = known && myLen ? el - (planned + Math.min(here, myLen)) : null;
      info.innerHTML = '';
      info.append(...[
        h('b', {}, `${s2.rehearse ? '🔁 Rehearsal' : '🎤 Set'} · ${i + 1}/${ids.length}`),
        h('span', {}, `⏱ ${fmtLen(el)}`),
        diff != null && Math.abs(diff) >= 15 ? h('span', { class: diff > 0 ? 'behind' : 'ahead' }, diff > 0 ? `${fmtLen(diff)} behind` : `${fmtLen(-diff)} ahead`) : null,
        next ? h('span', { class: 'upnext' }, `Up next: ${next.title}`) : h('span', { class: 'upnext' }, 'Last song'),
        s2.show && rateWhen() !== 'off' ? h('button', { type: 'button', class: 'set-rate', title: 'Rate the crowd for this song', onclick: (e) => { e.stopPropagation(); showRate(null); } }, myRating() ? FACES[myRating() - 1] : '⭐') : null,
        h('button', { type: 'button', class: 'set-end', onclick: (e) => { e.stopPropagation(); finishSet(); } }, 'End')].filter(Boolean));
    };
    paint(); hudTimer = setInterval(paint, 1000);
    cleanups.push(() => { clearInterval(hudTimer); hud.remove(); o.screen.classList.remove('in-set'); });
    // rehearsal: count in by itself, then scroll / play
    if (st.rehearse && !o.isEditing()) setTimeout(() => { if (hud.isConnected) countThenGo(); }, 900);
  }
  function countThenGo() {
    startCountIn(null, { force: true, host: o.screen, bpm: o.bpm, beatsPerBar: o.beatsPerBar, refresh: o.buildBar,
      onDone: () => { const s2 = setState(); if (s2) { s2.songStart[song.id] = Date.now(); saveSet(s2); } go(); } });
  }
  function go() {
    if (o.kind === 'tab' && o.auto) {
      const el = scroller();
      if (el.scrollHeight <= el.clientHeight + 4) { // nothing to scroll: wait out the song's length (or for you to tap next)
        const L = songLength(song); if (L) { const t = setTimeout(ended, L * 1000); cleanups.push(() => clearTimeout(t)); }
        return;
      }
      if (!o.auto.isOn()) o.auto.start();
    }
    if (o.play && !o.play.isOn()) o.play.playRange(null, null, 1, null);
  }
  // the song reached its end (auto-scroll hit the bottom or playback finished)
  function ended() {
    const st = setState();
    if (!inSet || !st || !st.rehearse) return;
    const t = (Date.now() - (st.songStart[song.id] || Date.now())) / 1000;
    st.times[song.id] = Math.round(t); saveSet(st);
    const next = o.playlist.songIds[o.plIndex + 1];
    if (!next) return finishSet();
    let n = 5;
    const box = h('div', { class: 'next-count' }, h('b', {}, ''), h('span', {}, 'Next: ' + (S.getSong(next) || {}).title),
      h('div', { class: 'row' }, btn('Wait', () => { clearInterval(nextTimer); box.remove(); }, { cls: 'ghost' }), btn('Go now', () => { clearInterval(nextTimer); o.goPl(1); }, { cls: 'primary', icon: 'next' })));
    const paintN = () => { box.firstChild.textContent = `Next song in ${n}…`; };
    o.screen.append(box); paintN();
    nextTimer = setInterval(() => { n--; if (n <= 0) { clearInterval(nextTimer); o.goPl(1); } else paintN(); }, 1000);
    cleanups.push(() => { clearInterval(nextTimer); box.remove(); });
  }
  function finishSet() {
    const st = setState();
    stopCountIn();
    if (!st) return o.nav('#/playlist/' + o.playlist.id);
    if (st.rehearse && !st.times[song.id] && st.songStart[song.id]) st.times[song.id] = Math.round((Date.now() - st.songStart[song.id]) / 1000);
    const total = (Date.now() - st.start) / 1000;
    const rows = o.playlist.songIds.map(id => { const s = S.getSong(id); return s ? { s, t: st.times[id] } : null; }).filter(Boolean);
    const sh0 = !st.rehearse && st.show && S.db.shows ? S.db.shows[st.show] : null;
    let venue = null;
    if (sh0) { sh0.length = Math.round(total); S.touchShow(sh0); }
    const body = h('div', { class: 'form set-summary' },
      h('p', { class: 'big-line' }, `${st.rehearse ? 'Rehearsal' : 'Set'} time: `, h('b', {}, fmtLen(total))),
      st.rehearse ? h('div', { class: 'sum-list' }, rows.map(({ s, t }) => h('div', { class: 'sum-row' }, h('span', {}, s.title), h('b', {}, t ? fmtLen(t) : '–'), songLength(s) && t ? h('small', {}, `planned ${fmtLen(songLength(s))}`) : null))) : null,
      sh0 ? field('Where was the show?', venue = h('input', { type: 'text', value: sh0.venue || '', placeholder: 'Venue or event (optional)', oninput: (e) => { sh0.venue = e.target.value; S.touchShow(sh0); } })) : null,
      sh0 && rateWhen() !== 'off' ? h('div', { class: 'sum-rates' }, h('div', { class: 'hint' }, 'How did the crowd react? Change any rating, or fill in the ones you skipped.'),
        rows.map(({ s }) => h('div', { class: 'sum-rate' }, h('span', {}, s.title), ratingRow((sh0.ratings || {})[s.id], (v) => { sh0.ratings ||= {}; if (v) sh0.ratings[s.id] = v; else delete sh0.ratings[s.id]; S.touchShow(sh0); })))) : null,
      h('div', { class: 'row end' },
        st.rehearse ? btn('Save as song lengths', () => { for (const { s, t } of rows) if (t) { s.lengthMeasured = t; S.touchSong(s); } toast('⏱ Saved — the playlist uses these times now'); }, { cls: 'ghost' }) : null,
        sh0 ? btn('Crowd stats', () => { endSet(); sh.close(); o.nav('#/shows'); }, { cls: 'ghost', icon: 'chart' }) : null,
        btn('Done', () => { endSet(); sh.close(); o.nav('#/playlist/' + o.playlist.id); }, { cls: 'primary', icon: 'check' })));
    const sh = sheet(st.rehearse ? '🔁 Rehearsal done' : '🎉 That’s the set!', body, { cls: 'small', onClose: () => endSet() });
  }

  // ----- 3b. crowd rating right after a song (before moving on), or any time from the ⭐ in the HUD
  function showRec() { const s2 = setState(); return s2 && s2.show ? S.db.shows && S.db.shows[s2.show] : null; }
  function myRating() { const sh = showRec(); return sh && sh.ratings ? sh.ratings[song.id] || 0 : 0; }
  let rateBox = null, passing = false, rateTimer = 0;
  function saveRating(v) {
    const sh = showRec(); if (!sh) return;
    sh.ratings ||= {}; if (v) sh.ratings[song.id] = v; else delete sh.ratings[song.id];
    S.touchShow(sh);
  }
  function showRate(then) {
    if (rateBox) rateBox.remove();
    clearTimeout(rateTimer);
    const done = () => { clearTimeout(rateTimer); if (rateBox) { rateBox.remove(); rateBox = null; } o.buildBar(); if (then) then(); };
    const bar = h('div', { class: 'rate-timer' }, h('i', {}));
    rateBox = h('div', { class: 'rate-box', onclick: (e) => e.stopPropagation() },
      h('div', { class: 'rate-q' }, 'How did the crowd like ', h('b', {}, song.title || 'that one'), '?'),
      ratingRow(myRating(), (v) => { saveRating(v); setTimeout(done, 350); }, true),
      h('div', { class: 'rate-actions' },
        h('button', { type: 'button', class: 'link-btn', onclick: () => done() }, then ? 'Skip' : 'Close'),
        then ? h('button', { type: 'button', class: 'link-btn', onclick: () => { S.setPref('show.rateWhen', 'end'); toast('OK — you’ll rate the songs at the end of the set'); done(); } }, 'Rate at the end instead') : null),
      then ? bar : null);
    o.screen.append(rateBox);
    // don't hold up the show: move on by itself after 10 seconds
    if (then) { requestAnimationFrame(() => bar.firstChild.classList.add('go')); rateTimer = setTimeout(done, 10000); }
  }
  // called by the screen before going to the next song: returns true if it showed the rating first
  function beforeNext() {
    if (passing || !inSet || rateWhen() !== 'each' || !showRec() || myRating()) return false;
    showRate(() => { passing = true; o.goPl(1); });
    return true;
  }
  cleanups.push(() => { clearTimeout(rateTimer); if (rateBox) rateBox.remove(); });

  // ----- 4. singer view (just chords + lyrics, big)
  function toggleSinger() {
    if (singer) { singer.el.remove(); singer = null; o.buildBar(); return; }
    const model = lyricModel(song);
    const fs = () => S.pref('singerfs', window.innerWidth < 600 ? 24 : 34);
    const body = h('div', { class: 'singer-body' });
    const paint = () => {
      body.innerHTML = ''; body.style.setProperty('--sfs', fs() + 'px');
      body.append(h('h1', { class: 'singer-title' }, song.title || ''));
      if (!model.some(x => x.segs && x.segs.some(s => s.ly && s.ly.trim()))) body.append(h('p', { class: 'hint' }, 'This song has no lyrics yet — add them in the tab (Lyrics row) or a chords & lyrics block.'));
      for (const ln of model) {
        if (ln.head) body.append(h('h3', { class: 'singer-head' }, ln.head));
        else if (ln.gap) body.append(h('div', { class: 'singer-gap' }));
        else body.append(h('div', { class: 'singer-line' }, ln.segs.map(s => h('span', { class: 'sg' }, h('span', { class: 'sg-ch' }, s.ch || '\u00a0'), h('span', { class: 'sg-ly' }, s.ly || '\u00a0')))));
      }
      body.append(h('div', { class: 'scroll-pad' }));
    };
    const ctl = h('div', { class: 'singer-ctl' },
      btn('', () => { S.setPref('singerfs', Math.max(14, fs() - 3)); paint(); }, { icon: 'minus', cls: 'icon-only', title: 'Smaller' }),
      btn('', () => { S.setPref('singerfs', Math.min(72, fs() + 3)); paint(); }, { icon: 'plus', cls: 'icon-only', title: 'Bigger' }),
      btn('Tab', () => toggleSinger(), { cls: 'small', icon: 'grid' }));
    const el = h('div', { class: 'singer-view' }, body, ctl);
    o.screen.append(el); singer = { el, body }; paint(); o.buildBar();
  }

  // ----- 5. silent visual metronome
  const edge = h('div', { class: 'pulse-edge', 'aria-hidden': 'true' });
  function togglePulse() {
    if (pulseOn) { pulseOn = false; clearTimeout(pulseTimer); edge.remove(); o.buildBar(); return; }
    const bpm = o.bpm(); if (!bpm) return toast('Add a BPM to the song first (tap the ♩ BPM chip)');
    pulseOn = true; o.screen.append(edge);
    let beat = 0, nextAt = performance.now();
    const step = () => {
      if (!pulseOn) return;
      const per = o.beatsPerBar() || 4;
      edge.classList.remove('flash', 'accent'); void edge.offsetWidth;
      edge.classList.add('flash'); if (beat % per === 0) edge.classList.add('accent');
      beat++; nextAt += 60000 / (o.bpm() || 80);
      pulseTimer = setTimeout(step, Math.max(10, nextAt - performance.now()));
    };
    step(); o.buildBar();
  }

  // ----- 6. optional screen lock (ignores touches; pedals and auto-scroll keep working)
  function toggleLock() {
    if (lock) { lock.remove(); lock = null; o.buildBar(); toast('🔓 Unlocked'); return; }
    let pressT = 0;
    const pill = h('div', { class: 'lock-pill' }, '🔒 Locked — tap with two fingers to unlock');
    lock = h('div', { class: 'lock-shield' }, pill);
    const unlock = () => { if (lock) { lock.remove(); lock = null; o.buildBar(); toast('🔓 Unlocked'); } };
    lock.addEventListener('touchstart', (e) => { if (e.touches.length >= 2) { e.preventDefault(); unlock(); } else { e.preventDefault(); pill.classList.remove('nudge'); void pill.offsetWidth; pill.classList.add('nudge'); } }, { passive: false });
    lock.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    // mouse / single finger fallback: press and hold the message for 1.5 s
    pill.addEventListener('pointerdown', () => { pressT = setTimeout(unlock, 1500); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => pill.addEventListener(t, () => clearTimeout(pressT)));
    lock.addEventListener('click', (e) => e.stopPropagation(), true);
    o.screen.append(lock); o.buildBar();
    toast('🔒 Screen locked — two-finger tap to unlock', 3000);
  }

  // ----- 7. record yourself
  async function toggleRec() {
    if (rec) { rec.mr.stop(); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } }); }
    catch (e) { return toast(e && e.name === 'NotAllowedError' ? '🎤 Microphone access was blocked — allow it in Settings › Safari › Microphone' : '🎤 Couldn’t open the microphone', 5000); }
    const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
    let mr; try { mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined); } catch { stream.getTracks().forEach(t => t.stop()); return toast('Recording isn’t supported on this device'); }
    const chunks = [], t0 = Date.now();
    const badge = h('div', { class: 'rec-badge', onclick: (e) => { e.stopPropagation(); mr.stop(); } }, h('i', {}), h('span', {}, 'REC 0:00'), h('small', {}, 'tap to stop'));
    const tm = setInterval(() => { badge.children[1].textContent = 'REC ' + fmtLen((Date.now() - t0) / 1000); }, 500);
    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = async () => {
      clearInterval(tm); badge.remove(); stream.getTracks().forEach(t => t.stop()); rec = null; o.buildBar();
      const blob = new Blob(chunks, { type: mr.mimeType || type || 'audio/mp4' });
      if (blob.size < 2000) return toast('That take was too short to keep');
      await putTake({ id: Date.now().toString(36), songId: song.id, created: Date.now(), dur: (Date.now() - t0) / 1000, blob, title: song.title });
      const all = await takesFor(song.id);
      for (const old of all.slice(MAX_TAKES)) await delTake(old.id);
      toast(`🎙️ Take saved (${fmtLen((Date.now() - t0) / 1000)}) — listen in Perform › Recordings`, 3500);
    };
    rec = { mr }; mr.start(1000); o.screen.append(badge); o.buildBar();
  }

  // ----- 8. section loop + slow-down trainer (Tech tabs and sheet music)
  function loopSheet() {
    const sc = o.play.score(), n = sc.measures.length;
    if (!n) return toast('Add some bars first');
    const names = [];
    sc.measures.forEach((m, mi) => {
      const evs = o.kind === 'tech' ? m.g : (m.t || []);
      for (const e of evs) { const nm = e.section || ((/^\[(.+)\]$/.exec((e.lyric || '').trim()) || [])[1]); if (nm) names.push({ mi, nm }); }
    });
    const barOpt = (mi) => { const sec = names.filter(x => x.mi <= mi).pop(); return `Bar ${mi + 1}${sec ? ' · ' + sec.nm : ''}`; };
    const from = h('select', {}, sc.measures.map((_, mi) => h('option', { value: mi, selected: mi === (S.pref('loop.from', 0) < n ? S.pref('loop.from', 0) : 0) }, barOpt(mi))));
    const to = h('select', {}, sc.measures.map((_, mi) => h('option', { value: mi, selected: mi === Math.min(n - 1, S.pref('loop.to', 3)) }, barOpt(mi))));
    const secRow = names.length ? h('div', { class: 'chip-row' }, names.map((x, k) => h('button', { type: 'button', class: 'chip', onclick: () => { from.value = x.mi; to.value = (names[k + 1] ? names[k + 1].mi - 1 : n - 1); } }, x.nm))) : null;
    const pct = h('input', { type: 'range', min: 40, max: 100, step: 5, value: S.pref('loop.pct', 60) });
    const pctLab = h('b', {}, pct.value + '%'); pct.oninput = () => { pctLab.textContent = pct.value + '%'; };
    const stepSel = h('select', {}, [[0, 'Stay at this speed'], [5, '+5% each time through'], [10, '+10% each time through']].map(([v, l]) => h('option', { value: v, selected: v === S.pref('loop.step', 5) }, l)));
    const how = h('select', {}, [['auto', 'Speed up every pass'], ['tap', 'Only when I tap 👍 (I nailed it)']].map(([v, l]) => h('option', { value: v, selected: v === S.pref('loop.how', 'auto') }, l)));
    const body = h('div', { class: 'form' },
      secRow ? field('Loop a section', secRow) : null,
      h('div', { class: 'two' }, field('From', from), field('To', to)),
      field('Start speed', h('div', { class: 'row' }, pct, pctLab), 'Slow it down, then build back up to full tempo'),
      h('div', { class: 'two' }, field('Then', stepSel), field('When', how)),
      h('div', { class: 'row end' }, btn('Start loop', () => {
        let a = +from.value, b = +to.value; if (b < a) [a, b] = [b, a];
        S.setPref('loop.from', a); S.setPref('loop.to', b); S.setPref('loop.pct', +pct.value); S.setPref('loop.step', +stepSel.value); S.setPref('loop.how', how.value);
        sh.close(); startLoop(a, b, +pct.value, +stepSel.value, how.value);
      }, { cls: 'primary', icon: 'play' })));
    const sh = sheet('🔁 Loop & slow-down', body, { cls: 'small' });
  }
  function startLoop(a, b, pct, step, how) {
    stopLoop(true);
    const sc = o.play.score();
    const fromT = M.barStart(sc, a), toT = M.barStart(sc, b) + M.capOf(sc, b);
    loop = { a, b, pct, step, how, pass: 1, nailed: false, fromT, toT };
    const pill = h('div', { class: 'loop-pill' });
    loop.pill = pill; o.screen.append(pill);
    const paint = () => {
      pill.innerHTML = '';
      pill.append(...[h('span', {}, `🔁 Bars ${a + 1}–${b + 1}`), h('b', {}, `${loop.pct}%`), h('span', {}, `pass ${loop.pass}`),
        how === 'tap' && loop.pct < 100 ? h('button', { type: 'button', class: 'lp-btn', title: 'Nailed it — speed up next time', onclick: (e) => { e.stopPropagation(); loop.nailed = true; e.currentTarget.classList.add('on'); } }, '👍') : null,
        h('button', { type: 'button', class: 'lp-btn', title: 'Stop looping', onclick: (e) => { e.stopPropagation(); stopLoop(); } }, '✕')].filter(Boolean));
    };
    loop.paint = paint;
    const passEnd = () => {
      if (!loop) return;
      loop.pass++;
      if (loop.pct < 100 && step && (how === 'auto' || loop.nailed)) {
        loop.pct = Math.min(100, loop.pct + step);
        if (loop.pct === 100) toast('💯 Full speed — nice work!');
      }
      loop.nailed = false; paint();
      setTimeout(() => { if (loop) run(); }, 350);
    };
    const run = () => o.play.playRange(loop.fromT, loop.toT, loop.pct / 100, passEnd);
    paint(); run();
  }
  function stopLoop(quiet) { if (!loop) return; loop.pill.remove(); loop = null; if (!quiet) o.play.stop(); o.buildBar(); }

  // ----- 9. per-song practice log (fed by the screen's practice timer, one call per second)
  let pendingSecs = 0, logged = 0, session = false;
  function tickSecond() {
    pendingSecs++; logged++;
    if (pendingSecs >= 10) { S.addSongTime(song.id, pendingSecs, !session && logged >= 30 ? (session = true) : false); pendingSecs = 0; }
  }
  cleanups.push(() => { if (pendingSecs) S.addSongTime(song.id, pendingSecs, !session && logged >= 30); });

  // ----- 10. the Stage sheet: note, readiness, length, fit-scroll, recordings, practice log
  function stageSheet() {
    const note = h('input', { type: 'text', value: song.stageNote || '', placeholder: 'e.g. Talk about Grandpa before this one · start soft', maxlength: 120 });
    const stat = h('div', { class: 'segmented' });
    let status = song.status;
    const paintStat = () => { stat.innerHTML = ''; for (const k of ['learning', 'solid', 'ready']) stat.append(h('button', { type: 'button', class: 'seg-btn' + (status === k ? ' on' : ''), onclick: () => { status = status === k ? undefined : k; paintStat(); } }, STATUS[k].join(' '))); };
    paintStat();
    const est = songLength({ ...song, length: 0 });
    const len = h('input', { type: 'text', inputmode: 'numeric', value: song.length ? fmtLen(song.length) : '', placeholder: est ? fmtLen(est) : '3:30', 'aria-label': 'Song length (minutes:seconds)' });
    const fit = o.kind === 'tab' ? h('label', { class: 'switch-row' }, h('input', { type: 'checkbox', checked: !!song.fitScroll }), h('span', {}, 'Auto-scroll fits the song length (reaches the end when the song does)')) : null;
    const lg = S.songLog(song.id);
    const takes = h('div', { class: 'takes' }, h('div', { class: 'hint' }, 'Loading…'));
    const paintTakes = async () => {
      const list = await takesFor(song.id).catch(() => []);
      takes.innerHTML = '';
      if (!list.length) takes.append(h('div', { class: 'hint' }, 'No takes yet. Tap Record in the menu bar, play, then tap the red REC badge to stop. Takes stay on this device (the last 12).'));
      for (const t of list) {
        const url = URL.createObjectURL(t.blob);
        takes.append(h('div', { class: 'take' },
          h('div', { class: 'take-head' }, h('b', {}, new Date(t.created).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })), h('span', {}, fmtLen(t.dur)),
            h('button', { type: 'button', class: 'bt', title: 'Delete take', 'aria-label': 'Delete take', onclick: async () => { await delTake(t.id); paintTakes(); } }, icon('trash'))),
          h('audio', { controls: true, preload: 'metadata', src: url })));
      }
    };
    paintTakes();
    const body = h('div', { class: 'form stage-form' },
      field('Stage note', note, 'Shown big at the top of the song (capo and tuning are added for you)'),
      field('How ready is it?', stat),
      field('Length', len, est ? `Leave empty to use ${song.lengthMeasured ? 'the rehearsal time' : 'the estimate'} (${fmtLen(song.lengthMeasured || est)})` : (song.lengthMeasured ? `Rehearsed: ${fmtLen(song.lengthMeasured)}` : 'minutes:seconds — used for set times and fit-to-song scrolling')),
      fit,
      crowdFor(song.id) ? h('div', { class: 'plog-card' }, h('b', {}, '🎉 Crowd'), h('span', {}, `${FACES[Math.round(crowdFor(song.id).avg) - 1]} ${crowdFor(song.id).avg.toFixed(1)} average over ${crowdFor(song.id).n} show${crowdFor(song.id).n === 1 ? '' : 's'}`)) : null,
      h('div', { class: 'plog-card' }, h('b', {}, '📈 Practice'), h('span', {}, lg.secs ? `${fmtDur(lg.secs)} in ${Math.max(1, lg.sessions)} session${Math.max(1, lg.sessions) === 1 ? '' : 's'} · last ${ago(lg.last)}` : 'Not practiced yet')),
      field('🎙️ Recordings', takes),
      h('div', { class: 'row end' }, btn('Save', () => {
        song.stageNote = note.value.trim() || undefined; song.status = status;
        const L = parseLen(len.value); song.length = L || undefined;
        if (fit) song.fitScroll = fit.querySelector('input').checked || undefined;
        S.touchSong(song); sh.close(); o.rerender(); toast('Saved ✓');
      }, { cls: 'primary', icon: 'check' })));
    const sh = sheet('🎤 Stage & practice', body);
  }

  // speed (px/s) for auto-scroll to finish with the song
  function fitSpeed() {
    const L = songLength(song); if (!song.fitScroll || !L) return null;
    const px = o.scroll.scrollHeight - o.scroll.clientHeight;
    return px > 0 ? Math.max(2, Math.round(px / L)) : null;
  }

  // ----- toolbar buttons for the screen's menu bar
  function tools(tb, sep) {
    const items = [sep(), tb('Perform', 'mic', stageSheet, 'Stage note, readiness, length, recordings, practice log')];
    items.push(tb(singer ? 'Tab view' : 'Lyrics', 'list', toggleSinger, 'Singer view: just chords and lyrics, big', singer ? 'on' : ''));
    items.push(tb('Pulse', 'pulse', togglePulse, 'Silent visual metronome', pulseOn ? 'on' : ''));
    if (o.play) items.push(tb(loop ? 'Loop on' : 'Loop', 'repeat', () => (loop ? stopLoop() : loopSheet()), 'Loop a section and build up speed', loop ? 'on' : ''));
    items.push(tb(rec ? 'Stop rec' : 'Record', 'rec', toggleRec, 'Record yourself', rec ? 'on rec' : ''));
    items.push(tb(lock ? 'Unlock' : 'Lock', 'lock', toggleLock, 'Lock the screen against accidental touches (optional)', lock ? 'on' : ''));
    if (!inSet && o.playlist) items.push(tb('Start set', 'play', () => startSet(o.playlist, false, o.nav), 'Perform this playlist as a set from the first song'));
    return items;
  }

  return {
    tools, banner, ended, tickSecond, fitSpeed, scroller, inSet, beforeNext,
    isLooping: () => !!loop,
    cleanup() {
      stopLoop(true); clearTimeout(pulseTimer); pulseOn = false; edge.remove();
      if (rec) try { rec.mr.stop(); } catch {}
      if (lock) lock.remove(); if (singer) singer.el.remove();
      cleanups.forEach(f => { try { f(); } catch {} });
    },
  };
}

// ---------- playlist helpers: printable set list and a backup of just this set
export function printSetList(pl) {
  const songs = pl.songIds.map(id => S.getSong(id)).filter(Boolean);
  let total = 0;
  const rows = songs.map((s, i) => { const L = songLength(s); total += L; return `<tr><td class="n">${i + 1}</td><td><b>${esc(s.title)}</b>${s.artist ? `<div class="a">${esc(s.artist)}</div>` : ''}${s.stageNote ? `<div class="note">🎤 ${esc(s.stageNote)}</div>` : ''}</td><td>${esc(s.key || '')}</td><td>${s.instrument === 'piano' ? 'Piano' : esc((s.tuningName || '') + (s.capo ? ' · Capo ' + s.capo : ''))}</td><td>${s.bpm ? s.bpm : ''}</td><td>${L ? fmtLen(L) : ''}</td></tr>`; }).join('');
  const area = document.createElement('div');
  area.className = 'print-area';
  area.innerHTML = `<h1>${esc(pl.name)}</h1><p class="sub">${songs.length} songs${total ? ' · about ' + fmtLen(total) : ''} · ${new Date().toLocaleDateString()}</p>
    <table><thead><tr><th>#</th><th>Song</th><th>Key</th><th>Tuning</th><th>BPM</th><th>Length</th></tr></thead><tbody>${rows}</tbody></table>`;
  document.body.append(area); document.body.classList.add('printing');
  const done = () => { area.remove(); document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => { window.print(); setTimeout(done, 1500); }, 50);
}
export function downloadSet(pl) {
  const songs = {}; for (const id of pl.songIds) { const s = S.getSong(id); if (s) songs[id] = s; }
  const data = { v: 1, songs, playlists: { [pl.id]: pl }, practice: {}, deleted: {}, settings: {}, push: {}, learn: {} };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${pl.name.replace(/[^\w\- ]+/g, '').trim() || 'set'}-backup-${S.dayKey()}.json` });
  document.body.append(a); a.click(); a.remove();
  toast('💾 Set backup downloaded — bring it back with Sync & settings › Restore from backup');
}
const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export { TUNINGS };
