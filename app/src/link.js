// 部屋と、本物のMuse（エージェント）をつなぐ所。つながる先はここだけ。
//   つながっていない時も部屋は全部動く。その時の返事は talk.js の短いことば、パネルの中身は見本になる。
//
//   つなぎ方: スペースのページで、部屋を読み込む前に
//     window.MUSE_SPACE = { call: (action, input) => スペースのアクションを呼んで結果を Promise で返す }
//   を置く。使うアクションは roomTalk / roomTurns / roomStatus と、もとからある getroom など。くわしくは「つなぎ方.md」。
//   仕事中かどうかだけなら muse-status.json（{ "working": true, "text": "新聞を作っています", "at": "2026-12-27T10:00:00+09:00" }）を置くだけでもよい。
const FACES = { neutral: 'smile', happy: 'happy', laugh: 'laugh', shy: 'shy_smile', surprised: 'surprised', sad: 'teary', angry: 'sulk', thinking: 'thinking', troubled: 'troubled', sleepy: 'sleepy' };
const JOB = /(調べ|しらべ|検索|まとめ|要約|作って|つくって|書いて|かいて|送って|おくって|登録|追加して|予約|探して|さがして|確認して|教えて|おしえて|翻訳|計算|リマインド|チェックして|やっておいて|お願い|おねがい|頼|たのみ)/;
const OLD = 15 * 60e3;                                  // a status older than this is not believed any more

