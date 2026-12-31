// パネルとデータのあいだ。画面はここだけを見る。つながっていれば store（link.js）を通して本物に、
// いなければ見本に書く。書いたことはすぐ画面に出し、渡せなかったら元に戻して知らせる。
import { sample, key } from './sample.js';
import { PAPERS } from './paper.js';
const W = '日月火水木金土', KEY = 'muse.panels';
export const names = { news: 'Muse新聞', todo: 'TODO', github: 'GitHub通知', routine: '定期タスク', updates: 'アップデート管理室', memo: '論文置き場' };
export const order = Object.keys(names);
export const states = ['未確認', '相談中', '採用', '保留', '見送り', '反映済み'];
const days = (a, b) => Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
export const long = (d) => `${d.getMonth() + 1}月${d.getDate()}日（${W[d.getDay()]}）`;
/** '1/15締切' などから日付を取り出し、「明日まで」「2日すぎ」に言いかえる */
export function due(text, now = new Date()) {
  const m = /(\d{1,2})\/(\d{1,2})/.exec(text ?? ''); if (!m) return text ? { words: text, late: false, n: 999 } : null;
  let d = new Date(now.getFullYear(), m[1] - 1, +m[2]); const off = days(now, d); if (off < -180) d = new Date(now.getFullYear() + 1, m[1] - 1, +m[2]); if (off > 185) d = new Date(now.getFullYear() - 1, m[1] - 1, +m[2]);
  const n = days(now, d); return { n, late: n < 0, soon: n >= 0 && n < 2, date: key(d), words: n < 0 ? `${-n}日すぎ` : n === 0 ? '今日まで' : n === 1 ? '明日まで' : n < 7 ? `${W[d.getDay()]}曜まで` : `${m[1]}/${m[2]}まで` };
}
export const when = (iso) => { const d = new Date(iso), n = days(d, new Date()); return Number.isNaN(+d) ? '' : n <= 0 ? '今日' : n === 1 ? '昨日' : n < 7 ? `${n}日前` : `${d.getMonth() + 1}/${d.getDate()}`; };
/** '毎日 8:00ごろ' の時刻。1日に決まった時刻がなければ null */
export const clockOf = (cadence) => { const m = /(\d{1,2})[:：時](\d{2})?/.exec(cadence ?? ''); return m && !/時間/.test(cadence.slice(m.index, m.index + 4)) ? +m[1] + (+m[2] || 0) / 60 : null; };
export const hm = (h) => `${Math.floor(h)}:${String(Math.round(h % 1 * 60)).padStart(2, '0')}`;
export const cite = (s = '') => { const m = /^(.*?)\s*(https?:\/\/\S+)?\s*$/s.exec(s); return { name: m[1] || (m[2] ? new URL(m[2]).hostname.replace(/^www\./, '') : ''), url: m[2] ?? '' }; };

