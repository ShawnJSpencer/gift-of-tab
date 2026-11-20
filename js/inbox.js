// Song inbox: songs Claude makes for you are published in songs/inbox.json with the app.
// The home screen offers any you don't have yet — nothing is added until you tap Add.
// Adding or saying "No thanks" is remembered in the synced data, so the other device won't ask again.
import { h, btn, toast } from './ui.js';
import * as S from './store.js';

let cache = null;
async function load() {
  if (cache) return cache;
  try {
    const r = await fetch('songs/inbox.json', { cache: 'no-cache' });
    cache = r.ok ? ((await r.json()).songs || []) : [];
  } catch { cache = []; }
  return cache;
}
const same = (a, b) => (a.title || '').trim().toLowerCase() === (b.title || '').trim().toLowerCase() && (a.artist || '').trim().toLowerCase() === (b.artist || '').trim().toLowerCase() && (a.kind || '') === (b.kind || '');
const waiting = (list) => list.filter(s => s && s.id && !S.db.songs[s.id] && !(S.db.deleted || {})[s.id] && !(S.db.settings.inboxSeen || {})[s.id]
  && !S.songs().some(x => same(x, s))); // already brought in some other way

// A slot for the home screen; fills itself in once the inbox has loaded.
export function inboxSlot(nav, rerender) {
  const slot = h('div', { class: 'inbox-slot' });
  load().then(list => {
    const todo = waiting(list);
    if (!todo.length || !slot.isConnected) return;
    slot.append(h('div', { class: 'card inbox-card' },
      h('div', { class: 'hero-kicker' }, todo.length === 1 ? '🎁 A new song is ready for you' : `🎁 ${todo.length} new songs are ready for you`),
      todo.map(s => h('div', { class: 'inbox-row' },
        h('span', { class: 'inbox-emoji' }, s.kind === 'score' ? '🎼' : s.instrument === 'ukulele' ? '🪕' : '🎸'),
        h('div', { class: 'inbox-main' }, h('b', {}, s.title), h('span', {}, [s.artist, s.inboxNote].filter(Boolean).join(' · '))),
        h('div', { class: 'inbox-btns' },
          btn('No thanks', () => { seen(s.id); rerender(); }, { cls: 'ghost' }),
          btn('Add', () => {
            const copy = JSON.parse(JSON.stringify(s)); delete copy.inboxNote;
            copy.created = copy.updated = Date.now();
            S.putSong(copy); seen(s.id);
            toast(`🎉 “${s.title}” added to your library`);
            nav('#/song/' + copy.id);
          }, { cls: 'primary', icon: 'plus' }))))));
  });
  return slot;
}
function seen(id) { S.setSetting('inboxSeen', { ...(S.db.settings.inboxSeen || {}), [id]: Date.now() }); }