export function createLink({ life, say, notice = () => {}, space = globalThis.MUSE_SPACE ?? null, statusFile = 'muse-status.json', store: box = globalThis.localStorage } = {}) {
  const heard = { jobs: new Set(), status: new Set(), room: new Set(), reply: new Set() }, tell = (what, ...x) => { for (const f of heard[what] ?? []) f(...x); };
  const KEY = 'muse.link';
  let saved = { turns: [], last: 0 };
  try { saved = { ...saved, ...JSON.parse(box?.getItem(KEY) ?? '{}') }; } catch {}
  const keep = () => { saved.turns = saved.turns.slice(-60); try { box?.setItem(KEY, JSON.stringify(saved)); } catch {} };
  const me = { online: !!space, status: { on: false, text: '', from: null }, pretend: null };
  const online = () => !!space;

  // ---------------------------------------------------------------- what was said and asked. Nothing asked is ever lost: it stays in the list until it is read
  /** state: 'waiting' not handed over yet | 'sent' | 'working' | 'done' | 'failed' */
  const add = turn => { saved.turns.push(turn); keep(); tell('jobs', me.jobs()); return turn; };
  const change = (turn, more) => { Object.assign(turn, more); keep(); tell('jobs', me.jobs()); };
  me.turns = () => saved.turns;
  me.jobs = () => saved.turns.filter(t => t.job);
  me.unread = () => me.jobs().filter(t => (t.state === 'done' || t.state === 'failed') && !t.read).length;
  me.read = id => { const t = saved.turns.find(t => t.id === id); if (t && !t.read) change(t, { read: true }); return t; };
  me.forget = id => { saved.turns = saved.turns.filter(t => t.id !== id); keep(); tell('jobs', me.jobs()); };

  /** The user said something. Muse answers at once with a word and her face; the real answer follows when there is a connection. */
  me.hear = async text => {
    text = String(text ?? '').trim(); if (!text) return null;
    const job = JOB.test(text), turn = add({ id: `r${Date.now().toString(36)}${Math.floor(Math.random() * 1e3)}`, text, job, state: online() ? 'sent' : job ? 'waiting' : 'done', at: new Date().toISOString(), reply: null, result: null, read: !job });
    if (!online()) {
      const r = job ? { text: '聞いたよ。でも、いまは本物のMuseとつながってないの。わすれないように、ここに残しておくね', face: 'troubled', show: 7 } : life.talk.reply(text);
      if (job) { life.react.answer(r.face, 3.5); life.react.look(life.kit.eyeOfViewer, 4); say(r.text, r.show); } else life.ask('say', { text, answer: r });
      change(turn, { reply: [{ emotion: 'neutral', text: r.text }] }); return r;
    }
    if (job) { life.react.answer('determined', 2.4); life.react.look(life.kit.eyeOfViewer, 3); say(life.talk.line('busyask')); }
    else { life.react.answer('thinking', 30); life.react.look(life.kit.eyeOfViewer, 5); }
    await hand(turn); return turn;
  };
  async function hand(turn) { // give it to the agent
    try {
      const past = saved.turns.filter(t => t !== turn && t.reply).slice(-8).map(t => ({ user: t.text, muse: t.reply.map(s => s.text).join('') }));
      const r = await space.call('roomTalk', { text: turn.text, clientId: turn.id, doing: life.line ?? '', mood: life.mind.mood(), history: past });
      change(turn, { server: r?.id ?? r?.data?.id ?? null, state: turn.job ? 'working' : 'sent' }); tries = 0; poll(1200); setStatus();
    } catch (e) {
      change(turn, { state: 'waiting', error: String(e?.message ?? e) }); life.react.left = 0; life.react.answer('awkward', 3);
      if (!turn.told) say(turn.job ? 'うまく渡せなかったの。残しておいて、あとでもう一度やってみるね' : life.talk.reply(turn.text).text); turn.told = true;
      retryAt = Date.now() + Math.min(60e3, 5e3 * 2 ** tries++); poll(5200);
    }
  }

  // ---------------------------------------------------------------- the answers
  let timer = 0, wait = 2500, retryAt = 0, tries = 0;
  const open = () => saved.turns.filter(t => t.server != null && (t.state === 'sent' || t.state === 'working'));
  const poll = ms => { clearTimeout(timer); if (online()) timer = setTimeout(look, ms); };
  async function look() {
    if (globalThis.document?.hidden) { poll(4000); return; }
    const list = open();
    if (retryAt && Date.now() > retryAt) { retryAt = 0; for (const t of saved.turns.filter(t => t.state === 'waiting' && Date.now() - Date.parse(t.at) < 3 * 864e5)) await hand(t); }
    if (list.length) {
      try {
        const r = await space.call('roomTurns', { ids: list.map(t => t.server) }), rows = r?.turns ?? r?.data?.turns ?? [];
        for (const row of rows) { const t = list.find(t => String(t.server) === String(row.id)); if (t) arrived(t, row); }
        wait = Math.min(wait * 1.15, list.some(t => !t.job) ? 4000 : 12000);
      } catch { wait = Math.min(wait * 1.6, 30000); }
    } else wait = 2500;
    if (open().length || retryAt) poll(wait);
  }
  function arrived(turn, row) {
    if (row.segments?.length && !turn.reply) { change(turn, { reply: row.segments, job: turn.job || !!row.job, state: row.job || turn.job ? 'working' : 'done' }); speak(row.segments); }
    if (row.state === 'failed') { change(turn, { state: 'failed', result: { title: turn.text, body: row.error || 'うまくできませんでした。もう一度たのんでみてください。' }, doneAt: new Date().toISOString() }); life.react.answer('teary', 3); say('ごめんね、うまくできなかったの'); notice('memo'); setStatus(); }
    else if (row.result && turn.state !== 'done') { change(turn, { state: 'done', job: true, read: false, result: row.result, doneAt: new Date().toISOString() }); life.request('proud', {}); say(row.result.short || 'できたよ！ 見てみて'); notice('done'); setStatus(); }
  }
  /** Sentences one after another, each with its own face. */
  let speaking = 0;
  function speak(segments) {
    clearTimeout(speaking); const list = [...segments];
    const next = () => { const s = list.shift(); if (!s) return; const seconds = Math.max(2.4, Math.min(9, 1.4 + s.text.length * 0.13)); life.react.answer(FACES[s.emotion] ?? (life.body.has?.(s.emotion) ? s.emotion : s.emotion in FACES ? FACES[s.emotion] : 'smile'), seconds); life.react.look(life.kit.eyeOfViewer, seconds); say(s.text, seconds); tell('reply', s); if (list.length) speaking = setTimeout(next, seconds * 1000); };
    next();
  }
  me.speak = speak;

  // ---------------------------------------------------------------- is the real Muse at work?
  let file = { on: false }, fileNext = 0;
  function setStatus() {
    const job = saved.turns.findLast?.(t => t.job && t.state === 'working');
    const s = me.pretend ? { on: true, text: '貝のパソコンでお仕事中', from: 'pretend' } : job ? { on: true, text: `「${job.text.length > 14 ? job.text.slice(0, 13) + '…' : job.text}」をやっています`, from: 'job' } : file.on ? { on: true, text: file.text || 'お仕事中', from: 'file' } : { on: false, text: '', from: null };
    if (s.on !== me.status.on || s.text !== me.status.text) { me.status = s; tell('status', s); }
    life.working = s;
  }
  async function readStatus() {
    let r = null;
    try {
      if (online()) r = await space.call('roomStatus', {}).then(x => x?.data ?? x);
      else if (statusFile && Date.now() > fileNext) { const a = await fetch(statusFile, { cache: 'no-store' }); if (a.ok) r = await a.json(); else fileNext = Date.now() + 5 * 60e3; }
    } catch { fileNext = Date.now() + 5 * 60e3; }
    const age = r?.at ? Date.now() - Date.parse(r.at) : Infinity;
    file = r?.working && age < OLD && age > -OLD ? { on: true, text: String(r.text ?? '').slice(0, 40) } : { on: false };
    setStatus();
  }
  me.setPretend = on => { me.pretend = on; setStatus(); if (on) life.request('work', {}, { now: life.action !== 'work' }); };
  if (globalThis.setInterval) { setInterval(() => { if (!globalThis.document?.hidden) readStatus(); }, 25e3); readStatus(); if (open().length || saved.turns.some(t => t.state === 'waiting')) { retryAt = Date.now() + 2000; poll(1500); } }

  // ---------------------------------------------------------------- what the six panels show
  me.store = {
    get online() { return online(); },
    /** The room's data as getroom gives it, or null when there is no connection (the panels then show their sample). */
    async load() { if (!online()) return null; const r = await space.call('getroom', {}); return r?.data ?? r; },
    /** addtodo, toggletodo, addmemo, setcandidatestate ...: the names of the space. Without a connection it returns null and the panel keeps the change itself. */
    async act(action, input = {}) { if (!online()) return null; const r = await space.call(action, input); tell('room', action); return r?.data ?? r; },
    jobs: me.jobs, unread: me.unread, read: me.read, forget: me.forget, hear: me.hear,
    /** roomTalk / roomTurns など、部屋の記録を読み直す必要のないアクションをそのまま呼ぶ */
    async call(action, input = {}) { if (!online()) return null; const r = await space.call(action, input); return r?.data ?? r; },
    on: (what, f) => { heard[what]?.add(f); return () => heard[what]?.delete(f); },
  };
  me.on = me.store.on;
  /** For trying it out: hands in a pretended space. */
  me.connect = s => { space = s; me.online = !!s; readStatus(); if (s) { retryAt = 1; poll(300); } };
  return me;
}