export function createData(store = null, { now = () => new Date(), box = globalThis.localStorage } = {}) {
  const heard = new Set(), tell = (what = 'change') => heard.forEach((f) => f(what));
  let saved = { drafts: {}, seen: {} }; try { saved = { ...saved, ...JSON.parse(box?.getItem(KEY) ?? '{}') }; } catch { /* 読めなければ初めから */ }
  const keep = () => { try { box?.setItem(KEY, JSON.stringify(saved)); } catch { /* 残せない場所でも動く */ } };
  const base = sample(), me = { room: null, sample: true, ready: false, trouble: '', given: false, outside: null }; // given: 天気が getroom の返事に入っていた。outside: weather.js が調べた天気。given の時は使わない
  const pretend = () => { me.sample = true; me.given = false; me.room = { ...base, weather: me.outside, ...(saved.mine ?? {}), candidates: base.candidates.map((c) => ({ ...c, ...(saved.states?.[c.id] ? { state: saved.states[c.id] } : {}) })) }; };
  const mine = () => { if (me.sample) { saved.mine = { todos: me.room.todos, memos: me.room.memos }; keep(); } };
  me.on = (f) => { heard.add(f); return () => heard.delete(f); };
  me.load = async () => {
    try { const r = await store?.load?.(); if (r) { const memos = r.memos ?? list(await store.act('listmemos', {}).catch(() => null), 'memos'); me.room = { ...r, memos: memos ?? [], weather: r.weather ?? me.outside, jobs: null }; me.given = !!r.weather; me.sample = false; me.trouble = ''; } else pretend(); }
    catch { if (!me.room) pretend(); me.trouble = 'いまはMuseの記録を読めません。前に見たものを出しています。'; }
    me.ready = true; tell(); return me;
  };
  const list = (r, k) => (Array.isArray(r) ? r : r?.[k] ?? r?.data?.[k] ?? r?.data ?? null);
  // 書く：先に画面を変え、渡せなければ戻す
  async function write(action, input, undo) {
    mine(); tell(); if (me.sample || !store?.act) return true;
    try { const r = await store.act(action, input); if (r && r.ok === false) throw new Error(r.error); quiet(); return r ?? true; }
    catch { undo?.(); mine(); tell(); tell('failed'); return false; }
  }
  let soon = 0; const quiet = () => { clearTimeout(soon); soon = setTimeout(() => me.load(), 1200); };
  const own = (k, id) => me.room[k].find((x) => String(x.id) === String(id))?.id ?? id; // 画面からは文字で来るので、元の番号に戻して渡す
  const swap = (k, v) => { const was = me.room[k]; me.room[k] = v; return () => { me.room[k] = was; }; };

  // ---- 読む
  const seen = (k) => !!saved.seen[k], see = (...k) => { let any = false; for (const x of k) if (!saved.seen[x]) { saved.seen[x] = 1; any = true; } if (any) { const all = Object.keys(saved.seen); if (all.length > 400) for (const x of all.slice(0, all.length - 400)) delete saved.seen[x]; keep(); tell('seen'); } };
  const ghKey = (g) => `g:${g.repo}#${g.num}@${g.time}`, cKey = (c) => `c:${c.id}`;
  Object.assign(me, {
    see, seen, ghKey, cKey, now,
    draft: (k, v) => { if (v === undefined) return saved.drafts[k] ?? ''; if (v) saved.drafts[k] = v; else delete saved.drafts[k]; keep(); },
    open: () => me.room.todos.filter((t) => !t.done).sort((a, b) => (due(a.due, now())?.n ?? 998) - (due(b.due, now())?.n ?? 998)),
    done: () => me.room.todos.filter((t) => t.done),
    replies: () => me.room.github.items.filter((g) => g.event === '返信'),
    issues: () => { const all = [...(me.room.newspaperIssues ?? [])].sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1)); return all.length ? all : me.room.newspaper ? [{ dateKey: 'now', dateLabel: me.room.newspaper.dateLabel ?? '', newspaper: me.room.newspaper }] : []; },
    /** 先に見る少しだけ：いちばん新しい日の候補と80点以上から3つまで。残りは棚へ */
    pick: () => { const c = me.room.candidates.filter((x) => x.state === '未確認'), last = c.reduce((m, x) => (x.fetched > m ? x.fetched : m), ''); return c.filter((x) => x.score >= 80 || x.fetched === last).sort((a, b) => b.score - a.score).slice(0, 3); },
    shelf: (state) => { const top = new Set(me.pick().map((c) => c.id)); return me.room.candidates.filter((c) => c.state === state && !top.has(c.id)).sort((a, b) => b.score - a.score); },
    next: () => { const h = now().getHours() + now().getMinutes() / 60; return me.room.scheduled.items.map((s) => ({ ...s, at: clockOf(s.cadence) })).filter((s) => s.at !== null).sort((a, b) => ((a.at - h + 24) % 24 || 24) - ((b.at - h + 24) % 24 || 24))[0] ?? null; },
    jobs: () => [...(me.sample && !(store?.jobs?.() ?? []).length ? (saved.jobs ?? base.jobs) : store?.jobs?.() ?? [])].sort((a, b) => ((a.doneAt ?? a.at) < (b.doneAt ?? b.at) ? 1 : -1)),
    /** 届いてまだ見ていない知らせ。部屋の手紙に気づかなくても、ここから全部たどれる */
    letters: () => [
      ...me.jobs().filter((j) => !j.read && (j.state === 'done' || j.state === 'failed')).map((j) => ({ open: 'letters', item: j.id, title: j.result?.title ?? j.text, from: j.state === 'failed' ? 'うまくできなかったこと' : 'たのんだこと', key: `j:${j.id}` })),
      ...me.replies().filter((g) => !seen(ghKey(g))).map((g) => ({ open: 'github', item: ghKey(g), title: g.title, from: `${g.by}さんの返信`, key: ghKey(g) })),
      ...me.issues().slice(0, 1).filter((i) => !seen(`n:${i.dateKey}`)).map((i) => ({ open: 'news', item: i.dateKey, title: i.newspaper.general?.[0]?.headline ?? '新しい号', from: '今朝の号', key: `n:${i.dateKey}` })),
      ...me.room.candidates.filter((c) => c.state === '未確認' && c.score >= 80 && !seen(cKey(c))).map((c) => ({ open: 'updates', item: c.id, title: c.title, from: `${c.score}点の候補`, key: cKey(c) })),
    ],

    // ---- 書く
    addTodo: (text, day = '') => { const t = { id: `n${Date.now()}`, text, due: day, done: false, short: text }; return write('addtodo', { text, due: day }, swap('todos', [...me.room.todos, t])); },
    tick: (id, done) => write('toggletodo', { id: own('todos', id), done }, swap('todos', me.room.todos.map((t) => (String(t.id) === String(id) ? { ...t, done } : t)))),
    editTodo: (id, more) => { const undo = swap('todos', me.room.todos.map((t) => (String(t.id) === String(id) ? { ...t, ...more, short: more.text ?? t.short } : t))); return write('settodos', { todos: me.room.todos }, undo); },
    dropTodo: (n) => { const id = own('todos', n), undo = swap('todos', me.room.todos.filter((t) => String(t.id) !== String(id))); mine(); tell(); return { undo: () => { undo(); mine(); tell(); }, go: () => (me.sample ? true : write('deletetodo', { id }, undo)) }; },
    addMemo: (text) => write('addmemo', { text }, swap('memos', [{ id: `n${Date.now()}`, text, updatedAt: new Date().toISOString() }, ...me.room.memos])),
    editMemo: (id, text) => write('updatememo', { id: own('memos', id), text }, swap('memos', me.room.memos.map((m) => (String(m.id) === String(id) ? { ...m, text, updatedAt: new Date().toISOString() } : m)))),
    dropMemo: (n) => { const id = own('memos', n), undo = swap('memos', me.room.memos.filter((m) => String(m.id) !== String(id))); mine(); tell(); return { undo: () => { undo(); mine(); tell(); }, go: () => (me.sample ? true : write('deletememo', { id }, undo)) }; },
    setState: (id, state) => { const undo = swap('candidates', me.room.candidates.map((c) => (String(c.id) === String(id) ? { ...c, state } : c))); if (me.sample) { (saved.states ??= {})[id] = state; keep(); } return write('setcandidatestate', { id: own('candidates', id), state }, undo); },
    // 相談：候補ごと。返事はMuseが後から書く
    async thread(id) { if (me.sample || !store?.act) return saved.talks?.[id] ?? []; const r = await store.act('getthread', { candidateId: own('candidates', id) }).catch(() => null); return (list(r, 'messages') ?? []).map((m) => ({ who: /muse|assistant|agent/i.test(m.role ?? m.author ?? m.from ?? '') ? 'muse' : 'me', text: m.text ?? m.body ?? m.message ?? '', at: m.createdAt ?? m.at ?? '' })); },
    async consult(id, text) { const c = me.room.candidates.find((x) => String(x.id) === String(id)); if (c && c.state === '未確認') me.setState(id, '相談中'); if (me.sample || !store?.act) { ((saved.talks ??= {})[id] ??= []).push({ who: 'me', text, at: new Date().toISOString() }); keep(); tell(); return true; } try { await store.act('postconsultmessage', { candidateId: own('candidates', id), text }); quiet(); return true; } catch { tell('failed'); return false; } },
    // 論文の質問：論文ごとに履歴をこの端末に残し、roomTalkで本物のMuseに聞く。返事はroomTurnsで受け取る
    paperTalks: (id) => saved.paperTalks?.[id] ?? [],
    async paperAsk(id, title, text, quote = '') {
      const entry = { q: text, quote: quote.trim(), at: new Date().toISOString(), server: null, reply: '', state: 'waiting' };
      ((saved.paperTalks ??= {})[id] ??= []).push(entry); keep(); tell();
      const call = store?.call ?? store?.act;
      if (me.sample || !call) { entry.state = 'done'; entry.reply = 'いまは本物のMuseとつながっていないので、質問はここに残しておくね。つながったら、もう一度送ってみて。'; keep(); tell(); return entry; }
      const past = (saved.paperTalks[id] ?? []).filter((x) => x !== entry && x.reply).slice(-6).map((x) => ({ user: x.q, muse: x.reply }));
      const body = `【論文の質問】「${title}」を読んでいます。${entry.quote ? `\n気になった文章：「${entry.quote}」` : ''}\n質問：${text}\n（部屋の論文置き場から聞いています。回答はこの画面に表示されるので、論文の文脈で簡潔に答えてください）`;
      try {
        const r = await call.call(store, 'roomTalk', { text: body, clientId: `paper-${id}-${Date.now().toString(36)}`, doing: '論文を読んでいます', mood: '', history: past });
        entry.server = r?.id ?? r?.data?.id ?? null; entry.state = entry.server != null ? 'sent' : 'waiting';
      } catch { entry.state = 'failed'; entry.reply = 'うまく送れませんでした。もう一度ためしてみて。'; }
      keep(); tell(); return entry;
    },
    /** 返事待ちの質問をroomTurnsで確かめる。まだ待っているものが残ればtrue */
    async paperPoll(id) {
      const call = store?.call ?? store?.act, rows = (saved.paperTalks?.[id] ?? []).filter((x) => x.server != null && (x.state === 'sent' || x.state === 'waiting'));
      if (!rows.length || !call) return false;
      try {
        const r = await call.call(store, 'roomTurns', { ids: rows.map((x) => x.server) }), turns = r?.turns ?? r?.data?.turns ?? [];
        let changed = false;
        for (const row of turns) {
          const e = rows.find((x) => String(x.server) === String(row.id)); if (!e) continue;
          const seg = (row.segments ?? []).map((x) => x.text).join('');
          if (seg && seg !== e.reply) { e.reply = seg; changed = true; }
          if (row.result?.body && row.result.body !== e.reply) { e.reply = row.result.body; changed = true; }
          if (row.state === 'failed') { e.state = 'failed'; e.reply ||= row.error || 'うまくできませんでした。もう一度聞いてみて。'; changed = true; }
          else if (row.state === 'done' || (seg && !row.job)) { if (e.state !== 'done') { e.state = 'done'; changed = true; } }
        }
        if (changed) { keep(); tell(); }
      } catch { /* 次の確認でまた見る */ }
      return (saved.paperTalks?.[id] ?? []).some((x) => x.server != null && (x.state === 'sent' || x.state === 'waiting'));
    },
    readJob(id) { if (store?.jobs?.().some((j) => j.id === id)) store.read(id); else { saved.jobs = (saved.jobs ?? base.jobs).map((j) => (j.id === id ? { ...j, read: true } : j)); keep(); tell('seen'); } },
    dropJob(id) { if (store?.jobs?.().some((j) => j.id === id)) store.forget(id); else { saved.jobs = (saved.jobs ?? base.jobs).filter((j) => j.id !== id); keep(); tell(); } },
    askJob(text) { saved.jobs = [{ id: `a${Date.now()}`, text, state: 'waiting', at: new Date().toISOString(), read: true, result: null }, ...(saved.jobs ?? base.jobs)]; keep(); tell(); },
  });
  Object.defineProperty(me, 'waiting', { get() { return me.room ? { github: me.replies().filter((g) => !seen(ghKey(g))).length, updates: me.pick().filter((c) => !seen(cKey(c))).length, todo: me.open().length, letters: me.letters().length } : { github: 0, updates: 0, todo: 0, letters: 0 }; } });
  // 開く前に読める一言。長いほうはパソコン、短いほうは満ち潮
  me.fact = {
    news: () => (me.issues()[0] ? (seen(`n:${me.issues()[0].dateKey}`) ? '読みました' : '今朝の号') : 'まだ届いていません'),
    todo: () => { const o = me.open(), late = o.filter((t) => due(t.due, now())?.late).length; return !o.length ? 'ぜんぶ終わり' : late ? `あと${o.length}つ、${late}つすぎ` : `あと${o.length}つ`; },
    github: () => { const n = me.replies().length, w = me.waiting.github; return w ? `新しい返信 ${w}` : n ? `返信 ${n}` : '返信なし'; },
    routine: () => { const n = me.next(); return n ? `次は${hm(n.at)}` : me.room.scheduled.items.length ? `${me.room.scheduled.items.length}つ` : 'まだなし'; },
    updates: () => { const n = me.pick().length; return n ? `候補 ${n}` : '見終わりました'; },
    memo: () => `論文 ${PAPERS.length}本`,
  };
  store?.on?.('jobs', () => tell('seen')); store?.on?.('room', () => quiet());
  return me;
}
