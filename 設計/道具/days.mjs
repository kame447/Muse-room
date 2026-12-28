// Museの暮らしを、ブラウザーなしで早送りする。体、食べ方、読み方は「かかる時間だけ」のまね（stubs.mjs）なので、見た目は分からない。
//   node 設計/道具/days.mjs                                  10時から1時間を、種3つで
//   node 設計/道具/days.mjs --at 06:30 --hours 4 --seeds 1,2,3,4,5
//   node 設計/道具/days.mjs --do read                        その行動だけを40回。半分は途中で呼んで、止まるまでの秒も測る
//   --log を足すと、したことと言ったことを順に出す。--at は --do にも効く（書かなければ 10:00）。--app で、ほかの場所の app/ を見る
// Node 22.15 以上。入れる物はない。生き物はいないので、生き物と遊ぶ行動は相手なしで終わる。
import fs from 'node:fs'; import { registerHooks } from 'node:module'; import { parseArgs } from 'node:util'; import { pathToFileURL, fileURLToPath } from 'node:url'; import { resolve } from 'node:path';
const here = new URL('./', import.meta.url).href;
registerHooks({ resolve(s, c, next) { if (s === 'three') return { url: here + 'three-lite.mjs', shortCircuit: true }; if (/^\.\/(body|eat|read)\.js$/.test(s) && /\/src\/life\.js$/.test(c.parentURL ?? '')) return { url: here + 'stubs.mjs', shortCircuit: true }; return next(s, c); } });
const { values: o } = parseArgs({ options: { app: { type: 'string', default: fileURLToPath(new URL('../../app', import.meta.url)) }, at: { type: 'string', default: '10:00' }, hours: { type: 'string', default: '1' }, seeds: { type: 'string', default: '1,2,3' }, do: { type: 'string' }, log: { type: 'boolean' } } });
const T = await import('three'), J = f => JSON.parse(fs.readFileSync(resolve(o.app, 'models', f))), rig = J('muse_rig.json'), layout = J('room_layout.json'), data = J('props/props.json');
const { createLife } = await import(pathToFileURL(resolve(o.app, 'src/life.js')).href);
const P = () => new T.Vector3(), thing = id => { const g = new T.Object3D('prop_' + id); g.add(new T.Mesh(null, {})); return g; };
const props = { data, size: new Proxy({}, { get: () => 1.5 }), has: () => true, load: async () => {}, thing, food: id => ({ id, ja: data[id].ja, how: data[id].how, info: data[id], group: thing(id), spots: [{ bite: P(), L: P(), R: P() }], stage() {} }), tool: id => ({ group: thing(id), tip: P() }), book: () => ({ group: thing('book') }), spot: P, createCrumbs: () => ({ update() {}, burst() {}, left: 0, near: () => null, eat() {} }), createPuffs: () => ({ update() {}, add() {} }), createBubbles: () => ({ update() {}, add: () => ({ p: P(), v: P() }) }) };
const errors = [], left = [], total = {}, step = 0.1; let inside = 0, seconds = 0; console.error = () => {};

