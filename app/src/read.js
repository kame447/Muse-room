// 本を読む動き。本は両手の中で開き、ページは右から左へ紙らしく曲がってめくれる。
export function createReading(T, { body, props, rnd, pop = null }) {
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), E = (x, y, z) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z, 'YXZ'));
  const { smootherstep: S, damp, lerp } = T.MathUtils;
  const range = (a, b) => a + (b - a) * rnd(), pick = l => l[Math.floor(rnd() * l.length)];
  const { root } = body, world = v => root.localToWorld(v.clone()), dir = v => v.clone().transformDirection(root.matrixWorld);
  const lean = { head: 0, tilt: 0, turn: 0, body: 0 }, want = { ...lean };
  body.layers.push((dt, b) => { for (const k in lean) lean[k] = damp(lean[k], want[k], 7, dt); b.head.rotateX(lean.head); b.head.rotateZ(lean.tilt); b.head.rotateY(lean.turn); b.spine.rotateX(lean.body); });
  const nod = v => Object.assign(want, { head: 0, tilt: 0, turn: 0, body: 0 }, v);
  // what a page does to a small turtle: くじら, うみがめ, くらげ, ヨット, さんごと魚, 月夜の海, かに, 文字
  const FEEL = [['agape', 'sparkle', 'star'], ['proud', 'shy_smile', 'beam', 'heart'], ['dreamy', 'closed_smile'], ['happy', 'wink'], ['sparkle', 'happy'], ['teary', 'sad', 'dreamy', 'relieved'], ['laugh', 'laugh_cry', 'surprised'], ['thinking', 'confused', 'half', 'focus']];

  /** One sitting with the book. seat.clip = sofa_idle or floor_idle; ends after `pages` turns, or sooner when Muse nods off. */
  function* session(seat, { pages = Math.floor(range(3, 7)), sleepy = 0, book: given, from } = {}) {
    const book = given ?? props.book(), hold = new T.Group();
    hold.add(book.group); root.add(hold);
    book.page = Math.floor(rnd() * 4) * 2; book.open(0); book.paint();
    const y0 = seat.height ?? 0.285;
    const lap = V(0, y0 - 0.02, 0.27), up = V(0, y0 + 0.055, 0.285), lapQ = E(0.95, 0, 0), upQ = E(0.52, 0, 0);
    let open = 0, near = 0, hand = 0; const p = V(), gp = {};
    let free = null;                              // the right hand while it turns a page or follows the lines
    const place = (dt, raise = 1, extra = 0) => {
      hold.position.lerpVectors(lap, up, raise); hold.position.z -= near * 0.05; hold.position.y += near * 0.05 + extra;
      hold.quaternion.copy(lapQ).slerp(upQ, raise);
      hold.updateMatrixWorld(true);
      const g = book.grips(open);
      const closed = 1 - open;
      for (const s of ['L', 'R']) {
        const sx = s === 'L' ? 1 : -1;
        const q = hold.quaternion;
        (gp[s] ??= V()).copy(g[s]);
        if (s === 'R' && free) { hand = Math.min(1, hand + dt / 0.55); body.hands.R.to(gp.R.clone().lerp(free, S(hand, 0, 1)), { palm: dir(V(0.5, -0.1, 0.6).applyQuaternion(q)), rate: 14 }); continue; }
        if (s === 'R' && hand > 0.01) { hand = Math.max(0, hand - dt / 0.7); body.hands.R.to(gp.R.clone().lerp(lastFree, S(hand, 0, 1)), { palm: dir(V(0.8, 0.2, -0.3).applyQuaternion(q)), rate: 14 }); continue; }
        body.hands[s].to(gp[s], { palm: dir(V(-sx * (0.55 + 0.45 * closed), 0.35, -0.35 * open).applyQuaternion(q)), rate: 11 });
      }
    };
    const lastFree = V();
    const reach = v => { free = lastFree.copy(v); };
    const read = s => { // the eyes go along the lines, left page first, then the right one
      const line = (s * 0.42) % 1, right = Math.floor(s * 0.42) % 6 >= 3;
      body.look((right ? -0.35 : 0.55) - 0.5 * line * (right ? 1 : 1) + (right ? 0.1 : 0), -0.75);
    };
    // both paws go where the book will be; ぽんっ, there it is between them; then it is opened, and never let go with both
    hold.visible = false;
    yield { duration: 0.8, clip: seat.clip, face: pick(['smile', 'closed_smile']), pose(t, dt) { nod({ head: 0.1 }); body.look(0, -0.7); place(dt, 0.25); } };
    let out = false; const full = book.group.scale.clone();
    yield { duration: 1.0, clip: seat.clip, face: t => (t < 0.4 ? 'surprised' : 'sparkle'), pose(t, dt, s) {
      if (!out) { out = true; hold.visible = true; pop?.(hold); }
      const k = 1 - Math.exp(-9.5 * s) * Math.cos(s * 12); book.group.scale.copy(full).multiplyScalar(Math.max(0.05, k));
      nod({ head: 0.1 - 0.1 * Math.exp(-3 * s), body: -0.04 * Math.exp(-3 * s) }); body.look(0, -0.7); place(dt, 0.25);
    } };
    book.group.scale.copy(full);
    yield { duration: 1.5, clip: seat.clip, face: 'smile', pose(t, dt) { open = S(t, 0.05, 1); book.open(open); nod({ head: 0.12 }); body.look(0, -0.8); place(dt, 0.25 + 0.75 * open); } };
    for (let n = 0; n < pages; n++) {
      const feel = FEEL[book.page % 8], second = FEEL[(book.page + 1) % 8], sec = range(3.2, 8.5), drowsy = sleepy > 0 && n >= pages * 0.5;
      const plain = drowsy ? pick(['sleepy', 'half']) : pick(['smile', 'smile', 'closed_smile', 'smile', 'beam']);
      const sway = range(-0.05, 0.05), hum = !drowsy && rnd() < 0.25;
      yield { duration: sec, clip: seat.clip, face: plain, pose(t, dt, s) {
        near = damp(near, 0, 2, dt); read(s);
        nod({ head: 0.13 + (drowsy ? 0.08 * Math.max(0, Math.sin(s * 1.1)) : 0), tilt: hum ? 0.07 * Math.sin(s * 3.1) : sway, turn: 0.06 * Math.sin(s * 0.5) });
        place(dt, 1, 0.003 * Math.sin(s * 1.5));
      } };
      const act = drowsy ? (rnd() < 0.5 ? 'nod' : 'none') : pick(['feel', 'feel', 'feel', 'point', 'close', 'none', 'look', 'fright']);
      if (act === 'feel') { const f = pick([...feel, ...second]), laugh = /laugh/.test(f); yield { duration: range(1.4, 2.6), clip: seat.clip, face: f, pose(t, dt, s) { nod({ head: 0.05 + (laugh ? 0.05 * Math.sin(s * 14) : 0), body: laugh ? 0.03 * Math.sin(s * 14) : 0, tilt: 0.06 * Math.sin(s * 2) }); body.look(0, -0.5); place(dt); } }; }
      else if (act === 'fright') { // the sea monster page
        yield { duration: 0.8, clip: seat.clip, face: 'scream', pose(t, dt, s) { nod({ head: -0.16, body: -0.08, tilt: 0.03 * Math.sin(s * 34) }); body.look(0, -0.5); place(dt, 1 - 0.5 * S(t, 0, 0.4)); } };
        yield { duration: range(1, 1.8), clip: seat.clip, face: pick(['panic', 'teary', 'half']), pose(t, dt, s) { nod({ head: -0.04, turn: 0.25, tilt: 0.02 * Math.sin(s * 22) }); body.look(-0.4, -0.7); place(dt, 0.55); } };
        yield { duration: range(1, 1.6), clip: seat.clip, face: pick(['relieved', 'laugh', 'awkward', 'tehepero']), pose(t, dt) { nod({ head: 0.08 }); place(dt, 0.55 + 0.45 * t); } };
      }
      else if (act === 'point') { const x0 = rnd() < 0.5 ? 0.11 : -0.04; yield { duration: range(2, 3.4), clip: seat.clip, face: pick(['focus', 'thinking', 'sparkle']), pose(t, dt, s) { nod({ head: 0.16 }); body.look(0.2, -0.8); reach(hold.localToWorld(V(x0 - 0.09 * ((s * 0.6) % 1), -0.035 - 0.018 * (Math.floor(s * 0.6) % 3), -0.02))); if (t > 0.9) free = null; place(dt); } }; free = null; }
      else if (act === 'close') yield { duration: range(1.6, 2.6), clip: seat.clip, face: pick(['focus', 'agape', 'sparkle']), pose(t, dt) { near = damp(near, t < 0.75 ? 1 : 0, 5, dt); nod({ head: 0.1, body: 0.05 }); body.look(0, -0.4); place(dt); } };
      else if (act === 'look') { const x = pick([-1, 1]); yield { duration: range(1.4, 2.4), clip: seat.clip, face: pick(['dreamy', 'smile', 'thinking']), pose(t, dt) { const e = Math.sin(S(t, 0, 1) * Math.PI); nod({ head: 0.13 - 0.2 * e, turn: 0.35 * x * e }); body.look(x * 0.6 * e, 0.3 * e); place(dt, 1 - 0.25 * e); } }; }
      else if (act === 'nod') { // こっくり
        yield { duration: 2.4, clip: seat.clip, face: t => (t < 0.35 ? 'half' : t < 0.8 ? 'doze' : 'surprised'), pose(t, dt) { const sink = S(t, 0.1, 0.72) * (1 - S(t, 0.78, 0.86)); nod({ head: 0.13 + 0.3 * sink, body: 0.06 * sink }); body.look(0, -0.6); place(dt, 1 - 0.6 * sink); } };
        if (rnd() < sleepy) { yield { duration: 1.6, clip: seat.clip, face: 'doze', pose(t, dt) { const e = S(t, 0, 1); nod({ head: 0.13 + 0.25 * e, body: 0.05 * e }); place(dt, 1 - 0.95 * e); } }; return { asleep: true, book, hold }; }
        yield { duration: 0.9, clip: seat.clip, face: 'awkward', pose(t, dt) { nod({ head: 0.08, tilt: 0.05 * Math.sin(t * 25) }); place(dt); } };
      }
      if (n === pages - 1) break;
      // turn the page: the paw takes the lower outer corner, the paper bends after it
      const go = range(1.25, 1.75);
      yield { duration: 0.65, clip: seat.clip, face: 'smile', pose(t, dt) { nod({ head: 0.14 }); body.look(-0.5, -0.8); reach(hold.localToWorld(V(-0.150, -0.085, -0.012))); place(dt); } };
      yield { duration: go, clip: seat.clip, face: 'smile', pose(t, dt) {
        const e = S(t, 0, 1), a = e * Math.PI; book.turn(e);
        nod({ head: 0.14, turn: -0.05 + 0.1 * e }); body.look(-0.5 + e, -0.8);
        if (e < 0.72) reach(hold.localToWorld(V(-0.150 * Math.cos(a), -0.085, -0.012 - 0.125 * Math.sin(a)))); else free = null;
        place(dt);
      } };
      free = null;
    }
    const last = pick(['closed_smile', 'relieved', 'happy', 'beam', 'teary']);
    yield { duration: 1.5, clip: seat.clip, face: last, pose(t, dt) { open = 1 - S(t, 0, 0.95); book.open(open); nod({ head: 0.08 }); body.look(0, -0.6); place(dt, 1 - 0.5 * t); } };
    yield { duration: range(0.7, 1.3), clip: seat.clip, face: pick(['closed_smile', 'relieved', 'proud']), pose(t, dt) { nod({ head: 0.08, tilt: 0.05 * Math.sin(t * 5) }); body.look(0, -0.5); place(dt, 0.5); } };
    if (rnd() < 0.5) yield { duration: range(1.4, 2.4), clip: seat.clip, face: pick(['dreamy', 'relieved', 'heart']), pose(t, dt, s) { near = damp(near, 0.45, 5, dt); nod({ head: 0.1, tilt: 0.09 * Math.sin(s * 2) }); place(dt, 0.5 + 0.12 * S(t, 0, 0.4)); } };      // held to the tummy, both arms still to be seen round it
    nod({});
    return { asleep: false, book, hold };
  }
  return { session, nod };
}
