// Learn: practice quizzes — chord flashcards, circle of fifths, notes by ear, find-every-note and
// music fundamentals (reading the staff, key signatures). Each has Beginner / Intermediate / Hard.
// Time spent inside a quiz counts toward the daily practice goal.
import { h, icon, btn, toast } from './ui.js';
import * as S from './store.js';
import { TUNINGS, COMMON_CHORDS, voicing, parseChord } from './theory.js';
import { chordDiagram, emojiRain } from './art.js';
import { fretboard, burstAt, noteOf, pretty } from './fretboard.js';
import { practiceTimer } from './practice.js';
import * as LS from './learnstats.js';
import * as A from './score/audio.js';
import { openPitches } from './versions.js';
import { glyph, BOTTOM, KEY_POS } from './score/render.js';

const QUIZZES = [
  { id: 'chords', emoji: '🃏', title: 'Chord flashcards', sub: 'See the chord chart, name the chord' },
  { id: 'circle', emoji: '⭕', title: 'Circle of fifths', sub: 'Place the keys, then answer key questions' },
  { id: 'ear', emoji: '👂', title: 'Notes by ear', sub: 'Hear a note, find it on the fretboard — add frets as you improve' },
  { id: 'find', emoji: '🔎', title: 'Find every note', sub: 'One note name — find all of them on the neck' },
  { id: 'read', emoji: '🎼', title: 'Music fundamentals', sub: 'Read notes on the staff and name key signatures' },
  { id: 'changes', emoji: '🔁', title: 'Chord changes', sub: 'How many clean changes can you make in a minute?' },
  { id: 'rhythm', emoji: '🥁', title: 'Rhythm & strumming', sub: 'Hear a strumming pattern and pick it — or tap along' },
  { id: 'chordear', emoji: '🎧', title: 'Chords by ear', sub: 'Major, minor, 7th… name the chord you hear' },
  { id: 'warmup', emoji: '🎤', title: 'Vocal warm-up', sub: 'A 5-minute routine before you sing — counts as practice', noLevel: true },
];

const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// right / wrong feedback (after the note you tapped has sounded)
const right = (elm, big) => { setTimeout(() => A.chime(), 260); if (elm) burstAt(elm, big); };
const wrong = (elm) => { setTimeout(() => A.buzz(S.pref('learn.wrongsound', 'gentle')), 330); if (elm) { elm.classList.remove('shake'); void elm.offsetWidth; elm.classList.add('shake'); } };

