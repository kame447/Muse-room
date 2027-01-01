// 開いた時の中身「みんなが持ってくる」。画面ごとに、持ってくる役と持ち物がちがう。
// どれも data.js だけを見て、{ stage: 役と一言, mast: 動かない見出し, list: 上下に動く中身, over: 手前に重なる手, aim: 横の列で選んでいるもの } を返す。
// 押した時にすることは acts に名前で並ぶ。
import { due, when, cite, clockOf, hm, long, states } from './data.js';
import { isPaper, loadPaper, PAPERS } from './paper.js';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// 題は言葉の切れ目でだけ折り返す（最後の1字だけが次の行に落ちないように）
const cut = globalThis.Intl?.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
const soft = (s) => { if (!cut) return esc(s); const out = []; for (const { segment: w } of cut.segment(String(s ?? ''))) { const p = out.at(-1); if (p && (/^[ぁ-んー、。，．！？」』）】・…\s]+$/.test(w) || /[「『（【#]$/.test(p) || (/[\d.]$/.test(p) && !/^[「『（【]/.test(w)) || (/^\d/.test(w) && /(最高|最低|約|第|計|平均|全)$/.test(p)))) out[out.length - 1] += w; else out.push(w); } return out.map(esc).join('<wbr>'); };
const br = (s) => esc(s).replace(/\n/g, '<br>'), data_ = (more) => Object.entries(more).map(([k, v]) => ` data-${k}="${esc(v)}"`).join(''), btn = (what, words, more = {}, cls = '') => `<button type="button" class="${cls}" data-do="${what}"${data_(more)}>${words}</button>`;
const link = (url, words, cls = '') => (/^https:\/\//.test(url ?? '') ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${words}</a>` : btn('nowhere', words, {}, cls));
// 記事が何の話かを、置物で見せる。言葉が当たらなければ巻き貝
const ABOUT = [['lighthouse', /灯台|岬/], ['train', /特急|電車|列車|新幹線|鉄道|バス|自転車|道路/], ['book', /本を|図書|論文|書店|教科書|大学|学校/], ['fish', /シラス|魚|漁|水族館|水揚げ/], ['snow', /大雪|積雪|降雪|吹雪|寒気|寒波|雪が|雪の|雪で/], ['sun', /天気|台風|大雨|豪雨|気温|猛暑|晴れ|梅雨|\d ?[℃度]/], ['money', /円安|円高|株|物価|値上げ|値下げ|税|銀行|日銀|経済|景気|利上げ|利下げ|賃|月給|給与|年収|[億兆]円|決算/], ['heart', /病院|医療|健康|感染|薬/], ['sport', /試合|優勝|選手|五輪|サッカー|野球|駅伝/], ['food', /食品|食べ|お米|レシピ|朝市/], ['log', /記録|規格|ルール|共通|法案|法律|契約|報告|国会|閣議|内閣|首相|政府|大臣|与党|野党|選挙|議員|判決|裁判/], ['tool', /コード|開発|補助|道具|プログラ|ツール/], ['phone', /モデル|モーダル|LLM|スマホ|アプリ|AI|端末/], ['world', /国連|米国|中国|欧州|世界|首脳|外交/], ['town', /市長|市役所|町|村|駅|住宅|建/]];
export const about = (t, or = 'shell') => ABOUT.find(([, r]) => r.test(t))?.[0] ?? or;
// 同じ人の返事は、いつも同じ生き物が持ってくる
const PALS = ['crab', 'hermit', 'fish', 'jelly', 'seahorse'], SIZE = { crab: [82, 71], hermit: [72, 68], fish: [62, 68], jelly: [40, 98], seahorse: [30, 112] };
const said = { 返信: '返信があります', merge: '取りこまれました', クローズ: '閉じられました' };

export function createViews(data, { again, toast, undo, open, talk, base = '', thing = () => '' }) {
  const v = { issue: null, story: null, paper: false, paperHtml: null, paperId: null, paperFrom: null, mail: null, filter: 'all', rest: false, todo: null, task: null, memo: null, shelf: new Set(), more: new Set(), talk: null, explain: true, thread: {}, item: null, who: {} };
  const now = () => data.now(), art = (n, w, h = w, cls = '') => `<img class="${cls}" src="${base}${n}.webp" width="${w}" height="${h}" style="width:${w}px;height:${h}px" alt="" draggable="false">`;
  const tag = () => (data.sample ? '<em class="sample">見本</em>' : ''), trouble = () => (data.trouble ? `<p class="note">${data.trouble}</p>` : '');
  const head = (small, n, unit, more = '') => `<h1 tabindex="-1"><small>${small}</small>${n === null ? '' : `<b>${n}</b>${unit}`}</h1>${more}`;
  const pal = (by) => { if (!v.who[by]) v.who[by] = PALS[Object.keys(v.who).length % PALS.length]; return v.who[by]; };

  // ---------------------------------------------------------------- 論文の質問：付箋のように聞いて、この画面で返事を読む
  let paperTimer = 0;
  const paperPolling = (id) => { clearInterval(paperTimer); let n = 0; const tick = async () => { if (++n > 75 || !(await data.paperPoll(id))) clearInterval(paperTimer); }; paperTimer = setInterval(tick, 4000); tick(); };
  const paperAsk = (paper) => {
    const talks = data.paperTalks(paper.id);
    return `<section class="paper-ask" aria-label="この論文についてMuseに聞く">
      <h2>付箋：ここ何これ？</h2>${paper.explain ? `<p class="ends">${btn('explain-toggle', v.explain ? '解説を隠す' : '解説を表示する')}</p>` : ''}
      ${talks.length ? `<div class="thread paper-thread">${talks.map((t) => `<p class="me">${t.quote ? `<small class="quote">「${esc(t.quote)}」</small>` : ''}${br(t.q)}</p>${t.reply ? `<p class="muse"><b>Muse</b>${br(t.reply)}</p>` : ''}${!t.reply && t.state !== 'failed' ? '<p class="wait">Museの返事を待っています…</p>' : ''}`).join('')}</div>` : '<p class="note">気になった所を聞くと、Museの返事がここに出ます。チャットに戻らなくて大丈夫。</p>'}
      <form data-form="paper-ask" data-id="${esc(paper.id)}">
        <textarea id="paper-quote-${esc(paper.id)}" name="quote" rows="2" data-draft="paper-quote-${esc(paper.id)}" placeholder="気になった文章（選んで「選択を付ける」か、貼ってね）" aria-label="気になった文章">${esc(data.draft(`paper-quote-${paper.id}`))}</textarea>
        <p class="ends">${btn('paper-quote', '選択した文章を付ける', { id: paper.id })}</p>
        <textarea id="paper-ask-${esc(paper.id)}" name="text" rows="2" data-draft="paper-ask-${esc(paper.id)}" placeholder="この論文について聞く（例：これ何がすごいの？）" aria-label="この論文についてMuseに聞く">${esc(data.draft(`paper-ask-${paper.id}`))}</textarea>
        <p class="ends"><span></span><button class="go">Museに聞く</button></p>
      </form>
    </section>`;
  };

  // ---------------------------------------------------------------- 新聞：Museが両手で広げている
  const story = (n, key, first) => { const [a, ...b] = String(n.headline ?? '').split('　'), s = cite(n.source), on = v.story === key, size = first ? 116 : 50; return `<li class="${first ? 'first' : ''}${on ? ' open' : ''}">${btn('story', `${art(`icon_${about(n.headline, key[0] === 'a' ? 'phone' : 'shell')}`, size, size, 'ic')}<span class="t"><b>${soft(a)}</b>${b.length ? `<small>${soft(b.join('　'))}</small>` : ''}</span>`, { id: key }).replace('<button', `<button aria-expanded="${on}"`)}${on ? `<div class="more"><p>${esc(n.lead)}</p>${isPaper(n) ? `<p>${btn('paper', '全文直訳を読む（図・表つき）', {}, 'main')}</p>` : ''}${s.name ? `<p class="src">${s.url ? link(data.sample ? '' : s.url, `${esc(s.name)}で読む`) : esc(s.name)}</p>` : ''}</div>` : ''}</li>`; };
  function news() {
    const all = data.issues(), stage = art('muse_hold', 260, 187, 'muse'), over = art('muse_paws', 260, 187, 'muse');
    if (!all.length) return { stage, over, mast: `<h1 tabindex="-1">Muse新聞</h1>`, list: '<p class="none">新聞はまだ届いていません。毎朝7時ごろにできます。</p>' };
    // 号は日付で覚える。新しい号が増えても、読んでいた号のまま
    const ids = all.map((i, k) => (all.findIndex((x) => x.dateKey === i.dateKey) === k ? String(i.dateKey) : `${i.dateKey}#${k}`)), at = Math.max(0, ids.indexOf(v.issue)), { newspaper: n } = all[at], d = (i) => /(\d+)月(\d+)日/.exec(i.dateLabel ?? '')?.slice(1).join('/') ?? i.dateKey;
    // 論文の全文直訳は、新聞の前画面として一段組で出す
    if (v.paper) return { stage, over, mast: `<h1 tabindex="-1">今日の論文${tag()}</h1><nav class="days" aria-label="論文">${btn('paper-back', '新聞へもどる')}</nav>`, aim: ids[at],
      list: `${paperAsk(PAPERS.find((x) => x.id === 'firefly'))}${v.paperHtml ?? '<p class="none">論文を読んでいます…</p>'}<p class="turn">${btn('paper-back', '新聞へもどる')}</p>` };
    return { stage, over, mast: `<h1 tabindex="-1">Muse新聞${tag()}</h1><nav class="days" aria-label="号を選ぶ">${all.map((i, k) => btn('issue', d(i), { id: ids[k] })).join('')}</nav>`, aim: ids[at],
      list: `${trouble()}<ul class="rows">${n.general?.[0] ? story(n.general[0], 'top', true) : ''}${(n.general ?? []).slice(1).map((x, i) => story(x, `g${i}`)).join('')}</ul>${n.ai?.length ? `<h2>AIのこと</h2><ul class="rows">${n.ai.map((x, i) => story(x, `a${i}`)).join('')}</ul>` : ''}${n.yesterday?.length ? `<h2>昨日やったこと</h2><ul class="did">${n.yesterday.map((y) => `<li>${esc(y)}</li>`).join('')}</ul>` : ''}
<p class="turn">${at < all.length - 1 ? btn('issue', `前の号 ${d(all[at + 1])}`, { id: ids[at + 1] }) : '<span></span>'}${at > 0 ? btn('issue', `次の号 ${d(all[at - 1])}`, { id: ids[at - 1] }) : ''}</p>` };
  }

  // ---------------------------------------------------------------- TODO：終わったら、ヒトデのはんこをぽん
  const md = (n) => { const d = now(); d.setDate(d.getDate() + n); return `${d.getMonth() + 1}/${d.getDate()}`; };
  function todo() {
    const row = (t) => { const d = due(t.due, now()), id = String(t.id); if (v.todo === id) { const sat = (6 - now().getDay() + 7) % 7; return `<li class="edit"><form data-form="todo-edit" data-id="${esc(id)}"><input id="todo-edit" name="text" value="${esc(t.text)}" autocomplete="off" aria-label="やること"><p class="pick">${[['今日', md(0)], ['明日', md(1)], ...(sat > 1 ? [['土曜', md(sat)]] : []), ['なし', '']].map(([l, x]) => btn('due', l, { id, due: x }, (d ? /\d+\/\d+/.exec(t.due)?.[0] : '') === x ? 'on' : '')).join('')}<label>日にち<input type="date" data-date="${esc(id)}" value="${d?.date ?? ''}"></label></p><p class="ends">${btn('todo-drop', '消す', { id }, 'red')}<button class="go">これでよし</button></p></form></li>`; }
      return `<li class="${t.done ? 'done' : ''}"><button type="button" class="box" role="checkbox" aria-checked="${!!t.done}" aria-label="${esc(t.text)}" data-do="tick" data-id="${esc(id)}">${art('star_hole', 40, 40, 'hole')}${art('star', 42, 40, 'star')}</button>${btn('todo-edit', `<span>${soft(t.text)}</span>${d && !t.done ? `<em class="${d.late ? 'late' : d.soon ? 'soon' : ''}">${esc(d.words)}</em>` : ''}`, { id }, 'text')}</li>`; };
    const o = data.open(), done = data.done(), late = o.filter((t) => due(t.due, now())?.late).length;
    return { stage: `${o.length ? art('muse_sit', 122, 117, 'muse') : art('muse_yay', 112, 133, 'muse')}${o.length ? head(`やること${tag()}`, o.length, 'つ', late ? `<p class="late">期限すぎが${late}つ</p>` : `<p>${long(now())}</p>`) : head(`やること${tag()}`, null, '', '<p class="big">ぜんぶ終わり！</p>')}`,
      mast: `<form class="new" data-form="todo"><input id="todo-new" name="text" data-draft="todo" value="${esc(data.draft('todo'))}" autocomplete="off" enterkeyhint="done" placeholder="つぎの1つを書く" aria-label="やることを書く"><button class="go">書く</button></form>`,
      list: `${trouble()}<ul>${o.map(row).join('')}</ul>${done.length ? `<details ${v.shelf.has('done') || !o.length ? 'open' : ''} data-shelf="done"><summary>終わったもの <b>${done.length}</b></summary><ul>${done.map(row).join('')}</ul></details>` : ''}${data.sample ? '<p class="note">書いたことは、この端末にだけ残ります。</p>' : ''}` };
  }

  // ---------------------------------------------------------------- GitHub：返事を待つ人のぶんだけ、生き物が札を持ってくる
  function github() {
    const g = data.room.github ?? { items: [] }, all = g.items, wait = all.filter((x) => x.event === '返信'), done = all.filter((x) => x.event !== '返信'), key = data.ghKey, one = wait.find((x) => key(x) === v.item), line = one ? [one, ...wait.filter((x) => x !== one)] : wait;
    const LIMIT = 8, list = v.rest ? line : line.slice(0, LIMIT), tight = line.length > 4;
    const more = (x) => (v.mail === key(x) ? `<div class="more"><p>${esc(x.repo.split('/').pop())} #${esc(x.num)} に${said[x.event] ?? esc(x.event)}</p>${link(x.url, 'GitHubで開く', 'main')}</div>` : '');
    const card = (x) => { const p = pal(x.by), [w, h] = SIZE[p]; return `<li class="${p}${v.mail === key(x) ? ' open' : ''}">${art(`pal_${p}`, w, h, 'pal')}<i class="card"></i>${btn('mail', `<span class="t"><b>${v.fresh?.has(key(x)) ? '<i class="dot" title="新しい"></i>' : ''}${soft(x.title)}</b><small>${esc(x.by)}さん　${esc(x.time)}</small></span>`, { id: key(x) }).replace('<button', `<button aria-expanded="${v.mail === key(x)}"`)}${more(x)}</li>`; };
    const end = (x) => `<li class="${v.mail === key(x) ? 'open' : ''}">${btn('mail', `${x.event === 'merge' ? art('star', 38, 36, 'ic') : art('pal_hermit_sleep', 40, 38, 'ic')}<span class="t"><b>${esc(x.title)}</b><small>${x.event === 'merge' ? 'マージ' : 'クローズ'}　${esc(x.by)}さん　${esc(x.time)}</small></span>`, { id: key(x) }).replace('<button', `<button aria-expanded="${v.mail === key(x)}"`)}${more(x)}</li>`;
    const showWait = v.filter !== 'closed', showDone = v.filter !== 'reply', chip = (k, l, n) => btn('filter', `${l} <b>${n}</b>`, { id: v.filter === k ? 'all' : k }, v.filter === k ? 'on' : '');
    return { stage: wait.length ? `${art('muse_wave', 116, 150, 'muse')}<div class="bubble"><h1 tabindex="-1"><b>${wait.length}</b><span>件、返事を<br>待ってるよ</span></h1></div>${tag()}` : `${art('muse_sleep', 150, 99, 'muse asleep')}${head(`GitHub${tag()}`, null, '', '<p class="big">返事まちは<br>ありません</p>')}`,
      mast: wait.length > 4 ? `<nav class="chips">${chip('reply', '返事まち', wait.length)}${chip('closed', 'おわった', done.length)}</nav>` : '',
      list: `${trouble()}${showWait && line.length ? `<ul class="wait${tight ? ' tight' : ''}">${list.map(card).join('')}</ul>${line.length > list.length ? btn('rest', `のこり ${line.length - list.length}件を見る`, {}, 'rest') : ''}` : v.filter === 'reply' ? '<p class="none">来たら、カモメが手紙を落とします。</p>' : ''}${showDone && done.length ? `<h2>おわった ${done.length}件</h2><ul class="ended">${done.map(end).join('')}</ul>` : ''}${!all.length ? '<p class="none">来たら、カモメが手紙を落とします。</p>' : ''}` };
  }

  // ---------------------------------------------------------------- 定期タスク：時間になると、チンアナゴが砂から顔を出す
  function routine() {
    const all = (data.room.scheduled?.items ?? []).map((s, i) => ({ ...s, id: String(i), at: clockOf(s.cadence) })), t = now(), h = t.getHours() + t.getMinutes() / 60, n = data.next();
    if (!all.length) return { stage: `${thing('routine', 'clockface')}${head(`定期タスク${tag()}`, null, '', '<p class="big">まだありません</p>')}`, mast: '', list: `<p class="none">毎朝7時に、のように頼めます。</p>${btn('talk', 'Museに頼む', { text: '毎朝7時に' }, 'main')}` };
    const timed = all.filter((s) => s.at !== null).sort((a, b) => a.at - b.at), X = (x) => 5 + x / 24 * 90, spot = []; for (const s of timed) { let x = X(s.at); if (spot.length && x - spot.at(-1) < 9) x = spot.at(-1) + 9; spot.push(x); }
    const over = spot.length && spot.at(-1) > 95 ? spot.at(-1) - 95 : 0, eel = (s) => (s.at === n?.at ? 'up' : s.at < h ? 'sleep' : 'low');
    const row = (s) => { const on = v.task === s.id; return `<li class="${on ? 'open' : ''}${s.at !== null && s.at === n?.at ? ' next' : ''}">${btn('task', `<b class="hour${s.at === null ? ' often' : ''}">${s.at === null ? esc(s.cadence) : hm(s.at)}</b><span class="t"><b>${soft(s.name)}</b><small${s.status && s.status !== '実行中' ? ' class="late"' : ''}>${s.status && s.status !== '実行中' ? esc(s.status) : s.at === null ? '1日に何度も' : s.at === n?.at ? 'つぎの番' : s.at < h ? '今日は終わりました' : esc(s.cadence)}</small></span>`, { id: s.id }).replace('<button', `<button aria-expanded="${on}"`)}${on ? `<div class="more"><p>${esc(s.note)}</p><p class="src">${esc(s.cadence)}</p></div>` : ''}</li>`; };
    return { stage: `${thing('routine', 'clockface')}${n ? `<h1 tabindex="-1"><small>つぎは${tag()}</small><b>${hm(n.at)}</b></h1><p>${esc(n.name)}</p>` : head(`定期タスク${tag()}`, all.length, 'つ')}`,
      mast: timed.length ? `<div class="day" role="img" aria-label="1日の流れ。いま${hm(h)}">${timed.map((s, i) => `<span class="${eel(s)}" style="left:${(spot[i] - over).toFixed(1)}%">${art(`eel_${eel(s)}`, 62, 112)}</span>`).join('')}<u class="now" style="left:${X(h).toFixed(1)}%">${art('pal_crab', 38, 33)}<b>いま</b></u>${[0, 6, 12, 18, 24].map((x) => `<small style="left:${X(x)}%">${x}時</small>`).join('')}</div>` : '',
      list: `${trouble()}<ul class="rows">${[...timed, ...all.filter((s) => s.at === null)].map(row).join('')}</ul><p class="talkto">時間や中身は、Museに話せば変えられます。</p>${btn('talk', 'Museに話す', { text: '' }, 'main')}` };
  }

  // ---------------------------------------------------------------- 管理室：Museが箱から候補を持ち上げる
  function cand(c) {
    const s = c.sourceUrl ? link(data.sample ? '' : c.sourceUrl, `${esc(c.sourceName || cite(c.sourceUrl).name)}で読む`) : esc(c.sourceName), rows = [['良い点', c.merit], ['注意', c.caution], ['費用', c.cost], ['入れ方', c.howto]].filter(([, x]) => x), t = v.thread[c.id];
    return `<p>${esc(c.summary)}</p>${rows.length ? `<dl>${rows.map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>` : ''}${s ? `<p class="src">${s}</p>` : ''}<p class="do">${['採用', '保留', '見送り'].map((x) => btn('state', c.state === x ? `${x}中` : x, { id: c.id, state: c.state === x ? '未確認' : x }, `${x === '採用' ? 'main' : ''}${c.state === x ? ' on' : ''}`)).join('')}${btn('consult', '相談する', { id: c.id })}</p>
${v.talk === String(c.id) ? `<div class="thread">${(t ?? []).map((m) => `<p class="${m.who}">${m.who === 'muse' ? '<b>Muse</b>' : ''}${br(m.text)}</p>`).join('')}${t?.length && t.at(-1).who === 'me' ? '<p class="wait">Museの返事を待っています。</p>' : ''}<form data-form="consult" data-id="${esc(c.id)}"><textarea id="consult-${esc(c.id)}" name="text" rows="2" data-draft="consult-${esc(c.id)}" placeholder="この候補について聞く" aria-label="この候補についてMuseに聞く">${esc(data.draft(`consult-${c.id}`))}</textarea><button class="go">送る</button></form></div>` : ''}`;
  }
  function updates() {
    const top = data.pick(), row = (c, big) => { const id = String(c.id), on = v.more.has(id); return `<li class="${on ? 'open' : ''}">${btn('more', `<i class="score">${big ? art('shell_mark', 56, 36) : ''}<b>${esc(c.score)}</b></i><span class="t"><b>${soft(c.title)}</b><small>${c.pendingReply ? '<em class="late">Museの返事待ち</em>' : soft(c.merit || c.summary || '')}</small></span>`, { id }).replace('<button', `<button aria-expanded="${on}"`)}${on ? `<div class="more">${cand(c)}</div>` : ''}</li>`; };
    const shelf = states.map((s) => [s, data.shelf(s)]).filter(([, l]) => l.length), held = v.item ?? (v.shelf.size ? null : v.talk), one = held && data.room.candidates.find((c) => String(c.id) === String(held)), first = one && !top.includes(one) ? [one, ...top] : [...top].sort((a, b) => (String(b.id) === String(v.item)) - (String(a.id) === String(v.item)));
    return { stage: `${art('muse_crate', 150, 190, 'muse')}${top.length ? head(`新しい候補${tag()}`, top.length, 'つ', '<p>数字は、Museのおすすめ度</p>') : head(`管理室${tag()}`, null, '', '<p class="big">見終わりました</p><p>次は明日の朝8時</p>')}`, mast: '',
      list: `${trouble()}${first.length ? `<ul class="pick">${first.map((c) => row(c, true)).join('')}</ul>` : ''}<h2>しまってあるもの</h2>${shelf.map(([s, l]) => `<details data-shelf="${s}" ${v.shelf.has(s) ? 'open' : ''}><summary>${s === '未確認' ? '前からの未確認' : s} <b>${l.length}</b></summary><ul>${v.shelf.has(s) ? l.map((c) => row(c)).join('') : ''}</ul></details>`).join('') || '<p class="none">空です。</p>'}` };
  }

  // ---------------------------------------------------------------- 論文置き場：全文直訳を図・表つき一段組で読む（内部の名前は memo のまま）
  function memo() {
    const one = PAPERS.find((x) => x.id === v.paperId);
    if (one) return { stage: `${art('crab_pencil', 128, 100, 'crab')}${head(`論文置き場${tag()}`, null, '')}`,
      mast: `<h1 tabindex="-1">論文${tag()}</h1><nav class="days" aria-label="論文">${btn('paper-back', '論文置き場へもどる')}</nav>`,
      list: `${paperAsk(one)}<div class="${v.explain ? '' : 'hide-explain'}">${v.paperHtml ?? '<p class="none">論文を読んでいます…</p>'}</div><p class="turn">${btn('paper-back', '論文置き場へもどる')}</p>` };
    return { stage: `${art('crab_pencil', 128, 100, 'crab')}${head(`論文置き場${tag()}`, PAPERS.length, '本')}`, mast: '',
      list: `${trouble()}<ul class="rows">${PAPERS.map((x) => `<li>${btn('open-paper', `${art('icon_book', 50, 50, 'ic')}<span class="t"><b>${soft(x.title)}</b><small>${esc(x.sub)}</small></span>`, { id: x.id })}<div class="more"><p>${esc(x.note)}</p><p>${btn('open-paper', '全文直訳を読む（図・表つき）', { id: x.id }, 'main')}</p></div></li>`).join('')}</ul>` };
  }

  // ---------------------------------------------------------------- とどいた手紙：カモメがくわえてくる
  function letters() {
    const l = data.letters().filter((x) => x.open !== 'letters'), jobs = data.jobs(), one = jobs.find((j) => j.id === v.item), word = { waiting: 'まだ渡していません', sent: '伝えました', working: 'やっています', done: 'できました', failed: 'できませんでした' }, mine = jobs.filter((j) => !j.read && /done|failed/.test(j.state)).length, n = l.length + mine;
    const full = (j) => `<section class="letter"><p class="src">たのんだこと「${esc(j.text)}」</p><h3>${soft(j.result?.title ?? word[j.state])}</h3><p>${br(j.result?.body ?? '')}</p>${j.result?.url ? link(j.result.url, '開く', 'main') : ''}<p class="ends">${btn('job-drop', 'この手紙を捨てる', { id: j.id }, 'red')}${btn('job', 'たたむ', { id: '' })}</p></section>`, face = { done: 'star', failed: 'pal_hermit_sleep', working: 'pal_crab', sent: 'pal_crab', waiting: 'pal_crab' };
    return { stage: `${n ? art('gull', 110, 132, 'gull') : art('muse_read', 92, 133, 'gull')}${n ? head(`まだ見ていない手紙${tag()}`, n, '通') : head(`手紙${tag()}`, null, '', '<p class="big">ぜんぶ<br>読みました</p>')}`, mast: '',
      list: `${trouble()}${one ? full(one) : ''}${l.length ? `<ul class="post">${l.map((x) => `<li>${btn('go', `${art('letter', 64, 43, 'ic')}<span class="t"><b>${soft(x.title)}</b><small>${esc(x.from)}</small></span>`, { open: x.open, item: x.item })}</li>`).join('')}</ul>` : ''}<h2>たのんだこと</h2>${jobs.length ? `<ul class="ended">${jobs.filter((j) => j !== one).map((j) => `<li>${btn('job', `${art(face[j.state] ?? 'pal_crab', 38, j.state === 'done' ? 36 : 32, 'ic')}<span class="t"><b>${!j.read && /done|failed/.test(j.state) ? '<i class="dot"></i>' : ''}${esc(j.result?.title ?? j.text)}</b><small class="${j.state === 'failed' ? 'late' : ''}">${word[j.state] ?? ''}　${when(j.doneAt ?? j.at)}</small></span>`, { id: j.id })}</li>`).join('')}</ul>` : '<p class="none">まだ何も頼んでいません。</p>'}${btn('talk', 'Museに頼む', { text: '' }, 'main')}` };
  }

  // ---------------------------------------------------------------- 押した時
  const load = async (id) => { v.thread[id] = await data.thread(id); again(); }, flip = (k, id) => { v[k] = v[k] === id ? null : id; again(); };
  const acts = {
    issue: ({ id }) => { if (id === v.issue && !v.paper) return again({ aim: true }); v.issue = id; v.story = null; v.paper = false; again({ top: true }); }, story: ({ id }) => flip('story', id),
    paper: () => { v.paper = true; v.paperFrom = 'news'; v.paperHtml = null; again({ top: true }); paperPolling('firefly'); loadPaper(base, 'firefly').then((html) => { v.paperHtml = html ?? '<p class="none">論文の全文が読めませんでした。</p>'; if (v.paper) again(); }); },
    'open-paper': ({ id }) => { v.paperId = id; v.paperFrom = 'memo'; v.paperHtml = null; again({ top: true }); paperPolling(id); loadPaper(base, id).then((html) => { v.paperHtml = html ?? '<p class="none">論文の全文が読めませんでした。</p>'; if (v.paperId === id) again(); }); },
    'explain-toggle': () => { v.explain = !v.explain; again(); },
    'paper-back': () => { clearInterval(paperTimer); v.paper = false; v.paperId = null; v.paperHtml = null; again({ top: true }); },
    'paper-quote': ({ id }) => { const sel = String(globalThis.getSelection?.() ?? '').trim(); if (sel) { data.draft(`paper-quote-${id}`, sel.slice(0, 2000)); again({ focus: `paper-ask-${id}` }); } else toast('まず本文の気になる所を選んでね'); }, mail: ({ id }) => flip('mail', id), task: ({ id }) => flip('task', id), rest: () => { v.rest = true; again(); }, filter: ({ id }) => { v.filter = id; again({ top: true }); }, nowhere: () => toast(data.sample ? '見本なので行き先はありません。' : '行き先が書かれていません。'),
    // はんこが押されるのを見てから、終わったほうへ移す
    tick: ({ id }, b) => { const t = data.room.todos.find((x) => String(x.id) === id); if (!t || b?.dataset.busy) return; const to = !t.done; if (!b) return data.tick(id, to); b.dataset.busy = 1; b.setAttribute('aria-checked', String(to)); b.closest('li')?.classList.toggle('done', to); setTimeout(() => data.tick(id, to), to ? 520 : 200); },
    'todo-edit': ({ id }) => { v.todo = v.todo === id ? null : id; again({ focus: 'todo-edit' }); }, due: ({ id, due: d }) => { const f = document.getElementById('todo-edit'); data.editTodo(id, { due: d, ...(f?.value.trim() ? { text: f.value.trim() } : {}) }); },
    'todo-drop': ({ id }) => { const t = data.room.todos.find((x) => String(x.id) === id); v.todo = null; undo(`「${t.text}」を消しました`, data.dropTodo(id)); },
    more: ({ id }) => { v.more.has(id) ? v.more.delete(id) : v.more.add(id); again(); },
    state: ({ id, state }) => { const c = data.room.candidates.find((x) => String(x.id) === id), was = c.state; if (String(v.item) === id) v.item = null; v.more.delete(id); data.setState(id, state); undo(state === '未確認' ? `「${c.title}」を未確認に戻しました` : `「${c.title}」を${state}にしました`, { undo: () => data.setState(id, was), go() {} }); },
    consult: ({ id }) => { v.talk = v.talk === id ? null : id; if (v.talk) v.more.add(id); again({ focus: v.talk ? `consult-${id}` : null }); if (v.talk) load(id); },
    job: ({ id }) => { v.item = id || null; if (id) data.readJob(id); again({ top: true }); }, 'job-drop': ({ id }) => { v.item = null; data.dropJob(id); again(); }, go: ({ open: n, item }) => open(n, { item }), talk: ({ text }) => talk(text),
  };
  const forms = {
    todo: (text, f) => { data.draft('todo', ''); f.elements.text.value = ''; data.addTodo(text); again({ focus: 'todo-new' }); }, 'todo-edit': (text, f) => { v.todo = null; data.editTodo(f.dataset.id, { text }); },
    consult: async (text, f) => { const id = f.dataset.id; data.draft(`consult-${id}`, ''); f.elements.text.value = ''; if (await data.consult(id, text)) load(id); },
    'paper-ask': async (text, f) => { const id = f.dataset.id, paper = PAPERS.find((x) => x.id === id), quote = f.elements.quote?.value ?? ''; data.draft(`paper-ask-${id}`, ''); data.draft(`paper-quote-${id}`, ''); f.elements.text.value = ''; if (f.elements.quote) f.elements.quote.value = ''; await data.paperAsk(id, paper?.title ?? id, text, quote); paperPolling(id); },
  };
  const see = { github: () => { v.fresh = new Set(data.replies().map(data.ghKey).filter((k) => !data.seen(k))); data.see(...v.fresh); }, news: () => { const i = data.issues()[0]; if (i) data.see(`n:${i.dateKey}`); }, updates: () => data.see(...data.pick().map(data.cKey)), letters: () => { if (v.item) data.readJob(v.item); } };
  return { v, show: { news, todo, github, routine, updates, memo, letters }, acts, forms,
    date: (id, value) => { const m = /^\d+-(\d+)-(\d+)$/.exec(value); data.editTodo(id, { due: m ? `${+m[1]}/${+m[2]}` : '' }); },
    /** 開く直前。手紙の中身が決まっていれば、その1つを上に置いて開いておく */
    enter(name, item) { clearInterval(paperTimer); v.item = item ?? null; v.todo = v.memo = v.paperId = v.talk = v.story = v.task = null; v.paper = false; v.rest = false; v.more.clear(); v.mail = name === 'github' ? v.item : null; if (name === 'updates' && item !== undefined && item !== null) v.more.add(String(item)); if (name === 'news') { const l = data.issues(); v.issue = String((l.find((i) => i.dateKey === item) ?? l[0])?.dateKey ?? ''); } if (name === 'github') v.filter = 'all'; see[name]?.(); } };
}
