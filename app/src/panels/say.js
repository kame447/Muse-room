// Museの吹き出し。部屋と同じ光で焼いた絵を、ことばの長さに合わせてつなぎ、いつもMuseのいる所へしっぽを向ける。
//   const voice = createSay(root, { kind, at: () => [x, y, 1あたりのpx] | null, area: () => ({ width, height, top, bottom }), base, rest })
//   voice.say('うん、調べておくね', 秒)   voice.think()   voice.hush()
// 長い返事は、見えている所に入る高さまで大きくなり、残りは指で上へ送って読む。場所は毎コマMuseにぴったり合わせ、
// ゆっくり動かすのは、しっぽや向きや大きさが変わった分だけ
import parts from './say_parts.js';
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NG = '、。！？…ーっゃゅょぁぃぅぇぉッャュョァィゥェォ」』）,.!?:;)]}%';
const em = (c) => (/[ -~]/.test(c) ? .58 : 1), wide = (s) => [...s].reduce((n, c) => n + em(c), 0), kana = /[ぁ-ん]/, JOIN = 'はがをにでともの';
// 切れ目のない長いことば（アドレスなど）は、行に入る所で切る
const chop = (s, max) => { const out = []; let row = '', n = 0; for (const c of s) { if (row && n + em(c) > max) { out.push(row); row = ''; n = 0; } row += c; n += em(c); } if (row) out.push(row); return out; };
// 読みやすい所で行を分ける。文の終わりを優先し、行の頭に小さい字や送りがなを置かず、長さをそろえる。max は全角の字の数
export function lines(text, max) {
  text = text.replace(/[ \t\n]+/g, ' ').trim(); if (wide(text) <= max) return [text];
  const words = globalThis.Intl?.Segmenter ? [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(text)].map((s) => s.index) : [...text].map((_, i) => i);
  const inside = [...text.matchAll(/[!-~]{13,}/g)].flatMap((m) => [...m[0].matchAll(/[/?&=_.-]/g)].map((x) => m.index + x.index + 1)); // 長い英数字は記号の後でも切れる
  const cuts = [...new Set([...words, ...inside, ...[...text.matchAll(/[、。！？　 ]/g)].map((m) => m.index + 1)])].filter((i) => i > 0 && i < text.length && !NG.includes(text[i])).sort((x, y) => x - y); cuts.push(text.length);
  const long = wide(text) > max * 3, target = Math.min(max, long ? max : wide(text) / Math.ceil(wide(text) / max) * 1.12), best = new Map([[0, { cost: 0, from: null }]]), far = [0];
  for (const end of cuts) {
    for (let i = far.length - 1; i >= 0; i--) {
      const from = far[i], was = best.get(from), w = wide(text.slice(from, end).trim()); if (w > max) break; const prev = text[end - 1], next = text[end], over = end === text.length;
      const cost = was.cost + (over ? 0 : (target - w) ** 2) + max + (over ? 0 : '。！？'.includes(prev) ? -max * (long ? .3 : 2) : '、　 '.includes(prev) ? -max * (long ? .2 : 1) : kana.test(next) && (!JOIN.includes(prev) || text.slice(end - 2, end) === 'をの') && !(prev === 'て' && !'るたいなもはかよねき'.includes(next)) ? max * (long ? .5 : 1.5) : 0);
      if (!best.has(end) || cost <= best.get(end).cost) best.set(end, { cost, from });
    }
    if (best.has(end)) far.push(end);
  }
  if (!best.has(text.length)) { // 入りきらないことばが混じっている。そこだけ切って、前後はふつうに分ける
    const pts = [0, ...cuts], i = Math.max(0, pts.findIndex((x, n) => n + 1 < pts.length && wide(text.slice(x, pts[n + 1]).trim()) > max)), before = text.slice(0, pts[i]).trim(), after = text.slice(pts[i + 1]).trim(), mid = chop(text.slice(pts[i], pts[i + 1]).trim(), max), tail = after ? lines(after, max) : [];
    if (tail.length && wide(mid.at(-1) + tail[0]) <= max) tail[0] = mid.pop() + tail[0]; return [...(before ? lines(before, max) : []), ...mid, ...tail];
  }
  const out = []; for (let i = text.length; i; i = best.get(i).from) out.unshift(text.slice(best.get(i).from, i).trim()); return out;
}

