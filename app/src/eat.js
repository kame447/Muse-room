// 食べる動き。1口ごとに、口をあける → かじる（形が欠ける）→ もぐもぐ → ごくん。食べ物ごとに食べ方がちがう。
// どれも「区切り」を順に出す generator（life.js の自分の行動と同じ書き方）：{ duration, clip, face, pose(t, dt, seconds) }
const TINT = { pan: 0xe8b878, onigiri: 0xfaf7ee, suika: 0xf0685c, cookie: 0xe0ab68, corn: 0xf7cc4a, dango: 0xf6e4d8, softcream: 0xe2b878, pancake: 0xecc184, soup: 0xf3e6c8 };

export function createEating(T, { body, props, crumbs, puffs, rnd }) {
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), Q = () => new T.Quaternion(), E = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, 'YXZ'));
  const { smootherstep: S, clamp, lerp } = T.MathUtils;
  const range = (a, b) => a + (b - a) * rnd(), pick = list => list[Math.floor(rnd() * list.length)];
  const { root } = body;
  const local = v => root.worldToLocal(v), world = v => root.localToWorld(v.clone());
  const dir = v => v.clone().transformDirection(root.matrixWorld);
  // small movements of head and body that lie on top of the clip
  const lean = { neck: 0, head: 0, tilt: 0, turn: 0, body: 0 }, want = { ...lean };
  const layer = (dt, bones) => {
    for (const k in lean) lean[k] = T.MathUtils.damp(lean[k], want[k], 11, dt);
    bones.neck.rotateX(lean.neck); bones.head.rotateX(lean.head); bones.head.rotateZ(lean.tilt); bones.head.rotateY(lean.turn);
    bones.spine.rotateX(lean.body * 0.5); bones.chest.rotateX(lean.body * 0.5);
  };
  body.layers.push(layer);
  const nod = values => Object.assign(want, { neck: 0, head: 0, tilt: 0, turn: 0, body: 0 }, values);
  const still = () => nod({});

  const chewFaces = [['mouth_side', 'mouth_flat'], ['mouth_wavy', 'mouth_side'], ['mouth_cat', 'mouth_flat']];
  /** もぐもぐ: the mouth works, the cheeks are pink, the head goes along a little. */
  function* chew(hold, { seconds, eyes = null, clip }) {
    const mouths = pick(chewFaces), beat = range(2.6, 3.6), swing = range(-1, 1), look = pick([[0, 0], [0.6, 0.1], [-0.6, 0.1], [0, 0.4], [0, -0.5]]);
    yield {
      duration: seconds, clip, face: (t, s) => ({ ...(eyes ? { [eyes]: 1 } : {}), [mouths[Math.floor(s * beat * 2) % 2]]: 1, blush: 0.55 }),
      pose(t, dt, s) {
        const b = Math.sin(s * beat * Math.PI * 2);
        nod({ head: 0.035 * b + 0.03, tilt: 0.05 * swing * Math.sin(s * 1.7), turn: look[0] * 0.18 * S(t, 0.15, 0.4) });
        body.look(look[0], look[1]);
        hold?.(t, dt, s);
      },
    };
    yield { duration: 0.34, clip, face: { ...(eyes ? { [eyes]: 1 } : { eyes_closed: 1 }), mouth_flat: 1, blush: 0.5 }, pose(t, dt, s) { nod({ head: -0.12 * Math.sin(t * Math.PI), neck: 0.05 }); hold?.(1, dt, s); } };
  }
  const JOY = ['yummy', 'happy', 'beam', 'sparkle', 'closed_smile', 'relieved', 'heart', 'star', 'proud', 'dreamy'];

  // ---------------------------------------------------------------- food held in the hands
  /** seat = { clip, rest: V (where the food waits), plate: { at: V, top } | null, ground(p) } in Muse's own space (root = seat). */
  function* held(food, seat, mood = {}) {
    const turns = food.id === 'cookie', one = food.how === 'skewer', lick = food.how === 'lick', flat = food.info.hold === 'horizontal';
    const holder = new T.Group();
    holder.add(food.group);
    root.add(holder);
    const rest = seat.rest.clone().add(one ? V(-0.075, 0.055, 0.0) : V());
    const restQ = one ? E(-0.25, 0, 0.22) : E(-0.32, 0, 0);
    const ZERO = V(), state = { u: 0, k: 0, spin: 0, roll: 0 };   // roll: a star is turned in the paws so that the next arm points up
    const q = Q(), p = V(), a = V(), b = V();
    // a skewer comes from the side; the lower the ball, the flatter it lies, and its point stays clear of the face
    const aimStick = Q(), UP = V(0, 1, 0), stickHigh = V(0.72, 0.6, -0.34).normalize(), stickMid = V(0.9, 0.3, 0.3).normalize(), stickLow = V(0.86, 0.12, 0.5).normalize();
    const biteAt = k => food.spots[k].bite ?? food.spots[Math.max(0, k - 1)].bite ?? ZERO;
    const placeQ = (k, u) => { // how the food is turned at the mouth
      const s = biteAt(k), roll = one || flat ? 0 : turns ? state.roll : clamp(s.x * 3.2, -0.3, 0.3);
      if (one) aimStick.setFromUnitVectors(UP, k < 2 ? stickHigh : k < 4 ? stickMid : stickLow);
      q.copy(turns ? E(-0.32, 0, roll) : restQ).slerp(one ? aimStick : E(-0.5, 0, roll), u);
      if (flat) q.multiply(E(state.spin, 0, 0));
      return q;
    };
    function at(u, dt, extra = 0) { // u: 0 waits in front of the chest, 1 touches the lips
      state.u = u;
      const k = state.k, e = S(u, 0, 1);
      if (turns) { const s = biteAt(k); state.roll = T.MathUtils.damp(state.roll, k === food.last ? 0 : Math.atan2(s.x, s.y), 6, dt); }
      if (!state.bite) state.bite = biteAt(k).clone(); else state.bite.lerp(biteAt(k), 1 - Math.exp(-7 * dt));      // the next place to bite comes round softly
      placeQ(k, e);
      const lips = local(body.mouth());
      lips.z += 0.004 + extra; lips.y += one || lick ? 0 : 0.012;
      p.copy(state.bite).applyQuaternion(q);
      a.copy(lips).sub(p);
      b.copy(rest); b.y += Math.sin(performanceSeconds() * 1.6) * 0.003;
      holder.position.lerpVectors(b, a, e);
      holder.position.z += Math.sin(e * Math.PI) * 0.035;                 // on a small bow, not through the chin
      holder.quaternion.copy(q);
      holder.updateMatrixWorld(true);
      grips(dt);
    }
    let clock = 0;
    const performanceSeconds = () => clock;
    const shownL = V(), shownR = V(), p2 = V(); let first = true;
    function grips(dt) {
      const g = food.spots[state.k], f = first ? 1 : 1 - Math.exp(-12 * dt);
      if (g.L) shownL.lerp(g.L, f); if (g.R) shownR.lerp(g.R, f);
      first = false;
      if (turns) { for (const s of ['L', 'R']) body.hands[s].to(world(p2.copy(holder.position).add(V((s === 'L' ? 1 : -1) * (state.k > 3 ? 0.05 : 0.068), -0.028, 0.0))), { palm: dir(V(s === 'L' ? -1 : 1, 0.25, -0.1)), rate: 13 }); return; }
      if (g.R) body.hands.R.to(holder.localToWorld(shownR.clone()), { palm: one ? dir(V(0.55, 0.1, -0.6)) : dir(V(1, 0.25, -0.1).applyQuaternion(holder.quaternion)), rate: 13 });
      if (g.L && !one) body.hands.L.to(holder.localToWorld(shownL.clone()), { palm: dir(V(-1, 0.25, -0.1).applyQuaternion(holder.quaternion)), rate: 13 });
      if (one && !seat.free) body.hands.L.to(world(V(0.05, lerp(rest.y - 0.10, local(body.mouth()).y - 0.13, state.u), 0.235)), { palm: dir(V(-0.2, 1, 0.1)), rate: 6 });
    }
    // pick it up from the plate, or take it as it is given
    if (seat.plate) {
      const from = seat.plate.at.clone(), lying = seat.plate.lying ? E(Math.PI / 2 - 0.12, 0, 0) : E(-0.15, 0, 0);
      const height = seat.plate.lying ? 0.03 : 0.07;
      yield { duration: range(0.75, 1.1), clip: seat.clip, face: pick(['smile', 'sparkle', 'closed_smile', 'yummy']), pose(t, dt) {
        clock += dt; nod({ head: 0.12, neck: 0.1, body: 0.1 }); body.look(0, -0.8);
        holder.position.copy(from).y += height; holder.quaternion.copy(lying); holder.updateMatrixWorld(true); grips(dt);
      } };
      yield { duration: range(0.6, 0.85), clip: seat.clip, face: 'smile', pose(t, dt) {
        clock += dt; const e = S(t, 0, 1); nod({ head: 0.08 }); body.look(0, -0.5);
        placeQ(0, 0);
        holder.position.lerpVectors(p.copy(from).setY(from.y + height), rest, e); holder.position.y += 0.03 * Math.sin(e * Math.PI);
        holder.quaternion.copy(lying).slerp(q, e); holder.updateMatrixWorld(true); grips(dt);
      } };
    }
    // a look at it first: いただきます
    if (rnd() < 0.8) yield { duration: range(0.7, 1.5), clip: seat.clip, face: pick(['sparkle', 'happy', 'closed_smile', 'heart', 'yummy']), pose(t, dt) { clock += dt; nod({ head: 0.1 * Math.sin(t * Math.PI), tilt: 0.07 * Math.sin(t * 6.3) }); body.look(0, -0.4); at(0.08 * Math.sin(t * Math.PI), dt); } };

    const bites = food.bites;
    for (let n = 0; n < bites; n++) {
      const licking = lick && food.info.steps[n] === 'lick', lastPop = n === bites - 1 && food.info.lastPop;
      const pace = range(0.85, 1.2) * (mood.hungry ? 0.8 : 1);
      if (flat) state.spinTo = state.spin + range(-0.25, 0.4);
      yield { duration: 0.95 * pace, clip: seat.clip, face: t => (t > 0.62 ? (licking ? 'tongue' : t > 0.8 ? { mouth_laugh: 1 } : { mouth_open: 1 }) : 'smile'), pose(t, dt) {
        clock += dt; nod({ head: 0.03 + 0.05 * t, neck: 0.05 * t, body: 0.05 * t }); body.look(0, -0.55);
        if (flat) state.spin = T.MathUtils.damp(state.spin, state.spinTo, 5, dt);
        at(t, dt);
      } };
      if (licking) {
        const from = state.k;
        yield { duration: range(0.7, 0.95), clip: seat.clip, face: 'tongue', pose(t, dt) {
          clock += dt; nod({ head: 0.10 - 0.18 * S(t, 0.2, 0.8), neck: 0.05 }); at(1, dt, -0.004);
          holder.position.y -= 0.022 * Math.sin(t * Math.PI); holder.updateMatrixWorld(true); grips(dt);
          if (t > 0.5 && state.k === from) { state.k = from + 1; food.stage(state.k); }
        } };
      } else {
        // the jaw shuts, the piece is out, a little tug sets it free
        let bitten = false;
        yield { duration: 0.26, clip: seat.clip, face: t => (t < 0.35 ? { mouth_laugh: 1 } : { eyes_closed: 1, mouth_flat: 1 }), pose(t, dt) {
          clock += dt; nod({ head: 0.12, neck: 0.07, body: 0.05 });
          at(1, dt, -0.010 * Math.sin(t * Math.PI));
          if (t > 0.45 && !bitten) {
            bitten = true;
            const mouth = body.mouth();
            crumbs.burst(mouth.clone().add(dir(V(0, -0.012, 0.012)).multiplyScalar(1)), TINT[food.id] ?? 0xffffff, food.id === 'suika' ? 3 : Math.floor(range(3, 7)), { ground: seat.ground, toward: dir(V(0, 0, 1)) });
            if (lastPop) { food.group.visible = false; } else { food.stage(state.k + 1); }
          }
        } };
        if (!lastPop) {
          const held = holder.position.clone(), heldQ = holder.quaternion.clone(), side = range(-1, 1);
          yield { duration: 0.3, clip: seat.clip, face: { eyes_closed: 1, mouth_flat: 1, blush: 0.4 }, pose(t, dt) { clock += dt; nod({ head: 0.02, neck: -0.03, tilt: 0.06 * side }); const e = S(t, 0, 1); holder.position.copy(held).add(V(0, -0.014 * e, 0.032 * e)); holder.quaternion.copy(heldQ); holder.updateMatrixWorld(true); grips(dt); } };
          state.k++;
        }
      }
      // down again while chewing; some bites make happier than others
      const joy = n === 0 ? pick(['sparkle', 'yummy', 'heart', 'star', 'happy']) : rnd() < 0.42 ? pick(JOY) : null;
      // from the lips back to the chest: from where it is now, not by way of the next bite's place
      const down = range(0.95, 1.35), left = holder.position.clone(), leftQ = holder.quaternion.clone(), wayP = V(), wayQ = Q(), eyes = pick([null, 'eyes_happy', 'eyes_closed', 'eyes_happy', null]);
      let passed = 0;
      yield* chew((t, dt) => { clock += dt; passed += dt; if (!lastPop) lower(passed / down, dt); else emptyHands(1 - Math.min(1, passed / 0.6), dt); }, { seconds: Math.max(down + 0.1, (licking ? range(0.9, 1.4) : range(1.6, 2.9)) * pace), eyes, clip: seat.clip });
      function lower(t, dt) { at(0, dt); if (t >= 1) return; const e = S(t, 0, 1); wayP.copy(holder.position); wayQ.copy(holder.quaternion); holder.position.lerpVectors(left, wayP, e); holder.quaternion.copy(leftQ).slerp(wayQ, e); holder.updateMatrixWorld(true); grips(dt); }
      if (joy) yield { duration: range(0.7, 1.4), clip: seat.clip, face: joy, pose(t, dt) { clock += dt; nod({ tilt: 0.1 * Math.sin(t * 6.3), head: -0.05 }); body.look(0, 0.1); if (!lastPop) at(0, dt); } };
      if (seat.between && n < bites - 1 && rnd() < 0.3) yield* seat.between((t, dt) => { clock += dt; at(0, dt); });
    }
    function emptyHands(u, dt) { // the last crumb is in the mouth: both paws stay at the lips a moment
      if (u <= 0.02) return;
      const lips = local(body.mouth()), low = seat.rest;
      for (const s of one ? ['R'] : ['L', 'R']) body.hands[s].to(world(V((s === 'L' ? 1 : -1) * 0.055, lerp(low.y, lips.y - 0.02, u), lerp(low.z, lips.z + 0.045, u))), { palm: dir(V(s === 'L' ? -0.6 : 0.6, 0.2, -1)), rate: 10 });
    }
    // what is left goes back on the plate
    if (food.info.leftover && seat.plate) {
      const to = seat.plate.at.clone(), lying = one ? E(0, 0.3, Math.PI / 2 - 0.05) : seat.plate.lying ? E(Math.PI / 2 - 0.12, 0, 0) : E(0, 0, 0);
      const fromP = holder.position.clone(), fromQ = holder.quaternion.clone();
      yield { duration: 0.8, clip: seat.clip, face: 'relieved', pose(t, dt) { clock += dt; const e = S(t, 0, 1); nod({ head: 0.12 * e, body: 0.08 * e }); holder.position.lerpVectors(fromP, p.copy(to).setY(to.y + 0.025), e); holder.position.y += 0.04 * Math.sin(e * Math.PI); holder.quaternion.copy(fromQ).slerp(lying, e); holder.updateMatrixWorld(true); grips(dt); } };
      seat.leave?.(holder);
    } else holder.removeFromParent();
    still();
  }

  // ---------------------------------------------------------------- with spoon or fork, from the table
  function* withTool(food, seat, mood = {}) {
    const spoon = food.how === 'spoon', tool = props.tool(spoon ? 'spoon' : 'fork');
    const hand = new T.Group(); hand.add(tool.group); root.add(hand);
    const dish = seat.plate.at.clone();
    const axis = V(), q = Q(), up = V(), grab = V(), mat = new T.Matrix4();
    const aim = (tipAt, axisAt, dt, roll = 0) => { // the tool hangs on its tip: the tip is where it matters
      axis.copy(axisAt).normalize(); up.set(0, 1, 0);
      const x = up.clone().cross(axis).normalize(), y = axis.clone().cross(x);
      q.setFromRotationMatrix(mat.makeBasis(x, y, axis));
      if (roll) q.multiply(E(0, 0, roll));
      hand.quaternion.copy(q); hand.position.copy(tipAt).sub(tool.tip.clone().applyQuaternion(q)); hand.updateMatrixWorld(true);
      body.hands.R.to(world(grab.copy(hand.position).add(V(0.018, -0.022, -0.008))), { palm: dir(V(0.75, -0.35, -0.2)), rate: 10, pole: [1, -0.35, -0.1] });   // the handle lies in the fur, not on it
      if (!seat.free) body.hands.L.to(world(V(dish.x + 0.088, dish.y + 0.032, dish.z - 0.03)), { palm: dir(V(-1, 0, 0.35)), rate: 7 });
    };
    const mouthTip = () => local(body.mouth()).add(V(0, 0.0, -0.004)), toMouth = V(0.42, 0.18, -0.85), toDish = V(0.30, -0.78, -0.22), waiting = V(0.25, 0.05, -0.55);
    const wait = V(dish.x - 0.055, dish.y + 0.13, dish.z - 0.075);
    const a = V(), b = V();
    const between = (p0, a0, p1, a1, t, dt, arc = 0) => { const e = S(t, 0, 1); a.lerpVectors(p0, p1, e); a.y += arc * Math.sin(e * Math.PI); b.lerpVectors(a0, a1, e); aim(a, b, dt); };
    yield { duration: range(0.7, 1), clip: seat.clip, face: pick(['sparkle', 'smile', 'yummy', 'happy']), pose(t, dt) { nod({ head: 0.12, body: 0.06 }); body.look(0, -0.8); aim(wait, waiting, dt); hand.visible = body.hands.R.weight > 0.6; } };
    let hot = spoon ? Math.floor(range(1, 4)) : 0;
    if (tool.fill) tool.fill.visible = false;
    for (let n = 0; n < food.bites; n++) {
      const pace = range(0.85, 1.2), k = Math.min(n, food.last), dip = food.spots[k].bite.clone().add(dish);
      if (!spoon) dip.y += 0.004;
      yield { duration: 0.7 * pace, clip: seat.clip, face: 'smile', pose(t, dt) { nod({ head: 0.13, body: 0.07 }); body.look(-0.1, -0.8); between(wait, waiting, dip.clone().setY(dip.y + 0.03), toDish, t, dt, 0.02); } };
      let took = false;
      yield { duration: 0.8 * pace, clip: seat.clip, face: 'smile', pose(t, dt) {
        nod({ head: 0.15, body: 0.08 }); body.look(-0.1, -0.8);
        const press = Math.sin(t * Math.PI), slide = spoon ? 0.028 * (t - 0.5) : 0;
        const e = S(t, 0.35, 1);
        a.copy(dip).add(V(slide, 0.03 - 0.034 * press + 0.02 * e, 0)); b.lerpVectors(toDish, V(0.35, -0.12, -0.5), e); aim(a, b, dt);
        if (t > 0.5 && !took) {
          took = true;
          if (spoon) { tool.fill.visible = true; if (n < food.last) food.stage(n + 1); else food.group.getObjectByName(`soup_${food.last}`).visible = false; }
          else { food.stage(Math.min(food.last, n + 1)); hand.add(food.piece); food.piece.visible = true; food.piece.position.copy(tool.tip); food.piece.scale.setScalar(1.45); }
        }
      } };
      const from = a.clone(), fromA = b.clone();
      if (hot > 0) {
        hot--;
        const near = mouthTip().add(V(0, -0.02, 0.09));
        yield { duration: 0.8, clip: seat.clip, face: 'smile', pose(t, dt) { nod({ head: 0.08 }); body.look(0, -0.6); between(from, fromA, near, toMouth, t, dt, 0.03); } };
        const breaths = Math.floor(range(2, 4)); let blown = 0;
        yield { duration: breaths * 0.5, clip: seat.clip, face: (t, s) => (s % 0.5 < 0.34 ? { mouth_o: 1 } : { mouth_flat: 1 }), pose(t, dt, s) { const on = s % 0.5 < 0.34; nod({ head: 0.06 + (on ? 0.06 : -0.02), body: on ? 0.06 : 0 }); body.look(0, -0.6); aim(near, toMouth, dt); if (on && (blown += dt) > 0.09) { blown = 0; puffs.add(body.mouth().add(dir(V(0, -0.005, 0.02)).multiplyScalar(1)), { v: dir(V((rnd() - 0.5) * 0.3, 0.05, 1)).multiplyScalar(0.16), size: 0.018, life: 0.55, strong: 0.5 }); } } };
        from.copy(near); fromA.copy(toMouth);
      }
      yield { duration: 0.95 * pace, clip: seat.clip, face: t => (t > 0.6 ? { mouth_open: 1 } : 'smile'), pose(t, dt) { nod({ head: 0.05 + 0.1 * t, neck: 0.08 * t }); body.look(0, -0.5); between(from, fromA, mouthTip(), toMouth, t, dt, 0.02); } };
      yield { duration: 0.24, clip: seat.clip, face: t => (t < 0.4 ? { mouth_open: 1 } : { eyes_closed: 1, mouth_flat: 1 }), pose(t, dt) { nod({ head: 0.12, neck: 0.08 }); aim(mouthTip().add(V(0, 0, -0.006)), toMouth, dt); if (t > 0.45) { if (tool.fill) tool.fill.visible = false; if (food.piece) food.piece.visible = false; } } };
      const lips = mouthTip(), eyes = pick([null, 'eyes_happy', 'eyes_closed', 'eyes_happy']);
      let passed = 0;
      yield* chew((t, dt) => { passed += dt; between(lips, toMouth, wait, waiting, Math.min(1, passed / 0.95), dt, 0.01); }, { seconds: Math.max(1.05, (spoon ? range(1.0, 1.8) : range(1.4, 2.5)) * pace), eyes, clip: seat.clip });
      if (n === 0 || rnd() < 0.35) yield { duration: range(0.7, 1.3), clip: seat.clip, face: pick(JOY), pose(t, dt) { nod({ tilt: 0.1 * Math.sin(t * 6.3), head: -0.04 }); body.look(0, 0); aim(wait, waiting, dt); } };
      if (seat.between && rnd() < 0.22) yield* seat.between((t, dt) => aim(wait, waiting, dt));
    }
    yield { duration: 1.1, clip: seat.clip, face: 'closed_smile', pose(t, dt) { nod({ head: 0.1 }); between(wait, waiting, V(dish.x - 0.10, dish.y + 0.012, dish.z + 0.01), V(0.75, -0.04, -0.62), t, dt); } };
    seat.leave?.(hand);
    still();
  }

  // ---------------------------------------------------------------- a cup in both hands
  function* drink(food, seat, { sips = Math.floor(range(4, 7)) } = {}) {
    const cup = new T.Group(); cup.add(food.group); root.add(cup);
    const place = seat.plate ? seat.plate.at.clone() : null, rest = seat.rest.clone().add(V(0, -0.06, 0.01));
    const q = Q(), a = V(), p = V();
    let share = 1, steam = 0, tipped = 0;
    const grips = () => { cup.updateMatrixWorld(true); for (const s of ['L', 'R']) { const g = food.grips[s].clone(); if (s === 'L') g.x -= 0.018; body.hands[s].to(cup.localToWorld(g), { palm: dir(V(s === 'L' ? -1 : 1, 0.05, 0).applyQuaternion(cup.quaternion)), rate: 11 }); } };
    const at = (u, tilt, dt) => {
      const e = S(u, 0, 1); tipped = T.MathUtils.damp(tipped, tilt, 6, dt);
      q.copy(E(0, 0, 0)).slerp(E(-0.18 - tipped, 0, 0), e);
      a.copy(local(body.mouth())).add(V(0, -0.004, 0.004)).sub(p.copy(food.lip).applyQuaternion(q));
      cup.position.lerpVectors(rest, a, e); cup.position.z += 0.03 * Math.sin(e * Math.PI); cup.quaternion.copy(q); grips();
      if ((steam += dt) > 0.32 && share > 0.1) { steam = 0; puffs.add(cup.localToWorld(V(range(-0.015, 0.015), 0.085, range(-0.015, 0.015))), { v: V(0, 0.075, 0), size: 0.03, life: 1.5, strong: 0.28 * (0.35 + share) }); }
    };
    cup.position.copy(place ?? rest);
    if (place) {
      yield { duration: 0.8, clip: seat.clip, face: 'smile', pose(t, dt) { nod({ head: 0.12, body: 0.09 }); body.look(0, -0.7); cup.position.copy(place); cup.quaternion.identity(); grips(); } };
      yield { duration: 0.7, clip: seat.clip, face: 'closed_smile', pose(t, dt) { nod({ head: 0.06 }); cup.position.lerpVectors(place, rest, S(t, 0, 1)); cup.quaternion.identity(); grips(); } };
    }
    yield { duration: range(0.9, 1.6), clip: seat.clip, face: pick(['relieved', 'closed_smile', 'dreamy']), pose(t, dt) { nod({ head: 0.1, tilt: 0.06 * Math.sin(t * 5) }); body.look(0, -0.5); at(0.25 * Math.sin(t * Math.PI), 0, dt); } };
    if (rnd() < 0.75) { let blown = 0; const n = Math.floor(range(2, 4)); yield { duration: n * 0.55 + 0.9, clip: seat.clip, face: (t, s) => (s % 0.55 < 0.36 ? { mouth_o: 1 } : { mouth_flat: 1 }), pose(t, dt, s) { const on = s % 0.55 < 0.36; nod({ head: 0.1 + (on ? 0.05 : 0) }); at(0.55 * S(s, 0, 0.6) * (1 - S(s, n * 0.55 + 0.3, n * 0.55 + 0.9)), 0, dt); if (on && (blown += dt) > 0.1) { blown = 0; puffs.add(body.mouth().add(dir(V(0, -0.01, 0.02))), { v: dir(V((rnd() - 0.5) * 0.4, 0.15, 1)).multiplyScalar(0.13), size: 0.018, life: 0.6, strong: 0.5 }); } } }; }
    for (let n = 0; n < sips; n++) {
      const from = share, to = Math.max(0, 1 - (n + 1) / sips), tilt = lerp(0.25, 1.0, (n + 1) / sips), long = n === sips - 1 ? 1.8 : range(0.8, 1.5);
      yield { duration: range(0.85, 1.15), clip: seat.clip, face: t => (t > 0.7 ? { mouth_o: 1 } : 'smile'), pose(t, dt) { nod({ head: 0.03 * t, neck: 0.03 }); body.look(0, -0.5); at(t, 0, dt); } };
      yield { duration: long, clip: seat.clip, face: { eyes_closed: 1, mouth_o: 1, blush: 0.4 }, pose(t, dt, s) { nod({ head: -0.16 * tilt * S(t, 0, 0.4), neck: -0.05 * tilt + 0.02 * Math.sin(s * 9) }); at(1, tilt * S(t, 0, 0.35), dt); share = lerp(from, to, S(t, 0.2, 1)); food.level(share); } };
      yield { duration: range(0.85, 1.15), clip: seat.clip, face: { eyes_closed: 1, mouth_flat: 1, blush: 0.5 }, pose(t, dt) { nod({ head: 0.03 }); at(1 - t, 0, dt); } };
      yield { duration: range(0.8, 2.2), clip: seat.clip, face: pick(['relieved', 'dreamy', 'closed_smile', 'yummy', 'beam', 'happy']), pose(t, dt) { nod({ tilt: 0.08 * Math.sin(t * 6.3), head: -0.03 }); body.look(0, 0); at(0, 0, dt); } };
      if (seat.between && n < sips - 1 && rnd() < 0.35) yield* seat.between((t, dt) => at(0, 0, dt));
    }
    const from = cup.position.clone(), to = place ?? rest;
    yield { duration: 0.8, clip: seat.clip, face: 'smile', pose(t, dt) { nod({ head: 0.1, body: 0.07 }); cup.position.lerpVectors(from, to, S(t, 0, 1)); cup.quaternion.identity(); grips(); } };
    seat.leave ? seat.leave(cup) : cup.removeFromParent();
    still();
  }

  /** ぽんっ！ things = objects that stand ready but are not seen yet. They spring up with a small puff; Muse starts, then is glad. */
  const base = new Map();
  function puffRing(object, n = 9, size = 0.05) {
    const c = object.getWorldPosition(V());
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + rnd(); puffs.add(c.clone().add(V(Math.cos(a) * 0.05, 0.03, Math.sin(a) * 0.05)), { v: V(Math.cos(a) * 0.16, 0.05 + 0.05 * rnd(), Math.sin(a) * 0.16), size: size * range(0.7, 1.2), life: range(0.45, 0.75), strong: 0.85 }); }
  }
  const spring = t => 1 - Math.exp(-6.5 * t) * Math.cos(t * 13);          // overshoots twice, then rests
  function* arrive(things, clip, { glad } = {}) {
    for (const o of things) { base.set(o, base.get(o) ?? o.scale.clone()); o.visible = false; }
    yield { duration: range(0.35, 0.8), clip, face: 'smile', pose(t) { nod({ head: 0.05, tilt: 0.05 * Math.sin(t * 6) }); body.look(0, -0.5); } };
    let out = false;
    yield { duration: 0.8, clip, face: t => (t < 0.5 ? 'surprised' : glad ?? 'sparkle'), pose(t, dt, s) {
      if (!out) { out = true; for (const o of things) { o.visible = true; puffRing(o); } }
      const k = spring(s), wide = 1 + 0.5 * (1 - k) * Math.exp(-3 * s);
      for (const o of things) o.scale.copy(base.get(o)).multiply(p3.set(Math.max(0.01, k * wide), Math.max(0.01, k), Math.max(0.01, k * wide)));
      nod({ head: -0.12 * Math.exp(-3 * s), neck: -0.05 * Math.exp(-3 * s), body: -0.09 * Math.exp(-3 * s) }); body.look(0, -0.7);
      for (const h of ['L', 'R']) if (t < 0.55) body.hands[h].to(world(V((h === 'L' ? 1 : -1) * 0.21, body.seatHand ?? 0.33, 0.17)), { palm: dir(V(0, 0.2, 1)), rate: 16 });
    } };
    for (const o of things) o.scale.copy(base.get(o));
    yield { duration: range(0.4, 0.9), clip, face: glad ?? pick(['sparkle', 'happy', 'star', 'beam', 'heart']), pose(t, dt, s) { nod({ head: 0.03 * Math.sin(s * 12), body: 0.02 * Math.sin(s * 12), tilt: 0.05 }); body.look(0, -0.6); } };
  }
  const p3 = V();
  /** The dishes go the way they came: a little hop, ぽんっ, and Muse waves after them. */
  function* depart(things, clip) {
    let gone = false;
    const from = things.map(o => o.position.clone());
    yield { duration: 0.75, clip, face: pick(['closed_smile', 'happy', 'wink']), pose(t, dt, s) {
      nod({ head: 0.06 }); body.look(0, -0.5);
      if (t > 0.35) body.hands.R.to(world(V(-0.17 + 0.03 * Math.sin(s * 15), 0.40, 0.22)), { palm: dir(V(0, 0, 1)), rate: 10 });
      const u = clamp(t / 0.7, 0, 1);
      things.forEach((o, i) => { base.set(o, base.get(o) ?? o.scale.clone()); if (gone) return; const sq = 1 - 0.25 * Math.sin(Math.min(1, u * 2) * Math.PI); o.position.y = from[i].y + 0.06 * Math.max(0, Math.sin((u - 0.5) * 2 * Math.PI)); o.scale.copy(base.get(o)).multiply(p3.set(2 - sq, sq, 2 - sq)); });
      if (u >= 1 && !gone) { gone = true; for (const o of things) { puffRing(o, 8, 0.045); o.removeFromParent(); } }
    } };
    still();
  }

  /** ごちそうさま: the end of every meal is something to see. */
  function* finish(seat) {
    const kind = pick(['pat', 'pat', 'lick', 'bow', 'sigh']);
    if (kind === 'pat') yield { duration: range(1.8, 2.8), clip: seat.clip, face: t => (t < 0.7 ? 'relieved' : 'beam'), pose(t, dt, s) { nod({ head: -0.06, body: -0.05 }); const c = 0.02 * Math.sin(s * 7); for (const k of ['L', 'R']) body.hands[k].to(world(V((k === 'L' ? 1 : -1) * (0.075 + c), 0.20 + c * 0.6, 0.235)), { palm: dir(V(k === 'L' ? -0.3 : 0.3, 0, -1)), rate: 7 }); } };
    else if (kind === 'lick') yield { duration: range(1, 1.6), clip: seat.clip, face: t => (Math.sin(t * 9) > 0 ? 'yummy' : 'tongue'), pose(t) { nod({ tilt: 0.12 * Math.sin(t * 6) }); } };
    else if (kind === 'bow') yield { duration: 1.7, clip: seat.clip, face: 'closed_smile', pose(t, dt) { const e = Math.sin(S(t, 0, 1) * Math.PI); nod({ head: 0.3 * e, body: 0.16 * e }); for (const k of ['L', 'R']) body.hands[k].to(world(V((k === 'L' ? 1 : -1) * 0.012, 0.30, 0.27)), { palm: dir(V(k === 'L' ? -1 : 1, 0, 0)), rate: 8 }); } };
    else yield { duration: 1.6, clip: seat.clip, face: 'relieved', pose(t) { nod({ head: -0.1 * Math.sin(t * Math.PI), body: -0.06 * Math.sin(t * Math.PI) }); } };
    still();
  }
  function* meal(food, seat, mood) {
    if (food.how === 'drink') yield* drink(food, seat, mood);
    else if (food.how === 'spoon' || food.how === 'fork') yield* withTool(food, seat, mood);
    else yield* held(food, seat, mood);
    yield* finish(seat);
  }
  return { arrive, depart, puffRing, meal, held, withTool, drink, finish, nod, still, lean };
}
