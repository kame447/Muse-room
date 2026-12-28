// Museがすること。どれも、来るたびに長さ、順番、しぐさ、顔、場所が変わる。
//   all.<名前> = { ja, base 選ばれやすさ, hours 時刻の重み, need 気持ちの重み, night 夜の重み, work 仕事中の重み, kind 同じ仲間, spot 場所, why 理由, *run(options) }
import { MEALS, SNACKS } from './mind.js';

export function createActs(kit) {
  const { rnd, T, V, S, scene, state, body, hero, nav, mind, props, crumbs, puffs, eat, read, range, pick, maybe, anchors, once, loop, wait, turnTo, go, sitAt, floorSit, stand, lie, wake, gesture, look, answer, eyeOfViewer, yawTo, flat, local, to, idleOf, speak, talk, logLine } = kit;
  const ASIDE = /^(pet|mediate|boat|plant|missed|pop|startled|sleeptalk|sleepycall|dizzy)$/;       // said to a creature, to a yacht, to the plant, or to nobody
  const say = (key, chance = 1, extra) => { if (maybe(chance)) speak(talk.line(key, extra), undefined, { aside: ASIDE.test(key) }); };
  const at = name => anchors[name].p;
  const friends = () => state.friends;
  const near = () => { // the creature that is closest, to look at or to talk to
    let best = null, d = 2.6;
    for (const [name, o] of Object.entries(state.actors)) if (name !== 'Muse' && o.visible !== false) { const k = o.position.distanceTo(hero.position); if (k < d) { d = k; best = { name, o, d }; } }
    return best;
  };
  const glance = (chance = 0.5) => { if (!maybe(chance)) return; const n = near(); if (n) look(() => n.o.position, range(1.5, 3)); };

  /** Creatures that keep her company while she goes on with something. It ends when the act ends, whatever ended it. */
  const party = (scene, chance = 1) => {
    if (!friends()?.meet || !maybe(chance) || state.party) return null;
    const h = friends().meet(scene, null, { at: { x: hero.position.x, z: hero.position.z, yaw: hero.rotation.y } });
    if (h) state.party = h; return h;
  };
  const partyOver = () => { state.party?.cancel?.(); state.party = null; };

  // ---------------------------------------------------------------- eating
  let top = null; const find = re => { let hit = null; kit.scene.traverse(o => { if (!hit && o.isMesh && re.test(o.name)) hit = o; }); return hit; };
  const tableTop = () => (top ??= (() => { const m = find(/^table_top/); return m ? new T.Box3().setFromObject(m) : new T.Box3(V(1.3, 0, -2.4), V(2.7, 0.868, -1.05)); })());
  function setting(place) {
    if (place === 'table') {
      const box = tableTop(), h = box.max.y - at('meal').y, c = box.getCenter(V()), r = (box.max.x - box.min.x) / 2;
      return { clip: 'chair_idle', rest: V(0, h + 0.10, 0.27), plate: { at: V(0, h + 0.003, 0.385), lying: true }, ground: p => (flat(p, c) < r && p.y > box.max.y - 0.06 ? box.max.y : nav.floor(p)) };
    }
    const chair = place === 'desk';
    return { clip: chair ? 'chair_idle' : place === 'sofa' ? 'sofa_idle' : 'floor_idle', rest: V(0, chair ? 0.42 : 0.375, chair ? 0.225 : 0.255), plate: null, free: true, ground: p => (place === 'floor' || p.z - 0 > 1e9 ? nav.floor(p) : flat(p, hero.position) < 0.45 ? hero.position.y : nav.floor(p)) };
  }
  const WHERE = { pan: ['table', 'table', 'floor', 'desk'], onigiri: ['table', 'table', 'floor', 'desk'], suika: ['table', 'floor', 'floor'], cookie: ['sofa', 'table', 'floor', 'desk'], corn: ['table', 'floor'], dango: ['table', 'sofa', 'floor'], softcream: ['sofa', 'floor', 'floor'], soup: ['table'], pancake: ['table'], cocoa: ['table', 'sofa', 'sofa', 'desk'] };
  /** Small things that come between two bites. hold keeps the food in the paws meanwhile. */
  function between(clip) {
    return function* (hold) {
      const n = near(), what = pick(['look', 'look', n ? 'friend' : 'look', 'hum', 'swing', 'viewer']);
      if (what === 'friend') { look(() => n.o.position, 2.4); yield { duration: range(1.6, 2.6), clip, face: pick(['smile', 'closed_smile', 'happy']), pose: (t, dt) => hold(t, dt) }; }
      else if (what === 'viewer') { look(eyeOfViewer, 2.2); yield { duration: range(1.4, 2.4), clip, face: pick(state.watched ? ['shy_smile', 'shy', 'happy', 'wink'] : ['beam', 'happy', 'shy_smile', 'wink']), pose: (t, dt) => hold(t, dt) }; }
      else if (what === 'look') { const a = pick([-1, 1]); yield { duration: range(1.4, 2.6), clip, face: pick(['smile', 'thinking', 'smile']), pose(t, dt) { eat.nod({ turn: 0.4 * a * Math.sin(t * Math.PI) }); hold(t, dt); } }; }
      else yield { duration: range(1.6, 3), clip, face: pick(['closed_smile', 'beam']), pose(t, dt, s) { eat.nod({ tilt: 0.12 * Math.sin(s * 3.2) }); hold(t, dt); } };
    };
  }
  const TOOLS = { soup: ['spoon'], pancake: ['fork'], cocoa: ['plate'], softcream: ['plate'] };
  const NEEDS = { read: ['book'], conch: ['conch'], ball: ['ball'], bubbles: ['bubble_pot', 'bubble_wand'], water: ['watering_can'], cook: ['soup', 'spoon'], beach: ['conch'] };
  /** Things she uses are fetched ahead. If one isn't there yet she thinks for a moment; false when it doesn't come at all. */
  function* need(...ids) {
    ids = ids.filter(id => !props.has(id)); if (!ids.length) return true;
    for (const id of ids) props.load(id).catch(() => {});
    yield { duration: 20, clip: idleOf(), face: 'thinking', soft: true, until: () => props.has(...ids) };
    return props.has(...ids);
  }
  function* eatFood(id, place, { meal = null, hungry = false } = {}) {
    const food = props.food(id), seat = setting(place), ja = food.ja;
    const table = [], drop = food.how === 'spoon' || food.how === 'fork' || food.how === 'drink';
    state.eating = id;
    state.tidy.push(() => { state.eating = null; });
    logLine('eat', pick(meal ? [`${meal.name}は${ja}`, `${meal.name}の時間。${ja}を食べています`] : hungry ? [`おなかがすいて、${ja}をもぐもぐ`, `${ja}を食べています`] : [`${ja}を食べています`, `おやつに${ja}`, `${ja}でひとやすみ`]));
    seat.between = between(seat.clip);
    if (!party('muse_meal', 0.65) && maybe(0.4)) friends()?.gather?.(hero.position, { n: 2, radius: 0.85 });
    const g = food.group;
    if (seat.plate) {
      const p = seat.plate.at;
      seat.plate.lying = food.how === 'bite' && id !== 'onigiri';
      if (!drop) { if (id === 'softcream') seat.plate = null; else { const plate = props.thing('plate'); plate.position.copy(p); hero.add(plate); table.push(plate); } }
      if (seat.plate) { g.position.copy(p); if (!drop) { g.position.y += seat.plate.lying ? 0.03 : food.how === 'skewer' ? 0.13 : 0.07; if (seat.plate.lying) g.rotation.x = Math.PI / 2 - 0.12; } }
      else g.position.copy(seat.rest).add(V(0, 0.02, 0.03));
    } else g.position.copy(seat.rest).add(V(0, 0.01, 0.05));
    hero.add(g); table.push(g);
    const left = drop ? [g] : table.filter(o => o !== g);
    seat.leave = o => { o.userData.held = true; left.push(o); };
    yield* eat.arrive(table, seat.clip);
    if (food.how !== 'spoon' && food.how !== 'fork') { g.removeFromParent(); g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); if (food.how === 'drink') left.length = 0; }
    say('itadakimasu', 0.55);
    // now and then something goes wrong: the ice falls down, and a new one comes
    if (id === 'softcream' && maybe(0.2)) yield* oops(props.food(id), seat);
    yield* eat.meal(food, seat, { hungry });
    say('gochisou', 0.6);
    const rest = left.filter(o => o.parent);
    if (rest.length) yield* eat.depart(rest, seat.clip);
    mind.eaten(!!meal || hungry); partyOver(); state.lastEaten = state.time;
    state.eating = null; state.tidy.length = 0;
    if (maybe(0.3)) mind.nudge('nap', 3, 'おなかがいっぱいで眠そう'); else if (maybe(0.4)) mind.nudge('dance', 3, 'おなかがいっぱいでごきげん');
  }
  function* oops(food, seat) {
    const g = food.group; hero.add(g);
    const hold = dt => { for (const k of ['L', 'R']) body.hands[k].to(g.localToWorld(food.spots[0][k].clone().divide(g.scale)), { palm: to(k === 'L' ? -1 : 1, 0.2, 0), rate: 12 }); };
    yield { duration: 1.4, clip: seat.clip, face: 'sparkle', pose(t, dt, s) { g.position.copy(seat.rest); g.rotation.z = 0.25 * t * Math.sin(s * 9); eat.nod({ tilt: 0.1 }); hold(dt); } };
    const from = g.position.clone(); let v = 0, y = from.y; const ground = nav.floor(hero.position) - hero.position.y;
    yield { duration: 0.9, clip: seat.clip, face: t => (t < 0.3 ? 'shocked' : 'agape'), pose(t, dt) { v -= 3.2 * dt; y = Math.max(ground + 0.05, y + v * dt); g.position.set(from.x, y, from.z + 0.32 * Math.min(1, t * 1.6)); g.rotation.x = Math.min(2.9, t * 4); eat.nod({ head: 0.1, body: 0.06 }); body.look(0, -1); for (const k of ['L', 'R']) body.hands[k].to(local((k === 'L' ? 1 : -1) * 0.1, seat.rest.y, 0.27), { palm: to(k === 'L' ? -0.4 : 0.4, 0.9, 0.2), rate: 10 }); } };
    logLine('eat', 'ソフトクリームが落ちちゃった');
    yield { duration: range(1.4, 2.2), clip: seat.clip, face: 'gaan', pose() { eat.nod({ head: 0.16 }); } };
    yield { duration: range(2, 3.2), clip: seat.clip, face: t => (t < 0.3 ? 'teary' : 'cry'), pose(t, dt, s) { eat.nod({ head: 0.12 + 0.03 * Math.sin(s * 14), body: 0.03 * Math.sin(s * 14) }); for (const k of ['L', 'R']) body.hands[k].to(body.headPoint((k === 'L' ? 1 : -1) * 0.1, 0.74, 0.21), { palm: to(0, 0, -1), rate: 7 }); } };
    g.userData.held = true;
    yield* eat.depart([g], seat.clip);
    const fresh = props.food('softcream').group; fresh.position.copy(seat.rest).add(V(0, 0.02, 0.03)); hero.add(fresh);
    yield* eat.arrive([fresh], seat.clip, { glad: 'laugh_cry' }); fresh.removeFromParent();
  }
  function* eatRun({ meal = null, food = null, place = null } = {}) {
    const hungry = mind.need.food > 72, id = food ?? mind.food(meal ? meal.foods : mind.need.food > 60 && maybe(0.6) ? MEALS[1].foods : SNACKS, k => props.has(k));
    const busyAtDesk = state.seat === 'work' && state.working?.on;
    let where = place ?? (busyAtDesk && WHERE[id].includes('desk') ? 'desk' : meal ? (WHERE[id].includes('table') ? 'table' : 'sofa') : state.posture === 'sofa' && WHERE[id].includes('sofa') ? 'sofa' : pick(WHERE[id]));
    if (!WHERE[id].includes(where) || (where === 'desk' && !(state.working?.on || state.seat === 'work'))) where = WHERE[id][0];
    logLine('eat', pick(meal ? [`${meal.name}の時間です`, `そろそろ${meal.name}`] : hungry ? ['おなかがぺこぺこ', 'おなかが鳴りました'] : ['なにか食べたくなりました', 'おやつにしようかな']));
    if (meal) say('mealtime', 0.8, meal); else if (food) say('given', 0.8); else say('hungry', 0.4);
    if (state.posture === 'stand' && maybe(0.4)) yield* gesture('belly_pat');
    let ok = true;
    if (where === 'table') ok = yield* sitAt('meal'); else if (where === 'sofa') ok = yield* sitAt('sofa'); else if (where === 'desk') ok = yield* sitAt('work');
    else { const p = nav.anywhere(rnd, { near: maybe(0.6) ? at('rug') : at('window'), r: 1.1, need: 0.5 }); ok = yield* floorSit(p, viewerYaw(0.5)); }
    if (ok === false || !(yield* need(id, ...(TOOLS[id] ?? ['plate'])))) return;
    yield* eatFood(id, where, { meal, hungry });
    if (maybe(0.3)) { // seconds
      const more = pick(['cocoa', 'cookie', 'dango']);
      if (more !== id && WHERE[more].includes(where) && !state.asked) { speak(talk.line('more')); yield* eatFood(more, where); }
    }
    if (maybe(0.5)) yield* gesture(pick(['shift', 'laugh', 'yawn', 'look']));
  }
  /** Facing the visitor, more or less: nobody turns her back for no reason. */
  const viewerYaw = (loose = 0.7) => yawTo(hero.position, eyeOfViewer()) + range(-loose, loose);

  // ---------------------------------------------------------------- at the computer
  const fed = () => state.time - (state.lastEaten ?? -999) < 420;
  // the computer: every press of a paw writes a few letters on the screen; the right paw goes to the shell mouse now and then
  const press = { L: 0, R: 0, dL: 0, dR: 0 }, fingers = V();
  const typing = (t, dt) => {
    if (!state.desk?.key || !dt) return;
    for (const k of ['L', 'R']) { const y = hero.worldToLocal(body.bones['grip_' + k].getWorldPosition(fingers)).y, d = (y - press[k]) / dt; if (press['d' + k] < -0.1 && d > -0.04) state.desk.key(); press[k] = y; press['d' + k] = d; }
  };
  const write = (seconds, more = {}) => { state.desk?.screen('code'); return loop('work', seconds, { pose: typing, ...more }); };
  function* useMouse(kind) {
    const m = state.desk?.mouse; if (!m || m.busy) return;
    const down = V(0, -1, 0), long = 3.1 + range(0.2, 0.7); let begun = false;
    yield { duration: 0.45 + long, clip: 'work', pace: () => 0.06, soft: true, face: t => (t < 0.62 ? 'focus' : pick2(3) ? 'smile' : 'thinking'),
      pose(t, dt, s) { // the paw is there first, then the mouse goes with it
        if (!begun && s > 0.45) { begun = true; m.use(kind); }
        if (t < 0.93) body.hands.R.to(m.palm, { palm: down, rate: 9 });
        const e = S(s, 0, 0.5) * (1 - S(t, 0.88, 1)); eat.nod({ turn: -0.12 * e, body: 0.03 * e, tilt: -0.03 * e });
      } };
    eat.still();
  }
  function* workRun({ why, minutes } = {}) {
    const real = state.working?.on;
    logLine('work', real && state.working.text ? state.working.text : pick(['貝のパソコンでお仕事中', 'パソコンに向かっています', 'なにか書いています', '調べものをしています']));
    if ((yield* sitAt('work')) === false) return;
    if (maybe(0.4)) yield* gesture('shift', 'stretch');
    const until = state.time + (minutes ? minutes * 60 : real ? range(100, 240) : range(35, 95));
    let stuck = 0, first = true, mouseAt = state.time + range(6, 16); const desk = state.desk;
    desk?.screen('code'); state.tidy.push(() => state.desk?.screen('idle'));
    party('muse_work', 0.45);
    while (state.time < until && !state.asked) {
      if (real && !state.working?.on) { say('workdone'); yield* gesture('cheer'); break; }
      const face = stuck ? pick(['focus', 'troubled', 'half']) : pick([undefined, undefined, 'focus', 'smile', 'closed_smile', 'determined']);
      if (!first || maybe(0.7)) yield* write(range(5, 15), { speed: stuck ? range(0.6, 0.85) : range(0.88, 1.25), ...(face ? { face } : {}) });
      first = false;
      if (state.asked) break;
      if (desk?.mouse && state.time > mouseAt) { mouseAt = state.time + range(14, 38); yield* useMouse(maybe(0.7) ? 'file' : 'run'); continue; }
      const tired = mind.need.energy < 32;
      const next = mind.weigh([['type', 3], ['think', 2.2], ['look', 1.4], ['stretch', tired ? 2 : 1], ['shift', 0.8], ['yawn', tired ? 2.4 : 0.5], ['doze', tired ? 1.8 : 0.1], ['laugh', 0.7], ['stuck', stuck ? 0 : 0.9], ['solved', stuck ? 3.5 : 0.35], ['drink', fed() ? 0 : 0.7], ['snack', fed() ? 0 : mind.need.food > 65 ? 1.4 : 0.25], ['swing', 0.8], ['hum', 0.6], ['viewer', 0.7]]);
      if (!/^(type|stuck|solved)$/.test(next)) desk?.screen('hold');
      if (next === 'stuck') { stuck = 1; if (desk) { desk.stuck(); yield* loop('work', 16, { speed: 1.3, face: 'focus', pose: typing, until: () => desk.screen().state === 'error' }); } say('stuck', 0.5); yield* gesture('think'); const f = pick(['confused', 'jito', 'panic', 'angry', 'disappointed', 'troubled']); yield* wait(range(1.2, 2.4), { face: f, pose: f === 'angry' ? (t, dt, s) => { eat.nod({ head: 0.05, body: 0.03 * Math.sin(s * 16) }); } : undefined }); }
      else if (next === 'solved') { stuck = 0; if (desk) { desk.solved(); yield* loop('work', 14, { speed: 1.15, face: 'determined', pose: typing, until: () => desk.screen().state === 'fixed' }); } say('solved', 0.6); yield* gesture('cheer'); yield* wait(range(0.8, 1.6), { face: pick(['proud', 'smug', 'beam']) }); }
      else if (next === 'drink' || next === 'snack') { partyOver(); yield* eatFood(next === 'drink' ? 'cocoa' : pick(['cookie', 'onigiri', 'pan']), 'desk'); logLine('work', pick(['お仕事のつづき', 'パソコンに向かっています'])); }
      else if (next === 'swing') yield* loop('seat_swing', range(3, 7));
      else if (next === 'hum') yield* wait(range(2.5, 5), { face: 'closed_smile', pose: (t, dt, s) => eat.nod({ tilt: 0.1 * Math.sin(s * 3.3) }) });
      else if (next === 'viewer') { look(eyeOfViewer, 2.6); state.react.wave(maybe(0.5) ? 1.6 : 0); yield* wait(range(1.8, 2.8), { face: pick(['happy', 'beam', 'wink', 'shy_smile']) }); }
      else if (next !== 'type') yield* gesture(next);
      eat.still();
    }
    partyOver();
    if (!real || maybe(0.3)) { yield* gesture(pick(['stretch', 'yawn', 'cheer'])); mind.nudge('dance', 2.4, 'お仕事のあとの体そう'); mind.nudge('window', 2, 'ひと息つきたくて'); mind.nudge('eat', 1.6); }
  }

  // ---------------------------------------------------------------- the book
  function* readRun({ where = maybe(0.72) ? 'sofa' : 'floor', pages } = {}) {
    logLine('read', pick(['本を読もうかな', '海の絵本をさがしています']));
    if (state.posture === 'stand' && maybe(0.6)) { // choose one at the shelf first
      if ((yield* go(at('bookshelf'), { yaw: anchors.bookshelf.yaw })) === false) return;
      yield* gesture(pick(['think', 'tiptoe', 'look']));
    }
    if ((where === 'sofa' ? yield* sitAt('sofa') : yield* floorSit(nav.anywhere(rnd, { near: at('rug'), r: 1, need: 0.5 }), viewerYaw(0.8))) === false) return;
    if (maybe(0.4)) yield* gesture('shift');
    logLine('read', pick(where === 'sofa' ? ['ソファで海の絵本を読んでいます', '本の中へおでかけ中', 'しずかに本を読んでいます'] : ['ラグの上で絵本を読んでいます', '床にすわって読書中']));
    if (where === 'sofa') party('muse_story', 0.6);
    const tired = mind.need.energy < 38 || mind.night();
    state.actLooks = true;
    const end = yield* read.session({ clip: idleOf(), height: 0.285 }, { pages, sleepy: pages ? 0 : tired ? 0.75 : mind.need.energy < 55 ? 0.25 : 0.04 });
    state.actLooks = false; if (!end?.asleep) partyOver();
    if (end?.asleep) { // nodded off over the book
      logLine('sleep', '本を読みながら寝てしまいました');
      state.sleeping = true;
      yield* loop(idleOf(), range(9, 22), { face: (t, s) => (Math.sin(s * 0.5) > 0.5 ? 'doze' : 'sleeping'), pose: (t, dt, s) => eat.nod({ head: 0.3 + 0.02 * Math.sin(s * 1.6), body: 0.05 + 0.012 * Math.sin(s * 1.6), tilt: 0.12 }) });
      state.sleeping = false; eat.still();
      yield* loop(idleOf(), 1.1, { face: 'surprised' }); say('dozed', 0.7); yield* loop(idleOf(), 1.3, { face: pick(['awkward', 'tehepero']) });
    }
    partyOver();
    if (end?.hold) { eat.puffRing(end.hold, 7, 0.04); end.hold.removeFromParent(); }
    if (maybe(0.4)) yield* gesture(pick(['stretch', 'yawn', 'think']));
    mind.nudge('aquarium', 2.2, '絵本で見た魚に会いたくて'); if (maybe(0.4)) mind.nudge('conch', 2.5, '海の音が聞きたくて');
  }

  // ---------------------------------------------------------------- sleep
  function* sleepRun({ already = false } = {}) {
    if (!already) {
      logLine('sleep', pick(mind.night() ? ['もう寝る時間', 'ねむくなってきました'] : ['ねむたくて、ベッドへ', 'ちょっとお昼寝']));
      say('goodnight', 0.7);
      if (state.posture === 'stand' && maybe(0.6)) yield* gesture('yawn');
      if ((yield* sitAt('bed')) === false) return;
      if (maybe(0.5)) yield* wait(range(1, 2.4), { face: pick(['sleepy', 'dreamy', 'half']) });
      yield* lie();
    }
    logLine('sleep', pick(['すやすや眠っています', '貝のベッドでぐっすり', '夢を見ています']));
    party('muse_nap', 0.7);
    const until = state.time + (mind.night() ? range(150, 420) : range(35, 80));
    while (state.time < until && !state.asked) {
      yield* loop('bed_sleep', range(9, 24), { speed: range(0.85, 1.05), face: (t, s) => (Math.sin(s * 0.37 + 1) > 0.86 ? 'doze' : 'sleeping') });
      if (state.asked) break;
      const next = pick(['turn', 'mumble', 'nothing', 'dream']);
      if (next === 'turn') yield* once('bed_turn', { speed: range(0.85, 1.05) });
      else if (next === 'mumble') { say('sleeptalk', 0.8); yield* loop('bed_sleep', 2.4, { face: (t, s) => ({ eyes_closed: 1, [Math.floor(s * 5) % 2 ? 'mouth_wavy' : 'mouth_flat']: 1 }) }); }
      else if (next === 'dream') yield* loop('bed_sleep', range(2, 4), { face: pick([{ eyes_closed: 1, mouth_smile_wide: 1, blush: 0.6 }, 'relieved', { eyes_closed: 1, mouth_frown: 1, brows_worried: 1 }]) });
    }
    yield* getUp();
  }
  function* getUp() {
    if (state.posture !== 'lie') return;
    partyOver();
    logLine('wake', pick(mind.hour() < 10 && !mind.night() ? ['おはよう', '目がさめました'] : ['目がさめました', 'むくっと起きました']));
    yield* wake({ speed: range(0.95, 1.1) });
    say('wake', 0.7);
    if (maybe(0.5)) yield* gesture(pick(['yawn', 'stretch']));
    if (!state.asked && maybe(0.8)) { mind.nudge('window', 3, '起きて海を見たくて'); mind.nudge('eat', 1.8); }
  }
  function* napRun() {
    logLine('sleep', pick(['ソファでひと休み', 'うとうとしてきました']));
    if ((yield* sitAt('sofa')) === false) return;
    if (maybe(0.7)) yield* gesture('doze', 'yawn');
    yield* lie();
    logLine('sleep', pick(['うたた寝をしています', 'ソファでお昼寝中']));
    party('muse_nap', 0.7);
    const until = state.time + range(25, 60);
    while (state.time < until && !state.asked) { yield* loop('sleep', range(6, 14), { face: (t, s) => (Math.sin(s * 0.5 + 2) > 0.8 ? 'doze' : 'sleeping') }); if (maybe(0.4)) say('sleeptalk', 0.6); }
    yield* getUp();
  }

  // ---------------------------------------------------------------- looking
  function* windowRun() {
    logLine('window', pick(['窓の外の海をながめています', 'ヨットが見えるかな', '海を見ています']));
    if ((yield* go(at('window').clone().add(V(range(-0.12, 0.25), 0, range(0, 0.15))), { yaw: anchors.window.yaw + range(-0.25, 0.25) })) === false) return;
    const sea = V(2.6 + range(-1, 1), 1.6, -9);
    const until = state.time + range(14, 38);
    while (state.time < until && !state.asked) {
      look(() => sea, 6); sea.x = 2.8 + range(-1.8, 1.8); sea.y = range(1.2, 2.2);
      const next = pick(['watch', 'watch', 'tiptoe', 'wave', 'sigh', 'hum', 'yawn']);
      if (next === 'watch') yield* loop('watch', range(5, 11), { face: maybe(0.5) ? pick(['dreamy', 'smile', 'sparkle', 'closed_smile']) : undefined });
      else if (next === 'wave') { say('boat', 0.7); yield* once('wave'); }
      else if (next === 'sigh') yield* wait(range(2, 4), { face: pick(['dreamy', 'relieved', 'thinking']) });
      else yield* gesture(next);
    }
  }
  function* aquariumRun() {
    logLine('aquarium', pick(['水そうの魚に会いに', '水そうをのぞいています']));
    if ((yield* go(at('aquarium').clone().add(V(range(-0.35, 0.2), 0, range(0, 0.12))), { yaw: anchors.aquarium.yaw + range(-0.2, 0.2) })) === false) return;
    logLine('aquarium', pick(['水そうの魚を目で追いかけています', '魚たちにごあいさつ', 'チンアナゴはどこかな']));
    const fish = V(3.9, 1.2, -3.3), until = state.time + range(14, 34); let t0 = 0;
    const follow = () => { t0 += 0.016; return fish.set(3.9 + 0.75 * Math.sin(t0 * 0.9), 1.25 + 0.14 * Math.sin(t0 * 1.7), -3.3); };
    while (state.time < until && !state.asked) {
      look(follow, 7);
      const next = pick(['tiptoe', 'watch', 'watch', 'gasp', 'wave', 'hum', 'funny']);
      if (next === 'watch') yield* loop('watch', range(4, 9), { face: maybe(0.5) ? pick(['sparkle', 'smile', 'happy']) : undefined });
      else if (next === 'gasp') yield* wait(range(1.6, 2.6), { face: pick(['agape', 'surprised', 'star']) });
      else if (next === 'wave') yield* once('wave');
      else if (next === 'funny') { yield* wait(1.6, { face: 'tongue', pose: (t, dt, s) => eat.nod({ tilt: 0.14 * Math.sin(s * 6) }) }); yield* gesture('laugh'); eat.still(); }
      else yield* gesture(next);
    }
  }
  function* conchRun() {
    logLine('conch', '貝がらを耳にあてています');
    const where = pick(['stand', 'floor', state.posture === 'sofa' ? 'sofa' : 'stand']);
    if (where === 'floor') { if ((yield* floorSit(nav.anywhere(rnd, { near: V(2.6, 0, 3.2), r: 1.2, need: 0.5 }), viewerYaw(0.6))) === false) return; }
    else if (where === 'stand') if ((yield* go(nav.anywhere(rnd, { near: V(2.4, 0, 3), r: 1.3 }), { yaw: viewerYaw(0.6) })) === false) return;
    const shell = props.thing('conch'); shell.userData.held = true; hero.add(shell);
    const y = state.posture === 'stand' ? 0.38 : 0.34, low = V(-0.085, y, 0.29), hear = props.spot(shell, 'conch_ear'), p = V(), q = new T.Euler();
    const hold = (u, dt) => { // from in front of the chest up to the ear: the opening rests against the side of the head
      q.set(0.25 * u, 0.35 * (1 - u) + 0.25 * u, -0.12 * u - 0.5 * (1 - u) * 0);
      const ear = hero.worldToLocal(body.headPoint(-0.262, 0.735, 0.075)).sub(hear.clone().applyEuler(q)); p.copy(low).lerp(ear, u); p.z += 0.1 * Math.sin(u * Math.PI); p.x -= 0.06 * Math.sin(u * Math.PI);
      shell.position.copy(p); shell.rotation.copy(q);
      body.hands.R.to(hero.localToWorld(p.clone().add(V(-0.01, -0.035, -0.01))), { palm: to(1, 0.1, 0.15), rate: 11, pole: [1, -0.6, 0.1] });
      if (u < 0.5) body.hands.L.to(local(0.075, y - 0.02, 0.27), { palm: to(-1, 0.2, 0), rate: 8 });
    };
    state.busyHands = true;
    hold(0, 0);
    yield* eat.arrive([shell], idleOf(), { glad: 'sparkle' });
    yield { duration: 1.2, clip: idleOf(), face: 'smile', soft: true, pose: (t, dt) => { hold(0, dt); eat.nod({ head: 0.1 }); body.look(0, -0.7); } };
    yield { duration: 0.9, clip: idleOf(), face: 'closed_smile', pose: (t, dt) => hold(S(t, 0, 1), dt) };
    say('conch', 0.7);
    for (let k = 0, n = Math.floor(range(2, 4)); k < n && !state.asked; k++) yield { duration: range(4, 8), clip: idleOf(), soft: true, face: pick(['dreamy', 'relieved', 'closed_smile', 'dreamy']), pose: (t, dt, s) => { hold(1, dt); eat.nod({ tilt: -0.10 + 0.07 * Math.sin(s * 1.2), body: 0.012 * Math.sin(s * 1.2) }); } };
    yield { duration: 0.8, clip: idleOf(), face: pick(['happy', 'sparkle', 'teary']), pose: (t, dt) => { hold(1 - S(t, 0, 1), dt); eat.still(); } };
    yield* eat.depart([shell], idleOf());
    state.busyHands = false; mind.nudge('window', 2, '本物の海も見たくて');
  }

  // ---------------------------------------------------------------- moving
  function* danceRun({ why } = {}) {
    logLine('dance', pick([why ?? 'おどりたい気分', '音楽が聞こえてきたみたい']));
    if ((yield* go(nav.anywhere(rnd, { near: at('rug'), r: 0.7, need: 0.7 }), { yaw: viewerYaw(0.25) })) === false) return;
    const guests = party('muse_dance', 0.75);
    logLine('dance', guests ? 'みんなでダンス' : pick(['ノリノリでダンス中', 'くるくるおどっています']));
    if (maybe(0.6)) yield* gesture('hum');
    const speed = range(0.92, 1.08), rounds = pick([1, 1, 2, 2, 3]);
    for (let k = 0; k < rounds && !state.asked; k++) { yield* loop('dance', 8 / speed, { speed, face: (t, s) => (Math.floor(s / 2) % 4 === 3 ? pick2(k) : Math.floor(s / 2) % 4 === 1 ? 'beam' : 'happy') }); if (maybe(0.4)) yield* once('spin'); }
    partyOver();
    const end = pick(['dizzy', 'proud', 'tired', 'bow', 'star']);
    if (end === 'dizzy') { yield* once('spin', { speed: 1.25 }); yield* once('spin', { speed: 1.5, face: 'dizzy' }); say('dizzy', 0.6); yield* wait(1.8, { face: 'dizzy', pose: (t, dt, s) => eat.nod({ tilt: 0.2 * Math.sin(s * 4), body: 0.06 * Math.sin(s * 3) }) }); eat.still(); yield* floorSit(); yield* loop('floor_idle', range(1.6, 2.8), { face: 'knocked_out' }); yield* loop('floor_idle', 1.4, { face: 'tehepero' }); }
    else if (end === 'bow') yield* once('bow');
    else if (end === 'star') { look(eyeOfViewer, 2); yield* once('cheer'); yield* wait(1.2, { face: 'star' }); }
    else yield* wait(range(1.4, 2.4), { face: end === 'proud' ? 'proud' : 'relieved' });
  }
  const pick2 = k => ['star', 'laugh', 'wink'][k % 3];
  function* ballRun() {
    logLine('ball', pick(['ビーチボールで遊んでいます', 'ボール遊び']));
    if ((yield* go(nav.anywhere(rnd, { near: at('rug'), r: 1, need: 0.75 }), { yaw: viewerYaw(0.35) })) === false) return;
    const ball = props.thing('ball'), r = 0.07 * props.size.ball; scene.add(ball); state.tidy.push(() => { if (ball.parent) { eat.puffRing(ball, 6, 0.045); ball.removeFromParent(); } });
    const rest = V(0, 0.42, 0.33), pos = V(); let spin = 0;
    const hold = (p, gap = 0) => { for (const k of ['L', 'R']) body.hands[k].to(local((k === 'L' ? 1 : -1) * (r * 0.94 + gap) + p.x, p.y - 0.012, p.z), { palm: to(k === 'L' ? -1 : 1, 0.25, 0), rate: 16 }); };
    ball.position.copy(local(rest.x, rest.y, rest.z)); state.busyHands = true;
    yield* eat.arrive([ball], 'idle', { glad: 'happy' });
    const tosses = Math.floor(range(3, 8)); let caught = 0;
    for (let k = 0; k < tosses && !state.asked; k++) {
      const high = range(0.45, 1.0), air = 2 * Math.sqrt(2 * high / 3.4), miss = k > 1 && maybe(0.22), side = range(-1, 1);
      yield { duration: 0.6, clip: 'idle', face: pick(['smile', 'determined', 'happy']), pose(t) { const e = Math.sin(t * Math.PI); pos.set(0, rest.y - 0.10 * e, rest.z); ball.position.copy(hero.localToWorld(pos.clone())); hold(pos); eat.nod({ body: 0.05 * e, head: 0.03 }); body.look(0, -0.4); } };
      yield { duration: air, clip: 'idle', face: miss ? t => (t > 0.7 ? 'agape' : 'happy') : 'happy', pose(t, dt) {
        const y = rest.y + 4 * high * t * (1 - t); pos.set(miss ? side * 0.4 * t : 0, y, rest.z + (miss ? 0.32 * t : 0)); spin += dt * 7;
        ball.position.copy(hero.localToWorld(pos.clone())); ball.rotation.set(spin, spin * 0.4, 0);
        look(() => ball.position, 0.4); hold(V(0, rest.y + 0.1 * Math.sin(Math.min(1, t * 3) * Math.PI) + (t > 0.7 ? 0.05 : 0), rest.z), 0.05); eat.nod({ body: -0.03 });
      } };
      if (!miss) { caught++; if (k === tosses - 1 || maybe(0.25)) yield { duration: 0.9, clip: 'idle', soft: true, face: pick(['proud', 'beam', 'star', 'laugh']), pose() { pos.copy(rest); ball.position.copy(hero.localToWorld(pos.clone())); hold(pos); eat.still(); } }; continue; }
      // it gets away: after it!
      const from = ball.position.clone(), aim = nav.anywhere(rnd, { near: from, r: 1.5, min: 0.7, need: 0.4 }), dir = aim.clone().sub(from).setY(0), far = dir.length(); dir.normalize();
      let s = 0, v = 0.9, y = from.y, vy = -0.4;
      const roll = dt => { v = Math.max(0, v - 0.42 * dt); s = Math.min(far, s + v * dt); vy -= 3.4 * dt; y += vy * dt; const g = nav.floor(ball.position) + r; if (y < g) { y = g; vy = vy < -0.3 ? -vy * 0.55 : 0; } ball.position.set(from.x + dir.x * s, y, from.z + dir.z * s); ball.rotation.x += (v * dt / r) * dir.z; ball.rotation.z -= (v * dt / r) * dir.x; };
      state.busyHands = false; say('missed', 0.5);
      yield { duration: 1.1, clip: 'startled', speed: 1.4, face: 'shocked', move: roll };
      look(() => ball.position, 9);
      yield { duration: 1.3, clip: 'idle', face: pick(['disappointed', 'awkward', 'panic']), move: roll };
      ball.position.y = nav.floor(ball.position) + r;
      const back = ball.position.clone().add(hero.position.clone().sub(ball.position).setY(0).normalize().multiplyScalar(0.33));
      if ((yield* go(back, { pace: 1.35 })) === false) break;
      yield* turnTo(yawTo(hero.position, ball.position));
      const down = hero.worldToLocal(ball.position.clone()); state.busyHands = true;
      yield { duration: 1.2, clip: 'idle', face: 'effort', pose(t) { const e = Math.sin(Math.min(1, t * 1.3) * Math.PI / 2); eat.nod({ body: 0.5 * Math.sin(t * Math.PI), head: 0.1 }); const u = S(t, 0.5, 1); pos.lerpVectors(down, rest, u); ball.position.copy(hero.localToWorld(pos.clone())); hold(pos, 0.06 * (1 - e)); } };
      yield* turnTo(viewerYaw(0.35));
      yield { duration: 0.8, clip: 'idle', face: pick(['tehepero', 'relieved', 'beam']), pose() { pos.copy(rest); ball.position.copy(hero.localToWorld(pos.clone())); hold(pos); eat.still(); } };
    }
    if (ball.parent) yield { duration: 0.6, clip: 'idle', face: 'closed_smile', pose(t) { hold(rest); ball.position.copy(local(rest.x, rest.y, rest.z)); }, end() { eat.puffRing(ball, 8, 0.05); ball.removeFromParent(); } };
    state.busyHands = false; state.tidy.length = 0;
  }
  const bubbles = props.createBubbles?.(scene);
  state.bubbles = bubbles;
  function* bubblesRun() {
    logLine('bubbles', pick(['しゃぼん玉をふいています', 'しゃぼん玉、とんでいけ']));
    const sit = maybe(0.4), p = nav.anywhere(rnd, { near: maybe(0.5) ? at('rug') : V(2.6, 0, 3), r: 1.2, need: 0.55 });
    if ((sit ? yield* floorSit(p, viewerYaw(0.5)) : yield* go(p, { yaw: viewerYaw(0.5) })) === false) return;
    const pot = props.thing('bubble_pot'), wand = props.thing('bubble_wand'), y = sit ? 0.33 : 0.37;
    for (const o of [pot, wand]) { o.userData.held = true; hero.add(o); }
    const cup = V(0.085, y - 0.03, 0.29), ring = props.spot(wand, 'bubble_wand_ring'), dip = cup.clone().add(V(0, 0.075, 0)), p2 = V(), q = new T.Quaternion(), a = V();
    state.busyHands = true;
    let shown = 0;
    const hold = (to01, dt) => { // u 0: ring in the pot, 1: ring before the lips
      const u = shown = T.MathUtils.damp(shown, to01, 7, dt);
      pot.position.copy(cup); body.hands.L.to(local(cup.x + 0.062, y + 0.015, 0.28), { palm: to(-1, 0.1, 0.1), rate: 11 });
      const lips = hero.worldToLocal(body.mouth()).add(V(-0.01, 0.005, 0.075)); a.lerpVectors(dip, lips, u); a.y += 0.05 * Math.sin(u * Math.PI);
      q.setFromEuler(new T.Euler(0, 0, -2.55 * (1 - u) - 1.0 * u)); wand.quaternion.copy(q); wand.position.copy(a).sub(p2.copy(ring).applyQuaternion(q));
      body.hands.R.to(hero.localToWorld(wand.position.clone().add(V(-0.012, -0.012, -0.012))), { palm: to(0.7, 0.2, 0.3), rate: 13, pole: [1, -0.4, 0] });
    };
    hold(0, 0);
    yield* eat.arrive([pot, wand], idleOf(), { glad: 'happy' });
    for (let k = 0, n = Math.floor(range(3, 6)); k < n && !state.asked; k++) {
      yield { duration: range(0.7, 1.1), clip: idleOf(), face: 'smile', pose: (t, dt) => { hold(0, dt); eat.nod({ head: 0.12 }); body.look(0.3, -0.9); } };
      yield { duration: 0.6, clip: idleOf(), face: 'smile', pose: (t, dt) => { hold(S(t, 0, 1), dt); eat.still(); } };
      const big = maybe(0.25), blow = big ? range(1.8, 2.6) : range(0.9, 1.6); let blown = 0, one = null;
      yield { duration: blow, clip: idleOf(), face: big ? { eyes_squeeze: 1, mouth_o: 1, blush: 1 } : { mouth_o: 1, blush: 0.5 }, pose: (t, dt) => {
        hold(1, dt); eat.nod({ head: 0.05, body: big ? 0.05 * t : 0.02 });
        const out = body.mouth().add(to(0, 0, 0.09));
        if (big) { one ??= bubbles.add(out, { size: 0.02, held: true }); one.p.copy(out).add(to(0, 0, 0.02 + 0.125 * t)); one.size = 0.03 + 0.12 * S(t, 0, 1); }
        else if ((blown += dt) > 0.17) { blown = 0; bubbles.add(out, { v: to(range(-0.3, 0.3), range(0.0, 0.35), 1).multiplyScalar(range(0.18, 0.34)), size: range(0.03, 0.07) }); }
      } };
      if (one) { one.held = false; one.v.copy(to(0, 0.25, 0.5).multiplyScalar(0.18)); }
      friends()?.gather?.(hero.position.clone().add(to(0, 0, 0.9)), { n: 2, radius: 0.5 });
      const popped = maybe(0.2);
      if (popped) { bubbles.add(body.headPoint(0, 0.79, 0.30), { size: 0.04, v: to(0, -0.02, -0.12), life: 0.55 }); yield { duration: 0.6, clip: idleOf(), face: 'agape', pose: (t, dt) => hold(1 - 0.5 * t, dt) }; say('pop', 0.6); yield { duration: 1.1, clip: idleOf(), face: t => (t < 0.4 ? 'surprised' : 'laugh'), pose: (t, dt) => { hold(0.4, dt); eat.nod({ head: -0.08 }); } }; }
      else yield { duration: range(1.4, 2.8), clip: idleOf(), soft: true, face: pick(['sparkle', 'happy', 'beam', 'dreamy']), pose: (t, dt) => { hold(0.35 * (1 - t), dt); eat.nod({ head: -0.1, tilt: 0.06 }); body.look(0, 0.6); } };
      eat.still();
    }
    yield* eat.depart([pot, wand], idleOf());
    state.busyHands = false;
  }
  const GRIP = globalThis.__grip ?? [-0.01, -0.012, 0.028];
  function* waterRun() {
    const here = maybe(0.72) ? 'plant' : 'plant2';
    logLine('water', pick(['植物にお水をあげています', '葉っぱのお世話']));
    if ((yield* go(at(here), { yaw: anchors[here].yaw })) === false) return;
    const can = props.thing('watering_can'); can.userData.held = true; hero.add(can);
    const p = V(), spout = props.spot(can, 'watering_can_spout'); let tilt = 0, drop = 0;
    // the wooden handle runs through the paw: a little inside the palm, so that the paw closes round it
    const grip = body.bones.grip_R, q1 = new T.Quaternion(), hold = () => {
      if (can.parent !== hero) { if (body.holding === hold) body.holding = null; return; }
      grip.getWorldQuaternion(q1); can.position.copy(hero.worldToLocal(grip.getWorldPosition(V()).add(V(GRIP[0], GRIP[1], GRIP[2]).applyQuaternion(q1)))); can.rotation.set(tilt, 0.25, 0);
    };
    body.holding = hold; state.tidy.push(() => { if (body.holding === hold) body.holding = null; });
    yield* eat.arrive([can], 'idle', { glad: 'smile' });
    for (let k = 0, n = Math.floor(range(1, 4)); k < n && !state.asked; k++) {
      const [a, b] = body.clips.water?.times?.pour ?? [1.35, 3.45], slow = range(0.85, 1.1);
      yield { duration: (body.clips.water?.length ?? 4.8) / slow, clip: 'water', speed: slow, pose(t, dt, s) {
        const w = s * slow, pour = w > a && w < b; tilt = T.MathUtils.damp(tilt, pour ? 0.75 : 0, 7, dt);
        if (pour && tilt > 0.4 && (drop += dt) > 0.05) { drop = 0; can.updateMatrixWorld(true); crumbs.burst(hero.localToWorld(can.position.clone().add(p.copy(spout).applyEuler(can.rotation))), 0x8fd0f0, 2, { size: 1.9, ground: () => nav.floor(hero.position) + 0.16, toward: to(0, 0, 1), spread: 0.05, life: 0.7 }); }
      } };
      if (maybe(0.5)) yield { duration: range(1.2, 2.2), clip: 'idle', soft: true, face: pick(['closed_smile', 'happy', 'proud', 'thinking']), pose: (t, dt) => { tilt = 0; eat.nod({ tilt: 0.1 * Math.sin(t * 6) }); } };
    }
    say('plant', 0.5); eat.still();
    yield { duration: 0.5, clip: 'idle', face: 'smile', pose: () => { tilt = 0; } };
    body.holding = null;
    yield* eat.depart([can], 'idle');
  }
  function* cookRun() {
    logLine('cook', pick(['キッチンで何か作っています', 'おなべの中をぐるぐる']));
    const up = anchors.kitchen;
    const spot = c => up.p.clone().sub(V(0, 0.6, 1.08).applyAxisAngle(V(0, 1, 0), up.yaw)), floorSpot = spot(); let top = false;
    if ((yield* go(floorSpot, { yaw: up.yaw })) === false) return;
    // one clip for all three treads. She goes down backwards, holding on, the way small children do
    state.getDown = function* () { if (!top) return; hero.position.copy(floorSpot); hero.rotation.y = up.yaw; yield* once('treads_down', { speed: range(0.95, 1.1), blend: 0.3, begin() { state.climbing = true; }, end() { hero.position.copy(floorSpot); top = false; state.climbing = false; body.play('idle', { blend: 0.4, again: true }); } }); };
    yield* once('treads_up', { speed: range(0.92, 1.05), blend: 0.25, begin() { state.climbing = true; }, end() { hero.position.copy(up.p); top = true; state.climbing = false; body.play('idle', { blend: 0.4, again: true }); } });
    const pot = props.food('soup'), spoon = props.tool('spoon'), counter = 1.183 - up.p.y, seat = V(0.02, counter, 0.40);
    pot.group.position.copy(seat); pot.group.userData.held = true; spoon.group.userData.held = true; hero.add(pot.group); hero.add(spoon.group);
    const stir = (a, dt, lift = 0) => { const tip = V(seat.x + 0.05 * Math.cos(a), counter + 0.055 + lift, seat.z + 0.05 * Math.sin(a)); spoon.group.rotation.set(1.05, 0.35, 0, 'YXZ'); spoon.group.position.copy(tip).sub(spoon.tip.clone().applyEuler(spoon.group.rotation)); body.hands.R.to(hero.localToWorld(spoon.group.position.clone().add(V(0.012, -0.02, 0))), { palm: to(0.75, -0.3, -0.2), rate: 11 }); body.hands.L.to(local(seat.x + 0.115, counter + 0.04, seat.z - 0.04), { palm: to(-1, 0, 0.3), rate: 8 }); };
    stir(0, 0); let a = 0, steam = 0;
    yield* eat.arrive([pot.group, spoon.group], 'idle', { glad: 'happy' });
    for (let k = 0, n = Math.floor(range(2, 5)); k < n && !state.asked; k++) {
      const w = range(2.4, 4.6) * pick([1, 1, -1]);
      yield { duration: range(3, 6), clip: 'idle', soft: true, face: pick(['smile', 'closed_smile', 'focus', 'beam']), pose(t, dt, s) { a += w * dt; stir(a, dt); eat.nod({ head: 0.13, body: 0.04, tilt: 0.05 * Math.sin(s * 2.4) }); body.look(0, -0.8); if ((steam += dt) > 0.28) { steam = 0; puffs.add(local(seat.x + range(-0.05, 0.05), counter + 0.1, seat.z + range(-0.04, 0.04)), { size: 0.05, life: 1.7, strong: 0.35 }); } } };
      if (maybe(0.5)) { yield { duration: 1.6, clip: 'idle', face: t => (t < 0.5 ? 'smile' : pick2(k) && 'yummy'), pose(t, dt) { const e = Math.sin(t * Math.PI); stir(a, dt, 0.16 * e); eat.nod({ head: 0.05, body: 0.05 * e }); } }; say('taste', 0.6); }
    }
    eat.still();
    yield* eat.depart([pot.group, spoon.group], 'idle');
    yield* stand();
    mind.nudge('eat', 6, 'できたてを食べたくて');
  }
  function* strollRun() {
    logLine('walk', pick(['お部屋をおさんぽ中', 'てくてく歩いています', 'きょうの部屋を見まわり中']));
    const n = Math.floor(range(2, 5));
    for (let k = 0; k < n && !state.asked; k++) {
      glance(0.5);
      if ((yield* go(nav.anywhere(rnd, { need: 0.5 }), { pace: range(0.85, 1.15) })) === false) return;
      if (maybe(0.75)) yield* small();
    }
  }
  function* sunRun() {
    logLine('sun', pick(['日なたぼっこ中', '光がきらきら。ぽかぽかです']));
    if ((yield* floorSit(nav.anywhere(rnd, { near: V(2.9, 0, 1.9), r: 1.1, need: 0.5 }), viewerYaw(0.7))) === false) return;
    const until = state.time + range(16, 40);
    while (state.time < until && !state.asked) { const next = pick(['rest', 'rest', 'hum', 'stretch', 'yawn', 'look']); if (next === 'rest') yield* loop('floor_idle', range(4, 9), { face: pick(['relieved', 'dreamy', 'closed_smile']), pose: () => eat.nod({ head: -0.12 }) }); else yield* gesture(next); }
    eat.still();
  }
  /** Things that just happen on the way. */
  function* small() {
    const n = mind.need, ate = mind.past[0]?.id === 'eat';
    const what = mind.weigh([['look_around', 2], ['hum', n.fun > 50 ? 2 : 1], ['scratch_head', 0.9], ['look_back', 1], ['think', 1.2], ['belly_pat', ate ? 3 : 0.3], ['yawn_stand', n.energy < 40 ? 3 : 0.4], ['stretch_stand', 1], ['sneeze', 0.35], ['spin', n.fun > 65 ? 1.2 : 0.2], ['laugh', n.fun > 60 ? 0.8 : 0.2], ['viewer', state.watched ? 2.6 : 1.3], ['idle', 2], ['nod', 0.5], ['sulk', n.fun < 25 ? 1.2 : 0.05], ['crumb', crumbs.left ? 2 : 0]]);
    if (what === 'viewer') { yield* turnTo(viewerYaw(0.3)); look(eyeOfViewer, 4); if (maybe(state.watched ? 0.6 : 0.3)) { say('noticed', 0.5); yield* wait(range(1.4, 2.4), { face: pick(['shy', 'shy_smile']), pose: (t, dt, s) => eat.nod({ head: 0.08, tilt: 0.1 * Math.sin(s * 2.6) }) }); eat.still(); } if (maybe(0.7)) yield* once(pick(['wave', 'nod', 'wave', 'cheer'])); }
    else if (what === 'idle') { glance(0.7); yield* wait(range(1.6, 4.5), maybe(0.4) ? { face: pick(['closed_smile', 'thinking', 'dreamy', 'half']) } : {}); }
    else if (what === 'crumb') { const b = crumbs.near(hero.position, 1.6); if (b) { look(() => b.p, 2); yield* wait(1.2, { face: 'surprised' }); crumbs.eat(b); say('crumb', 0.5); yield* once('scratch_head', { face: 'tehepero' }); } }
    else if (what === 'hum') yield* loop('hum', range(3, 7), { face: pick(['closed_smile', 'beam']) });
    else yield* gesture(what);
  }

  // ---------------------------------------------------------------- with the creatures. Their half of each scene is in friends.js
  const SCENES = [['muse_greet', 2], ['muse_pet', 3], ['muse_gaze', 1.6], ['muse_ring', 2], ['muse_five', 1.6], ['muse_mediate', 1.1]];
  function* friendRun({ scene: name = null, who = null } = {}) {
    const f = friends(); if (!f?.meet) { yield* strollRun(); return; }
    const id = name ?? mind.weigh(SCENES);
    yield* stand();
    const h = f.meet(id, who); if (!h?.spot) { yield* small(); return; }
    const ja = (h.names ?? []).map(n => talk.name(n)).join('と') || 'なかま';
    logLine('friend', { muse_greet: `${ja}にごあいさつ`, muse_pet: `${ja}をなでています`, muse_gaze: `${ja}と見つめ合っています`, muse_ring: `${ja}とかくれんぼ`, muse_five: `${ja}とハイタッチ`, muse_mediate: `${ja}のけんかを止めています` }[id] ?? `${ja}と遊んでいます`);
    if ((yield* go(h.spot, { yaw: h.spot.yaw })) === false) { h.cancel?.(); return; }
    const target = () => state.actors[h.names?.[0]]?.position;
    let waited = 0;
    while (!h.ready && waited < 9 && !state.asked) { look(target, 2); waited += 0.6; yield { duration: 0.6, clip: 'idle', soft: true, face: waited > 4 ? 'thinking' : 'smile' }; }
    if (!h.ready) { h.cancel?.(); yield* once('look_around', { face: t => (t < 0.7 ? 'thinking' : 'disappointed') }); return; }
    if (id === 'muse_mediate') yield* wait(range(0.7, 1.1), { face: pick(['angry', 'troubled', 'panic']) });
    h.start?.();
    yield* cues(h, id === 'muse_mediate' ? { say: 'mediate' } : id === 'muse_pet' ? { say: 'pet' } : {});
    mind.need.company = Math.min(100, mind.need.company + 25);
    if (maybe(0.5)) yield* wait(range(0.8, 1.6), { face: pick(['heart', 'beam', 'happy', 'shy_smile']) });
  }
  const FACE = { curious: 'sparkle', worried: 'troubled' };
  /** Plays Muse's half along the seconds the scene gives. */
  function* cues(h, { say: words } = {}) {
    const list = [...(h.cues ?? [])]; let clip = 'idle', face = 'smile';
    const target = () => (h.lookAt ? (h.lookAt.isVector3 ? h.lookAt : state.actors[h.names?.[0]]?.position) : state.actors[h.names?.[0]]?.position);
    if (words) say(words, 0.7);
    let guard = 0;
    while (!h.done && guard++ < 60 && !state.asked) {
      const now = h.t ?? 0; while (list.length && list[0][0] <= now + 0.05) { const c = list.shift(); face = FACE[c[1]] ?? c[1] ?? face; clip = c[2] ?? 'idle'; if (c[2]) break; }
      const next = list.length ? Math.max(0.15, list[0][0] - now) : Math.max(0.3, (h.duration === Infinity ? 1 : h.duration - now));
      const one = body.clips[clip] && !body.clips[clip].loop;
      look(target, next + 0.4);
      yield { duration: one ? Math.min(kit.lengthOf(clip), Math.max(next, kit.lengthOf(clip) * 0.9)) : next, clip: kit.has(clip) ? clip : 'idle', face, move(dt) { if (typeof h.yaw === 'number') hero.rotation.y += Math.atan2(Math.sin(h.yaw - hero.rotation.y), Math.cos(h.yaw - hero.rotation.y)) * (1 - Math.exp(-5 * dt)); } };
      clip = 'idle';
    }
    if (state.asked) h.cancel?.();
  }
  function* playRun() { // the small fish swims round her head and she tries to catch it
    const fish = state.actors.fish; if (!fish || friends()?.busy?.('fish')) { yield* friendRun(); return; }
    logLine('play', '小魚と遊んでいます');
    if ((yield* go(nav.anywhere(rnd, { near: at('rug'), r: 0.9, need: 0.7 }), { yaw: viewerYaw(0.4) })) === false) return;
    const lead = state.lendFish?.(true); if (lead === false) { yield* small(); return; }
    const until = state.time + range(8, 20);
    yield* loop('play', Math.ceil((until - state.time) / 4) * 4, { move(dt, s) { const u = (2 * Math.PI * (s % 4)) / 4; state.fishAt?.(hero.localToWorld(V(0.29 * Math.sin(u), 0.64 + 0.105 * Math.cos(2 * u), 0.435 + 0.06 * Math.cos(u) ** 2)), dt); } });
    state.lendFish?.(false);
    yield* gesture('laugh', 'cheer');
  }
  /** Walks along the sand and finds something. */
  function* beachRun() {
    logLine('beach', pick(['砂はまで貝がらをさがしています', 'なにか落ちてないかな', '宝ものさがし中']));
    const n = Math.floor(range(1, 4)), found = Math.floor(range(0, n));
    for (let k = 0; k < n && !state.asked; k++) {
      if ((yield* go(nav.anywhere(rnd, { near: pick([V(3.3, 0, 2.9), V(0.4, 0, 3.9), V(-1.6, 0, 3.4)]), r: 1.1, need: 0.35, min: 0.4 }), { yaw: viewerYaw(0.9), pace: 0.85 })) === false) return;
      if (k !== found) { yield* wait(range(1.2, 2.4), { face: pick(['thinking', 'focus', 'disappointed']), pose: (t, dt, s) => { eat.nod({ head: 0.22, turn: 0.4 * Math.sin(s * 1.7), body: 0.08 }); body.look(0, -0.8); } }); eat.still(); continue; }
      const shell = props.thing('conch'), [a] = [body.clips.pick_low?.times?.pick ?? 1.3]; shell.scale.multiplyScalar(0.62); shell.visible = false; hero.add(shell); state.busyHands = true;
      const carry = () => { const g = hero.worldToLocal(body.bones.grip_R.getWorldPosition(V())); shell.position.copy(g).add(V(0.012, 0.03, 0.02)); shell.rotation.set(0.2, 0.4, 0); };
      yield { duration: kit.lengthOf('pick_low'), clip: 'pick_low', pose(t, dt, s) { shell.visible = s > a; carry(); } };
      logLine('beach', pick(['きれいな貝がらを見つけました', '宝もの、みっけ'])); say('treasure', 0.7);
      if (maybe(0.5)) { yield { duration: kit.lengthOf('listen'), clip: 'listen', pose: carry }; }
      yield { duration: 1.2, clip: 'idle', face: pick(['proud', 'heart', 'beam', 'star']), pose: carry };
      yield* eat.depart([shell], 'idle'); state.busyHands = false;
    }
  }
  /** A letter has been lying there for a while: she picks it up, looks who it is from and puts it where the visitor will find it. */
  function* letterRun() {
    const post = state.post, first = post?.lying[0]; if (!first) return;
    logLine('letter', pick(['お手紙がとどいています', 'だれからのお手紙かな']));
    look(() => first.at, 4); yield* wait(range(0.8, 1.3), { face: pick(['surprised', 'sparkle']) });
    const spot = nav.anywhere(rnd, { near: first.at, r: 0.42, need: 0.3, min: 0.26 });
    if ((yield* go(spot, { yaw: yawTo(spot, first.at) })) === false || !post.lying.includes(first)) return;
    const mine = post.lying.filter(l => flat(l.at, first.at) < 0.7), a = body.clips.pick_low?.times?.pick ?? 1.3, up = V(), mid = V(); let lift = 0;
    const high = V(0, 0.5, 0.27), low = V(0, 0.4, 0.27); let height = 1;
    const carry = (dt, how) => { // 'paw': flat on the right paw; 'look': up before her eyes; 'walk': in both paws before the belly
      lift = T.MathUtils.damp(lift, how === 'paw' ? 0 : 1, 5, dt); height = T.MathUtils.damp(height, how === 'walk' ? 0 : 1, 4, dt); const g = hero.worldToLocal(body.bones.grip_R.getWorldPosition(up)); mid.lerpVectors(low, high, height);
      mine.forEach((l, i) => { if (!l.object || l.state !== 'carried') return; l.object.position.copy(g).add(V(0.02, 0.03, 0.03)).lerp(mid, lift); l.object.position.y += i * 0.008; l.object.rotation.set(lift * (0.55 + 0.5 * height), 0.1 * i, 0); });
      if (lift > 0.02) for (const k of ['L', 'R']) body.hands[k].to(local((k === 'L' ? 1 : -1) * 0.105, mid.y, mid.z - 0.02), { palm: to(k === 'L' ? -1 : 1, 0.1, 0.1), rate: 8 });
    };
    state.busyHands = true;
    state.tidy.push(() => { state.busyHands = false; for (const l of mine) if (l.state === 'carried' && l.object) { const p = hero.localToWorld(V(0, 0, 0.42)); p.y = nav.floor(p) + 0.01; post.lay(l, { at: p, yaw: 0.6 }, 'lies'); } });
    yield { duration: kit.lengthOf('pick_low'), clip: 'pick_low', pose(t, dt, s) { if (s > a) for (const l of mine) if (l.state === 'lies' && l.object) { l.state = 'carried'; hero.add(l.object); } carry(dt, 'paw'); } };
    const own = [...mine]; if (!own.some(l => l.state === 'carried')) return;
    yield { duration: range(2.4, 3.6), clip: 'idle', face: t => (t < 0.5 ? 'thinking' : 'smile'), pose(t, dt) { carry(dt, 'look'); eat.nod({ head: 0.14 }); body.look(0, -0.7); } };
    eat.still(); say('letter', 0.8);
    for (const github of [false, true]) {
      const part = mine.filter(l => l.state === 'carried' && (l.open === 'github') === github); if (!part.length) continue;
      const place = post.shelf(part[0]), stand = nav.anywhere(rnd, { near: place.at, r: 0.5, need: 0.22, min: 0.3 });
      const walk = go(stand, { yaw: yawTo(stand, place.at), soft: false }); let r = walk.next(); while (!r.done) { const seg = r.value, before = seg.pose; seg.pose = (t, dt, s) => { before?.(t, dt, s); carry(dt, 'walk'); }; yield seg; r = walk.next(); }
      const goal = part.map(l => { const g = post.shelf(l); g.at.y += 0.009 * part.indexOf(l); return g; }), was = V();
      yield { duration: 1.7, clip: 'idle', face: 'smile', pose(t, dt) {
        const e = S(t, 0.12, 0.62); eat.nod({ head: 0.16 * e, body: 0.18 * e }); body.look(0, -0.7);
        if (t < 0.64) carry(dt, 'walk');
        part.forEach((l, i) => { if (l.state !== 'carried' || !l.object) return; hero.worldToLocal(was.copy(goal[i].at)); l.object.position.lerp(was, e); l.object.rotation.set(T.MathUtils.lerp(l.object.rotation.x, 0, e), T.MathUtils.lerp(0.1 * i, goal[i].yaw - hero.rotation.y, e), 0); });
        if (e > 0.02 && t < 0.72) body.hands.R.to(hero.localToWorld(V().copy(part[0].object?.position ?? mid).add(V(-0.05, 0.03, -0.07))), { palm: V(0, -1, 0), rate: 7 });
        if (t > 0.64) part.forEach((l, i) => { if (l.state === 'carried' && l.object) post.lay(l, goal[i], 'kept'); });
      } };
      eat.still();
    }
    state.busyHands = false; yield* gesture(pick(['nod', 'hum', 'look']));
  }
  /** Nobody has time for her. It never lasts: somebody comes, or she cheers herself up. */
  function* lonelyRun() {
    logLine('lonely', pick(['ちょっとさみしそう', 'だれも来ないなぁ、という顔です']));
    const where = nav.anywhere(rnd, { near: V(1.4, 0, 2.9), r: 1, need: 0.6 });
    if ((yield* go(where, { yaw: viewerYaw(0.6), pace: 0.8 })) === false) return;
    if (maybe(0.5)) yield* once('sulk'); else { yield* floorSit(); yield* loop('floor_idle', range(3, 5), { face: t => (t < 0.5 ? 'disappointed' : 'sad'), pose: (t, dt, s) => { eat.nod({ head: 0.2, tilt: 0.05 * Math.sin(s) }); body.look(0, -0.7); } }); say('lonely', 0.7); yield* loop('floor_idle', range(2, 3.5), { face: pick(['sad', 'teary', 'sulk']), pose: () => eat.nod({ head: 0.14, tilt: 0.12 }) }); eat.still(); }
    if (state.asked) return;
    const guest = party('muse_greet', 0.85);
    if (guest) {
      for (let w = 0; !guest.ready && w < 8 && !state.asked; w += 0.5) { look(() => state.actors[guest.names?.[0]]?.position, 1); yield { duration: 0.5, clip: idleOf(), soft: true, face: w < 2 ? 'surprised' : 'smile' }; }
      logLine('lonely', `${talk.name(guest.names?.[0] ?? '')}が来てくれました`); look(() => state.actors[guest.names?.[0]]?.position, 6);
      state.react.wave(2); yield { duration: 2.4, clip: idleOf(), soft: true, face: 'sparkle' }; yield { duration: 2.4, clip: idleOf(), soft: true, face: pick(['beam', 'heart', 'shy_smile']) }; partyOver();
    } else { yield* gesture('hum'); yield* wait(1.4, { face: 'relieved' }); }
    mind.need.company = Math.min(100, mind.need.company + 30); mind.need.fun = Math.min(100, mind.need.fun + 12);
  }
  function* hideRun() { logLine('hide', 'こうらの中でかくれんぼ'); if (state.posture !== 'stand') yield* stand();
    // she drops forward into the shell: there has to be room in front of her, and best towards the visitor
    const front = yaw => [0.3, 0.5].every(d => nav.room(hero.position.x + Math.sin(yaw) * d, hero.position.z + Math.cos(yaw) * d) > 0.26), base = viewerYaw(0.15), yaw = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4].map(a => base + a).find(front);
    if (yaw === undefined) { yield* go(nav.anywhere(rnd, { near: hero.position, r: 1.6, need: 0.6 })); yield* turnTo(viewerYaw(0.1)); } else yield* turnTo(yaw);
    yield* tuckIn(false); }
  function* tuckIn(fright) {
    const guests = party('muse_shell', 0.7);
    guests?.start?.();
    yield { duration: kit.lengthOf('tuck') / 1, clip: 'tuck', blend: 0.16 };
    partyOver();
    if (fright) { yield* once('look_around', { speed: 1.15, face: t => (t < 0.7 ? 'panic' : 'relieved') }); say('afterfright', 0.8); }
    else yield* once(pick(['cheer', 'laugh', 'wave']));
  }

  // ---------------------------------------------------------------- the list
  const all = {
    work: { ja: 'パソコン仕事', kind: 'desk', base: 2.6, work: 9, night: 0.15, hours: (h, b) => 0.5 + 1.4 * b(h, 9, 12) + 0.9 * b(h, 13.5, 17), need: n => 0.4 + n.energy / 90, spot: () => at('work'), run: workRun },
    eat: { ja: 'おやつを食べる', kind: 'food', base: 1.5, work: 0.25, need: n => 0.12 + (n.food / 100) ** 2 * 3.6, why: n => (n.food > 70 ? 'おなかがすいて' : null), spot: () => at('meal'), run: eatRun },
    cook: { ja: 'キッチンで料理', kind: 'food', base: 0.8, work: 0.05, hours: (h, b) => 0.4 + 1.6 * b(h, 10.5, 12) + 1.6 * b(h, 17, 19), need: n => 0.3 + n.food / 60, spot: () => at('kitchen'), run: cookRun },
    read: { ja: '絵本を読む', kind: 'calm', base: 2, work: 0.12, night: 0.3, hours: (h, b) => 0.7 + 1.3 * b(h, 20, 22.5), spot: () => at('sofa'), run: readRun },
    sleep: { ja: 'ベッドで寝る', kind: 'sleep', base: 0.7, night: 30, work: 0.02, hours: (h, b) => 0.4 + 0.6 * b(h, 13, 15.5), need: n => (n.energy < 25 ? 6 : n.energy < 45 ? 1.4 : 0.15), why: n => (n.energy < 30 ? 'ねむくて' : null), spot: () => at('sleep'), run: sleepRun },
    nap: { ja: 'ソファでうたた寝', kind: 'sleep', base: 0.8, work: 0.05, night: 0.2, hours: (h, b) => 0.5 + b(h, 13, 16), need: n => (n.energy < 40 ? 2.6 : 0.25), spot: () => at('sofa'), run: napRun },
    window: { ja: '窓の海をながめる', kind: 'look', base: 1.5, work: 0.15, night: 0.4, hours: (h, b) => 0.8 + 0.8 * b(h, 16.5, 18.5) + 0.6 * b(h, 6, 8), spot: () => at('window'), run: windowRun },
    aquarium: { ja: '水そうをのぞく', kind: 'look', base: 1.5, work: 0.15, night: 0.3, spot: () => at('aquarium'), run: aquariumRun },
    conch: { ja: '貝がらの音を聞く', kind: 'calm', base: 0.9, work: 0.08, night: 0.25, run: conchRun },
    dance: { ja: 'ダンス', kind: 'lively', base: 1.2, work: 0.12, hours: (h, b) => 0.8 + 0.6 * b(h, 17, 20), need: n => (n.energy < 25 ? 0.15 : 0.5 + n.fun / 80), spot: () => at('rug'), run: danceRun },
    ball: { ja: 'ボール遊び', kind: 'lively', base: 1.1, work: 0.05, need: n => (n.energy < 30 ? 0.15 : 1.3 - n.fun / 160), spot: () => at('rug'), run: ballRun },
    bubbles: { ja: 'しゃぼん玉', kind: 'play', base: 1.2, work: 0.05, run: bubblesRun },
    water: { ja: '植物に水やり', kind: 'care', base: 1, work: 0.08, hours: (h, b) => 0.7 + 1.4 * b(h, 6.5, 9.5), spot: () => at('plant'), run: waterRun },
    stroll: { ja: 'おさんぽ', kind: 'walk', base: 1, work: 0.2, night: 0.15, run: strollRun },
    sun: { ja: '日なたぼっこ', kind: 'calm', base: 0.9, work: 0.05, night: 0, hours: (h, b) => 1.4 * b(h, 10, 16), run: sunRun },
    friend: { ja: '生き物とふれ合う', kind: 'friend', base: 2.4, work: 0.25, need: n => 0.5 + (100 - n.company) / 45, why: n => (n.company < 30 ? 'だれかと遊びたくて' : null), run: friendRun },
    play: { ja: '小魚と遊ぶ', kind: 'friend', base: 1, work: 0.1, need: n => 0.6 + (100 - n.company) / 80, spot: () => at('rug'), run: playRun },
    beach: { ja: '貝がらさがし', kind: 'walk', base: 1, work: 0.05, night: 0.05, run: beachRun },
    lonely: { ja: 'しょんぼり', kind: 'mood', base: 0.5, work: 0, night: 0.05, need: n => (n.company < 22 ? 5 : n.company < 40 || n.fun < 25 ? 1.4 : 0.06), run: lonelyRun },
    hide: { ja: '甲羅にかくれる', kind: 'play', base: 0.5, work: 0.03, run: hideRun },
    snack: { ja: 'おやつ', run: eatRun },
    letter: { run: letterRun },
    proud: { ja: 'できたよ！', *run() { logLine('proud', 'できました、と見せています'); if (state.posture === 'stand') { yield* turnTo(viewerYaw(0.1), { quick: 1.4 }); look(eyeOfViewer, 5); yield* once('cheer'); yield* wait(1.8, { face: 'proud' }); } else { look(eyeOfViewer, 4); yield* gesture('cheer'); yield* wait(1.8, { face: 'proud' }); } } },
  };

  for (const [id, things] of Object.entries(NEEDS)) { const { run } = all[id]; all[id].run = function* (how) { if (yield* need(...things)) yield* run(how); }; }

  // ---------------------------------------------------------------- what the visitor does
  const touched = [];                                  // the last touches, to tell a greeting from pestering
  function hear(kind, d = {}) {
    const t = state.time, sleeping = state.posture === 'lie', stands = state.posture === 'stand' && !state.climbing && !state.getDown, tucked = body.clip?.name === 'tuck';
    if (kind === 'startle') {
      if (tucked) return 'hidden';
      if (sleeping || state.climbing) { answer('shocked', 1.2); state.asked = { kind: 'startle' }; speak(talk.line('startled'), undefined, { aside: true }); return; }
      state.asked = { kind: 'startle' }; answer(pick(['shocked', 'scream']), 0.9); speak(talk.line('startled'), undefined, { aside: true }); return;
    }
    if (kind === 'call') {
      friends()?.call?.();
      if (sleeping) { touched.push(t); answer({ eyes_half: 1, mouth_wavy: 1 }, 1.8); speak(talk.line('sleepycall')); if (touched.filter(x => t - x < 8).length > 1) state.asked = { kind: 'wake' }; return; }
      look(eyeOfViewer, 4);
      if (stands && !state.busyHands) state.asked = { kind: 'call' };
      else { answer(pick(['happy', 'beam', 'wink']), 2.2); state.react.wave(2); speak(talk.line(state.eating ? 'calleating' : 'called')); }
      return;
    }
    if (kind === 'meal') {
      if (state.eating) { answer('awkward', 1.4); speak(talk.line('full')); return; }
      if (sleeping) answer('surprised', 1.2);
      state.wish = { id: 'eat', food: d.food ?? null, given: true }; state.asked = { kind: 'next' }; mind.need.food = Math.max(mind.need.food, 55); return;
    }
    if (kind === 'say') { const r = d.answer ?? talk.reply(d.text ?? ''); answer(r.face, r.seconds ?? 2.6, { sway: r.sway ?? 0 }); look(eyeOfViewer, 3.5); speak(r.text, r.show); if (r.wave && !sleeping) state.react.wave(1.8); if (r.need) for (const k in r.need) mind.need[k] = Math.max(0, Math.min(100, mind.need[k] + r.need[k])); if (r.wish) { state.wish = r.wish; state.asked = { kind: 'next' }; } else if (r.gesture && stands && !state.busyHands) state.asked = { kind: 'gesture', clip: r.gesture }; return r; }
    // touches: head, tummy, shell, hand, foot, cheek
    while (touched.length && t - touched[0] > 7) touched.shift(); touched.push(t);
    const often = touched.length;
    mind.need.company = Math.min(100, mind.need.company + (kind === 'stroke' ? 6 : 2));
    if (sleeping) { if (often > 4) { state.asked = { kind: 'wake' }; speak(talk.line('wokenup')); return; } answer(kind === 'stroke' ? { eyes_closed: 1, mouth_smile_wide: 1, blush: 1 } : { eyes_closed: 1, mouth_wavy: 1 }, 2); if (maybe(0.6)) speak(talk.line('sleeptalk')); return; }
    if (tucked) { return; }
    look(eyeOfViewer, 2.5);
    if (kind === 'stroke') { answer(d.part === 'tummy' ? pick(['laugh', 'laugh_cry']) : often > 5 ? 'dreamy' : pick(['shy_smile', 'relieved', 'closed_smile', 'heart', 'dreamy']), 2.2, { sway: d.part === 'tummy' ? 0.07 : 0.03 }); if (often % 3 === 1) speak(talk.line(d.part === 'tummy' ? 'tickle' : 'stroked')); state.hearts?.(d.part); return; }
    if (often > 7) { answer('angry', 2.4, { sway: 0.05 }); speak(talk.line('enough')); if (stands) state.asked = { kind: 'gesture', clip: 'sulk' }; touched.length = 3; return; }
    if (often > 4) { answer(pick(['jito', 'sulk', 'half']), 1.8); if (maybe(0.5)) speak(talk.line('poked')); return; }
    const part = d.part ?? 'head';
    const face = { head: ['happy', 'shy', 'closed_smile', 'wink'], cheek: ['shy', 'shy_smile', 'heart'], tummy: ['laugh', 'surprised', 'tehepero'], shell: ['surprised', 'thinking', 'proud'], hand: ['happy', 'beam', 'sparkle'], foot: ['surprised', 'laugh', 'awkward'] }[part] ?? ['happy'];
    answer(pick(face), 1.7, { sway: part === 'tummy' || part === 'foot' ? 0.06 : 0 });
    if (maybe(0.55)) speak(talk.line({ tummy: 'tickle', shell: 'shell', hand: 'hand', foot: 'tickle' }[part] ?? 'touched'));
    if (stands && !state.busyHands && /idle|hum|watch/.test(body.clip?.name ?? '') && maybe(0.6)) state.asked = { kind: 'gesture', clip: part === 'hand' ? 'high_five' : pick(['tap', 'tap', 'wave', 'nod', 'cheer']) };
  }
  function* asked(a) {
    if (a.kind === 'next') return;
    if (a.kind === 'gesture') { yield* turnTo(viewerYaw(0.15), { quick: 1.5 }); look(eyeOfViewer, 3); if (state.posture === 'stand') yield* once(a.clip); return; }
    if (a.kind === 'wake') { yield* getUp(); look(eyeOfViewer, 3); yield* wait(1.6, { face: pick(['half', 'sleepy', 'jito', 'closed_smile']) }); return; }
    if (a.kind === 'startle') {
      mind.did('hide'); logLine('hide', pick(state.posture === 'lie' ? ['びっくりして飛び起きました'] : ['びっくりして甲羅の中へ', 'わっ！ とこうらに入りました']));
      friends()?.startle?.(hero.position, 2.2);
      if (state.posture === 'lie') yield* wake({ speed: 2.2 }); else if (state.getDown) { yield* wait(0.8, { face: 'scream' }); yield* stand(); }
      if (state.posture !== 'stand') { yield* wait(0.45, { face: 'scream', soft: false, pose: () => { for (const k of ['L', 'R']) body.hands[k].to(local((k === 'L' ? 1 : -1) * 0.3, 0.7, 0.15), { rate: 18, pole: [1, 0, -0.3] }); } }); if (state.seat === 'bed') { yield* wait(range(1.6, 2.6), { face: t => (t < 0.5 ? 'panic' : 'jito') }); say('afterfright', 0.8); mind.nudge('sleep', 3, 'もうひと眠り'); return; } yield* stand({ speed: 1.9 }); }
      yield* tuckIn(true);
      mind.need.fun = Math.max(0, mind.need.fun - 6);
      return;
    }
    if (a.kind === 'call') {
      const d = eyeOfViewer().sub(hero.position).setY(0).normalize(), p = nav.anywhere(rnd, { near: V(1.4, 0, 2.7), r: 0.7, need: 0.6 });
      if (flat(p, hero.position) > 1 && maybe(0.75)) { logLine('call', '呼ばれて、かけよってきました'); yield* go(p, { pace: 1.45, clip: kit.has('walk_happy') ? 'walk_happy' : 'walk', soft: true }); }
      yield* turnTo(Math.atan2(d.x, d.z), { quick: 1.5 });
      look(eyeOfViewer, 5); speak(talk.line('called'));
      yield* once(pick(['wave', 'wave', 'cheer', 'tap', 'nod'])); yield* wait(range(2, 4), { face: pick(['smile', 'happy', 'sparkle', 'thinking']) });
    }
  }
  return { all, small, between: small, asked, hear, eatFood };
}
