// Museの部屋の画面ぜんぶ：満ち潮（6つと、Museにすること）、開いた時の紙、時計と天気、話す所、パソコンの画面、吹き出し。
//   const ui = createPanels({ root, store, room })   使い方は out/STATUS_panels.md
import { createData, names, order, long, hm } from './data.js';
import { createViews, esc } from './views.js';
import { createSay } from './say.js';
import { weather, CREDIT } from './weather.js';
const here = new URL('./', import.meta.url).href, ACTS = [['talk', '話す'], ['call', '呼ぶ'], ['meal', 'ごはん'], ['bubbles', '泡'], ['startle', 'おどかす']];
const FOODS = [['', 'おまかせ'], ['pan', 'パン'], ['onigiri', 'おにぎり'], ['suika', 'すいか'], ['cookie', 'クッキー'], ['corn', 'とうもろこし'], ['dango', 'だんご'], ['softcream', 'ソフトクリーム'], ['soup', 'スープ'], ['pancake', 'ホットケーキ'], ['cocoa', 'ココア']];
const TITLE = { ...names, letters: 'とどいた手紙' }, KIND = { github: 'github', news: 'news', updates: 'updates', todo: 'todo', done: 'letters', memo: 'letters' };
const css = (href) => { if (![...document.querySelectorAll('link[rel=stylesheet]')].some((l) => l.href === href)) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href })); };
const WAVE = '<div class="wave" aria-hidden="true"><i></i><i></i></div>', DOCK = { news: 'Muse新聞', todo: 'TODO', github: 'GitHub', routine: '定期', updates: '管理室', memo: 'メモ' };