const SIZE = 17, ROW = 27, LESS = 60, FONT = `700 ${SIZE}px "Zen Maru Gothic", "Hiragino Maru Gothic ProN", "Hiragino Sans", sans-serif`;
const here = new URL('./', import.meta.url).href, reading = (s) => 1.7 + s.replace(/\s/g, '').length * .13;

export function createSay(root, { kind = 'glass', at, area, base = here, load, rest = () => {} } = {}) {
  const el = document.createElement('div'); el.className = 'say'; el.setAttribute('role', 'status'); el.hidden = true; el.innerHTML = '<div class="bub"><canvas></canvas><div class="words"><p></p></div><i class="onward" aria-hidden="true"></i></div>'; root.append(el);
  const bub = el.firstChild, canvas = bub.querySelector('canvas'), box = bub.querySelector('.words'), words = box.firstChild, ctx = canvas.getContext('2d'), pics = {}, pic = (n) => (pics[n] ??= load ? load(`say_${n}`) : Object.assign(new Image(), { src: `${base}say_${n}.webp`, decoding: 'async' }));
  const warm = (k) => { for (const n of ['body', 'tail_l', 'tail_r', 'up_l', 'up_r', ...Object.keys(parts[k].ornaments)]) pic(`${k}_${n}`); }; warm(kind);
  let now = null, timer = 0, until = 0, slip = 0, spot = null, last = 0, finger = false; const clock = () => globalThis.performance?.now?.() ?? Date.now();
  const measure = (row) => { ctx.setTransform?.(1, 0, 0, 1, 0, 0); ctx.font = FONT; return ctx.measureText?.(row)?.width || wide(row) * SIZE; };

  // ---------------------------------------------------------------- ことばと、その大きさ
  /** 改行はそのまま残す。短い一言は真ん中にそろえ、長い返事や箇条書きは左にそろえて幅を広く使う */
  function rowsOf(text) {
    const k = parts[kind], most = (area().width - k.side[0] - k.side[1] - 2 * k.pad) / SIZE, paras = text.split('\n').map((s) => s.trim()).filter((s, i, a) => s || (i && a[i - 1])); while (paras.length && !paras.at(-1)) paras.pop();
    const short = paras.length === 1 && wide(text) <= 40, max = Math.floor(Math.min(short ? 12 : 17, most)); return { rows: paras.flatMap((s) => (s ? lines(s, max) : [''])), left: !short, most: most * SIZE };
  }
  function build(what) {
    const k = parts[kind], { q, tile } = k, { rows, left, most } = what.think ? { rows: [''], left: false, most: 99 } : rowsOf(what.text), was = api.on ? now : null, { side = 0, under = false, half } = now ?? {};
    el.className = `say ${kind}${left ? ' left' : ''}${what.think ? ' think' : ''}${el.classList.contains('in') ? ' in' : ''}`; words.innerHTML = what.think ? '<b></b><b></b><b></b>' : rows.map((r) => `<span${r ? '' : ' class="gap"'}>${esc(r)}</span>`).join('');
    const inner = what.think ? 44 : Math.min(most, Math.max(...rows.map(measure))), run = Math.max(3, Math.ceil((inner + 2 * k.pad - 2 * q) / tile)); words.style.width = left ? `${Math.ceil(inner) + 1}px` : ''; bub.style.width = `${2 * q + run * tile}px`;
    // 字がどう出ても枠からはみ出さないように、高さは実際に出た字から決める
    const tall = what.think ? ROW : words.offsetHeight || rows.reduce((n, r) => n + (r ? ROW : 12), 0), full = Math.max(0, Math[tall > 3 * ROW ? 'ceil' : 'round']((tall + 36 - 2 * q) / tile));
    now = { ...what, k, rows, run, full, least: Math.min(full, Math.max(0, Math.ceil((tall + 20 - 2 * q) / tile))), tall, rise: Math.min(full, was?.rise ?? full), stay: !!was, w: 2 * q + run * tile, h: 2 * q + full * tile, tail: -1, side, under, half, tip: 0, wait: was ? 1 : 0 };
    bub.querySelectorAll('.orn').forEach((o) => o.remove()); let i = 0;
    for (const [n, o] of Object.entries(k.ornaments)) { const b = document.createElement('i'); b.className = `orn ${n}`; b.style.cssText = `width:${2 * o.r}px;height:${2 * o.r}px;--n:${i++};background-image:url("${pic(`${kind}_${n}`).src}")`; o.behind ? bub.prepend(b) : canvas.after(b); now[n] = b; }
  }
  /** 高さが変わるたびに、飾りと、字の見える所を合わせ直す */
  function shape() {
    const { k, w, h } = now; for (const [n, o] of Object.entries(k.ornaments)) { const s = now[n].style; s.left = `${(o.corner[1] === 'l' ? 0 : w) + o.dx - o.r}px`; s.top = `${(o.corner[0] === 't' ? 0 : h) - o.dy - o.r}px`; }
    bub.style.height = `${h}px`; el.classList.toggle('long', now.long); more();
  }
  const more = () => { if (!now?.long) return el.classList.remove('up', 'down'); const y = box.scrollTop, end = Math.max(0, (box.scrollHeight || now.tall) - (box.clientHeight || now.h - 30)); el.classList.toggle('up', y > 4); el.classList.toggle('down', y < end - 6); };
  // 角はそのまま、辺と中は一目ずつくり返す。しっぽは下の辺の一部と入れ替える
  function draw() {
    const { k, run, rise, w, h, tail, side, under } = now, n = kind, { q, margin: M, tile: t, drop: L } = k, D = Math.max(2, Math.min(3, globalThis.devicePixelRatio || 1)), S = 3, c = q + M, W = w + 2 * M, H = h + 2 * M + L, up = under ? L : 0, body = pic(`${n}_body`), end = pic(`${n}_${under ? 'up' : 'tail'}_${side < 0 ? 'l' : 'r'}`);
    if (!(body.naturalWidth && end.naturalWidth)) { now.tail = -1; return; }
    canvas.width = W * D; canvas.height = H * D; canvas.style.cssText = `left:${-M}px;top:${-M - up}px;width:${W}px;height:${H}px`; ctx.setTransform(D, 0, 0, D, 0, 0); ctx.clearRect(0, 0, W, H);
    const cols = [[0, 0, c], ...Array.from({ length: run }, (_, i) => [c, c + i * t, t]), [c + t, c + run * t, c]], rows = [[0, 0, c], ...Array.from({ length: rise }, (_, i) => [c, c + i * t, t]), [c + t, c + rise * t, c]];
    for (const [sy, dy, sh] of rows) cols.forEach(([sx, dx, sw], i) => { if (dy === (under ? 0 : c + rise * t) && i > tail && i <= tail + 3) return; ctx.drawImage(body, sx * S, sy * S, sw * S, sh * S, dx, dy + up, sw, sh); });
    ctx.drawImage(end, 0, 0, k.tail.w * S, k.tail.h * S, c + tail * t, under ? 0 : c + rise * t, k.tail.w, k.tail.h);
    if (now.crown) { now.crown.style.top = `${under ? h + k.ornaments.crown.dy - k.ornaments.crown.r * 2.12 : -k.ornaments.crown.dy - k.ornaments.crown.r}px`; now.crown.style.scale = under ? '1 -1' : ''; }
  }

  // ---------------------------------------------------------------- 場所
  /** Which half she is in. In the middle, where she mostly is, the bubble stays on its side: a tremble must not throw it to and fro. */
  const half = (off) => (now.half = now.half === undefined || Math.abs(off) > 36 ? off < 0 : now.half);
  function place(dt = 0) {
    if (!now) return; const p = at(), a = area(), { k } = now, { q, tile: t, drop: L } = k; el.classList.toggle('lost', !p); if (!p) return;
    const [mx, my, unit = 0] = p, roof = a.top + (a.head ?? k.head), feet = my + .95 * unit + L, over = my - L - 5 - roof, low = a.height - a.bottom - 12 - feet, first = now.tail < 0;
    // 上と下のどちらに出すか。全部入る方、どちらにも入らなければ広い方。境目では、いまの側にとどまる
    const whole = 2 * q + now.full * t, keep = first && !now.stay ? 0 : now.under ? -16 : 16, under = over + keep >= whole ? false : low - keep >= whole ? true : low - over > keep * 2.25;
    // 入る高さ。急に小さくせず、一目ずつ
    const room = Math.max(under ? low : over, now.think ? 0 : LESS), fit = Math.max(now.full ? Math.min(now.full, 1) : 0, Math.min(now.full, Math.floor((room - 2 * q) / t))); let resized = false;
    if ((first && !now.stay) || under !== now.under) { resized = now.rise !== fit; now.rise = fit; now.wait = 0; }
    else if (now.h > room + 16 && fit < now.rise) { now.rise = Math.max(fit, now.rise - (dt > .03 ? 2 : 1)); resized = true; }
    else if (fit > now.rise && (room >= now.h + t + 4 || fit >= now.least)) { now.wait += dt; if (now.wait > .18) { now.rise = Math.min(fit, now.rise + (dt > .03 ? 2 : 1)); resized = true; } } else now.wait = 0;
    now.h = 2 * q + now.rise * t; now.long = now.rise < now.least && fit < now.least; if (first || resized) shape();
    const { w, h, run } = now, x = Math.max(14, Math.min(a.width - 14, mx)), lo = k.side[0], hi = Math.max(lo, a.width - k.side[1] - w), wish = Math.max(lo, Math.min(hi, x - w * (half(x - a.width / 2) ? .36 : .64)));
    const pickTail = (cost) => { let best = null; for (let i = 0; i <= run - 3; i++) for (const side of [-1, 1]) { const c = { i, side, tip: q + i * t + 27 + side * 17 }; c.left = Math.max(lo, Math.min(hi, x - c.tip)); c.cost = cost(c); if (!best || c.cost < best.cost) best = c; } return best; };
    const goal = pickTail((c) => Math.abs(c.left + c.tip - x) * 4 + Math.abs(c.left - wish) - (c.tip === now.tip ? 14 : 0));
    const top = under ? Math.max(a.top + L, Math.min(a.height - a.bottom - h - 6, feet)) : Math.max(roof, Math.min(a.height - a.bottom - h - L, my - h - L - 5));
    // 出す場所の選び方が変わった時だけ、前の場所との差をゆっくり0にする。Museが動いた分は、そのコマのうちに動く
    if (first || under !== now.under) slip = 0; else if (goal.tip !== now.tip) slip += Math.max(lo, Math.min(hi, x - now.tip)) - goal.left;
    slip = Math.abs(slip) < .2 ? 0 : slip * (dt ? Math.exp(-14 * dt) : 1); now.tip = goal.tip; spot = [goal.left + slip, top];
    // しっぽは、すべっている間も壁ぎわでも、いつも彼女にいちばん近い所から出す
    const tail = slip || Math.abs(goal.left + goal.tip - x) > 1 ? pickTail((c) => Math.abs(spot[0] + c.tip - x) - (c.i === now.tail && c.side === now.side ? 3 : 0)) : goal;
    if (tail.i !== now.tail || tail.side !== now.side || under !== now.under || resized) { Object.assign(now, { tail: tail.i, side: tail.side, under }); draw(); }
    bub.style.left = `${spot[0].toFixed(1)}px`; bub.style.top = `${spot[1].toFixed(1)}px`; bub.style.transformOrigin = `${tail.tip}px ${under ? -L : h + L}px`;
  }
  // 部屋の絵は、同じコマの先に描かれる。だからここで読む場所は、いま見えている場所
  const tick = (ms) => { if (!now) return; const dt = Math.max(0, Math.min(.1, (ms - last) / 1000)); last = ms; place(dt); requestAnimationFrame(tick); };

  // ---------------------------------------------------------------- 出す、消す
  const arm = (seconds) => { clearTimeout(timer); until = clock() + seconds * 1000; if (!finger) timer = setTimeout(() => api.hush(), seconds * 1000); };
  function show(what, seconds) {
    const was = now; el.hidden = false; build(what); if (!what.grow) box.scrollTop = 0; place();
    void el.offsetWidth; el.classList.add('in'); el.setAttribute('aria-label', what.think ? '考えています' : what.text); if (!was) { last = clock(); requestAnimationFrame(tick); } more(); arm(seconds);
  }
  // 指で読んでいる間は消さない。はなした後も、続きを読む間は待つ
  const hold = () => { finger = true; clearTimeout(timer); }, let_ = () => { if (!finger) return; finger = false; more(); if (now) arm(Math.max(el.classList.contains('down') ? 24 : 9, (until - clock()) / 1000)); };
  for (const n of ['pointerdown', 'touchstart']) box.addEventListener(n, hold, { passive: true }); for (const n of ['touchend', 'touchcancel', 'mouseup']) document.addEventListener(n, let_, { passive: true });
  box.addEventListener('click', () => { if (el.classList.contains('down')) box.scrollBy?.({ top: Math.max(ROW, box.clientHeight - ROW - 12), behavior: 'smooth' }); });
  box.addEventListener('scroll', () => { more(); if (now && !finger && !el.classList.contains('out')) arm(Math.max(el.classList.contains('down') ? 24 : 9, (until - clock()) / 1000)); }, { passive: true });
  if (globalThis.document.fonts?.addEventListener) document.fonts.addEventListener('loadingdone', () => { if (now && !now.think && words.offsetHeight && Math.abs(words.offsetHeight - now.tall) > 2) { const y = box.scrollTop; build(now); place(); box.scrollTop = y; } });
  const api = {
    get kind() { return kind; }, set kind(v) { if (parts[v]) { kind = v; warm(v); } }, get text() { return now && !now.think ? now.text : ''; }, get tag() { return now?.tag ?? null; }, get thinking() { return !!now?.think; }, get long() { return !!now?.long; }, get full() { return now ? 2 * now.k.q + now.full * now.k.tile : 0; }, get on() { return !!now && !el.classList.contains('out'); }, place,
    get box() { return now && spot ? { left: spot[0], top: spot[1], width: now.w, height: now.h } : null; }, get left() { return now && !now.think ? Math.max(0, (until - clock()) / 1000) : 0; },
    /** 秒は「少なくともこれだけ」。字の数から読むのに要る時間より短くはしない。tag が同じことばが続く時は、読んでいる所を動かさずに後へ足す */
    say(text, seconds = 0, { tag = null } = {}) {
      text = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); if (!text) return api.hush(); const grow = tag !== null && now?.tag === tag && api.on && text.startsWith(now.text);
      if (grow && text === now.text) return; const more = grow ? Math.max(0, until - clock()) / 1000 + reading(text.slice(now.text.length)) : 0; show({ text, tag, grow }, Math.max(seconds, grow ? more : reading(text)));
    },
    /** 返事を待つ間。小さな泡が3つ、順にふくらむ */
    think(seconds = 120) { if (now?.think && api.on) return arm(seconds); show({ text: '', think: true }, seconds); },
    hush() { clearTimeout(timer); finger = false; if (!now || el.classList.contains('out')) return; el.classList.remove('in'); el.classList.add('out'); const mine = now; timer = setTimeout(() => { if (now === mine) { now = null; el.hidden = true; el.classList.remove('out', 'long', 'up', 'down'); rest(); } }, 420); },
  };
  return api;
}