export function learnScreen(root, nav, which) {
  const page = h('div', { class: 'page learn-page' });
  root.append(page);
  window.setTopColor('#EEF5F1');
  const quiz = QUIZZES.find(q => q.id === which);
  const stats = which === 'stats';
  // practice time only counts inside a quiz, not while browsing the Learn menu
  const timer = quiz ? practiceTimer({ onSecond: () => LS.tick(quiz.id, level(quiz.id)) }) : { el: null, stop() {} };
  page.append(h('header', { class: 'page-head learn-head' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': quiz || stats ? 'Back to Learn' : 'Menu', onclick: () => (quiz || stats ? nav('#/learn') : window.openDrawer()) }, icon(quiz || stats ? 'back' : 'menu')),
    h('h1', { class: 'page-title' }, quiz ? `${quiz.emoji} ${quiz.title}` : stats ? '📊 Quiz stats' : '🎓 Learn'),
    h('span', { class: 'grow' }), timer.el,
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Home', onclick: () => nav('#/') }, icon('home'))));
  const body = h('div', { class: 'learn-body' });
  page.append(body);
  let cleanup = () => {};
  if (stats) LS.statsPage(body, nav);
  else if (!quiz) hub(body, nav);
  else cleanup = ({ chords: chordQuiz, circle: circleQuiz, ear: earQuiz, find: findQuiz, read: readQuiz, changes: changesQuiz, rhythm: rhythmQuiz, chordear: chordEarQuiz, warmup: warmupQuiz })[quiz.id](body) || cleanup;
  return () => { timer.stop(); LS.flush(); cleanup(); };
}

function hub(body, nav) {
  const s = LS.summary();
  body.append(h('p', { class: 'hint' }, 'Practice away from a song — time spent in a quiz counts toward today’s goal.'),
    h('button', { type: 'button', class: 'card stats-strip', onclick: () => nav('#/learn/stats') },
      h('span', { class: 'ss-emoji' }, '📊'),
      h('span', { class: 'ss-text' }, h('b', {}, 'Your stats'), h('span', {}, s.answered ? `${s.answered} answered · ${Math.round(s.right / s.answered * 100)}% right · ${s.today} today · 🔥 ${s.streak}-day streak` : 'Progress, accuracy and trouble spots show up here once you start')),
      icon('next')),
    h('div', { class: 'learn-grid' }, QUIZZES.map(q => h('button', { type: 'button', class: 'card learn-card', onclick: () => nav('#/learn/' + q.id) },
      h('span', { class: 'lc-emoji' }, q.emoji), h('b', {}, q.title), h('span', {}, q.sub),
      q.noLevel ? null : h('span', { class: 'lc-level' }, LEVEL_NAME[level(q.id)]),
      S.pref('learn.best.' + q.id) ? h('span', { class: 'lc-best' }, '🏆 ' + S.pref('learn.best.' + q.id)) : null))),
    soundPicker());
}
function soundPicker() {
  const row = h('div', { class: 'learn-sound' });
  const paint = () => {
    const cur = S.pref('learn.wrongsound', 'gentle');
    row.innerHTML = '';
    row.append(h('span', { class: 'ls-lab' }, 'Wrong-answer sound'), h('div', { class: 'segmented' },
      [['gentle', '🙊 Gentle'], ['rock', '🎸 Rock'], ['off', '🔇 Off']].map(([k, l]) => h('button', { type: 'button', class: 'seg-btn' + (cur === k ? ' on' : ''),
        onclick: () => { S.setPref('learn.wrongsound', k); paint(); A.buzz(k); } }, l))));
  };
  paint();
  return row;
}

// ---------- shared: difficulty
const LEVELS = ['beg', 'int', 'hard'];
const LEVEL_NAME = { beg: '🌱 Beginner', int: '🌿 Intermediate', hard: '🔥 Hard' };
const level = (id) => S.pref('learn.level.' + id, 'beg');
function levelBar(id, onChange) {
  const bar = h('div', { class: 'segmented level-bar', role: 'radiogroup', 'aria-label': 'Difficulty' });
  const paint = () => { bar.innerHTML = ''; LEVELS.forEach(k => bar.append(h('button', { type: 'button', class: 'seg-btn' + (level(id) === k ? ' on' : ''), 'aria-pressed': String(level(id) === k), onclick: () => { S.setPref('learn.level.' + id, k); paint(); onChange(k); } }, LEVEL_NAME[k]))); };
  paint();
  return h('div', { class: 'learn-controls' }, bar);
}

// ---------- shared: instrument & tuning picker for fretboard quizzes
function instrumentBar(onChange) {
  const bar = h('div', { class: 'learn-bar' });
  function paint() {
    bar.innerHTML = '';
    const inst = S.pref('learn.inst', 'guitar');
    const list = TUNINGS[inst];
    const tname = S.pref('learn.tuning.' + inst, list[0].name);
    bar.append(
      h('div', { class: 'segmented' }, [['guitar', '🎸 Guitar'], ['ukulele', '🪕 Ukulele']].map(([k, l]) =>
        h('button', { type: 'button', class: 'seg-btn' + (inst === k ? ' on' : ''), onclick: () => { S.setPref('learn.inst', k); paint(); onChange(); } }, l))),
      h('select', { class: 'learn-tuning', 'aria-label': 'Tuning', onchange: (e) => { S.setPref('learn.tuning.' + inst, e.target.value); onChange(); } },
        list.map(t => h('option', { value: t.name, selected: t.name === tname }, `${t.name} (${t.notes.join(' ')})`))));
  }
  paint();
  return bar;
}
function currentSetup() {
  const inst = S.pref('learn.inst', 'guitar');
  const list = TUNINGS[inst];
  const t = list.find(x => x.name === S.pref('learn.tuning.' + inst, list[0].name)) || list[0];
  return { instrument: inst, tuning: t.notes, tuningName: t.name };
}
function saveBest(id, text, better) { const cur = S.pref('learn.best.' + id); if (!cur || better(cur)) S.setPref('learn.best.' + id, text); }

// ---------- 1. chord flashcards
const CHORD_LEVELS = {
  beg: ['C', 'D', 'E', 'F', 'G', 'A'],
  int: ['Am', 'Dm', 'Em', 'Bm', 'Cm', 'Gm', 'Fm', 'F#m', 'C#m', 'G#m', 'Bb', 'Eb', 'Ab', 'B', 'F#', 'Db'],
  hard: ['C7', 'D7', 'E7', 'G7', 'A7', 'B7', 'Cmaj7', 'Fmaj7', 'Gmaj7', 'Dmaj7', 'Am7', 'Em7', 'Dm7', 'Bm7', 'Dsus2', 'Dsus4', 'Asus2', 'Asus4', 'Esus4', 'Gsus4', 'Csus2', 'Cadd9', 'Gadd9', 'Bdim', 'Edim', 'Caug', 'D/F#', 'G/B', 'C/E'],
};
// F♯ and G♭ are the same sound; which name is used depends on the key. Show the other one too.
const ENHARM = { 'C#': 'D♭', Db: 'C♯', 'D#': 'E♭', Eb: 'D♯', 'F#': 'G♭', Gb: 'F♯', 'G#': 'A♭', Ab: 'G♯', 'A#': 'B♭', Bb: 'A♯' };
const prettyChord = (n) => n.replace(/#/g, '♯').replace(/([A-G])b/g, '$1♭');
function alsoCalled(name) {
  const m = /^([A-G][#b]?)(.*)$/.exec(name);
  if (!m || !ENHARM[m[1]] || m[2].includes('/')) return null;
  return h('div', { class: 'flip-also' }, `also called ${ENHARM[m[1]]}${prettyChord(m[2])}`);
}
function chordQuiz(body) {
  let style = S.pref('learn.chordstyle', 'flip');
  let card = null, flipped = false, answered = false, right_ = 0, total = 0, streak = 0, pending = 0;
  const later = (ms) => { clearTimeout(pending); pending = setTimeout(next, ms); };
  const controls = h('div', { class: 'learn-controls' });
  const stage = h('div', { class: 'chord-stage' });
  const score = h('div', { class: 'learn-score' });
  const bar = instrumentBar(() => next());
  body.append(levelBar('chords', () => { card = null; next(); }), bar, controls, score, stage);
  // each level adds to the one before; the level's own chords get a boost, and the smart picker
  // favours chords you miss or haven't seen and shows ones you've mastered less often
  const pool = () => {
    const s = currentSetup(), L = level('chords');
    const own = CHORD_LEVELS[L], names = L === 'beg' ? own : L === 'int' ? [...CHORD_LEVELS.beg, ...own] : [...CHORD_LEVELS.beg, ...CHORD_LEVELS.int, ...own];
    return names.filter(n => parseChord(n) && voicing(n, s.tuning));
  };
  const recent = [];
  function paintControls() {
    controls.innerHTML = '';
    const seg = (key, val, cur, label, fn) => h('button', { type: 'button', class: 'seg-btn' + (cur === val ? ' on' : ''), onclick: fn }, label);
    controls.append(
      h('div', { class: 'segmented' }, seg('st', 'flip', style, '🔄 Flip card', () => { style = 'flip'; S.setPref('learn.chordstyle', style); paintControls(); next(); }), seg('st', 'choice', style, '🔘 Pick the name', () => { style = 'choice'; S.setPref('learn.chordstyle', style); paintControls(); next(); })));
  }
  function paintScore() { score.textContent = total ? `✅ ${right_} of ${total}   ·   🔥 streak ${streak}` : 'Name the chord from its chart'; }
  function playChord(name) {
    const s = currentSetup(), v = voicing(name, s.tuning);
    if (!v) return;
    const open = openPitches(s.tuning, s.instrument, s.tuningName);
    A.pluck(v.map((f, i) => (f < 0 ? null : open[i] + f)).filter(x => x != null));
  }
  function grade(ok, elm) {
    if (answered) return;
    answered = true; total++;
    LS.record('chords', level('chords'), card, ok, ok ? streak + 1 : 0);
    if (ok) { right_++; streak++; right(elm, streak % 5 === 0); saveBest('chords', `${streak} in a row (${LEVEL_NAME[level('chords')].slice(3)})`, (cur) => parseInt(cur, 10) < streak); }
    else { streak = 0; wrong(elm); }
    paintScore();
    if (style === 'flip') later(900);
  }
  function next() {
    clearTimeout(pending);
    const list = pool();
    const own = CHORD_LEVELS[level('chords')];
    const name = LS.pickSmart('chords', list.map(n => ({ item: n, boost: own.includes(n) && level('chords') !== 'beg' ? 1.6 : 1 })), recent, x => x.item).item;
    recent.unshift(name); recent.length = Math.min(recent.length, Math.min(3, list.length - 1));
    card = name; flipped = false; answered = false;
    const s = currentSetup();
    const front = chordDiagram(name, { instrument: s.instrument, tuning: s.tuning });
    front.querySelector('.dg-name')?.remove();
    const flipBox = h('div', { class: 'flip' },
      h('div', { class: 'flip-inner' },
        h('div', { class: 'flip-face front' }, front, h('div', { class: 'flip-q' }, LS.isWeak('chords', name) ? '🎯 One you’ve been missing' : 'What chord is this?')),
        h('div', { class: 'flip-face back' }, h('div', { class: 'flip-name' }, prettyChord(name)), alsoCalled(name), h('div', { class: 'flip-q' }, 'Did you get it?'))));
    stage.innerHTML = '';
    const flip = () => { flipped = !flipped; flipBox.classList.toggle('flipped', flipped); if (flipped) playChord(name); paintActions(); };
    flipBox.addEventListener('click', () => { if (style === 'flip') flip(); });
    const actions = h('div', { class: 'learn-actions' });
    function paintActions() {
      actions.innerHTML = '';
      actions.append(btn('Hear it', () => playChord(name), { cls: 'ghost', icon: 'play' }));
      if (style === 'flip') {
        if (!flipped) actions.append(btn('Flip to check', flip, { cls: 'primary big', icon: 'swap' }));
        else actions.append(btn('Missed it', (e) => grade(false, e.currentTarget), { cls: 'danger' }), btn('Got it!', (e) => grade(true, e.currentTarget), { cls: 'primary', icon: 'check' }));
      } else actions.append(btn('Next chord', next, { cls: 'ghost', icon: 'next' }));
    }
    paintActions();
    stage.append(flipBox);
    if (style === 'choice') {
      const others = shuffle([...new Set(list)].filter(n => n !== name)).slice(0, 3);
      const choices = h('div', { class: 'choice-grid' }, shuffle([name, ...others]).map(n => h('button', { type: 'button', class: 'choice', onclick: (e) => {
        if (answered) return;
        const ok = n === name;
        e.currentTarget.classList.add(ok ? 'right' : 'wrong');
        if (!ok) choices.querySelectorAll('.choice').forEach(c => { if (c.textContent === prettyChord(name)) c.classList.add('right'); });
        flipBox.classList.add('flipped'); playChord(name);
        grade(ok, e.currentTarget);
        later(ok ? 1300 : 2200);
      } }, prettyChord(n))));
      stage.append(choices);
    }
    stage.append(actions);
    paintScore();
  }
  paintControls(); next();
}

// ---------- 2. circle of fifths
const MAJ = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'D♭', 'A♭', 'E♭', 'B♭', 'F'];
const MIN = ['Am', 'Em', 'Bm', 'F♯m', 'C♯m', 'G♯m', 'E♭m', 'B♭m', 'Fm', 'Cm', 'Gm', 'Dm'];
const SIG = ['no sharps or flats', '1 sharp', '2 sharps', '3 sharps', '4 sharps', '5 sharps', '6 sharps', '5 flats', '4 flats', '3 flats', '2 flats', '1 flat'];
const ROOT_PC = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
function circleQuiz(body) {
  let mode = S.pref('learn.circlemode', 'place');
  let shown = new Set(), shownMin = new Set(), target = null, ring = 'maj', right_ = 0, total = 0, misses = 0, streak = 0, answered = false;
  const controls = h('div', { class: 'learn-controls' });
  const prompt = h('div', { class: 'learn-prompt' });
  const score = h('div', { class: 'learn-score' });
  const wheelWrap = h('div', { class: 'wheel-wrap' });
  const below = h('div', {});
  body.append(levelBar('circle', () => restart()), controls, prompt, score, wheelWrap, below);
  function paintControls() {
    controls.innerHTML = '';
    const seg = (val, label) => h('button', { type: 'button', class: 'seg-btn' + (mode === val ? ' on' : ''), onclick: () => { mode = val; S.setPref('learn.circlemode', mode); restart(); paintControls(); } }, label);
    controls.append(h('div', { class: 'segmented' }, seg('place', '🧩 Place the keys'), seg('ask', '❓ Key questions')));
  }
  function wheel(showAll, onPick) {
    const R1 = 150, R2 = 104, R3 = 62, C = 160;
    let s = '<svg viewBox="0 0 320 320" class="wheel">';
    const pt = (r, a) => [C + r * Math.sin(a), C - r * Math.cos(a)];
    for (let i = 0; i < 12; i++) {
      const a0 = (i - 0.5) * Math.PI / 6, a1 = (i + 0.5) * Math.PI / 6;
      const seg = (ro, ri, cls, ii, label) => {
        const [x0, y0] = pt(ro, a0), [x1, y1] = pt(ro, a1), [x2, y2] = pt(ri, a1), [x3, y3] = pt(ri, a0);
        const [tx, ty] = pt((ro + ri) / 2, (a0 + a1) / 2);
        return `<g class="wseg ${cls}" data-i="${ii}" data-ring="${cls.includes('maj') ? 'maj' : 'min'}"><path d="M${x0},${y0} A${ro},${ro} 0 0 1 ${x1},${y1} L${x2},${y2} A${ri},${ri} 0 0 0 ${x3},${y3}Z"/><text x="${tx}" y="${ty + 6}" text-anchor="middle">${label}</text></g>`;
      };
      const majOn = showAll || shown.has(i), minOn = showAll || shownMin.has(i);
      s += seg(R1, R2, 'maj' + (majOn ? ' on' : ''), i, majOn ? MAJ[i] : '');
      s += seg(R2, R3, 'min' + (minOn ? ' on' : ''), i, minOn ? MIN[i] : '');
    }
    s += `<circle cx="${C}" cy="${C}" r="${R3 - 2}" class="whub"/><text x="${C}" y="${C - 4}" text-anchor="middle" class="whub-t">Circle of</text><text x="${C}" y="${C + 16}" text-anchor="middle" class="whub-t">fifths</text></svg>`;
    wheelWrap.innerHTML = s;
    wheelWrap.querySelectorAll('.wseg').forEach(g => g.addEventListener('click', () => onPick && onPick(+g.dataset.i, g.dataset.ring, g)));
  }
  // the key's home chord (minor roots sit a minor third below their relative major)
  const playKey = (i, minor) => { const root = minor ? 45 + ((ROOT_PC[i] + 9) % 12) : 48 + ROOT_PC[i]; A.pluck(minor ? [root, root + 3, root + 7, root + 12] : [root, root + 4, root + 7, root + 12], 0.05); };
  // ---- place the keys
  function placeNext() {
    const majLeft = [...Array(12).keys()].filter(i => !shown.has(i));
    const minLeft = level('circle') === 'hard' ? [...Array(12).keys()].filter(i => !shownMin.has(i)) : []; // minors only on Hard
    if (!majLeft.length && !minLeft.length) {
      emojiRain(); A.chime();
      prompt.innerHTML = ''; prompt.append(h('b', {}, `🏆 Circle complete! ${misses} miss${misses === 1 ? '' : 'es'}.`));
      if (level('circle') === 'hard' && S.pref('learn.circlebest', 99) > misses) { S.setPref('learn.circlebest', misses); S.setPref('learn.best.circle', `whole circle with ${misses} miss${misses === 1 ? '' : 'es'}`); }
      below.innerHTML = ''; below.append(h('div', { class: 'learn-actions' }, btn('Start again', restart, { cls: 'primary', icon: 'next' })));
      wheel(true); return;
    }
    if (majLeft.length) { ring = 'maj'; target = LS.pickSmart('circle', majLeft, [], i => 'place:' + MAJ[i]); } else { ring = 'min'; target = LS.pickSmart('circle', minLeft, [], i => 'place:' + MIN[i]); }
    prompt.innerHTML = '';
    prompt.append(h('span', {}, 'Tap where '), h('b', { class: 'big-key' }, ring === 'maj' ? `${MAJ[target]} major` : `${MIN[target].replace('m', '')} minor`), h('span', {}, ring === 'maj' ? ' goes (outer ring)' : ' goes (inner ring)'));
    if (ring === 'min' && shownMin.size === 0) prompt.append(h('div', { class: 'hint' }, 'Tip: each minor key sits right inside its relative major (A minor inside C).'));
    wheel(false, (i, r, g) => {
      if (r !== ring) return toast(ring === 'maj' ? 'Use the outer ring for major keys' : 'Use the inner ring for minor keys');
      total++;
      LS.record('circle', level('circle'), 'place:' + (ring === 'maj' ? MAJ[target] : MIN[target]), i === target, i === target ? streak + 1 : 0);
      if (i === target) { (ring === 'maj' ? shown : shownMin).add(i); right_++; streak++; playKey(i, ring === 'min'); right(g); setTimeout(placeNext, 500); }
      else { misses++; streak = 0; A.pluck([48 + ROOT_PC[i]]); wrong(g); g.classList.add('miss'); }
      paintScore();
    });
  }
  // ---- key questions
  let lastKind = null;
  function ask() {
    answered = false;
    const L = level('circle');
    // Beginner sticks to the sharp side (plus F); Intermediate and Hard use every key
    const i = L === 'beg' ? rnd([0, 1, 2, 3, 4, 5, 11]) : Math.floor(Math.random() * 12);
    const kinds = [
      () => [`What’s a fifth above ${MAJ[i]}?`, MAJ[(i + 1) % 12], MAJ],
      () => [`What’s a fourth above ${MAJ[i]}?`, MAJ[(i + 11) % 12], MAJ],
      () => [`Relative minor of ${MAJ[i]} major?`, MIN[i], MIN],
      () => [`Relative major of ${MIN[i].replace('m', '')} minor?`, MAJ[i], MAJ],
      () => [`How many sharps or flats in ${MAJ[i]} major?`, SIG[i], SIG],
      () => [`Which major key has ${SIG[i]}?`, MAJ[i], MAJ],
      () => [`In the key of ${MAJ[i]}, the IV and V chords are…`, `${MAJ[(i + 11) % 12]} and ${MAJ[(i + 1) % 12]}`, MAJ.map((_, k) => `${MAJ[(k + 11) % 12]} and ${MAJ[(k + 1) % 12]}`)],
    ];
    const use = L === 'beg' ? [0, 4] : L === 'int' ? [0, 1, 2, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
    const KIND_IDS = ['fifth', 'fourth', 'relmin', 'relmaj', 'count', 'which', 'ivv'];
    const kindId = LS.pickSmart('circle', use, [lastKind], k => KIND_IDS[k]); lastKind = KIND_IDS[kindId];
    const [q, ans, from] = kinds[kindId]();
    const opts = shuffle([ans, ...shuffle(from.filter(x => x !== ans)).slice(0, 3)]);
    prompt.innerHTML = ''; prompt.append(h('b', { class: 'big-q' }, q));
    const peek = S.pref('learn.circlepeek', false);
    wheel(peek);
    below.innerHTML = '';
    const grid = h('div', { class: 'choice-grid' }, opts.map(o => h('button', { type: 'button', class: 'choice', onclick: (e) => {
      if (answered) return; answered = true; total++;
      const ok = o === ans;
      LS.record('circle', level('circle'), ['fifth', 'fourth', 'relmin', 'relmaj', 'count', 'which', 'ivv'][kindId], ok, ok ? streak + 1 : 0);
      e.currentTarget.classList.add(ok ? 'right' : 'wrong');
      grid.querySelectorAll('.choice').forEach(c => { if (c.textContent === ans) c.classList.add('right'); });
      if (ok) { right_++; streak++; right(e.currentTarget, streak % 5 === 0); }
      else { streak = 0; wrong(e.currentTarget); }
      paintScore(); wheel(true);
      setTimeout(ask, ok ? 1400 : 2600);
    } }, o)));
    below.append(grid, h('label', { class: 'switch-row' }, h('input', { type: 'checkbox', checked: peek, onchange: (e) => { S.setPref('learn.circlepeek', e.target.checked); wheel(e.target.checked); } }), h('span', {}, 'Show the circle while I answer')));
  }
  function paintScore() { score.textContent = total ? `✅ ${right_} of ${total}   ·   🔥 streak ${streak}` : ''; }
  function restart() {
    // Beginner starts with every other key already placed
    shown = new Set(level('circle') === 'beg' ? [0, 2, 4, 6, 8, 10] : [0]); shownMin = new Set(); right_ = total = misses = streak = 0; below.innerHTML = ''; paintScore(); mode === 'place' ? placeNext() : ask(); }
  paintControls(); restart();
}

// ---------- 3. notes by ear
function earQuiz(body) {
  let frets = S.pref('learn.earfrets', 0), names = S.pref('learn.earnames', false);
  let target = null, tries = 0, right_ = 0, rounds = 0, streak = 0, started = false, solved = false;
  const bar = instrumentBar(() => rebuild());
  const prompt = h('div', { class: 'learn-prompt' });
  const score = h('div', { class: 'learn-score' });
  const holder = h('div', { class: 'fb-holder' });
  const actions = h('div', { class: 'learn-actions' });
  const fretCtl = h('div', { class: 'learn-controls' });
  const EAR = { beg: [0, true], int: [3, false], hard: [7, false] }; // frets, show names
  body.append(levelBar('ear', (k) => { [frets, names] = EAR[k]; S.setPref('learn.earfrets', frets); S.setPref('learn.earnames', names); rebuild(); }), bar, fretCtl, prompt, score, holder, actions);
  let fb = null;
  function rebuild() {
    const s = currentSetup();
    fb = fretboard({ ...s, from: 0, to: frets, showNames: names, onTap: tap });
    holder.innerHTML = ''; holder.append(fb.el);
    paintFretCtl();
    if (started) newRound(); else paintIdle();
  }
  function paintFretCtl() {
    fretCtl.innerHTML = '';
    fretCtl.append(
      h('div', { class: 'fret-stepper' },
        btn('', () => setFrets(-1), { icon: 'minus', cls: 'icon-only', title: 'One fewer fret' }),
        h('b', {}, frets === 0 ? 'Open strings only' : `Open + ${frets} fret${frets === 1 ? '' : 's'}`),
        btn('Add a fret', () => setFrets(1), { icon: 'plus', cls: 'ghost' })),
      h('label', { class: 'switch-row' }, h('input', { type: 'checkbox', checked: names, onchange: (e) => { names = e.target.checked; S.setPref('learn.earnames', names); fb.set({ showNames: names }); markSolved(); } }), h('span', {}, 'Show note names')));
  }
  function setFrets(d) { const nf = Math.max(0, Math.min(15, frets + d)); if (nf === frets) return; frets = nf; S.setPref('learn.earfrets', frets); rebuild(); }
  function paintIdle() {
    prompt.innerHTML = ''; prompt.append(h('span', {}, 'A note will play — tap where you think it is on the strings shown.'));
    actions.innerHTML = ''; actions.append(btn('Start — play a note', () => { started = true; newRound(); }, { cls: 'primary big', icon: 'play' }));
    paintScore();
  }
  function newRound() {
    const all = [];
    for (let s = 0; s < fb.open.length; s++) for (let f = 0; f <= frets; f++) all.push(fb.open[s] + f);
    const nm = (x) => noteOf(x) + (Math.floor(x / 12) - 1);
    const m = LS.pickSmart('ear', [...new Set(all)], target == null ? [] : [nm(target)], nm);
    target = m; tries = 0; solved = false;
    fb.unmark('right'); fb.unmark('reveal'); fb.unmark('miss');
    if (!names) holder.querySelectorAll('.fb-dotname').forEach(d => { d.textContent = ''; });
    prompt.innerHTML = ''; prompt.append(h('b', { class: 'big-q' }, '👂 Which note was that?'), h('div', { class: 'hint' }, LS.isWeak('ear', noteOf(target) + (Math.floor(target / 12) - 1)) ? '🎯 One you’ve been missing — tap it on the fretboard.' : 'Tap it on the fretboard. Same pitch in another spot counts too.'));
    actions.innerHTML = '';
    actions.append(btn('Play it again', () => A.pluck(target), { cls: 'primary', icon: 'play' }), btn('Show me', reveal, { cls: 'ghost' }), btn('Skip', newRound, { cls: 'ghost', icon: 'next' }));
    setTimeout(() => A.pluck(target), 150);
    paintScore();
  }
  function markSolved() { if (solved) fb.positions(target).forEach(([s, f]) => fb.mark(s, f, 'right', pretty(noteOf(target)))); }
  const earItem = () => noteOf(target) + (Math.floor(target / 12) - 1);
  function reveal() {
    if (solved || target == null) return;
    if (tries === 0) LS.record('ear', level('ear'), earItem(), false, 0);
    solved = true; rounds++; streak = 0;
    fb.positions(target).forEach(([s, f]) => fb.mark(s, f, 'reveal', pretty(noteOf(target))));
    A.pluck(target); paintScore();
    setTimeout(newRound, 2200);
  }
  function tap(s, f, midi, cell) {
    A.pluck(midi);
    if (!started || solved) return;
    if (midi === target) {
      solved = true; rounds++;
      if (tries === 0) LS.record('ear', level('ear'), earItem(), true, streak + 1);
      if (tries === 0) { right_++; streak++; saveBest('ear', `${streak} in a row (${frets === 0 ? 'open strings' : 'to fret ' + frets})`, (cur) => parseInt(cur, 10) < streak); }
      else streak = 0;
      markSolved(); right(cell, streak > 0 && streak % 5 === 0);
      paintScore();
      setTimeout(newRound, 1400);
    } else {
      if (tries === 0) LS.record('ear', level('ear'), earItem(), false, 0);
      tries++;
      cell.classList.add('miss'); setTimeout(() => cell.classList.remove('miss'), 700);
      wrong(cell);
    }
  }
  function paintScore() { score.textContent = rounds ? `✅ ${right_} of ${rounds} first try   ·   🔥 streak ${streak}` : ''; }
  rebuild();
}

// ---------- 4. find every note
const NATURALS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ALLNOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function findQuiz(body) {
  const FIND = { beg: [false, 5], int: [false, 12], hard: [true, 15] }; // sharps & flats, last fret
  let [sharps, toFret] = FIND[level('find')];
  let pc = null, found = new Set(), need = [], misses = 0, t0 = 0, done = false, clock = null;
  const bar = instrumentBar(() => rebuild());
  const ctl = h('div', { class: 'learn-controls' });
  const head = h('div', { class: 'find-head' });
  const holder = h('div', { class: 'fb-holder' });
  const actions = h('div', { class: 'learn-actions' });
  body.append(levelBar('find', (k) => { [sharps, toFret] = FIND[k]; rebuild(); }), bar, ctl, head, holder, actions);
  let fb = null;
  function paintCtl() {
    ctl.innerHTML = '';
    ctl.append(h('div', { class: 'hint' }, `${sharps ? 'All 12 notes, sharps and flats too' : 'Natural notes (no sharps or flats)'} · open to fret ${toFret}`));
  }
  function rebuild() { fb = fretboard({ ...currentSetup(), from: 0, to: toFret, onTap: tap }); holder.innerHTML = ''; holder.append(fb.el); paintCtl(); newNote(); }
  function newNote() {
    const list = sharps ? ALLNOTES : NATURALS;
    const n = LS.pickSmart('find', list, pc == null ? [] : [ALLNOTES[pc]]);
    pc = ALLNOTES.indexOf(n);
    found = new Set(); misses = 0; done = false; t0 = performance.now();
    need = fb.positions(pc, true);
    fb.unmark('found'); holder.querySelectorAll('.fb-dotname').forEach(d => { d.textContent = ''; });
    actions.innerHTML = ''; actions.append(btn('New note', newNote, { cls: 'ghost', icon: 'next' }), btn('Show me', showAll, { cls: 'ghost' }));
    clearInterval(clock); clock = setInterval(paintHead, 1000);
    paintHead();
  }
  function paintHead() {
    head.innerHTML = '';
    const secs = (performance.now() - t0) / 1000;
    head.append(h('div', { class: 'find-note' }, pretty(ALLNOTES[pc])),
      h('div', { class: 'find-count' }, h('b', {}, `${found.size}`), ` / ${need.length}`),
      h('div', { class: 'find-meta' }, `⏱ ${fmtTime(secs)}   ·   ✗ ${misses}`));
  }
  function finish() {
    done = true; clearInterval(clock); paintHead();
    const secs = (performance.now() - t0) / 1000;
    emojiRain();
    toast(`🏆 All ${need.length} ${pretty(ALLNOTES[pc])}’s in ${fmtTime(secs)} with ${misses} miss${misses === 1 ? '' : 'es'}!`, 4000);
    if (!misses && secs < S.pref('learn.findbest', 1e9)) { S.setPref('learn.findbest', secs); S.setPref('learn.best.find', `all ${need.length} ${pretty(ALLNOTES[pc])}’s in ${fmtTime(secs)}, no misses (to fret ${toFret})`); }
    actions.innerHTML = ''; actions.append(btn('Next note', newNote, { cls: 'primary big', icon: 'next' }));
  }
  function showAll() { need.forEach(([s, f]) => fb.mark(s, f, 'found', pretty(ALLNOTES[pc]))); done = true; clearInterval(clock); actions.innerHTML = ''; actions.append(btn('Next note', newNote, { cls: 'primary big', icon: 'next' })); }
  function tap(s, f, midi, cell) {
    A.pluck(midi);
    if (done) return;
    if (((midi % 12) + 12) % 12 === pc) {
      if (found.has(s + ':' + f)) return;
      found.add(s + ':' + f);
      LS.record('find', level('find'), ALLNOTES[pc], true);
      fb.mark(s, f, 'found', pretty(ALLNOTES[pc]));
      right(cell, found.size === need.length);
      paintHead();
      if (found.size === need.length) setTimeout(finish, 350);
    } else {
      misses++;
      LS.record('find', level('find'), ALLNOTES[pc], false, 0);
      cell.querySelector('.fb-dotname').textContent = pretty(noteOf(midi));
      cell.classList.add('miss'); setTimeout(() => { cell.classList.remove('miss'); if (!cell.classList.contains('found')) cell.querySelector('.fb-dotname').textContent = ''; }, 900);
      wrong(cell); paintHead();
    }
  }
  rebuild();
  return () => clearInterval(clock);
}

// ---------- 5. music fundamentals: read the staff, name the key
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_SEMI = [0, 2, 4, 5, 7, 9, 11];
const ACC = { '': 0, '#': 1, b: -1 };
const accSym = (a) => (a === '#' ? '♯' : a === 'b' ? '♭' : '');
const MAJ_BY_FIFTHS = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯']; // −7 … +7
const MIN_BY_FIFTHS = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];
const diaOf = (p) => { const m = /^([A-G])(\d)$/.exec(p); return Number(m[2]) * 7 + LETTERS.indexOf(m[1]); };

// One staff as SVG: clef, optional key signature, optional note (diatonic number + accidental).
function staffSvg({ clef = 't', fifths = 0, note = null, acc = '' }) {
  const sp = 14, top = 3.8 * sp, W = 300, H = top + 4 * sp + 3.6 * sp;
  const bottom = BOTTOM[clef];
  const yOf = (d) => top + 4 * sp - (d - bottom) * sp / 2;
  let s = `<svg class="staff-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Staff">`;
  for (let k = 0; k < 5; k++) s += `<line x1="8" x2="${W - 8}" y1="${top + k * sp}" y2="${top + k * sp}" stroke="currentColor" stroke-width="1.3"/>`;
  s += '<g fill="currentColor">';
  s += clef === 't' ? glyph('gclef', 16, top - 1.45 * sp, 7.1 * sp).svg : glyph('fclef', 18, top, 3.3 * sp).svg;
  let x = 16 + 3.4 * sp;
  if (fifths) {
    const sharp = fifths > 0, list = KEY_POS[clef][sharp ? 's' : 'f'].slice(0, Math.abs(fifths));
    list.forEach((p, k) => { const y = yOf(diaOf(p)); s += sharp ? glyph('sharp', x + k * 1.1 * sp, y - 1.35 * sp, 2.7 * sp).svg : glyph('flat', x + k * 1.1 * sp, y - 1.7 * sp, 2.4 * sp).svg; });
  }
  if (note != null) {
    const nx = W / 2 + 30, y = yOf(note), nh = sp * 1.05;
    // ledger lines
    for (let d = bottom - 2; d >= note; d -= 2) s += `<rect x="${nx - 0.55 * sp}" y="${yOf(d) - 0.7}" width="${2.75 * sp}" height="1.4"/>`;
    for (let d = bottom + 10; d <= note; d += 2) s += `<rect x="${nx - 0.55 * sp}" y="${yOf(d) - 0.7}" width="${2.75 * sp}" height="1.4"/>`;
    s += glyph('whole', nx, y - nh / 2, nh).svg;
    if (acc === '#') s += glyph('sharp', nx - 1.6 * sp, y - 1.35 * sp, 2.7 * sp).svg;
    if (acc === 'b') s += glyph('flat', nx - 1.6 * sp, y - 1.7 * sp, 2.4 * sp).svg;
  }
  return s + '</g></svg>';
}

function readQuiz(body) {
  let mode = S.pref('learn.readmode', 'notes');
  let right_ = 0, total = 0, streak = 0, answered = false, last = null;
  const controls = h('div', { class: 'learn-controls' });
  const prompt = h('div', { class: 'learn-prompt' });
  const score = h('div', { class: 'learn-score' });
  const stage = h('div', { class: 'staff-stage' });
  const below = h('div', {});
  body.append(levelBar('read', () => restart()), controls, prompt, score, stage, below);
  function paintControls() {
    controls.innerHTML = '';
    const seg = (val, label) => h('button', { type: 'button', class: 'seg-btn' + (mode === val ? ' on' : ''), onclick: () => { mode = val; S.setPref('learn.readmode', mode); paintControls(); restart(); } }, label);
    controls.append(h('div', { class: 'segmented' }, seg('notes', '🎵 Read notes'), seg('keys', '🔑 Key signatures')));
  }
  const paintScore = () => { score.textContent = total ? `✅ ${right_} of ${total}   ·   🔥 streak ${streak}` : ''; };
  const midiOf = (d, acc) => 12 * (Math.floor(d / 7) + 1) + LETTER_SEMI[d % 7] + ACC[acc];

  // answers: a row of buttons; check(label) → true/false; onDone plays the sound
  function answers(labels, ans, sound, item, cls = 'choice-grid') {
    below.innerHTML = '';
    const grid = h('div', { class: cls }, labels.map(o => h('button', { type: 'button', class: 'choice', onclick: (e) => {
      if (answered) return; answered = true; total++;
      const ok = o === ans;
      LS.record('read', level('read'), item, ok, ok ? streak + 1 : 0);
      sound();
      e.currentTarget.classList.add(ok ? 'right' : 'wrong');
      grid.querySelectorAll('.choice').forEach(c => { if (c.textContent === ans) c.classList.add('right'); });
      if (ok) { right_++; streak++; right(e.currentTarget, streak % 5 === 0); saveBest('read', `${streak} in a row (${LEVEL_NAME[level('read')].slice(3)})`, (cur) => parseInt(cur, 10) < streak); }
      else { streak = 0; wrong(e.currentTarget); }
      paintScore();
      setTimeout(next, ok ? 1300 : 2600);
    } }, o)));
    below.append(grid);
  }

  const recentRead = [];
  function noteRound() {
    const L = level('read');
    const clef = L === 'beg' ? 't' : rnd(['t', 'b']);
    const bottom = BOTTOM[clef];
    // Beginner: on the staff (one step below to one above). Intermediate/Hard: up to 3 ledger lines either side.
    const lo = L === 'beg' ? bottom - 1 : bottom - 6, hi = L === 'beg' ? bottom + 9 : bottom + 14;
    const cands = [];
    for (let dd = lo; dd <= hi; dd++) {
      const lt = LETTERS[dd % 7];
      cands.push({ d: dd, acc: '' });
      if (L === 'hard') { if ('CDFGA'.includes(lt)) cands.push({ d: dd, acc: '#' }); if ('DEGAB'.includes(lt)) cands.push({ d: dd, acc: 'b' }); }
    }
    const itemOf = (c) => `note:${clef === 't' ? 'Treble' : 'Bass'} ${LETTERS[c.d % 7]}${c.acc}${Math.floor(c.d / 7)}`;
    const pickN = LS.pickSmart('read', cands, recentRead, itemOf);
    const d = pickN.d, acc = pickN.acc;
    recentRead.unshift(itemOf(pickN)); recentRead.length = Math.min(recentRead.length, 4);
    const letter = LETTERS[d % 7], ans = letter + accSym(acc);
    prompt.innerHTML = ''; const itemNow = `note:${clef === 't' ? 'Treble' : 'Bass'} ${letter}${acc}${Math.floor(d / 7)}`;
    prompt.append(h('b', { class: 'big-q' }, `Name this note`), h('div', { class: 'hint' }, (clef === 't' ? 'Treble clef' : 'Bass clef') + (LS.isWeak('read', itemNow) ? ' · 🎯 one you’ve been missing' : '')));
    stage.innerHTML = staffSvg({ clef, note: d, acc });
    const sound = () => A.preview([midiOf(d, acc)]);
    const item = `note:${clef === 't' ? 'Treble' : 'Bass'} ${letter}${acc}${Math.floor(d / 7)}`;
    if (L !== 'hard') return answers(LETTERS, ans, sound, item, 'choice-grid letters');
    // Hard: four spelled choices — the right one, the same letter with other accidentals, and a neighbour
    const pc = (l, a) => (LETTER_SEMI[LETTERS.indexOf(l)] + ACC[a] + 12) % 12;
    const valid = (l, a) => !(a === '#' && 'EB'.includes(l)) && !(a === 'b' && 'CF'.includes(l));
    const target = pc(letter, acc), pool = [];
    for (const l of LETTERS) for (const a of ['', '#', 'b']) if (valid(l, a) && pc(l, a) !== target) pool.push({ l, a, near: l === letter ? 0 : Math.abs(LETTERS.indexOf(l) - LETTERS.indexOf(letter)) === 1 ? 1 : 2 });
    const pick = shuffle(pool).sort((x, y) => x.near - y.near).slice(0, 3).map(o => o.l + accSym(o.a));
    answers(shuffle([ans, ...pick]), ans, sound, item);
  }

  function keyRound() {
    const L = level('read');
    const span = L === 'beg' ? 2 : L === 'int' ? 4 : 7;
    const clef = L === 'beg' ? 't' : rnd(['t', 'b']);
    const kc = [];
    for (let k = -span; k <= span; k++) { kc.push({ f: k, minor: false }); if (L === 'hard') kc.push({ f: k, minor: true, boost: 0.7 }); }
    const keyItem = (c) => `key:${(c.minor ? MIN_BY_FIFTHS : MAJ_BY_FIFTHS)[c.f + 7]} ${c.minor ? 'minor' : 'major'}`;
    const kp = LS.pickSmart('read', kc, [last], keyItem);
    last = keyItem(kp);
    const f = kp.f, minor = kp.minor;
    const names = minor ? MIN_BY_FIFTHS : MAJ_BY_FIFTHS;
    const label = (k) => `${names[k + 7]} ${minor ? 'minor' : 'major'}`;
    const ans = label(f);
    const others = shuffle([...Array(2 * span + 1).keys()].map(k => k - span).filter(k => k !== f)).sort((a, b) => Math.abs(a - f) - Math.abs(b - f)).slice(0, 3);
    prompt.innerHTML = ''; prompt.append(h('b', { class: 'big-q' }, minor ? 'Which minor key is this?' : 'Which major key is this?'),
      h('div', { class: 'hint' }, minor ? 'Find the major key first, then go down three half steps.' : f > 0 ? 'Tip: the last sharp is a half step below the key.' : f < -1 ? 'Tip: the second-to-last flat names the key.' : ' '));
    stage.innerHTML = staffSvg({ clef, fifths: f });
    const tonic = 48 + ((((f * 7) % 12) + 12) % 12) + (minor ? -3 : 0);
    const sound = () => A.preview(minor ? [tonic, tonic + 3, tonic + 7] : [tonic, tonic + 4, tonic + 7]);
    answers(shuffle([ans, ...others.map(label)]), ans, sound, 'key:' + ans);
  }

  function next() { answered = false; mode === 'notes' ? noteRound() : keyRound(); }
  function restart() { right_ = total = streak = 0; last = null; paintScore(); next(); }
  paintControls(); restart();
}

// ---------- 6. chord-change drill: how many clean changes between two chords in a minute
const CHANGE_PAIRS = {
  beg: [['G', 'C'], ['C', 'D'], ['G', 'D'], ['E', 'A'], ['A', 'D'], ['C', 'F'], ['G', 'Em'], ['Am', 'C']],
  int: [['F', 'C'], ['Bm', 'G'], ['Am', 'F'], ['Dm', 'G'], ['B', 'E'], ['F#m', 'D'], ['Bb', 'F'], ['C#m', 'A'], ['Em', 'Bm']],
  hard: [['Cmaj7', 'Fmaj7'], ['G7', 'Cadd9'], ['Am7', 'D7'], ['Bm7', 'E7'], ['Dsus4', 'Dsus2'], ['F#m', 'Bm7'], ['G/B', 'C'], ['Bdim', 'Caug'], ['Ab', 'Eb'], ['D/F#', 'Em7']],
};
const CHANGE_TARGET = { beg: 30, int: 40, hard: 45 };
function changesQuiz(body) {
  let pair = null, running = false, count = 0, left = 60, timer = 0;
  const bar = instrumentBar(() => pick());
  const head = h('div', { class: 'learn-prompt' });
  const stage = h('div', { class: 'change-stage' });
  const big = h('button', { type: 'button', class: 'change-tap', disabled: true, onclick: (e) => { if (!running) return; count++; paint(); A.click(count % 2 === 1); e.currentTarget.classList.remove('hit'); void e.currentTarget.offsetWidth; e.currentTarget.classList.add('hit'); } }, 'Tap each clean change');
  const actions = h('div', { class: 'row center' });
  body.append(levelBar('changes', () => pick()), bar, head, stage, big, actions);
  const key = () => pair.join('→');
  const best = () => (S.pref('learn.changebest', {})[key()] || 0);
  function pick() {
    stop(true);
    const s = currentSetup(), L = level('changes');
    const ok = CHANGE_PAIRS[L].filter(([a, b]) => voicing(a, s.tuning) && voicing(b, s.tuning));
    if (!ok.length) { head.textContent = 'No chord pairs fit this tuning — try another level or tuning.'; return; }
    pair = LS.pickSmart('changes', ok, pair ? [pair.join('→')] : [], p => p.join('→'));
    stage.innerHTML = '';
    for (const c of pair) { const d = chordDiagram(c, { instrument: s.instrument, tuning: s.tuning }); stage.append(h('div', { class: 'change-card', onclick: () => playChord(c) }, d)); }
    stage.insertBefore(h('div', { class: 'change-arrow' }, '⇄'), stage.lastChild);
    count = 0; left = 60; paint();
    actions.innerHTML = '';
    actions.append(btn('Start 1-minute drill', start, { cls: 'primary big', icon: 'play' }), btn('Other pair', pick, { cls: 'ghost' }));
  }
  function playChord(name) {
    const s = currentSetup(), v = voicing(name, s.tuning); if (!v) return;
    const open = openPitches(s.tuning, s.instrument, s.tuningName);
    A.pluck(v.map((f, i) => (f < 0 ? null : open[i] + f)).filter(x => x != null));
  }
  function paint() {
    head.innerHTML = '';
    head.append(h('b', { class: 'big-q' }, `${prettyChord(pair[0])} ⇄ ${prettyChord(pair[1])}`),
      h('div', { class: 'change-stats' },
        h('span', { class: 'cs-count' }, String(count)), h('span', {}, running ? `changes · ${left}s left` : 'changes'),
        h('span', { class: 'cs-best' }, best() ? `🏆 best ${best()}` : `goal ${CHANGE_TARGET[level('changes')]}`)));
  }
  function start() {
    stop(true); count = 0; left = 60; running = true; big.disabled = false;
    actions.innerHTML = ''; actions.append(btn('Stop', () => stop(), { cls: 'ghost' }));
    let last = Date.now();
    timer = setInterval(() => { const n = Date.now(); left = Math.max(0, left - Math.round((n - last) / 1000)); last = n; paint(); if (left <= 0) finish(); }, 1000);
    paint();
  }
  function finish() {
    stop(true);
    const L = level('changes'), goal = CHANGE_TARGET[L], b = best();
    LS.record('changes', L, key(), count >= goal, count >= goal ? 1 : 0);
    if (count > b) { const all = { ...S.pref('learn.changebest', {}) }; all[key()] = count; S.setPref('learn.changebest', all); saveBest('changes', `${count} changes ${prettyChord(pair[0])}⇄${prettyChord(pair[1])}`, (cur) => parseInt(cur, 10) < count); }
    if (count > b && b) { emojiRain(); toast(`🎉 New best: ${count} (was ${b})`); } else if (count >= goal) { A.chime(); toast(`💪 ${count} changes — goal reached!`); } else toast(`${count} changes — goal is ${goal}. Keep at it!`);
    paint();
    actions.innerHTML = ''; actions.append(btn('Again', start, { cls: 'primary big', icon: 'repeat' }), btn('Other pair', pick, { cls: 'ghost' }));
  }
  function stop(quiet) { clearInterval(timer); running = false; big.disabled = true; if (!quiet && pair) { paint(); actions.innerHTML = ''; actions.append(btn('Start 1-minute drill', start, { cls: 'primary big', icon: 'play' }), btn('Other pair', pick, { cls: 'ghost' })); } }
  pick();
  return () => clearInterval(timer);
}

// ---------- 7. rhythm: hear a strumming pattern and pick it, or tap along to it
// 8 slots per bar (eighth notes), 16 on Hard; D = down strum, U = up strum, - = nothing
const RHYTHMS = {
  beg: ['D-D-D-D-', 'D-D-D-DU', 'DUDUDUDU', 'D---D---', 'D-DUD-DU', 'D-D-DUDU'],
  int: ['D-DU-UDU', 'D-DU-UD-', 'D--UD-DU', 'DU-UDU-U', 'D-D-UDUD', '-UDU-UDU', 'D--U-UDU'],
  hard: ['D-D-DUDUD-D-DUDU', 'D--UD--UD-DUD-DU', 'DUDU-UDUD-DU-UDU', 'D-DUDUDUD-DUDUDU', 'D--UD-DU-UDUD--U', 'DUD-DUD-DUD-DUDU'],
};
function rhythmQuiz(body) {
  let mode = S.pref('learn.rhythmmode', 'hear');
  let pat = null, answered = false, right_ = 0, total = 0, streak = 0, playing = 0;
  let nextT = 0; const later = (ms) => { clearTimeout(nextT); nextT = setTimeout(next, ms); };
  const controls = h('div', { class: 'learn-controls' });
  const prompt = h('div', { class: 'learn-prompt' });
  const score = h('div', { class: 'learn-score' });
  const stage = h('div', { class: 'rhythm-stage' });
  body.append(levelBar('rhythm', () => next()), controls, prompt, score, stage);
  const bpm = () => (level('rhythm') === 'hard' ? 76 : 88);
  const arrows = (p) => h('div', { class: 'rh-pattern' + (p.length > 8 ? ' sixteen' : '') }, [...p].map((c, i) => h('span', { class: 'rh-slot' + (c === 'D' ? ' d' : c === 'U' ? ' u' : '') + ((p.length > 8 ? i % 4 : i % 2) === 0 ? ' beat' : '') }, c === 'D' ? '↓' : c === 'U' ? '↑' : '·')));
  const counts = (p) => h('div', { class: 'rh-counts' + (p.length > 8 ? ' sixteen' : '') }, [...p].map((_, i) => h('span', {}, p.length > 8 ? (['1', 'e', '&', 'a'][i % 4] === '1' ? String(i / 4 + 1) : ['1', 'e', '&', 'a'][i % 4]) : (i % 2 ? '&' : String(i / 2 + 1)))));
  function paintControls() {
    controls.innerHTML = '';
    const seg = (v, l) => h('button', { type: 'button', class: 'seg-btn' + (mode === v ? ' on' : ''), onclick: () => { mode = v; S.setPref('learn.rhythmmode', v); paintControls(); next(); } }, l);
    controls.append(h('div', { class: 'segmented' }, seg('hear', '👂 Hear & pick'), seg('tap', '👆 Tap along')));
  }
  const paintScore = () => { score.textContent = total ? `✅ ${right_} of ${total}   ·   🔥 streak ${streak}` : ''; };
  // play a pattern: one bar of clicks, then the pattern twice; returns the start time (ms) of the pattern
  function playPattern(p, withClicks = true) {
    clearTimeout(playing);
    const slots = p.length, slotMs = 60000 / bpm() / (slots / 4), t0 = performance.now() + (withClicks ? 4 * 60000 / bpm() : 0) + 80;
    const tones = [];
    if (withClicks) for (let k = 0; k < 4; k++) tones.push([k * 60000 / bpm(), () => A.click(k === 0)]);
    const chord = [40, 47, 52, 56, 59, 64]; // an open E chord
    for (let rep = 0; rep < 2; rep++) [...p].forEach((c, i) => {
      const at = (withClicks ? 4 * 60000 / bpm() : 0) + (rep * slots + i) * slotMs;
      if (c === 'D') tones.push([at, () => A.pluck(chord, 0.012)]);
      if (c === 'U') tones.push([at, () => A.pluck(chord.slice(2).reverse(), 0.01)]);
    });
    const start = performance.now();
    let k = 0; tones.sort((a, b) => a[0] - b[0]);
    const run = () => { const now = performance.now() - start; while (k < tones.length && tones[k][0] <= now + 5) tones[k++][1](); if (k < tones.length) playing = setTimeout(run, 8); };
    run();
    return { t0: start + (withClicks ? 4 * 60000 / bpm() : 0), slotMs };
  }
  function next() {
    answered = false; clearTimeout(playing); clearTimeout(nextT);
    const L = level('rhythm'), list = RHYTHMS[L];
    pat = LS.pickSmart('rhythm', list, pat ? [pat] : []);
    stage.innerHTML = '';
    if (mode === 'hear') {
      prompt.innerHTML = ''; prompt.append(h('b', { class: 'big-q' }, '👂 Which strumming pattern is this?'), h('div', { class: 'hint' }, `One bar of clicks, then the pattern twice · ${bpm()} BPM`));
      const opts = shuffle([pat, ...shuffle(list.filter(x => x !== pat)).slice(0, 3)]);
      const grid = h('div', { class: 'rh-choices' }, opts.map(o => h('button', { type: 'button', class: 'choice rh-choice', onclick: (e) => {
        if (answered) return; answered = true; total++;
        const ok = o === pat;
        LS.record('rhythm', L, pat, ok, ok ? streak + 1 : 0);
        e.currentTarget.classList.add(ok ? 'right' : 'wrong');
        grid.querySelectorAll('.rh-choice').forEach(c => { if (c.dataset.p === pat) c.classList.add('right'); });
        if (ok) { right_++; streak++; right(e.currentTarget, streak % 5 === 0); saveBest('rhythm', `${streak} in a row (${LEVEL_NAME[L].slice(3)})`, (cur) => parseInt(cur, 10) < streak); } else { streak = 0; wrong(e.currentTarget); }
        paintScore(); later(ok ? 1500 : 3200);
      }, 'data-p': o }, arrows(o))));
      stage.append(grid, h('div', { class: 'row center' }, btn('Play it again', () => playPattern(pat), { icon: 'play' }), btn('Skip', next, { cls: 'ghost' })));
      setTimeout(() => playPattern(pat), 400);
    } else {
      prompt.innerHTML = ''; prompt.append(h('b', { class: 'big-q' }, '👆 Tap along'), h('div', { class: 'hint' }, 'Listen to the clicks, then tap the big pad on every strum (↓ and ↑) — twice through'));
      const pad = h('button', { type: 'button', class: 'tap-pad', disabled: true }, 'Tap here');
      const res = h('div', { class: 'tap-result' });
      stage.append(arrows(pat), counts(pat), pad, res, h('div', { class: 'row center' }, btn('Start', go, { cls: 'primary big', icon: 'play' }), btn('Next pattern', next, { cls: 'ghost' })));
      function go() {
        const { t0, slotMs } = playPattern(pat);
        const expect = []; for (let rep = 0; rep < 2; rep++) [...pat].forEach((c, i) => { if (c !== '-') expect.push(t0 + (rep * pat.length + i) * slotMs); });
        const taps = []; pad.disabled = false; res.textContent = 'Get ready…';
        pad.onpointerdown = (e) => { e.preventDefault(); taps.push(performance.now()); pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit'); };
        const endAt = expect[expect.length - 1] + 600 - performance.now();
        setTimeout(() => { res.textContent = 'Go!'; }, Math.max(0, t0 - performance.now() - 200));
        setTimeout(() => {
          pad.disabled = true; pad.onpointerdown = null;
          const win = Math.min(140, slotMs * 0.45); let hits = 0, off = 0; const used = new Set();
          for (const t of expect) { let bi = -1, bd = 1e9; taps.forEach((x, i) => { const d = Math.abs(x - t); if (!used.has(i) && d < bd) { bd = d; bi = i; } }); if (bi >= 0 && bd <= win) { hits++; used.add(bi); off += bd; } }
          const extra = taps.length - used.size, pctv = Math.max(0, Math.round((hits - extra * 0.5) / expect.length * 100));
          const ok = pctv >= 80; total++; if (ok) { right_++; streak++; } else streak = 0;
          LS.record('rhythm', level('rhythm'), pat, ok, ok ? streak : 0);
          res.innerHTML = ''; res.append(h('b', {}, `${pctv}%`), h('span', {}, ` · ${hits}/${expect.length} on time${hits ? ` · avg ${Math.round(off / hits)} ms off` : ''}${extra > 0 ? ` · ${extra} extra` : ''}`));
          if (ok) right(res, pctv >= 95); else wrong(res);
          paintScore();
        }, endAt);
      }
    }
  }
  paintControls(); next();
  return () => { clearTimeout(playing); clearTimeout(nextT); };
}

// ---------- 8. chords by ear: hear a chord, name its kind
const QUALITIES = {
  maj: ['Major', [0, 4, 7]], min: ['Minor', [0, 3, 7]], dom7: ['7 (dominant)', [0, 4, 7, 10]], maj7: ['Major 7', [0, 4, 7, 11]], m7: ['Minor 7', [0, 3, 7, 10]],
  sus2: ['Sus2', [0, 2, 7]], sus4: ['Sus4', [0, 5, 7]], dim: ['Diminished', [0, 3, 6]], aug: ['Augmented', [0, 4, 8]],
};
const QUAL_LEVELS = { beg: ['maj', 'min'], int: ['maj', 'min', 'dom7', 'maj7', 'm7'], hard: ['maj', 'min', 'dom7', 'maj7', 'm7', 'sus2', 'sus4', 'dim', 'aug'] };
function chordEarQuiz(body) {
  let q = null, root = 48, answered = false, right_ = 0, total = 0, streak = 0; let nextT = 0;
  const prompt = h('div', { class: 'learn-prompt' }), score = h('div', { class: 'learn-score' }), stage = h('div', {});
  body.append(levelBar('chordear', () => next()), prompt, score, stage);
  const sound = (arp) => { const ms = QUALITIES[q][1].map(i => root + i); if (arp) ms.forEach((m, k) => setTimeout(() => A.preview([m]), k * 260)); else A.preview(ms); };
  function next() {
    answered = false;
    const L = level('chordear'), list = QUAL_LEVELS[L];
    q = LS.pickSmart('chordear', list, q ? [q] : []); root = 45 + Math.floor(Math.random() * 12);
    prompt.innerHTML = ''; prompt.append(h('b', { class: 'big-q' }, '👂 What kind of chord is this?'), h('div', { class: 'hint' }, L === 'beg' ? 'Major sounds bright and happy; minor sounds sad or serious.' : 'Tip: play it slowly (one note at a time) to hear the inside of the chord.'));
    const grid = h('div', { class: 'choice-grid' }, list.map(k => h('button', { type: 'button', class: 'choice', onclick: (e) => {
      if (answered) return; answered = true; total++;
      const ok = k === q;
      LS.record('chordear', L, q, ok, ok ? streak + 1 : 0);
      e.currentTarget.classList.add(ok ? 'right' : 'wrong');
      grid.querySelectorAll('.choice').forEach(c => { if (c.textContent === QUALITIES[q][0]) c.classList.add('right'); });
      if (ok) { right_++; streak++; right(e.currentTarget, streak % 5 === 0); saveBest('chordear', `${streak} in a row (${LEVEL_NAME[L].slice(3)})`, (cur) => parseInt(cur, 10) < streak); } else { streak = 0; wrong(e.currentTarget); setTimeout(() => sound(false), 900); }
      score.textContent = `✅ ${right_} of ${total}   ·   🔥 streak ${streak}`;
      clearTimeout(nextT); nextT = setTimeout(next, ok ? 1400 : 3000);
    } }, QUALITIES[k][0])));
    stage.innerHTML = '';
    stage.append(grid, h('div', { class: 'row center' }, btn('Play again', () => sound(false), { icon: 'play' }), btn('One note at a time', () => sound(true), { cls: 'ghost' }), btn('Skip', next, { cls: 'ghost' })));
    setTimeout(() => sound(false), 350);
  }
  next();
  return () => clearTimeout(nextT);
}

// ---------- 9. vocal warm-up before a set
const VOICES = { low: ['Low voice', 45, 'bass / baritone'], mid: ['Middle', 48, 'tenor / alto'], high: ['High voice', 55, 'soprano'] };
const WARMUP = [
  { t: 'Breathe', s: 60, how: 'Stand tall, shoulders loose. Breathe in through your nose for 4, hold for 4, out slowly on a “sss” for 8. Feel your belly and ribs move, not your shoulders.' },
  { t: 'Lip trills & hums', s: 60, how: 'Buzz your lips like a motorboat (or hum with lips closed) on an easy pitch. Slide it up and down a little. It warms up without strain.' },
  { t: 'Sirens', s: 45, how: 'On “ng” (as in sing) or “woo”, slide from your lowest comfortable note to the top and back, like a siren. Keep it light — no pushing.' },
  { t: '5-note scales', s: 0, notes: [0, 2, 4, 5, 7, 5, 4, 2, 0], vowel: '“mah” or “nee”', how: 'Sing along with each pattern on {v}. Each round moves up a half step — stop when it gets tight, then come back down.' },
  { t: 'Arpeggios', s: 0, notes: [0, 4, 7, 12, 7, 4, 0], vowel: '“ah” or “oh”', how: 'Sing 1-3-5-8-5-3-1 with each pattern on {v}, keeping the top note relaxed and open.' },
  { t: 'Cool down', s: 45, how: 'Gentle hums sliding down. Sip some water. You’re ready — have a great set! 🎤' },
];
function warmupQuiz(body) {
  let step = 0, left = 0, timer = 0, round = 0, playTimer = 0;
  const voiceRow = h('div', { class: 'learn-controls' });
  const card = h('div', { class: 'card warm-card' });
  body.append(voiceRow, card);
  const voice = () => S.pref('learn.voice', 'mid');
  function paintVoice() {
    voiceRow.innerHTML = '';
    voiceRow.append(h('div', { class: 'segmented' }, Object.entries(VOICES).map(([k, [l, , who]]) => h('button', { type: 'button', title: who, class: 'seg-btn' + (voice() === k ? ' on' : ''), onclick: () => { S.setPref('learn.voice', k); round = 0; paintVoice(); paint(); } }, l))));
  }
  function playRound() {
    const st = WARMUP[step]; clearTimeout(playTimer);
    const base = VOICES[voice()][1] + round, ms = 60000 / 96;
    A.preview([base, base + 4, base + 7]); // the key chord first
    st.notes.forEach((n, k) => { playTimer = setTimeout(() => A.preview([base + n]), (k + 1.5) * ms); });
  }
  function paint() {
    clearInterval(timer);
    const st = WARMUP[step];
    card.innerHTML = '';
    card.append(h('div', { class: 'warm-steps' }, WARMUP.map((w, i) => h('span', { class: 'ws' + (i === step ? ' on' : i < step ? ' done' : '') }, i + 1))),
      h('h2', { class: 'warm-title' }, `${step + 1}. ${st.t}`), h('p', { class: 'warm-how' }, st.how.replace('{v}', st.vowel || '')));
    if (st.notes) {
      const label = h('div', { class: 'warm-round' }, `Round ${round + 1} · starts on ${pretty(noteOf(VOICES[voice()][1] + round))}${Math.floor((VOICES[voice()][1] + round) / 12) - 1}`);
      card.append(label, h('div', { class: 'row center' },
        btn('Play this round', playRound, { cls: 'primary big', icon: 'play' }),
        btn('Up a half step', () => { round = Math.min(12, round + 1); paint(); playRound(); }, { icon: 'up' }),
        btn('Down', () => { round = Math.max(-5, round - 1); paint(); playRound(); }, { cls: 'ghost', icon: 'down' })));
    } else {
      left = st.s;
      const clock = h('div', { class: 'warm-clock' }, fmtTime(left));
      card.append(clock);
      timer = setInterval(() => { left--; clock.textContent = fmtTime(Math.max(0, left)); if (left <= 0) { clearInterval(timer); A.chime(); clock.textContent = '✓ Done'; } }, 1000);
    }
    card.append(h('div', { class: 'row warm-nav' },
      step > 0 ? btn('Back', () => { step--; round = 0; paint(); }, { cls: 'ghost', icon: 'back' }) : h('span', {}),
      step < WARMUP.length - 1 ? btn('Next step', () => { step++; round = 0; paint(); }, { cls: 'primary', icon: 'next' }) : btn('Finish', () => { LS.record('warmup', level('warmup'), 'routine', true, 0); emojiRain(); toast('🎤 Warmed up — go get ’em!'); step = 0; paint(); }, { cls: 'primary', icon: 'check' })));
  }
  paintVoice(); paint();
  return () => { clearInterval(timer); clearTimeout(playTimer); };
}
