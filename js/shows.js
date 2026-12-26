// Shows & crowd: every live set you play (Start set on a playlist) is kept as a show with the
// crowd's 1–5 reaction to each song. This page turns those ratings into "which songs land".
import { h, icon, btn, sheet, toast, confirmBox, field } from './ui.js';
import * as S from './store.js';
import { FACES, FACE_WORDS, ratingRow, fmtLen } from './stagekit.js';

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const face = (v) => FACES[Math.max(0, Math.min(4, Math.round(v) - 1))];

// gather every rating: per song (across shows), with set position
function analyse() {
  const shows = S.shows();
  const songs = {}; // id -> { id, title, artist, ratings: [{ v, date, pos, of, show }] }
  const byPos = { opener: [], early: [], middle: [], late: [], closer: [] };
  for (const sh of shows) {
    const list = sh.songs || [];
    list.forEach((sg, i) => {
      const v = sh.ratings && sh.ratings[sg.id]; if (!v) return;
      const live = S.getSong(sg.id);
      const e = (songs[sg.id] ||= { id: sg.id, title: live ? live.title : sg.title, artist: live ? live.artist : sg.artist, ratings: [] });
      e.ratings.push({ v, date: sh.date, pos: i, of: list.length, show: sh });
      const n = list.length, slot = i === 0 ? 'opener' : i === n - 1 ? 'closer' : i / (n - 1) < 0.34 ? 'early' : i / (n - 1) < 0.67 ? 'middle' : 'late';
      byPos[slot].push(v);
    });
  }
  const rows = Object.values(songs).map(s => {
    const vs = s.ratings.sort((a, b) => a.date - b.date).map(r => r.v);
    const recent = vs.slice(-3), older = vs.slice(0, -3);
    return { ...s, avg: avg(vs), n: vs.length, best: Math.max(...vs), worst: Math.min(...vs), trend: older.length ? avg(recent) - avg(older) : null, fives: vs.filter(v => v === 5).length };
  });
  // rank by a Bayesian-style average so one 5 doesn't beat a song that's been great 6 times
  const all = rows.flatMap(r => r.ratings.map(x => x.v)), mean = all.length ? avg(all) : 3, k = 2;
  for (const r of rows) r.score = (r.avg * r.n + mean * k) / (r.n + k);
  rows.sort((a, b) => b.score - a.score || b.n - a.n);
  return { shows, rows, byPos, mean, total: all.length };
}