export function createPanels({ root = document.body, store = null, room = {}, say: sayOptions = {}, base = here, fetchWeather = weather, idle = 5000 } = {}) {
  if (sayOptions.styles !== false) { css(`${here}fonts.css`); css(`${here}say.css`); css(`${here}panels.css`); }
  const heard = {}, tell = (w, ...x) => (heard[w] ?? []).forEach((f) => f(...x)), pic = (n) => `${base}thing_${n}.webp`;
  const thing = (n, cls = '') => `<i class="thing ${n} ${cls}"><img src="${pic(n)}" alt="" width="108" height="96">${n === 'routine' ? '<u class="h"></u><u class="m"></u>' : ''}</i>`;
  const el = document.createElement('div'); el.className = 'mp'; el.dataset.state = 'watch'; el.style.setProperty('--base', `url("${base}")`);
  el.innerHTML = `<header class="sky"><p class="clock"><b></b><span></span></p><div class="air"><button type="button" class="weather" data-do="weather" aria-expanded="false"></button>${CREDIT}</div></header>
<section class="tide" aria-label="えらぶ"><p class="doing"><span></span><button type="button" class="post" data-do="post"></button></p>${WAVE}<ul></ul><div class="acts"></div></section>
<button type="button" class="drift" data-do="answer" hidden></button>
<section class="home" aria-label="パソコンの画面" hidden></section>
<section class="sheet" role="dialog" aria-modal="true" hidden><button type="button" class="gap" data-do="shut" aria-label="とじて部屋へもどる"></button><div class="surface"><div class="bed"></div><img class="shore" loading="lazy" src="${base}on_shore.webp" width="402" height="60" alt=""><div class="stage"></div><div class="hold"><div class="mast"></div><div class="paper"></div></div><div class="over" aria-hidden="true"></div><div class="dune"></div><nav class="dock" aria-label="ほかの画面"></nav></div><button type="button" class="back" data-do="shut"></button></section>
<p class="word" role="status" hidden></p>
<form class="talk" hidden><textarea id="talk-text" rows="1" data-draft="talk" placeholder="Museに話す" aria-label="Museに話す" enterkeyhint="send"></textarea><button class="go">送る</button></form>`;
  // 前からある上下のバーは、これに置きかわる
  if (root === document.body) for (const o of document.querySelectorAll('.ui-top, .ui-bottom, body > .toast, #ui-hint')) o.remove();
  if (globalThis.Intl?.Segmenter) el.classList.add('ja'); root.append(el); const $ = (s) => el.querySelector(s), [tide, sheet, homeEl, drift, toastEl, talk] = ['.tide', '.sheet', '.home', '.drift', '.word', '.talk'].map($), [paper, stage, mast, over, dock] = ['.paper', '.stage', '.mast', '.over', '.dock'].map($);
  const size = () => [el.clientWidth || innerWidth, el.clientHeight || innerHeight], data = createData(store), at = () => new Date();
  let state = 'watch', name = null, timer = 0, foods = false, news = null, holding = null, log = '';

  // ---------------------------------------------------------------- 状態
  const phases = { watch: () => ({ bottom: 0, scale: 1 }), choose: () => ({ bottom: (tide.offsetHeight || 290) + 34, scale: 1 }), open: () => ({ bottom: Math.max(0, size()[1] - (size()[1] <= 600 ? 88 : 118)), scale: .56 }), laptop: () => null };
  // 絵は、はじめて潮が満ちた時に手のあいた所で読んでおく。部屋が開く時には何も読まない
  let ready = false;
  // 字も同じ。部屋の字だけ先に出し、残り（記の入っている組）は6秒後か、潮が満ちた時に読む
  let far = false; const outside = () => { if (far || sayOptions.styles === false) return; far = true; for (const w of [500, 700]) css(`https://cdn.jsdelivr.net/npm/@fontsource/zen-maru-gothic@6.0.0/${w}.css`); }; // 置いた字が読めない時だけ外から
  const glyphs = () => { for (const w of [700, 500]) document.fonts?.load?.(`${w} 16px "Zen Maru Gothic"`, '記')?.catch?.(outside); }; setTimeout(glyphs, 6000);
  function prepare() { el.classList.add('wet'); if (ready || !globalThis.Image) return; ready = true; if (sayOptions.styles !== false) css(`${here}fonts_more.css`); glyphs(); const list = ['on_sand', 'on_shore', 'on_dune', 'on_board', 'on_paper', 'muse_hold', 'muse_paws', 'on_glass', 'muse_wave', 'pal_crab', 'pal_hermit', 'star', 'on_towel', 'muse_sit', 'star_hole', 'on_crate', 'muse_crate', 'shell_mark', 'crab_pencil', 'note_yellow', 'eel_up', 'eel_low', 'gull']; const next = () => { const n = list.shift(); if (!n) return; const i = new Image(); i.onload = i.onerror = () => setTimeout(next, 30); i.src = `${base}${n}.webp`; }; setTimeout(next, 500); }
  function set(s) {
    if (s === 'choose') prepare();
    if (s !== state && s !== 'open') settle(); const was = state; state = s; el.dataset.state = s; clearTimeout(timer); if (s === 'choose') { fill(); arm(); } else foods = false;
    tide.inert = s !== 'choose'; $('.sky').inert = s !== 'choose'; frame(was !== s); if (was !== s) tell('state', s);
  }
  function frame(moving = false) { if (el.dataset.from === 'laptop') return; const f = phases[state]?.(); if (f) room.frame?.({ ...f, moving }); }
  function arm(ms = idle) { clearTimeout(timer); if (state === 'choose') timer = setTimeout(() => { if (state !== 'choose') return; if (!talk.hidden || $('.weather').ariaExpanded === 'true' || document.hidden) return arm(); set('watch'); }, ms); }

  // ---------------------------------------------------------------- 満ち潮
  const red = (n) => ({ github: data.waiting.github, updates: data.waiting.updates, todo: 0 })[n] > 0;
  function fill() {
    if (!data.room) return; clock();
    tide.querySelector('ul').innerHTML = order.map((n) => `<li><button type="button" data-do="open" data-open="${n}">${thing(n, 'afloat')}<b>${names[n]}</b><span class="${red(n) ? 'hot' : ''}">${esc(data.fact[n]())}</span></button></li>`).join('');
    $('.acts').innerHTML = foods ? `<div class="foods">${FOODS.map(([id, l]) => `<button type="button" data-do="food" data-id="${id}">${l}</button>`).join('')}</div>` : ACTS.map(([k, l]) => `<button type="button" data-do="act" data-id="${k}">${l}</button>`).join('');
    const n = data.waiting.letters, p = $('.post'); p.innerHTML = `${thing('letters')}${n ? `手紙 <b>${n}</b>` : '手紙'}`; p.setAttribute('aria-label', n ? `まだ見ていない手紙 ${n}通` : '手紙'); tide.querySelector('.doing span').textContent = log;
  }
  function clock() {
    const d = at(), h = d.getHours() + d.getMinutes() / 60; $('.clock b').textContent = hm(h); $('.clock span').textContent = long(d); el.style.setProperty('--hour', `${h * 30}deg`); el.style.setProperty('--minute', `${d.getMinutes() * 6}deg`);
    const w = data.room?.weather, b = $('.weather'); b.hidden = !w; $('.air .by').hidden = !w || data.given; if (!w) b.setAttribute('aria-expanded', 'false'); if (w) b.innerHTML = `<b>${w.now}°</b><span>${esc(w.place)} ${esc(w.text)}</span>${b.ariaExpanded === 'true' ? `<small>今日 ${w.high}° / ${w.low}°</small>${(w.next ?? []).map((x) => `<small>${esc(x.day)} ${esc(x.text)} ${x.high}° / ${x.low}°</small>`).join('')}` : ''}`;
    const t = homeEl.querySelector('.hours'); if (t) t.textContent = hm(h);
  }

  // ---------------------------------------------------------------- 開く、とじる
  const views = createViews(data, { again: render, toast, undo, open: (n, o) => open(n, o), talk: (t) => speak(t), base, thing });
  // 役の絵は、変わった時だけ入れ直す。入れ直すたびに動くと、読むじゃまになる
  const fillIn = (e, html) => { if (e._html !== html) { e._html = html; e.innerHTML = html; } };
  function render({ top, focus } = {}) {
    if (!name || sheet.hidden) return; const a = document.activeElement, box = [paper, mast].find((e) => e.contains(a)), id = focus ?? (box ? a.id : ''), pick = a?.selectionStart, y = paper.scrollTop, r = views.show[name]();
    fillIn(stage, r.stage); fillIn(over, r.over ?? ''); fillIn(mast, r.mast ?? ''); fillIn(paper, r.list); for (const t of paper.querySelectorAll('textarea')) grow(t); paper.scrollTop = top ? 0 : y; ports();
    const f = id && el.querySelector(`#${CSS.escape(id)}`); if (f && f !== document.activeElement) { f.focus({ preventScroll: !focus }); try { const n = focus ? f.value.length : pick; f.setSelectionRange(n, n); } catch { /* 日にちの欄など */ } }
  }
  const grow = (t) => { t.style.height = 'auto'; if (t.scrollHeight) t.style.height = `${t.scrollHeight + 2}px`; };
  function ports() { const w = data.waiting; fillIn(dock, order.map((n) => { const c = { github: w.github, updates: w.updates }[n]; return `<button type="button" data-do="open" data-open="${n}" class="${n === name ? 'on' : ''}"${n === name ? ' aria-current="page"' : ''} aria-label="${names[n]}${c ? `、新しいもの${c}件` : ''}">${thing(n)}<b>${DOCK[n]}</b>${c && n !== name ? `<em>${c}</em>` : ''}</button>`; }).join('')); $('.back').textContent = el.dataset.from === 'laptop' ? 'パソコンへもどる' : '部屋へもどる'; }
  // 触った物が、役のところまで飛んでいく
  function fly(n, p) {
    if (!p || !el.animate || matchMedia?.('(prefers-reduced-motion: reduce)').matches) return; const t = document.createElement('div'); t.innerHTML = thing(n, 'fly'); const f = t.firstElementChild, [W] = size(), to = { news: [W / 2, 190], todo: [W * .3, 190], github: [90, 140], routine: [76, 132], updates: [90, 150], memo: [W * .4, 200], letters: [W - 80, 130] }[n] ?? [W / 2, 150]; el.append(f);
    const at_ = (x, y, k, r) => `translate(${x - 54}px, ${y - 48}px) scale(${k}) rotate(${r}deg)`, m = f.animate([{ transform: at_(p.x, p.y, .5, 0), opacity: 1 }, { transform: at_((p.x + to[0]) / 2, Math.min(p.y, to[1]) - 50, .95, -9), opacity: 1, offset: .55 }, { transform: at_(...to, .8, 4), opacity: 0 }], { duration: 460, easing: 'cubic-bezier(.3, .1, .3, 1)' }); m.onfinish = m.oncancel = () => f.remove(); setTimeout(() => f.remove(), 900);
  }
  let settled = 0;
  function open(n, { from, item } = {}) {
    if (!views.show[n]) return; const [W, H] = size(), fresh = sheet.hidden || sheet.classList.contains('out'), p = from?.getBoundingClientRect ? middle(from) : from, port = !!from?.closest?.('.dock'); settle(); if (news && (KIND[news.kind] ?? news.kind) === n) quiet(); if (port && n === name) { paper.scrollTo?.({ top: 0, behavior: 'smooth' }); return; }
    name = n; views.enter(n, item); el.dataset.open = n; talk.hidden = true; sheet.setAttribute('aria-label', TITLE[n]); clearTimeout(away); for (const e of [stage, over, mast, paper]) e._html = null; sheet.hidden = false; sheet.classList.remove('out', 'in'); sheet.classList.toggle('change', !fresh); if (!port) fly(n, p); render({ top: true }); set('open');
    if (fresh) { void sheet.offsetWidth; } sheet.classList.add('in', 'fresh'); clearTimeout(settled); settled = setTimeout(() => sheet.classList.remove('fresh'), 1200); $('.sheet h1')?.focus?.({ preventScroll: true }); room.mood?.(`open:${n}`); room.away?.(true); tell('change');
  }
  const middle = (e) => { const r = e.getBoundingClientRect(), b = el.getBoundingClientRect(); return { x: r.left + r.width / 2 - b.left, y: r.top + r.height / 2 - b.top }; };
  let away = 0;
  function put(then) { settle(); document.activeElement?.blur?.(); sheet.classList.remove('in'); sheet.classList.add('out'); name = null; room.away?.(false); delete el.dataset.open; clearTimeout(away); away = setTimeout(() => { if (!name) { sheet.hidden = true; sheet.classList.remove('out'); } }, 300); set(then); }
  function close() { talk.hidden = true; if (el.dataset.from === 'laptop') { if (!sheet.hidden && name) put('laptop'); homeEl.classList.remove('lit'); setTimeout(() => { if (!el.dataset.from) homeEl.hidden = true; }, 260); delete el.dataset.from; room.leaveLaptop?.(); set('watch'); } else if (name) { put('watch'); } else set('watch'); room.mood?.('close'); }

  // ---------------------------------------------------------------- パソコンの画面
  function home({ from } = {}) {
    if (!data.room) return; const [W, H] = size(), w = data.room.weather, d = at(); el.dataset.from = 'laptop'; el.style.setProperty('--fx', `${from?.x ?? W / 2}px`); el.style.setProperty('--fy', `${from?.y ?? H / 2}px`);
    homeEl.innerHTML = `<header><b class="hours">${hm(d.getHours() + d.getMinutes() / 60)}</b><span>${long(d)}${w ? `　${esc(w.place)} ${esc(w.text)} ${w.now}°` : ''}</span>${data.sample ? '<em class="sample">見本</em>' : ''}${w && !data.given ? CREDIT : ''}</header><ul>${order.map((n) => `<li><button type="button" data-do="open" data-open="${n}">${thing(n)}<b>${names[n]}</b><span class="${red(n) ? 'hot' : ''}">${esc(data.fact[n]())}</span></button></li>`).join('')}</ul><div class="ends"><img src="${base}muse_wave.webp" width="116" height="150" style="width:116px;height:150px" alt=""><button type="button" class="post" data-do="post">手紙${data.waiting.letters ? `<b>${data.waiting.letters}</b>` : ''}</button><button type="button" data-do="shut">部屋へもどる</button></div>`;
    clock(); homeEl.hidden = false; void homeEl.offsetWidth; homeEl.classList.add('lit'); set('laptop');
  }

  // ---------------------------------------------------------------- 知らせ。手紙が部屋に落ちる時は、ここでは何も出さない
  function notice(kind, { by, text, letter, item } = {}) {
    data.load().then(() => tell('letters', data.letters())); room.mood?.(`notice:${kind}`); if (letter || state === 'open' || state === 'laptop') return; const g = data.room && kind === 'github' ? data.letters().find((l) => l.open === 'github') : null;
    news = { kind, item: item ?? g?.item }; const words = text ?? { github: by ? `${by}さんから返信` : g?.from ?? '返信が来ました', news: '今朝の新聞ができました', updates: '新しい候補があります', meal: 'おなかがすいたみたい', done: 'たのんだことができました', memo: 'うまくできなかったことがあります' }[kind] ?? '知らせがあります';
    drift.innerHTML = `${thing(kind === 'meal' ? 'letters' : KIND[kind] ?? 'letters', 'afloat')}<span>${esc(words)}</span>`; drift.hidden = false; void drift.offsetWidth; drift.classList.add('on'); if (kind === 'meal') setTimeout(() => news?.kind === 'meal' && quiet(), 20000);
  }
  function quiet() { news = null; drift.classList.remove('on'); setTimeout(() => { if (!news) drift.hidden = true; }, 300); }

  // ---------------------------------------------------------------- 元に戻せる一言
  let gone = 0;
  function toast(words, undoable) { clearTimeout(gone); toastEl.innerHTML = `<span>${esc(words)}</span>${undoable ? '<button type="button" data-do="undo">元に戻す</button>' : ''}`; toastEl.hidden = false; gone = setTimeout(settle, undoable ? 6000 : 2600); }
  function undo(words, step) { settle(); holding = step; toast(words, true); }
  function settle() { clearTimeout(gone); toastEl.hidden = true; const h = holding; holding = null; h?.go(); }

  // ---------------------------------------------------------------- 話す
  function speak(words = '') { const t = $('#talk-text'); if (name) put(el.dataset.from === 'laptop' ? 'laptop' : 'choose'); else if (state === 'watch') set('choose'); talk.hidden = false; t.value = data.draft('talk') || words; grow(t); t.focus(); clearTimeout(timer); }
  function send() { const t = $('#talk-text'), v = t.value.trim(); if (!v) { talk.hidden = true; return arm(); } data.draft('talk', ''); t.value = ''; t.blur(); talk.hidden = true; if (state !== 'laptop') set('watch'); room.mood?.('heard'); if (room.hear) room.hear(v); else data.askJob(v); tell('talk', v); }

  // ---------------------------------------------------------------- 触る
  const acts = {
    open: (d, b) => open(d.open, { from: b }), shut: () => { if (el.dataset.from === 'laptop' && name) { put('laptop'); home(); } else close(); }, post: (d, b) => open('letters', { from: b }), answer: () => { const n = news; quiet(); if (!n) return; n.kind === 'meal' ? feed('') : open(KIND[n.kind] ?? 'letters', { from: drift, item: n.item }); },
    act: ({ id }) => { if (id === 'talk') return speak(); if (id === 'meal' && room.life?.meal) { foods = true; fill(); return arm(9000); } room.act?.(id); arm(); }, food: ({ id }) => feed(id), undo: () => { clearTimeout(gone); toastEl.hidden = true; const h = holding; holding = null; h?.undo(); }, weather: () => { const b = $('.weather'); b.ariaExpanded = String(b.ariaExpanded !== 'true'); b.setAttribute('aria-expanded', b.ariaExpanded); clock(); arm(); },
  };
  const feed = (id) => { foods = false; set('watch'); room.life?.meal ? room.life.meal(id || undefined) : room.act?.('meal'); };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (!b) return; const f = acts[b.dataset.do] ?? views.acts[b.dataset.do]; f?.({ ...b.dataset }, b); if (state === 'choose' && f !== acts.act) arm(); });
  el.addEventListener('submit', (e) => { e.preventDefault(); if (e.target === talk) return send(); const text = e.target.elements.text?.value.trim(); if (text) views.forms[e.target.dataset.form]?.(text, e.target); else if (e.target.dataset.form?.endsWith('edit')) { views.v.memo = views.v.todo = null; render(); } });
  el.addEventListener('input', (e) => { const t = e.target; if (t.dataset.draft) data.draft(t.dataset.draft, t.value); if (t.tagName === 'TEXTAREA') grow(t); });
  el.addEventListener('change', (e) => { if (e.target.dataset.date) views.date(e.target.dataset.date, e.target.value); });
  el.addEventListener('toggle', (e) => { const s = e.target.dataset?.shelf; if (!s) return; const was = views.v.shelf.has(s); if (e.target.open === was) return; was ? views.v.shelf.delete(s) : views.v.shelf.add(s); if (!was && s !== 'done') render(); }, true);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (!talk.hidden) { talk.hidden = true; arm(); } else if (state === 'open' || state === 'laptop') close(); } else if (e.key === 'Enter' && e.target.id === 'talk-text' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  // 下へ引いてとじる。題の所をつまむか、いちばん上でさらに引く
  let pull = null; sheet.addEventListener('touchstart', (e) => { const t = e.touches[0]; pull = e.touches.length === 1 && !e.target.closest('textarea, input') && (paper.scrollTop <= 0 || !paper.contains(e.target)) ? { y: t.clientY, x: t.clientX } : null; }, { passive: true });
  sheet.addEventListener('touchend', (e) => { const t = e.changedTouches[0]; if (pull && t.clientY - pull.y > 70 && Math.abs(t.clientX - pull.x) < 60 && paper.scrollTop <= 0) close(); pull = null; }, { passive: true });

  // ---------------------------------------------------------------- 大きさ、キーボード、データ
  const vv = globalThis.visualViewport, fit = () => { const kb = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0; el.style.setProperty('--kb', `${kb > 90 ? kb : 0}px`); el.classList.toggle('typing', kb > 90); frame(); };
  vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit); addEventListener('resize', fit); if (globalThis.ResizeObserver) new ResizeObserver(() => frame()).observe(tide);
  document.addEventListener('visibilitychange', () => { if (document.hidden) settle(); else { data.load(); sky(); } }); addEventListener('pagehide', settle);
  const letters = () => tell('letters', data.letters());
  data.on((w) => { if (w === 'failed') return toast('うまく残せませんでした。もう一度ためしてください。'); if (state === 'choose') fill(); if (w === 'change') render(); if (state === 'laptop' && !name) home(); api.sky = data.room?.weather ?? null; tell('change'); letters(); });
  const sky = async () => { if (data.given) return; const w = await fetchWeather().catch(() => null); if (!w) return; data.outside = w; if (data.room && !data.given) { data.room.weather = w; api.sky = w; clock(); tell('change'); } };
  data.load().then(sky); setInterval(() => { clock(); if (at().getMinutes() % 20 === 0) sky(); }, 30000);

  const feet = () => room.view?.locate?.(room.life?.body?.root?.position), voice = createSay(el, { base, at: () => { const p = room.locate?.('muse'); if (!p || state === 'laptop' || el.dataset.from) return null; const f = feet(); return [p.x, p.y, p.unit ?? (f ? Math.max(0, (f.y - p.y) / .95) : 0)]; }, area: () => { const [width, height] = size(); return { width, height, top: state === 'choose' ? 52 : 14, bottom: state === 'choose' ? tide.offsetHeight : state === 'open' ? Math.max(0, size()[1] - 104) : 10 }; }, ...sayOptions });
  const api = {
    tap() { if (!talk.hidden) { talk.hidden = true; return arm(); } if (state === 'open') return close(); set(state === 'choose' ? 'watch' : 'choose'); },
    touching() { if (state === 'choose') arm(); }, open, close, home, notice, quiet, weather() { if (state === 'watch') set('choose'); if (data.room?.weather && $('.weather').ariaExpanded !== 'true') acts.weather(); }, letters: () => (data.room ? data.letters() : []),
    say: (t, s) => voice.say(t, s), hush: () => voice.hush(), log(t) { log = String(t ?? ''); const s = tide.querySelector('.doing span'); if (s) s.textContent = log; }, talk: speak,
    get state() { return state; }, get waiting() { return data.room ? data.waiting : null; }, sky: null, on: (w, f) => { (heard[w] ??= new Set()).add(f); return () => heard[w].delete(f); }, data, views, voice, el, set,
  };
  tide.inert = $('.sky').inert = true; clock(); return api;
}
