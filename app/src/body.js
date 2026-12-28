// Museの体：動き（クリップ）、なめらかなつなぎ、表情、まばたき、視線、手で物を持つ動き。
// three の AnimationMixer は使わず、クリップをそのまま読む。上に重ねる動き（腕、首、息）が残らず、毎コマきれいに始まる。
//   const body = createBody(T, gltf, rig);
//   body.play('walk', { speed: 1.2 });        // 切り替えは自動でなめらかにつながる（blend 秒）
//   body.face('happy');  body.face({ eyes_happy: 1, mouth_side: 1 });   // 表情の名前、または部品の組み合わせ
//   body.hands.L.to(point, { palm })          // 手のひらを world の点へ。次のコマで呼ばなければ自然にもどる
//   body.update(dt);
export function createBody(T, gltf, rig) {
  const root = gltf.scene;
  const { clamp, damp, smootherstep, lerp } = T.MathUtils;
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), Q = () => new T.Quaternion();
  const info = Object.fromEntries(rig.clips.map(c => [c.name, c]));

  // ---- bones, by the name in the file (the loader renames a bone when a mesh has the same name)
  const names = gltf.parser?.json?.nodes, map = gltf.parser?.associations;
  const bones = {}, list = [];
  const faces = [];
  /** Her face has 99 shapes, and only a handful are at work at a time. They are mixed here, and only when something changes: handed to the drawing part they would be a picture of 14 MB, reckoned out
   *  point by point while the page opens, and looked through for every point of the face in every picture. The weights stay where three.js has them (morphTargetInfluences). */
  function mixer(mesh) {
    const g = mesh.geometry = mesh.geometry.clone(), { position: pos, normal: nor } = g.morphAttributes, n = g.attributes.position.count, last = new Float32Array(pos.length).fill(-1);
    const raw = a => ({ v: a.isInterleavedBufferAttribute ? a.data.array : a.array, step: a.isInterleavedBufferAttribute ? a.data.stride : a.itemSize, at: a.offset ?? 0, k: !a.normalized ? 1 : a.array instanceof Int8Array || a.data?.array instanceof Int8Array ? 1 / 127 : 1 / 32767 });
    const flat = a => { const { v, step, at, k } = raw(a), out = new Float32Array(n * 3); for (let i = 0, q = at, o = 0; i < n; i++, q += step) { out[o++] = v[q] * k; out[o++] = v[q + 1] * k; out[o++] = v[q + 2] * k; } return out; };
    const sets = [['position', pos], ['normal', nor]].filter(x => x[1]).map(([name, list]) => { const base = flat(g.attributes[name]), a = new T.BufferAttribute(base.slice(), 3); a.setUsage(T.DynamicDrawUsage); g.setAttribute(name, a); return { base, a, list: list.map(raw) }; });
    g.morphAttributes = {}; g.computeBoundingSphere(); g.boundingSphere.radius *= 1.6; g.computeBoundingBox(); g.boundingBox.expandByScalar(g.boundingSphere.radius * 0.6);
    return () => {
      const on = mesh.morphTargetInfluences; let same = true; for (let i = 0; i < on.length && same; i++) if (Math.abs(on[i] - last[i]) > 0.003 || (!on[i]) !== (!last[i])) same = false; if (same) return;
      last.set(on);
      for (const { base, a, list } of sets) {
        const out = a.array; out.set(base);
        for (let m = 0; m < on.length; m++) if (on[m]) { const { v, step, at, k } = list[m], w = on[m] * k; for (let i = 0, q = at, o = 0; i < n; i++, q += step) { out[o++] += v[q] * w; out[o++] += v[q + 1] * w; out[o++] += v[q + 2] * w; } }
        a.needsUpdate = true;
      }
    };
  }
  root.traverse(o => {
    if (o.isBone) {
      const name = names?.[map?.get(o)?.nodes]?.name ?? o.name;
      bones[name] = o;
      list.push({ bone: o, name, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(), shown: { p: V(), q: Q(), s: V(1, 1, 1) }, off: { p: V(), q: Q(), s: V() } });
    }
    if (!o.isMesh) return;
    const fur = /^fur/.test(o.name) || /tips/i.test(o.material.name);
    if (o.material.name === 'Veil') Object.assign(o.material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });      // the shade over her face while she comes out of the shell
    // where the plate turns away steeply, the small copies of its picture mix in the dark paint under her arms and legs: black points. Looking along the slope keeps them out
    if (/^(Plastron|Face)$/.test(o.material.name)) for (const t of [o.material.map, o.material.normalMap]) if (t) t.anisotropy = 8;
    o.castShadow = !fur && !/veil|cave/.test(o.name);
    o.receiveShadow = !o.morphTargetDictionary || o.material.name === 'Face'; if (o.morphTargetDictionary && o.material.name === 'Face') o.castShadow = false;      // the pink of the cheeks lies in the same shade as the face
    if (o.isSkinnedMesh) o.frustumCulled = false;
    if (o.morphTargetDictionary?.ex_smile !== undefined) {
      o.userData.mix = mixer(o); faces.push(o);
      Object.assign(o.material, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 });      // a hair in front of the skin. Not by its slope: then the edge of an eye that lies under the skin shows through in dots
    }
  });
  root.updateMatrixWorld(true);
  const rootBone = list.find(b => b.name === 'root');
  // ---- clips
  const clips = {};
  /** Motions may come in a second file. Theirs are the same bones, by the name in that file. */
  function addClips(from) {
    const theirs = from.parser?.json?.nodes, where = from.parser?.associations, by = {};
    if (from === gltf) for (const b of list) by[b.bone.name] = b;
    else from.scene.traverse(o => { const name = theirs?.[where?.get(o)?.nodes]?.name ?? o.name, own = list.find(b => b.name === name); if (own) by[o.name] = own; });
    for (const clip of from.animations) {
      clips[clip.name] = {
        name: clip.name, length: clip.duration, ...info[clip.name],
        loop: info[clip.name]?.loop ?? true,
        tracks: clip.tracks.flatMap(track => {
          const dot = track.name.lastIndexOf('.'), entry = by[track.name.slice(0, dot)], prop = track.name.slice(dot + 1);
          return entry && prop !== 'morphTargetInfluences' ? [{ entry, prop, at: track.createInterpolant() }] : [];
        }),
      };
    }
  }
  addClips(gltf);
  /** The fine hairs come later too: a mesh that hangs on the same bones. The file holds each hair once; here it gets its other side. */
  /** The hairs are cut out of a picture. Made small in the usual way that picture grows too faint to be cut and all the hair is gone from a few steps away: so the small sizes are made here, each with as much hair as the large one. */
  function keepHairs(material) {
    const map = material?.map, cut = material?.alphaTest, image = map?.image; if (!image?.width || !cut || map.mipmaps?.length) return;
    try {
      let w = image.width, h = image.height; const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0);
      let d = g.getImageData(0, 0, w, h), a = Float32Array.from(d.data); const limit = cut * 255; let whole = 0; for (let i = 3; i < a.length; i += 4) if (a[i] > limit) whole++; whole /= w * h;
      const levels = [d];
      while (w > 1 || h > 1) {
        const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), n = new Float32Array(W * H * 4), alphas = new Float32Array(W * H);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let r = 0, gr = 0, b = 0, al = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = (Math.min(h - 1, y * 2 + j) * w + Math.min(w - 1, x * 2 + i)) * 4, q = a[k + 3] + 0.5; r += a[k] * q; gr += a[k + 1] * q; b += a[k + 2] * q; al += q; } const k = (y * W + x) * 4; n[k] = r / al; n[k + 1] = gr / al; n[k + 2] = b / al; n[k + 3] = alphas[y * W + x] = al / 4 - 0.5; }
        const sorted = alphas.slice().sort(), line = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * (1 - whole)))] || 1, k = limit / Math.max(1, line) * 1.02, out = new ImageData(W, H);
        for (let i = 0; i < n.length; i += 4) { out.data[i] = n[i]; out.data[i + 1] = n[i + 1]; out.data[i + 2] = n[i + 2]; out.data[i + 3] = Math.min(255, n[i + 3] * k); }
        levels.push(out); a = n; w = W; h = H;
      }
      map.mipmaps = levels; map.generateMipmaps = false; map.flipY = false; map.needsUpdate = true;
    } catch { map.minFilter = T.LinearFilter; map.generateMipmaps = false; map.needsUpdate = true; }
  }
  function addFur(from) {
    const theirs = from.parser?.json?.nodes, where = from.parser?.associations, name = o => theirs?.[where?.get(o)?.nodes]?.name ?? o.name;
    let fur = null; from.scene.traverse(o => { if (o.isSkinnedMesh) fur = o; });
    if (!fur) return null;
    const beside = root.getObjectByProperty('isSkinnedMesh', true), index = fur.geometry.index.array, n = index.length, both = new index.constructor(n * 2);
    both.set(index); const layered = !!fur.geometry.attributes._fur;                             // the new fur (muse_fur.js) draws itself in layers and needs one side only
    if (!layered) for (let i = 0; i < n; i += 3) { both[n + i] = index[i + 1]; both[n + i + 1] = index[i]; both[n + i + 2] = index[i + 2]; }
    if (!layered) fur.geometry.setIndex(new T.BufferAttribute(both, 1));
    fur.bind(new T.Skeleton(fur.skeleton.bones.map(b => bones[name(b)]), fur.skeleton.boneInverses), fur.bindMatrix);
    fur.castShadow = false; fur.receiveShadow = true; fur.frustumCulled = false;
    if (!layered) keepHairs(fur.material);
    beside.parent.add(fur);
    return fur;
  }
  const me = { root, bones, clips, clip: null, time: 0, speed: 1, layers: [], has: name => !!clips[name], addClips, addFur };
  const blend = { left: 0, length: 0.3 };
  const m = new T.Matrix4(), m2 = new T.Matrix4(), one = V(1, 1, 1);

  function sample() {
    for (const b of list) { b.bone.position.copy(b.p); b.bone.quaternion.copy(b.q); b.bone.scale.copy(b.s); }
    const { clip } = me;
    if (!clip) return;
    const t = clip.loop ? ((me.time % clip.length) + clip.length) % clip.length : clamp(me.time, 0, clip.length);
    for (const { entry: { bone }, prop, at } of clip.tracks) {
      const v = at.evaluate(t);
      if (prop === 'quaternion') bone.quaternion.fromArray(v).normalize();
      else bone[prop].fromArray(v);
    }
  }
  const shownRoot = new T.Matrix4();
  /** Remember the pose on screen; the new clip starts from it and the difference fades out. Works across a change of anchor. */
  function carry(length) {
    sample();
    root.updateMatrixWorld(true);
    m.copy(rootBone.bone.parent.matrixWorld).invert().multiply(shownRoot);   // where the shown root is, seen from the new place
    const p = V(), q = Q(), s = V();
    m.decompose(p, q, s);
    for (const b of list) {
      const from = b === rootBone ? { p, q, s } : b.shown;
      b.off.p.subVectors(from.p, b.bone.position);
      b.off.q.copy(from.q).multiply(Q().copy(b.bone.quaternion).invert());
      if (b.off.q.w < 0) b.off.q.set(-b.off.q.x, -b.off.q.y, -b.off.q.z, -b.off.q.w);
      b.off.s.subVectors(from.s, b.bone.scale);
    }
    blend.left = blend.length = length;
  }
  let started = false;
  me.play = (name, { speed = 1, time, blend: length = 0.42, again = false } = {}) => {
    const clip = clips[name] ?? clips.idle;
    me.speed = speed;
    if (clip === me.clip && !again) { if (time !== undefined) me.time = time; return clip; }
    me.clip = clip;
    me.time = time ?? 0;
    if (started && length > 0) carry(length);
    return clip;
  };
  /** Call after moving the root object to another anchor without a change of clip. */
  me.moved = (length = 0.32) => started && carry(length);

  // ---- faces. ex_ = finished face; parts = single pieces (chewing, talking). blink and gaze lie on top.
  const face = { now: 'smile', want: 'smile', weights: {}, blink: 0, blinkAt: 2, look: { x: 0, y: 0 }, lookWant: { x: 0, y: 0 } };
  const plainEyes = new Set(rig.blinkable ?? ['smile']);
  const PARTS = rig.expressions ?? {}, recipe = name => (typeof name === 'string' ? PARTS[name] ?? { ['ex_' + name]: 1 } : name);
  const SOFT = /^(blush|tear|sweat|brows|cheek)/, EYES = /^(eyes_|wink)/;
  me.face = name => { face.want = name ?? 'smile'; };
  Object.defineProperty(me, 'faceName', { get: () => face.want });
  me.blink = (times = 1) => { face.blink = 0.0001; face.more = times - 1; };
  me.noBlink = false;
  /** Eyes: x from -1 (Muse's right) to 1 (left), y from -1 (down) to 1 (up). */
  me.look = (x, y) => { face.lookWant.x = clamp(x, -1, 1); face.lookWant.y = clamp(y, -1, 1); };
  const goal = {}, eyesOf = r => Object.keys(r).filter(k => EYES.test(k) && r[k] > 0.02).sort().join();
  let worn = {}, wornKey = '', swap = 0;                 // swap: seconds left of the blink that hides a change of eyes
  function dressFace(dt) {
    const { want } = face, next = recipe(want) ?? {}, key = typeof want === 'string' ? want : JSON.stringify(want);
    if (key !== wornKey) {
      const was = eyesOf(worn), will = eyesOf(next);
      if (was !== will && !was && swap <= 0 && wornKey) swap = 0.055;                       // round eyes close first ...
      if (swap > 0 && !was && was !== will) { swap -= dt; if (swap > 0) { face.lid = Math.max(face.lid ?? 0, 1 - swap / 0.055); } else { worn = next; wornKey = key; } }
      else { if (was && !will) face.lid = 1; worn = next; wornKey = key; swap = 0; }         // ... or open again
    } else { swap = 0; }
    if (swap <= 0) face.lid = Math.max(0, (face.lid ?? 0) - dt / 0.075);
    for (const k in goal) goal[k] = 0;
    Object.assign(goal, worn);
    // eyes that can blink: the bead eyes only
    const bead = !eyesOf(worn) && !Object.keys(worn).some(k => k.startsWith('ex_') && !plainEyes.has(k.slice(3)));
    if (face.blink > 0) {
      face.blink += dt;
      if (face.blink > 0.17) { face.blink = 0; face.blinkAt = face.more > 0 ? 0.09 : 1.6 + Math.random() * 4.2; face.more = Math.max(0, (face.more ?? 0) - 1); if (!face.more && Math.random() < 0.14) face.more = 1; }
    } else if ((face.blinkAt -= dt) <= 0) { if (me.noBlink) face.blinkAt = 0.3; else face.blink = 0.0001; }
    const lid = bead ? Math.max(face.lid ?? 0, face.blink > 0 ? Math.sin(Math.min(1, face.blink / 0.17) * Math.PI) : 0) : 0;
    face.look.x = damp(face.look.x, face.lookWant.x, 14, dt);
    face.look.y = damp(face.look.y, face.lookWant.y, 14, dt);
    for (const k in goal) face.weights[k] = SOFT.test(k) ? damp(face.weights[k] ?? 0, goal[k], 9, dt) : goal[k];
    const add = { blink: lid, look_left: bead ? Math.max(0, face.look.x) : 0, look_right: bead ? Math.max(0, -face.look.x) : 0, look_up: bead ? Math.max(0, face.look.y) : 0, look_down: bead ? Math.max(0, -face.look.y) : 0 };
    for (const mesh of faces) {
      const on = mesh.morphTargetInfluences, at = mesh.morphTargetDictionary;
      on.fill(0);
      for (const k in face.weights) if (face.weights[k] > 0.002 && at[k] !== undefined) on[at[k]] = face.weights[k];
      for (const k in add) if (add[k] > 0.002 && at[k] !== undefined) on[at[k]] = Math.min(1, on[at[k]] + add[k]);
      mesh.userData.mix();
    }
  }

  // ---- turning a bone in world space
  const pq = Q(), bq = Q();
  function turnWorld(bone, q) {
    bone.parent.getWorldQuaternion(pq);
    bone.getWorldQuaternion(bq);
    bone.quaternion.copy(pq.invert().multiply(q).multiply(bq));
    bone.updateMatrixWorld(true);
  }
  me.turnWorld = turnWorld;
  const at = (o, v = V()) => v.setFromMatrixPosition(o.matrixWorld);

  // ---- hands: the palm goes to a point, the elbow stays outside and low
  const gripRest = { L: null, R: null };
  function arm(side) {
    const s = side === 'L' ? 1 : -1;
    const up = bones['upperarm_' + side], fore = bones['forearm_' + side], hand = bones['hand_' + side];
    let grip = bones['grip_' + side];
    if (!grip) { grip = new T.Object3D(); grip.name = 'grip_' + side; hand.add(grip); grip.position.set(0, 0.045, 0); bones['grip_' + side] = grip; }
    const state = { w: 0, v: 0, want: 0, point: V(), palm: null, palmShown: V(), pole: V(s * 0.85, -0.75, -0.25), poleShown: V(s * 0.85, -0.75, -0.25), rate: 9 };
    const here = V(), last = V(), off = V(), offV = V(), step = V(), rootWas = V(); let following = false;
    const S = V(), E = V(), G = V(), D = V(), P = V(), N = V(), q = Q(), keep = [Q(), Q(), Q()], done = [Q(), Q(), Q()];
    const hinge = [up, fore, hand];
    function solve() {
      root.getWorldQuaternion(q);
      P.copy(state.poleShown).applyQuaternion(q);
      for (let i = 0; i < 4; i++) {
        at(up, S); at(fore, E); at(grip, G);
        const a = S.distanceTo(E), b = E.distanceTo(G);
        D.subVectors(state.point, S);
        const d = clamp(D.length(), Math.abs(a - b) + 0.004, a + b - 0.002);
        D.normalize();
        const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
        const pole = P.clone().addScaledVector(D, -P.dot(D)).normalize();
        const elbow = S.clone().addScaledVector(D, x).addScaledVector(pole, h);
        turnWorld(up, q.setFromUnitVectors(E.sub(S).normalize(), elbow.clone().sub(S).normalize()));
        at(fore, E); at(grip, G);
        const goalPoint = S.clone().addScaledVector(D, d);
        turnWorld(fore, q.setFromUnitVectors(G.sub(E).normalize(), goalPoint.sub(E).normalize()));
        if (state.palm && i < 3) { // the palm faces what it holds: half by twisting the forearm, half at the wrist, never further than looks right
          grip.getWorldQuaternion(q);
          N.set(0, 0, 1).applyQuaternion(q);
          const angle = N.angleTo(state.palmShown);
          if (angle > 0.02) {
            const axis = N.clone().cross(state.palmShown).normalize();
            turnWorld(hand, q.setFromAxisAngle(axis, Math.min(angle, 0.5) * 0.8));
          }
        }
      }
    }
    return {
      state, grip,
      to(point, { palm = null, rate = 9, pole } = {}) { state.want = 1; state.asked = true; state.point.copy(point); state.palm = palm ? (state.palm ?? V()).copy(palm).normalize() : null; state.rate = rate; if (pole) state.pole.set(s * pole[0], pole[1], pole[2]); else state.pole.set(s * 0.85, -0.75, -0.25); },
      get weight() { return state.w; },
      run(dt) {
        if (!state.asked) state.want = 0;
        state.asked = false;
        // she was put on another anchor in one step: what the paw remembers stays where it was in the room
        if (following && rootWas.distanceToSquared(root.position) > 0.02) { root.worldToLocal(here.copy(state.point)); last.copy(here); off.set(0, 0, 0); offV.set(0, 0, 0); }
        rootWas.copy(root.position);
        // the weight is a spring without overshoot: paws set off and arrive softly, never in one go
        const o = clamp(state.rate * 0.62, 4.2, 8.2), k = Math.exp(-o * dt), d = state.w - state.want, a = (state.v + o * d) * dt;
        state.w = clamp(state.want + (d + a) * k, 0, 1); state.v = (state.v - o * a) * k;
        if (state.w < 0.003 && !state.want) { state.w = state.v = 0; following = false; return; }
        if (state.want) {
          // when the paw is sent somewhere else at once, it travels there: what jumps is kept as an offset that dies away
          root.worldToLocal(here.copy(state.point));
          if (following) { step.subVectors(here, last); if (step.length() > Math.max(0.012, 2.1 * dt)) off.sub(step); } else { off.set(0, 0, 0); offV.set(0, 0, 0); state.poleShown.copy(state.pole); if (state.palm) state.palmShown.copy(state.palm); following = true; }
          last.copy(here);
          const w = 6.5, e = Math.exp(-w * dt); for (const x of ['x', 'y', 'z']) { const q1 = (offV[x] + w * off[x]) * dt; offV[x] = (offV[x] - w * q1) * e; off[x] = (off[x] + q1) * e; }
          root.localToWorld(state.point.copy(here).add(off));
          state.poleShown.lerp(state.pole, 1 - Math.exp(-7 * dt)); if (state.palm) state.palmShown.lerp(state.palm, 1 - Math.exp(-11 * dt)).normalize();
        } else root.localToWorld(state.point.copy(last).add(off));       // letting go: from where it was, seen from her, even if she moves on
        hinge.forEach((b, i) => keep[i].copy(b.quaternion));
        solve();
        if (state.w > 0.9995) return;
        hinge.forEach((b, i) => { done[i].copy(b.quaternion); b.quaternion.copy(keep[i]).slerp(done[i], state.w); });
        up.updateMatrixWorld(true);
      },
    };
  }
  me.hands = { L: arm('L'), R: arm('R') };

  // ---- the mouth: a point fixed to the head. Measured on the face mesh in the rest pose.
  const mouth = V(0, 0.713, 0.226);
  me.setMouth = (y, z) => { mouth.set(0, y, z); mouthLocal = null; };
  let mouthLocal = null;
  const headRest = new T.Matrix4();
  {
    const keepPos = root.position.clone(), keepQ = root.quaternion.clone(), keepS = root.scale.clone();
    root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.set(1, 1, 1); root.updateMatrixWorld(true);
    headRest.copy((bones.face ?? bones.head).matrixWorld).invert();
    root.position.copy(keepPos); root.quaternion.copy(keepQ); root.scale.copy(keepS); root.updateMatrixWorld(true);
  }
  me.mouth = (out = V()) => { mouthLocal ??= mouth.clone().applyMatrix4(headRest); return out.copy(mouthLocal).applyMatrix4((bones.face ?? bones.head).matrixWorld); };
  me.headPoint = (x, y, z, out = V()) => out.set(x, y, z).applyMatrix4(headRest).applyMatrix4((bones.face ?? bones.head).matrixWorld);

  // ---- every frame
  me.update = dt => {
    if (!me.clip) me.play('idle', { blend: 0 });
    me.time += dt * me.speed;
    sample();
    if (blend.left > 0) {
      blend.left = Math.max(0, blend.left - dt);
      const k = smootherstep(blend.left / blend.length, 0, 1), q = Q();
      for (const b of list) {
        b.bone.position.addScaledVector(b.off.p, k);
        b.bone.quaternion.premultiply(q.identity().slerp(b.off.q, k));
        b.bone.scale.addScaledVector(b.off.s, k);
      }
    }
    // what the next change of clip starts from: the clip's own pose, without the layers (those have their own easing)
    for (const b of list) { b.shown.p.copy(b.bone.position); b.shown.q.copy(b.bone.quaternion); b.shown.s.copy(b.bone.scale); }
    root.updateMatrixWorld(true);
    shownRoot.copy(rootBone.bone.matrixWorld);
    for (const layer of me.layers) layer(dt, bones);
    root.updateMatrixWorld(true);
    me.onPose?.(dt);            // props move here; they set the hands
    me.hands.L.run(dt); me.hands.R.run(dt);
    me.holding?.(dt);           // what lies in a paw follows it here, when the arms have their last place
    dressFace(dt);
    started = true;
  };
  me.done = () => !me.clip?.loop && me.time >= (me.clip?.length ?? 0);
  me.cue = () => { const { clip } = me; if (!clip?.cues) return clip?.expression ?? 'smile'; const t = clip.loop ? me.time % clip.length : me.time; let f = clip.cues[0][1]; for (const [s, name] of clip.cues) if (t >= s) f = name; return f; };
  return me;
}
