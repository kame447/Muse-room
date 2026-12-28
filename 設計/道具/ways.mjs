// Museの歩く道を、ブラウザーなしで調べる。家具を動かしたあとに使う。
//   node 設計/道具/ways.mjs            ラグから、それぞれの場所まで歩けるか。モデルと配置表の場所が合っているか
//   node 設計/道具/ways.mjs --map      上から見た図も出す（上が窓の側、左が高い床の側。. は歩ける所、# は家具、+ は体がぎりぎりの所）。上の数字が x、左の数字が z
// 見ないもの: 高さ、壁に掛けた物、向き、座る高さ、焼き込んだ影。
// Node 22.15 以上。入れる物はない。--app で、ほかの場所の app/ を見る。
import fs from 'node:fs'; import zlib from 'node:zlib'; import { registerHooks } from 'node:module'; import { parseArgs } from 'node:util'; import { pathToFileURL, fileURLToPath } from 'node:url'; import { resolve } from 'node:path';
const here = new URL('./', import.meta.url).href; registerHooks({ resolve: (s, c, next) => s === 'three' ? { url: here + 'three-lite.mjs', shortCircuit: true } : next(s, c) });
const { values: o } = parseArgs({ options: { app: { type: 'string', default: fileURLToPath(new URL('../../app', import.meta.url)) }, map: { type: 'boolean' } } });
const T = await import('three'), { createNav } = await import(pathToFileURL(resolve(o.app, 'src/nav.js')).href), layout = JSON.parse(fs.readFileSync(resolve(o.app, 'models/room_layout.json')));
const nav = createNav(T, layout), at = k => new T.Vector3().fromArray(layout.anchors[k].three.position), rug = at('rug'), SEATS = ['work', 'sleep', 'meal', 'sofa', 'kitchen']; let bad = 0;
const say = (ok, text) => { if (!ok) bad++; console.log((ok ? 'OK   ' : 'だめ ') + text); };
for (const k of Object.keys(layout.anchors)) { const p = at(k); if (SEATS.includes(k)) continue; // seats lie inside their furniture: days.mjs walks to them
  let least = 9; for (const part of nav.route(rug, p)) for (let i = 1; i < (part.walk?.length ?? 0); i++) { const a = part.walk[i - 1], b = part.walk[i], n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.04)); for (let q = 0; q <= n; q++) least = Math.min(least, nav.room(a.x + (b.x - a.x) * q / n, a.z + (b.z - a.z) * q / n)); }
  const free = nav.room(p.x, p.z); say(free > 0 && least > 0, `${k.padEnd(10)} 立つ所のまわりの空き ${free.toFixed(2)}、道のいちばん狭い所 ${least === 9 ? '-' : least.toFixed(2)}`); }
const raw = fs.readFileSync(resolve(o.app, 'models/room_all.glb')), b = raw[0] === 0x1f ? zlib.gunzipSync(raw) : raw, j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))), NAMES = { monstera: 'plant', chair_muse: 'chair_rattan', chair_guest: 'chair_blue', lamp_bed: 'jelly_lamp.12', lamp_sofa: 'jelly_lamp.14', castle: null, floor_books: null, driftwood: null };
const top = name => name && j.scenes[0].nodes.map(i => j.nodes[i]).find(n => n.translation && (n.name === name || n.name.replace(/\.\d+$/, '') === name));
for (const [k, s] of Object.entries(layout.blocked)) { const node = top(k in NAMES ? NAMES[k] : k); if (!node) continue;
  const [x, , z] = node.translation, off = s.length === 3 ? Math.hypot(x - s[0], z - s[1]) - s[2] : Math.max(s[0] - x, x - s[2], s[1] - z, z - s[3]); if (off > 0.02) say(false, `${k}: モデルは (${x.toFixed(2)}, ${z.toFixed(2)})、配置表の足もとは [${s.join(', ')}]。ずれています`); }
// what belongs together, and how far apart it may stand: a little more than in the room as it was made
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]), pair = (what, a, b, far) => { if (a && b && flat(a, b) > far) say(false, `${what}: ${flat(a, b).toFixed(2)} 離れています（いまの部屋では ${far} まで）。片方だけ動かしていませんか`); };
for (const [k, name, far] of [['work', 'stool', 0.3], ['sleep', 'bed', 0.5], ['meal', 'chair_rattan', 0.3], ['sofa', 'sofa', 0.4], ['kitchen', 'step_stool', 0.5], ['bookshelf', 'bookshelf', 1.1], ['plant', 'plant', 1.6], ['plant2', 'plant2', 1.1], ['rug', 'rug', 0.5], ['aquarium', 'aquarium', 1.7]]) pair(`anchors.${k} と ${name}`, layout.anchors[k]?.three.position, top(name)?.translation, far);
for (const [a, b, far] of [['laptop', 'desk', 0.6], ['stool', 'desk', 1.1], ['pc_mouse', 'desk', 0.8], ['pc_pad', 'desk', 0.8], ['desk_lamp', 'desk', 1.2], ['chair_rattan', 'dining', 1.2], ['chair_blue', 'dining', 1.2], ['dev_paper', 'dining', 0.6]]) pair(`${a} と ${b}`, top(a)?.translation, top(b)?.translation, far);
pair('devices.laptop と laptop', layout.devices?.laptop?.center, top('laptop')?.translation, 0.4);
if (!bad) console.log('OK   モデルと配置表の場所が合っている。いっしょに動く物も、そろっている');
if (o.map) { const [nx, nz, cell] = nav.size, SIGN = { work: 'W', sleep: 'Z', meal: 'M', sofa: 'S', window: 'O', aquarium: 'A', kitchen: 'K', bookshelf: 'B', plant: 'P', plant2: 'Q', rug: 'R' }, marks = {}, cols = Math.ceil(nx / 2); // one sign: 0.16 wide, 0.24 deep
  for (const k of Object.keys(layout.anchors)) { const p = at(k); marks[`${Math.floor((p.x - nav.minX) / cell / 2)},${Math.floor((p.z - nav.minZ) / cell / 3)}`] = SIGN[k] ?? '?'; }
  let rule = ''; for (let v = Math.ceil(nav.minX); v <= nav.minX + nx * cell; v++) rule = rule.padEnd(6 + Math.round((v - nav.minX) / cell / 2 - 0.5) - (v < 0 ? 1 : 0)) + v; console.log(rule);
  for (let z = 0; z * 3 < nz; z++) { let line = (nav.minZ + (z * 3 + 1.5) * cell).toFixed(1).padStart(5) + ' '; for (let x = 0; x < cols; x++) { const d = nav.room(nav.minX + (x * 2 + 1) * cell, nav.minZ + (z * 3 + 1.5) * cell); line += marks[`${x},${z}`] ?? (d < 0 ? '#' : d < 0.29 ? '+' : '.'); } console.log(line); } console.log(Object.keys(layout.anchors).map(k => `${SIGN[k] ?? '?'}=${k}`).join(' ')); }
process.exit(bad ? 1 : 0);
