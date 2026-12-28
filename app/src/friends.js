// 海の生き物たちの暮らし：部屋じゅうを歩く・泳ぐ、ひとりの時間、生き物どうしの遊びとけんかと仲直り、Muse とのふれ合い。
// 単位 1.0 = Muse の身長、Y が上、正面は +Z、生き物から見た左が +X。three は引数でもらう（import なし。0.170 と 0.180 で確認）。
//
//   import { createCreatures } from './creatures.js';
//   const friends = createCreatures(T, scene, models.friends, { hero, room, layout });
//   毎フレーム  friends.update(dt, t, { action: 'eat' });
//
// 1 room   歩ける床と泳げる空間を部屋のモデルから読み取る（家具を動かしても数字を書き直さなくてよい）
// 2 body   1 匹の体：動き・表情・視線・まばたき・漫符
// 3 agent  移動：歩く、泳ぐ、向きを変える、段を跳ぶ、よける
// 4 solo   ひとりの時間
// 5 scenes 生き物どうしの場面
// 6 muse   Muse との場面（生き物側の半分）
// 7 create 全体の進行

const TAU = Math.PI * 2, DX = [-1, 0, 1, -1, 1, -1, 0, 1], DZ = [-1, -1, -1, 0, 0, 1, 1, 1];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const flat = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const P = (x, y, z) => ({ x, y, z });

// ════════════════════════════════════════════════════════════════ 1 room
// 床：5 cm の升目。高さの段（床・踏み段・ベッドの台）と、まわりの物までの距離を持つ。空間：10 cm の箱。
const CELL = 0.05, BOX = 0.1;
const SKIP = /sparkle|glint|bubble|beam|caustic|steam|smoke|flame|cloud|gull|yacht|boat|wave|sky|sea_|dust|light_?ray|shadow/i;

/** 部屋のモデルから、歩ける床と泳げる空間を読み取る。家具を大きく動かしたら、もう一度呼んで作り直す。 */
export const readRoom = (T, room, o) => roomWays(surveyRoom(T, room, o));
function surveyRoom(T, room, { min = [-5, -4.5], max = [5, 4.5], top = 3.0, skip = SKIP } = {}) {
  const nx = Math.round((max[0] - min[0]) / CELL), nz = Math.round((max[1] - min[1]) / CELL), n = nx * nz;
  const bits = new Uint32Array(n);               // どの高さ（4 cm きざみ、0〜1.24）に物があるか
  const tops = [new Float32Array(n).fill(-9), new Float32Array(n).fill(-9), new Float32Array(n).fill(-9)]; // 上を向いた面：床・踏み段・台
  const bx = Math.round((max[0] - min[0]) / BOX), bz = Math.round((max[1] - min[1]) / BOX), by = Math.round(top / BOX);
  const full = new Uint8Array(bx * by * bz);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), ab = new T.Vector3(), ac = new T.Vector3();
  const dot = (x, y, z, up) => {
    if (x < min[0] || x >= max[0] || z < min[1] || z >= max[1]) return;
    const i = Math.floor((x - min[0]) / CELL) + nx * Math.floor((z - min[1]) / CELL);
    if (y > -0.06 && y < 1.24) {
      bits[i] |= 1 << Math.floor((y + 0.04) / 0.04);
      if (up) { const l = y < 0.09 ? 0 : y < 0.3 ? 1 : y < 0.5 ? 2 : -1; if (l >= 0 && y > tops[l][i]) tops[l][i] = y; }
    }
    if (y >= 0 && y < top) full[Math.floor((x - min[0]) / BOX) + bx * (Math.floor(y / BOX) + by * Math.floor((z - min[1]) / BOX))] = 1;
  };
  room.updateMatrixWorld(true);
  const seen = (o) => { for (; o && o !== room.parent; o = o.parent) if (skip.test(o.name)) return false; return true; };
  room.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || !seen(o)) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (mat.blending === T.AdditiveBlending) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index, count = idx ? idx.count : pos.count;
    const w = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { a.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); w[3 * i] = a.x; w[3 * i + 1] = a.y; w[3 * i + 2] = a.z; }
    for (let i = 0; i < count; i += 3) {
      const i0 = 3 * (idx ? idx.getX(i) : i), i1 = 3 * (idx ? idx.getX(i + 1) : i + 1), i2 = 3 * (idx ? idx.getX(i + 2) : i + 2);
      a.set(w[i0], w[i0 + 1], w[i0 + 2]); b.set(w[i1], w[i1 + 1], w[i1 + 2]); c.set(w[i2], w[i2 + 1], w[i2 + 2]);
      if (Math.min(a.y, b.y, c.y) > top || Math.max(a.x, b.x, c.x) < min[0] || Math.min(a.x, b.x, c.x) > max[0] || Math.max(a.z, b.z, c.z) < min[1] || Math.min(a.z, b.z, c.z) > max[1]) continue;
      ab.subVectors(b, a); ac.subVectors(c, a);
      const nxv = ab.y * ac.z - ab.z * ac.y, nyv = ab.z * ac.x - ab.x * ac.z, nzv = ab.x * ac.y - ab.y * ac.x;
      const len = Math.hypot(nxv, nyv, nzv), up = Math.abs(nyv) > 0.75 * len;
      const size = Math.max(ab.length(), ac.length(), b.distanceTo(c)), k = Math.max(1, Math.ceil(size / 0.042));
      if (k === 1) { dot(a.x, a.y, a.z, up); dot(b.x, b.y, b.z, up); dot(c.x, c.y, c.z, up); continue; }
      for (let u = 0; u <= k; u++) for (let v = 0; v <= k - u; v++) {
        const s = u / k, t = v / k;
        dot(a.x + ab.x * s + ac.x * t, a.y + ab.y * s + ac.y * t, a.z + ab.z * s + ac.z * t, up);
      }
    }
  });

  // ---- 床
  const ground = new Float32Array(n).fill(NaN), low = new Uint8Array(n);
  const near = (arr, i) => { let m = arr[i]; if (m > -1) return m; const x = i % nx; for (const d of [-1, 1, -nx, nx]) { const j = i + d; if (j >= 0 && j < n && Math.abs((j % nx) - x) < 2 && arr[j] > m) m = arr[j]; } return m; };
  const range = (y0, y1) => { const s = Math.max(0, Math.floor((y0 + 0.04) / 0.04)), e = Math.min(31, Math.floor((y1 + 0.04) / 0.04)); let m = 0; for (let k = s; k <= e; k++) m |= 1 << k; return m; };
  for (let i = 0; i < n; i++) {
    for (const l of [2, 1, 0]) {
      const y = near(tops[l], i);
      if (y < -1) continue;
      if (bits[i] & range(y + 0.085, y + 0.33)) { if (l === 0) break; else continue; }
      ground[i] = y;
      if (l === 0) { // 小石や貝がら：またげるが、なるべくよける
        const x = i % nx, z = (i / nx) | 0;
        let base = 9; for (let dz = -3; dz <= 3; dz += 3) for (let dx = -3; dx <= 3; dx += 3) { const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue; const v = tops[0][X + nx * Z]; if (v > -1) base = Math.min(base, v); }
        if (y > base + 0.045 || bits[i] & range(y + 0.05, y + 0.08)) { low[i] = 1; ground[i] = Math.min(y, base < 9 ? base + 0.004 : y); }
      }
      break;
    }
  }
  const edge = (i, j) => Number.isNaN(ground[j]) || Math.abs(ground[i] - ground[j]) > 0.06;
  const dist = new Float32Array(n).fill(9);
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const i = x + nx * z;
    if (Number.isNaN(ground[i])) { dist[i] = 0; continue; }
    if (x === 0 || z === 0 || x === nx - 1 || z === nz - 1 || edge(i, i - 1) || edge(i, i + 1) || edge(i, i - nx) || edge(i, i + nx)) dist[i] = CELL * 0.6;
  }
  const relax = (i, x, z, dx, dz, d) => { const X = x + dx, Z = z + dz; if (X < 0 || Z < 0 || X >= nx || Z >= nz) return; const v = dist[X + nx * Z] + d; if (v < dist[i]) dist[i] = v; };
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const i = x + nx * z; relax(i, x, z, -1, 0, CELL); relax(i, x, z, 0, -1, CELL); relax(i, x, z, -1, -1, CELL * 1.414); relax(i, x, z, 1, -1, CELL * 1.414); }
  for (let z = nz - 1; z >= 0; z--) for (let x = nx - 1; x >= 0; x--) { const i = x + nx * z; relax(i, x, z, 1, 0, CELL); relax(i, x, z, 0, 1, CELL); relax(i, x, z, 1, 1, CELL * 1.414); relax(i, x, z, -1, 1, CELL * 1.414); }

  // ---- 段を跳ぶ場所（上りは踏み段の高さまで、下りは台の高さまで）
  const R = 0.165, leaps = new Map();
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const i = x + nx * z;
    if (dist[i] < R || dist[i] > R + 0.12) continue;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const k of [8, 9, 10]) {
      const X = x + dx * k, Z = z + dz * k, j = X + nx * Z;
      if (X < 0 || Z < 0 || X >= nx || Z >= nz || dist[j] < R) continue;
      const dh = ground[j] - ground[i];
      if (Math.abs(dh) < 0.1 || dh > 0.26 || dh < -0.46) continue;
      let ok = true; for (let q = 1; q < k; q++) if (Number.isNaN(ground[i + (dx + nx * dz) * q])) ok = false;
      if (ok) { if (!leaps.has(i)) leaps.set(i, []); leaps.get(i).push(j); break; }
    }
  }
  // ---- 床のどこまで行けるか（いちばん広い続きの床）
  const region = new Int32Array(n).fill(-1), sizes = [];
  for (let s = 0; s < n; s++) {
    if (region[s] >= 0 || dist[s] < R) continue;
    const id = sizes.length, stack = [s]; let size = 0; region[s] = id;
    while (stack.length) { const i = stack.pop(); size++; for (const j of [i - 1, i + 1, i - nx, i + nx, ...(leaps.get(i) ?? [])]) if (j >= 0 && j < n && region[j] < 0 && dist[j] >= R) { region[j] = id; stack.push(j); } }
    sizes.push(size);
  }
  const main = sizes.indexOf(Math.max(...sizes));

  // ---- 空間：いちばん近い物までの距離（箱いくつ分か）
  const N = full.length, room3 = new Float32Array(N).fill(99);
  for (let i = 0; i < N; i++) if (full[i]) room3[i] = 0;
  const at3 = (x, y, z) => x + bx * (y + by * z);
  const steps = []; for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dz < 0 || (dz === 0 && (dy < 0 || (dy === 0 && dx < 0)))) steps.push([dx, dy, dz, Math.hypot(dx, dy, dz)]);
  for (const dir of [1, -1]) for (let q = 0; q < N; q++) {
    const i = dir > 0 ? q : N - 1 - q, x = i % bx, y = ((i / bx) | 0) % by, z = (i / (bx * by)) | 0;
    let v = room3[i]; if (!v) continue;
    v = Math.min(v, x + 0.6, bx - x - 0.4, z + 0.6, bz - z - 0.4, y + 0.6);
    for (const [dx, dy, dz, d] of steps) { const X = x + dx * dir, Y = y + dy * dir, Z = z + dz * dir; if (X >= 0 && Y >= 0 && Z >= 0 && X < bx && Y < by && Z < bz) { const w = room3[at3(X, Y, Z)] + d; if (w < v) v = w; } }
    room3[i] = v;
  }

  return { nx, nz, bx, by, bz, min, max, ground, dist, low, region, main, leaps, room3 };
}

// ---- 前もって読み取った結果をファイルにする／ファイルから戻す。部屋の形（room_all.glb）が同じ間だけ使える：mark はそのファイルの大きさ
// 高さと距離は 0.1 mm、空間は箱の 1/16（6 mm）きざみ。となりとの差にして並べると、よく縮む
const FINE = 1e4, FINE3 = 16, HOLE = 65535;
export function packRoom(nav, mark) {
  const s = nav.survey, n = s.nx * s.nz, N = s.room3.length, cut = (v) => Math.round(v * 1e4) / 1e4;
  const head = new TextEncoder().encode(JSON.stringify({ v: 1, mark, nx: s.nx, nz: s.nz, bx: s.bx, by: s.by, bz: s.bz, min: s.min, max: s.max, leaps: [...s.leaps], posts: nav.posts.map((p) => [cut(p.x), cut(p.y), cut(p.z), p.ok ? 1 : 0, p.to.map(([j, d]) => [j, cut(d)])]) }));
  const all = new Uint8Array(4 + head.length + 5 * n + N); new DataView(all.buffer).setUint32(0, head.length, true); all.set(head, 4); let at = 4 + head.length;
  for (let i = 0; i < n; i++) all[at + i] = s.low[i] | (s.region[i] === s.main ? 2 : 0); at += n;
  for (const k of ['ground', 'dist']) { let was = 0; for (let i = 0; i < n; i++) { const v = Number.isNaN(s[k][i]) ? HOLE : Math.round((Math.min(6, s[k][i]) + 0.1) * FINE), d = (v - was) & 65535; was = v; all[at + i] = d & 255; all[at + n + i] = d >> 8; } at += 2 * n; }
  for (let i = 0, was = 0; i < N; i++) { const v = Math.min(255, Math.round(s.room3[i] * FINE3)); all[at + i] = v - was; was = v; } return all;
}
export function openRoom(buffer, mark) {
  const b = new Uint8Array(buffer), size = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + size))); if (head.v !== 1 || (mark && head.mark !== mark)) return null;
  const n = head.nx * head.nz, N = head.bx * head.by * head.bz, R = 0.165, s = { ...head, low: new Uint8Array(n), region: new Int32Array(n).fill(-1), main: 0, leaps: new Map(head.leaps), room3: new Float32Array(N) }; let at = 4 + size;
  for (let i = 0; i < n; i++) { const f = b[at + i]; s.low[i] = f & 1; if (f & 2) s.region[i] = 0; } at += n;
  for (const k of ['ground', 'dist']) { const o = (s[k] = new Float32Array(n)); for (let i = 0, v = 0; i < n; i++) { v = (v + b[at + i] + (b[at + n + i] << 8)) & 65535; o[i] = v === HOLE ? NaN : v / FINE - 0.1; } at += 2 * n; }
  for (let i = 0; i < n; i++) if (s.region[i] === 0 && s.dist[i] < R) s.dist[i] = R + 1e-6;
  for (let i = 0, v = 0; i < N; i++) { v = (v + b[at + i]) & 255; s.room3[i] = v / FINE3; }
  s.posts = head.posts.map(([x, y, z, ok, to], i) => ({ x, y, z, i, ok: !!ok, to })); return roomWays(s);
}

function roomWays(survey) {
  // ---- 使う側
  const { nx, nz, bx, by, bz, min, max, ground, dist, low, region, main, leaps, room3 } = survey, R = 0.165, n = nx * nz, at3 = (x, y, z) => x + bx * (y + by * z);
  const nav = { nx, nz, min, max, ground, dist, low, region, main, leaps, R, survey };
  const cell = (nav.cell = (x, z) => clamp(Math.floor((x - min[0]) / CELL), 0, nx - 1) + nx * clamp(Math.floor((z - min[1]) / CELL), 0, nz - 1));
  const spot = (nav.spot = (i) => P(min[0] + ((i % nx) + 0.5) * CELL, ground[i], min[1] + (((i / nx) | 0) + 0.5) * CELL));
  /** 床の高さ（なめらかに。段のところでは今いる段の高さ） */
  nav.height = (x, z, now) => {
    const fx = (x - min[0]) / CELL - 0.5, fz = (z - min[1]) / CELL - 0.5, x0 = Math.floor(fx), z0 = Math.floor(fz);
    let sum = 0, all = 0;
    for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) {
      const X = clamp(x0 + dx, 0, nx - 1), Z = clamp(z0 + dz, 0, nz - 1), y = ground[X + nx * Z], w = (dx ? fx - x0 : 1 - fx + x0) * (dz ? fz - z0 : 1 - fz + z0) + 1e-6;
      if (Number.isNaN(y) || (now !== undefined && Math.abs(y - now) > 0.09)) continue;
      sum += y * w; all += w;
    }
    return all ? sum / all : now ?? 0;
  };
  nav.clear = (x, z) => (x < min[0] || z < min[1] || x >= max[0] || z >= max[1] ? 0 : dist[cell(x, z)]);
  nav.free = (x, z, r = R) => { const i = cell(x, z); return nav.clear(x, z) >= r && region[i] === main; };
  /** いちばん近い、立てる場所 */
  nav.nearest = (x, z, r = R, y) => {
    let best = -1, d = 1e9; const cx = clamp((x - min[0]) / CELL, 0, nx - 1) | 0, cz = clamp((z - min[1]) / CELL, 0, nz - 1) | 0;
    for (let ring = 0; ring < 60 && (best < 0 || ring * CELL < Math.sqrt(d) + CELL); ring++) for (let k = -ring; k <= ring; k++) for (const [X, Z] of [[cx + k, cz - ring], [cx + k, cz + ring], [cx - ring, cz + k], [cx + ring, cz + k]]) {
      if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue;
      const i = X + nx * Z; if (dist[i] < r || region[i] !== main || (y !== undefined && Math.abs(ground[i] - y) > 0.1)) continue;
      const p = (X - cx) ** 2 * CELL * CELL + (Z - cz) ** 2 * CELL * CELL; if (p < d) { d = p; best = i; }
    }
    return best < 0 ? null : spot(best);
  };
  const line = (nav.line = (a, b, r = R, round = []) => { // まっすぐ行けるか
    const d = flat(a, b), k = Math.max(1, Math.ceil(d / (CELL * 0.8))); let y = ground[cell(a.x, a.z)];
    for (let q = 0; q <= k; q++) {
      const x = lerp(a.x, b.x, q / k), z = lerp(a.z, b.z, q / k), i = cell(x, z);
      if (dist[i] < r || Math.abs(ground[i] - y) > 0.06 || (low[i] && q > 2 && q < k - 2)) return false;
      y = ground[i];
      for (const c of round) if (Math.hypot(c.x - x, c.z - z) < c.r && Math.hypot(c.x - a.x, c.z - a.z) > c.r) return false;
    }
    return true;
  });
  // A*。round = いまそこにいて動かない者（円）
  const cost = new Float32Array(n), from = new Int32Array(n), mark = new Uint32Array(n); let run = 0;
  const heap = [], key = new Float32Array(n), shut = new Uint32Array(n), more = new Float32Array(n), laid = [];
  const push = (i) => { heap.push(i); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (key[heap[p]] <= key[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && key[heap[c + 1]] < key[heap[c]]) c++; if (key[heap[k]] <= key[heap[c]]) break; [heap[k], heap[c]] = [heap[c], heap[k]]; k = c; } } return r; };
  nav.path = (a, b, round = [], r = R) => {
    const s0 = nav.free(a.x, a.z, r) ? a : nav.nearest(a.x, a.z, r, a.y), g0 = nav.free(b.x, b.z, r) ? b : nav.nearest(b.x, b.z, r);
    if (!s0 || !g0) return null;
    const S = cell(s0.x, s0.z), G = cell(g0.x, g0.z), gx = G % nx, gz = (G / nx) | 0;
    for (const j of laid) more[j] = 0; laid.length = 0; // いまそこにいて動かない者のまわりは、先に重くしておく
    for (const c of round) { const x0 = Math.max(0, Math.floor((c.x - c.r - min[0]) / CELL)), x1 = Math.min(nx - 1, Math.floor((c.x + c.r - min[0]) / CELL)), z0 = Math.max(0, Math.floor((c.z - c.r - min[1]) / CELL)), z1 = Math.min(nz - 1, Math.floor((c.z + c.r - min[1]) / CELL));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const q = Math.hypot(c.x - min[0] - (x + 0.5) * CELL, c.z - min[1] - (z + 0.5) * CELL); if (q < c.r) { const j = x + nx * z; if (!more[j]) laid.push(j); more[j] += 14 * (1.2 - q / c.r); } } }
    run++; heap.length = 0; cost[S] = 0; from[S] = -1; mark[S] = run; key[S] = 0; push(S);
    const guess = (i) => { const dx = Math.abs((i % nx) - gx), dz = Math.abs(((i / nx) | 0) - gz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    let found = false, count = 0;
    while (heap.length && count++ < 60000) {
      const i = pop(); if (i === G) { found = true; break; }
      if (shut[i] === run) continue; shut[i] = run;
      const x = i % nx, z = (i / nx) | 0, y = ground[i], c = cost[i], far = leaps.get(i), end = far ? 8 + far.length : 8;
      for (let k = 0; k < end; k++) {
        let j, d; if (k < 8) { const dx = DX[k], X = x + dx, Z = z + DZ[k]; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue; j = X + nx * Z; if (Math.abs(y - ground[j]) > 0.06) continue; d = dx && DZ[k] ? 1.414 : 1; } else { j = far[k - 8]; d = 22; }
        const room = dist[j]; if (room < r) continue;
        const v = c + d * (1 + (room < 0.34 ? 1.6 * (1 - room / 0.34) : 0) + (low[j] ? 2.5 : 0) + more[j]);
        if (mark[j] !== run || v < cost[j] - 1e-5) { mark[j] = run; cost[j] = v; from[j] = i; key[j] = v + guess(j); if (shut[j] === run) shut[j] = 0; push(j); }
      }
    }
    if (!found) return null;
    const cells = []; for (let i = G; i >= 0; i = from[i]) cells.push(i); cells.reverse();
    const out = [P(s0.x, ground[S], s0.z)]; let last = out[0], k = 0;
    while (k < cells.length - 1) {
      const i = cells[k], j = cells[k + 1];
      if (Math.abs(ground[i] - ground[j]) > 0.06) { const p = spot(i), q = spot(j); if (flat(last, p) > 0.03) out.push(p); out.push({ ...q, leap: true }); last = q; k++; continue; }
      let far = k + 1; // 見通せるいちばん先まで
      for (let q = Math.min(cells.length - 1, k + 90); q > k + 1; q -= q - k > 12 ? 3 : 1) if (!cells.slice(k, q + 1).some((c, m, l) => m && Math.abs(ground[c] - ground[l[m - 1]]) > 0.06) && line(last, spot(cells[q]), r, round)) { far = q; break; }
      last = spot(cells[far]); out.push(last); k = far;
    }
    if (!out[out.length - 1].leap && flat(out[out.length - 1], g0) < 0.12) Object.assign(out[out.length - 1], { x: g0.x, z: g0.z });
    out.shift();
    return out.length ? out : [P(g0.x, ground[G], g0.z)];
  };

  // ---- 泳ぐ
  nav.air = (x, y, z) => { // 物までの距離（m、三方向になめらか）
    const fx = clamp((x - min[0]) / BOX - 0.5, 0, bx - 1.001), fy = clamp(y / BOX - 0.5, 0, by - 1.001), fz = clamp((z - min[1]) / BOX - 0.5, 0, bz - 1.001);
    const x0 = fx | 0, y0 = fy | 0, z0 = fz | 0, u = fx - x0, v = fy - y0, w = fz - z0; let s = 0;
    for (let q = 0; q < 8; q++) s += room3[at3(x0 + (q & 1), y0 + ((q >> 1) & 1), z0 + (q >> 2))] * (q & 1 ? u : 1 - u) * (q & 2 ? v : 1 - v) * (q & 4 ? w : 1 - w);
    return s * BOX;
  };
  nav.away = (p, out) => { const e = 0.08; out.set(nav.air(p.x + e, p.y, p.z) - nav.air(p.x - e, p.y, p.z), nav.air(p.x, p.y + e, p.z) - nav.air(p.x, p.y - e, p.z), nav.air(p.x, p.y, p.z + e) - nav.air(p.x, p.y, p.z - e)); return out.lengthSq() > 1e-8 ? out.normalize() : out.set(0, 1, 0); };
  const see = (nav.see = (a, b, r = 0.2) => { const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), k = Math.ceil(d / 0.07); for (let q = 0; q <= k; q++) { const t = q / Math.max(1, k); if (nav.air(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t)) < r) return false; } return true; });
  const posts = (nav.posts = survey.posts ?? []); if (survey.posts) { nav.swim = swim; return nav; } let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 9000 && posts.length < 260; k++) {
    const p = P(lerp(min[0] + 0.3, max[0] - 0.3, rnd()), lerp(0.42, 2.3, rnd() ** 1.25), lerp(min[1] + 0.3, max[1] - 0.3, rnd()));
    if (nav.air(p.x, p.y, p.z) < 0.27 || posts.some((q) => (q.x - p.x) ** 2 + 1.6 * (q.y - p.y) ** 2 + (q.z - p.z) ** 2 < 0.3)) continue;
    posts.push(p);
  }
  posts.forEach((p, i) => { p.i = i; p.to = []; });
  posts.forEach((p, i) => { const l = posts.map((q, j) => [Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), j]).filter(([d, j]) => j !== i && d < 1.9).sort((u, v) => u[0] - v[0]).slice(0, 12); for (const [d, j] of l) if (see(p, posts[j])) { p.to.push([j, d]); if (!posts[j].to.some((e) => e[0] === i)) posts[j].to.push([i, d]); } });
  { // つながった広い空間だけ使う
    const id = new Array(posts.length).fill(-1), size = []; posts.forEach((p, i) => { if (id[i] >= 0) return; const s = [i]; id[i] = size.length; let c = 0; while (s.length) { const k = s.pop(); c++; for (const [j] of posts[k].to) if (id[j] < 0) { id[j] = size.length; s.push(j); } } size.push(c); });
    const big = size.indexOf(Math.max(...size)); posts.forEach((p, i) => { p.ok = id[i] === big; });
  }
  nav.swim = swim; function swim(a, b) {
    if (see(a, b, 0.16)) return [b];
    const hook = (p) => posts.filter((q) => q.ok).map((q) => [Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), q]).sort((u, v) => u[0] - v[0]).slice(0, 14).find(([, q]) => see(p, q, 0.13))?.[1];
    const s = hook(a), g = hook(b); if (!s || !g) return null;
    const best = new Map([[s.i, 0]]), prev = new Map(), open = new Set([s.i]);
    while (open.size) {
      let i = -1, m = 1e9; for (const k of open) { const q = posts[k], v = best.get(k) + Math.hypot(q.x - g.x, q.y - g.y, q.z - g.z); if (v < m) { m = v; i = k; } }
      if (i === g.i) break; open.delete(i);
      for (const [j, d] of posts[i].to) { const v = best.get(i) + d; if (v < (best.get(j) ?? 1e9)) { best.set(j, v); prev.set(j, i); open.add(j); } }
    }
    if (!best.has(g.i)) return null;
    const list = [b]; for (let i = g.i; i !== undefined; i = prev.get(i)) list.push(posts[i]); list.reverse();
    const out = []; let last = a, k = 0; while (k < list.length) { let f = k; for (let q = list.length - 1; q > k; q--) if (see(last, list[q])) { f = q; break; } last = list[f]; out.push(last); k = f + 1; }
    return out;
  }
  return nav;
}

// ════════════════════════════════════════════════════════════════ 2 body
/** 種類ごとの決まり。scale は今のアプリと同じ大きさ。速さは毎秒（m = Muse の身長）。 */
/** 同じ動きでも、いつも同じ顔にならないように。動き: [いちばん見せたい顔, かわりの顔…] */
const VARY = {
  wave: ['beam', 'sparkle', 'wink', 'shy', 'love'], cheer: ['laugh', 'sparkle', 'beam', 'proud'], giggle: ['closed_smile', 'shy', 'smug', 'wink'], clap: ['beam', 'sparkle', 'love'], look_around: ['curious', 'focus', 'sparkle'], look_up: ['curious', 'sparkle', 'love'],
  sigh: ['disappointed', 'sad', 'teary', 'half'], think: ['half', 'focus', 'troubled'], point: ['sparkle', 'smug', 'love'], huff: ['sulk', 'smug'], sulk: ['sulk', 'teary', 'disappointed', 'angry'], startle: ['surprised', 'shocked'], tumble: ['surprised', 'shocked'], bump: ['surprised', 'shocked'],
  hop_big: ['beam', 'sparkle', 'wink', 'love'], hop: ['happy', 'sparkle'], high_five: ['beam', 'sparkle', 'wink', 'love'], whisper: ['closed_smile', 'smug', 'wink'], bow: ['sad', 'teary', 'shy'], snip: ['proud', 'smug'], flex: ['proud', 'smug'], star_pose: ['wink', 'smug', 'sparkle'], spin: ['beam', 'sparkle', 'closed_smile'],
  twirl: ['beam', 'love', 'sparkle'], loop: ['beam', 'sparkle', 'proud'], puff: ['proud', 'smug'], puff_up: ['sulk', 'angry', 'proud'], talk: ['beam', 'proud', 'smug', 'sparkle', 'wink'], yawn: ['sleepy', 'half'], doze: ['sleepy', 'half'], dance_a: ['happy', 'beam', 'sparkle', 'closed_smile', 'wink', 'love'], dance_b: ['beam', 'happy', 'laugh', 'closed_smile', 'sparkle'],
  hug: ['relieved', 'love', 'teary'], pet: ['happy', 'love'], tail_hold: ['relieved', 'love', 'half', 'closed_smile'], bounce: ['happy', 'proud', 'sparkle'], sway: ['smile', 'closed_smile', 'relieved', 'half', 'shy'], peek: ['curious', 'shy', 'scared', 'focus'], peek_R: ['curious', 'smug', 'shy'], tap_it: ['curious', 'focus', 'shy'],
  arm_wave: ['happy', 'sparkle', 'wink'], claw_wave: ['happy', 'proud', 'smug'], idle2: ['smile', 'happy', 'focus', 'shy', 'half', 'proud'], eat: ['yummy', 'love', 'sparkle'], nod: ['smile', 'wink', 'proud', 'happy'], pop_up: ['laugh', 'smug', 'wink'], pop_out: ['laugh', 'smug', 'sparkle'], twist: ['happy', 'effort', 'laugh'], push: ['effort', 'determined', 'angry'], pushed: ['effort', 'scared', 'troubled'], stretch: ['relieved', 'closed_smile', 'half'],
};
/** なにもしていないときの顔つき（性格）。数 = 出やすさ */
const MOODS = {
  hermit_crab: { smile: 4, shy: 1.6, curious: 1, happy: 1, closed_smile: 1, half: 0.6, troubled: 0.3, love: 0.3 }, crab: { smile: 3, proud: 1.5, determined: 1, happy: 1.2, smug: 0.9, focus: 0.7, yummy: 0.3 }, starfish: { smile: 3, happy: 2, sparkle: 1, closed_smile: 1, beam: 0.6, focus: 0.3, sleepy: 0.3 },
  jellyfish: { smile: 3, closed_smile: 2, relieved: 1.5, half: 1, sleepy: 0.6, love: 0.4, shy: 0.6 }, fish: { smile: 3, happy: 1.6, curious: 1.4, sparkle: 1, focus: 0.6, proud: 0.4, shy: 0.4 }, seahorse: { smile: 3, closed_smile: 1, proud: 1, focus: 0.9, shy: 0.7, love: 0.4, half: 0.4 }, garden_eel: { smile: 3, curious: 1.4, happy: 1, closed_smile: 1, shy: 0.8, focus: 0.8, smug: 0.6, sleepy: 0.5 },
};
export const KINDS = {
  hermit_crab: { scale: 2.25, r: 0.16, slow: 0.13, fast: 0.35, turn: 2.6, gaits: { slow: 'walk', fast: 'run' } },
  crab: { scale: 2.55, r: 0.17, slow: 0.2, fast: 0.46, turn: 3.2, side: true, gaits: { slow: 'walk', fast: 'walk' } },
  starfish: { scale: 2.1, r: 0.14, slow: 0.115, fast: 0.3, turn: 2.4, gaits: { slow: 'walk', fast: 'run' } },
  jellyfish: { scale: 2.25, r: 0.17, slow: 0.17, fast: 0.34, turn: 1.2, swims: true, low: 0.36, high: 0.1, y: [0.75, 1.9] },
  fish: { scale: 2.75, r: 0.13, slow: 0.34, fast: 0.95, turn: 4.2, swims: true, low: 0.08, high: 0.1, y: [0.45, 1.9] },
  seahorse: { scale: 2.05, r: 0.13, slow: 0.17, fast: 0.4, turn: 2.0, swims: true, low: 0.23, high: 0.2, y: [0.5, 1.5] },
  garden_eel: { scale: 2.2, r: 0.14, slow: 0, fast: 0, turn: 1.6, fixed: true },
};
// 2 匹目からの色ちがい（はっきりした色の部分だけ色相を回す。顔のクリームは変えない）：[色相, 彩度, 明るさ, 大きさ]
const TINTS = {
  hermit_crab: [[0.6, 0.95, 1.0, 0.9], [0.45, 0.8, 1.0, 0.95]], crab: [[0.055, 1, 1.08, 0.88], [0.93, 0.8, 1.08, 0.94]],
  starfish: [[0.93, 0.85, 1.05, 0.9], [0.13, 0.95, 1.06, 0.95]], jellyfish: [[0.9, 0.8, 1.06, 0.86], [0.52, 0.75, 1.05, 0.93]],
  fish: [[0.12, 1.5, 1.08, 0.9], [0.98, 1.05, 1.08, 0.84], [0.42, 0.95, 1.05, 0.88], [0.76, 0.9, 1.06, 0.82]], seahorse: [[0.12, 1.2, 1.05, 0.88], [0.92, 1.1, 1.05, 0.92]],
  garden_eel: [[null, 1, 1, 0.86], [null, 1, 1, 0.95], [null, 1, 1, 0.8], [null, 1, 1, 0.9]],
};

/** 部品が別々のモデルを、材質ごとに 1 枚の肉付きメッシュにまとめる（描く回数が 1 匹 30 回前後 → 5〜8 回）。動きは元の部品のまま。 */
function merge(T, model) {
  const parts = new Map(), joints = [];
  model.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.morphTargetInfluences) return;
    const list = parts.get(o.material) ?? parts.set(o.material, []).get(o.material);
    list.push(o); joints.push(o);
  });
  const sheets = [];
  for (const [material, list] of parts) {
    let count = 0, tri = 0;
    for (const o of list) { count += o.geometry.attributes.position.count; tri += o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; }
    const g = new T.BufferGeometry(), has = (n) => list.every((o) => o.geometry.attributes[n]);
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = has('uv') && new Float32Array(count * 2), col = has('color') && new Float32Array(count * 3);
    const bone = new Uint16Array(count * 4), weight = new Float32Array(count * 4), index = new (count > 65535 ? Uint32Array : Uint16Array)(tri);
    let v = 0, t = 0;
    for (const o of list) {
      const a = o.geometry.attributes, j = joints.indexOf(o), c = a.position.count;
      for (let i = 0; i < c; i++) {
        const k = v + i;
        pos[3 * k] = a.position.getX(i); pos[3 * k + 1] = a.position.getY(i); pos[3 * k + 2] = a.position.getZ(i);
        nor[3 * k] = a.normal.getX(i); nor[3 * k + 1] = a.normal.getY(i); nor[3 * k + 2] = a.normal.getZ(i);
        if (uv) { uv[2 * k] = a.uv.getX(i); uv[2 * k + 1] = a.uv.getY(i); }
        if (col) { col[3 * k] = a.color.getX(i); col[3 * k + 1] = a.color.getY(i); col[3 * k + 2] = a.color.getZ(i); }
        bone[4 * k] = j; weight[4 * k] = 1;
      }
      const ix = o.geometry.index; if (ix) for (let i = 0; i < ix.count; i++) index[t++] = ix.getX(i) + v; else for (let i = 0; i < c; i++) index[t++] = v + i;
      v += c;
    }
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3));
    if (uv) g.setAttribute('uv', new T.BufferAttribute(uv, 2)); if (col) g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.setAttribute('skinIndex', new T.BufferAttribute(bone, 4)); g.setAttribute('skinWeight', new T.BufferAttribute(weight, 4));
    g.setIndex(new T.BufferAttribute(index, 1));
    sheets.push({ geometry: g, material });
  }
  return { sheets, names: joints.map((o) => o.name) };
}
/** 1 匹の体と顔を、材質がちがっても 1 枚ずつにする（描く回数 5〜8 回 → 2 回、影 1〜4 回 → 1 回、シェーダー 9 種 → 2 種）。
 *  材質ごとの数（ざらつき、つや、うぶ毛の色、光る所）は点ごとに持たせる。見た目の計算は元と同じ式。 */
function oneLook(T) {
  const m = new T.MeshPhysicalMaterial({ name: 'creature', color: 0xffffff, vertexColors: true, roughness: 0.5, ior: 1.45, clearcoat: 1, sheen: 1, sheenColor: 0xffffff });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aLook, aFuzz; varying vec4 vLook, vFuzz;').replace('#include <begin_vertex>', '#include <begin_vertex>\n	vLook = aLook; vFuzz = aFuzz;');
    const body = T.ShaderChunk.lights_physical_fragment.replace('float specularIntensityFactor = specularIntensity;', 'float specularIntensityFactor = vLook.y;').replace('material.clearcoat = clearcoat;', 'material.clearcoat = vLook.z;')
      .replace('material.clearcoatRoughness = clearcoatRoughness;', 'material.clearcoatRoughness = vLook.w;').replace('material.sheenColor = sheenColor;', 'material.sheenColor = vFuzz.a > .02 ? vFuzz.rgb : vec3(0.);').replace('sheenRoughness, 0.07', 'vFuzz.a, 0.07');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vLook, vFuzz;').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n	roughnessFactor = vLook.x;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n	if (vFuzz.a <= .02) totalEmissiveRadiance = vFuzz.rgb * 2.;').replace('#include <lights_physical_fragment>', body);
  };
  m.customProgramCacheKey = () => 'creature-one-look';
  return m;
}
const lookOf = (m) => { const sheen = m.sheen ?? 0, e = m.emissiveIntensity / 2, c = sheen ? m.sheenColor.clone().multiplyScalar(sheen) : m.emissive.clone().multiplyScalar(e); return [[m.roughness, m.specularIntensity ?? 1, m.clearcoat ?? 0, m.clearcoatRoughness ?? 0], [c.r, c.g, c.b, sheen ? m.sheenRoughness : 0]]; };
/** 顔の 4 枚を 1 枚に。表情の形（モーフ）はそのまま。 */
function joinFaces(T, model, material) {
  const groups = []; model.traverse((o) => { const kids = o.children.filter((c) => c.isMesh && c.morphTargetInfluences); if (kids.length > 1) groups.push([o, kids]); });
  for (const [group, kids] of groups) {
    const names = kids[0].morphTargetDictionary, many = Object.keys(names).length, count = kids.reduce((n, o) => n + o.geometry.attributes.position.count, 0), flat = (n) => new Float32Array(count * n);
    const pos = flat(3), nor = flat(3), col = flat(3), look = flat(4), fuzz = flat(4), ix = [], morph = Array.from({ length: many }, () => flat(3)); let v = 0;
    for (const o of kids) {
      const a = o.geometry.attributes, c = a.position.count, [l, f] = lookOf(o.material), k = o.material.color, copy = (from, to) => { for (let i = 0; i < c; i++) { to[3 * (v + i)] = from.getX(i); to[3 * (v + i) + 1] = from.getY(i); to[3 * (v + i) + 2] = from.getZ(i); } };
      copy(a.position, pos); copy(a.normal, nor); o.geometry.morphAttributes.position.forEach((m, i) => copy(m, morph[i]));
      for (let i = 0; i < c; i++) { const q = v + i; col[3 * q] = k.r * (a.color?.getX(i) ?? 1); col[3 * q + 1] = k.g * (a.color?.getY(i) ?? 1); col[3 * q + 2] = k.b * (a.color?.getZ(i) ?? 1); look.set(l, 4 * q); fuzz.set(f, 4 * q); }
      const I = o.geometry.index; for (let i = 0; i < I.count; i++) ix.push(I.getX(i) + v); v += c;
    }
    const g = new T.BufferGeometry(), put = (n, d, z) => g.setAttribute(n, new T.BufferAttribute(d, z)); put('position', pos, 3); put('normal', nor, 3); put('color', col, 3); put('aLook', look, 4); put('aFuzz', fuzz, 4); g.setIndex(ix);
    g.morphAttributes.position = morph.map((d) => new T.BufferAttribute(d, 3)); g.morphTargetsRelative = kids[0].geometry.morphTargetsRelative;
    const one = new T.Mesh(g, material); one.name = kids[0].name; one.morphTargetDictionary = { ...names }; one.morphTargetInfluences = [...kids[0].morphTargetInfluences]; one.userData = kids[0].userData;
    for (const o of kids) o.removeFromParent(); group.add(one);
  }
}
/** 材質ごとの肉付きメッシュを 1 枚に。裏からも見える薄い所は、裏向きの面を足して持たせる。 */
function oneSheet(T, made, material) {
  let count = 0; for (const s of made.sheets) count += s.geometry.attributes.position.count * (s.material.side === T.DoubleSide ? 2 : 1);
  const flat = (n) => new Float32Array(count * n), pos = flat(3), nor = flat(3), col = flat(3), look = flat(4), fuzz = flat(4), bone = new Uint8Array(count * 4), weight = new Uint8Array(count * 4), keep = new Uint8Array(count), ix = []; let v = 0;
  for (const { geometry, material: m } of made.sheets) {
    const a = geometry.attributes, c = a.position.count, [l, f] = lookOf(m), k = m.color, still = /face|nacre|sand|pebble/.test(m.name) ? 1 : 0;
    for (const turn of m.side === T.DoubleSide ? [1, -1] : [1]) {
      for (let i = 0; i < c; i++) {
        const q = v + i; for (let j = 0; j < 3; j++) { pos[3 * q + j] = a.position.array[3 * i + j]; nor[3 * q + j] = turn * a.normal.array[3 * i + j]; col[3 * q + j] = (a.color ? a.color.array[3 * i + j] : 1) * k.toArray()[j]; }
        look.set(l, 4 * q); fuzz.set(f, 4 * q); bone[4 * q] = a.skinIndex.array[4 * i]; weight[4 * q] = 255; keep[q] = still;
      }
      const I = geometry.index.array; for (let i = 0; i < I.length; i += 3) turn > 0 ? ix.push(I[i] + v, I[i + 1] + v, I[i + 2] + v) : ix.push(I[i] + v, I[i + 2] + v, I[i + 1] + v);
      v += c;
    }
  }
  const g = new T.BufferGeometry(), put = (n, d, z, norm = false) => g.setAttribute(n, new T.BufferAttribute(d, z, norm)); put('position', pos, 3); put('normal', nor, 3); put('color', col, 3); put('aLook', look, 4); put('aFuzz', fuzz, 4); put('skinIndex', bone, 4); put('skinWeight', weight, 4, true); g.setIndex(ix); g.userData.keep = keep;
  return { names: made.names, sheets: [{ geometry: g, material }] };
}
/** まとめたものを 1 匹分の骨組みに着せる。 */
function dressUp(T, model, made) {
  const bones = made.names.map((n) => model.getObjectByName(n));
  for (const o of bones) { // 元のメッシュは、動く部品としてだけ残す
    const bone = new T.Object3D(); bone.name = o.name; bone.position.copy(o.position); bone.quaternion.copy(o.quaternion); bone.scale.copy(o.scale); bone.userData = o.userData;
    for (const c of [...o.children]) bone.add(c);
    o.parent.add(bone); o.removeFromParent();
  }
  const list = made.names.map((n) => model.getObjectByName(n)), one = new T.Matrix4();
  const skeleton = new T.Skeleton(list, list.map(() => one));
  return made.sheets.map(({ geometry, material }) => {
    const m = new T.SkinnedMesh(geometry, material); m.name = `${model.name}_${material.name}`;
    m.bind(skeleton, one); m.frustumCulled = false; model.add(m);
    return m;
  });
}
function recolour(T, made, [hue, sat, light]) {
  if (hue === null) return made;
  const c = new T.Color(), h = {};
  return { names: made.names, sheets: made.sheets.map(({ geometry, material }) => {
    const col = geometry.attributes.color; if (!col || /face|nacre|sand|pebble/.test(material.name)) return { geometry, material };
    const g = geometry.clone(), out = new Float32Array(col.count * 3);
    const keep = geometry.userData.keep;
    for (let i = 0; i < col.count; i++) {
      if (keep?.[i]) { out[3 * i] = col.getX(i); out[3 * i + 1] = col.getY(i); out[3 * i + 2] = col.getZ(i); continue; }
      c.setRGB(col.getX(i), col.getY(i), col.getZ(i)); c.getHSL(h, T.SRGBColorSpace);
      const k = smooth((h.s * (1 - Math.abs(2 * h.l - 1)) - 0.1) / 0.16); // 色のはっきりした所だけ
      const from = c.clone(); c.setHSL(hue, clamp(h.s * sat), clamp(h.l * light, 0, 0.94), T.SRGBColorSpace); from.lerp(c, k);
      out[3 * i] = from.r; out[3 * i + 1] = from.g; out[3 * i + 2] = from.b;
    }
    g.setAttribute('color', new T.BufferAttribute(out, 3));
    return { geometry: g, material };
  }) };
}

/** 1 匹の体。動き（play）、表情（face）、目線、まばたき。 */
function createBody(T, { name, kind, data, clips, model, made, scale, rnd }) {
  const holder = new T.Group(); holder.name = name; holder.userData.creature = name; holder.add(model); holder.scale.setScalar(scale);
  const sheets = made ? dressUp(T, model, made) : [];
  const faces = [], meshes = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    meshes.push(o); o.userData.creature = name; o.receiveShadow = false;
    if (o.morphTargetInfluences) { faces.push(o); o.castShadow = false; o.frustumCulled = false; o.material.polygonOffset = true; o.material.polygonOffsetFactor = -1; } else o.castShadow = true;
  });
  const key = model.getObjectByName(kind) ?? model, rest = { p: key.position.clone(), q: key.quaternion.clone() };
  const mixer = new T.AnimationMixer(model), actions = {}, info = Object.fromEntries(data.clips.map((c) => [c.name, c]));
  const body = { holder, model, meshes, info, clip: '', time: 0, speed: 1, scale, expression: 'smile', wish: '', gaze: { x: 0, y: 0 }, key, rest };
  body.has = (c) => !!clips[c];
  body.length = (c) => clips[c]?.duration ?? 0;
  body.cue = (c, q) => info[c]?.cues?.[q] ?? 0;
  let now = null, blinkAt = 1 + rnd() * 4, blinking = 0;
  /** 動きを始める。同じ動きがもう流れていれば速さだけ変える（again で頭から）。 */
  body.play = (clip, { fade = 0.18, speed = 1, again = false, at = 0, loop } = {}) => {
    if (!clips[clip]) clip = 'idle';
    body.speed = speed;
    if (clip === body.clip && !again) { now.timeScale = speed; return; }
    const same = clip === body.clip;
    const next = (actions[clip] ??= mixer.clipAction(clips[clip]));
    const once = !(loop ?? info[clip]?.loop);
    if (same || !now || fade <= 0) { now?.stop(); next.reset(); next.setEffectiveWeight(1); }
    else { now.fadeOut(fade); next.reset(); next.setEffectiveWeight(1); next.fadeIn(fade); }
    next.setLoop(once ? T.LoopOnce : T.LoopRepeat, Infinity); next.clampWhenFinished = once;
    next.time = at; next.timeScale = speed; next.play(); now = next; body.clip = clip; body.time = at;
  };
  body.face = (name) => { body.wish = name || ''; };
  const slots = {};
  body.update = (dt) => {
    mixer.update(dt);
    body.time = now ? now.time : 0;
    let face = body.wish;
    if (!face) { face = data.clip_expression[body.clip] ?? 'smile'; for (const [s, f] of info[body.clip]?.faces ?? []) if (body.time >= s) face = f; if (body.swap && face === body.swap[0]) face = body.swap[1]; else if (face === 'smile' && body.mood) face = body.mood; }
    body.expression = face;
    const canBlink = data.blinkable.includes(face);
    if ((blinkAt -= dt) < 0) { blinkAt = rnd() < 0.18 ? 0.22 : 1.6 + rnd() * 4.5; blinking = 0.17; }
    blinking = Math.max(0, blinking - dt);
    const lid = canBlink && blinking ? Math.sin((blinking / 0.17) * Math.PI) : 0, k = 1 - Math.exp(-20 * dt);
    for (const m of faces) {
      const at = m.morphTargetDictionary, on = m.morphTargetInfluences;
      const set = (slots[m.uuid] ??= { ex: Object.keys(at).filter((n) => n.startsWith('ex_')).map((n) => [n.slice(3), at[n]]) });
      for (const [n, i] of set.ex) { const v = on[i] + ((n === face ? 1 : 0) - on[i]) * k; on[i] = v < 0.004 ? 0 : v; }
      if (at.blink !== undefined) on[at.blink] = lid;
      const g = canBlink ? 1 : 0;
      for (const [n, v] of [['look_left', body.gaze.x], ['look_right', -body.gaze.x], ['look_up', body.gaze.y], ['look_down', -body.gaze.y]]) if (at[n] !== undefined) on[at[n]] = damp(on[at[n]], clamp(v) * g, 9, dt);
    }
  };
  body.dispose = () => { mixer.stopAllAction(); mixer.uncacheRoot(model); holder.removeFromParent(); for (const m of sheets) m.skeleton.dispose(); };
  body.play('idle', { at: rnd() * 3 });
  return body;
}

// ---------------------------------------------------------------- 漫符（小さな立体の記号。いつもカメラのほうを向く）
function createSigns(T, parent) {
  const geo = {}, mat = {}, live = [], idle = {}, view = new T.Quaternion(), hook = new T.Mesh(new T.PlaneGeometry(0.001, 0.001), new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  view.setFromEuler(new T.Euler(-0.65, 0.75, 0, 'YXZ'));
  hook.frustumCulled = false; hook.name = 'creature_sign_view'; hook.raycast = () => {}; hook.onBeforeRender = (_r, _s, camera) => { if (!camera.isDirectionalLight) camera.getWorldQuaternion(view); }; parent.add(hook);
  const solid = (shape, depth = 0.22, bevel = 0.09) => { const g = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 14 }); g.center(); return g; };
  const join = (list) => { // 同じ材質の形をつなぐ
    const pos = [], nor = []; for (let g of list) { g = g.index ? g.toNonIndexed() : g; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); return g;
  };
  const bar = (x0, y0, x1, y1, w) => { const a = Math.atan2(y1 - y0, x1 - x0), l = Math.hypot(x1 - x0, y1 - y0), g = new T.CapsuleGeometry(w, l, 4, 10); g.rotateZ(a - Math.PI / 2); g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0); return g; };
  const ball = (x, y, r, sx = 1, sy = 1) => { const g = new T.SphereGeometry(r, 16, 12); g.scale(sx, sy, 1); g.translate(x, y, 0); return g; };
  const make = {
    heart: () => { const s = new T.Shape(); s.moveTo(0, -0.42); s.bezierCurveTo(-0.62, 0.02, -0.5, 0.5, -0.22, 0.46); s.bezierCurveTo(-0.08, 0.45, 0, 0.32, 0, 0.26); s.bezierCurveTo(0, 0.32, 0.08, 0.45, 0.22, 0.46); s.bezierCurveTo(0.5, 0.5, 0.62, 0.02, 0, -0.42); return solid(s); },
    star: () => { const s = new T.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.21 : 0.46, a = (i / 10) * TAU + Math.PI / 2; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } s.closePath(); return solid(s, 0.16); },
    note: () => join([ball(-0.2, -0.32, 0.17, 1.2, 0.85), bar(-0.03, -0.3, -0.03, 0.36, 0.045), bar(-0.03, 0.38, 0.24, 0.16, 0.06)]),
    notes: () => join([ball(-0.34, -0.3, 0.15, 1.2, 0.85), ball(0.22, -0.38, 0.15, 1.2, 0.85), bar(-0.19, -0.28, -0.19, 0.38, 0.042), bar(0.37, -0.36, 0.37, 0.3, 0.042), bar(-0.19, 0.38, 0.37, 0.3, 0.075)]),
    drop: () => { const g = new T.SphereGeometry(0.3, 18, 14); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0) { const k = 1 - (y / 0.3) ** 1.1 * 0.92; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); p.setY(i, y * 1.9); } } g.computeVertexNormals(); return g; },
    anger: () => { const l = []; for (let q = 0; q < 4; q++) { const g = new T.TorusGeometry(0.27, 0.065, 8, 12, Math.PI * 0.5); g.rotateZ(Math.PI); g.translate(0.36, 0.36, 0); g.rotateZ((q * Math.PI) / 2); l.push(g); } return join(l); },
    bang: () => join([bar(0, -0.08, 0, 0.4, 0.09), ball(0, -0.38, 0.11)]),
    what: () => { const g = new T.TorusGeometry(0.2, 0.075, 8, 18, Math.PI * 1.35); g.rotateZ(-Math.PI * 0.42); g.translate(0, 0.22, 0); return join([g, bar(0.02, 0.0, 0.0, -0.1, 0.075), ball(0, -0.38, 0.1)]); },
    zzz: () => join([bar(-0.24, 0.27, 0.24, 0.27, 0.06), bar(0.24, 0.27, -0.24, -0.27, 0.06), bar(-0.24, -0.27, 0.24, -0.27, 0.06)]),
    puff: () => join([ball(0, 0, 0.3), ball(0.24, 0.05, 0.2), ball(-0.22, 0.08, 0.21), ball(0.02, 0.2, 0.2)]),
    bubble: () => new T.SphereGeometry(0.4, 20, 14),
    pearl: () => new T.SphereGeometry(0.5, 28, 20),
  };
  const looks = { heart: 0xff7f96, star: 0xffcf4d, note: 0x4f8fcf, notes: 0xf08a5d, drop: 0x8fd0f0, anger: 0xe8453c, bang: 0xf07b2e, what: 0x4aa3a0, zzz: 0x7b8fd6, puff: 0xf3ead8, bubble: 0xcfeaf6, pearl: 0xf6ece6 };
  const signs = {};
  signs.mesh = (name) => {
    geo[name] ??= make[name]();
    mat[name] ??= name === 'pearl' ? new T.MeshPhysicalMaterial({ color: looks.pearl, roughness: 0.22, sheen: 0.6, sheenColor: new T.Color(0xf7c9d8), clearcoat: 0.7 })
      : new T.MeshStandardMaterial({ color: looks[name], roughness: 0.55, emissive: looks[name], emissiveIntensity: name === 'bubble' ? 0.1 : 0.35, transparent: name === 'bubble', opacity: name === 'bubble' ? 0.45 : 1 });
    const m = new T.Mesh(geo[name], mat[name]); m.name = `sign_${name}`; m.raycast = () => {}; return m;
  };
  /** 出す。at() はいまの場所。size は m。 */
  signs.show = (name, at, { size = 0.12, life = 1.1, rise = 0.12, sway = 0.02, delay = 0, spin = 0, drift } = {}) => {
    const m = idle[name]?.pop() ?? signs.mesh(name); m.scale.setScalar(1e-4); parent.add(m);
    live.push({ name, m, at, size, life, rise, sway, t: -delay, spin, drift, from: null, phase: live.length * 1.7 });
  };
  signs.update = (dt) => {
    for (let i = live.length - 1; i >= 0; i--) {
      const s = live[i]; s.t += dt;
      if (s.t < 0) { s.m.visible = false; continue; }
      const u = s.t / s.life; s.from ??= { ...s.at() };
      if (u >= 1) { s.m.removeFromParent(); (idle[s.name] ??= []).push(s.m); live.splice(i, 1); continue; }
      const p = s.drift ? s.from : s.at(), pop = u < 0.16 ? 1.25 * smooth(u / 0.12) : u < 0.26 ? lerp(1.25, 1, (u - 0.16) / 0.1) : 1, out = 1 - smooth((u - 0.8) / 0.2);
      s.m.visible = true; s.m.position.set(p.x + Math.sin(s.t * 3 + s.phase) * s.sway + (s.drift?.x ?? 0) * u, p.y + s.rise * u, p.z + (s.drift?.z ?? 0) * u);
      s.m.scale.setScalar(Math.max(1e-4, s.size * Math.max(0, pop) * out)); s.m.quaternion.copy(view); if (s.spin) s.m.rotateZ(s.t * s.spin); else s.m.rotateZ(Math.sin(s.t * 5 + s.phase) * 0.12);
    }
  };
  signs.view = view;
  signs.dispose = () => { for (const s of live) s.m.removeFromParent(); hook.removeFromParent(); for (const g of Object.values(geo)) g.dispose(); for (const m of Object.values(mat)) m.dispose(); };
  return signs;
}

// 体の形：部品ごとに入れた球 [x, y, z, 半径]（部品の座標、もとの大きさ）。test/shapes.mjs が本物のメッシュから作る
export const SHAPES = {"hermit_crab":{"body":[[0.0013,-0.0008,0.0008,0.024],[-0.004,-0.0008,0.0008,0.0234],[0.004,-0.0008,-0.0019,0.0227],[-0.004,-0.0008,-0.0045,0.0207],[0.004,-0.0008,0.0008,0.0232]],"claw_L_0":[[0,-0.0001,-0.0001,0.0042],[0,0.009,-0.0001,0.0042],[0,0.0038,-0.0001,0.0042]],"claw_L_1":[[-0.0001,0.0011,0,0.0038],[-0.0001,0.0082,0,0.0036],[-0.0001,0.0046,0,0.0038]],"claw_L_2":[[0,0.0035,0,0.0045],[0,0.0064,0,0.0045],[0,-0.0007,0,0.0034],[0,0.0154,0.0003,0.0012]],"claw_L_3":[[0,0,0,0.0023],[0,0.0028,0,0.002],[0,0.0056,0,0.0017]],"claw_R_0":[[0,-0.0001,-0.0001,0.0047],[0,0.0101,-0.0001,0.0047],[0,0.0043,-0.0001,0.0047],[0,0.0163,-0.0001,0.0016]],"claw_R_1":[[-0.0001,-0.0001,0,0.0043],[-0.0001,0.0092,0,0.0041],[-0.0001,0.0039,0,0.0043]],"claw_R_2":[[0,0.004,0,0.0051],[0,0.0071,0,0.0051],[0,-0.0008,0,0.0039],[0,0.0173,0.0004,0.0012]],"claw_R_3":[[0,0,0,0.0025],[0,0.0032,0,0.0022],[0,0.0063,0,0.0019]],"leg_L1_0":[[0,0,0,0.0046],[0,0.01,0,0.0046]],"leg_L1_1":[[0,0,0,0.0043],[0,0.0094,0,0.0043],[-0.0001,0.0161,-0.0001,0.0014]],"leg_L1_2":[[0,-0.0001,0,0.004],[0,0.0046,0,0.0036]],"leg_L2_0":[[0,0,0,0.0046],[0,0.01,0,0.0046]],"leg_L2_1":[[0,0,0,0.0043],[0,0.0094,0,0.0043],[0,0.0161,-0.0001,0.0014]],"leg_L2_2":[[0,-0.0001,0,0.004],[0,0.0046,0,0.0036]],"leg_R1_0":[[0,0,0,0.0046],[0,0.01,0,0.0046]],"leg_R1_1":[[0,0,0,0.0043],[0,0.0094,0,0.0043],[0.0001,0.0161,-0.0001,0.0014]],"leg_R1_2":[[0,-0.0001,0,0.004],[0,0.0046,0,0.0036]],"leg_R2_0":[[0,0,0,0.0046],[0,0.01,0,0.0046]],"leg_R2_1":[[0,0,0,0.0043],[0,0.0094,0,0.0043],[0,0.0161,-0.0001,0.0014]],"leg_R2_2":[[0,0.0009,0,0.004],[0,0.0046,0,0.0036]],"shell":[[-0.022,0.0134,-0.0236,0.0298],[-0.0039,0.0044,-0.0191,0.0268],[-0.0265,0.0314,-0.0146,0.0261],[-0.04,0.0269,-0.0146,0.0226],[-0.0355,0.0179,-0.0281,0.0238],[0.0141,-0.0002,-0.0101,0.0163],[0.0006,0.0224,-0.0056,0.0163],[-0.0084,-0.0092,-0.0146,0.0185],[0.0161,0.0086,-0.0158,0.0235],[0.0161,-0.0152,-0.0118,0.0133],[0.0007,-0.0241,-0.0161,0.0092],[-0.0302,0.0027,-0.0098,0.0125],[-0.0302,0.0027,-0.0098,0.0125],[-0.0302,0.0027,-0.0098,0.0125],[-0.0302,0.0027,-0.0098,0.0125]]},"crab":{"body":[[0.0018,-0.0023,0.0017,0.0304],[-0.0053,0.0012,0.0017,0.0298],[0.0053,0.0012,0.0017,0.0298],[-0.0089,-0.0059,-0.0019,0.0259],[0.0089,-0.0059,-0.0019,0.0259],[-0.0018,0.0048,-0.0019,0.0281],[0,0.0066,0.0213,0.0114],[0,0.0142,0.0266,0.0069],[0,0.0142,0.0266,0.0069],[0,0.0142,0.0266,0.0069]],"claw_L_0":[[0,-0.0001,-0.0001,0.0056],[0,0.0121,-0.0001,0.0056],[0,0.0051,-0.0001,0.0056]],"claw_L_1":[[0,0.0018,0,0.0053],[0,0.0117,0,0.0053],[0,0.0067,0,0.0053]],"claw_L_2":[[0,0.0076,0,0.0081],[0,0.0176,0,0.0061],[0,0,0,0.0052],[0,0.0275,0.0008,0.0017]],"claw_L_3":[[0,0,0,0.004],[0,0.005,0,0.0035],[0,0.0112,0,0.003]],"claw_R_0":[[0,-0.0001,-0.0001,0.0056],[0,0.0121,-0.0001,0.0056],[0,0.0051,-0.0001,0.0056]],"claw_R_1":[[0,0.0018,0,0.0053],[0,0.0117,0,0.0053],[0,0.0067,0,0.0053]],"claw_R_2":[[0,0.0076,0,0.0081],[0,0.0176,0,0.0061],[0,0,0,0.0061],[0,0.0275,0.0008,0.0017]],"claw_R_3":[[0,0,0,0.004],[0,0.005,0,0.0035],[0,0.0099,0,0.003],[0,0.0145,0.0001,0.0015]],"eye_L":[[0,0.0169,0,0.005],[0,0.0075,0,0.0038],[0,0.0184,0,0.005],[0.0001,-0.0007,0,0.0014]],"eye_R":[[0,0.0169,0,0.005],[0,0.0075,0,0.0038],[0,0.0184,0,0.005],[-0.0001,-0.0007,0,0.0014]],"leg_L1_0":[[0,0,0,0.0052],[0,0.0112,0,0.0052]],"leg_L1_1":[[0,0,0,0.0048],[0,0.0104,0,0.0048],[-0.0001,0.019,-0.0001,0.0016],[-0.0001,0.0176,-0.0002,0.0043]],"leg_L1_2":[[0,0,0,0.0043],[0,0.0093,0,0.0043]],"leg_L2_0":[[0,0,0,0.0052],[0,0.0112,0,0.0052]],"leg_L2_1":[[0,0,0,0.0048],[0,0.0104,0,0.0048],[0,0.019,-0.0001,0.0016],[0,0.0176,-0.0002,0.0043]],"leg_L2_2":[[0,0,0,0.0043],[0,0.0081,0,0.0043]],"leg_L3_0":[[0,0,0,0.0052],[0,0.0112,0,0.0052]],"leg_L3_1":[[0,0,0,0.0048],[0,0.0104,0,0.0048],[0.0001,0.019,-0.0001,0.0016],[0.0001,0.0176,-0.0002,0.0043]],"leg_L3_2":[[0,0,0,0.0043],[0,0.008,0,0.0043],[0.0001,0.0138,-0.0001,0.0014]],"leg_R1_0":[[0,0,0,0.0052],[0,0.0112,0,0.0052]],"leg_R1_1":[[0,0,0,0.0048],[0,0.0104,0,0.0048],[0.0001,0.019,-0.0001,0.0016],[0.0001,0.0176,-0.0002,0.0043]],"leg_R1_2":[[0,0,0,0.0043],[0,0.008,0,0.0043],[0.0001,0.0138,-0.0001,0.0014]],"leg_R2_0":[[0,0,0,0.0052],[0,0.0112,0,0.0052]],"leg_R2_1":[[0,0,0,0.0048],[0,0.0104,0,0.0048],[0,0.019,-0.0001,0.0016],[0,0.0176,-0.0002,0.0043]],"leg_R2_2":[[0,0,0,0.0043],[0,0.0081,0,0.0043]],"leg_R3_0":[[0,0,0,0.0052],[0,0.0112,0,0.0052]],"leg_R3_1":[[0,0,0,0.0048],[0,0.0104,0,0.0048],[-0.0001,0.019,-0.0001,0.0016],[-0.0001,0.0176,-0.0002,0.0043]],"leg_R3_2":[[0,0,0,0.0043],[0,0.0093,0,0.0043]]},"starfish":{"body":[[-0.0008,0.0481,-0.0016,0.0152],[0.0061,0.0573,0.0007,0.0133],[-0.0077,0.055,0.0007,0.0133],[0.0084,0.0412,0.0007,0.0123],[-0.0077,0.0435,0.0007,0.0133],[0.0107,0.0504,0.0007,0.0125],[-0.0031,0.0619,0.0007,0.0115],[-0.0001,0.0327,-0.0006,0.0093],[-0.0193,0.0495,-0.001,0.0062],[-0.0006,0.034,0.0033,0.0063],[-0.0005,0.0351,0.0038,0.0063]],"arm0_0":[[-0.0014,-0.0017,0.001,0.0104],[0.0014,0.0094,0.001,0.01],[0.0097,-0.0045,0.001,0.0077],[-0.0069,0.0066,0.001,0.0089],[-0.0132,0.003,-0.0003,0.011],[0.0132,0.0066,-0.0013,0.0084]],"arm0_1":[[0.0011,0.0047,0.0004,0.0103],[-0.0011,0.0092,0.0004,0.0091],[-0.0078,0.0025,0.0004,0.0072],[0.0078,0.0025,0.0004,0.0072],[0.011,0.0061,0.0005,0.0082],[-0.011,0.012,-0.0011,0.0014]],"arm0_2":[[0.0009,0.0036,-0.0005,0.0085],[-0.0028,0.0093,-0.0005,0.0068],[-0.0047,0.0017,0.0014,0.0068],[0.0028,0.0111,0.0014,0.0058],[0.0087,0.0063,-0.0006,0.0086]],"arm1_0":[[-0.0014,-0.0017,0.0013,0.0104],[0.0014,0.0094,0.0013,0.01],[0.0069,-0.0045,0.0013,0.0089],[-0.0097,-0.0045,0.0013,0.0077],[-0.0132,0.0034,0.0004,0.0106],[0.0132,0.0086,-0.0031,0.0069]],"arm1_1":[[-0.0011,0.0032,0.0004,0.0101],[0.0011,0.0077,0.0004,0.0094],[0.0078,0.0032,0.0004,0.0072],[-0.0056,0.0099,0.0004,0.0072],[-0.0111,0.0061,0.0005,0.008],[0.0111,0.0117,0.0018,0.006]],"arm1_2":[[-0.0009,0.0025,-0.0002,0.0085],[0.0028,0.01,-0.0002,0.0068],[-0.0028,0.01,-0.0002,0.0071],[0.0066,0.0025,-0.0002,0.0061],[-0.0088,0.0041,-0.0006,0.0042],[-0.0088,0.0015,0.0003,0.0034]],"arm2_0":[[-0.0014,-0.0017,0.0013,0.0104],[0.0014,0.0094,0.0013,0.01],[0.0097,-0.0045,0.0013,0.0077],[-0.0097,-0.0045,0.0013,0.0077],[-0.0131,0.0049,-0.0002,0.0109],[0.0131,0.0066,-0.0014,0.0084]],"arm2_1":[[0.0011,0.0032,0.0002,0.0101],[-0.0011,0.0099,0.0002,0.0086],[-0.0056,0.0032,0.0002,0.0084],[0.0056,0.0099,0.0002,0.0072],[0.011,0.0061,0.0005,0.0082],[-0.011,0.0121,0,0.0058]],"arm2_2":[[-0.0009,0.0025,-0.0002,0.0085],[0.0009,0.01,-0.0002,0.0073],[0.0066,0.0025,-0.0002,0.0061],[-0.0047,0.01,-0.0002,0.0058],[-0.0088,0.0048,0.0002,0.007]],"arm3_0":[[-0.0014,-0.0017,0.0013,0.0104],[0.0014,0.0094,0.0013,0.01],[0.0097,-0.0045,0.0013,0.0077],[-0.0097,-0.0045,0.0013,0.0077],[-0.0132,0.006,0.002,0.0089],[0.0132,0.0066,-0.0012,0.0085]],"arm3_1":[[-0.0011,0.0032,0.0004,0.0101],[0.0011,0.0077,0.0004,0.0094],[0.0078,0.0032,0.0004,0.0072],[-0.0056,0.0099,0.0004,0.0072],[-0.0111,0.0073,0.0027,0.0063],[-0.0111,0.0005,-0.0015,0.0055]],"arm3_2":[[-0.0009,0.0025,-0.0002,0.0085],[0.0028,0.01,-0.0002,0.0068],[-0.0028,0.01,-0.0002,0.0071],[0.0066,0.0025,-0.0002,0.0061],[-0.0088,0.0023,0.0014,0.0074]],"arm4_0":[[-0.0014,-0.0017,0.0013,0.0104],[0.0014,0.0094,0.0013,0.01],[0.0042,-0.0045,0.0013,0.01],[-0.0097,-0.0045,0.0013,0.0077],[-0.0132,0.0073,-0.0008,0.0085],[0.0132,0.0065,0.0001,0.0089]],"arm4_1":[[-0.0011,0.0032,0.0004,0.0101],[0.0011,0.0077,0.0004,0.0094],[0.0078,0.0032,0.0004,0.0072],[-0.0056,0.0099,0.0004,0.0072],[-0.0111,0.0066,0.0002,0.0072],[0.0111,0.0122,0.0001,0.0057]],"arm4_2":[[-0.0009,0.0044,-0.0002,0.0087],[0.0028,0.01,-0.0002,0.0068],[0.0009,0.0025,-0.0002,0.0085],[-0.0047,0.0025,-0.0002,0.0073],[-0.0081,0.0049,-0.0011,0.0066],[-0.0073,0.0117,0.0038,0.005]]},"jellyfish":{"bell":[[0.0002,-0.0059,0.0012,0.0328],[0.0002,-0.0162,0.0012,0.0304],[0.0002,-0.0025,-0.0023,0.0324],[-0.0066,-0.0231,-0.0057,0.0236],[-0.0032,-0.0299,0.008,0.0209],[0.0002,-0.0025,0.0012,0.0326],[0.0036,-0.0231,-0.0091,0.0227],[0.0002,-0.0327,0.0091,0.0171],[0.0108,-0.0327,-0.0011,0.0107],[0.0108,-0.0327,-0.0011,0.0107],[0.0108,-0.0327,-0.0011,0.0107],[0.0108,-0.0327,-0.0011,0.0107],[0.0108,-0.0327,-0.0011,0.0107],[0.0108,-0.0327,-0.0011,0.0107]],"tentacle00_0":[[0.0009,0.0076,0,0.0034],[0.0009,0.0142,0,0.0034],[-0.0001,0.0318,0.0001,0.0017],[0.003,0.0249,0.0002,0.0028],[0.0001,-0.0005,0.0001,0.0022],[0.0033,0.0198,0.0002,0.0029]],"tentacle00_1":[[-0.0014,0.0052,0.0002,0.0032],[-0.004,0.0112,0.0002,0.0032],[0.0001,0.034,0.0001,0.0015],[-0.0041,0.025,0.0001,0.0025],[-0.0056,0.0186,0.0002,0.0025],[0.0001,-0.0002,0.0001,0.0017],[-0.0014,0.0309,0.0002,0.0024]],"tentacle00_2":[[0.0019,0.0067,-0.0002,0.0029],[0.0028,0.0112,-0.0002,0.0025],[-0.0001,0.0363,0.0001,0.0013],[0.0033,0.0246,0.0001,0.0021],[-0.0001,-0.0002,0.0001,0.0016],[0.0049,0.0183,0.0002,0.0021],[0.0012,0.0311,0.0001,0.002]],"tentacle01_0":[[0.0009,0.0046,0,0.0034],[0.0009,0.0111,0,0.0034],[0.0001,0.0318,0.0001,0.0017],[0.0037,0.0217,0.0001,0.003],[0.0039,0.015,0,0.0031],[0.0001,-0.0005,0.0001,0.0019],[0.0016,0.0282,0.0001,0.0029]],"tentacle01_1":[[-0.0017,0.0061,0.0002,0.0032],[-0.0017,0.0122,0.0002,0.0032],[0.0002,0.0348,0,0.0017],[-0.0022,0.0247,0.0001,0.0026],[0.0003,-0.0006,0,0.0017],[-0.0038,0.0186,0.0001,0.0026],[-0.0008,0.0298,0.0001,0.0024]],"tentacle01_2":[[0.0014,0.0041,-0.0001,0.0024],[0.0014,0.0087,-0.0001,0.0024],[0.0003,0.037,0,0.0013],[0.0005,0.0234,0.0001,0.002],[0.0024,0.016,0.0001,0.0022],[-0.0005,0.031,0,0.002],[0.0001,-0.0001,0,0.0016]],"tentacle02_0":[[0.0003,0.0074,0,0.0034],[0.0003,0.0139,0,0.0034],[-0.0001,0.0326,0,0.0016],[0.0023,0.0251,-0.0001,0.0029],[0.0002,-0.0006,-0.0001,0.0021]],"tentacle02_1":[[-0.0018,0.0081,0.0003,0.0032],[-0.0018,0.0143,0.0003,0.0032],[0.0001,0.035,0,0.0015],[-0.0043,0.0261,-0.0001,0.0026],[0.0001,-0.0001,0,0.0017],[-0.0056,0.0195,-0.0001,0.0025],[-0.0013,0.0321,-0.0001,0.0025]],"tentacle02_2":[[0.0027,0.0086,-0.0001,0.003],[0.0046,0.0132,-0.0001,0.0025],[-0.0001,0.0365,0,0.0013],[0.0043,0.0267,0,0.0021],[0.0001,0,-0.0001,0.0016],[0.006,0.0204,0,0.0021],[0.0024,0.0314,-0.0001,0.0021]],"tentacle03_0":[[0.001,0.0066,0,0.0034],[0.001,0.0132,0,0.0034],[-0.0001,0.0301,-0.0001,0.0018],[0.0029,0.0237,-0.0002,0.0029],[0.0001,-0.0005,-0.0001,0.0022],[0.0033,0.0172,-0.0002,0.003]],"tentacle03_1":[[-0.0016,0.0048,0,0.0031],[-0.0041,0.0106,0,0.003],[0.0001,0.0323,-0.0001,0.0015],[-0.0038,0.0235,-0.0001,0.0024],[-0.0055,0.0175,-0.0002,0.0025],[0.0002,-0.0003,-0.0001,0.0018],[-0.0013,0.0292,-0.0001,0.0024]],"tentacle03_2":[[0.0017,0.0071,-0.0003,0.0028],[0.0026,0.0106,-0.0003,0.0024],[0,0.0346,-0.0001,0.0013],[0.0027,0.0235,-0.0001,0.0021],[0,-0.0002,-0.0001,0.0016],[0.0042,0.0174,-0.0001,0.0021],[0.0013,0.0282,-0.0002,0.002]],"tentacle04_0":[[-0.0009,0.0037,0,0.0034],[-0.0028,0.0103,0,0.0034],[0.0001,0.0306,-0.0001,0.0018],[-0.0024,0.0218,-0.0002,0.0029],[-0.0038,0.0163,-0.0001,0.003]],"tentacle04_1":[[0.0011,0.0042,0.0001,0.0031],[0.0011,0.0103,0.0001,0.0031],[0.0001,0.034,-0.0001,0.0016],[0.0007,0.023,-0.0001,0.0026],[0.0021,0.0169,-0.0001,0.0026],[-0.0002,0.0282,-0.0002,0.0024],[-0.0002,-0.0005,-0.0001,0.0017]],"tentacle04_2":[[-0.0003,0.0022,-0.0002,0.0023],[-0.0003,0.0067,-0.0002,0.0023],[-0.0003,0.0357,-0.0001,0.0013],[0.0017,0.0216,-0.0002,0.0021],[0.0018,0.0292,-0.0001,0.002],[0,0.0146,-0.0002,0.0022]],"tentacle05_0":[[-0.0006,0.0084,0,0.0034],[-0.0006,0.0149,0,0.0034],[0,0.0313,-0.0001,0.0017],[-0.0001,-0.0006,-0.0001,0.0022],[-0.0025,0.0242,-0.0001,0.0029]],"tentacle05_1":[[0.0011,0.0043,0.0002,0.0031],[0.0011,0.0103,0.0002,0.0031],[-0.0001,0.0335,0,0.0015],[0.0047,0.0234,-0.0001,0.0025],[0.0053,0.0154,-0.0001,0.0025],[0.0012,0.0308,-0.0001,0.0025],[-0.0001,-0.0001,0,0.0016]],"tentacle05_2":[[-0.001,0.0029,-0.0002,0.0025],[-0.001,0.0082,-0.0002,0.0025],[0,0.0351,0,0.0013],[-0.0051,0.0226,0,0.0022],[-0.006,0.0132,0,0.0022],[-0.0022,0.0299,0,0.0021],[-0.0041,0.0071,0,0.0023]],"tentacle06_0":[[0.001,0.0046,0,0.0034],[0.001,0.0111,0,0.0034],[-0.0002,0.0351,0,0.0018],[0.0033,0.0241,0,0.003],[0.0038,0.0168,0.0001,0.003],[0.0011,0.031,0.0001,0.0028],[-0.0002,-0.0005,0.0001,0.0021]],"tentacle06_1":[[-0.0006,0.004,-0.0004,0.0027],[-0.0016,0.0098,-0.0004,0.0027],[-0.0001,0.0386,0,0.0016],[-0.0022,0.0247,0.0001,0.0026],[-0.0041,0.0172,0.0001,0.0027],[-0.0006,0.0317,0.0001,0.0025],[0.0002,-0.0005,0,0.0016]],"tentacle06_2":[[0.0003,0.0057,0.0001,0.0026],[0.0003,0.0108,0.0001,0.0026],[0.0001,0.0408,0,0.0012],[-0.0003,0.0264,0.0001,0.0021],[-0.0012,0.0344,0,0.002],[0.0006,0.0188,0.0001,0.0021],[-0.0003,-0.0001,0,0.0014]],"tentacle07_0":[[0.0009,0.0076,0,0.0034],[0.0009,0.0142,0,0.0034],[-0.0002,0.0301,0.0001,0.0017],[0.0025,0.0235,0.0002,0.0028],[0,-0.0005,0.0001,0.0022],[0.0028,0.0186,0.0002,0.0029]],"tentacle07_1":[[-0.001,0.004,0,0.0031],[-0.0043,0.0097,0,0.003],[0,0.0321,0.0001,0.0015],[-0.0048,0.0222,0.0002,0.0025],[-0.0057,0.0161,0.0001,0.0025],[-0.0019,0.0288,0.0002,0.0025]],"tentacle07_2":[[0.0017,0.0071,-0.0003,0.0028],[0.0034,0.0105,-0.0003,0.0024],[-0.0002,0.0342,0.0001,0.0013],[0.0035,0.0232,0.0001,0.0021],[-0.0001,-0.0002,0.0001,0.0015],[0.005,0.0172,0.0001,0.0021],[0.0013,0.0292,0.0001,0.002]]},"fish":{"body":[[-0.0008,-0.0005,-0.0012,0.0191],[-0.0008,-0.0005,0.0081,0.0165],[-0.0008,-0.0005,-0.0058,0.0178],[-0.0008,0.0042,0.0012,0.0174],[-0.0008,-0.0028,0.0012,0.0184],[0.0015,0.0018,-0.0035,0.0178],[0.0015,0.0018,0.0058,0.0168]],"fin_L":[[0.0001,0.0055,0,0.0018],[0.0001,0.0088,0,0.0015],[-0.0004,0.0022,0,0.0014]],"fin_R":[[0.0001,0.0044,0,0.0018],[-0.0004,0.0072,0,0.0018],[0.0001,0.0099,0,0.0014],[0,0.001,0,0.0019]],"tail_0":[[0.0004,0.0034,-0.0003,0.0062],[-0.0008,0.0058,-0.0003,0.0057],[-0.0008,0.0022,-0.0003,0.0057]],"tail_1":[[-0.0003,0.0013,0,0.0025],[-0.0051,0.0041,0,0.0025],[0.0038,0.0048,0,0.0025],[0.0097,0.0073,0,0.0031],[-0.0097,0.0099,0.0001,0.0028],[0.0032,0.0089,0,0.0018],[0.0079,0.0111,0.0001,0.0029]]},"seahorse":{"body":[[0.0006,-0.0081,-0.0032,0.0184],[0.0006,0.0142,-0.0032,0.0179],[0.0006,0.0366,-0.0076,0.0139],[0.0006,-0.0259,-0.0076,0.0139],[0.0006,0.0008,0.0013,0.0184],[0.0006,-0.0215,-0.0032,0.0155],[-0.0039,0.0455,-0.0076,0.0095],[0.0051,0.0455,-0.0076,0.0095],[0.0003,0.0487,-0.0067,0.0133],[0,-0.0182,0.013,0.008],[-0.0123,0.0034,-0.0136,0.007],[-0.0035,0.0322,0.0054,0.0078]],"dorsal":[[-0.0021,0.0006,0,0.002],[0.0018,0.0017,0,0.002],[-0.0049,0.0039,0,0.002],[0.0088,0.0062,0,0.0014],[0.0009,0.0091,0.0001,0.0028]],"fin_L":[[0,0.0039,0,0.0017],[-0.0005,0.0062,0,0.0015],[0.0019,0.0058,0.0005,0.0013]],"fin_R":[[0,0.0043,0,0.0017],[0,0.0062,0,0.0015],[0,0.0015,0,0.0013]],"head":[[-0.0015,0.0114,-0.0007,0.017],[0.0018,0.0147,0.0059,0.0164],[0.0018,0.0114,-0.004,0.0159],[-0.0015,0.0147,0.0325,0.0065],[-0.0015,0.0114,0.0059,0.0167],[-0.0015,0.0147,-0.0007,0.017],[0.0018,0.0147,0.0225,0.007],[-0.0048,0.018,0.0059,0.0134],[0.0018,0.0081,0.0059,0.0143],[0,0.0157,-0.0146,0.0153],[0.0005,0.0323,-0.0093,0.0048],[0,-0.0027,-0.0146,0.0061],[0,0.0162,0.0364,0.0048],[-0.0004,0.0323,-0.0098,0.0048],[0.0006,0.0323,-0.0098,0.0048],[0.0006,0.0323,-0.0098,0.0048]],"tail_0":[[0.0002,0.0065,0.0001,0.0125],[0.0002,0.0165,0.0001,0.0105],[0.0002,0.004,-0.0024,0.0113],[-0.0003,0.0229,-0.0004,0.0099]],"tail_1":[[-0.0013,0.0041,-0.0017,0.0098],[0.0011,0.0161,-0.0017,0.0093],[0.0011,0.0041,0.0007,0.0098],[-0.0003,0.0217,-0.0004,0.0091],[-0.0074,0.0124,0.0048,0.0045],[0.0052,-0.0024,-0.0063,0.0049]],"tail_2":[[-0.0002,0.0042,-0.0013,0.0094],[-0.0002,0.0157,-0.0013,0.0086],[-0.0002,0.0111,-0.0013,0.0094]],"tail_3":[[-0.001,0.0039,-0.0015,0.0076],[0.0012,0.0128,-0.0015,0.0066],[-0.001,0.0173,-0.0015,0.0059],[-0.0002,0.0091,-0.0008,0.007],[0,0.0091,-0.0085,0.0043],[0.0025,-0.0028,-0.0017,0.005]],"tail_4":[[0,0.0037,-0.0015,0.0069],[0,0.0099,-0.0015,0.0066],[0,0.016,-0.0015,0.0054]],"tail_5":[[0,0.0018,-0.0024,0.0052],[0,0.008,-0.0055,0.0043],[0,0.0126,-0.0009,0.0038]]},"garden_eel":{"body":[[-0.0006,-0.0062,-0.0008,0.0086],[-0.0006,0.0128,-0.0008,0.0086],[-0.0006,0.0191,-0.0008,0.0086],[0.0002,0.0035,-0.0002,0.0096],[0.0023,-0.0142,0.0027,0.0037],[-0.0013,-0.0142,0.0032,0.0037],[0.0035,-0.0142,-0.0009,0.0036]],"seg_0":[[0,0.0057,-0.0004,0.0094],[0,0.0261,-0.0004,0.0094],[0,0.0377,-0.0004,0.0094],[0.0002,0.0162,-0.0004,0.0101],[0,0.0459,0.0046,0.0048]],"seg_1":[[0,0.0055,0,0.0094],[0,0.0259,0,0.0094],[0,0.0375,0,0.0094],[0.0002,0.0153,0.0008,0.0101],[0,0.0458,0.0045,0.0046]],"seg_2":[[0,0.0055,-0.0011,0.0094],[0,0.0259,-0.0011,0.0094],[0,0.0375,-0.0011,0.0094],[0.0002,0.0157,-0.001,0.0101],[0,0.0459,0.0044,0.0038]],"head":[[-0.0007,0.0248,-0.0001,0.0107],[-0.0007,0.0065,-0.0001,0.0096],[-0.0007,0.0126,-0.0001,0.0101],[0.0001,0.0358,-0.0002,0.0044],[0.0045,-0.0005,-0.0022,0.0052],[0.0031,0.0357,0,0.0034],[0,-0.0005,-0.0048,0.0051]]},"muse":{"upperarm_L":[[0.0158,0.0643,0.0067,0.069],[-0.0006,0.1299,-0.0097,0.0672],[0.0323,0.015,-0.0097,0.0594],[-0.0006,0.1135,0.0067,0.0672],[-0.0285,0.1781,0.066,0.0192],[-0.0628,0.1848,0.0222,0.0198],[-0.027,0.1864,-0.0687,0.0222],[0.0229,0.1679,0.0649,0.0191],[-0.0627,0.1872,-0.0243,0.0205]],"forearm_L":[[-0.002,0.058,-0.0152,0.0548],[-0.002,0.0678,0.0141,0.0548],[-0.002,0.0483,0.0336,0.0451],[0.0078,0.0678,-0.0054,0.0548],[-0.0005,0.1085,-0.0698,0.0175],[-0.0394,0.1096,-0.0517,0.0183],[-0.0617,0.0225,0.011,0.0202],[-0.0584,0.109,-0.0135,0.0185],[0.0579,0.0254,0.022,0.0184]],"hand_L":[[-0.0004,0.051,-0.0034,0.0519],[-0.0004,0.051,0.015,0.0495],[-0.0004,0.051,-0.0127,0.0511],[-0.0004,0.0603,0.0058,0.0503],[0.0001,0.017,-0.0675,0.0188],[0.0562,0.0192,0.0129,0.0192],[-0.0562,0.0181,0.0129,0.0196],[0.0009,0.0216,0.0675,0.0187],[-0.0494,0.0176,-0.033,0.0194]],"upperarm_R":[[-0.0081,0.0809,-0.01,0.0688],[-0.0245,0.0318,0.0064,0.0633],[0.0082,0.1301,0.0064,0.0613],[0.0082,0.1464,-0.0264,0.0528],[-0.0587,-0.0412,-0.0292,0.0241],[0.0657,0.1864,-0.001,0.0204],[0.0196,0.1766,0.0698,0.019],[-0.0698,-0.0443,0.0125,0.01],[-0.023,0.1678,0.0649,0.019]],"forearm_R":[[-0.0012,0.0675,-0.0151,0.0577],[-0.0012,0.0578,0.014,0.0554],[-0.0012,0.0772,0.0334,0.0449],[-0.0012,0.0481,-0.0345,0.0449],[0.0617,0.022,-0.0122,0.0205],[0.0559,0.1054,0.025,0.0172],[-0.06,0.0247,-0.0124,0.0186],[-0.0552,0.1006,0.0234,0.0196],[0.0542,0.0224,0.0348,0.0204]],"hand_R":[[-0.0019,0.0507,0.0049,0.053],[-0.0019,0.0599,-0.0134,0.0484],[-0.0019,0.0415,0.0233,0.0441],[0.0073,0.0415,-0.0226,0.0423],[-0.0447,0.017,-0.0402,0.0196],[0.0567,0.0174,0.0006,0.0201],[-0.0076,0.0169,-0.0664,0.0194],[0.045,0.0177,0.0416,0.0196],[-0.0565,0.0185,0.0006,0.02]],"neck":[[-0.0407,-0.007,0.0807,0.0813],[0.0786,0.0229,0.0508,0.0576],[-0.1004,0.008,0.0658,0.061],[0.019,-0.007,0.0807,0.08],[-0.0407,0.0378,0.0359,0.054],[0.1383,0.0229,0.021,0.0365],[0.0339,0.0378,0.0359,0.054],[-0.1451,0.0229,0.021,0.0365],[0.1425,-0.0008,0.1391,0.017],[0.1859,0.0004,0.0845,0.0187],[0.0896,0.0052,0.1731,0.0191],[-0.1279,0.0017,0.1534,0.0181],[-0.1958,0.0022,0.0653,0.0187]],"shell":[[-0.0177,-0.0335,-0.0004,0.1246],[0.1201,0.0698,0.034,0.0958],[-0.0177,0.1731,0.034,0.0902],[-0.1554,0.0698,0.034,0.0902],[-0.1209,-0.1023,0.034,0.0958],[0.1545,-0.1023,0.034,0.0843],[0.0168,-0.1712,0.034,0.0902],[-0.0177,0.0354,-0.0004,0.1246],[0.1889,0.001,0.034,0.0843],[-0.1898,-0.0335,0.034,0.0843],[0.1201,0.1387,0.034,0.0843],[-0.1209,0.1387,0.034,0.0843],[0.0856,-0.0679,-0.0004,0.0958],[-0.0521,-0.1712,0.034,0.0843],[0.1334,-0.2149,-0.0189,0.021],[0.1448,-0.2045,0.0957,0.0184],[0.2306,0.1215,-0.0001,0.0209],[-0.1345,-0.2108,0.0951,0.0181],[0.0827,0.2267,-0.0314,0.0214],[0.0477,0.1636,-0.0741,0.0251],[0.0891,0.23,0.0962,0.0118],[0.1111,0.0475,-0.0891,0.0246],[0.2325,-0.0809,0.1081,0.0136],[0.0955,-0.1799,-0.0534,0.0242],[-0.1552,0.0035,-0.0726,0.0264],[0.0389,-0.154,-0.078,0.0238],[0.096,0.1211,-0.0792,0.026],[-0.0823,0.1653,-0.067,0.0275],[-0.1734,-0.1868,0.0944,0.0157],[-0.1523,-0.2042,-0.0144,0.0214]],"chest":[[-0.0647,0.0103,0.0898,0.0933],[0.0164,0.0103,0.1033,0.0933],[0.1381,0.0374,0.0222,0.0489],[-0.1728,0.0374,0.0222,0.0489],[0.1516,0.0374,0.0898,0.0489],[0.1786,0.0374,0.0222,0.0489],[0.0435,0.0374,0.0222,0.0489],[-0.1593,0.0374,0.0898,0.0489],[0.137,0.0138,0.1754,0.0225],[0.1193,0.0678,0.1686,0.0206],[-0.1723,0.0079,0.1537,0.0197],[0.21,0.0085,0.0997,0.0184],[0.1823,0.0082,0.1449,0.0193]],"spine":[[-0.068,0.005,0.0911,0.1064],[0.0863,0.0204,0.0757,0.0892],[-0.1605,0.0359,0.0449,0.0648],[0.0246,0.0204,0.0911,0.1032],[0.1788,0.0359,0.0294,0.0558],[0.1788,0.0359,0.0757,0.0558],[0.1171,0.0359,0.1374,0.0558],[-0.1605,0.0359,0.1065,0.0558],[-0.2415,0.0019,0.0016,0.0145],[-0.2395,0.0612,-0.0041,0.0173],[-0.0298,0.07,0.2054,0.0227],[0.0731,0.0701,0.1995,0.0225],[0.1906,-0.0014,0.1445,0.0208]],"hips":[[-0.0641,0.0176,0.0702,0.0889],[0.0462,0.0176,0.0978,0.0889],[0.1289,0.0176,0.0427,0.0722],[-0.1468,0.0176,0.0427,0.0675],[0.0186,-0.0376,0.0427,0.0722],[-0.0365,0.0176,0.0978,0.0889],[-0.0641,-0.0651,0.0151,0.0447],[0.1289,0.0176,0.0978,0.0571],[-0.1646,0.0689,0.1616,0.0187],[0.2379,0.0673,0.0005,0.0106],[-0.2383,0.0678,0.0027,0.0116],[0.2127,0.0699,0.1079,0.0173],[-0.2096,0.0697,0.1138,0.0173],[0.1465,0.0688,0.173,0.019],[-0.0979,0.0688,0.1925,0.0207],[0.1039,-0.0889,-0.0084,0.0168],[-0.0212,0.0673,0.2072,0.0213],[-0.2319,0.0696,0.0597,0.0151]],"head":[[0.0149,0.1184,0.0054,0.1719],[-0.0157,0.2101,0.0054,0.1641],[-0.0463,0.1184,0.0054,0.1641],[0.0761,0.1489,0.0054,0.1531],[0.0761,0.2101,-0.0252,0.1318],[-0.1075,0.1489,-0.0252,0.1252],[-0.0157,0.1489,-0.0252,0.1667],[0.0761,0.1184,0.0054,0.1531],[0.1284,0.3106,0.1079,0.0279],[-0.0364,-0.0027,0.1708,0.0267],[0.0612,-0.0093,0.1639,0.0194],[-0.1048,0.0028,0.1486,0.0273],[0.1155,0.006,0.1476,0.0143],[-0.1933,0.2685,0.068,0.0107],[-0.2003,0.2815,-0.0173,0.0124],[-0.1778,0.2859,-0.0749,0.0236],[-0.2163,0.2516,0.0222,0.0161],[-0.1828,0.2338,0.0975,0.0165]],"shin_L":[[-0.0187,0.045,0.0062,0.0667],[0.0057,0.045,0.0307,0.0623],[0.018,0.045,-0.0305,0.0565],[-0.0187,0.0573,-0.0305,0.0553],[-0.0219,0.0029,-0.0906,0.0216],[0.0834,0.005,0.0001,0.0214],[-0.0664,0.0025,-0.0551,0.0197],[-0.0485,0.0025,0.0761,0.0192],[0.0217,0.0029,-0.0904,0.0216]],"thigh_L":[[-0.0051,0.0098,-0.0083,0.0691],[0.0072,0.0221,0.0285,0.0555],[0.0072,-0.027,-0.0083,0.0555],[0.0195,0.0344,-0.0452,0.0445],[0.0836,0.0571,-0.0029,0.0203],[-0.0342,0.0614,-0.087,0.0219],[-0.063,0.0529,0.0583,0.0223],[-0.0716,0.0612,-0.0499,0.0228],[-0.0825,0.0563,0.0121,0.0202]],"shin_R":[[-0.0074,0.045,0.0181,0.0666],[-0.0074,0.045,-0.0308,0.0589],[0.0293,0.045,-0.0063,0.0565],[0.0049,0.045,0.0303,0.0623],[0.0483,0.0025,-0.0759,0.0191],[-0.0814,0.0036,-0.0188,0.0199],[0.0723,0.0036,0.0466,0.0198],[-0.0001,0.0029,-0.0945,0.0187],[-0.0374,0.0025,0.0838,0.0191]],"thigh_R":[[-0.0059,0.0095,-0.0081,0.0688],[0.0064,0.0217,0.0286,0.0553],[0.0064,-0.0272,-0.0081,0.0553],[0.0064,0.0095,-0.0203,0.0656],[-0.0343,0.0614,-0.087,0.022],[0.0827,0.0563,0.012,0.0203],[-0.0649,0.0544,0.0542,0.0225],[0.0216,0.0601,-0.0926,0.0231],[-0.0719,0.0611,-0.0501,0.0228]],"thumb_L":[[0,0.0226,0.0001,0.0202],[0,0.0418,0.0001,0.018],[0,0.0081,0.0001,0.018],[0,0.0322,0.0001,0.0192]],"thumb_R":[[-0.0014,0.0226,-0.0003,0.0195],[-0.0014,0.0417,-0.0003,0.0178],[-0.0014,0.0083,-0.0003,0.0178],[-0.0014,0.0321,-0.0003,0.019]]}};

// ════════════════════════════════════════════════════════════════ 2b touch
// 当たり判定。体は部品ごとの球（SHAPES）で、骨について動く。胴どうしは、ふれた所で止まるまで離す。
// はさみ・腕・触手は、相手の表面にそって付け根から回す（抱きつくと相手の外側をまわる）。Muse は動かさない。よけるのは生き物のほう。
const LIMBS = { hermit_crab: /^claw_[LR]/, crab: /^(claw|eye)_[LR]/, starfish: /^arm[014]/, jellyfish: /^tentacle\d\d/ };
const SINK = 0.005; // ぬいぐるみどうしが、ふんわり沈む深さ
function createTouch(T, W) {
  const v = new T.Vector3(), u = new T.Vector3(), c0 = new T.Vector3(), c1 = new T.Vector3(), n = new T.Vector3(), ax = new T.Vector3(), dq = new T.Quaternion(), qp = new T.Quaternion(), qi = new T.Quaternion(), ONE = new T.Quaternion();
  const mean = (l, out) => { out.set(0, 0, 0); let k = 0; for (const b of l) { const w = b.r * b.r; out.addScaledVector(b.w, w); k += w; } return k ? out.divideScalar(k) : out; };
  function shapeOf(a) {
    const s = a.body.scale, model = a.body.model, limbs = {}, balls = []; for (const [part, list] of Object.entries(SHAPES[a.kind])) {
      const node = model.getObjectByName(`${a.kind}_${part}`); if (!node) continue; const m = LIMBS[a.kind]?.exec(part), leg = /^(leg|arm[23])/.test(part); let limb = null; if (m) { const root = model.getObjectByName(`${a.kind}_${m[0]}_0`) ?? model.getObjectByName(`${a.kind}_${m[0]}`); limb = limbs[m[0]] ??= { name: m[0], root, on: false, balls: [], joints: [root, ...[1, 2].slice(0, m[0][0] === 'c' ? 1 : 2).map((i) => model.getObjectByName(`${a.kind}_${m[0]}_${i}`))].filter(Boolean).map((node) => ({ node, E: new T.Quaternion(), F: new T.Quaternion(), base: node.quaternion.clone() })) }; }
      for (const q of list) { const b = { node, seg: +(/_(\d)$/.exec(part)?.[1] ?? 0), c: new T.Vector3(q[0], q[1], q[2]), r: q[3] * s, w: new T.Vector3(), limb, leg }; balls.push(b); limb?.balls.push(b); }
    }
    const sh = { a, balls, core: balls.filter((b) => !b.limb), trunk: balls.filter((b) => !b.limb && !b.leg), limbs: Object.values(limbs), stamp: -1, mid: new T.Vector3(), d: new T.Vector3(), squeeze: 0, squeezeTo: 0, sx: 0, sz: 0, press: 1, pressTo: 1 };
    refresh(sh, true); let r = 0, f = 0, reach = 0; const h = a.body.holder.position, cy = Math.cos(a.yaw), sy = Math.sin(a.yaw); for (const b of balls) { const x = b.w.x - h.x, z = b.w.z - h.z, y = b.w.y - h.y; reach = Math.max(reach, Math.hypot(x, y, z) + b.r); if (!b.limb) { r = Math.max(r, Math.hypot(x, z) + b.r); if (!b.leg) f = Math.max(f, x * sy + z * cy + b.r); } } sh.reach = reach * 1.12; sh.foot = r; a.core = f; for (const l of sh.limbs) l.side = Math.sign((l.balls[0].w.x - h.x) * cy - (l.balls[0].w.z - h.z) * sy) || 1; return sh;
  }
  function refresh(sh, force) { if (!force && sh.stamp === W.time) return; sh.stamp = W.time; sh.a.body.holder.updateMatrixWorld(true); for (const b of sh.balls) b.w.copy(b.c).applyMatrix4(b.node.matrixWorld); mean(sh.trunk, sh.mid); }
  // Muse：骨ごとの球。骨が見つからないときは、立ち姿の大きさの球
  let hero = null; function heroShape() {
    const h = W.heroNode; if (!h) return null; if (!hero || hero.node !== h) { const balls = []; for (const [bone, list] of Object.entries(SHAPES.muse)) { const node = h.getObjectByName(bone); if (node) for (const q of list) { const arm = /arm|hand|thumb/.test(bone) ? bone.slice(-1) : ''; balls.push({ node, c: new T.Vector3(q[0], q[1], q[2]), r: q[3] + (arm ? 0.012 : 0.018), w: new T.Vector3(), arm }); }; } if (!balls.length) for (const [y, r] of [[0.18, 0.19], [0.45, 0.2], [0.8, 0.21]]) balls.push({ node: h, c: new T.Vector3(0, y, 0), r, w: new T.Vector3(), arm: '' }); hero = { node: h, balls, body: balls.filter((b) => !b.arm), hands: { L: balls.filter((b) => b.node.name === 'hand_L'), R: balls.filter((b) => b.node.name === 'hand_R') }, arms: ['L', 'R'].map((s) => balls.filter((b) => b.arm === s)).filter((l) => l.length), stamp: -1, mid: new T.Vector3(), k: 1 }; }
    if (hero.stamp !== W.time) { hero.stamp = W.time; h.updateWorldMatrix(true, true); hero.k = h.matrixWorld.getMaxScaleOnAxis(); for (const b of hero.balls) b.w.copy(b.c).applyMatrix4(b.node.matrixWorld); mean(hero.body, hero.mid); } return hero;
  }
  /** a の球の集まりを u の向きへどれだけ動かせば、b の集まりから離れるか（ぴったりの長さ）。flat = 床の上だけで動く */
  function apart(A, B, dir, flat, sink, k = 1) {
    let far = 0; for (const p of A) for (const q of B) { const R = p.r + q.r * k - sink, x = p.w.x - q.w.x, y = p.w.y - q.w.y, z = p.w.z - q.w.z; if (x > R || x < -R || y > R || y < -R || z > R || z < -R) continue; const s2 = x * x + y * y + z * z; if (s2 >= R * R) continue; const e = x * dir.x + y * dir.y + z * dir.z, t = -e + Math.sqrt(Math.max(0, e * e + R * R - s2)); if (t > far) far = t; } return far;
  }
  const move = (sh, dir, t) => { sh.d.addScaledVector(dir, t); for (const b of sh.balls) b.w.addScaledVector(dir, t); sh.mid.addScaledVector(dir, t); };
  const flying = (a) => a.K.swims || a.leaping || (!a.K.fixed && a.pos.y > W.nav.height(a.pos.x, a.pos.z, a.pos.y) + 0.03);
  const ease = (a) => (a.K.fixed ? 0 : a.still || a.act?.clip === 'sleep' ? 0.2 : 1);
  function between(a, b) { // どちらが動くか
    if (a.scene && a.scene === b.scene) return [ease(a) * (a.K.swims && !b.K.swims && !flying(b) ? 3 : 1), ease(b) * (b.K.swims && !a.K.swims && !flying(a) ? 3 : 1)];
    if (a.scene && !b.scene) return [b.K.fixed ? 1 : 0, ease(b)]; if (b.scene && !a.scene) return [ease(a), a.K.fixed ? 1 : 0]; const fa = flying(a), fb = flying(b); return [ease(a) * (fa && !fb ? 6 : 1), ease(b) * (fb && !fa ? 6 : 1)];
  }
  /** 毎フレーム、みんなが動いたあとに 1 回 */
  function solve(dt) {
    const list = W.agents.map((a) => (a.shape ??= shapeOf(a))), near = [], on = new Set(), H = heroShape(), museNear = [];
    for (const s of list) { s.d.set(0, 0, 0); s.squeezeTo = 0; s.pressTo = 1; s.near = null; }
    for (let i = 0; i < list.length; i++) { const a = list[i].a, p = a.body.holder.position; if (a.body.holder.visible === false) continue; for (let j = i + 1; j < list.length; j++) { const q = list[j].a.body.holder.position, R = list[i].reach + list[j].reach; if (Math.abs(p.x - q.x) < R && Math.abs(p.z - q.z) < R && (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2 < R * R && list[j].a.body.holder.visible !== false) { near.push([list[i], list[j]]); on.add(list[i]); on.add(list[j]); (list[i].near ??= []).push(list[j]); (list[j].near ??= []).push(list[i]); } } if (H && (p.x - H.mid.x) ** 2 + (p.z - H.mid.z) ** 2 < (list[i].reach + 0.75) ** 2 && p.y < H.mid.y + 1.1 + list[i].reach) { museNear.push(list[i]); on.add(list[i]); } }
    for (const s of on) refresh(s, true);
    // 0. まわしきれなかった腕のぶんは、体ごと少しはなれる
    for (const S of on) if (S.rest) { S.out ??= new T.Vector3(); S.out.lerp(S.rest, 1 - Math.exp(-14 * dt)); if (!S.a.K.fixed && S.out.lengthSq() > 1e-8) move(S, S.out, 1); S.rest.set(0, 0, 0); }
    // 1. 胴：離す向きは、まん中どうしを結ぶ線。長さはぴったり 1 回で出る
    for (let turn = 0; turn < 3; turn++) { let any = false;
      for (const [A, B] of near) { const a = A.a, b = B.a, same = a.scene && a.scene === b.scene, air = flying(a) || flying(b); u.copy(A.mid).sub(B.mid); if (!air) u.y = 0; else if (!same && a.K.swims !== b.K.swims) u.y += a.K.swims ? 0.12 : -0.12; if (u.lengthSq() < 1e-6) u.set(Math.sin(a.yaw), 0, Math.cos(a.yaw)); u.normalize(); const t = apart(A.core, B.core, u, !air, SINK); if (t <= 0) continue; any = true; const [ma, mb] = between(a, b), m = ma + mb; if (!m) continue; move(A, u, (t * ma) / m); move(B, u, (-t * mb) / m); if (same && !turn) for (const [S, sg] of [[A, 1], [B, -1]]) { const k = Math.min(0.075, (t + S.a.push.length() * 0.6) * 0.7); if (k > S.squeezeTo) { S.squeezeTo = k; const y = S.a.yaw; S.tx = Math.abs(u.x * Math.cos(y) - u.z * Math.sin(y)); S.tz = Math.abs(u.x * Math.sin(y) + u.z * Math.cos(y)); } } }
      if (H) for (const S of museNear) { const a = S.a; if (a.K.fixed) continue; const air = flying(a), part = a.scene?.isMuse; u.copy(S.mid).sub(H.mid); if (!air) u.y = 0; else u.y = Math.max(u.y * 0.4, 0); if (u.lengthSq() < 1e-6) u.set(Math.sin(a.yaw), 0, -Math.cos(a.yaw)); u.normalize(); const t = apart(S.core, H.body, u, !air, SINK, H.k); if (t > 0) { move(S, u, Math.min(t, 0.5)); any = true; }
        for (const arm of H.arms) { mean(arm.filter((b) => S.core.some((q) => (q.w.x - b.w.x) ** 2 + (q.w.y - b.w.y) ** 2 + (q.w.z - b.w.z) ** 2 < (q.r + b.r + 0.02) ** 2)), c0); if (!c0.lengthSq()) continue; u.copy(S.mid).sub(c0); if (!air && part && (a.scene.palm || u.y < -0.35 * Math.hypot(u.x, u.z))) { ax.set(0, -1, 0); const d = apart(S.trunk, arm, ax, false, SINK, H.k); if (d > 0) S.pressTo = Math.min(S.pressTo, Math.max(0.74, S.press * (1 - d / Math.max(0.1, S.mid.y - a.body.holder.position.y + 0.06)))); continue; } if (!air) u.y = 0; if (u.lengthSq() < 1e-6) continue; u.normalize(); const d = apart(S.core, arm, u, !air, SINK, H.k); if (d > 0) { move(S, u, Math.min(d, 0.2)); any = true; } } }
      if (W.flyer) for (const S of list) { const a = S.a, f = W.flyer.balls; if (a.K.fixed || (S.mid.x - f[0].w.x) ** 2 + (S.mid.y - f[0].w.y) ** 2 + (S.mid.z - f[0].w.z) ** 2 > (S.reach + 0.4) ** 2) continue; if (!on.has(S)) { on.add(S); refresh(S, true); } const air = flying(a); u.copy(S.mid).sub(f[0].w); if (!air) u.y = 0; if (u.lengthSq() < 1e-6) continue; u.normalize(); const t = apart(S.core, f, u, !air, SINK); if (t > 0) { move(S, u, Math.min(t, 0.2)); S.fast = true; any = true; } }
      if (!any) break; }
    const cap = Math.max(0.05, 1.6 * dt);
    for (const S of list) { const a = S.a, L = S.d.length(); if (L > (S.fast ? 0.1 : cap)) S.d.multiplyScalar((S.fast ? 0.1 : cap) / L); S.fast = false;
      S.squeeze = damp(S.squeeze, S.squeezeTo, 9, dt); S.press = damp(S.press, S.pressTo, S.pressTo < S.press ? 40 : 2.5, dt); if (S.squeezeTo > 0) { S.sx = damp(S.sx, S.tx, 9, dt); S.sz = damp(S.sz, S.tz, 9, dt); }
      if (L > 1e-6) { if (a.scene || a.hold) a.push.add(S.d); else { const x = a.pos.x + S.d.x, z = a.pos.z + S.d.z; if (a.K.swims) { a.pos.x = x; a.pos.z = z; a.pos.y = Math.max(a.pos.y + S.d.y, W.nav.height(x, z, a.pos.y) + 0.2); if (W.nav.air(a.pos.x, a.pos.y, a.pos.z) < 0.06) { a.pos.x -= S.d.x; a.pos.z -= S.d.z; } } else if (W.nav.clear(x, z) > 0.1) { a.pos.x = x; a.pos.z = z; } } a.write(0); }
      const k = a.body.scale * (a.grow ?? 1), sq = S.squeeze; if (sq > 1e-3 || S.press < 0.999 || S.was) { a.body.holder.scale.set(k * (1 - sq * S.sx), k * (1 + sq * 0.45) * S.press, k * (1 - sq * S.sz)); S.was = sq > 1e-3 || S.press < 0.999; }
    }
    // 2. 腕：相手の表面まで回す
    for (const S of on) if (S.limbs.length || S.near) refresh(S, true);
    for (const S of on) for (const l of S.limbs) { limb(S, l, dt, H && museNear.includes(S) ? H : null); if (l.on) show(l, dt); } for (const S of list) if (!on.has(S)) for (const l of S.limbs) if (l.on) { relax(l, dt); show(l, dt); }
  }
  const obst = [], turnOf = (o) => o.node.quaternion.copy(o.E).multiply(o.base), seen = (o) => o.node.quaternion.copy(o.F).multiply(o.base),
    show = (l, dt) => { const k = 1 - Math.exp(-28 * dt); for (const o of l.joints) { o.F.slerp(o.E, k); seen(o); } }, /* 見える腕は、計算した向きへなめらかに寄る */ follow = (l) => { l.root.updateMatrixWorld(true); for (const b of l.balls) b.w.copy(b.c).applyMatrix4(b.node.matrixWorld); };
  const relax = (l, dt) => { let far = false; for (const o of l.joints) { o.E.slerp(ONE, 1 - Math.exp(-5 * dt)); if (Math.abs(o.E.w) > 0.99995) { o.E.identity(); if (Math.abs(o.F.w) < 0.9999) far = true; else o.F.identity(); } else far = true; turnOf(o); } l.on = far; };
  function bend(l, o, by, most) { // 部品 o を、世界の軸 ax のまわりに by だけ回す
    dq.setFromAxisAngle(ax, by); o.node.parent.getWorldQuaternion(qp); qi.copy(qp).invert(); dq.premultiply(qi).multiply(qp); o.E.premultiply(dq); if (o.E.w < 0) o.E.set(-o.E.x, -o.E.y, -o.E.z, -o.E.w); const ang = 2 * Math.acos(Math.min(1, o.E.w)); if (ang > most) o.E.slerp(ONE, 1 - most / ang); l.on = true; turnOf(o); follow(l);
  }
  /** 抱きつく腕は相手の背中と前へ、ハイタッチの手は相手の手へ。返り値 = 強さ */
  function goal(S, l, H) {
    const a = S.a, clip = a.act?.clip; if ((clip !== 'hug' && clip !== 'high_five') || !a.scene || l.name[0] === 'e' || l.name[0] === 't') return 0; let O = null; for (const o of S.near ?? []) if (o.a.scene === a.scene && !flying(o.a) && (!O || o.mid.distanceTo(S.mid) < O.mid.distanceTo(S.mid))) O = o;
    const near1 = (p) => S.limbs.every((q) => q === l || q.name[0] === 'e' || q.root.getWorldPosition(c0).distanceTo(p) >= l.root.getWorldPosition(c1).distanceTo(p));
    if (clip === 'hug') { if (!O || l.name === 'arm0') return 0; u.copy(O.mid).sub(S.mid).setY(0); if (u.lengthSq() < 1e-6) return 0; u.normalize(); if (!near1(O.mid)) return 0; const sd = -Math.sin(a.yaw) * u.z + Math.cos(a.yaw) * u.x > 0 ? -1 : 1, r = O.foot; // 近いほうの腕を、相手の背中へ。もう片方は、もとの動きのまま（顔をかくさない）
      goalAt.set(O.mid.x - u.z * sd * r + u.x * r * 0.45, Math.max(O.mid.y, a.body.holder.position.y + 0.09), O.mid.z + u.x * sd * r + u.z * r * 0.45); return 0.9; }
    const t = (a.body.time - a.body.cue('high_five', 'hit')) / 0.2, w = Math.exp(-t * t); if (w < 0.05) return 0; 
    if (a.scene.isMuse && H && (!O || O.a.act?.clip !== 'high_five')) { const p = palm('R', goalAt); return p && near1(goalAt) ? w : 0; }
    if (!O || O.a.act?.clip !== 'high_five') return 0; if (!near1(O.mid)) return 0; const top = (q) => q.a.body.holder.position.y + q.a.top; goalAt.copy(S.mid).add(O.mid).multiplyScalar(0.5); goalAt.y = (top(S) + top(O)) / 2 + 0.01; return w;
  }
  const goalAt = new T.Vector3(); function palm(side, out) { const H = heroShape(), l = H?.hands[side]; if (!l?.length) return null; mean(l, out); let low = 1e9; for (const b of l) low = Math.min(low, b.w.y - b.r); return { low, r: l[0].r }; }
  function limb(S, l, dt, H) {
    if (l.on) { relax(l, dt); follow(l); }
    l.tired = Math.max(0, (l.tired ?? 0) - 1.5 * dt); const a0 = S.a, w = goal(S, l, H) * (1 - l.tired); if (w > 0.02) { l.tip ??= l.balls.reduce((m, b) => (b.w.distanceTo(l.root.getWorldPosition(c0)) > m.w.distanceTo(c0) ? b : m), l.balls[0]); const k = 1 - Math.exp(-(a0.act?.clip === "hug" ? 7 : 22) * w * dt); for (let q = l.joints.length * 2 - 1; q >= 0; q--) { const o = l.joints[q % l.joints.length]; o.node.getWorldPosition(c1); v.copy(l.tip.w).sub(c1); u.copy(goalAt).sub(c1); ax.copy(v).cross(u); const s1 = ax.length(); if (s1 < 1e-7) continue; const by = Math.atan2(s1, v.dot(u)); ax.divideScalar(s1); bend(l, o, by * k * (q % l.joints.length ? 0.6 : 1), q % l.joints.length ? 0.9 : 1.3); } }
    const a = S.a, jelly = a.kind === 'jellyfish'; S.rest ??= new T.Vector3(); obst.length = 0; l.root.getWorldPosition(c1); let R = 0; for (const b of l.balls) R = Math.max(R, b.w.distanceTo(c1) + b.r); R *= 1.15;
    const add = (list, k, same) => { for (const q of list) if (c1.distanceTo(q.w) < R + q.r * k) obst.push(q, k, same); }; for (const O of S.near ?? []) add(O.balls, 1, !!a.scene && O.a.scene === a.scene); if (H) add(H.balls, H.k, !!a.scene?.isMuse); for (const q of a.scene?.solids ?? []) add([q], 1, true); if (W.flyer) add(W.flyer.balls, 1, false); if (!obst.length) return;
    const last = jelly ? 14 : 10; for (let turn = 0; turn <= last; turn++) {
      let deep = 0.002, hit = null, on1 = null, same = false; for (const b of l.balls) for (let i = 0; i < obst.length; i += 3) { const q = obst[i], r = b.r + q.r * obst[i + 1] - SINK * 0.8, x = b.w.x - q.w.x, y = b.w.y - q.w.y, z = b.w.z - q.w.z, d2 = x * x + y * y + z * z; if (d2 >= r * r) continue; const d = r - Math.sqrt(d2); if (d > deep) { deep = d; hit = b; on1 = q; same = obst[i + 2]; } } if (!hit) break;
      n.copy(hit.w).sub(on1.w); if (n.lengthSq() < 1e-8) n.set(0, 1, 0); n.normalize(); if (turn === last) { if (deep > 0.004) l.tired = Math.min(1, l.tired + 0.35); if (deep > 0.006 && deep > S.rest.length()) { S.rest.copy(S.mid).sub(on1.w); if (!flying(a)) S.rest.y = 0; S.rest.setLength(Math.min(0.045, deep)); } break; }
      if (same && turn < last - 4) { if (jelly) { v.copy(l.root.getWorldPosition(c1)).sub(S.mid); v.y = 0; if (v.lengthSq() > 1e-8) n.addScaledVector(v.normalize(), 0.7); } else { n.x += Math.cos(a.yaw) * l.side * 0.55; n.z -= Math.sin(a.yaw) * l.side * 0.55; n.y += 0.12; } n.normalize(); } // 抱きつくときは、外がわへ
      const o = l.joints[turn % 2 ? Math.min(hit.seg, l.joints.length - 1) : 0], most = o === l.joints[0] ? 1.35 : 1.0; o.node.getWorldPosition(c1); v.copy(hit.w).sub(c1); ax.copy(v).cross(n); const lever = ax.length(); if (lever < 1e-5) continue; ax.divideScalar(lever); bend(l, o, Math.min(0.45, (deep * 1.05) / Math.max(lever, v.length() * 0.45)), most);
    }
  }
  return { solve, shapeOf, /** 動きを進める前と後に：回した腕をもどし、もとの向きをおぼえる */ before(a) { for (const l of a.shape?.limbs ?? []) if (l.on) for (const o of l.joints) o.node.quaternion.copy(o.base); }, after(a) { for (const l of a.shape?.limbs ?? []) for (const o of l.joints) { o.base.copy(o.node.quaternion); if (l.on) seen(o); } }, hero: heroShape, palm: (side) => { const p = palm(side, goalAt); return p && { x: goalAt.x, y: p.low, z: goalAt.z }; } };
}

// ════════════════════════════════════════════════════════════════ 3 agent
/** 1 匹。体（body）と、いまの場所・向き・速さ・行き先。W は部屋ぜんぶ（nav、ほかの生き物、Muse）。 */
function createAgent(T, W, body, { name, kind, index }) {
  const K = KINDS[kind], { nav, rnd } = W, s = body.scale;
  const box = body.box;
  const a = {
    name, kind, index, K, body, pos: P(0, 0, 0), yaw: 0, vel: 0, v3: new T.Vector3(), path: null, goal: null, fast: false, moving: false, arrived: true,
    script: null, scene: null, act: null, look: null, hold: null, tilt: { x: 0, z: 0 }, lift: 0, bob: rnd() * TAU, bobRate: 0.8 + rnd() * 0.5, mood: { sleepy: rnd() * 0.5, sulky: null, social: rnd() },
    front: (box.max[2]) * s, back: -box.min[2] * s, wide: ((box.max[0] - box.min[0]) / 2) * s, top: box.max[1] * s, face: P(0, 0, 0), stuck: 0, lastActs: [], floats: !!K.swims, zone: -1, push: new T.Vector3(), grow: 1,
  };
  a.head = () => P(a.pos.x + body.holder.position.x - a.pos.x, body.holder.position.y + a.top + 0.05, body.holder.position.z);
  a.dir = (d = 0) => ({ x: Math.sin(a.yaw + d), z: Math.cos(a.yaw + d) });
  a.place = (p, yaw) => { a.pos.x = p.x; a.pos.z = p.z; a.pos.y = K.swims ? p.y ?? 1 : p.y ?? nav.height(p.x, p.z); if (yaw !== undefined) a.yaw = yaw; a.path = null; a.moving = false; a.vel = 0; a.v3.set(0, 0, 0); a.write(0); };

  /** p のほうを向く角度。場面の中では、見ている人に顔が見えるよう、すこし手前へ開く（舞台の役者と同じ） */
  a.aim = (p) => { p = typeof p === 'function' ? p() : p; if (p.yaw !== undefined) return p.yaw; const h = heading(a.pos, p); if (!a.cheat || !a.scene) return h; return h + clamp(wrap(Math.atan2(W.camera.x, W.camera.z) - h), -a.cheat, a.cheat); };
  // ---- 行き先
  const others = (skip) => { // いま止まっている者を、よける円として
    const l = []; for (const b of W.agents) if (b !== a && b !== skip && !b.K.swims && !b.moving) l.push({ x: b.pos.x, z: b.pos.z, r: a.K.r + b.K.r + 0.05 });
    const h = W.hero; if (h) l.push({ x: h.x, z: h.z, r: a.K.r + 0.34 }); return l;
  };
  a.go = (p, { fast = false, near = 0, side, ignore, speed, plan = true } = {}) => {
    if (a.leaping) { a.queued = [p, { fast, near, side, ignore, speed, plan }]; a.arrived = false; return true; } // 跳んでいる間は、着地してから
    a.goal = p; a.fast = fast; a.pace = speed ?? (fast ? K.fast : K.slow * (0.85 + rnd() * 0.35)); a.near = near; a.ignore = ignore; a.tries = 0; a.stuck = 0; a.best = 9; a.idleWay = 0; a.wantSide = side; a.roll = null;
    if (K.fixed) { a.arrived = true; return true; }
    a.path = K.swims ? nav.swim(a.pos, p) : plan ? nav.path(a.pos, p, others(ignore)) : [P(p.x, p.y ?? nav.height(p.x, p.z), p.z)];
    a.arrived = !a.path; a.moving = !!a.path; a.leaping = null;
    if (K.side && a.path) pickSide();
    return !!a.path;
  };
  a.stop = () => { a.queued = null; a.path = null; a.moving = false; a.arrived = true; a.roll = null; };
  function pickSide() { // カニは横歩き：顔が見えるほう（手前）を向く側で進む
    const q = a.path[a.path.length > 1 && flat(a.pos, a.path[0]) < 0.25 ? 1 : 0], h = heading(a.pos, q), d = flat(a.pos, a.path[a.path.length - 1]);
    if (a.wantSide === 0 || (d < 0.28 && a.path.length === 1 && a.wantSide === undefined)) { a.side = 0; return; }
    if (a.wantSide) { a.side = a.wantSide; return; }
    const look = W.camera ?? { x: 0.7, z: 0.7 }, score = (sd) => { const y = h - sd * Math.PI / 2; return Math.sin(y) * look.x + Math.cos(y) * look.z - 0.25 * Math.abs(wrap(y - a.yaw)); };
    a.side = score(1) >= score(-1) ? 1 : -1; // 1 = 自分の左へ、-1 = 右へ
  }

  // ---- 動き（一度きり・くり返し）
  a.do = (clip, o = {}) => { a.act = { clip, until: o.until ?? null, ...o }; const v = o.face === undefined && VARY[clip]; body.swap = v && W.rnd() < 0.55 ? [v[0], v[1 + Math.floor(W.rnd() * (v.length - 1))]] : null; body.play(clip, { again: true, ...o }); if (o.face !== undefined) body.face(o.face); };
  a.undo = () => { a.act = null; body.face(''); body.swap = null; };
  /** 気分：しばらくのあいだの、ふだんの顔。feel('proud', 12) のように出来事のあとにも */
  a.feel = (face, sec = 12) => { body.mood = face; a.moodUntil = W.time + sec; };
  a.sign = (what, o) => W.signs?.show(what, a.head, o);

  // ---- 毎フレーム
  const away = new T.Vector3(), want = new T.Vector3();
  function walkStep(dt) {
    let turning = 0, speed = 0;
    if (a.leaping) { // 段を跳ぶ
      const l = a.leaping; l.t += dt; const u = clamp((l.t - 0.16) / l.time);
      a.pos.x = lerp(l.a.x, l.b.x, smooth(u)); a.pos.z = lerp(l.a.z, l.b.z, smooth(u)); a.pos.y = lerp(l.a.y, l.b.y, smooth(u)) + l.high * 4 * u * (1 - u);
      a.yaw += clamp(wrap(l.yaw - a.yaw), -8 * dt, 8 * dt);
      if (l.t > l.time + 0.3) { a.leaping = null; if (a.act?.leap) a.act = null; a.path?.shift(); if (a.queued) { const q = a.queued; a.queued = null; a.go(...q); } else if (!a.path?.length) a.stop(); else if (K.side) pickSide(); }
      return;
    }
    if (a.path && a.path.length) {
      let q = a.path[0];
      const last = a.path.length === 1, d = flat(a.pos, q);
      if (q.leap) {
        const yaw = heading(a.pos, q) - (K.side && a.side ? 0 : 0), e = wrap(yaw - a.yaw);
        if (Math.abs(e) > 0.15) { turning = clamp(e * 6, -K.turn, K.turn); a.vel = 0; }
        else { a.leaping = { a: { ...a.pos }, b: { ...q }, yaw, t: 0, time: 0.62, high: 0.1 + Math.max(0, q.y - a.pos.y) * 0.5 }; body.play('hop', { again: true, speed: 1.0 }); a.act = { clip: 'hop', leap: true }; return; }
      } else {
        const stopAt = last ? a.near : 0;
        const past = !last && d < 0.3 && nav.line(a.pos, a.path[1], 0.13) && Math.cos(wrap(heading(a.pos, q) - heading(q, a.path[1]))) < 0.35;
        if (d < (a.best ?? 9) - 0.01) { a.best = d; a.idleWay = 0; } else a.idleWay = (a.idleWay ?? 0) + dt; if (a.idleWay > 1.3) { a.idleWay = 0; a.best = 9; a.stuck = 9; } // 近づけないまま時間がたったら、道を引き直す
        if (d <= stopAt + (last ? 0.012 : 0.07) || past) { a.best = 9; a.idleWay = 0; a.path.shift(); if (!a.path.length) { a.stop(); } }
        else {
          // 角を曲がるときは少し先を見る
          let aim = q; if (!last && !a.path[1].leap && d < 0.3) { const w = 1 - d / 0.3; aim = P(lerp(q.x, a.path[1].x, w * 0.45), 0, lerp(q.z, a.path[1].z, w * 0.45)); }
          let h = heading(a.pos, aim);
          h = dodge(h, dt); if (h === null) { a.vel = damp(a.vel, 0, 10, dt); }
          else {
            const rolled = a.roll ? a.roll * Math.PI / 2 : K.side && a.side ? a.side * Math.PI / 2 : 0, e = wrap(h - rolled - a.yaw);
            let left = d - stopAt; for (let k = 1; k < a.path.length && left < 1; k++) { if (a.path[k].leap) break; left += flat(a.path[k - 1], a.path[k]); }
            const top = Math.min(a.pace, Math.sqrt(2 * 0.55 * Math.max(0, left)) + 0.02), bend = Math.abs(e) > 0.9 && !a.fast ? 0 : Math.max(0.12, Math.cos(Math.min(1.45, Math.abs(e))));
            const go = top * bend; a.vel += clamp(go - a.vel, -2.4 * dt, (a.fast ? 1.6 : 0.7) * dt);
            const yawMax = K.turn * (bend === 0 ? 1 : 1.15); turning = clamp(e * 7, -yawMax, yawMax);
            speed = a.vel;
          }
          if (h !== null && a.vel > 1e-4) {
            const dir = a.roll || (K.side && a.side) ? a.yaw + turning * dt + (a.roll ? a.roll * Math.PI / 2 : a.side * Math.PI / 2) : a.yaw + turning * dt;
            // 進む向きは体の向き（横歩きは真横）。足がすべらない
            const st = a.vel * dt; let nx = a.pos.x + Math.sin(dir) * st, nz = a.pos.z + Math.cos(dir) * st;
            if (nav.clear(nx, nz) < Math.min(0.1, nav.clear(a.pos.x, a.pos.z))) { a.stuck += dt * 3; nx = a.pos.x; nz = a.pos.z; }
            a.pos.x = nx; a.pos.z = nz;
          } else a.stuck += dt;
        }
      }
      if (a.stuck > 1.6 && a.path) { a.stuck = 0; if (++a.tries > 4 || !a.goal) a.stop(); else { const { tries, pace, side } = a; const p = nav.path(a.pos, a.goal, others(a.ignore)); if (!p) a.stop(); else { a.path = p; a.moving = true; a.tries = tries; a.pace = pace; if (K.side) pickSide(); else a.side = side; } } }
    } else {
      a.vel = 0;
      if (a.look || a.mark) { const e = wrap(a.aim(a.look ?? a.mark) - a.yaw); if (Math.abs(e) > (a.turning ? 0.03 : 0.3)) { turning = clamp(e * 6, -K.turn, K.turn); a.turning = true; } else a.turning = false; }
    }
    a.yaw = wrap(a.yaw + turning * dt); a.turn = turning; a.speed = speed;
    a.pos.y = damp(a.pos.y, nav.height(a.pos.x, a.pos.z, a.pos.y), 16, dt);
  }
  /** 前にいる者をよける。返り値 = 進む向き（null = 待つ） */
  function dodge(h, dt) {
    let best = null, near = 1e9; const look = a.fast ? 0.62 : 0.46;
    const test = (x, z, r, b) => {
      const dx = x - a.pos.x, dz = z - a.pos.z, d = Math.hypot(dx, dz); if (d > r + look || d < 1e-4) return;
      const along = Math.sin(h) * dx + Math.cos(h) * dz, off = Math.cos(h) * dx - Math.sin(h) * dz; // off > 0 = 進む向きの左にいる
      if (along < -0.02 || Math.abs(off) > r) return; if (d < near) { near = d; best = { off, r, d, b, along }; }
    };
    for (const b of W.agents) if (b !== a && b !== a.ignore && !(a.scene && a.scene === b.scene && a.scene.close)) { if (b.K.swims && b.pos.y - b.K.low > a.pos.y + a.top + 0.05) continue; test(b.pos.x, b.pos.z, a.K.r + b.K.r + 0.02, b); }
    if (W.hero && a.ignore !== 'hero') test(W.hero.x, W.hero.z, a.K.r + 0.33, null);
    for (const o of W.stages ?? []) if (o.S !== a.scene && !o.air) { const R = o.r + a.K.r * 0.5, d = Math.hypot(o.x - a.pos.x, o.z - a.pos.z); if (d > R * 0.92) test(o.x, o.z, R, null); } // やっている場面の、まん中は通らない
    if (!best) { a.waiting = 0; return h; }
    const end = a.path[a.path.length - 1]; if (a.path.length === 1 && flat(a.pos, end) < near - best.r * 0.4) return h;
    if (best.b?.moving && best.b.index < a.index && best.d < best.r + 0.12) { a.waiting = (a.waiting ?? 0) + dt; if (a.waiting < 1.2) return null; }
    const side = best.off > 0 ? -1 : 1, push = clamp((best.r + look - best.d) / look, 0, 1), deg = (0.35 + 1.05 * push) * side;
    const p = h + deg, q = 0.16; if (nav.clear(a.pos.x + Math.sin(p) * q, a.pos.z + Math.cos(p) * q) < 0.12) { const o = h - deg; return nav.clear(a.pos.x + Math.sin(o) * q, a.pos.z + Math.cos(o) * q) < 0.12 ? null : o; }
    if (best.d < best.r * 0.8) a.stuck += dt * 0.5;
    return p;
  }
  function swimStep(dt) {
    const v = a.v3; want.set(0, 0, 0); let speed = 0;
    if (a.path && a.path.length) {
      const q = a.path[0], last = a.path.length === 1, dx = q.x - a.pos.x, dy = q.y - a.pos.y, dz = q.z - a.pos.z, d = Math.hypot(dx, dy, dz);
      if (d < (last ? Math.max(0.03, a.near) : 0.28)) { a.path.shift(); if (!a.path.length) a.stop(); }
      else {
        speed = last ? Math.min(a.pace, 0.03 + d * (a.fast ? 2.6 : 1.3)) : a.pace;
        if (kind === 'jellyfish') { const c = body.clip, len = body.length(c), at = body.cue(c, 'push') / (len || 1), u = len ? (((body.time / len - at) % 1) + 1) % 1 : 0; speed *= 0.45 + 1.25 * Math.exp(-3.2 * u) * smooth(u / 0.08); }
        want.set(dx, dy, dz).multiplyScalar(speed / d);
      }
    } else if (a.look || a.mark) { const e = wrap(a.aim(a.look ?? a.mark) - a.yaw); a.turn = clamp(e * 3, -K.turn, K.turn); }
    // 物・ほかの生き物・Muse からはなれる
    const c = nav.air(a.pos.x, a.pos.y, a.pos.z);
    if (c < 0.2 && !a.close) { nav.away(a.pos, away); want.addScaledVector(away, (0.2 - c) * 5); }
    if (!(a.scene && a.scene.close)) for (const b of W.agents) if (b !== a && b !== a.ignore && !b.K.fixed) { const dx = a.pos.x - b.pos.x, dy = (a.pos.y - b.pos.y - (b.K.swims ? 0 : 0.12)) * 0.6, dz = a.pos.z - b.pos.z, d = Math.hypot(dx, dy, dz), r = a.K.r + b.K.r + 0.1; if (d < r && d > 1e-4) { away.set(dx / d, (dy / d) * 0.6, dz / d); want.addScaledVector(away, (r - d) * 1.8); } }
    if (speed && !a.close && a.path?.length) { // 早めに、横へまわる
      const end = a.path[a.path.length - 1], q0 = a.path[0];
      const round = (x, y, z, r, flatly) => { const dx = x - a.pos.x, dy = flatly ? 0 : (y - a.pos.y) * 0.7, dz = z - a.pos.z, d = Math.hypot(dx, dy, dz), far = r + 0.55; if (d > far || d < 1e-3 || Math.hypot(end.x - x, flatly ? 0 : (end.y - y) * 0.7, end.z - z) < r + 0.3 || Math.hypot(q0.x - a.pos.x, q0.z - a.pos.z) < d * 0.8) return; const w = Math.hypot(want.x, want.z) || 1, on = (want.x * dx + want.z * dz) / (w * d); if (on < 0.25) return; const off = (want.z * dx - want.x * dz) / w, sg = Math.abs(off) < 0.03 ? (a.index % 2 ? 1 : -1) : off > 0 ? -1 : 1, k = speed * 1.5 * on * Math.min(1, (far - d) / 0.45); want.x += (want.z / w) * sg * k; want.z -= (want.x / w) * sg * k; };
      if (W.hero && a.ignore !== 'hero' && a.pos.y - K.low < W.hero.y + 1.12) round(W.hero.x, 0, W.hero.z, K.r + 0.3, true); for (const b of W.agents) if (b !== a && b !== a.ignore && b.K.swims && !(a.scene && a.scene === b.scene)) round(b.pos.x, b.pos.y, b.pos.z, K.r + b.K.r); for (const o of W.stages ?? []) if (o.S !== a.scene) round(o.x, o.y, o.z, o.r + (o.muse ? 0.1 : 0), o.muse && a.pos.y - K.low < o.y + 0.85); }
    if (W.flyer) { const f = W.flyer.pos, dx = a.pos.x - f.x, dy = (a.pos.y - f.y) * 0.8, dz = a.pos.z - f.z, d = Math.hypot(dx, dy, dz); if (d < 0.75 && d > 1e-3) want.add(away.set(dx / d, dy / d, dz / d).multiplyScalar((0.75 - d) * (a.scene ? 1 : 1.8))); } // カモメに道をあける
    if (W.hero && !a.close && a.ignore !== 'hero') { const dx = a.pos.x - W.hero.x, dz = a.pos.z - W.hero.z, d = Math.hypot(dx, dz), r = a.K.r + 0.36; if (d < r && a.pos.y - K.low < W.hero.y + 1.12) want.add(away.set(dx / (d || 1), 0.5, dz / (d || 1)).multiplyScalar((r - d) * 3)); }
    const k = 1 - Math.exp(-(a.path ? (a.fast ? 5.5 : 3.2) : 2.2) * dt); v.lerp(want, k);
    a.pos.x += v.x * dt; a.pos.y += v.y * dt; a.pos.z += v.z * dt;
    a.speed = v.length();
    if (a.path && !a.look && a.speed > 0.05) {
      if (kind === 'fish' || kind === 'seahorse') { const e = wrap(Math.atan2(v.x, v.z) - a.yaw); a.turn = clamp(e * 5, -K.turn, K.turn); }
      else { const cam = W.camera ?? { x: 0.7, z: 0.7 }, y = Math.atan2(v.x + cam.x * 0.25, v.z + cam.z * 0.25); a.turn = clamp(wrap(y - a.yaw) * 1.5, -K.turn, K.turn); }
    } else if (!a.look) a.turn = damp(a.turn ?? 0, 0, 6, dt);
    a.yaw = wrap(a.yaw + (a.turn ?? 0) * dt);
    const f = { x: Math.sin(a.yaw), z: Math.cos(a.yaw) }, ahead = v.x * f.x + v.z * f.z, lat = v.x * f.z - v.z * f.x;
    const tx = kind === 'fish' ? clamp(-v.y * 1.5, -0.6, 0.6) : clamp(ahead * (kind === 'jellyfish' ? 1.5 : 0.75), -0.45, 0.5), tz = kind === 'fish' ? clamp((a.turn ?? 0) * -0.1, -0.35, 0.35) : clamp(-lat * 1.4, -0.4, 0.4);
    a.tilt.x = damp(a.tilt.x, tx, 4, dt); a.tilt.z = damp(a.tilt.z, tz, 4, dt);
  }
  function choose() { // いまの速さに合う動き
    if (a.act) return;
    if (K.fixed) { body.play(a.calm ?? 'idle'); return; }
    if (K.swims) {
      if (a.speed > 0.05 && a.path) { const quick = a.fast && a.speed > K.slow * 1.5, c = quick ? 'dash' : 'swim'; body.play(c, { fade: 0.25, speed: clamp(quick ? a.speed / K.fast : 0.55 + (0.6 * a.speed) / K.slow, 0.5, 1.7) }); }
      else body.play(a.calm ?? 'idle', { fade: 0.35 });
      return;
    }
    if (a.vel > 0.012) {
      let c = a.fast ? K.gaits.fast : K.gaits.slow, len = 1;
      if (a.roll) c = a.roll > 0 ? 'cartwheel_L' : 'cartwheel_R';
      else if (K.side && a.side) c = (a.fast ? 'run_' : 'side_') + (a.side > 0 ? 'L' : 'R');
      const st = body.info[c]?.stride; if (st) len = (Math.hypot(st[0], st[1]) * s) / body.info[c].seconds;
      body.play(c, { fade: 0.14, speed: a.vel / len }); return;
    }
    if (Math.abs(a.turn) > 0.25 && body.has('turn')) { const t = body.info.turn; body.play('turn', { fade: 0.12, speed: a.turn / (t.turn / t.seconds) }); return; }
    body.play(a.calm ?? 'idle', { fade: 0.22 });
  }
  /** 当たり判定で動いたぶんを、ほんとうの居場所にする */
  a.settle = () => { const x = a.pos.x + a.push.x, z = a.pos.z + a.push.z; if (K.swims || nav.clear(x, z) > 0.08) { a.pos.x = x; a.pos.z = z; if (K.swims) a.pos.y += a.push.y; } a.push.set(0, 0, 0); };
  a.write = (dt) => {
    const h = body.holder; a.bob += dt * a.bobRate * TAU * 0.28;
    const b = K.swims ? (kind === 'jellyfish' ? 0.035 : kind === 'seahorse' ? 0.022 : 0.016) * Math.sin(a.bob) * (a.still ? 0.25 : 1) : 0;
    if (a.born !== undefined) { const u = (W.time - a.born) / 0.55; h.visible = u > 0; a.grow = u >= 1 ? 1 : Math.max(1e-3, 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2); h.scale.setScalar(s * a.grow); if (u >= 1) a.born = undefined; } // あとから、ぽんっと現れる
    h.position.set(a.pos.x + a.push.x, a.pos.y + b + a.lift + a.push.y, a.pos.z + a.push.z); h.rotation.set(a.tilt.x, a.yaw, a.tilt.z, 'YXZ');
  };
  a.update = (dt) => {
    a.speed ??= 0; a.turn ??= 0;
    if (a.hold) { a.hold(a, dt); a.v3.set(0, 0, 0); a.vel = 0; }
    else if (K.swims) swimStep(dt);
    else if (!K.fixed) { if (a.act && !a.act.leap && !a.act.slide) { a.vel = 0; a.turn = 0; if (a.mark && a.act.clip !== 'huff') a.yaw = wrap(a.yaw + clamp(wrap(a.aim(a.mark) - a.yaw) * 4, -1.6, 1.6) * dt); } else walkStep(dt); a.tilt.x = damp(a.tilt.x, 0, 8, dt); a.tilt.z = damp(a.tilt.z, 0, 8, dt); }
    else if (a.look || a.mark) a.yaw = wrap(a.yaw + clamp(wrap(a.aim(a.look ?? a.mark) - a.yaw) * 3, -K.turn, K.turn) * dt);
    choose();
    // 目線
    const g = a.eyes ? (typeof a.eyes === 'function' ? a.eyes() : a.eyes) : null; let gx = 0, gy = 0;
    if (g) { const e = wrap(heading(a.pos, g) - a.yaw); if (Math.abs(e) < 1.9) { gx = clamp(e * 1.2, -1, 1); gy = clamp(((g.y ?? 0.1) - a.pos.y - a.top * 0.5) / (flat(a.pos, g) + 0.1), -1, 1); } }
    body.gaze.x = gx; body.gaze.y = gy;
    W.touch?.before(a); body.update(dt); W.touch?.after(a);
    if (a.push.lengthSq() > 1e-10) { if (a.scene || a.hold) a.push.multiplyScalar(Math.exp(-4 * dt)); else a.settle(); } else a.push.set(0, 0, 0);
    a.write(dt);
  };
  return a;
}

// ════════════════════════════════════════════════════════════════ 脚本の部品
// 脚本は generator。yield のたびに 1 コマ進む。W.dt がそのコマの秒。
function* wait(W, sec) { for (let t = 0; t < sec; ) { yield; t += W.dt; } }
function* until(W, test, limit = 20) { for (let t = 0; t < limit && !test(); ) { yield; t += W.dt; } }
/** いくつかの脚本を同時に進める */
function* all(...list) { const l = list.filter(Boolean); while (l.length) { for (let i = l.length - 1; i >= 0; i--) if (l[i].next().done) l.splice(i, 1); if (l.length) yield; } }
/** 先に終わったほうに合わせる */
function* race(...list) { for (;;) { for (const g of list) if (g.next().done) { for (const o of list) if (o !== g) o.return(); return; } yield; } }
/** 一度きりの動き。part < 1 なら途中で次へ */
function* act(W, a, clip, { part = 1, speed = 1, face, fade = 0.16, sign, at = 0.3, ...o } = {}) {
  if (!a.body.has(clip)) clip = 'nod';
  a.stopIfWalking?.(); a.do(clip, { speed, fade, face, ...o }); const len = (a.body.length(clip) / speed) * part; let t = 0, shown = !sign;
  while (t < len) { yield; t += W.dt; if (!shown && t >= at * len) { shown = true; a.sign(...(Array.isArray(sign) ? sign : [sign])); } }
  const d = a.body.info[clip]?.root_delta;
  if (part === 1 && d && Math.abs(d[2]) > 0.02 && !['approach', 'chase', 'flee'].includes(clip)) { const f = a.dir(); a.pos.x += f.x * d[2] * a.body.scale; a.pos.z += f.z * d[2] * a.body.scale; a.undo(); a.body.play('idle', { fade: 0 }); a.write(0); } else a.undo();
}
/** くり返す動きを sec 秒 */
function* keep(W, a, clip, sec, { face, speed = 1, fade = 0.22 } = {}) { if (!a.body.has(clip)) clip = 'idle2'; a.do(clip, { speed, fade, face }); yield* wait(W, sec); a.undo(); }
/** 歩いて（泳いで）行く。着くか、行けないと分かるまで */
function* go(W, a, p, o = {}) { if (!a.go(p, o)) return false; const limit = o.limit ?? 40; for (let t = 0; t < limit && !a.arrived; ) { yield; t += W.dt; } const ok = a.arrived; a.stop(); return ok; }
/** そちらを向く */
function* face(W, a, p, limit = 1.6) { a.look = p; if (a.scene) a.mark = p; for (let t = 0; t < limit; ) { yield; t += W.dt; if (Math.abs(wrap(a.aim(p) - a.yaw)) < 0.12) break; } a.look = null; a.turn = 0; }
const pick = (W, l) => l[Math.floor(W.rnd() * l.length)];
/** 重みつきで選ぶ。さっき選んだものは出にくい */
function choice(W, a, table) {
  const l = Object.entries(table).map(([k, w]) => [k, w * (a.lastActs.includes(k) ? 0.12 : 1)]), sum = l.reduce((s, [, w]) => s + w, 0);
  let r = W.rnd() * sum; for (const [k, w] of l) if ((r -= w) <= 0) { a.lastActs.push(k); if (a.lastActs.length > 4) a.lastActs.shift(); return k; }
  return l[0][0];
}

// ════════════════════════════════════════════════════════════════ 4 solo
const DOES = {
  hermit_crab: { look_around: 3, hide: 2.2, yawn: 1, stretch: 1, sneeze: 0.7, think: 1.2, eat: 2, shell_spin: 0.9, dance_a: 0.7, wave: 0.8, idle2: 1.5, hop_big: 0.7, doze: 1, talk: 0.5, sigh: 0.4, tap_it: 0.5, giggle: 0.4, look_up: 0.6 },
  crab: { snip: 2, flex: 1.1, claw_wave: 2, dig: 2, look_around: 1.5, eat: 1.6, bubbles: 1.4, dance_b: 0.9, stretch: 0.8, sneeze: 0.6, idle2: 1.2, talk: 0.6, doze: 0.6, think: 0.5, yawn: 0.5, tap_it: 0.5, look_up: 0.5, clap: 0.3 },
  starfish: { star_pose: 1.8, spin: 1.5, cartwheel: 2.4, sunbathe: 1.4, arm_wave: 1.6, look_around: 1.4, hop_big: 1.1, dance_a: 0.9, stretch: 1, idle2: 1, yawn: 0.7, think: 0.6, eat: 0.6, doze: 0.5, giggle: 0.5, look_up: 0.6, sneeze: 0.4, twice: 0.6 },
  jellyfish: { twirl: 1.8, puff: 1.5, idle2: 2.5, look_around: 1.2, doze: 1.2, dance_b: 0.8, sigh: 0.4, wave: 0.7, sink: 1.5, stretch: 0.7, think: 0.6, sneeze: 0.4, eat: 0.8, clap: 0.4, giggle: 0.6, talk: 0.4, dance_a: 0.6, yawn: 0.5, look_up: 0.5, hop_big: 0.4 },
  fish: { loop: 1.8, spin: 1.5, eat: 1.8, look_around: 1.6, puff_up: 1, idle2: 1.4, dart: 2, giggle: 0.5, sneeze: 0.5, stretch: 0.4, yawn: 0.5, talk: 0.5, doze: 0.6, think: 0.4, dance_a: 0.5, wave: 0.4, bubbles: 0.8, look_up: 0.4 },
  seahorse: { tail_hold: 2.6, look_around: 1.6, spin: 1.2, bounce: 1.5, idle2: 1.6, yawn: 0.6, dance_a: 0.8, eat: 1, think: 0.8, stretch: 0.6, sigh: 0.4, talk: 0.4, doze: 0.7, sneeze: 0.4, cheer: 0.3, wave: 0.5, look_up: 0.4, clap: 0.3 },
  garden_eel: { idle: 2, idle2: 2.2, sway: 2.2, look_around: 1.8, snap: 2, dip: 1.6, twist: 1.2, dance_a: 0.8, doze: 0.8, peek: 1, yawn: 0.5, stretch: 0.7, talk: 0.9, think: 0.6, sneeze: 0.4, giggle: 0.6, dance_b: 0.5, look_up: 0.6, sigh: 0.3, eat: 0.6, hop_big: 0.4 },
};
const LONG = { idle: [2.5, 5], idle2: [3, 6], sway: [4, 8], eat: [2.6, 5.4], dig: [2, 4], claw_wave: [3, 4.5], arm_wave: [3, 5], doze: [7.5, 11], dance_a: [4, 6], dance_b: [4, 6], talk: [2.6, 5], tail_hold: [7, 14], bounce: [3, 6], twist: [3, 5] };

function* perform(W, a, what) { // ひとりの動き 1 つ
  if (W.time > (a.moodUntil ?? 0)) a.feel(choice(W, a, MOODS[a.kind]), 10 + W.rnd() * 22);
  const { rnd } = W, len = LONG[what];
  if (what === 'hide') { yield* act(W, a, 'hide', { sign: 'drop', at: 0.1 }); yield* keep(W, a, 'hide_idle', 1 + rnd() * 2, { fade: 0.08 }); for (let k = rnd() < 0.6 ? 1 : 2; k--; ) { yield* act(W, a, 'peek_out', { fade: 0.08 }); yield* keep(W, a, 'hide_idle', 0.4 + rnd(), { fade: 0.08 }); } yield* act(W, a, 'pop_out', { fade: 0.05 }); }
  else if (what === 'bubbles') { a.do('idle2', { face: 'eat_open' }); for (let k = 0; k < 5; k++) { a.sign('bubble', { size: 0.05 + rnd() * 0.05, life: 1.8, rise: 0.5, sway: 0.04 }); yield* wait(W, 0.28 + rnd() * 0.25); } yield* wait(W, 0.5); a.undo(); }
  else if (what === 'twice') { yield* act(W, a, 'hop_big'); yield* act(W, a, 'spin'); yield* act(W, a, 'star_pose', { sign: 'star', at: 0.35 }); }
  else if (what === 'cartwheel') yield* cartwheel(W, a, 0.7 + rnd() * 1.1);
  else if (what === 'sunbathe') { yield* act(W, a, 'flop'); yield* keep(W, a, 'flat_idle', 4 + rnd() * 5, { face: rnd() < 0.5 ? 'relieved' : 'sleeping', fade: 0.2 }); yield* act(W, a, 'get_up', { fade: 0.2 }); }
  else if (what === 'dart') { for (let k = 2; k--; ) { const h = a.yaw + (rnd() - 0.5) * 3, p = P(a.pos.x + Math.sin(h) * 0.9, a.pos.y + (rnd() - 0.5) * 0.5, a.pos.z + Math.cos(h) * 0.9); if (W.nav.air(p.x, p.y, p.z) > 0.25) yield* go(W, a, p, { fast: true, limit: 3 }); yield* wait(W, 0.2 + rnd() * 0.5); } }
  else if (what === 'sink') { const p = P(a.pos.x, clamp(a.pos.y + (rnd() < 0.5 ? -0.45 : 0.45), 0.6, 2.1), a.pos.z); if (W.nav.air(p.x, p.y, p.z) > 0.25) yield* go(W, a, p, { limit: 8 }); yield* wait(W, 1); }
  else if (what === 'dip') { yield* act(W, a, 'dip'); yield* keep(W, a, 'hidden', 1 + rnd() * 2.5, { fade: 0.05 }); if (rnd() < 0.6) { yield* act(W, a, 'peep', { fade: 0.05 }); yield* keep(W, a, 'hidden', 0.3 + rnd() * 0.8, { fade: 0.05 }); } yield* act(W, a, 'pop_up', { fade: 0.05 }); }
  else if (len) { if (what === 'doze') a.sign('zzz', { delay: 1.5, life: 2, rise: 0.25 }); if (/dance/.test(what)) a.sign('note', { delay: 0.5, life: 1.6, rise: 0.2 }); yield* keep(W, a, what, lerp(len[0], len[1], rnd())); if (what === 'doze' && rnd() < 0.7) yield* act(W, a, rnd() < 0.5 ? 'stretch' : 'yawn'); }
  else yield* act(W, a, what, what === 'sneeze' ? { sign: 'bang', at: 0.5 } : what === 'think' ? { sign: 'what' } : what === 'star_pose' ? { sign: 'star', at: 0.35 } : {});
}
/** ヒトデの側転：横へまっすぐ転がる。すべらない距離だけ進む */
function* cartwheel(W, a, dist, dirYaw) {
  const { nav } = W; let best = null;
  for (const roll of [1, -1]) for (const add of dirYaw !== undefined ? [0] : [0, 0.6, -0.6, 1.2, -1.2, 2]) { const yaw = (dirYaw !== undefined ? dirYaw : a.yaw) + add, h = yaw + roll * Math.PI / 2; let d = 0; while (d < dist && nav.line(a.pos, P(a.pos.x + Math.sin(h) * (d + 0.1), 0, a.pos.z + Math.cos(h) * (d + 0.1)), 0.18)) d += 0.1; if (!best || d - Math.abs(add) * 0.1 > best.d) best = { d: d - Math.abs(add) * 0.1, roll, yaw, h, far: d }; }
  const turnLen = a.body.info.cartwheel_L.stride[0] * a.body.scale, n = Math.floor(Math.abs(Math.min(best.far, dist)) / Math.abs(turnLen)); // まるごと何回転
  if (n < 1) { yield* act(W, a, 'spin'); return; }
  yield* face(W, a, { yaw: best.yaw }); a.yaw = best.yaw;
  const clip = best.roll > 0 ? 'cartwheel_L' : 'cartwheel_R', sec = a.body.length(clip), from = { ...a.pos }, d = Math.abs(turnLen) * n; let t = 0;
  a.do(clip, { fade: 0.1, face: 'beam', loop: true });
  while (t < sec * n) { yield; t += W.dt; const u = Math.min(1, t / (sec * n)); a.pos.x = from.x + Math.sin(best.h) * d * u; a.pos.z = from.z + Math.cos(best.h) * d * u; }
  a.undo(); yield* act(W, a, 'star_pose', { fade: 0.12, sign: 'star' });
}

/** 行きたい所：いま誰もいない・しばらく行っていない区画を選ぶ */
function nextPlace(W, a) {
  const { rnd, nav, zones } = W; let best = null, score = -1e9;
  for (const z of zones) {
    const list = a.K.swims ? z.air : z.floor; if (!list.length) continue;
    let crowd = 0; for (const b of W.agents) if (b !== a) crowd += b.zone === z.id ? (b.K.swims === a.K.swims ? 1 : 0.35) : b.heading === z.id ? 0.8 : 0;
    const seen = Math.min(120, W.time - (a.seen?.[z.id] ?? -200)) / 60, v = -1.35 * crowd + seen + rnd() * 1.1 - (z.id === a.zone ? 0.9 : 0) - flat(a.pos, z.c) * 0.09;
    if (v > score) { score = v; best = z; }
  }
  const list = a.K.swims ? best.air : best.floor; a.heading = best.id;
  let p = null, far = -1; for (let k = 0; k < 6; k++) { const q = pick(W, list); let d = 9; for (const b of W.agents) if (b !== a) d = Math.min(d, flat(q, b.pos), b.goal ? flat(q, b.goal) : 9); if (a.K.swims) d -= Math.max(0, a.K.y[0] - q.y, q.y - a.K.y[1]) * 3; if (d > far) { far = d; p = q; } }
  return P(p.x + (rnd() - 0.5) * 0.05, p.y, p.z + (rnd() - 0.5) * 0.05);
}

/** ふだんの暮らし */
function* solo(W, a) {
  const { rnd } = W;
  yield* wait(W, rnd() * 2);
  if (a.K.fixed) for (;;) { a.look = () => W.gazeOf(a); yield* perform(W, a, choice(W, a, DOES.garden_eel)); yield* wait(W, rnd() * 1.2); }
  for (;;) {
    if (W.night(a)) { yield* sleepWell(W, a); continue; }
    const leader = a.follow; // 小魚は、ときどき前の魚について泳ぐ
    if (leader && rnd() < 0.6 && !leader.scene) { yield* follow(W, a, leader, 8 + rnd() * 10); continue; }
    const poi = rnd() < 0.42 ? W.poi(a) : null;
    if (poi) {
      a.heading = poi.zone; const ok = yield* go(W, a, poi.at, { fast: rnd() < 0.12 }); yield* face(W, a, poi.look);
      if (ok) { a.eyes = poi.look; yield* perform(W, a, choice(W, a, poi.does)); if (rnd() < 0.5) yield* perform(W, a, choice(W, a, DOES[a.kind])); a.eyes = null; }
    } else {
      const p = nextPlace(W, a), stops = !a.K.swims && flat(a.pos, p) > 2 && rnd() < 0.7;
      a.go(p, { fast: rnd() < (a.kind === 'fish' ? 0.3 : 0.13) }); let t = 0; const at = 2.5 + rnd() * 5;
      while (!a.arrived && t < 45) { yield; t += W.dt; if (stops && t > at && a.moving && !a.leaping) break; }
      a.stop(); if (stops && rnd() < 0.8) yield* act(W, a, pick(W, ['look_around', 'nod', 'sneeze', 'look_around', 'stretch']));
      a.v3.multiplyScalar(0.6);
    }
    a.heading = -1;
    if (rnd() < 0.35 && !a.K.swims) yield* face(W, a, { yaw: Math.atan2(W.camera.x, W.camera.z) + (rnd() - 0.5) * 1.4 });
    for (let k = rnd() < 0.55 ? 1 : 2; k--; ) yield* perform(W, a, choice(W, a, DOES[a.kind]));
    yield* wait(W, rnd() * 0.8);
  }
}
function* follow(W, a, b, sec) {
  const slot = P(((a.index % 3) - 1) * 0.24, ((a.index % 2) - 0.5) * 0.2, -0.3 - 0.13 * (a.index % 3));
  for (let t = 0; t < sec && !b.scene; ) {
    const f = b.dir(), p = P(b.pos.x + f.x * slot.z + f.z * slot.x, clamp(b.pos.y + slot.y, 0.4, 2.2), b.pos.z + f.z * slot.z - f.x * slot.x), d = Math.hypot(p.x - a.pos.x, p.y - a.pos.y, p.z - a.pos.z);
    if (W.nav.see(a.pos, p, 0.12)) a.go(p, { speed: clamp(d * 1.7, 0.08, a.K.fast), fast: d > 0.55 }); else a.go(b.pos, { near: 0.3 });
    a.ignore = b; const step = 0.22; yield* wait(W, step); t += step;
  }
  a.stop(); a.ignore = null;
}
function* sleepWell(W, a) {
  yield* act(W, a, 'yawn'); if (a.K.swims) { const y = Math.max(0.5, a.pos.y - 0.35); if (W.nav.air(a.pos.x, y, a.pos.z) > 0.25) yield* go(W, a, P(a.pos.x, y, a.pos.z), { limit: 6 }); }
  yield* act(W, a, 'sleep_in'); a.do('sleep', { fade: 0.2 }); a.still = true; let t = 2;
  while (W.night(a) || t < 6) { yield; t += W.dt; if (((t % 5) + 5) % 5 < W.dt) a.sign('zzz', { size: 0.09, life: 2.4, rise: 0.28, sway: 0.03 }); if (t > 70) break; }
  a.still = false; a.undo(); yield* act(W, a, 'sleep_out', { fade: 0.1 }); if (W.rnd() < 0.6) yield* act(W, a, 'stretch');
  a.awakeUntil = W.time + 25 + W.rnd() * 30;
}

/** 円の上を、足をすべらせずにまわる。at(角度) = 円の上の点。q0 から turn ラジアンを sec 秒で（はじめと終わりはゆっくり） */
function* orbit(W, a, at, q0, turn, sec, { face: end = null, y = null, quick = false } = {}) {
  const K = a.K, D = 0.89, dirn = Math.sign(turn), T0 = W.time; let ang = 0, done = false;
  a.hold = (q, dt) => {
    const u = clamp((W.time - T0) / sec), w = u < 0.12 ? (u * u) / 0.24 : u > 0.9 ? D - ((1 - u) ** 2) / 0.2 : u - 0.06, now = Math.abs(turn) * clamp(w / D), step = now - ang; ang = now; done = u >= 1;
    const p = at(q0 + dirn * ang), v = Math.hypot(p.x - q.pos.x, p.z - q.pos.z) / (dt || 1), h = Math.atan2(p.x - q.pos.x, p.z - q.pos.z);
    q.pos.x = p.x; q.pos.z = p.z; q.pos.y = K.swims ? damp(q.pos.y, y ? y(ang) : p.y, 4, dt) : W.nav.height(p.x, p.z, q.pos.y);
    if (step > 1e-5 && v > 0.02) q.yaw = wrap(q.yaw + clamp(wrap(h - (K.side ? (dirn * Math.PI) / 2 : 0) - q.yaw), -9 * dt, 9 * dt));
    const c = K.swims ? (quick ? 'dash' : 'swim') : K.side ? (v > 0.3 ? 'run_' : 'side_') + (dirn > 0 ? 'L' : 'R') : v > K.slow * 1.6 ? K.gaits.fast : K.gaits.slow, st = a.body.info[c]?.stride, len = st ? (Math.hypot(st[0], st[1]) * a.body.scale) / a.body.info[c].seconds : 0.5;
    a.act = { clip: c }; a.body.play(c, { speed: clamp(v / len, K.swims ? 0.6 : 0.05, 5), fade: 0.14 });
  };
  yield* until(W, () => done, sec + 1); a.hold = null; a.undo(); if (end) yield* face(W, a, end, 0.7);
}

// ════════════════════════════════════════════════════════════════ 5 scenes
// 場面 = { cast: 出る者の条件, r: 要る広さ, air, gap: 次に同じ場面が出るまでの秒, w: 出やすさ, *run(S, A, B, ...) }
// S.at(x, z) は舞台の座標：x = 見ている人から見て右、z = 手前。S.close = 出ている者どうしはよけ合わない。
const FLOOR = ['hermit_crab', 'crab', 'starfish'], AIR = ['jellyfish', 'fish', 'seahorse'];
const touch = (a, b, more = 0.05) => a.front + b.front + more;
const calls = (a, kind) => a.kind === kind;
const yawTo = (a, b) => ({ yaw: heading(a, b) });

const SCENES = {
  // ── すれちがいのあいさつ
  hello: { cast: { n: 2 }, r: 0.3, gap: 14, w: 0, near: true, *run(S, A, B) {
    const { W } = S; A.eyes = B.pos; B.eyes = A.pos;
    yield* all(face(W, A, B.pos), face(W, B, A.pos));
    yield* all(act(W, A, 'wave', { sign: 'note' }), (function* () { yield* wait(W, 0.55); yield* act(W, B, W.rnd() < 0.5 ? 'wave' : 'hop_big'); })());
    const end = pick(W, ['bye', 'giggle', 'dance']);
    if (end === 'giggle') yield* all(act(W, A, 'giggle'), act(W, B, 'laugh'));
    else if (end === 'dance') { S.note(); yield* all(keep(W, A, 'dance_a', 4), keep(W, B, 'dance_a', 4)); }
    yield* act(W, A, 'nod');
  } },

  // ── 追いかけっこ：タッチ → 逃げる → つかまる → こうたい
  tag: { cast: { n: 2, of: FLOOR }, r: 0.85, gap: 60, w: 1.3, *run(S, A, B) {
    const { W } = S;
    yield* S.gather([A, -0.2, 0, B], [B, 0.2, 0, A]);
    yield* all(keep(W, A, 'talk', 1.8), (function* () { yield* wait(W, 0.8); yield* act(W, B, 'nod'); })());
    let run = A, hunt = B;
    for (let round = 0; round < 2; round++) {
      yield* go(W, hunt, S.beside(run, hunt, 0.02), { fast: true, limit: 3, ignore: run });
      yield* all(act(W, hunt, 'tap_it', { part: 0.6 }), (function* () { yield* wait(W, 0.5); run.sign('bang'); yield* act(W, run, 'startle', { part: 0.6 }); })());
      [run, hunt] = [hunt, run]; S.close = false; const r = run, h = hunt; h.ignore = r; r.ignore = h;
      yield* race((function* () { // 逃げる：まわりの空いた所をぐるぐる
        let ang = Math.atan2(r.pos.x - S.c.x, r.pos.z - S.c.z), way = W.rnd() < 0.5 ? 1 : -1;
        for (let k = 0; k < 9; k++) { ang += way * (0.8 + W.rnd() * 0.5); const far = 0.65 + W.rnd() * 0.75, p = W.nav.nearest(S.c.x + Math.sin(ang) * far, S.c.z + Math.cos(ang) * far, 0.2, S.c.y); if (p) yield* go(W, r, p, { fast: true, speed: r.K.fast * 1.12, limit: 4 }); if (k === 4) { yield* face(W, r, h.pos, 0.5); yield* act(W, r, 'giggle', { part: 0.8 }); way = -way; } }
      })(), (function* () { yield* wait(W, 0.5); for (let t = 0; t < (round ? 5 : 8); t += 0.35) { h.go(r.pos, { fast: true, near: 0.2, ignore: r }); yield* wait(W, 0.35); } })());
      r.stop(); h.stop(); // 逃げるほうが疲れて、つかまる
      yield* all(face(W, r, h.pos, 0.6), (function* () { h.eyes = r.pos; yield* go(W, h, S.beside(r, h, 0.03), { fast: true, limit: 5, ignore: r }); })());
      S.close = true; yield* face(W, h, r.pos, 0.6);
      yield* all(act(W, h, 'high_five', { part: 0.9 }), (function* () { yield* wait(W, 0.55); r.sign('star'); yield* act(W, r, round ? 'tumble' : 'startle'); })());
    }
    yield* all(act(W, A, 'laugh', { sign: 'note' }), act(W, B, 'laugh'));
    yield* all(act(W, A, 'cheer'), (function* () { yield* wait(W, 0.3); yield* act(W, B, 'cheer'); })());
  } },

  // ── けんか → ぷいっ → しょんぼり → ごめんね → 仲直り
  quarrel: { cast: { n: 2, of: FLOOR, extra: 1 }, r: 0.62, gap: 150, w: 1.1, *run(S, A, B, C) {
    const { W } = S, d = touch(A, B, 0.06) / 2;
    yield* S.gather([A, -0.55, 0, B], [B, 0.55, 0, A], ...(C ? [[C, 0.75, 0.62, S.c]] : [])); let looking = true; if (C) S.jobs.push((function* () { C.eyes = S.c; yield* S.linger(C, () => !looking, S.c); })());
    // よそ見をして、ごつん
    A.eyes = P(S.c.x - 2, 1, S.c.z + 2); B.eyes = P(S.c.x + 2, 1, S.c.z + 2); A.body.face('closed_smile'); B.body.face('closed_smile');
    yield* all(go(W, A, S.at(-d, 0), { side: 0, limit: 6, plan: false }), go(W, B, S.at(d, 0), { side: 0, limit: 6, plan: false }));
    A.eyes = B.pos; B.eyes = A.pos; A.body.face(''); B.body.face(''); S.puff(S.c, 0.14);
    yield* all(act(W, A, 'bump', { sign: 'star', at: 0.15 }), act(W, B, 'bump', { sign: 'star', at: 0.15 }));
    yield* wait(W, 0.25);
    // 言い合い（かわるがわる）
    A.sign('anger'); B.body.face('determined'); yield* keep(W, A, 'angry', 1.5); A.body.face('angry');
    B.sign('anger'); yield* keep(W, B, 'angry', 1.5); B.body.face('angry');
    yield* all(act(W, A, calls(A, 'crab') ? 'snip' : 'shake_head', { face: 'angry' }), keep(W, B, 'angry', 1.4, { face: 'angry' }));
    // 押し合い：右へ左へ、最後は 2 匹ともころん
    yield* all(go(W, A, S.at(-d * 0.82, 0), { side: 0, limit: 2, plan: false }), go(W, B, S.at(d * 0.82, 0), { side: 0, limit: 2, plan: false }));
    A.sign('drop', { delay: 0.4 }); B.sign('drop', { delay: 1.1 });
    const push = [[1, 1.1, 0.11], [-1, 1.3, 0.2], [1, 1.0, 0.13]]; let x = 0;
    for (const [way, sec, far] of push) { const to = x + way * far, from = x; (way > 0 ? [A, B] : [B, A]).forEach((q, i) => q.do(i ? 'pushed' : 'push', { fade: 0.15 })); for (let t = 0; t < sec; ) { yield; t += W.dt; x = lerp(from, to, smooth(t / sec)); S.put(A, x - d * 0.82, 0); S.put(B, x + d * 0.82, 0); } }
    A.undo(); B.undo(); S.puff(S.at(x, 0), 0.2);
    yield* all(act(W, A, 'tumble', { sign: 'star', at: 0.2 }), act(W, B, 'tumble', { sign: 'star', at: 0.25 }));
    // ぷいっ。背中合わせですねる
    yield* all(face(W, A, S.at(-3, 0.8), 1.2), face(W, B, S.at(3, 0.8), 1.2)); A.eyes = B.eyes = null;
    yield* all(act(W, A, 'huff', { part: 0.35, sign: 'puff' }), act(W, B, 'huff', { part: 0.35 }));
    yield* all(go(W, A, S.at(-0.36, 0.1), { limit: 4 }), go(W, B, S.at(0.36, 0.1), { limit: 4 })); yield* all(face(W, A, S.at(-3, 1.4)), face(W, B, S.at(3, 1.4)));
    A.do('sulk'); B.do('sulk'); yield* wait(W, 3);
    // 仲立ちが来るか、片方がちらっと見る
    looking = false; if (C) { yield* until(W, () => !C.act, 3); yield* S.comfort(C, A, B); } else { yield* act(W, B, 'peek_R', { face: 'troubled' }); B.do('sulk', { face: 'sad' }); yield* wait(W, 0.9); yield* act(W, A, 'peek', { face: 'troubled' }); A.do('sulk', { face: 'disappointed' }); yield* wait(W, 1); }
    // ごめんね
    B.undo(); yield* act(W, B, 'sigh'); yield* face(W, B, A.pos); B.eyes = A.pos;
    yield* go(W, B, S.beside(A, B, 0.1), { limit: 5, ignore: A, side: 0 }); yield* face(W, B, A.pos, 0.8);
    A.sign('what'); A.undo(); A.body.face('surprised'); yield* face(W, A, B.pos); A.eyes = B.pos; A.body.face('');
    yield* act(W, B, 'bow', { sign: 'drop' }); yield* all(act(W, A, 'bow'), (function* () { yield* wait(W, 0.4); yield* act(W, B, 'nod'); })());
    yield* all(act(W, A, 'high_five', { sign: 'star', at: 0.42 }), act(W, B, 'high_five'));
    yield* S.touching(A, B); A.sign('heart'); B.sign('heart', { delay: 0.35 }); A.feel('love', 14); B.feel('relieved', 18); yield* all(keep(W, A, 'hug', 2.4, { face: 'teary' }), keep(W, B, 'hug', 2.4));
    yield* all(...S.who.map((q, i) => (function* () { yield* wait(W, i * 0.12); yield* act(W, q, 'cheer', { sign: 'note' }); })()));
  } },

  // ── ころんで泣く → だいじょうぶ？ → 笑わせる → ぎゅっ
  comfort: { cast: { n: 2, of: FLOOR }, r: 0.62, gap: 210, w: 0.9, *run(S, A, B) {
    const { W } = S, viewer = { yaw: Math.atan2(W.camera.x, W.camera.z) }; let crying = true;
    yield* S.gather([A, -0.58, 0.05, S.at(3, 0)], [B, 0.62, -0.12, S.at(2, 2)]); B.do('idle2');
    yield* act(W, A, 'hop_big', { part: 0.8 }); yield* go(W, A, S.at(-0.08, 0.05), { fast: true, side: 0, limit: 4, plan: false }); // うれしくて走ったら、つまずいた
    A.sign('bang'); S.puff(P(A.pos.x, A.pos.y, A.pos.z), 0.14); B.eyes = A.pos; yield* all(act(W, A, 'tumble', { face: 'shocked', sign: 'star' }), (function* () { yield* wait(W, 0.5); B.sign('bang'); yield* act(W, B, 'startle', { face: 'shocked' }); })());
    yield* face(W, A, viewer, 0.6); A.body.face('teary'); yield* wait(W, 0.7); A.do('cry', { face: 'cry' }); S.jobs.push((function* () { while (crying) { A.sign('drop', { size: 0.07 }); yield* wait(W, 0.5); } })());
    B.sign('what'); B.body.face('troubled'); yield* wait(W, 0.6); yield* go(W, B, S.beside(A, B, 0.04), { fast: true, limit: 5, ignore: A, side: 0 }); yield* face(W, B, A.pos, 0.7); B.eyes = A.pos;
    yield* act(W, B, 'tap_it', { face: 'troubled', part: 0.9 }); yield* act(W, B, 'shake_head', { face: 'smile' }); crying = false; A.do('sulk', { face: 'teary' }); A.eyes = B.pos; yield* act(W, B, 'tap_it', { face: 'smile', part: 0.9, sign: 'heart' });
    A.body.face('sad'); yield* wait(W, 0.4); yield* face(W, B, viewer, 0.7); B.sign('note'); yield* act(W, B, { crab: 'flex', starfish: 'spin', hermit_crab: 'shell_spin' }[B.kind] ?? 'hop_big', { face: 'smug' }); A.body.face('curious'); // おどけてみせる
    A.undo(); yield* all(act(W, B, 'hop_big'), (function* () { yield* wait(W, 0.2); yield* act(W, A, 'giggle', { face: 'closed_smile', sign: 'note' }); })()); yield* all(face(W, A, B.pos, 0.8), face(W, B, A.pos, 0.8)); yield* act(W, A, 'laugh');
    yield* S.touching(A, B); A.sign('heart'); B.sign('heart', { delay: 0.4 }); yield* all(keep(W, A, 'hug', 2.4, { face: 'love' }), keep(W, B, 'hug', 2.4, { face: 'closed_smile' })); A.feel('love', 20); B.feel('proud', 20);
    yield* all(act(W, A, 'cheer', { sign: 'star' }), act(W, B, 'cheer'));
  } },

  // ── チンアナゴどうし：順番にひっこんで、ウェーブ。ときどき、ひとりだけずれる
  eel_wave: { cast: { n: 2, eels: 'only' }, r: 0, gap: 130, w: 0.9, *run(S, ...eels) {
    const { W } = S; S.gathered = true; eels.sort((a, b) => a.pos.x * W.camera.z - a.pos.z * W.camera.x - (b.pos.x * W.camera.z - b.pos.z * W.camera.x)); const n = eels.length, chief = eels[0], viewer = { yaw: Math.atan2(W.camera.x, W.camera.z) }, to = (a, b) => (a.look = () => b.pos);
    for (const e of eels) to(e, e === chief ? eels[1] : chief); yield* all(keep(W, chief, 'talk', 2), ...eels.slice(1).map((e, i) => (function* () { yield* wait(W, 0.8 + i * 0.3); yield* act(W, e, 'nod'); })())); for (const e of eels) e.look = viewer;
    const dive = function* (e, late) { yield* wait(W, late); yield* act(W, e, 'dip'); yield* keep(W, e, 'hidden', 0.5, { fade: 0.04 }); yield* act(W, e, 'pop_up', { fade: 0.04 }); };
    chief.sign('note'); yield* all(...eels.map((e, i) => dive(e, i * 0.42))); yield* all(...[...eels].reverse().map((e, i) => dive(e, i * 0.42)));
    const slip = eels[n - 1]; yield* all(...eels.map((e, i) => dive(e, e === slip ? 2.1 : i * 0.05))); slip.sign('drop'); for (const e of eels) if (e !== slip) to(e, slip); // ひとりだけ、おそかった
    yield* all(act(W, slip, 'startle', { face: 'shocked', part: 0.7 }), ...eels.filter((e) => e !== slip).map((e) => act(W, e, 'giggle', { face: 'smug' }))); yield* act(W, slip, 'bow', { face: 'shy' });
    for (const e of eels) { e.look = viewer; e.do('dance_a', { fade: 0.3 }); } S.note(); yield* wait(W, 6); for (const e of eels) e.do('dance_b', { fade: 0.3 }); yield* wait(W, 4); for (const e of eels) e.undo(); yield* all(...eels.map((e, i) => (function* () { yield* wait(W, i * 0.15); yield* act(W, e, 'laugh', { sign: 'heart' }); })())); for (const e of eels) e.look = null;
  } },

  // ── 真珠の取り合い → 半分こできないので、ころがして遊ぶ
  pearl: { cast: { n: 2, of: FLOOR }, r: 0.7, gap: 110, w: 1.2, *run(S, A, B) {
    const { W } = S, R = 0.055, ball = S.prop('pearl', R * 2), solid = (S.solids = [{ w: ball.position, r: R }]), put = (x, z, roll = 0) => { const p = S.at(x, z); ball.position.set(p.x, W.nav.height(p.x, p.z) + R, p.z); ball.rotateOnWorldAxis(S.axis, roll); };
    put(0, 0); ball.scale.setScalar(1e-3); S.grow(ball, R * 2);
    yield* S.gather([A, -0.62, 0, B], [B, 0.62, 0, A]); A.eyes = B.eyes = ball.position;
    A.sign('bang'); yield* all(act(W, A, 'point'), (function* () { yield* wait(W, 0.3); B.sign('bang'); yield* act(W, B, 'startle', { face: 'sparkle' }); })());
    const hold = R + 0.02, da = A.front + hold, db = B.front + hold;
    yield* all(go(W, A, S.at(-da, 0), { fast: true, side: 0, limit: 4, plan: false }), go(W, B, S.at(db, 0), { fast: true, side: 0, limit: 4, plan: false }));
    A.sign('anger', { delay: 0.6 }); B.sign('anger', { delay: 1.2 }); let x = 0;
    for (const [to, sec] of [[-0.09, 0.9], [0.1, 1], [-0.05, 0.7], [0.03, 0.5]]) { const from = x; A.do('push', { fade: 0.12 }); B.do('push', { fade: 0.12 }); for (let t = 0; t < sec; ) { yield; t += W.dt; const n = lerp(from, to, smooth(t / sec)); put(n, 0, n - x); x = n; S.put(A, x - da, 0); S.put(B, x + db, 0); } }
    A.undo(); B.undo(); // つるん
    yield* all(act(W, A, 'tumble', { part: 0.95, sign: 'star' }), act(W, B, 'tumble', { part: 0.95 }), (function* () { let z = 0; for (let t = 0; t < 1.6; ) { yield; t += W.dt; const n = 0.34 * smooth(t / 1.4); put(x, n, 0); ball.rotateOnWorldAxis(S.across, (n - z) / R); z = n; } })());
    A.sign('what'); yield* all(face(W, A, B.pos), face(W, B, A.pos)); yield* all(act(W, A, 'giggle'), act(W, B, 'laugh')); yield* act(W, A, 'nod', { sign: 'note' });
    // ころがしっこ
    const X = 0.36; yield* all(go(W, A, S.at(-X, 0.34), { limit: 4, side: 0 }), go(W, B, S.at(X, 0.34), { limit: 4, side: 0 })); yield* all(face(W, A, S.at(3, 0.34)), face(W, B, S.at(-3, 0.34)));
    const roll = function* (a, b, from, to, sec) { a.do('tap_it', { at: 0.2 }); yield* wait(W, 0.22); let last = from; for (let t = 0; t < sec; ) { yield; t += W.dt; const u = t / sec, n = lerp(from, to, 1 - (1 - u) ** 1.7); put(n, 0.34, (n - last) / R); last = n; if (t > 0.4) a.undo(); } };
    yield* roll(A, B, x, X - B.front - R, 0.9); for (let k = 0; k < 4; k++) { const [a, b, s] = k % 2 ? [A, B, -1] : [B, A, 1]; yield* roll(a, b, s * (X - a.front - R), -s * (X - b.front - R), 1); if (k > 1) b.sign('note'); yield* act(W, b, k % 2 ? 'hop' : 'giggle', { part: 0.6 }); }
    S.shrink(ball); yield* all(act(W, A, 'cheer', { sign: 'heart' }), act(W, B, 'cheer'));
  } },

  // ── おすもう：はっけよい、のこった
  sumo: { cast: { n: 2, of: FLOOR, extra: 1 }, r: 0.6, gap: 100, w: 1, *run(S, A, B, C) {
    const { W } = S, d = touch(A, B, 0.05) / 2;
    yield* S.gather([A, -0.42, 0, B], [B, 0.42, 0, A], ...(C ? [[C, 0, -0.48, S.at(0, 2)]] : []));
    yield* all(act(W, A, 'bow', { face: 'determined' }), act(W, B, 'bow', { face: 'determined' })); if (C) yield* act(W, C, 'point', { part: 0.7 });
    yield* all(go(W, A, S.at(-d, 0), { fast: true, side: 0, limit: 3, plan: false }), go(W, B, S.at(d, 0), { fast: true, side: 0, limit: 3, plan: false })); S.puff(S.c, 0.12);
    const win = W.rnd() < 0.5 ? A : B, w = win === A ? 1 : -1; let x = 0; if (C) C.do('clap', { loop: true });
    for (const [to, sec] of [[-0.12 * w, 1.2], [0.08 * w, 1.0], [-0.05 * w, 0.8], [0.3 * w, 1.3]]) { const from = x, a = to > from ? A : B, b = a === A ? B : A; a.do('push', { fade: 0.15 }); b.do('pushed', { fade: 0.15 }); b.sign('drop'); for (let t = 0; t < sec; ) { yield; t += W.dt; x = lerp(from, to, smooth(t / sec)); S.put(A, x - d, 0); S.put(B, x + d, 0); } }
    A.undo(); B.undo(); const lose = win === A ? B : A; if (C) C.undo(); S.puff(lose.pos, 0.18);
    yield* all(act(W, lose, 'tumble', { sign: 'star' }), (function* () { yield* wait(W, 0.9); yield* act(W, win, calls(win, 'crab') ? 'flex' : calls(win, 'starfish') ? 'star_pose' : 'cheer', { sign: 'star' }); })(), C && act(W, C, 'cheer'));
    win.feel('proud', 25); lose.feel('disappointed', 12); yield* go(W, win, S.beside(lose, win, 0.06), { side: 0, limit: 4, ignore: lose }); yield* face(W, win, lose.pos, 0.6);
    yield* all(act(W, win, 'high_five', { sign: 'star', at: 0.42 }), act(W, lose, 'high_five')); yield* all(act(W, A, 'laugh'), act(W, B, 'laugh', { sign: 'note' }), C && act(W, C, 'clap'));
  } },

  // ── いないいないばあ（ヤドカリ）
  peekaboo: { cast: { n: 2, lead: 'hermit_crab', of: [...FLOOR] }, r: 0.42, gap: 80, w: 1.1, *run(S, A, B) {
    const { W } = S, d = touch(A, B, 0.09) / 2; yield* S.gather([A, -d, 0, S.at(1, 0.5)], [B, d + 0.25, 0, A]);
    yield* go(W, B, S.at(d, 0), { side: 0, limit: 3, plan: false }); yield* act(W, B, 'wave', { part: 0.8 }); A.eyes = B.pos;
    yield* act(W, A, 'hide', { sign: 'drop' }); A.do('hide_idle', { fade: 0.06 }); B.sign('what'); yield* act(W, B, 'think');
    yield* act(W, B, 'tap_it'); yield* wait(W, 0.4); yield* all(act(W, A, 'peek_out', { fade: 0.06 }), (function* () { yield* wait(W, 0.3); yield* act(W, B, 'peek'); })()); A.do('hide_idle', { fade: 0.06 });
    yield* act(W, B, 'tap_it'); yield* act(W, B, 'peek_R', { face: 'curious' }); yield* wait(W, 0.3);
    yield* all((function* () { yield* face(W, A, B.pos, 0.3); yield* act(W, A, 'pop_out', { fade: 0.04, sign: 'star', at: 0.2 }); })(), (function* () { yield* wait(W, 0.55); B.sign('bang'); yield* act(W, B, 'tumble'); })());
    yield* face(W, A, B.pos, 0.8); yield* all(act(W, A, 'laugh', { sign: 'note' }), (function* () { yield* wait(W, 0.4); yield* act(W, B, 'laugh'); })());
    // こんどは逆
    if (W.rnd() < 0.6) { yield* face(W, B, S.at(3, -1), 0.8); yield* act(W, B, 'peek', { face: 'shy' }); yield* face(W, B, A.pos, 0.5); yield* all(act(W, B, 'hop_big', { sign: 'star' }), (function* () { yield* wait(W, 0.4); yield* act(W, A, 'startle'); yield* act(W, A, 'giggle'); })()); }
  } },

  // ── 輪になって踊る（だんだん増える）
  ring: { cast: { n: 3, max: 5, of: FLOOR }, r: 0.72, gap: 120, w: 1.1, *run(S, ...who) {
    const { W } = S, n = who.length, R = n > 3 ? 0.42 : 0.36, spot = (i, turn = 0) => { const q = (i / n) * TAU + turn; return [Math.sin(q) * R, Math.cos(q) * R]; };
    yield* S.gather(...who.map((a, i) => [a, ...spot(i), spot(i)[1] > 0.12 ? { yaw: Math.atan2(W.camera.x, W.camera.z) } : S.c])); // 手前の者は、見ている人のほうを向く
    yield* act(W, who[0], 'clap', { sign: 'note' }); yield* W.beat(); S.dance = true;
    for (const [i, a] of who.entries()) { a.do('dance_a', { fade: 0.2 }); if (i % 2) a.sign('note', { delay: 0.6 }); yield* wait(W, 2); }
    for (const a of who) a.do('dance_b', { fade: 0.2 }); who[1].sign('notes'); yield* wait(W, 3); // みんなで同じ踊り
    const go1 = Math.round(n / 2 + 0.01) * (TAU / n), front = (i) => (spot(i, go1)[1] > 0.12 ? { yaw: Math.atan2(W.camera.x, W.camera.z) } : S.c); who[0].sign('note'); // 輪のまま、ぐるっとまわる
    yield* all(...who.map((a, i) => orbit(W, a, (q) => S.at(Math.sin(q) * R, Math.cos(q) * R), (i / n) * TAU, go1, (go1 * R) / 0.24, { face: front(i) })));
    for (let k = 0; k < 2; k++) { const a = who[k % n]; const solo = calls(a, 'starfish') ? 'spin' : calls(a, 'crab') ? 'flex' : 'shell_spin'; for (const b of who) if (b !== a) b.do('clap', { loop: true }); yield* act(W, a, solo, { sign: 'star' }); a.do('dance_a', { fade: 0.2 }); }
    for (const a of who) a.do('dance_a', { fade: 0.2 }); yield* wait(W, 4); for (const a of who) a.undo();
    yield* all(...who.map((a, i) => (function* () { yield* wait(W, i * 0.1); yield* act(W, a, 'cheer', { sign: i % 2 ? 'heart' : 'star' }); })()));
  } },

  // ── 一列でおさんぽ
  parade: { cast: { n: 3, max: 4, of: FLOOR }, r: 0.5, gap: 110, w: 0.9, *run(S, L, ...rest) {
    const { W } = S; yield* S.gather([L, -0.1, 0.1, S.at(-3, 0)], ...rest.map((a, i) => [a, 0.28 * (i + 1), 0.1, L]));
    yield* act(W, L, 'point', { sign: 'note' }); const goal = W.farSpot(S.c, 2.2, 4.2) ?? S.c, sp = Math.min(...S.who.map((a) => a.K.fast)) * 0.62, trail = [{ ...L.pos }]; S.close = false;
    L.go(goal, { speed: sp }); const t0 = W.time; let note = 0;
    while (!L.arrived && W.time - t0 < 40) {
      yield; const last = trail[trail.length - 1]; if (flat(last, L.pos) > 0.04) trail.push({ ...L.pos });
      rest.forEach((a, i) => { a.ignore = i ? rest[i - 1] : L; const back = Math.round((0.31 * (i + 1)) / 0.04), p = trail[Math.max(0, trail.length - 1 - back)]; a.repath = (a.repath ?? 0) - W.dt; if (a.repath < 0 && flat(a.pos, p) > 0.05) { a.repath = 0.3; a.go(p, { speed: clamp(flat(a.pos, p) * 2.2, 0.05, a.K.fast), fast: flat(a.pos, p) > 0.4, ignore: a.ignore }); } });
      if ((note -= W.dt) < 0) { note = 1.6; pick(W, S.who).sign(W.rnd() < 0.7 ? 'note' : 'notes'); }
    }
    for (const a of S.who) a.stop(); yield* all(...rest.map((a) => face(W, a, L.pos)), face(W, L, rest[0].pos));
    yield* act(W, L, 'cheer', { part: 0.8 }); yield* all(...S.who.map((a, i) => (function* () { yield* wait(W, i * 0.15); yield* act(W, a, 'hop_big'); })()));
  } },

  // ── かけっこ
  dash: { cast: { n: 2, max: 3, of: FLOOR }, r: 0.5, gap: 120, w: 1, *run(S, A, B, C) {
    const { W } = S, run = [A, B, C].filter(Boolean), goal = W.straight(S.c, 1.5, 2.6); if (!goal) return;
    const h = heading(S.c, goal), side = { x: Math.cos(h), z: -Math.sin(h) }, lane = (i) => (i - (run.length - 1) / 2) * 0.34, pt = (b, i) => P(b.x + side.x * lane(i), b.y, b.z + side.z * lane(i));
    yield* S.come(...run.map((a, i) => [a, pt(S.c, i), { yaw: h }]));
    yield* all(...run.map((a) => act(W, a, 'stretch'))); for (const a of run) a.body.face('determined'); yield* wait(W, 0.6); run[0].sign('bang'); yield* wait(W, 0.35);
    const pace = run.map((a) => 0.3 + W.rnd() * 0.12); for (const [i, a] of run.entries()) { a.body.face(''); a.go(pt(goal, i), { fast: true, speed: pace[i], side: 0 }); }
    let win = null; const t0 = W.time; while (W.time - t0 < 14 && run.some((a) => !a.arrived)) { yield; win ??= run.find((a) => a.arrived) ?? null; } win ??= run[0]; for (const a of run) a.stop();
    yield* all(...run.map((a) => face(W, a, a === win ? S.at(0, 9) : win.pos)));
    yield* all(act(W, win, 'cheer', { sign: 'star' }), ...run.filter((a) => a !== win).map((a) => act(W, a, 'sigh', { sign: 'drop' }))); const l = run.find((a) => a !== win); win.feel('proud', 25); l.feel('disappointed', 12);
    yield* go(W, win, S.beside(l, win, 0.08), { limit: 5, side: 0, ignore: l }); yield* face(W, win, l.pos, 0.6); yield* face(W, l, win.pos, 0.6); yield* all(act(W, win, 'high_five', { sign: 'heart', at: 0.45 }), act(W, l, 'high_five')); yield* all(...run.map((a) => act(W, a, 'laugh')));
  } },

  // ── ひとり舞台とお客さん（ヒトデの側転）
  show: { cast: { n: 3, max: 4, lead: 'starfish', any: true }, r: 0.62, gap: 130, w: 1, *run(S, A, ...fans) {
    const { W } = S; yield* S.gather([A, -0.35, -0.15, S.at(0, 3)], ...fans.map((a, i) => [a, [-0.62, 0.62, 0.5][i], [0.0, 0.02, 0.42][i], S.at(0, -0.15), 0.42]));
    for (const f of fans) f.eyes = A.pos; yield* act(W, A, 'bow', { face: 'closed_smile' }); const clapAll = (sign) => all(...fans.map((f, i) => (function* () { yield* wait(W, i * 0.14); yield* act(W, f, 'clap', { sign }); })()));
    yield* act(W, A, 'spin', { sign: 'star' }); yield* clapAll('note'); yield* cartwheel(W, A, 0.75, Math.atan2(W.camera.x, W.camera.z));
    yield* all(...fans.map((f, i) => (function* () { yield* wait(W, i * 0.1); yield* act(W, f, i % 2 ? 'hop_big' : 'cheer', { face: 'sparkle', sign: 'star' }); })()));
    if (W.rnd() < 0.5) { yield* act(W, A, 'spin'); A.do('dizzy'); A.sign('what'); yield* wait(W, 1.6); yield* act(W, A, 'flop'); yield* all(keep(W, A, 'flat_idle', 1.6, { face: 'dizzy' }), ...fans.map((f) => act(W, f, 'startle', { sign: 'bang' }))); yield* act(W, A, 'get_up'); }
    yield* act(W, A, 'star_pose', { sign: 'star' }); A.feel('proud', 30); for (const f of fans) f.feel('sparkle', 15); yield* all(clapAll('heart'), act(W, A, 'bow', { face: 'beam' }));
  } },

  // ── くらげの気球：触手につかまって、ふわっと空のおさんぽ
  balloon: { cast: { n: 2, lead: 'jellyfish', of: FLOOR }, r: 0.5, gap: 120, w: 1.5, high: true, *run(S, J, A) {
    const { W } = S, deep = 0.125 * J.body.scale, grip = A.top - 0.02, up = (y) => y + grip + deep * 0.72; // かさの高さ ← 足の高さ
    yield* S.come([A, S.at(0, 0), S.at(0, 3)], [J, P(S.c.x, S.c.y + up(0) + 0.35, S.c.z)]); A.eyes = J.pos; J.eyes = A.pos;
    J.look = { yaw: Math.atan2(W.camera.x, W.camera.z) }; yield* act(W, J, 'wave'); yield* act(W, A, 'hop_big', { sign: 'heart' });
    J.close = true; yield* go(W, J, P(A.pos.x, A.pos.y + up(0), A.pos.z), { limit: 8 }); if (flat(J.pos, A.pos) > 0.12 || Math.abs(J.pos.y - A.pos.y - up(0)) > 0.15) { yield* act(W, J, 'shake_head'); return; } J.do('carry', { fade: 0.4 }); A.do(calls(A, 'crab') ? 'claw_wave' : 'arm_wave', { face: 'sparkle' }); yield* wait(W, 0.7);
    A.undo(); A.do('hug', { fade: 0.3, face: 'beam' }); // つかまった
    const land = W.farSpot(S.c, 1.6, 3.6) ?? S.c, top = P((S.c.x + land.x) / 2, 0, (S.c.z + land.z) / 2), way = [P(S.c.x, S.c.y + up(0.55), S.c.z), P(top.x, S.c.y + up(0.75), top.z), P(land.x, land.y + up(0.5), land.z), P(land.x, land.y + up(0), land.z)];
    const ok = way.every((p) => W.nav.air(p.x, p.y, p.z) > 0.12 && W.nav.air(p.x, p.y - deep - 0.1, p.z) > 0.05) && W.nav.see(way[0], way[1], 0.14) && W.nav.see(way[1], way[2], 0.14); const path = ok ? way : [way[0], P(S.c.x, S.c.y + up(0), S.c.z)];
    let y0 = A.pos.y, t = 0; A.hold = (a, dt) => { t += dt; const w = smooth(t / 0.4), lag = J.v3; a.pos.x = damp(a.pos.x, J.pos.x - lag.x * 0.25, 9, dt); a.pos.z = damp(a.pos.z, J.pos.z - lag.z * 0.25, 9, dt); a.pos.y = lerp(y0, Math.max(W.nav.height(a.pos.x, a.pos.z, a.pos.y > 0.3 ? undefined : a.pos.y), J.body.holder.position.y - deep * 0.72 - grip), w); a.tilt.x = damp(a.tilt.x, clamp(lag.x * Math.sin(a.yaw) + lag.z * Math.cos(a.yaw), -1, 1) * 0.7, 3, dt); a.tilt.z = damp(a.tilt.z, Math.sin(W.time * 1.7) * 0.08, 3, dt); };
    J.act = { clip: 'carry' }; for (const [i, p] of path.entries()) { J.path = [p]; J.moving = true; J.arrived = false; J.pace = i === path.length - 1 ? 0.13 : 0.2; J.fast = false; if (i === 1) { A.do('cheer', { face: 'laugh' }); A.sign('note'); } for (let q = 0; q < 26 && !J.arrived; ) { yield; q += W.dt; if (i === 1 && q > 1.8 && A.act?.clip === 'cheer') { A.do('hug', { face: 'sparkle' }); A.sign('heart'); } } }
    yield* S.land(A); A.undo(); J.undo(); S.puff(A.pos, 0.12); yield* act(W, A, 'hop', { part: 0.9 });
    yield* go(W, J, P(J.pos.x + 0.15, J.pos.y + 0.3, J.pos.z + 0.15), { limit: 4 }); J.close = false; J.look = A.pos; yield* act(W, A, 'bow', { face: 'beam', sign: 'heart' }); yield* act(W, J, 'twirl', { sign: 'note' }); yield* act(W, A, 'wave');
  } },

  // ── くらげトランポリン
  trampoline: { cast: { n: 2, max: 3, lead: 'jellyfish', of: FLOOR }, r: 0.62, gap: 120, w: 1.2, high: true, *run(S, J, A, B) {
    const { W } = S, bell = 0.03 * J.body.scale, y = S.c.y + 0.155 * J.body.scale + 0.01, topY = y + bell - 0.012;
    yield* S.come([J, P(S.c.x, y + 0.3, S.c.z)], [A, S.at(-0.46, 0.06), S.c], B && [B, S.at(0.5, 0.2), S.c]);
    J.close = true; J.look = { yaw: Math.atan2(W.camera.x, W.camera.z) }; yield* all(go(W, J, P(S.c.x, y, S.c.z), { limit: 5 }), face(W, A, S.c), B && face(W, B, S.c)); J.still = true; yield* act(W, J, 'nod'); yield* act(W, A, 'clap', { part: 0.8, sign: 'note' });
    const leap = function* (a, from, to, high, sec, clip = 'hop') { a.do(clip, { speed: a.body.length(clip) / (sec + 0.3), fade: 0.1 }); let t = 0; a.hold = (q, dt) => { t += dt; const u = clamp((t - 0.15) / sec); q.pos.x = lerp(from.x, to.x, u); q.pos.z = lerp(from.z, to.z, u); q.pos.y = lerp(from.y, to.y, u) + 4 * high * u * (1 - u); }; yield* wait(W, sec + 0.15); };
    const on = P(S.c.x, topY, S.c.z), jump = function* (a, times, side) {
      yield* leap(a, { ...a.pos }, on, 0.22, 0.62); for (let k = 0; k < times; k++) { J.do('trampoline', { at: Math.max(0, J.body.cue('trampoline', 'hit') - 0.02), fade: 0.06 }); a.sign(k === times - 1 ? 'star' : 'note'); yield* leap(a, on, on, 0.2 + 0.09 * k, 0.72 + 0.06 * k, k === 1 && calls(a, 'starfish') ? 'spin' : 'hop'); }
      J.do('trampoline', { at: Math.max(0, J.body.cue('trampoline', 'hit') - 0.02), fade: 0.06 }); const land = S.at(side * 0.46, 0.3); land.y = W.nav.height(land.x, land.z); yield* leap(a, on, land, 0.3, 0.75); a.hold = null; a.pos.y = land.y; a.undo(); S.puff(a.pos, 0.1); J.undo(); yield* act(W, a, 'cheer', { sign: 'star' }); };
    yield* all(jump(A, 3, -1), B && (function* () { B.eyes = A.pos; yield* act(W, B, 'clap'); yield* keep(W, B, 'claw_wave', 1.5); })()); if (B) { yield* go(W, B, S.at(0.44, 0.02), { limit: 4 }); yield* face(W, B, S.c); yield* all(jump(B, 2, 1), act(W, A, 'clap')); }
    J.still = false; J.close = false; J.look = A.pos; yield* all(act(W, J, 'laugh', { sign: 'heart' }), act(W, A, 'bow', { face: 'beam' }));
  } },

  // ── もぐらたたきごっこ（チンアナゴ）
  mole: { cast: { n: 2, max: 6, eels: true }, r: 0, gap: 100, w: 1.4, *run(S, A, ...eels) {
    const { W } = S, c = P(eels.reduce((s, e) => s + e.pos.x, 0) / eels.length, 0, eels.reduce((s, e) => s + e.pos.z, 0) / eels.length), near = (e) => { if (A.K.swims) { const h = Math.atan2(W.camera.x, W.camera.z); return P(e.pos.x + Math.sin(h) * 0.27, 0.33, e.pos.z + Math.cos(h) * 0.27); } let b = null, m = 1e9; for (let q = 0; q < 12; q++) { const p = P(e.pos.x + Math.sin(q * 0.524) * 0.3, 0, e.pos.z + Math.cos(q * 0.524) * 0.3), bad = eels.some((o) => o !== e && flat(o.pos, p) < 0.26) || W.nav.clear(p.x, p.z) < 0.14; const v = flat(p, A.pos) * 0.5 + (bad ? 9 : 0) + Math.abs((p.x - e.pos.x) * W.camera.x + (p.z - e.pos.z) * W.camera.z) * 3 + Math.max(0, (p.x - e.pos.x) * W.camera.x + (p.z - e.pos.z) * W.camera.z) * 14; if (v < m) { m = v; b = p; } } return b; };
    for (const e of eels) { e.eyes = A.pos; e.look = () => A.pos; } let e = eels[0], came = false; yield* all((function* () { yield* go(W, A, near(e), { limit: 25, fast: flat(A.pos, e.pos) > 1 }); yield* face(W, A, e.pos); came = true; })(), ...eels.map((x) => S.linger(x, () => came))); S.gathered = true; if (flat(A.pos, e.pos) > 0.6) return; yield* all(act(W, A, 'wave'), act(W, e, 'wave'));
    const down = new Set(), dip = function* (x) { down.add(x); yield* act(W, x, 'dip'); x.do('hidden', { fade: 0.04 }); }, up = function* (x, clip = 'pop_up') { down.delete(x); yield* act(W, x, clip, { fade: 0.04 }); };
    for (let k = 0; k < Math.min(5, eels.length + 2); k++) {
      A.sign('bang'); yield* all(act(W, A, k % 2 ? 'tap_it' : 'point', { part: 0.55 }), (function* () { yield* wait(W, 0.35); yield* dip(e); })()); S.puff(e.pos, 0.08); A.sign('what'); yield* act(W, A, 'look_around', { part: 0.5 });
      const next = pick(W, eels.filter((x) => x !== e)) ?? e; if (down.has(next)) yield* up(next); next.sign('note'); yield* act(W, next, 'giggle', { part: 0.8 }); if (down.has(e) && k > 0 && W.rnd() < 0.7) { const o = e; yield* up(o, 'pop_up'); } e = next; yield* go(W, A, near(e), { fast: true, limit: 5 }); yield* face(W, A, e.pos, 0.6);
    }
    yield* all(...eels.map((x) => (down.has(x) ? null : dip(x)))); A.sign('what'); yield* act(W, A, 'think', { part: 0.9 }); S.puff(c, 0.16);
    yield* all(...eels.map((x, i) => (function* () { yield* wait(W, i * 0.09); yield* up(x); yield* act(W, x, 'laugh', { sign: 'note' }); })()), (function* () { yield* wait(W, 0.3); A.sign('bang'); yield* act(W, A, A.K.swims ? 'startle' : 'tumble'); yield* act(W, A, 'laugh'); })());
    for (const x of eels) x.look = null; yield* all(act(W, A, 'wave'), ...eels.map((x) => act(W, x, 'wave')));
  } },

  // ── かくれんぼ
  hide_seek: { cast: { n: 3, max: 3, of: FLOOR }, r: 0.5, gap: 170, w: 1, *run(S, A, ...hiders) {
    const { W } = S; yield* S.gather([A, 0, 0, S.at(0, 3)], ...hiders.map((h, i) => [h, i ? 0.42 : -0.42, 0.1, A])); yield* act(W, A, 'point', { sign: 'note' }); yield* all(...hiders.map((h) => act(W, h, 'nod')));
    yield* face(W, A, S.at(0, -3)); const spots = W.hides(S.c, hiders.length); A.do('sleep', { face: 'sleeping', fade: 0.3 }); // 目をつぶって数える
    yield* all((function* () { for (let k = 0; k < 6; k++) { yield* wait(W, 1); A.sign('note', { size: 0.08 }); } })(), ...hiders.map((h, i) => (function* () { yield* act(W, h, i ? 'startle' : 'giggle', { part: 0.7 }); yield* go(W, h, spots[i] ?? S.at(i ? 1 : -1, 0.6), { fast: true, limit: 12 }); yield* face(W, h, S.c, 1); h.hiding = true; h.order2 = (function* () { while (h.hiding) { h.do(calls(h, 'hermit_crab') ? 'hide_idle' : 'sulk', { face: 'closed_smile' }); yield* wait(W, 2 + W.rnd() * 2.5); if (!h.hiding) break; if (W.rnd() < 0.5) h.sign('note', { size: 0.07 }); yield* act(W, h, calls(h, 'hermit_crab') ? 'peek_out' : pick(W, ['peek', 'peek_R', 'giggle']), { face: calls(h, 'hermit_crab') ? undefined : 'closed_smile' }); } })(); S.jobs.push(h.order2); })()));
    A.undo(); A.sign('bang'); yield* act(W, A, 'look_around');
    for (const [i, h] of hiders.entries()) {
      if (!i) { const wrong = W.farSpot(A.pos, 0.6, 1.4); if (wrong) { yield* go(W, A, wrong, { limit: 9 }); A.sign('what'); yield* act(W, A, 'think'); } }
      yield* go(W, A, S.beside(h, A, 0.16), { limit: 20, ignore: h }); yield* face(W, A, h.pos, 0.8); yield* act(W, A, 'peek'); A.sign('bang');
      yield* all(act(W, A, 'point', { face: 'laugh' }), (function* () { yield* wait(W, 0.45); h.hiding = false; S.jobs.splice(S.jobs.indexOf(h.order2), 1); h.undo(); yield* act(W, h, calls(h, 'hermit_crab') ? 'pop_out' : 'startle', { fade: 0.08, sign: 'bang' }); yield* act(W, h, 'laugh'); })()); if (i < hiders.length - 1) h.go(P(A.pos.x, A.pos.y, A.pos.z), { near: 0.4, ignore: A });
    }
    yield* all(...S.who.map((q) => act(W, q, 'cheer', { sign: 'star' })));
  } },

  // ── ひそひそ話 → 気になる → 仲間に入る
  gossip: { cast: { n: 3, max: 3, of: FLOOR }, r: 0.5, gap: 120, w: 0.8, *run(S, A, B, C) {
    const { W } = S; yield* S.gather([A, -0.2, 0.06, S.at(0.6, 1)], [B, 0.2, 0.06, S.at(-0.6, 1)], [C, 0.66, -0.2, S.at(3, 1.2)]); A.eyes = B.pos; B.eyes = A.pos;
    yield* all(act(W, A, 'whisper'), (function* () { yield* wait(W, 0.9); yield* act(W, B, 'nod', { face: 'surprised' }); })()); yield* all(act(W, A, 'giggle'), act(W, B, 'giggle', { sign: 'note' }));
    C.sign('what'); C.eyes = A.pos; yield* all(act(W, B, 'whisper'), act(W, C, 'peek', { face: 'curious' })); yield* face(W, C, S.at(0.1, 0.7)); yield* all(act(W, A, 'laugh'), act(W, C, 'sigh', { sign: 'drop' }));
    A.sign('bang'); A.eyes = C.pos; yield* act(W, A, 'wave'); yield* go(W, C, S.at(0.01, -0.29), { limit: 4, side: 0 }); yield* face(W, C, S.at(0, 1.5)); yield* act(W, A, 'whisper', { part: 0.8 }); C.sign('star'); yield* act(W, C, 'startle', { face: 'sparkle' });
    S.note(); yield* all(act(W, A, 'laugh'), act(W, B, 'laugh', { sign: 'heart' }), act(W, C, 'laugh', { sign: 'heart' }));
  } },

  // ── くしゃみで、まわりがころん
  achoo: { cast: { n: 2, max: 3, of: FLOOR }, r: 0.55, gap: 130, w: 0.7, *run(S, A, B, C) {
    const { W } = S; yield* S.gather([A, -0.22, 0, S.at(3, 0)], [B, 0.17, 0, A], ...(C ? [[C, 0.42, 0.2, A]] : [])); yield* all(keep(W, A, 'talk', 2.2), act(W, B, 'nod'));
    const cue = A.body.cue('sneeze', 'achoo'); yield* all(act(W, A, 'sneeze', { sign: 'bang', at: 0.5 }), ...[B, C].filter(Boolean).map((b, i) => (function* () { yield* wait(W, 0.25); b.sign('what'); yield* wait(W, cue - 0.2 + i * 0.12); S.puff(b.pos, 0.12); yield* act(W, b, 'tumble'); })())); A.sign('drop'); yield* act(W, A, 'bow'); yield* all(act(W, B, 'laugh', { sign: 'note' }), C && act(W, C, 'giggle'), act(W, A, 'laugh'));
  } },

  // ── みんなでお昼寝（あくびがうつる）
  nap: { cast: { n: 3, max: 4, of: FLOOR }, r: 0.55, gap: 170, w: 0.8, *run(S, ...who) {
    const { W } = S; yield* S.gather(...who.map((a, i) => [a, (i - (who.length - 1) / 2) * 0.36, i % 2 ? 0.12 : 0, S.at((i - (who.length - 1) / 2) * 0.2, 3)]));
    yield* all(...who.map((a, i) => (function* () { yield* wait(W, i * 0.8); yield* act(W, a, 'yawn'); yield* keep(W, a, 'doze', 2.4 - i * 0.4); yield* act(W, a, 'sleep_in'); a.do('sleep'); })()));
    for (let t = 0; t < 11; t += 1.3) { pick(W, who).sign('zzz', { size: 0.09, life: 2.4, rise: 0.28 }); yield* wait(W, 1.3); } const first = who[0]; first.undo(); yield* act(W, first, 'sleep_out', { fade: 0.1 }); yield* act(W, first, 'stretch');
    yield* face(W, first, who[1].pos, 0.8); yield* act(W, first, 'tap_it'); yield* all(...who.slice(1).map((a, i) => (function* () { yield* wait(W, i * 0.6); a.undo(); yield* act(W, a, 'sleep_out', { fade: 0.1 }); yield* act(W, a, i ? 'yawn' : 'stretch'); })()));
  } },

  // ── 泳ぐ者：うずまき
  swirl: { cast: { n: 3, max: 5, of: ['fish'], lead: ['jellyfish', 'seahorse'] }, r: 0.62, air: true, gap: 90, w: 1.3, *run(S, L, ...fish) {
    const { W } = S; yield* S.come([L, S.c], ...fish.map((f, i) => [f, S.ring(i / fish.length, 0.42), S.c])); L.look = { yaw: Math.atan2(W.camera.x, W.camera.z) }; yield* act(W, L, 'wave');
    const spin = function* (f, i) { let ang = (i / fish.length) * TAU, sp = 0; f.eyes = L.pos; let t = 0; f.hold = (a, dt) => { t += dt; sp = damp(sp, t > 9 ? 0.6 : 2.0, 1.4, dt); ang += sp * dt; const R = 0.42 - 0.08 * Math.sin(t * 0.9), y = S.c.y - 0.06 + 0.22 * Math.sin(t * 0.7 + i * 0.35), x = S.c.x + Math.sin(ang) * R, z = S.c.z + Math.cos(ang) * R, k = 1 - Math.exp(-7 * dt); const ox = a.pos.x, oz = a.pos.z, oy = a.pos.y; a.pos.x += (x - ox) * k; a.pos.z += (z - oz) * k; a.pos.y += (y - oy) * k; const h = Math.atan2(a.pos.x - ox, a.pos.z - oz); if (sp > 0.3) a.yaw = wrap(a.yaw + clamp(wrap(h - a.yaw), -7 * dt, 7 * dt)); a.tilt.x = damp(a.tilt.x, clamp(-((a.pos.y - oy) / (dt || 1)) * 1.2, -0.5, 0.5), 5, dt); a.tilt.z = damp(a.tilt.z, -0.3, 3, dt); a.speed = 0.5; }; f.do('swim', { speed: 1.6, fade: 0.2, face: i % 2 ? 'beam' : 'happy' }); yield* wait(W, 11); f.undo(); f.hold = null; f.v3.set(0, 0, 0); };
    yield* all(...fish.map(spin), (function* () { yield* act(W, L, 'laugh'); yield* keep(W, L, 'dance_a', 4); L.sign('heart'); yield* act(W, L, L.body.has('twirl') ? 'twirl' : 'spin', { sign: 'star' }); yield* keep(W, L, 'dizzy', 2); })());
    yield* all(act(W, L, 'laugh'), ...fish.map((f, i) => (function* () { yield* wait(W, i * 0.15); yield* act(W, f, 'loop', { sign: 'note' }); })()));
  } },

  // ── くらげとタツノオトシゴの、水の中のワルツ
  waltz: { cast: { n: 2, lead: 'jellyfish', of: ['seahorse', 'jellyfish'] }, r: 0.55, air: true, gap: 110, w: 1.1, *run(S, A, B) {
    const { W } = S; yield* S.come([A, S.ring(0.25, 0.24), S.c], [B, S.ring(0.75, 0.24), S.c]); A.look = () => B.pos; B.look = () => A.pos; yield* wait(W, 0.6); yield* all(act(W, A, 'bow', { face: 'closed_smile' }), act(W, B, 'bow', { face: 'closed_smile' })); S.note();
    let q = 0, t = 0; const hold = (off) => (a, dt) => { const ang = q + off, R = 0.22 + 0.05 * Math.sin(t * 1.6), k = 1 - Math.exp(-4 * dt); a.pos.x += (S.c.x + Math.sin(ang) * R - a.pos.x) * k; a.pos.z += (S.c.z + Math.cos(ang) * R - a.pos.z) * k; a.pos.y += (S.c.y + 0.16 * Math.sin(t * 0.55 + off * 0.5) - a.pos.y) * k; const o = a === A ? B : A; a.yaw = wrap(a.yaw + clamp(wrap(heading(a.pos, o.pos) - a.yaw), -4 * dt, 4 * dt)); a.tilt.z = damp(a.tilt.z, 0.16 * Math.sin(t * 1.6), 4, dt); };
    A.hold = hold(Math.PI / 2); B.hold = hold(Math.PI * 1.5); A.do('dance_a', { face: 'relieved' }); B.do('dance_a', { face: 'closed_smile' }); while (t < 12) { yield; t += W.dt; q += W.dt * 0.85 * smooth(t / 2) * (1 - 0.8 * smooth((t - 10) / 2)); if (Math.abs(t - 6) < W.dt) { A.do(A.body.has('twirl') ? 'twirl' : 'spin', { face: 'beam' }); B.do(B.body.has('twirl') ? 'twirl' : 'spin', { face: 'beam' }); A.sign('notes'); } if (Math.abs(t - 7.8) < W.dt) { A.do('dance_b'); B.do('dance_b'); } }
    A.hold = B.hold = null; A.undo(); B.undo(); A.sign('heart'); B.sign('heart', { delay: 0.3 }); yield* all(act(W, A, 'nod', { face: 'love' }), act(W, B, 'nod', { face: 'love' })); A.look = B.look = null;
  } },

  // ── 空のおにごっこ
  sky_tag: { cast: { n: 2, max: 3, of: ['fish', 'seahorse', 'fish'] }, r: 0.4, air: true, gap: 60, w: 1.1, *run(S, A, B, C) {
    const { W } = S, who = [A, B, C].filter(Boolean); yield* S.come(...who.map((a, i) => [a, S.ring(i / who.length, 0.22), S.c])); yield* act(W, A, 'spin', { sign: 'note' }); let it = B; it.sign('bang'); S.close = false;
    for (let round = 0; round < 2; round++) { const run = who.filter((a) => a !== it), h = it;
      yield* race((function* () { let p = run[0].pos; for (let k = 0; k < 4; k++) { p = W.farPost(p, 1.2, 2.6) ?? p; yield* all(...run.map((a, i) => (function* () { yield* wait(W, i * 0.15); yield* go(W, a, P(p.x + i * 0.18, p.y + i * 0.08, p.z - i * 0.18), { fast: true, speed: a.K.fast * 0.85, limit: 6 }); })())); if (k === 1) yield* act(W, run[0], 'giggle', { part: 0.7 }); } })(), (function* () { yield* wait(W, 0.4); for (let t = 0; t < 9; t += 0.3) { h.go(run[0].pos, { fast: true, speed: h.K.fast * 0.8, near: 0.2, ignore: run[0] }); yield* wait(W, 0.3); } })());
      for (const a of who) a.stop(); const c = run[0]; yield* go(W, h, P(c.pos.x + 0.2, c.pos.y, c.pos.z + 0.1), { fast: true, limit: 3, ignore: c }); yield* all(act(W, h, 'high_five', { sign: 'star' }), act(W, c, 'startle')); it = c; it.sign('bang'); }
    yield* all(...who.map((a, i) => (function* () { yield* wait(W, i * 0.2); yield* act(W, a, a.body.has('loop') ? 'loop' : 'spin', { sign: 'note' }); })()));
  } },

  // ── 小魚のけんか → クラゲがあいだに入る
  sky_quarrel: { cast: { n: 3, max: 3, lead: 'jellyfish', of: ['fish', 'seahorse'] }, r: 0.5, air: true, gap: 170, w: 0.8, *run(S, J, A, B) {
    const { W } = S, X = (x, y = 0, z = 0) => { const p = S.at(x, z); return P(p.x, S.c.y + y, p.z); }; yield* S.come([A, X(-0.2), S.c], [B, X(0.2), S.c], [J, X(0, 0.42, -0.2)]); A.look = () => B.pos; B.look = () => A.pos; yield* wait(W, 0.5);
    A.sign('anger'); yield* keep(W, A, 'angry', 1.6); B.sign('anger'); yield* all(A.body.has('puff_up') ? act(W, A, 'puff_up', { face: 'angry' }) : keep(W, A, 'angry', 1.5), keep(W, B, 'angry', 1.8)); yield* all(act(W, A, 'bump', { sign: 'star', at: 0.15 }), act(W, B, 'bump')); A.look = X(-3); B.look = X(3); J.sign('bang'); yield* all(act(W, A, 'huff', { part: 0.4 }), act(W, B, 'huff', { part: 0.4 }), act(W, J, 'startle', { face: 'troubled' }));
    A.do('sulk'); B.do('sulk'); J.close = true; yield* go(W, J, X(0, 0.16, 0.02), { limit: 5 }); J.look = X(0, 0, 3); yield* act(W, J, 'shake_head'); yield* all(act(W, J, 'hug', { sign: 'heart' }), (function* () { yield* wait(W, 0.8); A.body.face('troubled'); B.body.face('troubled'); })()); yield* go(W, J, X(0, 0.42, -0.2), { limit: 5 });
    A.undo(); B.undo(); A.look = () => B.pos; B.look = () => A.pos; yield* wait(W, 0.7); yield* all(act(W, A, 'bow', { sign: 'drop' }), act(W, B, 'bow')); A.sign('heart'); yield* all(act(W, A, 'high_five', { sign: 'star' }), act(W, B, 'high_five')); A.look = B.look = null; yield* all(act(W, A, A.body.has('loop') ? 'loop' : 'spin'), act(W, B, B.body.has('loop') ? 'loop' : 'spin'), act(W, J, 'twirl', { sign: 'note' })); J.close = false;
  } },

  // ── 上と下で手をふる：床の者と泳ぐ者のおにごっこ
  up_down: { cast: { n: 2, lead: ['fish', 'seahorse'], of: FLOOR }, r: 0.5, gap: 70, w: 1.1, high: true, *run(S, F, A) {
    const { W } = S; yield* S.come([A, S.at(0, 0), S.at(0.32, 0.4)], [F, P(S.at(0.32, 0.1).x, S.c.y + 0.42, S.at(0.32, 0.1).z)]); A.eyes = F.pos; F.eyes = A.pos; A.look = () => F.pos; F.look = () => A.pos; yield* wait(W, 0.6); yield* all(act(W, A, 'wave'), act(W, F, 'wave', { sign: 'note' }));
    for (let k = 0; k < 3; k++) { const p = S.at(k % 2 ? -0.45 : 0.45, 0.1), q = P(p.x, S.c.y + 0.3, p.z); if (W.nav.air(q.x, q.y, q.z) > 0.15) yield* go(W, F, q, { fast: true, speed: 0.5, limit: 4 }); A.look = null; yield* go(W, A, S.at(k % 2 ? -0.24 : 0.24, 0.06), { fast: true, limit: 4 }); yield* face(W, A, F.pos, 0.6); yield* all(act(W, A, 'hop', { face: 'sparkle' }), (function* () { yield* wait(W, 0.25); yield* go(W, F, P(q.x, q.y + 0.22, q.z), { fast: true, limit: 2 }); yield* act(W, F, 'giggle', { part: 0.6 }); })()); }
    yield* go(W, F, (() => { const p = S.at(A.pos.x > S.c.x ? 0.02 : -0.02, 0.34); return P(p.x, S.c.y + 0.24, p.z); })(), { limit: 4 }); F.look = () => A.pos; yield* face(W, A, F.pos); yield* all(act(W, A, 'high_five', { sign: 'star' }), act(W, F, 'high_five')); yield* all(act(W, A, 'laugh', { sign: 'heart' }), act(W, F, F.body.has('loop') ? 'loop' : 'spin')); A.look = F.look = null;
  } },
};

// ════════════════════════════════════════════════════════════════ 6 muse
// Muse との場面の、生き物側の半分。M.at(x, z) は Muse が基準（x = Muse の左、z = 前）。M.hand(x, y, z) は泳ぐ者の位置。
// cues = Muse 側のめやす [秒, 表情, 動き]。秒は start() から。
const looksAt = (M) => () => ({ x: M.pos.x, y: M.pos.y + 0.75, z: M.pos.z });
const inFront = (M, a, z, x = 0, y = 0.62) => (a.K.swims ? M.hand(x, y, z) : M.at(x, z));
function* around(M, a, p, o = {}) { // Muse の体を通りぬけず、まわりこむ
  const { W } = M, r = 0.86, to = heading(M.pos, p); for (let k = 0; k < 4; k++) {
    const d = flat(a.pos, M.pos), from = heading(M.pos, a.pos), e = wrap(to - from), dx = p.x - a.pos.x, dz = p.z - a.pos.z, l = dx * dx + dz * dz || 1, u = clamp(((M.pos.x - a.pos.x) * dx + (M.pos.z - a.pos.z) * dz) / l), near = Math.hypot(a.pos.x + dx * u - M.pos.x, a.pos.z + dz * u - M.pos.z);
    if (Math.abs(e) < 0.7 || near > 0.5 || flat(p, M.pos) < 0.05) break; let w = null; for (const s of [1, -1]) { const q = from + (d > 1.3 ? e * 0.55 : clamp(e, -1, 1)) * s, g = P(M.pos.x + Math.sin(q) * r, p.y, M.pos.z + Math.cos(q) * r); if (a.K.swims ? W.nav.air(g.x, g.y, g.z) > 0.12 : W.nav.free(g.x, g.z)) { w = g; break; } } if (!w) break;
    yield* go(W, a, w, { limit: 20, ignore: 'hero', near: 0.12, ...o });
  }
}
function* aside(M, a, p) { const { W } = M; if (flat(a.pos, M.pos) > 1.7) yield* go(W, a, p, { limit: 30, near: 1.1, fast: true }); a.ignore = 'hero'; yield* around(M, a, p); yield* go(W, a, p, { limit: 20, ignore: 'hero' }); }
function* come(M, a, p, look) { const { W } = M; a.ignore = 'hero'; if (flat(a.pos, M.pos) > 1.7) yield* go(W, a, p, { limit: 30, near: 1.1, fast: true }); yield* around(M, a, p); yield* go(W, a, p, { limit: 30, ignore: 'hero' }); if (flat(a.pos, p) > 0.12 && !a.K.swims) { a.go(p, { plan: false, side: 0, ignore: 'hero' }); yield* until(W, () => a.arrived, 3); } a.close = true; a.look = look ?? M.pos; yield* wait(W, 0.35); if (!a.K.swims) { yield* until(W, () => Math.abs(a.turn) < 0.05, 1.2); a.look = null; } a.eyes = looksAt(M); }
const bearing = (M, a) => wrap((a.b0 = heading(M.pos, a.pos)) - M.yaw);
const each = (list, fn) => all(...list.map((a, i) => fn(a, i)));

const WITH_MUSE = {
  muse_greet: { n: 1, seconds: 5, cues: [[0, 'surprised', 'idle'], [0.8, 'happy', 'wave'], [3.4, 'beam', 'nod']], *run(M, a) {
    const { W } = M; yield* come(M, a, inFront(M, a, 0.62)); yield* M.ready(); yield* act(W, a, 'look_up', { part: 0.6 }); yield* act(W, a, 'wave', { sign: 'note' }); yield* act(W, a, 'hop_big'); a.sign('heart'); yield* wait(W, 0.3); } },
  muse_pet: { n: 1, seconds: 6.5, cues: [[0, 'happy', 'pet_low'], [1.5, 'dreamy'], [5, 'beam']], *run(M, a) {
    const { W } = M, low = !a.K.swims; yield* come(M, a, low ? M.at(-0.07, 0.37) : M.hand(-0.14, 0.562 - a.body.box.max[1] * a.body.scale, 0.37)); yield* M.ready(); yield* act(W, a, 'look_up', { part: 0.7 }); a.do('idle2', { face: 'shy' }); yield* until(W, () => M.t > 1.5, 3);
    M.palm = true; a.hold = (q, dt) => { const h = M.t < 4.9 && W.touch.palm('R'); if (!h || Math.hypot(h.x - q.pos.x, h.z - q.pos.z) > 0.32) return; q.pos.x = damp(q.pos.x, h.x, 2.6, dt); q.pos.z = damp(q.pos.z, h.z, 2.6, dt); if (q.K.swims) q.pos.y = damp(q.pos.y, h.y - q.body.box.max[1] * q.body.scale + 0.012, 5, dt); else q.pos.y = W.nav.height(q.pos.x, q.pos.z, q.pos.y); }; // 手の下に頭がくるように
    a.sign('heart'); while (M.t < 4.6) { yield* act(W, a, 'pet', { face: M.t < 2.6 ? 'happy' : 'love', part: 0.98 }); if (M.t < 4) a.sign('heart', { size: 0.1 }); } a.hold = null; M.palm = false; yield* act(W, a, 'giggle'); } },
  muse_gaze: { n: 1, seconds: 6, cues: [[0, 'smile', 'idle'], [1.5, 'curious', 'idle_rock'], [3, 'smile'], [4.5, 'heart']], *run(M, a) {
    const { W } = M; yield* come(M, a, inFront(M, a, 0.55)); yield* M.ready(); a.do('idle2', { face: 'curious' }); yield* until(W, () => M.t > 1.4); const lean = (z) => (a.wantTilt = z); a.hold = (q, dt) => { q.tilt.z = damp(q.tilt.z, a.wantTilt ?? 0, 5, dt); if (!q.K.swims) q.pos.y = W.nav.height(q.pos.x, q.pos.z, q.pos.y); };
    lean(0.3); yield* wait(W, 1.5); lean(-0.3); a.sign('what'); yield* wait(W, 1.4); lean(0); a.body.face('happy'); a.sign('heart'); yield* wait(W, 0.6); a.hold = null; a.undo(); yield* act(W, a, 'giggle', { face: 'love' }); } },
  muse_ring: { n: 1, seconds: 15.5, clear: 0.95, cues: [[0, 'smile', 'turn_L'], [7.4, 'confused', 'look_around'], [11, 'surprised', 'startled'], [12.4, 'laugh', 'laugh']], *run(M, a) {
    const { W } = M, R = 0.75, y0 = M.pos.y + 0.55 - 0.1; yield* come(M, a, inFront(M, a, R)); yield* M.ready(); yield* act(W, a, 'giggle', { part: 0.5 }); a.close = true; const T0 = M.t; M.lookAt = a.pos;
    yield* orbit(W, a, (q) => M.at(Math.sin(q) * R, Math.cos(q) * R), 0, Math.PI * 3, 6.4, { quick: true, y: (g) => y0 + 0.15 * Math.sin(g * 2) }); a.eyes = null; M.lookAt = null; yield* face(W, a, M.pos, 0.5); yield* act(W, a, 'giggle', { part: 0.6 }); a.sign('note'); // うしろに隠れた
    yield* act(W, a, 'peek', { part: 0.6 }); yield* until(W, () => M.t > 9.4, 3); yield* around(M, a, inFront(M, a, 0.6, 0.05), { fast: true, side: 0, limit: 4 }); yield* go(W, a, inFront(M, a, 0.6, 0.05), { fast: true, plan: false, limit: 1.6 }); a.look = M.pos; yield* act(W, a, 'hop_big', { sign: 'star', part: 0.8 }); a.look = null; yield* act(W, a, 'laugh', { sign: 'heart' }); } },
  muse_five: { n: 1, seconds: 4, hit: 2, cues: [[0, 'happy', 'high_five'], [2, 'beam']], *run(M, a) {
    const { W } = M, h = { x: -0.188, y: 0.57, z: 0.325 }; yield* come(M, a, a.K.swims ? M.hand(h.x, h.y - 0.05, h.z + 0.34) : M.at(h.x, h.z + 0.2)); yield* M.ready(); yield* act(W, a, 'nod', { part: 0.9 }); a.do('idle2', { face: 'determined' }); const cue = a.body.cue('high_five', 'hit'); yield* until(W, () => M.t > 2 - cue);
    const from = { ...a.pos }, to = a.K.swims ? M.hand(h.x, h.y - 0.02, h.z + a.front + 0.05) : { ...M.at(h.x, h.z + a.front + 0.06), y: M.pos.y + h.y - a.top * 0.72 }, t0 = M.t; a.do('high_five', { face: 'beam' });
    a.hold = (q) => { const u = clamp((M.t - t0) / cue), d = clamp((M.t - 2.05) / 0.5), k = M.t < 2.05 ? 1 - (1 - u) ** 2 : 1 - d * d; q.pos.x = lerp(from.x, to.x, k); q.pos.z = lerp(from.z, to.z, k); q.pos.y = lerp(from.y, to.y, k); }; yield* until(W, () => M.t > 2.02); a.sign('star', { size: 0.16 }); yield* until(W, () => M.t > 2.62); a.hold = null; a.pos.y = from.y; a.undo(); yield* act(W, a, 'cheer', { sign: 'heart', part: 0.8 }); } },
  muse_dance: { n: 5, seconds: Infinity, cues: [[0, 'happy', 'dance']], *run(M, ...who) {
    const { W } = M, n = who.length, by = [...who].sort((a, b) => bearing(M, b) - bearing(M, a)), half = Math.ceil(n / 2), spot = (a) => { const i = by.indexOf(a), L = i < half, k = L ? i : n - 1 - i, x = (L ? 1 : -1) * (0.62 + 0.36 * k), z = 0.42 - 0.3 * k; return a.K.swims ? M.hand(x * 1.05, 0.86 + 0.14 * (i % 2), z - 0.42) : M.at(x, z); }, out = { yaw: M.yaw }; // Muse の両わきにならんで、見ている人のほうを向いて踊る
    yield* each(who, (a, i) => come(M, a, spot(a), out)); yield* M.ready(); for (const a of who) a.eyes = null; yield* each(who, function* (a, i) { yield* face(W, a, out, 0.8); a.do('dance_a', { fade: 0.2 }); });
    let k = 0; while (!M.ending) { yield* race(wait(W, 4), until(W, () => M.ending, 9)); if (M.ending) break; k++; for (const [i, a] of who.entries()) { a.do((k % 3 === 2 ? i + k : k) % 2 ? 'dance_b' : 'dance_a', { fade: 0.25 }); if ((i + k) % 3 === 0) a.sign(k % 2 ? 'note' : 'notes'); } }
    for (const a of who) a.undo(); yield* each(who, function* (a, i) { yield* wait(W, i * 0.12); yield* act(W, a, 'cheer', { sign: i % 2 ? 'heart' : 'star' }); }); } },
  muse_shell: { n: 3, seconds: 7.75, cues: [[0, 'smile', 'tuck']], *run(M, ...who) { // 甲羅に入った Muse をのぞきに来る。start() は甲羅に入り始めるコマで
    const { W } = M; yield* M.ready(); yield* each(who, function* (a, i) { a.sign('bang', { delay: i * 0.2 }); yield* act(W, a, 'startle', { part: 0.7 }); const mine = who.map((b) => b).sort((b, c) => bearing(M, c) - bearing(M, b)).indexOf(a), q = (who.length === 1 ? [0.9 * (Math.sign(bearing(M, a)) || 1)] : who.length === 2 ? [1.05, -1.05] : [1.05, 0.05, -1.05])[mine], mid = Math.abs(q) < 0.5, p = a.K.swims ? M.hand(Math.sin(q) * 0.55, 0.5, Math.cos(q) * 0.55) : M.at(Math.sin(q) * (mid ? 0.85 : 0.52), Math.cos(q) * (mid ? 0.85 : 0.52)); a.ignore = 'hero'; const walk = (function* () { yield* around(M, a, p, { fast: true }); yield* go(W, a, p, { fast: true, ignore: 'hero' }); })(); yield* race(walk, until(W, () => M.t > 3.1, 9)); a.stop(); a.close = true; yield* face(W, a, M.pos, 0.5); if (M.t < 3.4) { a.sign('what'); yield* act(W, a, i ? 'peek' : 'tap_it', { part: 0.9 }); } yield* until(W, () => M.t > 3.9); a.sign('bang'); const off = heading(M.pos, a.pos), back = a.K.swims ? null : P(M.pos.x + Math.sin(off) * 0.8, 0, M.pos.z + Math.cos(off) * 0.8), at0 = { ...a.pos }, t1 = M.t; if (back && flat(a.pos, M.pos) < 0.8) a.hold = (b) => { const u = smooth((M.t - t1) / 0.35); b.pos.x = lerp(at0.x, back.x, u); b.pos.z = lerp(at0.z, back.z, u); b.pos.y = W.nav.height(b.pos.x, b.pos.z, b.pos.y); }; yield* act(W, a, i === 1 ? 'tumble' : 'startle'); a.hold = null; yield* act(W, a, 'laugh', { sign: i ? 'note' : 'heart' }); }); } },
  muse_mediate: { n: 2, of: FLOOR, seconds: 13, cues: [[0, 'troubled', 'idle'], [5, 'troubled', 'shake_head'], [8, 'smile', 'nod'], [11, 'beam', 'clap']], *run(M, A, B) {
    const { W } = M; yield* all(come(M, A, M.at(0.32, 0.5), null), come(M, B, M.at(-0.32, 0.5), null)); yield* all(face(W, A, B.pos), face(W, B, A.pos)); yield* M.ready(); A.sign('anger'); yield* all(keep(W, A, 'angry', 2), (function* () { yield* wait(W, 0.8); B.sign('anger'); yield* keep(W, B, 'angry', 1.6); })());
    yield* all(act(W, A, 'huff', { part: 0.6 }), act(W, B, 'huff', { part: 0.6 })); A.do('sulk'); B.do('sulk'); yield* until(W, () => M.t > 5.2); A.eyes = B.eyes = looksAt(M); A.body.face('troubled'); B.body.face('troubled'); yield* until(W, () => M.t > 7); A.undo(); B.undo(); yield* act(W, B, 'sigh', { part: 0.8 }); yield* until(W, () => M.t > 8.6);
    yield* all(face(W, A, B.pos, 0.6), face(W, B, A.pos, 0.6)); yield* all(act(W, A, 'bow', { sign: 'drop' }), act(W, B, 'bow')); A.sign('heart'); B.sign('heart', { delay: 0.2 }); yield* all(act(W, A, 'high_five'), act(W, B, 'high_five')); yield* all(face(W, A, M.pos, 0.6), face(W, B, M.pos, 0.6)); yield* all(act(W, A, 'cheer', { sign: 'note' }), act(W, B, 'cheer')); } },
  muse_nap: { n: 3, seconds: Infinity, still: true, cues: [[0, 'sleeping', 'bed_sleep']], *run(M, ...who) {
    const { W } = M; yield* each(who, function* (a, i) { const p = W.beside(M.pos, a, i, who.length); if (a.K.swims) { const y = M.pos.y + 0.42 + a.K.low; if (W.nav.air(p.x, y, p.z) > 0.14) p.y = Math.max(p.y, y); } // 寝ている Muse より上で眠る
      yield* race(aside(M, a, p), until(W, () => M.ending, 70)); a.stop(); a.close = true; yield* face(W, a, M.pos, 1); }); yield* M.ready();
    yield* each(who, function* (a, i) { yield* wait(W, i * 0.7); yield* act(W, a, 'yawn'); yield* act(W, a, 'sleep_in'); a.do('sleep'); a.still = true; let t = 0; while (!M.ending) { yield; t += W.dt; if (t > 4.3 + i) { t = 0; a.sign('zzz', { size: 0.09, life: 2.4, rise: 0.28 }); } } yield* wait(W, i * 0.5); a.still = false; a.undo(); yield* act(W, a, 'sleep_out', { fade: 0.1 }); yield* act(W, a, i % 2 ? 'yawn' : 'stretch'); }); } },
  muse_story: { n: 4, seconds: Infinity, still: true, cues: [[0, 'smile', 'read']], *run(M, ...who) { yield* audience(M, who, { near: 0.85, wide: 1.1, high: [0.75, 0.5], does: { nod: 2, idle2: 3, think: 0.8, peek: 1, giggle: 1, look_up: 2, yawn: 0.5, whisper: 0.6 }, signs: ['what', 'star', 'note'] }); } },
  muse_meal: { n: 3, seconds: Infinity, still: true, cues: [[0, 'yummy', 'chair_idle']], *run(M, ...who) { yield* audience(M, who, { near: 0.62, wide: 1.2, high: [0.95, 0.4], does: { look_up: 3, hop_big: 1.4, talk: 1, eat: 2, idle2: 2, clap: 0.8, sigh: 0.4 }, faces: 'sparkle', signs: ['heart', 'drop', 'bang'] }); } },
  muse_work: { n: 2, of: AIR, seconds: Infinity, still: true, cues: [[0, 'focus', 'work']], *run(M, ...who) {
    const { W } = M; yield* each(who, (a, i) => come(M, a, M.hand(i ? 0.42 : -0.42, 0.62 + 0.1 * i, -0.12 + 0.05 * i), M.at(i ? 0.1 : -0.1, 1.2))); yield* M.ready(); yield* each(who, function* (a) { a.eyes = null; while (!M.ending) { a.look = M.at(0, 1.4); yield* race((function* () { yield* perform(W, a, choice(W, a, { idle2: 4, nod: 2, think: 1.4, clap: 0.8, look_around: 1, doze: 0.5 })); yield* wait(W, 0.6); })(), until(W, () => M.ending, 30)); } a.undo(); a.look = null; yield* act(W, a, 'nod', { sign: 'note' }); }); } },
};
function* audience(M, who, { near, wide, high, does, faces, signs }) { // Muse のまわりに集まって、見上げて過ごす。cancel() まで
  const { W } = M; yield* each(who, function* (a, i) {
    const by = [...who].sort((b, c) => bearing(M, c) - bearing(M, b)), n = who.length, k = by.indexOf(a), cam = wrap(Math.atan2(W.camera.x, W.camera.z) - M.yaw), fan = n === 1 ? [0.75 * (cam > 0 ? -1 : 1)] : n === 2 ? [0.7, -0.7] : n === 3 ? [wide * 1.05, 0.6, -0.75] : [wide * 1.1, 0.55, -0.55, -wide * 1.1, -wide * 1.5], q = fan[k] ?? 0; let p;
    if (a.K.swims) { p = M.hand(Math.sign(q) * (0.56 + 0.12 * (i % 2)), high[0] + 0.12 * (i % 2), 0.02 + 0.1 * (i % 2)); for (let k = 0; k < 8 && W.nav.air(p.x, p.y, p.z) < 0.16; k++) p.y += 0.12; } else { let g = null; for (let r = near; r < near + 1 && !g; r += 0.1) { const c = M.at(Math.sin(q) * r, Math.cos(q) * r); if (W.nav.free(c.x, c.z)) g = { ...c, y: W.nav.height(c.x, c.z) }; } p = g ?? W.beside(M.pos, a, i, n); }
    yield* race(aside(M, a, p), until(W, () => M.ending, 70)); a.stop(); a.close = true; yield* face(W, a, M.pos, 1); a.eyes = looksAt(M); });
  yield* M.ready(); yield* each(who, function* (a, i) { yield* wait(W, i * 0.6); while (!M.ending) { yield* race((function* () { const w = choice(W, a, does); if (LONG[w]) yield* keep(W, a, w, 1.5 + W.rnd() * 2.5, w === 'idle2' && faces ? { face: faces } : {}); else yield* act(W, a, w, W.rnd() < 0.4 ? { sign: pick(W, signs) } : {}); yield* wait(W, 0.3 + W.rnd()); })(), until(W, () => M.ending, 30)); } a.undo(); yield* act(W, a, pick(W, ['clap', 'cheer', 'nod']), { sign: 'heart' }); });
}

// ════════════════════════════════════════════════════════════════ 7 create
/** 何匹ずつ暮らすか。1 匹目の名前は種類の名前、2 匹目からは crab2 のように番号がつく。 */
export const COUNTS = { hermit_crab: 2, crab: 2, starfish: 2, jellyfish: 2, fish: 4, seahorse: 2, garden_eel: 7 };
// チンアナゴの巣穴（group = ひとかたまり）。物が置かれていたら、近くの空いた砂へずらす
const HOLES = [[0.98, 4.08, 0], [1.26, 3.98, 0], [1.2, 4.29, 0], [4.36, -1.12, 1], [4.1, -1.34, 1], [-1.9, 3.2, 2], [-2.12, 3.42, 2]];

export { SCENES, WITH_MUSE };
export function createCreatures(T, scene, friends, opts = {}) {
  const { hero = null, room = null, layout = null, random = Math.random, counts = {}, scenes: maxScenes = 3, merged = true, signs: withSigns = true, holes = HOLES, quiet = 1 } = opts;
  const rnd = random, nav = opts.nav ?? readRoom(T, room), W = { T, nav, rnd, dt: 0, time: 0, agents: [], hero: null, action: '', camera: { x: 0.69, z: 0.72 }, signs: null, heroNode: hero ?? null, stages: [] };
  W.touch = createTouch(T, W);
  const root = new T.Group(); root.name = 'creatures'; scene.add(root);
  if (withSigns) W.signs = createSigns(T, root);

  // ---- 体をつくる
  const amounts = { ...COUNTS, ...counts }, actors = {}, owned = [];
  const look1 = oneLook(T), look2 = look1.clone(); look2.onBeforeCompile = look1.onBeforeCompile; look2.customProgramCacheKey = look1.customProgramCacheKey; look2.side = T.DoubleSide; look2.name = 'creature_face';
  for (const entry of friends) {
    const { name: kind, gltf, data } = entry;
    if (!KINDS[kind] || !amounts[kind]) continue;
    entry.looks = []; gltf.scene.traverse((o) => { if (o.isMesh) entry.looks.push(...[o.material].flat()); });      // the gull borrows some of them
    const clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c])), first = gltf.scene, one = merged && opts.oneLook !== false; if (one) joinFaces(T, first, look2); const parts = merged ? merge(T, first) : null, made = one ? oneSheet(T, parts, look1) : parts;
    const copies = Array.from({ length: amounts[kind] - 1 }, () => first.clone(true)); if (made) owned.push(...made.sheets);
    for (let i = 0; i < amounts[kind]; i++) {
      const tint = i ? TINTS[kind]?.[(i - 1) % TINTS[kind].length] : null, name = i ? `${kind}${i + 1}` : kind, look = tint && made ? recolour(T, made, tint) : made; if (look !== made) owned.push(...look.sheets);
      const body = createBody(T, { name, kind, data, clips, model: i ? copies[i - 1] : first, made: look, scale: KINDS[kind].scale * (tint?.[3] ?? 1), rnd });
      body.box = data.bbox_three; root.add(body.holder); W.agents.push(createAgent(T, W, body, { name, kind, index: W.agents.length })); actors[name] = body.holder;
    }
  }
  const by = Object.fromEntries(W.agents.map((a) => [a.name, a]));

  // ---- 部屋を 3 × 3 に分けた区画と、舞台にできる広い所
  const zones = (W.zones = []), stages = [];
  for (let k = 0; k < 9; k++) { const w = (nav.max[0] - nav.min[0]) / 3, d = (nav.max[1] - nav.min[1]) / 3, x0 = nav.min[0] + (k % 3) * w, z0 = nav.min[1] + ((k / 3) | 0) * d; zones.push({ id: k, c: P(x0 + w / 2, 0, z0 + d / 2), floor: [], air: nav.posts.filter((p) => p.ok && p.x >= x0 && p.x < x0 + w && p.z >= z0 && p.z < z0 + d), last: -99 }); }
  const zoneOf = (p) => clamp(Math.floor(((p.x - nav.min[0]) / (nav.max[0] - nav.min[0])) * 3), 0, 2) + 3 * clamp(Math.floor(((p.z - nav.min[1]) / (nav.max[1] - nav.min[1])) * 3), 0, 2);
  for (let i = 0; i < nav.dist.length; i++) { if (nav.region[i] !== nav.main || nav.low[i] || (i % nav.nx) % 4 || ((i / nav.nx) | 0) % 4) continue; const p = nav.spot(i), d = nav.dist[i]; if (d > 0.24) zones[zoneOf(p)].floor.push(p); if (d > 0.4) stages.push({ ...p, d, zone: zoneOf(p) }); }
  zones.forEach((z) => { if (z.floor.length < 12) z.floor.length = 0; });
  W.farSpot = (c, near, far) => { const l = stages.filter((s) => { const d = flat(s, c); return d > near && d < far && nav.free(s.x, s.z, 0.35); }); return l.length ? pick(W, l) : null; };
  W.farPost = (c, near, far) => { const l = nav.posts.filter((p) => { const d = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z); return p.ok && d > near && d < far && p.y < 1.9; }); return l.length ? pick(W, l) : null; };
  W.straight = (c, near, far) => { for (let k = 0; k < 40; k++) { const h = rnd() * TAU, d = lerp(far, near, k / 40), p = P(c.x + Math.sin(h) * d, c.y, c.z + Math.cos(h) * d); if (nav.free(p.x, p.z, 0.4) && nav.line(c, p, 0.42)) return p; } return null; };
  W.hides = (c, n) => { // 家具のそば（かくれる所）
    const out = []; for (let k = 0; k < 400 && out.length < n; k++) { const s = pick(W, zones[pick(W, [zoneOf(c), pick(W, [0, 1, 2, 3, 4, 5, 6, 7, 8])])].floor) ?? c, d = flat(s, c); if (d < 1 || d > 3 || Math.abs(s.y - c.y) > 0.1 || nav.dist[nav.cell(s.x, s.z)] > 0.33 || out.some((o) => flat(o, s) < 1)) continue; out.push(s); } return out; };
  W.beside = (p, a, i, n) => { // p のまわりの、立てる（浮かべる）場所
    if (a.K.swims) { for (let k = 0; k < 60; k++) { const h = (i / n) * TAU + k * 0.7, r = 0.5 + k * 0.012, q = P(p.x + Math.sin(h) * r, p.y + 0.42 + 0.1 * (i % 2), p.z + Math.cos(h) * r); if (nav.air(q.x, q.y, q.z) > 0.17) return q; } return P(p.x, p.y + 0.9, p.z); }
    let best = null, m = 1e9; for (const z of zones) for (const s of z.floor) { let v = Math.abs(flat(s, p) - 0.6) + Math.abs(s.y - (p.y - 0.5)) * 0.5; for (const b of W.agents) if (b !== a && !b.K.swims) v += Math.max(0, 0.42 - flat(s, b.goal ?? b.pos)) * 6; v -= 0.12 * (s.x + s.z) * 0.1; if (v < m) { m = v; best = s; } } return best ?? p; };

  // ---- 立ち寄る所（部屋の配置表と、部品の名前から）
  const places = []; {
    const node = (re) => { const l = []; room?.traverse((o) => { if (re.test(o.name) && !(o.parent && re.test(o.parent.name))) l.push(o); }); return l; }, box = new T.Box3(), mid = new T.Vector3();
    const add = (what, kinds, at, look, does, w = 1) => { const p = kinds.some((k) => KINDS[k].swims) ? at : nav.nearest(at.x, at.z, 0.18, at.y); if (!p || (kinds.some((k) => KINDS[k].swims) && nav.air(p.x, p.y, p.z) < 0.16)) return; places.push({ what, kinds, at: p, look, does, w, zone: zoneOf(p) }); };
    const around = (re, fn) => { for (const o of node(re)) { box.setFromObject(o); box.getCenter(mid); fn(box, mid, o); } };
    around(/^aquarium[.\d_]*$/, (b, c) => { for (const x of [-0.55, 0, 0.55]) for (const y of [1.15, 1.45]) add('水槽', ['fish', 'seahorse', 'jellyfish'], P(c.x + x, y, b.max.z + 0.24), P(c.x + x * 0.8, y, c.z), { look_around: 2, wave: 2, idle2: 2, giggle: 1, dance_a: 1 }, 1.2); for (const x of [-0.5, 0.3]) add('水槽の下', FLOOR, P(c.x + x, 0, b.max.z + 0.3), P(c.x + x, 1.2, c.z), { look_up: 3, wave: 1, hop_big: 1, think: 1 }); });
    around(/^room_window[.\d_]*$/, (b, c) => { for (const x of [-0.9, 0, 0.9]) add('窓', ['jellyfish', 'fish', 'seahorse'], P(c.x + x, 1.7, nav.min[1] + 0.85), P(c.x + x, 1.7, nav.min[1] - 2), { idle2: 3, look_around: 1, yawn: 1, sigh: 1, dance_a: 0.6 }); add('窓の下', FLOOR, P(c.x - 0.9, 0, nav.min[1] + 0.75), P(c.x, 1.8, nav.min[1] - 2), { look_up: 3, sunbathe: 0, idle2: 2, yawn: 1, wave: 1 }); });
    around(/^plant2?[.\d_]*$/, (b, c) => { for (const q of [0.6, 2.6, 4.4]) { add('葉っぱ', ['seahorse'], P(c.x + Math.sin(q) * 0.62, b.min.y + 0.62, c.z + Math.cos(q) * 0.62), c.clone(), { tail_hold: 5, idle2: 1, doze: 1 }, 2); add('葉っぱ', ['fish'], P(c.x + Math.sin(q + 0.8) * 0.7, b.min.y + 0.8, c.z + Math.cos(q + 0.8) * 0.7), c.clone(), { eat: 4, look_around: 1 }, 1); add('葉っぱのかげ', FLOOR, P(c.x + Math.sin(q) * 0.7, b.min.y, c.z + Math.cos(q) * 0.7), c.clone(), { eat: 2, doze: 2, look_up: 1, yawn: 1 }); } });
    around(/^(jelly_lamp|lantern)[.\d_]*$/, (b, c) => { add('あかり', ['jellyfish', 'seahorse', 'fish'], P(c.x + 0.35, clamp(b.max.y + 0.3, 0.6, 1.9), c.z + 0.35), c.clone(), { idle2: 3, dance_b: 1, giggle: 1, doze: 1 }); add('あかりのそば', FLOOR, P(c.x + 0.35, b.min.y, c.z + 0.4), c.clone(), { doze: 2, yawn: 1, idle2: 2, tap_it: 1 }); });
    around(/^(rug)[.\d_]*$/, (b, c) => { for (const q of [0.5, 2.1, 3.7, 5.3]) add('ラグ', FLOOR, P(c.x + Math.sin(q) * 0.9, 0, c.z + Math.cos(q) * 0.9), P(c.x + Math.sin(q) * 3, 0, c.z + Math.cos(q) * 3), { dance_a: 2, hop_big: 2, stretch: 1, talk: 1, yawn: 1 }, 0.8); });
    around(/^(sofa|bed|kitchen|desk|bookshelf|dining|side_table)[.\d_]*$/, (b, c, o) => { const top = b.max.y; add(o.name, ['jellyfish', 'fish', 'seahorse'], P(c.x + 0.2, clamp(top + 0.35, 0.7, 2.1), c.z + 0.2), P(c.x, top, c.z), { idle2: 2, look_around: 2, spin: 1, eat: 0.8, twirl: 1 }, 0.8); for (const [dx, dz] of [[0, 1], [1, 0]]) add(o.name, FLOOR, P(dx ? b.max.x + 0.3 : c.x, b.min.y, dz ? b.max.z + 0.3 : c.z), c.clone(), { look_around: 1, look_up: 2, tap_it: 1, think: 1, sneeze: 0.6 }, 0.7); });
  }
  W.poi = (a) => { const l = places.filter((p) => p.kinds.includes(a.kind) && !W.agents.some((b) => b !== a && (flat(b.pos, p.at) < 0.5 || (b.goal && b.moving && flat(b.goal, p.at) < 0.5)))); if (!l.length) return null; let best = null, m = -1; for (const p of l) { const seen = Math.min(150, W.time - (p.last ?? -150)) / 150, v = p.w * (0.3 + rnd()) * (0.2 + seen) * (p.zone === a.zone ? 0.6 : 1); if (v > m) { m = v; best = p; } } best.last = W.time; return best; };

  // ---- はじめの場所：区画に散らす
  {
    const eels = W.agents.filter((a) => a.K.fixed); let used = [];
    eels.forEach((a, i) => { const want = holes[i % holes.length], p = nav.nearest(want[0], want[1], 0.17) ?? P(want[0], 0, want[1]); let q = p; for (let k = 0; k < 40 && used.some((u) => flat(u, q) < 0.27); k++) q = nav.nearest(p.x + Math.sin(k * 2.4) * 0.09 * Math.sqrt(k) * 2, p.z + Math.cos(k * 2.4) * 0.09 * Math.sqrt(k) * 2, 0.17) ?? q; used.push(q); a.group = want[2]; a.place(q, Math.atan2(0.69, 0.72) + (rnd() - 0.5) * 0.8); });
    for (const a of W.agents) if (!a.K.fixed) { a.pos = P(99, 0, 99); a.zone = -1; }
    for (const a of W.agents) if (!a.K.fixed) { const p = nextPlace(W, a); a.goal = null; a.heading = -1; if (a.K.swims) p.y = clamp(p.y, ...a.K.y); a.place(p, rnd() * TAU); a.zone = zoneOf(p); }
    const fish = W.agents.filter((a) => a.kind === 'fish'); fish.slice(1).forEach((f, i) => { if (i < 2) f.follow = fish[0]; });
    // 巣穴は歩く者のじゃま物
    for (const a of eels) { const R = 0.17; for (let i = 0; i < nav.dist.length; i++) { const x = nav.min[0] + ((i % nav.nx) + 0.5) * CELL, z = nav.min[1] + (((i / nav.nx) | 0) + 0.5) * CELL, d = Math.hypot(x - a.pos.x, z - a.pos.z); if (d < 0.6) nav.dist[i] = Math.min(nav.dist[i], Math.max(0, d - 0.12)); } }
  }
  W.gazeOf = (a) => { let best = null, m = 1.7; for (const b of [...W.agents, W.hero && { pos: W.hero, hero: true }]) { if (!b || b === a || b.K?.fixed) continue; const d = flat(a.pos, b.pos) - (b.hero ? 0.5 : 0) - (b.moving ? 0.25 : 0); if (d < m) { m = d; best = b; } } return best ? best.pos : { yaw: Math.atan2(W.camera.x, W.camera.z) + 0.5 * Math.sin(W.time * 0.23 + a.index) }; };
  W.night = (a) => W.action === 'sleep' && W.time > (a.awakeUntil ?? 0) && W.time - W.since > 4 + a.index * 1.7 && a.index % 4 !== 3;
  W.beat = function* () { yield* until(W, () => W.time % 2 < W.dt + 1e-3, 2.1); }; // 踊りの頭をそろえる

  // ---- 場面の進行
  const running = [], lastRun = {}; let next = 4 + rnd() * 4, lastFloor = null;
  const free = (a) => !a.scene && !a.hold && !a.leaping && W.time > (a.restUntil ?? 0) && !(W.night(a) || a.act?.clip === 'sleep');
  function stageFor(def, who, at) {
    const S = { W, who, close: true, props: [], c: at ?? null, def };
    const cam = W.camera, f = { x: cam.x, z: cam.z }, l = Math.hypot(f.x, f.z) || 1; f.x /= l; f.z /= l; const r = { x: f.z, z: -f.x };
    if (!S.c) {
      const m = P(who.reduce((s, a) => s + a.pos.x, 0) / who.length, who.reduce((s, a) => s + a.pos.y, 0) / who.length, who.reduce((s, a) => s + a.pos.z, 0) / who.length); let best = -1e9;
      const list = def.air ? nav.posts.filter((p) => p.ok && p.y > 0.75 && p.y < 1.75) : stages;
      for (const p of list) {
        const room1 = def.air ? nav.air(p.x, p.y, p.z) : p.d; if (room1 < Math.min(def.r, def.air ? 0.45 : 9)) continue; if (def.high && (nav.air(p.x, 0.9, p.z) < 0.32 || nav.air(p.x, 0.5, p.z) < 0.3)) continue;
        let v = -flat(p, m) * 0.5 + Math.min(1, (W.time - zones[zoneOf(p)].last) / 90) * 1.8 + rnd() * 0.7 + Math.min(room1, 0.9) * 0.6;
        for (const o of running) if (o.S.c) v -= Math.max(0, 1.9 - flat(o.S.c, p)) * 4; if (W.hero) v -= Math.max(0, def.r + 0.62 - flat(W.hero, p)) * 7;
        for (const b of W.agents) if (!who.includes(b) && !b.moving) v -= Math.max(0, def.r + 0.2 - flat(b.pos, p)) * (b.K.fixed ? 9 : 1.6);
        if (v > best) { best = v; S.c = P(p.x, p.y, p.z); }
      }
      if (!S.c || best < -3.5) return null;
    }
    S.at = (x, z) => { const X = S.c.x + r.x * x + f.x * z, Z = S.c.z + r.z * x + f.z * z; return P(X, S.c.y, Z); };
    S.axis = new T.Vector3(-f.x, 0, -f.z); S.across = new T.Vector3(r.x, 0, r.z);
    S.ring = (u, R, y = 0) => P(S.c.x + Math.sin(u * TAU) * R, S.c.y + y, S.c.z + Math.cos(u * TAU) * R);
    S.put = (a, x, z) => { const p = S.at(x, z); a.pos.x = p.x; a.pos.z = p.z; a.pos.y = nav.height(p.x, p.z, a.pos.y); };
    S.beside = (b, a, more = 0.05) => { const d = b.front * 0.6 + a.front + more + 0.05, h = heading(b.pos, a.pos); let p = null; for (const q of [0, 0.4, -0.4, 0.9, -0.9, 1.6, -1.6, 2.4]) { p = P(b.pos.x + Math.sin(h + q) * d, b.pos.y, b.pos.z + Math.cos(h + q) * d); if (nav.clear(p.x, p.z) > 0.13) return p; } return p; };
    /** 先に着いた者は、ただ立っていないで、手をふったり、のびをしたりして待つ */
    const linger = function* (a, ready, home) {
      while (!ready()) { yield* wait(W, 0.5 + rnd() * 0.9); if (ready()) break; const late = who.find((b) => b !== a && b.moving); if (late && rnd() < 0.7) { a.eyes = late.pos; if (!a.K.fixed) yield* face(W, a, late.pos, 0.8); } const c = pick(W, a.K.swims ? ['wave', 'look_around', 'idle2', 'spin', 'nod', 'giggle'] : ['wave', 'look_around', 'hop', 'nod', 'point', 'stretch', 'idle2', 'hop_big']); if (LONG[c]) yield* keep(W, a, c, 1.5); else yield* act(W, a, c); }
      if (home && !a.K.fixed) yield* face(W, a, home, 1.2); a.eyes = home?.pos ?? null; };
    S.linger = linger;
    /** みんな決めた場所へ。[だれ, 場所, 向く先] */
    S.come = function* (...list) {
      let here = 0; const n = list.filter(Boolean).length; S.close = false;
      yield* all(...list.map((l) => l && (function* () { const [a, p, look] = l, to = () => (typeof look === 'function' ? look() : look?.pos ?? look);
        yield* go(W, a, p, { limit: 28, fast: Math.hypot(a.pos.x - p.x, a.pos.z - p.z) > 0.7 }); if (!a.K.swims && flat(a.pos, p) > 0.1) { a.go(p, { plan: false, side: 0 }); yield* until(W, () => a.arrived, 2.5); } a.stop();
        if (look) yield* face(W, a, to, 1.4); a.eyes = look?.pos ?? null; here++; yield* linger(a, () => here >= n, look ? to : null); })()));
      S.close = true; S.gathered = true; const drift = list.filter((l) => l && l[0].K.swims && flat(l[0].pos, l[1]) > 0.12); if (drift.length) yield* all(...drift.map((l) => go(W, l[0], l[1], { limit: 4 })));
      const lost = list.find((l) => l && (flat(l[0].pos, l[1]) > 0.45 || (l[0].K.swims && Math.abs(l[0].pos.y - l[1].y) > 0.4))); if (lost) { S.failed = true; if (opts.debug) console.log('lost', def.run.name, lost[0].name, lost[0].pos, lost[1], 'arrived', lost[0].arrived); } };
    S.gather = (...list) => S.come(...list.map(([a, x, z, look, y]) => { const p = S.at(x, z); if (a.K.swims) p.y = S.c.y + (def.air ? 0 : y ?? 0.4); return [a, p, look]; })); // 床の座標で
    S.touching = function* (A, B) { A.cheat = B.cheat = 1.1; const d = touch(A, B, 0.0) / 2 - 0.01, m = P((A.pos.x + B.pos.x) / 2, 0, (A.pos.z + B.pos.z) / 2), h = heading(A.pos, B.pos), a0 = { ...A.pos }, b0 = { ...B.pos }, a1 = P(m.x - Math.sin(h) * d, 0, m.z - Math.cos(h) * d), b1 = P(m.x + Math.sin(h) * d, 0, m.z + Math.cos(h) * d); const st = A.body.info.walk; if (A.body.has('walk')) A.do('walk', { speed: 1.4 }); if (B.body.has('walk')) B.do('walk', { speed: 1.4 }); for (let t = 0; t < 0.45; ) { yield; t += W.dt; const u = smooth(t / 0.45); A.pos.x = lerp(a0.x, a1.x, u); A.pos.z = lerp(a0.z, a1.z, u); B.pos.x = lerp(b0.x, b1.x, u); B.pos.z = lerp(b0.z, b1.z, u); } A.undo(); B.undo(); };
    S.comfort = function* (C, A, B) { C.ignore = null; yield* go(W, C, S.at(0, 0.34), { limit: 12, side: 0 }); yield* face(W, C, S.c); C.eyes = A.pos; yield* act(W, C, 'shake_head'); C.eyes = B.pos; yield* act(W, C, 'point'); A.do('sulk', { face: 'troubled' }); B.do('sulk', { face: 'troubled' }); yield* act(W, C, 'bow', { face: 'smile' }); };
    S.prop = (name, size) => { const m = W.signs?.mesh(name) ?? new T.Object3D(); m.scale.setScalar(size); root.add(m); S.props.push(m); m.castShadow = true; return m; };
    const jobs = (S.jobs = []); S.grow = (m, to) => jobs.push(function* () { for (let t = 0; t < 0.4; ) { yield; t += W.dt; m.scale.setScalar(to * smooth(t / 0.4)); } }()); S.shrink = (m) => jobs.push(function* () { const s = m.scale.x; for (let t = 0; t < 0.5; ) { yield; t += W.dt; m.scale.setScalar(Math.max(1e-3, s * (1 - smooth(t / 0.5)))); } m.removeFromParent(); }());
    S.puff = (p, size = 0.12) => { const q = P(p.x, p.y ?? 0, p.z); for (let k = 0; k < 4; k++) W.signs?.show('puff', () => P(q.x + Math.sin(k * 1.57) * 0.05, q.y + 0.03, q.z + Math.cos(k * 1.57) * 0.05), { size: size * (0.4 + rnd() * 0.3), life: 0.6, rise: 0.05, drift: P(Math.sin(k * 1.57) * size * 1.2, 0, Math.cos(k * 1.57) * size * 1.2) }); };
    S.land = function* (a) { // 持ち上がっていた者を、ふわっと床へ（足場のない所なら近くの床へ）
      const g = nav.free(a.pos.x, a.pos.z, 0.14) ? P(a.pos.x, nav.height(a.pos.x, a.pos.z), a.pos.z) : nav.nearest(a.pos.x, a.pos.z, 0.17) ?? P(a.pos.x, 0, a.pos.z), f = { ...a.pos }, sec = 0.15 + Math.hypot(g.x - f.x, g.y - f.y, g.z - f.z) / 0.7; let t = 0;
      a.hold = (q, dt) => { t += dt; const u = smooth(t / sec); q.pos.x = lerp(f.x, g.x, u); q.pos.y = lerp(f.y, g.y, u); q.pos.z = lerp(f.z, g.z, u); q.tilt.x = damp(q.tilt.x, 0, 6, dt); q.tilt.z = damp(q.tilt.z, 0, 6, dt); }; yield* wait(W, sec + 0.03); a.hold = null; a.pos.y = g.y; };
    S.note = () => who.forEach((a, i) => a.sign('note', { delay: i * 0.4 }));
    return S;
  }
  function castFor(def, given) { // 出る者を選ぶ
    const { cast } = def, L = (v) => (Array.isArray(v) ? v : [v]);
    if (given?.length) { const g = given.map((n) => (typeof n === 'string' ? by[n] ?? W.agents.find((a) => a.kind === n && !a.scene) : n)).filter(Boolean); if (g.length >= cast.n) return g; }
    const pool = W.agents.filter((a) => free(a) || given?.includes?.(a.name)); const n = cast.n + (cast.max ? Math.floor(rnd() * (cast.max - cast.n + 1)) : cast.extra && rnd() < 0.5 ? 1 : 0);
    if (cast.eels) { const g = {}; for (const e of pool.filter((a) => a.K.fixed)) (g[e.group] ??= []).push(e); const groups = Object.values(g).filter((l) => l.length >= 2); if (!groups.length) return null; const eels = pick(W, groups); if (cast.eels === 'only') return eels; const c = pool.filter((a) => !a.K.fixed && a.kind !== 'jellyfish').sort((a, b) => flat(a.pos, eels[0].pos) - flat(b.pos, eels[0].pos)).slice(0, 3); return c.length ? [pick(W, c), ...eels] : null; }
    const kinds = cast.any ? [...FLOOR, 'seahorse', 'fish'] : cast.of ?? FLOOR, rest = pool.filter((a) => kinds.includes(a.kind)); let first = null;
    if (cast.lead) { const l = pool.filter((a) => L(cast.lead).includes(a.kind)); if (!l.length) return null; first = pick(W, l); } else { if (!rest.length) return null; rest.sort((a, b) => (a.lastScene ?? -99) - (b.lastScene ?? -99)); first = rest[Math.floor(rnd() ** 2 * rest.length)]; }
    const near = rest.filter((a) => a !== first && flat(a.pos, first.pos) < 4.2).sort((a, b) => flat(a.pos, first.pos) + (W.time - (a.lastScene ?? -200) < 40 ? 1.5 : 0) - flat(b.pos, first.pos) - (W.time - (b.lastScene ?? -200) < 40 ? 1.5 : 0)).slice(0, n + 1); const l = [first]; while (l.length < n && near.length) l.push(near.splice(Math.floor(rnd() ** 1.6 * near.length), 1)[0]); return l.length >= cast.n ? l : null;
  }
  const take = (a, S) => { a.script?.return(); a.script = null; a.scene = S; a.stop(); if (a.act?.clip !== 'sleep') a.undo(); a.eyes = null; a.look = null; a.hold = null; a.lift = 0; a.still = false; a.close = false; a.ignore = null; a.heading = -1; a.mark = null; a.cheat = a.kind === 'starfish' ? 0.95 : 0.62; };
  const release = (a, S) => { if (a.scene !== S) return; a.scene = null; a.settle(); a.hold = null; a.look = null; a.eyes = null; a.close = false; a.ignore = null; a.still = false; a.show = null; a.mark = null; a.lift = 0; a.wantTilt = 0; if (!a.K.swims && !a.K.fixed) { if (Math.abs(a.pos.y - nav.height(a.pos.x, a.pos.z)) > 0.06) a.drop = true; } a.stop(); a.undo(); a.lastScene = W.time; a.restUntil = W.time + 7 + rnd() * 9; };
  function begin(name, def, S, gen) {
    const h = { name, S, gen, t: 0, done: false, names: S.who.map((a) => a.name) }; for (const a of S.who) take(a, S);
    running.push(h); lastRun[name] = W.time; if (S.c) zones[zoneOf(S.c)].last = W.time; return h;
  }
  const finish = (h) => { h.done = true; for (const m of h.S.props) m.removeFromParent(); for (const a of h.S.who) release(a, h.S); const i = running.indexOf(h); if (i >= 0) running.splice(i, 1); };
  function play(name, { who, at } = {}) { const def = SCENES[name]; if (!def) return null; const cast = castFor(def, who); if (!cast) return null; const S = stageFor(def, cast, at ? P(at.x, at.y ?? nav.height(at.x, at.z) + (def.air ? 1.05 : 0), at.z) : def.cast.eels ? cast[cast.length - 1].pos : null); if (!S) return null; return begin(name, def, S, def.run(S, ...cast)); }
  function direct() { // ときどき場面をはじめる。同じものは間をあける
    if (W.time < next) return; const own = running.filter((h) => !h.muse).length; if (own >= maxScenes) { next = W.time + 2; return; }
    const l = Object.entries(SCENES).filter(([n, d]) => d.w && W.time - (lastRun[n] ?? -999) > d.gap && !running.some((h) => h.name === n)).map(([n, d]) => [n, d.w * (0.35 + Math.min(1.6, (W.time - (lastRun[n] ?? -400)) / 250))]);
    for (let k = 0; k < 5 && l.length; k++) { const sum = l.reduce((s, [, w]) => s + w, 0); let r = rnd() * sum, i = 0; while (i < l.length - 1 && (r -= l[i][1]) > 0) i++; if (play(l.splice(i, 1)[0][0])) break; }
    next = W.time + (3 + rnd() * 6) * quiet;
  }
  let lastHello = 0;
  function meetings() { // すれちがったら、あいさつ
    if (W.time - lastHello < 9 || rnd() > 0.02) return;
    for (const a of W.agents) for (const b of W.agents) if (a.index < b.index && a.K.swims === b.K.swims && !a.K.fixed && !b.K.fixed && free(a) && free(b) && a.moving && Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z) < 0.75 && W.time - (a.met?.[b.name] ?? -99) > 70) { (a.met ??= {})[b.name] = W.time; lastHello = W.time; const S = stageFor(SCENES.hello, [a, b], P((a.pos.x + b.pos.x) / 2, a.pos.y, (a.pos.z + b.pos.z) / 2)); begin('hello', SCENES.hello, S, SCENES.hello.run(S, a, b)); return; }
  }

  // ---- Muse との場面
  function meet(name, who, { at = null, auto = false } = {}) {
    const def = WITH_MUSE[name]; if (!def) return null; const list = who === undefined || who === null ? [] : Array.isArray(who) ? who : [who], kinds = def.of ?? [...FLOOR, ...AIR], H = at ?? W.hero ?? P(1, 0, 2);
    let cast = list.map((n) => by[n] && !by[n].scene ? by[n] : W.agents.find((a) => a.kind === n && !a.scene)).filter((a) => a && !a.K.fixed); const want = typeof opts.guests === 'number' ? opts.guests : def.n;
    if (!list.length) { const near = W.agents.filter((a) => kinds.includes(a.kind) && !a.scene && !a.hold && !a.leaping).sort((a, b) => flat(a.pos, H) + (W.time - (a.metMuse ?? -200) < 60 ? 2.5 : 0) - flat(b.pos, H) - (W.time - (b.metMuse ?? -200) < 60 ? 2.5 : 0)); cast = near.slice(0, want + 2); while (cast.length > Math.max(1, def.n > 1 ? Math.max(def.of && def.n === 2 ? 2 : 1, want - Math.floor(rnd() * 2)) : 1)) cast.splice(Math.floor(rnd() * cast.length), 1); }
    if (!cast.length || (name === 'muse_mediate' && cast.length < 2)) return null;
    let pos, yaw; if (at) { pos = P(at.x, at.y ?? nav.height(at.x, at.z), at.z); yaw = at.yaw ?? hero?.rotation.y ?? 0; }
    else { // Muse に来てもらう場所：近くて広い所。カメラに顔が見える向き
      const m = W.hero ? P((cast[0].pos.x + 2 * W.hero.x) / 3, 0, (cast[0].pos.z + 2 * W.hero.z) / 3) : cast[0].pos; let best = -1e9; for (const s of stages) { if (s.d < (def.clear ?? 0.62)) continue; let v = -flat(s, m) - Math.abs(s.y - (W.hero?.y ?? 0)) * 6; for (const h of running) if (h.S.c) v -= Math.max(0, 1.8 - flat(h.S.c, s)) * 4; if (v > best) { best = v; pos = P(s.x, s.y, s.z); } } pos ??= P(H.x, H.y, H.z); yaw = Math.atan2(W.camera.x, W.camera.z) + (def.n === 1 ? (rnd() < 0.5 ? -1 : 1) * (0.85 + rnd() * 0.3) : (rnd() - 0.5) * 0.7); } // ふたりだけの場面は、両方の顔が見えるよう横向きに
    const c = Math.cos(yaw), s = Math.sin(yaw), M = { W, def, isMuse: true, who: cast, close: true, props: [], c: pos, pos, yaw, t: 0, ending: false, go: auto };
    M.at = (x, z) => { const X = pos.x + c * x + s * z, Z = pos.z - s * x + c * z; return P(X, nav.height(X, Z, Math.min(pos.y, 0.42)), Z); }; M.hand = (x, y, z) => { const p = M.at(x, z); p.y = pos.y + y; return p; };
    M.ready = function* () { M.isReady = true; while (!M.go) yield; M.t = 0; M.started = true; };
    const h = begin(name, def, M, def.run(M, ...cast)); h.muse = true; for (const a of cast) a.metMuse = W.time;
    const swims = cast[0].K.swims, cues = def.cues.map((q) => (q[2] === 'pet_low' && swims ? [q[0], q[1], 'pet_mid'] : q));
    return { name, names: h.names, spot: { x: pos.x, y: pos.y, z: pos.z, yaw }, cues, duration: def.seconds, hit: def.hit, get ready() { return !!M.isReady; }, get t() { return M.started ? M.t : 0; }, get done() { return h.done; }, get lookAt() { return M.lookAt ?? null; }, start() { M.go = true; }, cancel(now = false) { M.ending = true; M.go = true; if (now || Number.isFinite(def.seconds)) { h.gen.return(); finish(h); } } };
  }

  // ---- 毎フレーム
  let told = 0; const safe = (f) => { try { return f(); } catch (e) { if (told++ < 5) console.error('creatures:', e); return true; } }; // 1 つの場面でこけても、部屋は止めない
  const cam = new T.Vector3();
  function step(dt) {
    W.dt = dt; W.time += dt; if (hero) { hero.getWorldPosition(cam); W.hero = { x: cam.x, y: cam.y, z: cam.z }; }
    const q = W.signs && cam.set(0, 0, 1).applyQuaternion(W.signs.view); if (q && Math.hypot(q.x, q.z) > 0.2) { const l = Math.hypot(q.x, q.z); W.camera.x = damp(W.camera.x, q.x / l, 1, dt); W.camera.z = damp(W.camera.z, q.z / l, 1, dt); }
    for (const a of W.agents) { const z = zoneOf(a.pos); a.zone = z; (a.seen ??= {})[z] = W.time; }
    direct(); meetings();
    W.stages.length = 0; for (const h of running) if (h.S.c && (h.S.gathered || h.S.started)) W.stages.push({ S: h.S, x: h.S.c.x, y: h.S.c.y + (h.S.def.air ? 0 : 0.35), z: h.S.c.z, r: h.muse ? 0.62 : h.S.def.r || 0.3, air: !!h.S.def.air, muse: !!h.muse });
    mailer?.stages(W.stages); W.flyer = mailer?.flyer ?? null;
    for (const o of W.stages) for (const a of W.agents) if (!o.flat && !a.scene && !a.K.fixed && !a.leaping && !a.order && !a.hold && a.body.clip !== 'sleep' && !o.air && a.seenStage !== o.S && Math.hypot(a.pos.x - o.x, a.K.swims ? (a.pos.y - o.y) * 0.8 : 0, a.pos.z - o.z) < o.r + a.K.r * 0.4) { // 場面のまん中にいる者は、ゆずる
      a.seenStage = o.S; order(a, function* (W1, q) { let to = null, m = 1e9; const h0 = heading(o, q.pos); for (let k = 0; k < 16; k++) { const g = h0 + (k % 2 ? 1 : -1) * k * 0.2, R = o.r + q.K.r + 0.3, p = P(o.x + Math.sin(g) * R, q.pos.y, o.z + Math.cos(g) * R); if ((q.K.swims ? nav.air(p.x, p.y, p.z) > 0.15 : nav.free(p.x, p.z)) && k < m) { m = k; to = p; } } if (to) yield* go(W1, q, to, { limit: 6 }); yield* face(W1, q, o); yield* act(W1, q, pick(W1, ['look_around', 'nod', 'giggle', 'clap'])); });
    }
    for (const h of [...running]) { h.t += dt; if (h.muse && h.S.started) h.S.t += dt; for (let i = h.S.jobs?.length - 1; i >= 0; i--) if (h.S.jobs[i].next().done) h.S.jobs.splice(i, 1); if (h.S.failed || safe(() => h.gen.next().done)) { if (h.S.failed) h.gen.return(); finish(h); } }
    if (W.hero) for (const a of W.agents) if (!a.scene && !a.K.swims && !a.K.fixed && !a.leaping && !a.order && a.body.clip !== 'sleep' && flat(a.pos, W.hero) < a.K.r + 0.27) { // Muse が来たら、どいてあげる
      const h = W.hero; order(a, function* (W1, q) { let to = null, m = 1e9; for (let k = 0; k < 16; k++) { const g = heading(h, q.pos) + (k % 2 ? 1 : -1) * k * 0.2, p = P(h.x + Math.sin(g) * 0.85, 0, h.z + Math.cos(g) * 0.85); if (nav.free(p.x, p.z) && k < m) { m = k; to = p; } } if (to) { q.ignore = 'hero'; yield* go(W1, q, to, { fast: true, ignore: 'hero', limit: 5 }); q.ignore = null; } yield* face(W1, q, h); yield* act(W1, q, pick(W1, ['wave', 'look_up', 'nod', 'hop'])); });
    }
    for (const a of W.agents) {
      if (!a.scene) { if (a.drop) { const y = nav.height(a.pos.x, a.pos.z); a.pos.y = Math.max(y, a.pos.y - 0.9 * dt); if (a.pos.y <= y + 1e-3) a.drop = false; } a.script ??= (a.order ?? solo)(W, a); if (safe(() => a.script.next().done)) { a.script = null; a.order = null; } }
      a.update(dt);
    }
    W.touch.solve(dt); mailer?.update(dt); W.signs?.update(dt);
  }
  const order = (a, fn) => { if (a.scene || a.hold || a.leaping) return false; a.script?.return(); a.script = null; a.stop(); a.undo(); a.eyes = a.look = null; a.order = fn; return true; };
  let mailer = null, made = null; const post = () => { if (!mailer) { mailer = createMail(T, W, root, friends, { order, free, heroYaw: () => hero.getWorldQuaternion(q0).x * 0 + Math.atan2(2 * (q0.w * q0.y + q0.x * q0.z), 1 - 2 * (q0.x * q0.x + q0.y * q0.y)) }); mailer.onMake = made; } return mailer; }, q0 = new T.Quaternion();
  const api = {
    actors, all: W.agents.map((a) => a.body.holder), names: W.agents.map((a) => a.name), nav, scenes: Object.keys(SCENES), museScenes: Object.keys(WITH_MUSE), settings: { get quiet() { return quiet; } },
    update(dt, t, ctx = {}) { const act1 = ctx.action ?? ''; if (act1 !== W.action) { W.action = act1; W.since = W.time; } const n = Math.max(1, Math.ceil(dt / 0.034)); for (let i = 0; i < n; i++) step(dt / n); },
    play, meet, busy: (n) => !!by[n]?.scene, running: () => running.map((h) => ({ name: h.name, names: h.names, t: h.t, at: h.S.c })),
    /** びっくりさせる */
    startle(p, r = 1.6) { for (const a of W.agents) { const d = flat(a.pos, p); if (d < r) order(a, function* (W1, q) { yield* wait(W1, d * 0.25); q.sign('bang'); if (q.K.fixed) { yield* act(W1, q, 'dip'); yield* keep(W1, q, 'hidden', 1.5, { fade: 0.05 }); yield* act(W1, q, 'peep', { fade: 0.05 }); yield* act(W1, q, 'pop_up', { fade: 0.05 }); } else { yield* act(W1, q, 'startle'); if (q.kind === 'hermit_crab') yield* perform(W1, q, 'hide'); else yield* face(W1, q, p); } }); } },
    /** 集まる（ごはんのとき など） */
    gather(p, { n = 4, radius = 0.8, seconds = 8 } = {}) { const l = W.agents.filter((a) => !a.K.fixed && !a.scene).sort((a, b) => flat(a.pos, p) - flat(b.pos, p)).slice(0, n); l.forEach((a, i) => order(a, function* (W1, q) { const to = W1.beside(P(p.x, (p.y ?? 0.5), p.z), q, i, l.length); yield* go(W1, q, to, { fast: true, near: q.K.swims ? 0 : 0.02, limit: 20 }); yield* face(W1, q, p); q.eyes = p; for (let t0 = W1.time; W1.time - t0 < seconds; ) yield* perform(W1, q, choice(W1, q, { look_up: 2, hop_big: 1, talk: 1, idle2: 2, wave: 1 })); q.eyes = null; })); return l.map((a) => a.name); },
    /** よぶボタン：みんな Muse のほうを見て手をふる */
    call() { const h = W.hero ?? P(1, 0.5, 2); for (const a of W.agents) order(a, function* (W1, q) { yield* wait(W1, W1.rnd() * 0.8); q.sign(W1.rnd() < 0.5 ? 'note' : 'heart'); if (!q.K.fixed) yield* face(W1, q, h, 1.2); yield* act(W1, q, pick(W1, ['wave', 'hop_big', 'cheer'])); }); },
    /** 1 匹をタップ */
    tap(n) { const a = by[n]; if (a) order(a, function* (W1, q) { q.look = { yaw: Math.atan2(W1.camera.x, W1.camera.z) }; yield* wait(W1, 0.3); q.look = null; yield* act(W1, q, pick(W1, ['giggle', 'wave', 'cheer', 'hop_big', 'startle', 'laugh', ...(q.kind === 'starfish' ? ['star_pose', 'spin'] : q.kind === 'crab' ? ['flex', 'snip'] : q.kind === 'fish' ? ['loop', 'puff_up'] : q.kind === 'jellyfish' ? ['puff', 'twirl'] : [])]), { sign: pick(W1, ['heart', 'note', 'star']) }); }); return !!a; },
    /** 画面のどの 1 匹をさしたか（三角形ではなく、ひと回り大きい球で見る） */
    pick(ray, slack = 1.25) { let best = null, m = Infinity; const c = new T.Vector3(), q = new T.Vector3(); for (const a of W.agents) { const h = a.body.holder.position, b = a.body.box, s = a.body.scale; c.set(h.x, h.y + ((b.min[1] + b.max[1]) / 2) * s, h.z); const r = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]) * 0.5 * s * slack; ray.ray.closestPointToPoint(c, q); if (q.distanceTo(c) < r) { const d = q.distanceTo(ray.ray.origin); if (d < m) { m = d; best = a.name; } } } return best ? { name: best, distance: m } : null; },
    /** カモメの郵便。mail({ at, to: 'muse', style, data, onDrop, onDone }) → { letter, spot, state, ready, take(), cancel() … } */
    mail: Object.assign((o) => post().send(o), { prepare: () => post().prepare(), pick: (ray) => mailer?.pick(ray) ?? null, letters: () => mailer?.letters() ?? [] }), /** カモメと手紙ができたとき呼ばれる（光をあてるなど） */ set onMake(f) { made = f; if (mailer) mailer.onMake = f; },
    /** 家具を動かしたあとに読み直す */
    reread(room2 = room) { Object.assign(nav, readRoom(T, room2)); },
    dispose() { mailer?.dispose(); for (const h of [...running]) { h.gen.return(); finish(h); } for (const a of W.agents) a.body.dispose(); W.signs?.dispose(); for (const s of owned) s.geometry.dispose(); root.removeFromParent(); },
    _world: W,
  };
  if (opts.arrive) { // 部屋を先に見せて、生き物はあとから 1 匹ずつ遊びに来る
    next = Math.max(next, W.time + 9); const line = W.agents.map((a) => a).sort(() => rnd() - 0.5);
    line.forEach((a, i) => { a.born = W.time + 0.4 + i * 0.24; a.body.holder.visible = false; order(a, function* (W1, q) {
      const wait0 = Math.max(0, (q.born ?? W1.time) - W1.time); if (q.K.fixed) q.do('hidden', { fade: 0 }); yield* wait(W1, wait0); for (let k = 0; k < 4; k++) q.sign('bubble', { size: 0.05 + rnd() * 0.06, life: 1.4, rise: 0.45, sway: 0.05, delay: k * 0.09 });
      if (q.K.fixed) { yield* wait(W1, 0.6); yield* act(W1, q, 'pop_up', { fade: 0.05 }); } else { yield* wait(W1, 0.35); q.look = { yaw: Math.atan2(W1.camera.x, W1.camera.z) }; yield* act(W1, q, pick(W1, ['hop_big', 'wave', 'cheer', 'spin'])); q.look = null; }
    }); });
  }
  root.updateMatrixWorld(true);
  return api;
}

// ════════════════════════════════════════════════════════════════ 8 gull
// カモメの郵便屋さん。形も動きもここで作る（読み込むファイルはない）。はじめて呼ばれたときに 1 度だけ組み立てる。
// 長さの単位は部屋と同じ（1 = Muse の背）。カモメの正面は +Z、左は +X、原点は胴のまん中。
const GULL = { white: 0xfaf8f2, cream: 0xf3ecdd, grey: 0xa9bccb, deep: 0x8ea5b8, under: 0xdfe6ea, tip: 0x3b4652, beak: 0xf4a640, beakTip: 0xe8743c, leg: 0xf29a48, blush: 0xf5a59f, paper: 0xfffaf0, fold: 0xe9dcc3, seal: 0xe9705f };
const HIP = 0.158; // 立ったときの、床から胴のまん中まで

// ---- カモメの形も、先に計算したファイルから。無ければここで計算する（50ms ほど）
let gullKept = null;
export const GULL_PARTS = [['position', 3, Int16Array, 20000], ['normal', 3, Int8Array, 127], ['color', 3, Uint8Array, 255], ['uv', 2, Uint16Array, 6000], ['skinWeight', 4, Uint8Array, 255], ['skinIndex', 4, Uint8Array, 0]];
/** models/gull.bin を広げたもの。形式：u32 見出しの長さ、見出し（JSON）、それぞれの並び（4 の倍数にそろえる） */
export function keepGull(buffer) { const size = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))); let at = 4 + size + ((4 - (size % 4)) % 4); const take = (A, n) => { const a = new A(buffer, at, n); at += Math.ceil(a.byteLength / 4) * 4; return a; };
  gullKept = { head, parts: GULL_PARTS.map(([n, k, A, scale]) => [n, k, take(A, head.count * k), scale]), index: take(Uint16Array, head.index) }; }
function gullShape(T) {
  if (!gullKept) return gullMade(T);
  const g = new T.BufferGeometry(), { head, parts, index } = gullKept;
  for (const [n, k, a, scale] of parts) { if (!scale) { g.setAttribute(n, new T.Uint16BufferAttribute(a, k)); continue; } const out = new Float32Array(a.length); for (let i = 0; i < a.length; i++) out[i] = a[i] / scale; g.setAttribute(n, new T.BufferAttribute(out, k)); }
  g.setIndex(new T.BufferAttribute(new Uint16Array(index), 1)); for (const q of head.groups) g.addGroup(q.start, q.count, q.materialIndex); g.computeBoundingSphere(); return { geometry: g, bones: head.bones };
}
export function gullMade(T) {
  const P = [], N = [], C = [], U = [], SI = [], SW = [], G = [[], []], c0 = new T.Color(), rgb = (h) => { c0.setHex(h); return [c0.r, c0.g, c0.b]; }, blend = (a, b, t) => a.map((v, i) => lerp(v, b[i], clamp(t))), st = (a, b, x) => smooth((x - a) / (b - a));
  const col = Object.fromEntries(Object.entries(GULL).map(([k, v]) => [k, rgb(v)]));
  /** 閉じた面。f(a, v)：a = まわり 0..2π、v = 0..1（両端は 1 点に閉じる） */
  const skin = (f, na, nv, color, weight, mat = 0) => {
    const base = P.length / 3, e = 1e-3, sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= na; i++) {
      const a = (i / na) * TAU, v = j / nv, p = f(a, v), w = clamp(v, 0.004, 0.996), du = sub(f(a + e, w), f(a - e, w)), dv = sub(f(a, w + e * 0.5), f(a, w - e * 0.5)); let n = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]]; const l = Math.hypot(...n) || 1; n = n.map((q) => q / l);
      P.push(...p); N.push(...n); C.push(...color(p, n, a, v)); U.push((i / na) * 6, v * 8); const ws = weight(p, v).filter((q) => q[1] > 1e-3).sort((x, y) => y[1] - x[1]).slice(0, 4), sum = ws.reduce((s, q) => s + q[1], 0); for (let k = 0; k < 4; k++) { SI.push(ws[k]?.[0] ?? 0); SW.push((ws[k]?.[1] ?? 0) / sum); }
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < na; i++) { const a = base + j * (na + 1) + i, b = a + 1, c = a + na + 1, d = c + 1; if (j) G[mat].push(a, b, d); if (j < nv - 1) G[mat].push(a, d, c); }
  };
  const flipCheck = () => { // 面の向きを、法線にそろえる
    for (const g of G) for (let k = 0; k < g.length; k += 3) { const [a, b, c] = [g[k], g[k + 1], g[k + 2]], v = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]], A = v(a), B = v(b), D = v(c), x = B.map((q, i) => q - A[i]), y = D.map((q, i) => q - A[i]), n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; if (n[0] * (N[3 * a] + N[3 * b] + N[3 * c]) + n[1] * (N[3 * a + 1] + N[3 * b + 1] + N[3 * c + 1]) + n[2] * (N[3 * a + 2] + N[3 * b + 2] + N[3 * c + 2]) < 0) { g[k + 1] = c; g[k + 2] = b; } }
  };
  /** だ円体。axis = 'z' なら z のまわりを巻く。out で、法線が外向きになるようにする */
  const egg = (c, r, color, weight, { na = 28, nv = 18, mat = 0, bend = null } = {}) => { const f = (a, v) => { const t = v * Math.PI, s = Math.sin(t); let p = [Math.cos(a) * s * r[0], Math.sin(a) * s * r[1], Math.cos(t) * r[2]]; if (bend) p = bend(p); return [p[0] + c[0], p[1] + c[1], p[2] + c[2]]; }; const from = N.length; skin(f, na, nv, color, weight, mat); for (let k = from; k < N.length; k += 3) { const d = [P[k] - c[0], P[k + 1] - c[1], P[k + 2] - c[2]]; if (d[0] * N[k] + d[1] * N[k + 1] + d[2] * N[k + 2] < 0) { N[k] *= -1; N[k + 1] *= -1; N[k + 2] *= -1; } } };
  const B = { body: 0, neck: 1, head: 2, jaw: 3, tail: 4, wL0: 5, wL1: 6, wL2: 7, wR0: 8, wR1: 9, wR2: 10, legL: 11, legR: 12, footL: 13, footR: 14, foldL: 15, foldR: 16 }, on = (b) => () => [[b, 1]];
  // 胴：ふっくら、しっぽのほうが細い。背中は翼と同じ灰色
  egg([0, 0, -0.01], [0.103, 0.094, 0.172], (p) => blend(blend(col.white, col.cream, st(-0.02, -0.09, p[1]) * 0.6), col.grey, st(0.035, 0.066, p[1]) * st(0.105, 0.06, p[2]) * st(-0.165, -0.12, p[2])), (p) => [[B.body, 1], [B.neck, 0.55 * st(0.06, 0.15, p[2])]], { na: 40, nv: 28, bend: ([x, y, z]) => { const k = z < 0 ? 1 - 0.5 * (z / 0.172) ** 2 : 1; return [x * k, y * k + (z < 0 ? 0.22 * (z * z) / 0.172 : 0), z]; } });
  // 首と頭
  skin((a, v) => { const t = v * v * (3 - 2 * v), y = lerp(-0.005, 0.082, v), z = lerp(0.075, 0.158, v), r = (v < 0.02 || v > 0.98 ? 0.001 : 1) * lerp(0.086, 0.07, t), u = [0, 0.69, -0.72]; return [Math.cos(a) * r, y + Math.sin(a) * r * u[1], z + Math.sin(a) * r * u[2]]; }, 28, 10, () => col.white, (p, v) => [[B.body, st(0.55, 0.1, v)], [B.neck, 0.35 + st(0.1, 0.5, v) * 0.65], [B.head, st(0.55, 1, v)]]);
  const HC = [0, 0.098, 0.168], HR = [0.09, 0.084, 0.087];
  egg(HC, HR, (p) => { const x = (p[0] - HC[0]) / HR[0], y = (p[1] - HC[1]) / HR[1], z = (p[2] - HC[2]) / HR[2], g = [1, -1].reduce((s, q) => s + Math.exp(-(((x - q * 0.66) / 0.17) ** 2 + ((y + 0.24) / 0.15) ** 2)), 0) * (z > 0 ? 1 : 0); return blend(col.white, col.blush, g * 0.8); }, on(B.head), { na: 44, nv: 30 });
  // くちばし（上と下）
  egg([0, 0.083, 0.262], [0.0235, 0.0165, 0.05], (p) => blend(col.beak, col.beakTip, st(0.285, 0.305, p[2])), on(B.head), { na: 20, nv: 14, mat: 1, bend: ([x, y, z]) => { const k = clamp((z + 0.05) / 0.1); return [x * lerp(1, 0.62, k * k), y * lerp(1, 0.8, k) + 0.003 - 0.013 * k ** 3, z]; } });
  egg([0, 0.071, 0.252], [0.018, 0.0105, 0.042], (p) => blend(col.beak, col.beakTip, 0.25), on(B.jaw), { na: 16, nv: 10, mat: 1 });
  // しっぽ：先の広い扇
  egg([0, 0.024, -0.2], [0.062, 0.013, 0.07], (p) => blend(col.white, col.cream, 0.3 * st(-0.24, -0.26, p[2])), on(B.tail), { na: 28, nv: 16, bend: ([x, y, z]) => { const k = clamp((0.07 - z) / 0.14); return [x * lerp(0.55, 1.25, k), y, z + 0.012 * Math.cos((x / 0.062) * 7) * k]; } });
  // 翼：根もと → ひじ → 手首 → 先（黒い）
  for (const s of [1, -1]) {
    const L = s > 0 ? [B.wL0, B.wL1, B.wL2] : [B.wR0, B.wR1, B.wR2];
    const chord = (v) => 0.081 * (1 - 0.3 * v * v) * Math.sqrt(Math.max(1e-6, 1 - clamp((v - 0.7) / 0.3) ** 2.4)) * (v < 0.04 ? Math.sqrt(Math.max(1e-6, 1 - ((0.04 - v) / 0.04) ** 2)) : 1), mid = (v) => 0.012 + 0.045 * Math.sin(Math.PI * Math.min(1, v * 1.15)) - 0.085 * v ** 2.2;
    skin((a, v) => { const c = chord(v), ca = Math.cos(a), sa = Math.sin(a), back = Math.max(0, -ca), th = (0.0205 * (1 - 0.62 * v) + 0.003) * Math.min(1, c / 0.03) * (1 + 0.45 * ca); return [s * (0.045 + 0.425 * v), 0.038 + th * sa, mid(v) + c * ca * (1 + 0.1 * back * Math.abs(Math.sin(v * Math.PI * 7)) * (v > 0.12 ? 1 : 0))]; }, 26, 44,
      (p, n, a, v) => { const ca = Math.cos(a), top = Math.sin(a) > -0.05; let k = top ? blend(col.grey, col.deep, 0.5 * st(0.2, 0.7, v)) : col.under; k = blend(k, col.white, st(-0.72, -0.88, ca)); k = blend(k, col.tip, st(0.8, 0.85, v - 0.03 * ca)); return blend(k, col.white, Math.exp(-(((v - 0.925) / 0.022) ** 2 + ((ca + 0.1) / 0.45) ** 2)) * 0.95); },
      (p, v) => { const e = st(0.32, 0.48, v), w = st(0.64, 0.8, v); return [[B.body, st(0.07, 0, v) * 0.8], [L[0], 1 - e], [L[1], e * (1 - w)], [L[2], w]]; });
    // たたんだ翼
    egg([s * 0.094, 0.018, -0.045], [0.026, 0.066, 0.15], (p) => blend(blend(col.grey, col.white, st(-0.02, -0.035, p[1]) * 0.9), col.tip, st(-0.135, -0.16, p[2])), on(s > 0 ? B.foldL : B.foldR), { na: 24, nv: 20, bend: ([x, y, z]) => { const k = z < 0 ? 1 - 0.62 * (z / 0.15) ** 2 : 1; return [x * k - s * 0.028 * (z < 0 ? (z / 0.15) ** 2 : 0), y * k + (z < 0 ? 0.02 * (z / 0.15) ** 2 : 0), z]; } });
    // 足と水かき
    const leg = s > 0 ? B.legL : B.legR, foot = s > 0 ? B.footL : B.footR;
    skin((a, v) => { const r = 0.0098 * Math.sqrt(Math.max(1e-6, 1 - (2 * v - 1) ** 8)); return [s * 0.042 + Math.cos(a) * r, lerp(-0.066, -0.152, v), -0.004 + Math.sin(a) * r]; }, 12, 8, () => col.leg, on(leg), 1);
    egg([s * 0.045, -0.1515, 0.022], [0.031, 0.0068, 0.037], () => col.leg, on(foot), { na: 24, nv: 12, mat: 1, bend: ([x, y, z]) => { const k = clamp((z + 0.037) / 0.074); return [x * lerp(0.32, 1.1, k), y, z + 0.009 * Math.cos((x / 0.031) * 6.2) * k]; } });
  }
  flipCheck();
  const g = new T.BufferGeometry(); for (const [n, a, k] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['uv', U, 2], ['skinWeight', SW, 4]]) g.setAttribute(n, new T.Float32BufferAttribute(a, k)); g.setAttribute('skinIndex', new T.Uint16BufferAttribute(SI, 4)); g.setIndex([...G[0], ...G[1]]); g.addGroup(0, G[0].length, 0); g.addGroup(G[0].length, G[1].length, 1);
  return { geometry: g, bones: [['body', null, [0, 0, 0]], ['neck', 0, [0, 0.02, 0.08]], ['head', 1, [0, 0.078, 0.15]], ['jaw', 2, [0, 0.074, 0.218]], ['tail', 0, [0, 0.022, -0.14]], ['wL0', 0, [0.06, 0.038, 0.02]], ['wL1', 5, [0.215, 0.038, 0.035]], ['wL2', 6, [0.351, 0.038, 0.02]], ['wR0', 0, [-0.06, 0.038, 0.02]], ['wR1', 8, [-0.215, 0.038, 0.035]], ['wR2', 9, [-0.351, 0.038, 0.02]], ['legL', 0, [0.042, -0.066, -0.004]], ['legR', 0, [-0.042, -0.066, -0.004]], ['footL', 11, [0.042, -0.15, -0.004]], ['footR', 12, [-0.042, -0.15, -0.004]], ['foldL', 0, [0.08, 0.04, 0.06]], ['foldR', 0, [-0.08, 0.04, 0.06]]] };
}

/** 封筒。原点はまん中、うらがえすと切手。寝かせたとき上（+Y）が、ふたと封ろうの面 */
let letterOnce = null;
function makeLetter(T) { if (!letterOnce) letterOnce = joinLetter(T, letterParts(T)); const g = letterOnce.clone(true); g.traverse((o) => { o.userData.letter = true; }); return g; }
function joinLetter(T, from) { // 同じ手ざわりの物を 1 つの形に。色は頂点に持たせる
  from.updateMatrixWorld(true); const kinds = new Map(), c = new T.Color(), out = new T.Group(); out.name = 'letter';
  from.traverse((o) => { if (!o.isMesh) return; const k = o.material.roughness > 0.6 ? 'paper' : 'seal', l = kinds.get(k) ?? { pos: [], nor: [], col: [], rough: o.material.roughness }; kinds.set(k, l); const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld); c.copy(o.material.color); l.pos.push(...g.attributes.position.array); l.nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) l.col.push(c.r, c.g, c.b); });
  for (const [k, l] of kinds) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(l.pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(l.nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(l.col, 3)); const m = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: l.rough })); m.name = 'letter_' + k; m.castShadow = m.receiveShadow = true; out.add(m); }
  return out;
}
function letterParts(T) {
  const g = new T.Group(); g.name = 'letter'; const w = 0.17, h = 0.118, m = (c, r = 0.85) => new T.MeshStandardMaterial({ color: c, roughness: r });
  const card = new T.Mesh(new T.BoxGeometry(w, 0.007, h, 1, 1, 1), m(GULL.paper)); const flap = new T.Shape([[-w / 2, 0], [w / 2, 0], [0.012, -h * 0.56], [-0.012, -h * 0.56]].map((q) => new T.Vector2(...q))), f = new T.Mesh(new T.ExtrudeGeometry(flap, { depth: 0.0018, bevelEnabled: false }), m(0xfff4df)); f.rotation.x = -Math.PI / 2; f.position.set(0, 0.0035, -h / 2);
  const line = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), q = new T.Mesh(new T.BoxGeometry(d, 0.0012, 0.0026), m(GULL.fold)); q.position.set((a[0] + b[0]) / 2, 0.0056, (a[1] + b[1]) / 2); q.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]); return q; };
  const seal = new T.Mesh(new T.CylinderGeometry(0.0165, 0.018, 0.005, 20), m(GULL.seal, 0.45)); seal.position.set(0, 0.0072, h * 0.05); const heart = new T.Mesh(new T.SphereGeometry(0.0062, 10, 8), m(0xf7a095, 0.5)); heart.scale.y = 0.45; heart.position.set(0, 0.0098, h * 0.05);
  const stamp = new T.Mesh(new T.BoxGeometry(0.03, 0.0012, 0.036), m(0x7fc3cf)); stamp.position.set(w / 2 - 0.024, -0.0038, -h / 2 + 0.026);
  g.add(card, f, line([-w / 2, -h / 2], [0, h * 0.06]), line([w / 2, -h / 2], [0, h * 0.06]), line([-w / 2, h / 2], [-0.02, h * 0.08]), line([w / 2, h / 2], [0.02, h * 0.08]), seal, heart, stamp); g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } o.userData.letter = true; }); return g;
}

/** 部屋に 1 羽。send() のたびに飛んでくる（つづけて呼ばれたら順番に） */
function createMail(T, W, root, friends, tools) {
  const { rnd, nav } = W, { order, free } = tools, V = (x, y, z) => new T.Vector3(x, y, z), v1 = V(), v2 = V(), q1 = new T.Quaternion(); let bird = null; const queue = []; let now = null, onMake = null; const letters = new Set();
  const WIN = tools.window ?? { x: 3.25, y: 3.0, z: -4.63, room: -4.42 }; // 窓のまん中の開口（桟のあいだ）。水槽より上

  function make() {
    const { geometry, bones } = gullShape(T); let fur = null, eye = null, hl = null; for (const f of friends) (f.looks ?? []).forEach((m) => { { if (/_plush$/.test(m.name)) fur ??= m; if (m.name === 'cr_eye') eye ??= m; if (m.name === 'cr_eye_hl') hl ??= m; } });
    const plush = fur ? fur.clone() : new T.MeshStandardMaterial({ roughness: 0.9 }); plush.name = 'gull_plush'; plush.vertexColors = true; plush.color?.setHex(0xffffff); plush.side = T.FrontSide; if (plush.sheen) { plush.sheen = 0.35; plush.sheenColor?.setHex(0xffffff); } const hard = new T.MeshStandardMaterial({ roughness: 0.5, vertexColors: true, name: 'gull_beak' });
    const list = bones.map(([n]) => { const b = new T.Bone(); b.name = 'gull_' + n; return b; }), at = bones.map((b) => b[2]); bones.forEach(([, p, a], i) => { const o = p === null ? [0, 0, 0] : at[p]; list[i].position.set(a[0] - o[0], a[1] - o[1], a[2] - o[2]); if (p !== null) list[p].add(list[i]); });
    const mesh = new T.SkinnedMesh(geometry, [plush, hard]); mesh.name = 'gull'; mesh.add(list[0]); mesh.updateMatrixWorld(true); mesh.bind(new T.Skeleton(list)); mesh.frustumCulled = false; mesh.castShadow = true;
    const b = Object.fromEntries(bones.map(([n], i) => [n, list[i]])), black = eye ?? new T.MeshStandardMaterial({ color: 0x0c0b0d, roughness: 0.08 }), white = hl ?? new T.MeshBasicMaterial({ color: 0xffffff }), eyes = [], smiles = [];
    const plain = (m) => { const q = m.clone(); q.vertexColors = false; q.color?.setHex(m === black ? 0x100d0d : 0xffffff); return q; }, blackM = plain(black), whiteM = plain(white);
    for (const s of [1, -1]) { // 目：黒いビーズと光の点。にっこりの弧
      const d = V(s * 0.6, 0.16, 0.78).normalize(), e = new T.Group(), p = V(d.x * 0.09, d.y * 0.084 + 0.02, d.z * 0.087 + 0.018); e.position.copy(p).addScaledVector(d, -0.004); e.quaternion.setFromUnitVectors(V(0, 0, 1), V(s * 0.42, 0.06, 0.9).normalize()); const ball = new T.Mesh(new T.SphereGeometry(0.0135, 20, 14), blackM), spot = new T.Mesh(new T.SphereGeometry(0.0038, 10, 8), whiteM); ball.scale.set(0.92, 1.08, 0.7); spot.position.set(-0.004, 0.0062, 0.0088); e.add(ball, spot); b.head.add(e); eyes.push(e);
      const arc = new T.Mesh(new T.TorusGeometry(0.0125, 0.0028, 8, 18, Math.PI), blackM); arc.position.copy(p).addScaledVector(d, 0.002); arc.quaternion.copy(e.quaternion); arc.visible = false; b.head.add(arc); smiles.push(arc);
    }
    const grip = new T.Object3D(); grip.name = 'gull_grip'; grip.position.set(0, 0.0 - 0.003, 0.146); b.head.add(grip);
    const inner = new T.Group(), outer = new T.Group(); outer.name = 'gull_mail'; inner.rotation.order = 'YXZ'; inner.add(mesh); outer.add(inner); outer.userData.creature = 'gull'; outer.visible = false; root.add(outer);
    bird = { outer, inner, mesh, b, eyes, smiles, grip, pos: V(), yaw: 0, pitch: 0, bank: 0, size: 1, flat: 1, phase: 0, rate: 9, amp: 0, base: 0.1, fold: 0, legs: 0, neck: 0, headYaw: 0, headTilt: 0, headNod: 0, jaw: 0, tuck: 0, fan: 0, blink: 1, balls: [0.115, 0.1, 0.075].map((q) => ({ w: V(), r: q })), happy: false, want: {}, own: [plush, hard, blackM, whiteM, geometry] };
    onMake?.(outer); return bird;
  }
  const NOW = { amp: 7, base: 6, fold: 9, legs: 5, neck: 5, headYaw: 6, headTilt: 5, headNod: 7, jaw: 14, tuck: 7, fan: 5, rate: 6 };
  function pose(dt) { // 目ざす値へなめらかに。羽ばたきは波、ひじと手首は少しおくれる
    const g = bird, b = g.b; for (const k in g.want) if (NOW[k]) g[k] = damp(g[k], g.want[k], NOW[k], dt); else g[k] = g.want[k];
    g.phase += g.rate * dt; const s = (d) => Math.sin(g.phase - d), open = 1 - g.fold, a = g.amp;
    for (const [n, d] of [['L', 1], ['R', -1]]) { b['w' + n + '0'].rotation.set(0.12 * a * Math.cos(g.phase), d * (0.12 + g.tuck * 0.75 + (1 - open) * 1.1), d * (g.base + 0.62 * a * s(0) + (1 - open) * 0.4)); b['w' + n + '1'].rotation.set(0, d * (g.tuck * 0.45 - 0.04), d * (-g.base * 0.95 + 0.42 * a * s(0.95) - 0.03)); b['w' + n + '2'].rotation.set(0, d * g.tuck * 0.3, d * (-0.08 + 0.5 * a * s(1.65))); const k = Math.max(1e-3, smooth(clamp(open * 1.35))), f = Math.max(1e-3, smooth(clamp((g.fold - 0.35) / 0.65))); b['w' + n + '0'].scale.setScalar(k); b['fold' + n].scale.setScalar(f); b['leg' + n].rotation.x = lerp(1.62, 0, g.legs) + (g.step ? g.step * Math.sin(g.stepT * 9 + (d > 0 ? 0 : Math.PI)) : 0); b['foot' + n].rotation.x = lerp(1.2, 0, g.legs) - (g.step ? g.step * Math.sin(g.stepT * 9 + (d > 0 ? 0 : Math.PI)) : 0); }
    b.neck.rotation.set(lerp(0.34, -0.1, g.fold) + g.neck, g.headYaw * 0.35, 0); b.head.rotation.set(lerp(-0.1, 0.1, g.fold) - g.neck * 0.25 + g.headNod - g.pitch * 0.45 * open, g.headYaw * 0.65, g.headTilt); b.jaw.rotation.x = g.jaw * 0.55; b.tail.rotation.x = 0.1 * a * s(0.6) - g.fan * 0.35; b.tail.scale.set(1 + g.fan * 0.4, 1, 1);
    if ((g.nextBlink = (g.nextBlink ?? 2) - dt) < 0) { g.nextBlink = 1.5 + rnd() * 3.5; g.lid = 0.16; } g.lid = Math.max(0, (g.lid ?? 0) - dt); for (const e of g.eyes) { e.visible = !g.happy; e.scale.y = 1 - 0.9 * Math.sin((g.lid / 0.16) * Math.PI); } for (const m of g.smiles) m.visible = !!g.happy;
    g.outer.position.set(g.pos.x, g.pos.y, g.pos.z); g.outer.scale.set(g.size, g.size, g.size * g.flat); g.inner.position.y = -0.024 * a * s(0.15) + (g.hop ?? 0); g.inner.rotation.set(g.pitch, g.yaw, g.bank); g.mesh.castShadow = g.flat > 0.5; g.outer.updateMatrixWorld(true); g.mesh.skeleton.update();
    const f = Math.sin(g.yaw), c = Math.cos(g.yaw), R = g.size; g.balls[0].w.set(g.pos.x, g.pos.y, g.pos.z); g.balls[1].w.set(g.pos.x + f * 0.16 * R, g.pos.y + 0.1 * R, g.pos.z + c * 0.16 * R); g.balls[2].w.set(g.pos.x - f * 0.12 * R, g.pos.y + 0.02 * R, g.pos.z - c * 0.12 * R);
  }

  // ---- 道
  const cam = () => W.camera, inRoom = (p) => p.z > -3.7 && p.x > -4.4 && p.x < 4.5 && p.z < 4.3, gap = (p) => { let d = nav.air(p.x, Math.min(p.y, 2.85), p.z); const h = W.hero; if (h && p.y < h.y + 1.35) d = Math.min(d, Math.max(p.y - h.y - 1.02, Math.hypot(p.x - h.x, p.z - h.z) - 0.33)); for (const o of W.stages) if (o.air) d = Math.min(d, Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z) - o.r * 0.7); for (const a of W.agents) if (a.K.swims && (a.scene || a.still)) d = Math.min(d, Math.hypot(p.x - a.pos.x, p.y - a.pos.y, p.z - a.pos.z) - 0.12); return d; };
  const seen = (p) => { const c = cam(), l = Math.hypot(c.x, c.z) || 1, a = { x: p.x + (c.x / l) * 0.12, y: p.y + 0.14, z: p.z + (c.z / l) * 0.12 }; for (let k = 1; k < 26; k++) { const q = k * 0.1, x = a.x + (c.x / l) * q, z = a.z + (c.z / l) * q, y = a.y + q * 0.72; if (x > 4.95 || z > 4.45 || y > 2.8) return true; if (nav.air(x, y, z) < 0.045) return false; } return true; };
  function place(o, r = 0.2) { // 手紙の落ちる所：広くて、いつもの向きから見える床
    if (o.at) { const p = nav.nearest(o.at.x, o.at.z, r, o.at.y) ?? o.at; return P(p.x, nav.height(p.x, p.z), p.z); }
    let best = null, m = -1e9; for (let k = 0; k < 90; k++) { const x = -3 + rnd() * 7, z = -0.6 + rnd() * 4.8; if (!nav.free(x, z, r)) continue; const p = P(x, nav.height(x, z), z); if (p.y > 0.3 || !seen(p)) continue; let v = rnd() * 1.6 + Math.min(0.7, nav.clear(x, z)) - Math.hypot(x - 1, z - 2.2) * 0.35; for (const a of W.agents) v -= Math.max(0, 0.42 - flat(a.pos, p)) * 5; if (W.hero) v -= Math.max(0, 0.75 - flat(W.hero, p)) * 6; { let c = 9; for (const a of W.agents) if (!a.K.fixed && !a.scene) c = Math.min(c, flat(a.pos, p)); v += 0.6 * clamp((2.2 - c) / 1.2); } for (const l of letters) v -= Math.max(0, 0.45 - Math.hypot(l.position.x - x, l.position.z - z)) * 8; if (v > m) { m = v; best = p; } } return best ?? P(1, nav.height(1, 2.4), 2.4);
  }
  const curve = (pts) => new T.CatmullRomCurve3(pts.map((p) => V(p.x, p.y, p.z)), false, 'centripetal');
  function tightness(c) { let m = 9; const n = 60, A = c.points[0], B = c.points[c.points.length - 1]; for (let k = 0; k <= n; k++) { c.getPoint(k / n, v1); if (v1.z < -3.75 && Math.abs(v1.x - WIN.x) < 0.5) continue; const e = Math.min(A.y < 1 ? v1.distanceTo(A) : 9, B.y < 1 ? v1.distanceTo(B) : 9); if (A.y < 1 || B.y < 1) { const e2 = A.y < 1 ? v1.distanceTo(A) : v1.distanceTo(B); if (e2 < 1.7) for (const a of W.agents) if (a.K.swims) { const q = a.body.holder.position, D = Math.hypot(v1.x - q.x, v1.y - q.y - a.top * 0.3, v1.z - q.z) - 0.2 - a.K.r; if (D < 0.36) m = Math.min(m, D + 0.02); } } if (e < 0.6) { m = Math.min(m, gap(P(v1.x, v1.y + 0.18, v1.z)) + 0.34 * (1 - e / 0.6)); continue; } if (!inRoom(v1)) m = Math.min(m, 0); else m = Math.min(m, gap(v1)); } return m; }
  function planner(from, to, mids) { // 物にぶつからない道を、毎フレーム少しずつ試して、いちばん余裕のあるものを使う
    let best = null, m = -1, k = 0; const q = { step(n) { for (; n > 0 && k < 60 && m < 0.36; n--, k++) { const c = curve([from, ...mids(k), to]), t = tightness(c); if (t > m) { m = t; best = c; } } }, get done() { return k >= 60 || m >= 0.36; }, route(start) { while (!q.done && (k < 24 || m < 0.2)) q.step(1); if (start) best.points[0].set(start.x, start.y, start.z); best.arcLengthDivisions = 120; best.needsUpdate = true; best.getLength(); return best; } }; return q;
  }
  const door = () => P(WIN.x, WIN.y, WIN.room), sill = () => P(WIN.x - 0.05, WIN.y - 0.12, -3.85);
  /** 曲線にそって飛ぶ。速さは speed(u)。曲がるほうへ体をかたむけ、のぼるときに羽ばたく */
  function* fly(c, speed, on = null, { end = 0 } = {}) {
    const g = bird, L = c.getLength(), off = V(), o1 = V(); let s = 0, w = 0; while (s < L - 1e-3) {
      yield; const dt = W.dt, u = s / L, v = typeof speed === 'function' ? speed(u) : speed; s = Math.min(L, s + v * dt); const p = c.getPointAt(Math.min(1, s / L), v1); o1.set(0, 0, 0); for (const a of W.agents) { const q = a.body.holder.position, dx = p.x + off.x - q.x, dy = p.y + off.y - q.y - a.top * 0.4, dz = p.z + off.z - q.z, d = Math.hypot(dx, dy, dz), R = a.K.r + 0.34; if (d < R && d > 1e-3) o1.addScaledVector(v2.set(dx / d, dy / d + 0.5, dz / d), R - d); } if (W.hero && p.y < W.hero.y + 1.2) { const dx = p.x - W.hero.x, dz = p.z - W.hero.z, d = Math.hypot(dx, dz); if (d < 0.5 && s < L - 0.7 && s > 0.7) o1.addScaledVector(v2.set(dx / (d || 1), 0.4, dz / (d || 1)), 0.5 - d); } o1.clampLength(0, 0.34); off.lerp(o1, 1 - Math.exp(-7 * dt)); g.pos.copy(p).addScaledVector(off, Math.min(1, s / 0.5, (L - s) / 0.5)); c.getTangentAt(Math.min(1, s / L), v2); const h = Math.atan2(v2.x, v2.z), e = wrap(h - g.yaw), turn = e / Math.max(dt, 1e-3); g.yaw = wrap(g.yaw + clamp(e, -5 * dt, 5 * dt)); w = damp(w, clamp(turn, -4, 4), 5, dt); g.bank = damp(g.bank, clamp(-w * 0.34, -0.85, 0.85), 5, dt); const climb = v2.y; g.pitch = damp(g.pitch, clamp(-climb * 0.8, -0.55, 0.5), 5, dt);
      const beat = clamp(0.35 + climb * 2.2 + (1.3 - v) * 0.5 + 0.55 * Math.sin(W.time * 0.9 + 1), 0, 1); g.want.amp = beat < 0.28 ? 0.05 : lerp(0.45, 1, beat); g.want.base = beat < 0.28 ? 0.2 : 0.1; g.want.rate = lerp(8.5, 13, beat); on?.(s / L, dt, g);
    }
  }
  const face = function* (to, sec = 0.8) { for (let t = 0; t < sec; t += W.dt) { yield; const e = wrap(to - bird.yaw); bird.yaw = wrap(bird.yaw + clamp(e, -4 * W.dt, 4 * W.dt)); bird.step = Math.abs(e) > 0.05 ? 0.35 : 0; bird.stepT = (bird.stepT ?? 0) + W.dt; if (Math.abs(e) < 0.03) break; } bird.step = 0; };

  // ---- 手紙
  function hang(h, dt) { // くわえた手紙は、上のはしを軸にゆれる
    const l = h.letter, g = bird; g.grip.updateWorldMatrix(true, false); g.grip.getWorldPosition(v1); const flying = g.fold < 0.5; h.swing = damp(h.swing ?? 0, (flying ? 0.55 : 0.08) + 0.14 * Math.sin(W.time * 7) * (flying ? 1 : 0.15), 4, dt); l.scale.setScalar(g.size); if (g.flat < 1) l.scale.z *= 1; q1.setFromEuler(new T.Euler(Math.PI / 2 + h.swing, g.yaw, g.bank * 0.5, 'YXZ')); l.quaternion.copy(q1); v2.set(0, 0, 0.052 * g.size).applyQuaternion(q1); l.position.copy(v1).add(v2);
  }
  function* flutter(h, D) { // ひらひら：左右にすべりながら落ちる
    const l = h.letter, a = l.position.clone(), H = Math.max(0.2, a.y - D.y), sec = 0.55 + H / 0.62, ang = rnd() * TAU, wide = 0.16 + rnd() * 0.1, om = (4.4 + rnd() * 1.2), yaw0 = bird.yaw, yaw1 = Math.atan2(cam().x, cam().z) + (rnd() - 0.5) * 0.7, q0 = l.quaternion.clone(), qe = new T.Quaternion(), e = new T.Euler(0, 0, 0, 'YXZ'); l.scale.setScalar(1); h.state = 'falling'; h.watched = true; curious(h, D);
    for (let t = 0; t < sec; ) { yield; t += W.dt; const u = clamp(t / sec), y = 1 - u, sw = Math.sin(om * t) * wide * Math.min(1, y * 2.2), k = smooth(u); l.position.set(lerp(a.x, D.x, k) + Math.sin(ang) * sw, D.y + 0.005 + H * Math.max(0, 1 - u ** 1.12) + 0.035 * Math.abs(Math.sin(om * t)) * Math.min(1, y * 3), lerp(a.z, D.z, k) + Math.cos(ang) * sw); const tilt = Math.cos(om * t) * 0.75 * Math.min(1, y * 3); e.set(tilt * Math.cos(ang - yaw1), lerp(yaw0, yaw1, k), -tilt * Math.sin(ang - yaw1)); qe.setFromEuler(e); l.quaternion.copy(q0).slerp(qe, smooth(clamp(t / 0.5))); }
    l.position.set(D.x, D.y + 0.005, D.z); l.rotation.set(0, yaw1, 0); landed(h, D);
    for (let t = 0; t < 0.4; ) { yield; t += W.dt; l.position.y = D.y + 0.005 + 0.035 * Math.max(0, Math.sin((t / 0.4) * Math.PI)) * (1 - t); } l.position.y = D.y + 0.005; // ぽとん
  }
  function landed(h, D) { if (h.state === 'dropped') return; h.state = 'dropped'; h.spot = { ...D }; for (let k = 0; k < 4; k++) W.signs?.show('puff', () => P(D.x + Math.sin(k * 1.57) * 0.07, D.y + 0.02, D.z + Math.cos(k * 1.57) * 0.07), { size: 0.05 + rnd() * 0.03, life: 0.55, rise: 0.04, drift: P(Math.sin(k * 1.57) * 0.1, 0, Math.cos(k * 1.57) * 0.1) }); if (!h.L) W.signs?.show('star', () => P(D.x, D.y + 0.2, D.z), { size: 0.12, life: 1.1, rise: 0.2 }); if (!h.watched) curious(h, D); try { h.opts.onDrop?.({ letter: h.letter, spot: h.spot, handle: h }); } catch (e) { console.error('creatures: onDrop', e); } }
  /** くわえた手紙を、足もとにそっと置く */
  function* put(h) { const g = bird, f = g.yaw, D = P(g.pos.x + Math.sin(f) * 0.29, 0, g.pos.z + Math.cos(f) * 0.29); D.y = nav.height(D.x, D.z, g.pos.y - HIP); g.want.neck = 1.0; g.want.headNod = 0.35; yield* wait(W, 0.55); g.want.jaw = 1; const l = h.letter, a = l.position.clone(), q0 = l.quaternion.clone(), q = new T.Quaternion().setFromEuler(new T.Euler(0, f + Math.PI, 0)); h.state = 'falling'; for (let t = 0; t < 0.28; ) { yield; t += W.dt; const u = clamp(t / 0.28); l.position.set(lerp(a.x, D.x, u), lerp(a.y, D.y + 0.005, u * u), lerp(a.z, D.z, u)); l.quaternion.copy(q0).slerp(q, u); } landed(h, D); g.want.neck = 0; g.want.headNod = 0; yield* wait(W, 0.25); g.want.jaw = 0; }

  // ---- 見ている生き物たち
  function glance(h) { for (const a of W.agents) if (free(a) && !a.order && !a.eyes && flat(a.pos, bird.pos) < 2.4 && rnd() < 0.75) { a.eyes = () => ({ x: bird.pos.x, y: bird.pos.y, z: bird.pos.z }); h.eyes.push(a); if (h.eyes.length < 4 && rnd() < 0.6 && !a.K.fixed) order(a, function* (W1, q) { q.look = { ...bird.pos }; yield* wait(W1, 0.4); q.look = null; yield* act(W1, q, 'look_up', { sign: rnd() < 0.4 ? 'what' : undefined }); }); } }
  function curious(h, D) { const down = function* () { yield* until(W, () => h.state === 'dropped' || h.done, 5); }; // 落ちた手紙に、いちばん近い 1 匹が寄ってくる。すぐそばの者はびっくり
    let n = 0; for (const a of W.agents.filter((q) => free(q) && !q.K.fixed && flat(q.pos, D) < 2.4).sort((p, q) => flat(p.pos, D) - flat(q.pos, D))) { const d = flat(a.pos, D), i = n++; if (i > 2) break;
      if (d < 0.55 && i === 0) order(a, function* (W1, q) { q.eyes = h.letter.position; yield* act(W1, q, 'look_up'); yield* down(); q.eyes = null; q.sign('bang'); yield* act(W1, q, 'startle'); yield* face1(W1, q, D); yield* act(W1, q, 'peek'); if (!q.K.swims) yield* act(W1, q, 'tap_it', { part: 0.8 }); q.sign('what'); yield* act(W1, q, 'think'); });
      else if (i < 2) order(a, function* (W1, q) { yield* wait(W1, 0.3 + i * 0.5); q.sign(i ? 'what' : 'bang'); yield* face1(W1, q, D); if (!i) { const k = heading(D, q.pos), r = q.front + 0.17; yield* go(W1, q, q.K.swims ? P(D.x + Math.sin(k) * 0.3, D.y + 0.42, D.z + Math.cos(k) * 0.3) : P(D.x + Math.sin(k) * r, D.y, D.z + Math.cos(k) * r), { fast: true, limit: 9 }); yield* down(); yield* face1(W1, q, D); yield* act(W1, q, 'peek'); yield* act(W1, q, q.K.swims ? 'nod' : 'tap_it', { sign: 'what' }); yield* act(W1, q, 'hop_big', { sign: 'note' }); } else yield* act(W1, q, 'look_around'); }); }
  }
  function* face1(W1, q, p) { q.look = P(p.x, p.y, p.z); yield* wait(W1, 0.7); q.look = null; }

  // ---- 1 回の配達
  function* visit(h) {
    const g = bird ?? make(), o = h.opts, style = h.style, w = WIN; h.gull = g.outer; h.letter = makeLetter(T); h.letter.name = 'gull_letter'; h.letter.userData.mail = o.data ?? null; root.add(h.letter); letters.add(h.letter); onMake?.(h.letter); h.state = 'coming';
    // 1. 窓の外：遠くから近づいてくる（窓の絵の上を、ぺたんこの小さな姿で飛ぶ。桟のうしろを通る）
    Object.assign(g, { flat: 0.06, fold: 0, legs: 0, happy: false, bank: 0, pitch: 0, amp: 0.8, jaw: 0, neck: 0, headYaw: 0, headTilt: 0, headNod: 0, hop: 0, step: 0 }); g.want = { amp: 0.8, base: 0.12, fold: 0, legs: 0, neck: 0, headYaw: 0, headTilt: 0, headNod: 0, jaw: 0, tuck: 0, fan: 0, rate: 9 };
    const side = rnd() < 0.5 ? 1 : -1, x0 = side > 0 ? 4.62 : 2.42, far = curve([P(x0, 2.75 + rnd() * 0.3, w.z), P(lerp(x0, w.x, 0.5), 3.4, w.z), P(w.x - side * 0.22, 3.3, w.z), P(w.x, w.y, w.z)]), sec = 2; far.getPoint(0, v1); g.pos.copy(v1); g.size = 0.1; g.yaw = (-side * Math.PI) / 2; h.letter.scale.setScalar(0.1); h.letter.position.copy(v1); g.outer.visible = true;
    // 行き先と道を決めておく
    const D = style === 'muse' ? null : place(o, style === 'land' ? 0.26 : 0.2), M = W.hero; let L = null; // L = 降り立つ所
    if (style === 'land') L = P(D.x, D.y + HIP, D.z); if (style === 'muse') { const y = tools.heroYaw(), turnTo = wrap(Math.atan2(cam().x, cam().z) - y) > 0 ? -1 : 1, f = [1.35 * turnTo, 1.1 * turnTo, -1.35 * turnTo, -1.1 * turnTo, 0.8 * turnTo, -0.8 * turnTo, 0].map((q) => P(M.x + Math.sin(y + q) * 0.62, 0, M.z + Math.cos(y + q) * 0.62)).find((p) => nav.free(p.x, p.z, 0.18)) ?? nav.nearest(M.x + Math.sin(y) * 0.62, M.z + Math.cos(y) * 0.62, 0.18, M.y); L = P(f.x, nav.height(f.x, f.z, M.y) + HIP, f.z); }
    h.L = L; h.D = D; const goal = L ? P(L.x, L.y, L.z) : P(D.x, D.y + 1.35 + rnd() * 0.35, D.z), cx = 0.6, cz = 0.5, way = rnd() < 0.5 ? 1 : -1;
    const loop = (k) => { const n = 3 + (k % 2), a0 = Math.atan2(w.x - cx, -3.6 - cz), a1 = Math.atan2(goal.x - cx, goal.z - cz); let da = wrap(a1 - a0) * 1; if (Math.sign(da) !== way || Math.abs(da) < 1.6) da += way * TAU; if (Math.abs(da) > 6.6) da -= way * TAU; const r = 2.1 + rnd() * 1.1, y = 2.05 + rnd() * 0.65; return [sill(), ...Array.from({ length: n }, (_, i) => { const q = a0 + (da * (i + 0.8)) / (n + 0.6), rr = r * (0.9 + rnd() * 0.2); return P(clamp(cx + Math.sin(q) * rr * 1.18, -3.7, 3.9), y + (rnd() - 0.5) * 0.35, clamp(cz + Math.cos(q) * rr, -2.6, 3.6)); })]; };
    const exits = (from, f0) => { return (k) => { const a = 0.55 + rnd() * 0.5, f = f0 + (k < 5 ? 0 : (rnd() - 0.5) * (k < 20 ? 1.4 : k < 36 ? 2.6 : 5)), q1a = P(from.x + Math.sin(f) * a, Math.max(from.y + 0.12, lerp(from.y, 2.55, 0.4 + k * 0.009)), from.z + Math.cos(f) * a), m = P(clamp(lerp(q1a.x, w.x, 0.5) + (rnd() - 0.5) * (k < 30 ? 2.6 : 1.2), -3.4, 3.8), 2.35 + rnd() * 0.4, clamp(lerp(q1a.z, -2.4, 0.5) + (rnd() - 0.5) * 2.2, -2.4, 3.4)); return [q1a, m, P(w.x - 0.1 + (rnd() - 0.5) * 0.4, 2.8, -2.7), sill()]; }; };
    let mids = loop; if (L) {
      const h1 = style === 'muse' ? heading(L, M) : heading(P(0.4, 0, 0.2), L); mids = (k) => { const h0 = h1 + (k < 3 ? 0 : (rnd() - 0.5) * (k < 20 ? 1.6 : k < 34 ? 3 : 5)), st = k < 26 ? 1 : 0.6, more = k < 22 ? loop(k) : [sill(), P(lerp(w.x, L.x, 0.45) + (rnd() - 0.5) * 2, 2.45 + rnd() * 0.3, lerp(-2.6, L.z, 0.45) + (rnd() - 0.5)), P(L.x - Math.sin(h0) * 1.7 * st, L.y + 1.55, L.z - Math.cos(h0) * 1.7 * st)]; return [...more, P(L.x - Math.sin(h0) * 1.0 * st, L.y + 0.7, L.z - Math.cos(h0) * 1.0 * st), P(L.x - Math.sin(h0) * 0.3, L.y + 0.13, L.z - Math.cos(h0) * 0.3)]; };
    }
    h.plan = planner(door(), L ?? goal, mids);
    for (let t = 0; t < sec; ) { yield; t += W.dt; const u = clamp(t / sec), k = u * u * (3 - 2 * u); far.getPoint(k, v1); g.pos.copy(v1); g.pos.z = lerp(w.z, w.room, smooth(clamp((u - 0.86) / 0.14))); g.size = lerp(0.1, 0.72, u ** 2.2); const turnIn = smooth(clamp((u - 0.62) / 0.38)); g.yaw = lerp((-side * Math.PI) / 2, 0, turnIn); g.bank = -side * 0.5 * Math.sin(u * Math.PI); g.want.tuck = u > 0.72 ? 0.95 : 0; g.want.amp = u > 0.72 ? 0.1 : 0.85; }
    // 2. 翼をすぼめて窓をくぐり、部屋の中で開く
    if (L) { // 降りる：前から、だんだん低く
      yield* fly(h.plan.route(), (u) => (u > 0.8 ? lerp(1.95, 0.42, (u - 0.8) / 0.2) : lerp(1.2, 2.0, Math.min(1, u * 6))), (u, dt, q) => { enter(q, u, dt); if (u > 0.78) { q.want.legs = 1; q.want.fan = 1; q.want.amp = 1; q.want.rate = 15; q.pitch = damp(q.pitch, -0.62, 5, dt); q.want.base = 0.25; } if (u > 0.35 && !h.saw) { h.saw = true; glance(h); } });
      g.want.amp = 0.1; g.want.fold = 1; g.want.fan = 0; g.pos.set(L.x, L.y, L.z); S1(g.pos); for (let t = 0; t < 0.45; ) { yield; t += W.dt; g.pitch = damp(g.pitch, 0, 9, W.dt); g.bank = damp(g.bank, 0, 9, W.dt); g.hop = 0.035 * Math.max(0, Math.sin((t / 0.45) * Math.PI)); } g.hop = 0; h.state = 'here'; let out = heading(L, P(w.x, 0, -3)); if (W.hero && flat(W.hero, L) < 1.2) { const m = heading(L, W.hero), e = wrap(out - m); if (Math.abs(e) < 1.3) out = m + (e < 0 ? -1.3 : 1.3); } h.plan = planner(P(L.x, L.y, L.z), door(), exits(P(L.x, L.y, L.z), out));
      if (style === 'muse') { yield* face(heading(L, M), 1); g.want.headTilt = 0.22; yield* wait(W, 0.7); g.want.headTilt = 0; g.want.neck = -0.1; g.want.headNod = -0.16; h.ready = true; g.happy = true; for (let t = 0; t < (o.wait ?? 8) && !h.taken; ) { yield; t += W.dt; g.want.headTilt = 0.14 * Math.sin(t * 2.4); } g.happy = false; g.want.neck = 0; g.want.headNod = 0; g.want.headTilt = 0; if (h.taken) { g.want.jaw = 1; h.state = 'dropped'; yield* wait(W, 0.25); g.want.jaw = 0; g.want.headNod = 0.4; yield* wait(W, 0.35); g.want.headNod = 0; W.signs?.show('heart', () => P(g.pos.x, g.pos.y + 0.33, g.pos.z), { size: 0.12, life: 1.3, rise: 0.25 }); } else yield* put(h); }
      else { yield* face(Math.atan2(cam().x, cam().z), 1.2); for (const [y, s1] of [[0.8, 0.6], [-0.7, 0.75]]) { g.want.headYaw = y; yield* wait(W, s1); } g.want.headYaw = 0; yield* put(h); }
      if (rnd() < 0.6) { g.want.headYaw = 1.0; g.want.headTilt = 0.3; yield* wait(W, 0.7); g.want.headYaw = -0.8; g.want.headTilt = -0.2; yield* wait(W, 0.7); g.want.headYaw = 0; g.want.headTilt = 0; } g.happy = true; g.want.jaw = 1; W.signs?.show('note', () => P(g.pos.x, g.pos.y + 0.36, g.pos.z), { size: 0.13, life: 1.4, rise: 0.25 }); g.want.headNod = -0.4; yield* wait(W, 0.5); g.want.jaw = 0; g.want.headNod = 0; yield* wait(W, 0.25); g.happy = false; // 「クー」
      yield* face(out, 0.8); h.plan = planner(P(L.x, L.y, L.z), door(), exits(P(L.x, L.y, L.z), g.yaw)); // いまの居場所で、もういちど道を選ぶ
      for (let t = 0; t < 0.28; ) { yield; t += W.dt; g.hop = -0.03 * Math.sin((t / 0.28) * Math.PI); g.pitch = damp(g.pitch, -0.25, 6, W.dt); } g.hop = 0; g.want.fold = 0; g.want.amp = 1; g.want.rate = 15; yield* wait(W, 0.16);
    } else { // 飛びながら落とす。ときどき、その場で羽ばたいて下を見る
      { const c = h.plan.route(), e = c.getTangent(1); h.plan = planner(P(goal.x, goal.y, goal.z), door(), exits(P(goal.x, goal.y, goal.z), Math.atan2(e.x, e.z))); h.route = c; } yield* fly(h.route, (u) => (style === 'hover' && u > 0.86 ? lerp(1.95, 0.35, (u - 0.86) / 0.14) : lerp(1.2, 2.05, Math.min(1, u * 6))), (u, dt, q) => { enter(q, u, dt); if (u > 0.35 && !h.saw) { h.saw = true; glance(h); } if (style === 'hover' && u > 0.86) { q.want.amp = 1; q.want.rate = 15; q.pitch = damp(q.pitch, -0.5, 4, dt); q.want.legs = 0.6; q.want.fan = 1; } });
      if (style === 'hover') { for (let t = 0; t < 0.9; ) { yield; t += W.dt; g.pitch = damp(g.pitch, -0.55, 5, W.dt); g.bank = 0.06 * Math.sin(t * 6); g.want.amp = 1; g.want.rate = 15; g.want.neck = 0.45; g.want.headNod = 0.45; g.pos.y += Math.sin(t * 5) * 0.05 * W.dt; } }
      g.want.jaw = 1; h.job = flutter(h, D); h.state = 'falling'; yield* wait(W, 0.05); g.want.neck = 0; g.want.headNod = 0; g.want.legs = 0; g.want.fan = 0; h.shut = W.time + 0.35;
    }
    // 3. 部屋を出て、窓の外へ小さくなっていく
    const from = P(g.pos.x, g.pos.y, g.pos.z); h.leaving = true; 
    yield* fly(h.plan.route(from), (u) => (L ? lerp(0.7, 2.0, smooth(clamp(u * 4))) : 2.0), (u, dt, q) => { if (h.shut && W.time > h.shut) { q.want.jaw = 0; h.shut = 0; } q.want.legs = 0; if (L && u < 0.25) { q.want.amp = 1; q.want.rate = 14; } if (q.pos.z < -3.5) { q.want.tuck = 0.95; q.want.amp = 0.1; } if (q.pos.z < -4.05) { const k = clamp((q.pos.z + 4.42) / 0.37); q.flat = lerp(0.1, 1, k); q.size = lerp(0.74, 1, k); } });
    h.state = h.taken || h.state === 'dropped' ? h.state : 'dropped'; const a0 = P(g.pos.x, g.pos.y, w.z), s2 = rnd() < 0.5 ? 1 : -1, off = curve([a0, P(w.x + s2 * 0.3, 3.35, w.z), P(w.x + s2 * 0.8, 3.45, w.z), P(s2 > 0 ? 4.66 : 2.4, 3.1 + rnd() * 0.3, w.z)]), y0 = g.yaw; g.flat = 0.06;
    for (let t = 0; t < 2; ) { yield; t += W.dt; const u = clamp(t / 2); off.getPoint(smooth(u) * 0.5 + u * 0.5, v1); g.pos.copy(v1); g.pos.z = lerp(w.room, w.z, smooth(clamp(u / 0.14))); g.size = lerp(0.72, 0.08, u ** 0.55); g.yaw = y0 + wrap((s2 * Math.PI) / 2 + Math.PI * (Math.abs(wrap(y0)) > 2 ? 0 : 0) - y0) * smooth(clamp(u * 2.2)); g.want.tuck = 0; g.want.amp = 0.85; g.want.rate = 9; g.pitch = damp(g.pitch, 0, 4, W.dt); g.bank = s2 * -0.4 * Math.sin(u * Math.PI); }
    g.outer.visible = false; h.gone = true;
  }
  function S1(p) { for (let k = 0; k < 3; k++) W.signs?.show('puff', () => P(p.x + Math.sin(k * 2.1) * 0.08, p.y - HIP + 0.02, p.z + Math.cos(k * 2.1) * 0.08), { size: 0.06, life: 0.5, rise: 0.05, drift: P(Math.sin(k * 2.1) * 0.14, 0, Math.cos(k * 2.1) * 0.14) }); }
  function enter(q, u, dt) { const k = clamp((q.pos.z + 4.42) / 0.45); q.flat = Math.max(q.flat, lerp(0.1, 1, k)); q.size = Math.max(q.size, lerp(0.72, 1, k)); q.want.tuck = q.pos.z < -3.6 && u < 0.3 ? 0.9 : 0; if (q.want.tuck) q.want.amp = 0.12; }

  function start(h) { now = h; const styles = { drop: 5, hover: 3, land: 3 }; h.style = h.opts.to === 'muse' && W.hero ? 'muse' : h.opts.style && (styles[h.opts.style] || h.opts.style === 'muse') ? h.opts.style : (() => { const l = Object.entries(styles).filter(([k]) => k !== start.last || rnd() < 0.25); let r = rnd() * l.reduce((s, q) => s + q[1], 0); for (const [k, v] of l) if ((r -= v) <= 0) return k; return 'drop'; })(); start.last = h.style; h.gen = visit(h); }
  function finish(h) { h.done = true; for (const a of h.eyes) if (!a.scene) a.eyes = null; if (now === h) now = null; if (bird) bird.outer.visible = false; h.opts.onDone?.(h); }
  const api = {
    /** ほかの者がよける場所 */
    stages(out) { const h = now; if (h && !h.done && !h.leaving && h.L) out.push({ S: h, x: h.L.x, y: h.L.y, z: h.L.z, r: 0.34, air: false }); else if (h && !h.done && h.D && h.state !== 'dropped') out.push({ S: h, x: h.D.x, y: h.D.y, z: h.D.z, r: 0.12, air: false }); for (const l of letters) if (!l.userData.held && l !== now?.letter) out.push({ S: l, x: l.position.x, y: l.position.y, z: l.position.z, r: 0.06, air: false, flat: true }); return out; },
    get flyer() { return now && bird?.outer.visible && bird.flat > 0.5 ? bird : null; },
    send(opts = {}) {
      const h = { opts, eyes: [], state: 'waiting', style: null, letter: null, gull: null, spot: null, ready: false, done: false, taken: false,
        /** 手紙を受け取る（Muse が取ったとき、画面でさわったとき）。Object3D を返す。あとは呼んだ側のもの */
        take() { h.taken = true; if (h.letter) letters.delete(h.letter); return h.letter; }, /** 手紙を片づける */ remove() { if (h.letter) { letters.delete(h.letter); h.letter.removeFromParent(); } }, /** 手紙を、ここに置く {x, y, z, yaw}（y がなければ床や机の高さ） */ lay(p) { const l = h.letter; if (!l) return null; root.attach(l); l.scale.setScalar(1); l.position.set(p.x, (p.y ?? nav.height(p.x, p.z)) + 0.005, p.z); l.rotation.set(0, p.yaw ?? Math.atan2(cam().x, cam().z), 0); letters.add(l); h.state = 'dropped'; h.spot = { x: p.x, y: l.position.y - 0.005, z: p.z }; return l; },
        /** すぐにやめる。まだ落としていない手紙は、落ちるはずの所に置く（お知らせがなくならないように） */
        cancel(quiet = false) { const i = queue.indexOf(h); if (i >= 0) queue.splice(i, 1); h.gen?.return(); h.job = null; if (!h.done) { if (!quiet && !h.taken && h.state !== 'dropped') { if (!h.letter) { h.letter = makeLetter(T); h.letter.name = 'gull_letter'; h.letter.userData.mail = opts.data ?? null; root.add(h.letter); letters.add(h.letter); onMake?.(h.letter); } const D = place(opts); h.letter.scale.setScalar(1); h.letter.position.set(D.x, D.y + 0.005, D.z); h.letter.rotation.set(0, Math.atan2(cam().x, cam().z), 0); h.state = 'dropped'; h.spot = D; opts.onDrop?.({ letter: h.letter, spot: D, handle: h }); } finish(h); } },
        get lookAt() { return h.taken ? null : h.state === 'falling' || h.state === 'dropped' ? h.letter?.position ?? null : bird && now === h ? bird.pos : null; } };
      if (opts.flight === false) { h.letter = makeLetter(T); h.letter.name = 'gull_letter'; h.letter.userData.mail = opts.data ?? null; root.add(h.letter); onMake?.(h.letter); h.lay(opts.at?.y !== undefined ? opts.at : place(opts)); h.done = true; return h; } // 飛ばずに、もう落ちている
      queue.push(h); return h;
    },
    prepare() { if (!bird) make(); return bird.outer; }, get busy() { return !!now; }, get waiting() { return queue.length; }, set onMake(f) { onMake = f; if (f && bird) f(bird.outer); },
    letters: () => [...letters], pick(ray) { let best = null, m = 1e9; for (const l of letters) { const c = v1.copy(l.position); ray.ray.closestPointToPoint(c, v2); const d = v2.distanceTo(c); if (d < 0.13 && d < m) { m = d; best = l; } } return best; },
    update(dt) { if (!now && queue.length) start(queue.shift()); if (!now) return; const h = now; h.plan?.step(2); const end = h.gen.next().done; if (bird) { pose(dt); if (['coming', 'here'].includes(h.state) && !h.taken && h.letter) { bird.outer.updateMatrixWorld(true); hang(h, dt); } } if (h.job && h.job.next().done) h.job = null; if (end && !h.job) finish(h); },
    dispose() { now?.cancel(true); queue.length = 0; for (const l of letters) l.removeFromParent(); letters.clear(); bird?.outer.removeFromParent(); for (const o of bird?.own ?? []) o.dispose(); },
  };
  return api;
}
