// 家具を1つ、横に動かす。モデル（room_all.glb）と配置表（room_layout.json）を、同じだけ動かす。
//   node 設計/道具/move.mjs                       動かせる家具の名前と場所、配置表の名前を並べる
//   node 設計/道具/move.mjs plant2 -4.3 1.1 blocked.plant2 anchors.plant2
//     家具の名前（番号の前まで。同じ名前が2つ以上ある時は番号まで）、新しい x と z、いっしょに動かす配置表の名前
//   node 設計/道具/move.mjs desk+stool+woven_mat+laptop+desk_lamp+pc_pad+pc_mouse -0.83 -1.4 blocked.desk blocked.stool anchors.work levels.desk_mat devices.laptop
//     + でつなぐと、1つ目が新しい場所へ行き、残りは同じだけ動く
// 高さと向きは変えない。立つ所（anchors）も同じだけ動くので、壁や仕切りの向こうに出ないかを、あとで ways.mjs で見る。
// 先に計算した room_ways.bin は、room_all.glb の大きさが記録と違えば使われない。大きさが同じになった時は、ここで変えておく。--app で、ほかの場所の app/ を直す。
import fs from 'node:fs'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url'; import { resolve } from 'node:path';
const args = process.argv.slice(2), k = args.indexOf('--app'), app = k < 0 ? fileURLToPath(new URL('../../app', import.meta.url)) : args.splice(k, 2)[1], at = f => resolve(app, 'models', f);
const raw = fs.readFileSync(at('room_all.glb')), packed = raw[0] === 0x1f, b = packed ? zlib.gunzipSync(raw) : raw, n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), layout = JSON.parse(fs.readFileSync(at('room_layout.json')));
const tops = j.scenes[0].nodes.map(i => j.nodes[i]), short = o => o.name.replace(/\.\d+$/, ''), [name, x, z, ...also] = args;
if (!name) { for (const o of tops) console.log(o.name.padEnd(20), (o.translation ?? [0, 0, 0]).map(v => v.toFixed(2)).join(' ')); console.log('blocked:', Object.keys(layout.blocked).join(' ')); for (const k of ['anchors', 'levels', 'devices']) console.log(k + ':', Object.keys(layout[k]).join(' ')); process.exit(); }
const pieces = name.split('+').map(one => { const hit = tops.filter(o => short(o) === one || o.name === one); if (hit.length !== 1 || !hit[0].translation) { console.error(`${one} は動かせません（見つかった数 ${hit.length}）: ${hit.map(o => o.name).join(' ')}`); process.exit(2); } return hit[0]; });
const to = [+x, +z]; if (to.some(Number.isNaN)) { console.error('新しい x と z を数字で書いてください'); process.exit(2); }
const from = pieces[0].translation, dx = to[0] - from[0], dz = to[1] - from[2], r = v => Math.round(v * 1e4) / 1e4, slide = p => [r(p[0] + dx), p[1], r(p[2] + dz)], three = p => { p.three.position = slide(p.three.position); if (p.blender?.loc) p.blender.loc = [r(p.blender.loc[0] + dx), r(p.blender.loc[1] - dz), p.blender.loc[2]]; };
const foot = s => (s.length === 3 ? [r(s[0] + dx), r(s[1] + dz), s[2]] : [r(s[0] + dx), r(s[1] + dz), r(s[2] + dx), r(s[3] + dz)]);
for (const path of also) { const [where, key] = path.split('.'), l = layout[where]; if (!l?.[key]) { console.error(`配置表に ${path} はありません`); process.exit(2); }
  if (where === 'blocked') l[key] = foot(l[key]); else if (where === 'levels') l[key].at = foot(l[key].at); else if (where === 'anchors') three(l[key]); else if (where === 'devices') { const d = l[key]; d.center = slide(d.center); if (d.camera?.target) d.camera.target = slide(d.camera.target); for (const c in d.corners) d.corners[c] = slide(d.corners[c]); } else { console.error(`${path} は動かせません（blocked、anchors、levels、devices だけ）`); process.exit(2); } }
const old = [...from], near = (p, x, z) => Math.hypot(p[0] - x, p[1] - z), mid = s => s.length === 3 ? s : [(s[0] + s[2]) / 2, (s[1] + s[3]) / 2], left = [...Object.entries(layout.blocked).filter(([k, s]) => !also.includes('blocked.' + k) && near(mid(s), old[0], old[2]) < 0.45).map(([k]) => 'blocked.' + k), ...Object.entries(layout.anchors).filter(([k, a]) => !also.includes('anchors.' + k) && near([a.three.position[0], a.three.position[2]], old[0], old[2]) < 0.9).map(([k]) => 'anchors.' + k)];
const was = pieces.map(o => [...o.translation]); for (const o of pieces) { const place = layout.placements?.find(p => p.node === o.name); if (place) three(place); o.translation = slide(o.translation); }
const build = pad => { let t = Buffer.from(JSON.stringify(j) + ' '.repeat(pad)); t = Buffer.concat([t, Buffer.alloc((4 - t.length % 4) % 4, 32)]); const head = Buffer.from(b.subarray(0, 20)), whole = Buffer.concat([head, t, b.subarray(20 + n)]); whole.writeUInt32LE(whole.length, 8); whole.writeUInt32LE(t.length, 12); return packed ? zlib.gzipSync(whole, { level: 9 }) : whole; };
let mark = -1; if (fs.existsSync(at('room_ways.bin'))) { let w = fs.readFileSync(at('room_ways.bin')); if (w[0] === 0x1f && w[1] === 0x8b) w = zlib.gunzipSync(w); mark = JSON.parse(w.subarray(4, 4 + w.readUInt32LE(0))).mark; } let out = build(0); for (let pad = 64; out.length === mark; pad += 64) out = build(pad);
const text = fs.readFileSync(at('room_layout.json'), 'utf8').split('\n'), fresh = JSON.stringify(layout, null, 1).split('\n'), plain = l => l.replace(/(\d+\.\d+)/g, v => String(+v)); // lines that say the same stay as they were
fs.writeFileSync(at('room_all.glb'), out); fs.writeFileSync(at('room_layout.json'), fresh.length === text.filter(Boolean).length ? fresh.map((l, i) => (plain(text[i]) === plain(l) ? text[i] : l)).join('\n') + (text.at(-1) === '' ? '\n' : '') : fresh.join('\n') + '\n');
pieces.forEach((o, i) => console.log(`${o.name}: ${was[i].map(r).join(' ')} -> ${o.translation.map(r).join(' ')}`)); console.log(`配置表で動かした物: ${also.join(' ') || 'なし'}`);
if (left.length) console.log(`すぐそばにあって、動かしていない名前: ${left.join(' ')}。この家具の物なら、元の場所に戻してから、いっしょに書いて動かし直す`);
console.log('次に: node 設計/道具/ways.mjs');