export function showsScreen(root, nav) {
  const page = h('div', { class: 'page shows-page' });
  root.append(page);
  window.setTopColor('#EEF5F1');
  function render() {
    page.innerHTML = '';
    page.append(h('header', { class: 'page-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Menu', onclick: () => window.openDrawer() }, icon('menu')),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Home', onclick: () => nav('#/') }, icon('home')),
      h('h1', {}, '🎉 Shows & crowd')));
    const A = analyse();
    if (!A.shows.length) {
      page.append(h('div', { class: 'card stats-empty' }, h('b', {}, 'No shows yet'),
        h('p', {}, 'Open a playlist and tap Start set. After each song you can rate the crowd 1–5 (😬 → 🔥), or rate them all at the end. Your crowd pleasers show up here.'),
        btn('Go to playlists', () => { S.setPref('home.tab', 'playlists'); nav('#/'); }, { cls: 'primary', icon: 'next' })));
      return;
    }
    // headline tiles
    const top = A.rows.filter(r => r.n >= 1)[0];
    page.append(h('div', { class: 'stat-tiles' },
      tile(String(A.shows.length), A.shows.length === 1 ? 'show played' : 'shows played'),
      tile(String(A.total), 'songs rated'),
      tile(A.total ? `${face(A.mean)} ${A.mean.toFixed(1)}` : '–', 'average crowd'),
      top ? tile(top.title, `top crowd pleaser · ${top.avg.toFixed(1)} avg`, 'wide') : null));

    if (A.rows.length) {
      // leaderboard
      const pleasers = A.rows.filter(r => r.avg >= 4.2 && r.n >= 2), swap = A.rows.filter(r => r.avg <= 2.5 && r.n >= 2);
      const card = h('div', { class: 'card crowd-board' }, h('div', { class: 'sc-title' }, 'Crowd leaderboard'),
        h('div', { class: 'hint' }, 'Ranked by average, weighted so songs rated more often count for more.'));
      A.rows.forEach((r, i) => {
        const tag = r.avg >= 4.2 && r.n >= 2 ? h('span', { class: 'cb-tag hot' }, '🔥 Crowd pleaser') : r.avg <= 2.5 && r.n >= 2 ? h('span', { class: 'cb-tag cold' }, '📉 Think about swapping') : r.n === 1 ? h('span', { class: 'cb-tag' }, 'only 1 rating') : null;
        const trend = r.trend == null ? null : Math.abs(r.trend) < 0.3 ? null : h('span', { class: 'cb-trend ' + (r.trend > 0 ? 'up' : 'down') }, r.trend > 0 ? `▲ getting better` : `▼ cooling off`);
        card.append(h('button', { type: 'button', class: 'cb-row', onclick: () => songDetail(r) },
          h('span', { class: 'cb-rank' }, String(i + 1)),
          h('div', { class: 'cb-main' }, h('b', {}, r.title || 'Untitled'), h('span', {}, [r.artist, `${r.n} show${r.n === 1 ? '' : 's'}`, r.fives ? `${r.fives}× 🔥` : null].filter(Boolean).join(' · ')), h('div', { class: 'cb-tags' }, tag, trend)),
          h('div', { class: 'cb-bar' }, h('i', { style: { width: (r.avg / 5 * 100) + '%' }, class: r.avg >= 4 ? 'good' : r.avg >= 3 ? 'ok' : 'low' })),
          h('span', { class: 'cb-avg' }, `${face(r.avg)} ${r.avg.toFixed(1)}`)));
      });
      page.append(card);
      // insights
      const tips = [];
      if (pleasers.length) tips.push(`🔥 Your crowd pleasers: ${pleasers.slice(0, 4).map(r => r.title).join(', ')}. Great picks to close a set, or to win a room back after a slower song.`);
      if (swap.length) tips.push(`📉 ${swap.slice(0, 3).map(r => r.title).join(', ')} ${swap.length === 1 ? 'hasn’t' : 'haven’t'} been landing. Try ${swap.length === 1 ? 'it' : 'them'} in a different spot, a new arrangement, or swap for something else.`);
      const pos = Object.entries(A.byPos).filter(([, v]) => v.length >= 2).map(([k, v]) => [k, avg(v), v.length]);
      if (pos.length >= 2) {
        const best = pos.reduce((a, b) => (b[1] > a[1] ? b : a)), worst = pos.reduce((a, b) => (b[1] < a[1] ? b : a));
        if (best[1] - worst[1] >= 0.4) tips.push(`🎯 Songs ${posName(best[0])} average ${best[1].toFixed(1)}, while ${posName(worst[0])} average ${worst[1].toFixed(1)}. ${worst[0] === 'middle' || worst[0] === 'late' ? 'A crowd pleaser in the middle can keep the energy up.' : 'Lead with a stronger song.'}`);
      }
      const rising = A.rows.filter(r => r.trend != null && r.trend >= 0.6).slice(0, 3);
      if (rising.length) tips.push(`📈 Getting better every show: ${rising.map(r => r.title).join(', ')}.`);
      if (tips.length) page.append(h('div', { class: 'card crowd-tips' }, h('div', { class: 'sc-title' }, 'What the crowd is telling you'), tips.map(t => h('p', {}, t))));
      // by set position
      if (pos.length) page.append(h('div', { class: 'card crowd-pos' }, h('div', { class: 'sc-title' }, 'By spot in the set'),
        h('div', { class: 'cp-grid' }, ['opener', 'early', 'middle', 'late', 'closer'].map(k => { const v = A.byPos[k]; return h('div', { class: 'cp-cell' }, h('b', {}, v.length ? `${face(avg(v))} ${avg(v).toFixed(1)}` : '–'), h('span', {}, POS_LABEL[k]), h('small', {}, `${v.length} rating${v.length === 1 ? '' : 's'}`)); }))));
    }
    // shows list
    const list = h('div', { class: 'card shows-list' }, h('div', { class: 'sc-title' }, 'Shows'));
    for (const sh of A.shows) {
      const vs = Object.values(sh.ratings || {});
      list.append(h('button', { type: 'button', class: 'show-row', onclick: () => showDetail(sh) },
        h('div', { class: 'cb-main' }, h('b', {}, sh.venue || sh.name || 'Show'), h('span', {}, [new Date(sh.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }), sh.venue ? sh.name : null, `${(sh.songs || []).length} songs`, sh.length ? fmtLen(sh.length) : null].filter(Boolean).join(' · '))),
        h('span', { class: 'cb-avg' }, vs.length ? `${face(avg(vs))} ${avg(vs).toFixed(1)}` : 'not rated'), icon('next')));
    }
    page.append(list);
  }

  function songDetail(r) {
    const body = h('div', { class: 'form' },
      h('p', { class: 'big-line' }, `${face(r.avg)} `, h('b', {}, r.avg.toFixed(1)), ` average over ${r.n} show${r.n === 1 ? '' : 's'} · best ${r.best} · lowest ${r.worst}`),
      h('div', { class: 'sum-list' }, r.ratings.slice().reverse().map(x => h('div', { class: 'sum-row' },
        h('span', {}, `${x.show.venue || x.show.name} · ${new Date(x.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`),
        h('small', {}, `song ${x.pos + 1} of ${x.of}`), h('b', {}, `${FACES[x.v - 1]} ${x.v}`)))),
      S.getSong(r.id) ? h('div', { class: 'row end' }, btn('Open song', () => { sh.close(); nav('#/song/' + r.id); }, { cls: 'primary', icon: 'next' })) : null);
    const sh = sheet(r.title || 'Song', body, { cls: 'small' });
  }

  function showDetail(show) {
    const venue = h('input', { type: 'text', value: show.venue || '', placeholder: 'Venue or event' });
    const body = h('div', { class: 'form' },
      field('Where', venue),
      h('div', { class: 'hint' }, `${new Date(show.date).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${show.length ? ' · ' + fmtLen(show.length) : ''}`),
      h('div', { class: 'sum-rates' }, (show.songs || []).map(sg => h('div', { class: 'sum-rate' }, h('span', {}, (S.getSong(sg.id) || sg).title),
        ratingRow((show.ratings || {})[sg.id], (v) => { show.ratings ||= {}; if (v) show.ratings[sg.id] = v; else delete show.ratings[sg.id]; S.touchShow(show); })))),
      h('div', { class: 'row end' },
        btn('Delete show', async () => { if (await confirmBox('Delete this show and its ratings?')) { S.deleteShow(show.id); sh.close(); render(); } }, { cls: 'ghost danger', icon: 'trash' }),
        btn('Done', () => { show.venue = venue.value.trim(); S.touchShow(show); sh.close(); render(); }, { cls: 'primary', icon: 'check' })));
    const sh = sheet(show.name || 'Show', body, { onClose: () => render() });
  }

  render();
  const off = S.onChange((k) => { if (k === 'sync' && !document.querySelector('.sheet-wrap')) render(); });
  return () => off();
}
const POS_LABEL = { opener: 'Opener', early: 'Early', middle: 'Middle', late: 'Late', closer: 'Closer' };
const posName = (k) => ({ opener: 'as the opener', early: 'early in the set', middle: 'in the middle', late: 'late in the set', closer: 'as the closer' })[k];
const tile = (big, small, cls = '') => h('div', { class: 'card stat-tile ' + cls }, h('b', {}, big), h('span', {}, small));
export { FACE_WORDS };
