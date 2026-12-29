// 部屋を、ほかのページの中で開く入口。index.html を置けない所（Museのスペースなど）で使う。index.html から開く時は、このファイルは動かない。
//   import { openRoom } from './room.js';                       // スペース用/ にある、1つにまとめた物
//   openRoom({ files: '/muse-room/', space: { call: (name, input) => api[name](input) } });
//   files … models/、poster/、src/panels/ の絵と字、muse-place.json を置いた所。space … 本物のMuseとのつなぎ（つなぎ方.md）。なければ見本で動く
// 画面いっぱいに出る。1つのページで開けるのは1回。ほかの画面とは、ページを読み直すリンクで行き来する。
const COVER = `<div id="loading" role="status"><div class="sea" aria-hidden="true"><b></b><u style="--x:12%;--s:7vmin;--t:7.5s;--d:-1s"></u><u style="--x:27%;--s:3.6vmin;--t:6.2s;--d:-3.4s"></u><u style="--x:43%;--s:5vmin;--t:8.4s;--d:-5.6s"></u><u style="--x:58%;--s:3vmin;--t:5.8s;--d:-.4s"></u><u style="--x:70%;--s:6.2vmin;--t:9s;--d:-2.6s"></u><u style="--x:86%;--s:4.2vmin;--t:6.8s;--d:-4.8s"></u><span class="tide"><s></s><q></q><s></s></span></div><p><i></i><span>Museの部屋をあけています</span></p></div>`;      // index.html と同じ
export const SHEETS = { '': ['space', 'cover'], 'panels/': ['fonts', 'fonts_more', 'say', 'panels'] };      // 部屋の見た目。この順に読む
let room = null;
export function openRoom({ files = '', space, styles = {} } = {}) { return (room ??= open(files, space, styles)); }
async function open(files, space, styles) {
  const at = new URL(files.replace(/\/*$/, '/').replace(/^\/$/, files ? '/' : './'), document.baseURI).href, box = document.createElement('div'), sheet = document.createElement('style');
  globalThis.MUSE_ROOM = { files: at }; if (space) globalThis.MUSE_SPACE = space;
  const read = async (dir, names) => styles[dir] ?? (await Promise.all(names.map(n => fetch(`${at}src/${dir}${n}.css`).then(r => r.text())))).join('\n');
  sheet.textContent = (await Promise.all(Object.entries(SHEETS).map(async ([dir, names]) => settle(await read(dir, names), `${at}src/${dir}`)))).join('\n'); document.head.append(sheet); inside(sheet.sheet.cssRules);
  box.id = 'muse-room'; box.innerHTML = `<div id="stage"></div>${COVER}`; document.body.append(box);
  // 書き終えてキーボードがしまわれた後に、ページがずれたまま残らないようにする
  box.addEventListener('focusout', () => setTimeout(() => { if (globalThis.scrollY && !box.contains(document.activeElement)) scrollTo(0, 0); }, 160));
  await import('./ahead.js'); await import('./cover.js'); await import('./early.js');      // 前から順に。index.html の読む順と同じ
  await (await import('./main.js')).opened;
  if (window.__error) throw new Error(window.__error); return window.MUSE;
}

// ---------------------------------------------------------------- まわりのページと、見た目を分ける
// 部屋の見た目は #muse-room の中だけで働き、まわりのページの見た目より強い。動きの名前と rem の大きさも、まわりのページと別にする
/** 絵と字の場所を files の場所へ、rem をpxへ、動きの名前を部屋だけの名前へ */
function settle(css, base) {
  const moves = new Set([...css.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1])), mine = s => s.replace(/[\w-]+/g, w => (moves.has(w) ? `muse-${w}` : w));
  return css.replace(/url\((['"]?)(?!data:|https?:|#)([^)'"]+)\1\)/g, (_, q, u) => `url(${base}${u})`).replace(/(\d*\.?\d+)rem\b/g, (_, n) => `${n * 16}px`)
    .replace(/@keyframes\s+[\w-]+/g, mine).replace(/animation(?:-name)?\s*:[^;}]+/g, mine);
}
function inside(rules) {
  for (const r of rules) {
    if (r.selectorText) { if (!/^(html|body|#muse-room)\b/.test(r.selectorText) || /^body\s*>/.test(r.selectorText)) r.selectorText = r.selectorText.split(/,(?![^()]*\))/).map(s => `#muse-room ${s.trim().replace(/^body\s*>\s*/, '> ')}`).join(', '); }
    else if (r.cssRules && !r.name) inside(r.cssRules);
  }
}
