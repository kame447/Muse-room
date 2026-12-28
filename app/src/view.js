// カメラと指。どこでも近くで見られ、Museや生き物は追いかけて正面から映す。
//   1本指: 回す   2本指: 広げた所へ寄る、ずらす   2回タップ: 家具や床ならそこへ、Museや生き物なら追いかける。もう一度で全体へ
//   1回タップ: さわった物を onTap に渡す   Museを押さえてから動かす: なでる
const TAU = Math.PI * 2;
export function createView(T, { camera, dom, room, life, devices = [], peep, on = {} }) {
  const { damp, clamp, smoothstep } = T.MathUtils, V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const CENTER = V(-0.15, 1.75, -0.15), HOME = { yaw: 0.75, pitch: 0.63 };
  const now = { at: CENTER.clone(), yaw: HOME.yaw, pitch: HOME.pitch, size: 8 };       // what the camera shows; size = half the height in Muse heights
  const goal = { at: CENTER.clone(), yaw: HOME.yaw, pitch: HOME.pitch, size: 8 };
  const speed = { at: V(), yaw: 0, pitch: 0, size: 0 };
  const me = { mode: 'whole', who: null, now, goal, near: 0, moving: 0, laptopness: 0, userUntil: 0, time: 0 };
  let W = 1, H = 1, frame = { bottom: 0, scale: 1 }, cover = { bottom: 0, scale: 1 }, ownSize = null, turning = false, offFor = 0, back = null;
  const aspect = () => W / H, wholeSize = () => Math.max(6.1, 6.9 / aspect()), followSize = () => Math.max(1.08, 1.12 / aspect());
  const dir = (yaw, pitch) => V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));

  // ---------------------------------------------------------------- from which side: she is shown from the front, unless something large is there
  // yaw is measured from her front, in radians: 0 = face to face, + = from her left. Two angles: the nearer one is taken.
  const SPOTS = {
    work: { yaw: [0.86, -0.86], pitch: 0.34, y: 0.02 }, meal: { yaw: [0.85, -0.85], pitch: 0.28 }, sofa: { yaw: [0.3, -0.3], pitch: 0.24 }, floor: { yaw: [0.3, -0.3], pitch: 0.3 },
    bed: { yaw: [0.35, -0.35], pitch: 0.36 }, lie: { yaw: [0.55, -0.55], pitch: 0.72, size: 1.1 }, window: { yaw: [1.95], pitch: 0.2, size: 1.3 }, aquarium: { yaw: [1.7, -1.7], pitch: 0.2, size: 1.25 },
    water: { yaw: [0.95, -0.95], pitch: 0.24, size: 1.1 }, cook: { yaw: [-1.78], pitch: 0.4, size: 1.15, keep: /^kitchen/ }, stand: { yaw: [0.3, -0.3], pitch: 0.2 },
  };
  const spotOf = () => SPOTS[life.posture === 'lie' ? 'lie' : life.posture !== 'stand' ? life.seat : life.getDown || (life.action === 'cook' && life.climbing) ? 'cook' : ({ window: 'window', aquarium: 'aquarium', water: 'water' })[life.action] && !/walk|turn/.test(life.body.clip?.name ?? '') ? life.action : 'stand'] ?? SPOTS.stand;
  const p1 = V(), p2 = V();
  function actorPoint(name, out) {
    if (name === 'Muse') { life.body.bones.chest.getWorldPosition(out); out.y += life.posture === 'lie' ? 0.12 : 0.08; return out; }
    const o = life.actors[name] ?? life.friends?.actors?.[name]; if (!o) return null; o.getWorldPosition(out); out.y += /jelly|sea|fish/.test(name) ? 0.05 : 0.13; return out;
  }
  const facing = name => (name === 'Muse' ? life.body.root.rotation.y + (life.posture === 'lie' ? clipTurn() : 0) : (life.actors[name] ?? life.friends?.actors?.[name])?.rotation.y ?? 0);
  const fwd = V(); const clipTurn = () => { const c = life.body.bones.chest; fwd.set(0, 0, 1).transformDirection(c.matrixWorld); return Math.hypot(fwd.x, fwd.z) < 0.35 ? 0 : wrap(Math.atan2(fwd.x, fwd.z) - life.body.root.rotation.y); };

  // ---------------------------------------------------------------- walls give way when the camera stands behind them
  const walls = [];
  room.updateMatrixWorld(true);
  room.traverse(node => {
    if (/^wall_left/.test(node.name)) walls.push([node, 'x']);
    if (/^(wall_back|room_window)/.test(node.name)) walls.push([node, 'z']);
    if (/^(wall_decor|devices)/.test(node.name)) for (const item of node.children) { const c = new T.Box3().setFromObject(item).getCenter(V()); if (Math.abs(c.x + 5) < 0.6) walls.push([item, 'x']); else if (Math.abs(c.z + 4.5) < 0.6) walls.push([item, 'z']); }
    if (/^(hanging_plant|pendant_lamp|kitchen)/.test(node.name)) walls.push([node, 'behind']);
  });
  function cutaway() {
    const d = dir(now.yaw, now.pitch);
    for (const [node, axis] of walls) node.visible = axis === 'behind' ? d.z > -0.55 : d[axis] >= -0.04;
  }

  // ---------------------------------------------------------------- what is under a finger
  const ray = new T.Raycaster(); ray.layers.enable(1); const ndc = new T.Vector2(), sphere = new T.Sphere(), hitAt = V(), solid = [];
  room.traverse(o => { if (o.isMesh && !o.isInstancedMesh && !/^fx_|glass|glint|mote|sparkle|water|sea_|light|ray|beam/.test(o.name) && o.raycast === T.Mesh.prototype.raycast) solid.push(o); });
  const seen = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  const aimAt = (x, y) => { const r = dom.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); return ray; };
  const BODY = [['head', 'head', [0, 0.13, 0.02], 0.27], ['chest', 'body', [0, -0.02, 0], 0.27], ['hips', 'body', [0, 0.02, 0], 0.27], ['grip_L', 'hand', [0, 0, 0], 0.085], ['grip_R', 'hand', [0, 0, 0], 0.085], ['foot_L', 'foot', [0, 0, 0.02], 0.1], ['foot_R', 'foot', [0, 0, 0.02], 0.1]].filter(([b]) => life.body.bones[b]);
  function museAt() { // simple balls round her bones: quick, and a little generous for a finger
    let best = null; const front = V(0, 0, 1).transformDirection(life.body.bones.chest.matrixWorld);
    for (const [bone, part, off, r] of BODY) {
      life.body.bones[bone].getWorldPosition(sphere.center); if (/head/.test(bone)) sphere.center.y += off[1]; sphere.radius = r;
      const p = ray.ray.intersectSphere(sphere, hitAt); if (!p) continue;
      const far = p.distanceTo(ray.ray.origin); if (best && far > best.far) continue;
      const out = p.clone().sub(sphere.center).normalize(), before = out.dot(front);
      best = { kind: 'muse', name: 'Muse', far, point: p.clone(), part: part === 'body' ? (before < -0.15 ? 'shell' : 'tummy') : part === 'head' && before > 0.45 && out.y < -0.1 ? 'cheek' : part };
    }
    return best;
  }
  function creatureAt() {
    const hit = life.friends?.pick?.(ray); if (hit) return { kind: 'creature', name: typeof hit === 'string' ? hit : hit.name, far: hit.far ?? 0, point: hit.point };
    return null;
  }
  function deviceAt() {
    let best = null;
    for (const [name, nodes] of devices) for (const node of nodes) { if (!seen(node)) continue; const h = ray.intersectObject(node, true)[0]; if (h && (!best || h.distance < best.far)) best = { kind: 'device', name, far: h.distance, point: h.point, node }; }
    return best;
  }
  /** The first solid thing of the room that is not cut away at the moment. */
  function roomAt() {
    const list = solid.filter(seen), hits = ray.intersectObjects(list, false), s = peep.sets.room, k = s.uPeep.value;
    for (const h of hits) {
      if (peep.gone(h.point)) continue;
      if (k.x > 0.5) { p1.copy(h.point).applyMatrix4(camera.matrixWorldInverse); if (s.uPeepAt.value.z + p1.z > k.w && Math.hypot(p1.x - s.uPeepAt.value.x, p1.y - s.uPeepAt.value.y) < k.y) continue; }
      return { kind: 'room', name: h.object.parent?.name || h.object.name, far: h.distance, point: h.point };
    }
    return null;
  }
  const what = (x, y) => { aimAt(x, y); const m = museAt(), c = creatureAt(), d = deviceAt(); if (c && (!m || c.far < m.far)) return c; if (m) return m; if (d) { const r = roomAt(); if (!r || r.far > d.far - 0.15) return d; return r; } return roomAt() ?? { kind: 'none' }; };
  me.what = what;

  // ---------------------------------------------------------------- how low it may go: near the front of the room a low camera would show the cut edge of the floor
  /** The lowest angle that keeps the edge below `part` of the free half of the picture; never asks for more than `most`. */
  function lowest(part, most) {
    const a = goal.at, sx = Math.sin(goal.yaw), cz = Math.cos(goal.yaw), out = Math.min(sx > 0.02 ? (5 - a.x) / sx : sx < -0.02 ? (-5.2 - a.x) / sx : 99, cz > 0.02 ? (4.5 - a.z) / cz : cz < -0.02 ? (-4.7 - a.z) / cz : 99);
    const h = goal.size / cover.scale, want = (h - lift(h)) * part, R = Math.hypot(a.y, out); if (want >= R) return most;
    return clamp(Math.asin(clamp(want / R, -1, 1)) - Math.atan2(a.y, out), 0.05, most);
  }

  // ---------------------------------------------------------------- where the camera goes
  const BOX = new T.Box3(V(-4.7, 0, -4.3), V(4.7, 2.9, 4.4));
  me.whole = () => { me.mode = 'whole'; me.who = null; ownSize = null; goal.at.copy(CENTER); goal.size = wholeSize(); goal.yaw = now.yaw + wrap(HOME.yaw - now.yaw); goal.pitch = HOME.pitch; on.change?.(me.mode); };
  me.goTo = (point, size) => { me.mode = 'free'; me.who = null; BOX.clampPoint(point, goal.at); goal.size = size ?? Math.max(1.35, 1.35 / aspect()); goal.yaw = now.yaw; goal.pitch = clamp(now.pitch, 0.2, 0.75); on.change?.(me.mode); };
  me.follow = name => { me.mode = 'follow'; me.who = name; ownSize = null; me.userUntil = 0; turning = true; offFor = 9; on.change?.(me.mode, name); };
  /** The view of the computer's screen. screen: { center, normal, size }. */
  me.laptop = screen => {
    if (!screen) { if (me.mode !== 'laptop') return; me.mode = back.mode; me.who = back.who; Object.assign(goal, { yaw: back.yaw, pitch: back.pitch, size: back.size }); goal.at.copy(back.at); on.change?.(me.mode); return; }
    if (me.mode !== 'laptop') back = { mode: me.mode, who: me.who, yaw: goal.yaw, pitch: goal.pitch, size: goal.size, at: goal.at.clone() };
    const c = V().fromArray(screen.center), n = V().fromArray(screen.normal).normalize(), [across, tall] = screen.size;       // from room_layout.json
    me.mode = 'laptop'; goal.at.copy(c); goal.yaw = now.yaw + wrap(Math.atan2(n.x, n.z) - now.yaw); goal.pitch = Math.asin(clamp(n.y, -0.9, 0.9));
    goal.size = Math.min(across / 2 / aspect(), tall / 2) * 0.96; on.change?.(me.mode);
  };
  /** What to remember of the view, and how to begin with it again. Someone else's place may have changed, so only Muse is followed at once. */
  me.memo = () => ({ mode: me.mode, who: me.who, own: ownSize });
  me.recall = v => {
    if (!v || !Array.isArray(v.at)) return;
    if (v.mode === 'follow' && v.who === 'Muse') { me.follow('Muse'); ownSize = v.own; turning = false; offFor = 0; goal.yaw = now.yaw = v.yaw; goal.pitch = now.pitch = v.pitch; me.userUntil = me.time + 3; me.update(0); }
    else if (v.mode === 'whole') { goal.yaw = v.yaw; goal.pitch = v.pitch; }
    else { me.goTo(p1.fromArray(v.at), clamp(v.size, 0.3, wholeSize())); goal.yaw = v.yaw; goal.pitch = v.pitch; }
    me.jump(); place();
  };
  me.size = s => { ownSize = s; };                      // how near to follow, in Muse heights (half the picture); null = by itself
  me.toggle = () => (me.mode === 'whole' ? me.follow('Muse') : me.whole());
  /** How much of the picture the sheet or the tide covers (0 to 1), and whether that has come to rest. */
  Object.defineProperties(me, { under: { get: () => frame.bottom / Math.max(1, H) }, settled: { get: () => Math.abs(cover.bottom - frame.bottom) < 1.5 && Math.abs(cover.scale - frame.scale) < 0.004 } });
  me.frame = f => { frame = { bottom: f.bottom ?? 0, scale: f.scale ?? 1 }; };
  me.resize = (w, h) => { W = w; H = h; if (me.mode === 'whole') { goal.size = wholeSize(); if (!me.time) now.size = goal.size; } };
  me.jump = () => { now.at.copy(goal.at); now.yaw = goal.yaw; now.pitch = goal.pitch; now.size = goal.size; for (const k of ['yaw', 'pitch', 'size']) speed[k] = 0; speed.at.set(0, 0, 0); };
  me.locate = (point, up = 0) => { p2.copy(point); p2.y += up; p2.project(camera); if (Math.abs(p2.x) > 1.05 || Math.abs(p2.y) > 1.05) return null; const r = dom.getBoundingClientRect(); return { x: r.left + (p2.x + 1) / 2 * r.width, y: r.top + (1 - p2.y) / 2 * r.height }; };
  me.pxPerUnit = () => H / (camera.top - camera.bottom);

  // a spring without overshoot; keeps its speed when the goal moves, so nothing ever starts with a jerk
  const spring = (x, v, to, t, dt) => { const w = 2 / t, k = Math.exp(-w * dt), d = x - to, a = (v + w * d) * dt; return [to + (d + a) * k, (v - w * a) * k]; };
  /** While Muse is being followed, nobody who swims hangs between her and whoever watches: they drift aside, the nearer way. */
  const toMe = new T.Vector3(), aside = new T.Vector3(), her = new T.Vector3(), LANE = 0.62;
  function lane(dt) {
    if (!dt || me.mode !== 'follow' || me.who !== 'Muse' || me.near < 0.4) return;
    const all = life.friends?._world?.agents; if (!all) return;
    camera.getWorldDirection(toMe).negate(); life.body.bones.head.getWorldPosition(her); her.y -= 0.16;
    for (const a of all) {
      if (!a.K?.swims || a.scene || !a.v3 || !a.pos) continue;
      aside.set(a.pos.x - her.x, a.pos.y + 0.05 - her.y, a.pos.z - her.z); const on = aside.dot(toMe); if (on < 0.12 || on > 4) continue;
      aside.addScaledVector(toMe, -on); const d = aside.length(), r = LANE + (a.K.r ?? 0.1); if (d > r) continue;
      if (aside.y < 0) aside.y *= 0.3; aside.y += 0.02; if (Math.hypot(aside.x, aside.z) < 0.04) { aside.x += toMe.z * 0.1 * (a.index % 2 ? 1 : -1); aside.z -= toMe.x * 0.1 * (a.index % 2 ? 1 : -1); }
      a.v3.addScaledVector(aside.normalize(), Math.min(1, (r - d) / 0.3) * (me.push ?? 5) * dt);
    }
  }
  me.update = dt => {
    lane(dt);
    me.time += dt; me.dt = dt;
    if (me.mode === 'follow') {
      const p = actorPoint(me.who, p1); if (!p) me.whole(); else {
        goal.at.copy(p); BOX.clampPoint(goal.at, goal.at);
        const spot = me.who === 'Muse' ? (life.climbing && life.posture !== 'stand' ? { ...spotOf(), yaw: [0.62, -0.62], pitch: 0.3 } : spotOf()) : { yaw: [0.25, -0.25], pitch: 0.26, size: 0.5 };
        goal.at.y += spot.y ?? 0;
        goal.size = ownSize ?? followSize() * (spot.size ?? 1);
        if (me.who === 'Muse' && life.wantsEye > life.time && !fingers.size && me.time > me.userUntil - 6) { me.userUntil = 0; turning = true; offFor = 9; }      // she speaks and can't turn that far: the camera comes round
        if (me.time > me.userUntil && !fingers.size) {
          const f = facing(me.who), best = spot.yaw.map(a => f + a).reduce((a, b) => (Math.abs(wrap(b - goal.yaw)) < Math.abs(wrap(a - goal.yaw)) - 0.12 ? b : a)), off = wrap(best - goal.yaw);
          // she may turn a little without the camera moving; only when it lasts does it come round, gently
          offFor = Math.abs(off) > (/walk|turn/.test(life.body.clip?.name ?? '') ? 0.62 : 0.3) ? offFor + dt : 0;
          if (offFor > 0.9) turning = true;
          if (turning) { goal.yaw += clamp(off * 1.5, -0.85, 0.85) * dt; if (Math.abs(off) < 0.06) turning = false; }
          goal.pitch = damp(goal.pitch, Math.max(spot.pitch, lowest(0.8, 0.4)), 0.9, dt);
        }
      }
    }
    const lap = me.mode === 'laptop', soft = lap ? 0.5 : me.mode === 'follow' ? 0.55 : 0.5, held = pinch !== null;
    if (held) { speed.at.set(0, 0, 0); speed.size = speed.yaw = speed.pitch = 0; }
    else {
      for (const k of ['x', 'y', 'z']) [now.at[k], speed.at[k]] = spring(now.at[k], speed.at[k], goal.at[k], soft, dt);
      let l; [now.yaw, speed.yaw] = spring(now.yaw, speed.yaw, goal.yaw, dragging ? 0.07 : lap ? 0.5 : 0.45, dt); [now.pitch, speed.pitch] = spring(now.pitch, speed.pitch, goal.pitch, dragging ? 0.07 : 0.5, dt);
      [l, speed.size] = spring(Math.log(now.size), speed.size, Math.log(goal.size), lap ? 0.6 : 0.5, dt); now.size = Math.exp(l);
    }
    cover.bottom = damp(cover.bottom, frame.bottom, 9, dt); cover.scale = damp(cover.scale, frame.scale, 9, dt);
    me.moving = speed.at.length() / now.size + Math.abs(speed.yaw) + Math.abs(speed.pitch) + Math.abs(speed.size);
    me.near = 1 - smoothstep(now.size / wholeSize(), 0.28, 0.6);
    me.laptopness = damp(me.laptopness, lap ? 1 : 0, lap ? 5 : 4, dt);
    place();
  };
  function place() {
    const h = now.size / cover.scale, a = aspect(), up = lift(h);
    camera.top = h - up; camera.bottom = -h - up; camera.right = h * a; camera.left = -h * a; camera.zoom = 1;
    camera.position.copy(now.at).addScaledVector(dir(now.yaw, now.pitch), 22); camera.up.set(0, 1, 0); camera.lookAt(now.at);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    cutaway();
    const lap = me.laptopness, muse = me.mode === 'follow' && me.who === 'Muse' ? me.near * smoothstep(Math.abs(wrap(now.yaw - facing('Muse'))), 1.75, 2.1) : 0;     // the hole is for looking from behind; from the front nothing is in the way
    const small = me.mode === 'follow' && me.who !== 'Muse';
    peep.aim(camera, now.at, me.dt ?? 0, { room: Math.max(small ? me.near : muse, smoothstep(lap, 0.15, 0.8)), cast: smoothstep(lap, 0.15, 0.8), inner: T.MathUtils.lerp(small ? 0.24 : 0.48, 6, lap), outer: T.MathUtils.lerp(small ? 0.28 : 0.54, 7, lap), gap: T.MathUtils.lerp(small ? 0.16 : 0.42, 0.03, lap), keep: me.mode === 'follow' && me.who === 'Muse' ? spotOf().keep : null, clear: me.near < 0.3 ? 0 : me.mode === 'follow' ? 2 : me.mode === 'free' ? 1 : 0 });
  }
  const lift = h => (cover.bottom / Math.max(1, H)) * h;      // the picture moves up by half of what the bottom covers
  me.place = place;

  // ---------------------------------------------------------------- fingers
  const fingers = new Map(); let pinch = null, dragging = false, start = null, last = null, stroke = null, holdTimer = 0, tapWait = 0;
  const unit = () => (camera.top - camera.bottom) / H;
  /** The middle of the picture stays on the room, also when the fingers are beside it: nobody can zoom into the empty ground around. */
  const IN = new T.Box3(V(-4.3, 0.1, -4), V(4.3, 2.6, 4)), eye = new T.Ray(), hitBox = V(), from = V();
  function inside(at) {
    if (![at.x, at.y, at.z].every(Number.isFinite)) { at.copy(CENTER); return at; }
    const d = dir(now.yaw, now.pitch), on = p => { eye.origin.copy(p).addScaledVector(d, 30); eye.direction.copy(d).negate(); return !!eye.intersectBox(IN, hitBox); };
    if (on(at)) return at;
    let out = 0, k = 1; from.copy(at); for (let i = 0; i < 9; i++) { const m = (out + k) / 2; if (on(p2.copy(from).lerp(CENTER, m))) k = m; else out = m; }
    return at.copy(from).lerp(CENTER, k);
  }
  function zoomAt(x, y, size, P) { // keep the point P of the room under the finger
    if (![x, y, size].every(Number.isFinite)) return;
    size = clamp(size, 0.28, wholeSize() * 1.12);
    const r = dom.getBoundingClientRect(), h = size / cover.scale, mx = (((x - r.left) / W) * 2 - 1) * h * aspect(), my = (1 - ((y - r.top) / H) * 2) * h - lift(h);
    const right = p1.setFromMatrixColumn(camera.matrixWorld, 0).clone(), up = p2.setFromMatrixColumn(camera.matrixWorld, 1).clone(), rel = P.clone().sub(now.at);
    now.at.addScaledVector(right, rel.dot(right) - mx).addScaledVector(up, rel.dot(up) - my); now.size = size;
    const w = smoothstep(size / wholeSize(), 0.72, 1); now.at.lerp(CENTER, w * 0.5); inside(now.at);
    goal.at.copy(now.at); goal.size = size; goal.yaw = now.yaw; goal.pitch = now.pitch;
  }
  /** After moving the picture: the thing in the middle becomes the point to turn round. */
  function settle() {
    if (me.mode === 'follow') return;
    if (now.size > wholeSize() * 0.82) { me.whole(); goal.yaw = now.yaw; goal.pitch = now.pitch; return; }
    ndc.set(0, (0 - (camera.top + camera.bottom) / 2) / ((camera.top - camera.bottom) / 2)); ray.setFromCamera(ndc, camera);
    const d = dir(now.yaw, now.pitch), h = roomAt(), depth = h ? h.point.clone().sub(now.at).dot(d) : 0;
    now.at.addScaledVector(d, depth); goal.at.copy(now.at); BOX.clampPoint(goal.at, goal.at); me.mode = 'free'; on.change?.(me.mode);
  }
  const middle = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)) }; };
  const pointUnder = (x, y) => { aimAt(x, y); const h = roomAt(); return h ? h.point.clone() : ray.ray.at(22, V()); };
  function begin(e) {
    if (me.mode === 'laptop') return;
    if (e.pointerType === 'mouse' && e.button === 1) e.preventDefault();
    if (e.isPrimary && fingers.size) { fingers.clear(); pinch = null; dragging = false; endStroke(); }          // a finger whose end never arrived must not count as the second one
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { dom.setPointerCapture?.(e.pointerId); } catch {}
    if (fingers.size === 2) {
      cancelHold(); endStroke(); dragging = false; start = null; const m = middle();
      pinch = { ...m, size: now.size, P: me.mode === 'follow' ? null : pointUnder(m.x, m.y), moved: 0, x0: m.x, y0: m.y };
      if (!pinch.P) pinch.P = pointUnder(m.x, m.y);
      on.touching?.(); return;
    }
    if (fingers.size > 2) return;
    start = { x: e.clientX, y: e.clientY, t: performance.now(), pan: e.button === 2 || e.button === 1 || e.shiftKey, moved: false };
    if (start.pan) { start.P = pointUnder(e.clientX, e.clientY); return; }
    aimAt(e.clientX, e.clientY); const m = museAt(), c = creatureAt();
    if (m && !(c && c.far < m.far)) holdTimer = setTimeout(() => { if (!start || start.moved) return; stroke = { part: m.part, run: 0, x: start.x, y: start.y, point: m.point }; dom.style.cursor = 'grabbing'; on.stroke?.(m.part, 0, m.point); }, 230);
  }
  const cancelHold = () => { clearTimeout(holdTimer); holdTimer = 0; };
  function endStroke() { if (stroke) { on.strokeEnd?.(); stroke = null; dom.style.cursor = ''; } }
  function move(e) {
    const f = fingers.get(e.pointerId); if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
    if (pinch && fingers.size >= 2) {
      const m = middle(); pinch.moved = Math.max(pinch.moved, Math.hypot(m.x - pinch.x0, m.y - pinch.y0));
      const size = pinch.size * pinch.d / m.d; on.touching?.();
      if (me.mode === 'follow' && pinch.moved < 46) { ownSize = clamp(size, 0.3, wholeSize()); goal.size = now.size = ownSize; if (ownSize > wholeSize() * 0.8) me.whole(); return; }
      if (me.mode === 'follow') { me.mode = 'free'; me.who = null; pinch.P = pointUnder(m.x, m.y); pinch.size = now.size * m.d / pinch.d; on.change?.(me.mode); }
      if (me.mode === 'whole') { me.mode = 'free'; on.change?.(me.mode); }
      zoomAt(m.x, m.y, size, pinch.P); return;
    }
    if (!start) return;
    const far = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (stroke) { stroke.run += Math.hypot(dx, dy); if (stroke.run > 70) { stroke.run = 0; aimAt(e.clientX, e.clientY); const m = museAt(); if (m) { stroke.part = m.part; on.stroke?.(m.part, 1, m.point); } } return; }
    if (!start.moved && far > 10) { start.moved = true; cancelHold(); dragging = !start.pan; on.drag?.(); }
    if (!start.moved) return;
    on.touching?.();
    if (start.pan) { if (me.mode !== 'free') { me.mode = 'free'; me.who = null; on.change?.(me.mode); } zoomAt(e.clientX, e.clientY, now.size, start.P); return; }
    const k = (Math.PI * 1.15) / Math.min(W, 900);
    goal.yaw -= dx * k; goal.pitch = clamp(goal.pitch + dy * k * 0.8, lowest(0.92, 0.36), 1.5); me.userUntil = me.time + 8; turning = false; offFor = 0;
  }
  let lastTap = null;
  function finish(e) {
    if (!fingers.delete(e.pointerId)) return;
    cancelHold();
    if (pinch) { if (fingers.size < 2) { if (me.mode !== 'follow') settle(); pinch = null; start = null; } return; }
    const s = start; start = null; dragging = false;
    if (stroke) { endStroke(); return; }
    if (!s) return;
    if (s.pan) { if (s.moved) settle(); return; }
    if (e.type === 'pointercancel' || s.moved || performance.now() - s.t > 450) return;
    tap(e.clientX, e.clientY);
  }
  function tap(x, y) {
    const t = performance.now(), double = lastTap && t - lastTap.t < 340 && Math.hypot(x - lastTap.x, y - lastTap.y) < 44;
    const hit = double && lastTap.hit.kind !== 'room' && lastTap.hit.kind !== 'none' ? lastTap.hit : what(x, y);
    if (double) { clearTimeout(tapWait); tapWait = 0; lastTap = null; doubleTap(hit); return; }
    lastTap = { t, x, y, hit };
    if (hit.kind === 'muse' || hit.kind === 'creature') { on.tap?.(hit, { x, y }); return; }
    tapWait = setTimeout(() => { tapWait = 0; on.tap?.(hit, { x, y }); }, 300);           // wait for the second tap: a menu that flashes up is worse than a short pause
  }
  function doubleTap(hit) {
    on.double?.(hit);
    if ((hit.kind === 'muse' || hit.kind === 'creature') && me.who !== hit.name) { me.follow(hit.name); return; }
    if (me.mode !== 'whole') { me.whole(); return; }
    if (hit.point) { const p = hit.point.clone(); me.goTo(p); }
  }
  me.tap = tap; me.doubleTap = doubleTap;
  function wheel(e) {
    e.preventDefault(); if (me.mode === 'laptop') return;
    on.touching?.();
    const by = Math.exp(clamp(e.deltaY * (e.deltaMode ? 24 : 1), -120, 120) * (e.ctrlKey ? 0.008 : 0.0016));
    if (me.mode === 'follow') { ownSize = clamp((ownSize ?? goal.size) * by, 0.3, wholeSize()); if (ownSize > wholeSize() * 0.8) me.whole(); return; }
    if (!wheelAt || performance.now() - wheelAt.t > 400 || Math.hypot(e.clientX - wheelAt.x, e.clientY - wheelAt.y) > 30) wheelAt = { P: pointUnder(e.clientX, e.clientY), x: e.clientX, y: e.clientY };
    wheelAt.t = performance.now(); me.mode = 'free'; pinch = pinch ?? null;
    zoomAt(e.clientX, e.clientY, now.size * by, wheelAt.P); clearTimeout(wheelEnd); wheelEnd = setTimeout(settle, 260);
  }
  let wheelAt = null, wheelEnd = 0;
  dom.style.touchAction = 'none';
  // Safari would otherwise enlarge the whole page: the room would slide out of the screen
  for (const kind of ['gesturestart', 'gesturechange']) document.addEventListener(kind, e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  for (const kind of ['pointerup', 'pointercancel']) addEventListener(kind, e => { if (e.target !== dom) finish(e); });
  Object.defineProperty(me, 'held', { get: () => fingers.size > 0 });
  dom.addEventListener('pointerdown', begin); dom.addEventListener('pointermove', move); dom.addEventListener('pointerup', finish); dom.addEventListener('pointercancel', finish);
  dom.addEventListener('wheel', wheel, { passive: false }); dom.addEventListener('contextmenu', e => e.preventDefault());
  return me;
}
