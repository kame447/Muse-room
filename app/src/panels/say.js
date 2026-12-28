// Museの吹き出し。部屋と同じ光で焼いた絵を、ことばの長さに合わせてつなぎ、いつもMuseのいる所へしっぽを向ける。
//   const voice = createSay(root, { kind, at: () => [x, y, 1あたりのpx] | null, area: () => ({ width, height, top, bottom }), base })
//   voice.say('うん、調べておくね', 秒)   voice.hush()
import parts from './say_parts.js';
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NG = '、。！？…ーっゃゅょぁぃぅぇぉッャュョァィゥェォ」』）';
const em = (c) => (/[ -~]/.test(c) ? .58 : 1), wide = (s) => [...s].reduce((n, c) => n + em(c), 0), kana = /[ぁ-ん]/;
// 読みやすい所で行を分ける。文の終わりを優先し、行の頭に小さい字や送りがなを置かず、長さをそろえる。max は全角の字の数
export function lines(text, max) {
  text = text.trim(); if (wide(text) <= max) return [text];
  const words = globalThis.Intl?.Segmenter ? [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(text)].map((s) => s.index) : [...text].map((_, i) => i);
  const cuts = [...new Set([...words, ...[...text.matchAll(/[、。！？　 ]/g)].map((m) => m.index + 1)])].filter((i) => i > 0 && i < text.length && !NG.includes(text[i])).sort((x, y) => x - y); cuts.push(text.length);
  const target = Math.min(max, wide(text) / Math.ceil(wide(text) / max) * 1.12), best = new Map([[0, { cost: 0, from: null }]]);
  for (const end of cuts) for (const [from, was] of [...best]) {
    if (from >= end) continue; const w = wide(text.slice(from, end).trim()); if (w > max) continue; const prev = text[end - 1], next = text[end];
    const cost = was.cost + (end === text.length ? 0 : (target - w) ** 2) + max + (end === text.length ? 0 : '。！？'.includes(prev) ? -max * 2 : '、　 '.includes(prev) ? -max : kana.test(next) && !'はがをにでともの'.includes(prev) ? max * 1.5 : 0);
    if (!best.has(end) || cost < best.get(end).cost) best.set(end, { cost, from });
  }
  if (!best.has(text.length)) return text.match(new RegExp(`.{1,${Math.floor(max)}}`, 'g'));
  const out = []; for (let i = text.length; i; i = best.get(i).from) out.unshift(text.slice(best.get(i).from, i).trim()); return out;
}

const SIZE = 17, ROW = 27, FONT = `700 ${SIZE}px "Zen Maru Gothic", "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif`;
const here = new URL('./', import.meta.url).href;

