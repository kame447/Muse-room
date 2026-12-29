// 部屋ができるまで: その時刻の絵か、前に見た最後の絵を出しておく。index.html から、ふつうの <script> で読む。
{ // a picture of the room at this time of day stands there until the room itself is ready
  const at = new URLSearchParams(location.search).get('at'), d = at ? new Date(at) : new Date(), h = d.getHours() + d.getMinutes() / 60, name = h < 5.2 ? 'night' : h < 7 ? 'dawn' : h < 16.4 ? 'day' : h < 18.2 ? 'evening' : h < 19.3 ? 'dusk' : 'night';
  const el = document.getElementById('loading'); el.style.setProperty('--dusk', ({"dawn": "#eadbcf", "day": "#faf4ea", "evening": "#e4ccc1", "dusk": "#9a8eb2", "night": "#435177"})[name]); const [dim, shade] = ({ night: ['brightness(.62) saturate(1.15)', 'rgb(50 64 112 / .6)'], dusk: ['brightness(.8)', 'rgb(116 92 140 / .42)'], evening: ['none', 'rgb(226 170 140 / .16)'] })[name] ?? ['none', 'transparent']; el.style.setProperty('--dim', dim); el.style.setProperty('--shade', shade);
  // whoever was here before sees the last scene again at once (src/stay.js keeps it), if the light and the shape of the screen are still the same
  let last = null; try { const s = JSON.parse(localStorage.getItem('muse.stay') ?? 'null'), [w, h] = s?.shape ?? [1, 1]; if (s?.light === name && Math.abs(Math.log(w / h * innerHeight / innerWidth)) < 0.04) last = localStorage.getItem('muse.last'); } catch {}
  const show = (src, more = '') => { el.querySelector('img')?.remove(); el.prepend(Object.assign(new Image(), { className: 'still' + more, alt: '', src, fetchPriority: 'high' })); }, still = (window.MUSE_ROOM?.files ?? '') + 'poster/poster_' + name + '.webp', usual = () => show(still); window.MUSE_STILL = still;
  if (last?.startsWith('data:image/')) { el.classList.add('again'); show(last, ' last'); el.firstChild.onerror = e => { e.target.remove(); usual(); }; } else usual();
  // If Muse's own computer leaves a picture of the room as it is now and what she is doing (see はじめに.md, "Museのパソコンから"), that comes first. Without an address nothing is looked for.
  const where = document.querySelector('meta[name="muse-now"]')?.content;
  window.MUSE_NOW = !where ? null : fetch(where, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(n => {
    if (n?.v !== 1 || !(Date.now() - n.at < (n.minutes ?? 20) * 6e4)) return null;
    if (n.picture && n.light === name && (!n.shape || Math.abs(Math.log(n.shape[0] / n.shape[1] * innerHeight / innerWidth)) < 0.04)) show(new URL(n.picture, new URL(where, location.href)).href, ' last');
    return n;
  }).catch(() => null);
}
