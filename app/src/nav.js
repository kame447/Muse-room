// 歩く道：家具をよけ、段差は踏み段だけを通る。場所と家具の足もとは models/room_layout.json（anchors, blocked, levels, platform_step）。
export function createNav(T, layout, { radius = 0.29 } = {}) {
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const CELL = 0.08, { minX, maxX, minY, maxY } = layout.room, minZ = -maxY, maxZ = -minY;
  const NX = Math.round((maxX - minX) / CELL), NZ = Math.round((maxZ - minZ) / CELL);
  const shapes = Object.entries(layout.blocked), levels = layout.levels;
  const step = layout.platform_step.three.position, plat = levels.platform.at, stepAt = levels.platform_step.at;
  const inside = ([a, b, c, d], x, z, grow = 0) => (d === undefined ? Math.hypot(x - a, z - b) < c + grow : x > a - grow && x < c + grow && z > b - grow && z < d + grow);
  const onPlatform = p => p.x < plat[2] && p.z < plat[3];
  const floor = p => {
    let y = 0;
    for (const k in levels) if (inside(levels[k].at, p.x, p.z)) y = Math.max(y, levels[k].y);
    return y;
  };
  // how far each cell is from the nearest thing in the way
  const clear = new Float32Array(NX * NZ);
  const gap = ([a, b, c, d], x, z) => (d === undefined ? Math.hypot(x - a, z - b) - c : Math.hypot(Math.max(a - x, 0, x - c), Math.max(b - z, 0, z - d)) || -Math.min(x - a, c - x, z - b, d - z));
  function map() {
    const boxes = shapes.filter(([, s]) => s.length === 4).map(([, s]) => s), rounds = shapes.filter(([, s]) => s.length === 3).map(([, s]) => s);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const x = minX + (i + 0.5) * CELL, z = minZ + (j + 0.5) * CELL;
      let d = Math.min(x - minX, maxX - x, z - minZ, maxZ - z) - 0.02;
      for (let q = 0; q < rounds.length; q++) { const s = rounds[q], a = x - s[0], b = z - s[1], v = Math.sqrt(a * a + b * b) - s[2]; if (v < d) d = v; }
      for (let q = 0; q < boxes.length; q++) { const s = boxes[q], a = s[0] - x > x - s[2] ? s[0] - x : x - s[2], b = s[1] - z > z - s[3] ? s[1] - z : z - s[3], v = a > 0 ? (b > 0 ? Math.sqrt(a * a + b * b) : a) : b > 0 ? b : a > b ? a : b; if (v < d) d = v; }
      // the edge of the platform is a wall from both sides; only the step leads up
      d = Math.min(d, x < plat[2] ? Math.abs(z - plat[3]) : 9, z < plat[3] ? Math.abs(x - plat[2]) : 9);
      clear[j * NX + i] = d;
    }
  }
  map();
  const cell = (x, z) => [Math.min(NX - 1, Math.max(0, Math.floor((x - minX) / CELL))), Math.min(NZ - 1, Math.max(0, Math.floor((z - minZ) / CELL)))];
  const room = (x, z) => { const [i, j] = cell(x, z); return clear[j * NX + i]; };
  const extra = [];                                 // things that come and go: { x, z, r }
  const roomFor = (x, z) => { let d = room(x, z); for (const e of extra) d = Math.min(d, Math.hypot(x - e.x, z - e.z) - e.r); return d; };

  function search(from, to, need) {                 // A* over the cells of one level
    const [si, sj] = cell(from.x, from.z), [ti, tj] = cell(to.x, to.z), N = NX * NZ;
    const cost = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), shut = new Uint8Array(N);
    const heap = [], push = (f, n) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[m][0]) m = c; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top[1]; };
    const goal = tj * NX + ti, h = n => Math.hypot((n % NX) - ti, Math.floor(n / NX) - tj);
    const near = n => Math.min(Math.hypot((n % NX) - si, Math.floor(n / NX) - sj), Math.hypot((n % NX) - ti, Math.floor(n / NX) - tj)) * CELL < 0.62;   // places beside furniture are tight at both ends
    cost[sj * NX + si] = 0; push(0, sj * NX + si);
    while (heap.length) {
      const n = pop();
      if (n === goal) break;
      if (shut[n]) continue; shut[n] = 1;
      const i = n % NX, j = Math.floor(n / NX);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= NX || b >= NZ) continue;
        const m = b * NX + a; if (shut[m]) continue;
        const d = roomFor(minX + (a + 0.5) * CELL, minZ + (b + 0.5) * CELL);
        if (d < (near(m) ? Math.min(need, 0.02) : need) && m !== goal) continue;
        const c = cost[n] + Math.hypot(di, dj) * (1 + Math.max(0, 0.55 - d) * 2.6);
        if (c < cost[m]) { cost[m] = c; came[m] = n; push(c + h(m), m); }
      }
    }
    if (came[goal] < 0 && goal !== sj * NX + si) return null;
    const line = [V(to.x, 0, to.z)];
    for (let n = came[goal]; n >= 0 && came[n] >= 0; n = came[n]) line.push(V(minX + ((n % NX) + 0.5) * CELL, 0, minZ + (Math.floor(n / NX) + 0.5) * CELL));
    line.push(V(from.x, 0, from.z));
    return line.reverse();
  }
  const free = (a, b, need) => { const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(L / 0.05); for (let i = 1; i < n; i++) { const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, end = Math.min(t, 1 - t) * L; if (roomFor(x, z) < Math.min(need, 0.02 + end)) return false; } return true; };
  function smooth(line, need) {
    const pulled = [line[0]]; // pull the string tight
    for (let i = 0; i < line.length - 1;) { let j = line.length - 1; while (j > i + 1 && !free(line[i], line[j], need + 0.04)) j--; pulled.push(line[j]); i = j; }
    let p = pulled.map(w => w.clone());           // and round the corners
    { const q = [p[0]]; for (let i = 1; i < p.length; i++) { const n = Math.max(1, Math.round(p[i].distanceTo(p[i - 1]) / 0.45)); for (let j = 1; j <= n; j++) q.push(p[i - 1].clone().lerp(p[i], j / n)); } p = q; }
    for (let k = 0; k < 2; k++) { const q = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; if (i > 0) q.push(a.clone().lerp(b, 0.25)); if (i < p.length - 2) q.push(a.clone().lerp(b, 0.75)); } q.push(p[p.length - 1]); p = q; }
    const a = p[0], z = p[p.length - 1];                     // rounding cuts corners: push what came too near to a thing back out
    for (let k = 0; k < 14; k++) for (let i = 1; i < p.length - 1; i++) {
      const w = p[i], end = Math.min(w.distanceTo(a), w.distanceTo(z)), want = Math.min(need, 0.05 + end * 0.6), d = roomFor(w.x, w.z);
      if (d >= want) continue;
      const e = CELL, gx = roomFor(w.x + e, w.z) - roomFor(w.x - e, w.z), gz = roomFor(w.x, w.z + e) - roomFor(w.x, w.z - e), g = Math.hypot(gx, gz) || 1, by = Math.min(0.04, want - d);
      w.x += (gx / g) * by; w.z += (gz / g) * by;
    }
    for (let k = 0; k < 2; k++) for (let i = 1; i < p.length - 1; i++) { p[i].x = p[i].x * 0.5 + (p[i - 1].x + p[i + 1].x) * 0.25; p[i].z = p[i].z * 0.5 + (p[i - 1].z + p[i + 1].z) * 0.25; }
    return p;
  }
  function flat(from, to) { for (const need of [radius + 0.08, radius, radius * 0.7, 0.08]) { const line = search(from, to, need); if (line) return smooth(line, Math.min(need, radius)); } return [V(from.x, 0, from.z), V(to.x, 0, to.z)]; }

  // the two sides of the step: step_up goes 0.4 forward and 0.2 up, twice; step_down 0.46 forward and wants the edge about 0.12 in front of the feet
  const low = V(step[0], 0, stepAt[3] + 0.15), high = V(step[0], 0.4, stepAt[3] + 0.15 - 0.8);
  const edge = V(step[0], 0.4, stepAt[3] - 0.55), landed = V(step[0], 0, edge.z + 0.92);
  /** What lies between two places: [{ walk: points }, { climb: 'up' | 'down', from, yaw }, { walk }] */
  function route(from, to) {
    const a = onPlatform(from), b = onPlatform(to);
    if (a === b) return [{ walk: flat(from, to) }];
    return b ? [{ walk: flat(from, low) }, { climb: 'up', from: low.clone(), yaw: Math.PI }, { walk: flat(high, to) }]
      : [{ walk: flat(from, edge) }, { climb: 'down', from: edge.clone(), yaw: 0 }, { walk: flat(landed, to) }];
  }
  /** A free spot somewhere: within `r` of `near`, or anywhere on the floor. */
  function anywhere(rnd, { near, r = 1.2, need = 0.45, min = 0 } = {}) {
    for (let k = 0; k < 80; k++) {
      let x, z;
      if (near) { const a = rnd() * Math.PI * 2, d = min + (r - min) * Math.sqrt(rnd()); x = near.x + Math.cos(a) * d; z = near.z + Math.sin(a) * d; } else { x = minX + rnd() * (maxX - minX); z = minZ + rnd() * (maxZ - minZ); }
      if (x < minX + 0.4 || x > maxX - 0.4 || z < minZ + 0.4 || z > maxZ - 0.5) continue;
      if (roomFor(x, z) > need && (!near || onPlatform(near) === onPlatform({ x, z }))) return V(x, 0, z);
    }
    return near ? V(near.x, 0, near.z) : V(1, 0, 2.6);
  }
  return { floor, route, anywhere, onPlatform, room: roomFor, extra, size: [NX, NZ, CELL], clear, minX, minZ };
}