function open(seed, start) { // one room with one life in it
  let s = seed; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 5; i++) rnd();
  const scene = new T.Object3D('scene'), from = Date.parse(`2026-12-28T${o.at}:00`); let life;
  life = createLife(scene, { room: scene, layout, muse: {}, rig, props }, { rnd, now: () => new Date(from + (life?.time ?? 0) * 1000), keep: { load: () => ({}), save() {} }, say: t => { if (o.log && t) console.log(`           「${t}」`); }, log: (t, id) => { if (o.log) console.log(`  ${new Date(from + life.time * 1000).toTimeString().slice(0, 8)} ${id} ${t}`); }, start });
  const bare = life.body.root.children.length, me = { life, now: null, runs: 0 };
  for (const [id, act] of Object.entries(life.acts.all)) { const { run } = act; act.run = function* (how) { // what does she still hold, and how long does it take?
    const more = life.body.root.children.length - bare; if (more > 0) left.push(`${me.last ?? '?'} のあとに ${more} 個`);
    const t = total[id] ??= { times: 0, seconds: 0 }, begun = life.time; t.times++; me.now = id; me.runs++; try { return yield* run(how); } finally { t.seconds += life.time - begun; me.last = id; me.now = null; } }; }
  me.go = time => { for (let t = 0; t < time; t += step) { life.update(step); seconds += step; if (life.error) { errors.push(`${me.now ?? me.last}: ${life.error.stack.split('\n').slice(0, 3).join(' | ')}`); life.error = null; }
    const h = life.body.root.position; if (life.posture === 'stand' && !life.climbing && !life.getDown && life.nav.room(h.x, h.z) < 0) inside += step; } };
  return me;
}
const seeds = o.seeds.split(',').map(Number);
if (o.do) { const room = open(seeds[0], null); if (!room.life.acts.all[o.do]) { console.log(`${o.do} という行動はありません: ${Object.keys(room.life.acts.all).join(' ')}`); process.exit(2); }
  room.go(5); let whole = 0, slow = 0, stopped = 0, stayed = 0; const need = room.life.mind.need, moved = {}; for (let n = 0; n < 40; n++) { const before = total[o.do]?.times ?? 0; room.life.request(o.do); let t = 0; while ((total[o.do]?.times ?? 0) === before && t++ < 600) room.go(step); const stop = n % 2 ? 0.5 + (n * 1.7) % 24 : Infinity; let k = 0, called = 0; const was = { ...need };
    while (room.now === o.do && k < 300) { room.go(step); k += step; if (k >= stop && k - step < stop) { room.life.ask('call'); if (room.life.asked) { called = room.life.time; stopped++; } else stayed++; } } if (called) slow = Math.max(slow, room.life.time - called); else if (stop === Infinity) for (const q in was) moved[q] = (moved[q] ?? 0) + (need[q] - was[q]) / 20; if (k >= 300) errors.push(`${o.do}: 300秒たっても終わりません`); if (stop === Infinity) whole += k; }
  console.log(`${o.do} を40回（20回は途中で呼んだ）。止めない時の長さは平均 ${(whole / 20).toFixed(1)}秒\n  呼ぶと手を止めたのが${stopped}回、止まるまで長くて ${slow.toFixed(1)}秒。その場で返事をして続けたのが${stayed}回（座っている時、手に物がある時、寝ている時）`);
  const JA = { energy: '元気', food: 'すき具合', fun: '楽しさ', company: '人といた感じ' }; console.log('  1回での気持ちの動き（0〜100 のうち）: ' + Object.entries(moved).map(([q, v]) => `${JA[q] ?? q} ${v > 0 ? '+' : ''}${v.toFixed(1)}`).join('、'));
} else { for (const s of seeds) open(s, null).go(+o.hours * 3600);
  const h = +o.hours * seeds.length; console.log(`${o.at} から ${o.hours} 時間を、種 ${o.seeds} で。1時間あたり:`);
  for (const [id, t] of Object.entries(total).sort((a, b) => b[1].seconds - a[1].seconds)) console.log(`  ${id.padEnd(9)} ${(t.times / h).toFixed(1).padStart(5)}回 ${(t.seconds / 60 / h).toFixed(1).padStart(5)}分`);
  const all = open(seeds[0], null).life.acts.all; console.log('  0回: ' + (Object.keys(all).filter(id => !total[id]).join(' ') || 'なし')); }
const say = (what, bad) => console.log(`${bad.length ? 'だめ' : 'OK  '} ${what}${bad.length ? ': ' + [...new Set(bad)].slice(0, 8).join('\n       ') : ''}`), miss = globalThis.__missing ?? { clip: [], face: [] };
say('例外で終わった行動がない', errors); say('muse_rig.json にない動きを呼んでいない', [...miss.clip]); say('muse_rig.json にない表情を呼んでいない', [...miss.face]); say('行動が終わったあと、手に物が残っていない', left); say('家具の中を歩いていない', inside > 1 ? [`${inside.toFixed(0)}秒（全部で${seconds.toFixed(0)}秒のうち）`] : []);
process.exit(errors.length || miss.clip.size || miss.face.size || left.length || inside > 1 ? 1 : 0);