export function createSay(root, { kind = 'glass', at, area, base = here, load } = {}) {
  const el = document.createElement('div'); el.className = 'say'; el.setAttribute('role', 'status'); el.hidden = true; el.innerHTML = '<div class="bub"><canvas></canvas><p></p></div>'; root.append(el);
  const bub = el.firstChild, canvas = bub.querySelector('canvas'), words = bub.querySelector('p'), ctx = canvas.getContext('2d'), pics = {}, pic = (n) => (pics[n] ??= load ? load(`say_${n}`) : Object.assign(new Image(), { src: `${base}say_${n}.webp`, decoding: 'async' }));
  const warm = (k) => { for (const n of ['body', 'tail_l', 'tail_r', 'up_l', 'up_r', ...Object.keys(parts[k].ornaments)]) pic(`${k}_${n}`); }; warm(kind);
  let now = null, timer = 0, queue = [], spot = null, last = 0;
  const measure = (row) => { ctx.setTransform?.(1, 0, 0, 1, 0, 0); ctx.font = FONT; return ctx.measureText?.(row)?.width || wide(row) * SIZE; };

  function build(rows) {
    const k = parts[kind], { q, tile } = k, inner = Math.max(...rows.map(measure)), run = Math.max(3, Math.ceil((inner + 2 * k.pad - 2 * q) / tile)), rise = Math.max(0, Math.round((rows.length * ROW + 36 - 2 * q) / tile));
    now = { k, kind, rows, run, rise, w: 2 * q + run * tile, h: 2 * q + rise * tile, tail: -1, side: 0, under: false };
    el.className = `say ${kind}`; words.innerHTML = rows.map((r) => `<span>${esc(r)}</span>`).join('');
    bub.querySelectorAll('.orn').forEach((o) => o.remove()); let i = 0;
    for (const [n, o] of Object.entries(k.ornaments)) { const b = document.createElement('i'), left = (o.corner[1] === 'l' ? 0 : now.w) + o.dx - o.r, top = (o.corner[0] === 't' ? 0 : now.h) - o.dy - o.r; b.className = `orn ${n}`; b.style.cssText = `left:${left}px;top:${top}px;width:${2 * o.r}px;height:${2 * o.r}px;--n:${i++};background-image:url("${pic(`${kind}_${n}`).src}")`; o.behind ? bub.prepend(b) : canvas.after(b); if (n === 'crown') now.crown = [b, top, now.h + o.dy - o.r - o.r * 1.12]; }
    bub.style.width = `${now.w}px`; bub.style.height = `${now.h}px`;
  }
  // 角はそのまま、辺と中は一目ずつくり返す。しっぽは下の辺の一部と入れ替える
  function draw() {
    const { k, kind: n, run, rise, w, h, tail, side, under } = now, { q, margin: M, tile: t, drop: L } = k, D = Math.max(2, Math.min(3, globalThis.devicePixelRatio || 1)), S = 3, c = q + M, W = w + 2 * M, H = h + 2 * M + L, up = under ? L : 0, body = pic(`${n}_body`), end = pic(`${n}_${under ? 'up' : 'tail'}_${side < 0 ? 'l' : 'r'}`);
    if (!(body.naturalWidth && end.naturalWidth)) { now.tail = -1; return; }
    canvas.width = W * D; canvas.height = H * D; canvas.style.cssText = `left:${-M}px;top:${-M - up}px;width:${W}px;height:${H}px`; ctx.setTransform(D, 0, 0, D, 0, 0); ctx.clearRect(0, 0, W, H);
    const cols = [[0, 0, c], ...Array.from({ length: run }, (_, i) => [c, c + i * t, t]), [c + t, c + run * t, c]], rows = [[0, 0, c], ...Array.from({ length: rise }, (_, i) => [c, c + i * t, t]), [c + t, c + rise * t, c]];
    for (const [sy, dy, sh] of rows) cols.forEach(([sx, dx, sw], i) => { if (dy === (under ? 0 : c + rise * t) && i > tail && i <= tail + 3) return; ctx.drawImage(body, sx * S, sy * S, sw * S, sh * S, dx, dy + up, sw, sh); });
    ctx.drawImage(end, 0, 0, k.tail.w * S, k.tail.h * S, c + tail * t, under ? 0 : c + rise * t, k.tail.w, k.tail.h);
    if (now.crown) { now.crown[0].style.top = `${now.crown[under ? 2 : 1]}px`; now.crown[0].style.scale = under ? '1 -1' : ''; }
  }
  /** Which half she is in. In the middle, where she mostly is, the bubble stays on its side: a tremble must not throw it to and fro. */
  const half = (off) => (now.half = now.half === undefined || Math.abs(off) > 36 ? off < 0 : now.half);
  function place(dt = 0) {
    if (!now) return; const p = at(), a = area(), { w, h, run, k } = now, { q, tile: t, drop: L } = k; el.classList.toggle('lost', !p); if (!p) return;
    const [mx, my, unit = 0] = p, above = my - h - L - 5 - a.top - k.head, below = a.height - a.bottom - 12 - (my + .95 * unit + L + h), under = (now.under ? above < 16 : above < 0) && below > above, x = Math.max(14, Math.min(a.width - 14, mx)), lo = k.side[0], hi = Math.max(lo, a.width - k.side[1] - w), wish = Math.max(lo, Math.min(hi, x - w * (half(x - a.width / 2) ? .36 : .64)));
    let best = null; for (let i = 0; i <= run - 3; i++) for (const side of [-1, 1]) { const tip = q + i * t + 27 + side * 17, left = Math.max(lo, Math.min(hi, x - tip)), cost = Math.abs(left + tip - x) * 4 + Math.abs(left - wish) + (i === now.tail && side === now.side ? -14 : 0); if (!best || cost < best.cost) best = { cost, i, side, left, tip }; }
    const goal = [best.left, under ? Math.max(a.top + L, my + .95 * unit + L) : Math.max(a.top + k.head, Math.min(a.height - a.bottom - h - L, my - h - L - 5))]; const s = spot && dt ? 1 - Math.exp(-16 * dt) : 1; spot = spot ? goal.map((g, i) => spot[i] + (g - spot[i]) * s) : goal;
    if (best.i !== now.tail || best.side !== now.side || under !== now.under) { if (under !== now.under) spot = goal; Object.assign(now, { tail: best.i, side: best.side, under }); draw(); }
    bub.style.left = `${spot[0].toFixed(1)}px`; bub.style.top = `${spot[1].toFixed(1)}px`; bub.style.transformOrigin = `${best.tip}px ${under ? -L : h + L}px`;
  }
  const tick = (ms) => { if (!now) return; const dt = Math.min(.05, (ms - last) / 1000); last = ms; place(dt); requestAnimationFrame(tick); };
  function show(rows, seconds) { const was = now; build(rows); if (!was) spot = null; now.tail = -1; place(); el.hidden = false; void el.offsetWidth; el.classList.add('in'); if (!was) { last = globalThis.performance?.now?.() ?? 0; requestAnimationFrame(tick); } clearTimeout(timer); timer = setTimeout(next, seconds * 1000); }
  const next = () => { const page = queue.shift(); page ? show(page.rows, page.seconds) : api.hush(); };
  const api = {
    get kind() { return kind; }, set kind(v) { if (parts[v]) { kind = v; warm(v); } }, get text() { return now ? now.rows.join('') : ''; }, get box() { return now && spot ? { left: spot[0], top: spot[1], width: now.w, height: now.h } : null; }, place,
    // 秒を渡さなければ、字の数から読むのに要る時間を決める。3行を超える返事は、文の切れ目で分けて順に出す
    say(text, seconds) {
      text = String(text ?? ''); if (!text.trim()) return api.hush();
      const max = Math.min(12, (area().width - parts[kind].side[0] - parts[kind].side[1] - 2 * parts[kind].pad) / SIZE), read = (rows) => 1.7 + rows.join('').length * .13, pages = []; let page = [];
      for (const part of text.match(/[^。！？\n]*[。！？\n]*/g).filter((s) => s.trim())) { const rows = lines(part, max); if (page.length && page.length + rows.length > 3) { pages.push(page); page = []; } page.push(...rows); while (page.length > 3) { pages.push(page.slice(0, 3)); page = page.slice(3); } }
      if (page.length) pages.push(page); const joined = pages.length === 1 ? [lines(text.trim(), max)] : pages; queue = (joined[0].length <= 3 ? joined : pages).map((rows) => ({ rows, seconds: seconds ? Math.max(1.4, seconds * rows.join('').length / text.length) : read(rows) })); el.setAttribute('aria-label', text); next();
    },
    hush() { clearTimeout(timer); queue = []; if (!now) return; el.classList.remove('in'); el.classList.add('out'); const mine = now; timer = setTimeout(() => { if (now === mine) { now = null; el.hidden = true; } }, 420); },
  };
  return api;
}
