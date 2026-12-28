// Museの暮らし。することを選び、そこまで歩き、座り、小物を持ち、顔を変え、終わったら次へ。
// 1つの行動は generator で、「区切り」{ duration, clip, face, pose, move, soft } を順に出す（前の life.js と同じ考え方）。
//   soft: true の区切りは、呼ばれたり驚かされたりした時にすぐ切り上げる。登る途中や口の中に物がある時は最後までやる。
import * as T from 'three';
import { createBody } from './body.js';
import { createNav } from './nav.js';
import { createEating } from './eat.js';
import { createReading } from './read.js';
import { createMind } from './mind.js';
import { createActs } from './acts.js';
import { createTalk } from './talk.js';

const { damp, clamp, smootherstep: S } = T.MathUtils;
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
const flat = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

export function createLife(scene, { room, layout, muse, rig, props }, { rnd = Math.random, now, keep, say = () => {}, log = () => {}, start = null, back = null } = {}) {
  const body = createBody(T, muse, rig), hero = body.root;
  scene.add(hero);
  const nav = createNav(T, layout);
  const mind = createMind({ rnd, now, keep, back });
  const crumbs = props.createCrumbs(scene, p => nav.floor(p)), puffs = props.createPuffs(scene);
  const eat = createEating(T, { body, props, crumbs, puffs, rnd }), read = createReading(T, { body, props, rnd, pop: o => eat.puffRing(o, 8, 0.05) });
  const range = (a, b) => a + (b - a) * rnd(), pick = list => list[Math.floor(rnd() * list.length)], maybe = p => rnd() < p;

  const state = {
    actors: { Muse: hero }, body, nav, mind, props, crumbs, puffs, time: 0, action: 'idle', posture: 'stand', seat: null, busyHands: false,
    fade: 0, sleeping: false, climbing: false, camera: null, working: null, friends: null, wish: null, asked: null, seen: new Map(), history: [],
  };

  // ---------------------------------------------------------------- places
  const anchors = {};
  for (const [name, a] of Object.entries(layout.anchors)) anchors[name] = { name, p: V().fromArray(a.three.position), yaw: a.three.rotationY };
  const beside = (anchor, [x, y, z, yaw]) => { const p = V(x, y, z).applyAxisAngle(V(0, 1, 0), anchor.yaw).add(anchor.p); return { p, yaw: anchor.yaw + T.MathUtils.degToRad(yaw) }; };
  const SEAT = {                                       // how to get on and off, and what she does while nothing else happens
    work: { anchor: 'work', up: 'sit', down: 'sit_down', idle: 'chair_idle', kind: 'chair' },
    meal: { anchor: 'meal', up: 'sit', down: 'sit_down', idle: 'chair_idle', kind: 'chair' },
    sofa: { anchor: 'sofa', up: 'sofa_up', down: 'sofa_down', idle: 'sofa_idle', kind: 'sofa' },
    bed: { anchor: 'sleep', up: 'bed_up', down: 'bed_down', idle: 'bed_idle', kind: 'bed' },
  };

  // ---------------------------------------------------------------- the clock of the segments
  let task = null, seg = null, elapsed = 0;
  const lengthOf = name => body.clips[name]?.length ?? 1;
  function advance(dt) {
    state.time += dt;
    mind.live(dt, { sleeping: state.sleeping, resting: state.posture !== 'stand', lively: /dance|ball|play/.test(state.action), fun: /play|ball|dance|bubbles|watch|read|friend/.test(state.action), together: /friend|play|ball/.test(state.action), work: state.action === 'work' });
    if (voice.next.length && !voice.run) voiceStart();
    if (voice.run) { talking(dt); return; }
    for (let guard = 0; guard < 40; guard++) {
      const over = !seg || elapsed >= seg.duration || seg.until?.(elapsed) || (seg.soft && state.asked);
      if (!over) break;
      seg?.end?.();
      let next; try { next = task.next(); } catch (e) { console.error(e); state.error = e; tidyUp(); task = daily(); seg = null; continue; }   // one act that fails must not stop the room
      if (next.done) { task = daily(); seg = null; continue; }
      seg = next.value; elapsed = 0;
      seg.begin?.();
      const one = body.clips[seg.clip] && !body.clips[seg.clip].loop;
      body.play(seg.clip ?? idleOf(), { speed: seg.speed ?? 1, blend: seg.blend ?? 0.42, again: one && !seg.keep, time: seg.from });
    }
    elapsed = Math.min(seg.duration, elapsed + dt);
    const t = seg.duration === Infinity ? 0 : elapsed / seg.duration;
    seg.move?.(dt, elapsed, t);
    if (seg.pace) body.speed = seg.pace(elapsed, t);
    shown(dt, typeof seg.face === 'function' ? seg.face(t, elapsed) : seg.face);
  }
  function shown(dt, wanted, busy = seg?.mouthBusy) {
    const face = react.left > 0 && react.face && !busy ? react.face : wanted ?? body.cue();
    body.face(face);
    if (typeof face === 'string') state.seen.set(face, (state.seen.get(face) ?? 0) + dt);
    body.update(dt);
    crumbs.update(dt); puffs.update(dt); state.bubbles?.update(dt);
    react.left = Math.max(0, react.left - dt);
    if (state.party && !state.party.begun && state.party.ready) { state.party.begun = true; state.party.start(); }
    try { state.friends?.update?.(dt, state.time, { action: state.action, clip: body.clip?.name, muse: state.bodies() }); thin(dt); } catch (e) { if (!state.friendError) console.warn('生き物', e); state.friendError = e; }
  }
  /** Where she takes up room at this moment, as balls in the room: nobody swims or walks into them. Right in every clip, the shell included. */
  const balls = [['head', V(0, 0.13, 0.02), 0.27], ['chest', V(0, -0.02, 0), 0.26], ['hips', V(0, 0.02, 0), 0.26]].filter(([n]) => body.bones[n]).map(([name, off, r]) => ({ name, off, r, x: 0, y: 0, z: 0 }));
  state.bodies = () => { for (const o of balls) { const p = tmp.copy(o.off); body.bones[o.name].localToWorld(p); o.x = p.x; o.y = p.y; o.z = p.z; } return balls; };

  // ---------------------------------------------------------------- talking to the visitor: the hands stop, she turns to them, says it, and goes on
  const voice = { next: [], run: null, seg: null, text: '', w: 0, time: 0, kept: null, slow: 0 };
  const speak = (text, seconds, { aside = false } = {}) => {
    if (!text) return;
    if (aside || state.sleeping || body.clip?.name === 'tuck' || !state.begun) { say(text, seconds); return; }       // to someone else, in her sleep, or from inside the shell
    voice.next.push({ text, seconds: seconds ?? clamp(1.5 + text.length * 0.13, 2, 5), since: state.time }); if (voice.next.length > 6) voice.next.shift();
  };
  const viewYaw = () => yawTo(hero.position, eyeOfViewer()), chestYaw = () => { fwd.set(0, 0, 1).transformDirection(body.bones.chest.matrixWorld); return Math.atan2(fwd.x, fwd.z); }, fwd = V();
  function voiceStart() {
    const v = voice.next[0], clip = body.clip?.name ?? '', late = state.time - v.since;
    if (seg?.mouthBusy && late < 6) return;                                                                          // not with a full mouth
    const passing = state.climbing || state.getDown || state.party || /dance|spin|play/.test(clip) || (seg && body.clips[seg.clip] && !body.clips[seg.clip].loop && !seg.soft && elapsed > 0.08);
    if (passing && !state.party && !/dance/.test(clip) && late < 2.2) return;                                          // on the way up a chair: when she sits
    voice.next.shift();
    if (passing) { say(v.text, v.seconds); look(eyeOfViewer, v.seconds); return; }                                   // in the middle of a dance only the face turns
    voice.run = talkScene(v); voice.seg = null; voice.kept = { clip, time: body.time, speed: body.speed, yaw: hero.rotation.y, pose: seg?.pose };
  }
  function* talkScene(v) {
    const free = state.posture === 'stand' && !hero.children.some(o => !own.has(o)) && !state.busyHands, k = voice.kept, going = /walk|tiptoe/.test(k.clip);
    look(eyeOfViewer, v.seconds + 1.2);
    yield { duration: 0.34, still: !going, clip: going ? 'idle' : null };                                             // the hands stop; the eyes are there first
    const by = wrap(viewYaw() - hero.rotation.y);
    if (free && Math.abs(by) > 0.7) { for (const s of turnTo(viewYaw() - Math.sign(by) * 0.2, { quick: 1.25 })) yield s; yield { duration: 0.05, clip: 'idle' }; }
    else if (Math.abs(wrap(viewYaw() - chestYaw())) > 1.3) state.wantsEye = state.time + v.seconds + 1;                // the head doesn't reach: the camera may come round
    say(v.text, v.seconds); voice.saying = v.seconds;
    yield { duration: v.seconds, still: !going && !free, clip: free ? 'idle' : null };
    while (voice.next.length) { const n = voice.next.shift(); say(n.text, n.seconds); look(eyeOfViewer, n.seconds + 1); yield { duration: n.seconds, still: !going && !free, clip: free ? 'idle' : null }; }
    voice.saying = 0; yield { duration: 0.3, still: !going && !free, clip: free ? 'idle' : null };
    if (free && !going && Math.abs(wrap(k.yaw - hero.rotation.y)) > 0.35 && !state.asked) for (const s of turnTo(k.yaw)) yield s;
  }
  function talking(dt) {
    if (!voice.seg || voice.time >= voice.seg.duration) {
      const n = voice.run.next(); voice.time = 0;
      if (n.done) { const k = voice.kept; voice.run = voice.seg = voice.kept = null; voice.saying = 0; if (seg && body.clip?.name !== k.clip && k.clip) body.play(k.clip, { speed: k.speed, blend: 0.45, again: true, time: k.time }); else body.speed = k.speed; return; }
      voice.seg = n.value; if (n.value.clip) body.play(n.value.clip, { speed: n.value.speed ?? 1, blend: n.value.blend ?? 0.42 });
    }
    voice.time = Math.min(voice.seg.duration, voice.time + dt); voice.seg.move?.(dt, voice.time, voice.time / voice.seg.duration);
    if (voice.seg.still) body.speed = damp(body.speed, /_idle|^idle|sleep/.test(body.clip?.name ?? '') ? 1 : 0, 9, dt);
    const f = typeof seg?.face === 'function' ? seg.face(seg.duration === Infinity ? 0 : elapsed / seg.duration, elapsed) : seg?.face;
    shown(dt, voice.saying && (!f || /thinking|smile$|focus|serious/.test(f)) ? 'smile' : f);
  }
  body.onPose = dt => seg?.pose?.(seg.duration === Infinity ? 0 : elapsed / seg.duration, dt, elapsed);

  // ---------------------------------------------------------------- where she looks: head and eyes turn to a point, softly
  const gaze = { at: null, left: 0, w: 0, yaw: 0, pitch: 0, twist: 0, away: 0 };
  const look = (target, seconds = 2) => { gaze.at = target; gaze.left = seconds; };
  const tmp = V();
  body.layers.push((dt, b) => {
    gaze.left = Math.max(0, gaze.left - dt);
    let yaw = 0, pitch = 0; const talks = voice.saying > 0;
    const on = gaze.left > 0 && gaze.at && !state.sleeping && !/^(tuck|sleep|bed_sleep|dance|spin|bedtime)/.test(body.clip?.name ?? '');
    if (on) {
      const p = typeof gaze.at === 'function' ? gaze.at() : gaze.at;
      if (p) {
        b.head.getWorldPosition(tmp); tmp.y += 0.14;
        yaw = clamp(wrap(yawTo(tmp, p) - chestYaw()), -1.45, 1.45); pitch = clamp(Math.atan2(p.y - tmp.y, Math.max(0.2, flat(tmp, p))), -0.6, 0.75);
        // the eyes are there first and give way as the head follows; now and then they leave for a moment, so that she never stares
        gaze.away -= dt; if (gaze.away < -2.4 - 2 * Math.sin(state.time * 0.7) ** 2) gaze.away = 0.3;
        const aside = gaze.away > 0 && talks ? 0.35 : 0;
        body.look((yaw - gaze.yaw * 0.86 * gaze.w) / 0.5 + aside, (pitch - gaze.pitch * 0.55 * gaze.w) / 0.45 - aside * 0.5);
      }
    }
    gaze.w = damp(gaze.w, on ? 1 : 0, 6, dt);
    gaze.yaw = damp(gaze.yaw, yaw, 6, dt); gaze.pitch = damp(gaze.pitch, pitch, 6, dt);
    if (gaze.w > 0.01) {
      const over = Math.sign(gaze.yaw) * Math.max(0, Math.abs(gaze.yaw) - 0.75) * gaze.w;                               // far to the side: the shoulders come along
      b.spine.rotateY(over * 0.42); b.neck.rotateY(gaze.yaw * 0.3 * gaze.w); b.head.rotateY(gaze.yaw * 0.5 * gaze.w); b.head.rotateX(-gaze.pitch * 0.55 * gaze.w);
    }
    voice.w = damp(voice.w, talks ? 1 : 0, 5, dt);
    if (voice.w > 0.01) { const t = state.time; b.head.rotateX(voice.w * 0.03 * Math.sin(t * 5.3)); b.head.rotateZ(voice.w * 0.055 * Math.sin(t * 1.7)); }
    if (!on && !state.actLooks) body.look(0, 0);
  });
  // small live movements on top of everything standing or sitting still: breathing never repeats exactly
  let drift = rnd() * 99;
  body.layers.push((dt, b) => { drift += dt; const w = state.sleeping || body.clip?.name === 'tuck' ? 0 : 1; b.head.rotateZ(w * (0.018 * Math.sin(drift * 0.53) + 0.012 * Math.sin(drift * 0.31 + 2))); b.head.rotateY(w * 0.03 * Math.sin(drift * 0.23 + 1)); b.chest.rotateX(w * 0.008 * Math.sin(drift * 1.7)); });
  // the real direction of the camera, at whatever angle the visitor has turned it
  const eyeOfViewer = () => { const c = state.camera; if (!c) return V(0, 1, 9); const d = V().subVectors(c.position, c.target ?? V()).normalize(); return body.bones.head.getWorldPosition(V()).addScaledVector(d, 7); };

  // ---------------------------------------------------------------- short answers to a touch, laid over what she is doing
  const react = { left: 0, face: null, sway: 0, kind: null };
  const answer = (face, seconds = 1.6, { sway = 0 } = {}) => { react.face = face; react.left = seconds; react.total = seconds; react.sway = sway; };
  body.layers.push((dt, b) => { if (react.left <= 0 || !react.sway) return; const e = Math.sin((react.left / react.total) * Math.PI); b.neck.rotateZ(react.sway * e * Math.sin(state.time * 11)); b.spine.rotateZ(0.35 * react.sway * e * Math.sin(state.time * 11 + 1)); });
  let waving = 0;
  body.layers.push(dt => { // a wave with the free paw while seated
    if (waving <= 0) return; waving -= dt;
    if (state.busyHands) return;
    body.hands.R.to(hero.localToWorld(V(-0.27 + 0.05 * Math.sin(state.time * 13), 0.62, 0.2)), { palm: V(0, 0.1, 1).transformDirection(hero.matrixWorld), rate: 9 });
  });

  // ---------------------------------------------------------------- building blocks
  const idleOf = () => (state.posture === 'stand' ? 'idle' : state.posture === 'floor' ? 'floor_idle' : state.posture === 'lie' ? (state.seat === 'bed' ? 'bed_sleep' : 'sleep') : SEAT[state.seat].idle);
  const has = name => body.has(name);
  /** One movement from start to end. */
  function* once(clip, { speed = 1, soft = false, ...more } = {}) { if (!has(clip)) return; yield { duration: lengthOf(clip) / speed, clip, speed, soft, ...more }; }
  /** Go on with a looping movement for a while. */
  function* loop(clip, seconds, { speed = 1, ...more } = {}) { yield { duration: seconds, clip: has(clip) ? clip : idleOf(), speed, soft: true, ...more }; }
  const wait = (seconds, more) => loop(state.posture === 'stand' ? pick(['idle', 'idle', 'idle_shift', 'idle_rock']) : idleOf(), seconds, more);

  function* turnTo(yaw, { quick = 1 } = {}) {
    const from = hero.rotation.y, by = wrap(yaw - from), deg = Math.abs(by) * 57.3;
    if (deg < 7) { hero.rotation.y = yaw; return; }
    const seconds = Math.max(0.35, (deg / 60) * 0.72) / quick, clip = by > 0 ? 'turn_L' : 'turn_R';
    yield { duration: seconds, clip: has(clip) && deg > 22 ? clip : 'idle', speed: 0.92 / (seconds / (deg / 60)), blend: 0.36, move(dt, s, t) { hero.rotation.y = from + by * S(t, 0, 1); } };
    hero.rotation.y = yaw;
  }
  /** Along a line of points: sets off gently, slows down at the end, the body follows the curve. */
  function* along(points, { pace = 1, soft = true, clip } = {}) {
    const run = [0]; for (let i = 1; i < points.length; i++) run.push(run[i - 1] + flat(points[i - 1], points[i]));
    const total = run[run.length - 1]; if (total < 0.03) return;
    const mood = mind.mood(), way = clip ?? (mood === 'sleepy' && has('walk_sleepy') ? 'walk_sleepy' : (mood === 'merry' || pace > 1.15) && has('walk_happy') ? 'walk_happy' : 'walk');
    const stride = body.clips[way].stride ?? 0.44, top = (way === 'walk_sleepy' ? 0.36 : way === 'walk_happy' ? 0.68 : 0.54) * pace * range(0.92, 1.1);
    const at = s => { let i = 1; while (i < run.length - 1 && run[i] < s) i++; const k = clamp((s - run[i - 1]) / (run[i] - run[i - 1] || 1), 0, 1); return V(points[i - 1].x + (points[i].x - points[i - 1].x) * k, 0, points[i - 1].z + (points[i].z - points[i - 1].z) * k); };
    const first = at(Math.min(total, 0.25)), heading = yawTo(hero.position, first);
    if (Math.abs(wrap(heading - hero.rotation.y)) > 0.75) yield* turnTo(heading, { quick: pace });
    let s = 0, v = 0.05, stop = false;
    yield {
      duration: Infinity, clip: way, blend: 0.4,
      until: () => s >= total - 0.004 || (stop && v < 0.07),
      move(dt) {
        stop = soft && !!state.asked;
        const want = stop ? 0.05 : Math.min(top, Math.sqrt(2 * 0.9 * Math.max(0.002, total - s)) + 0.05);
        v = v < want ? Math.min(want, v + 1.4 * dt) : Math.max(want, v - 1.8 * dt);
        s = Math.min(total, s + v * dt);
        const p = at(s), ahead = at(Math.min(total, s + 0.16));
        hero.position.x = p.x; hero.position.z = p.z;
        hero.position.y = damp(hero.position.y, nav.floor(hero.position), 16, dt);
        if (total - s > 0.05) { const by = wrap(yawTo(p, ahead) - hero.rotation.y); hero.rotation.y += by * (1 - Math.exp(-7 * dt)); }
      },
      pace: () => v / stride,
    };
    hero.position.y = nav.floor(hero.position);
  }
  /** Walk somewhere, over the step if it must be. Returns false when something came between. */
  function* go(p, { yaw, pace = 1, soft = true, clip } = {}) {
    yield* stand();
    for (const part of nav.route(hero.position, p)) {
      if (part.walk) { yield* along(part.walk, { pace, soft, clip }); if (soft && state.asked) return false; continue; }
      yield* turnTo(part.yaw);
      for (let k = 0; k < 2; k++) {
        const name = part.climb === 'up' ? 'step_up' : 'step_down', from = hero.position.clone();
        const [, y, z] = body.clips[name].end;
        yield { duration: lengthOf(name) / 1.1, clip: name, speed: 1.1, blend: 0.36, begin() { state.climbing = true; }, end() {
          hero.position.copy(from).add(V(0, y, z).applyAxisAngle(V(0, 1, 0), hero.rotation.y)); body.play('idle', { blend: 0.4, again: true }); state.climbing = false;
        } };
      }
    }
    if (yaw !== undefined) yield* turnTo(yaw);
    return true;
  }
  function* sitAt(name) {
    if (state.seat === name && state.posture !== 'stand') { if (state.posture === 'lie') yield* wake(); return true; }
    yield* stand();
    const seat = SEAT[name], anchor = anchors[seat.anchor], begin = beside(anchor, body.clips[seat.up].start);
    if ((yield* go(begin.p)) === false) return false;
    yield* turnTo(begin.yaw);
    hero.position.copy(anchor.p); hero.rotation.y = anchor.yaw;
    const speed = range(0.94, 1.1);
    yield { duration: lengthOf(seat.up) / speed, clip: seat.up, speed, blend: 0.3, begin() { state.posture = seat.kind; state.seat = name; state.climbing = true; }, end() { state.climbing = false; } };
    return true;
  }
  function* floorSit(p, yaw) {
    if (p) if ((yield* go(p, { yaw })) === false) return false;
    if (state.posture === 'floor') return true;
    yield* stand();
    if (yaw !== undefined) yield* turnTo(yaw);
    const to = V(...body.clips.floor_sit.start.slice(0, 3)).applyAxisAngle(V(0, 1, 0), hero.rotation.y);
    hero.position.sub(to); hero.position.y = nav.floor(hero.position);
    state.posture = 'floor'; state.seat = 'floor';
    yield* once('floor_sit', { blend: 0.3 });
    return true;
  }
  /** Off whatever she sits or lies on, back on her feet. */
  function* stand({ speed = 1 } = {}) {
    if (state.getDown) { const down = state.getDown; state.getDown = null; yield* down(); }
    if (state.posture === 'stand') return;
    if (state.posture === 'lie') yield* wake({ speed });
    const up = () => { state.posture = 'stand'; state.seat = null; state.climbing = false; body.play('idle', { blend: 0.4, again: true }); };
    if (state.posture === 'floor') {
      yield* once('floor_up', { speed: speed * range(0.95, 1.1), end() { hero.position.add(V(...body.clips.floor_up.end.slice(0, 3)).applyAxisAngle(V(0, 1, 0), hero.rotation.y)); up(); } });
    } else {
      const seat = SEAT[state.seat], anchor = anchors[seat.anchor], out = beside(anchor, body.clips[seat.down].end);
      yield* once(seat.down, { speed: speed * range(0.95, 1.1), begin() { state.climbing = true; }, end() { hero.position.copy(out.p); hero.rotation.y = out.yaw; hero.position.y = nav.floor(hero.position); up(); } });
    }
  }
  function* lie() { // from sitting on bed or sofa
    yield* once(state.seat === 'bed' ? 'bedtime' : 'sofa_lie', { speed: range(0.9, 1.05), end() { state.posture = 'lie'; state.sleeping = true; } });
  }
  function* wake({ speed = 1 } = {}) {
    state.sleeping = false;
    yield* once(state.seat === 'bed' ? 'bed_wake' : 'sofa_wake', { speed, end() { state.posture = SEAT[state.seat].kind; } });
  }
  /** A small thing in between, fitting how she sits or stands. */
  function* gesture(...names) {
    const chair = state.posture === 'chair', stands = state.posture === 'stand';
    const map = { yawn: chair ? 'seat_yawn' : stands ? 'yawn_stand' : null, look: chair ? 'seat_look' : stands ? 'look_around' : null, laugh: chair ? 'seat_laugh' : stands ? 'laugh' : null, think: chair ? 'seat_think' : stands ? 'think' : null, stretch: chair ? 'stretch' : stands ? 'stretch_stand' : null, cheer: chair ? 'seat_cheer' : stands ? 'cheer' : null, shift: chair ? 'seat_shift' : stands ? 'idle_shift' : null, doze: chair ? 'seat_doze' : null };
    const name = pick(names), clip = name in map ? map[name] : stands ? name : null;
    if (clip && has(clip)) yield* once(clip, { speed: range(0.9, 1.12), soft: !!body.clips[clip].loop });
    else yield* soft[name in soft ? name : 'look']();
  }
  // the same where no clip fits (sofa, floor, bed): head, arms and face do it
  const lay = (pose, more) => ({ clip: idleOf(), soft: true, ...more, pose });
  const local = (x, y, z) => hero.localToWorld(V(x, y, z)), to = (x, y, z) => V(x, y, z).transformDirection(hero.matrixWorld);
  const soft = {
    *look() { const a = pick([-1, 1]); yield lay(t => eat.nod({ turn: 0.5 * a * Math.sin(t * Math.PI * 2), head: -0.05 }), { duration: range(2.2, 3.6), face: pick(['smile', 'thinking', 'closed_smile']) }); eat.still(); },
    *yawn() { yield lay(t => { const e = S(t, 0.1, 0.4) * (1 - S(t, 0.62, 0.85)); eat.nod({ head: -0.22 * e, body: -0.06 * e }); if (e > 0.1) body.hands.R.to(body.mouth().add(to(-0.02, -0.015, 0.05)), { palm: to(0.1, 0, -1), rate: 8 }); }, { duration: 3.2, face: t => (t < 0.2 ? 'sleepy' : t < 0.65 ? 'yawn' : 'sleepy') }); eat.still(); },
    *laugh() { yield lay((t, dt, s) => eat.nod({ head: -0.06 + 0.04 * Math.sin(s * 17), body: 0.03 * Math.sin(s * 17) }), { duration: range(1.4, 2.4), face: t => (t < 0.7 ? 'laugh' : 'laugh_cry') }); eat.still(); },
    *stretch() { yield lay((t, dt, s) => { const e = S(t, 0, 0.3) * (1 - S(t, 0.7, 1)); eat.nod({ head: -0.16 * e, body: -0.12 * e }); for (const k of ['L', 'R']) if (t < 0.85) body.hands[k].to(local((k === 'L' ? 1 : -1) * (0.30 + 0.006 * Math.sin(s * 30)), 0.42 + 0.45 * e, 0.1), { rate: 7, pole: [1, 0.2, -0.3] }); }, { duration: 3, face: t => (t < 0.65 ? 'effort' : 'relieved') }); eat.still(); },
    *think() { yield lay((t, dt, s) => { eat.nod({ tilt: 0.16 * Math.sin(Math.min(1, t * 3) * 1.57), head: -0.04 }); body.look(-0.7, 0.8); if (t < 0.88) body.hands.R.to(body.mouth().add(to(-0.05, -0.05, 0.02)), { palm: to(0.3, 0.6, -0.7), rate: 7 }); }, { duration: range(2, 3.4), face: 'thinking' }); eat.still(); },
    *cheer() { yield lay((t, dt, s) => { const e = Math.sin(t * Math.PI); eat.nod({ head: -0.1 * e }); for (const k of ['L', 'R']) body.hands[k].to(local((k === 'L' ? 1 : -1) * 0.27, 0.72 + 0.05 * Math.sin(s * 15), 0.12), { rate: 11, pole: [1, 0, -0.3] }); }, { duration: 1.5, face: pick(['happy', 'beam', 'star']) }); eat.still(); },
    *belly_pat() { yield* eat.finish({ clip: idleOf() }); },
    *hum() { yield lay((t, dt, s) => eat.nod({ tilt: 0.13 * Math.sin(s * 3.4), body: 0.015 * Math.sin(s * 6.8) }), { duration: range(3, 6), face: pick(['closed_smile', 'beam', 'dreamy']) }); eat.still(); },
    *shift() { yield lay((t, dt, s) => eat.nod({ tilt: 0.09 * Math.sin(s * 9), body: 0.03 * Math.sin(s * 5) }), { duration: 1.4, face: 'effort' }); eat.still(); },
    *doze() { yield lay(t => { const k = S(t, 0.1, 0.7) * (1 - S(t, 0.76, 0.84)); eat.nod({ head: 0.42 * k, body: 0.08 * k }); }, { duration: 4.5, face: t => (t < 0.2 ? 'sleepy' : t < 0.76 ? 'doze' : t < 0.9 ? 'surprised' : 'awkward') }); eat.still(); },
  };

  const talk = state.talk = createTalk({ rnd, mind, state });
  const kit = { rnd, T, V, S, scene, state, body, hero, nav, mind, props, crumbs, puffs, eat, read, range, pick, maybe, anchors, once, loop, wait, turnTo, along, go, sitAt, floorSit, stand, lie, wake, gesture, soft, look, answer, eyeOfViewer, yawTo, flat, local, to, lay, idleOf, has, lengthOf, speak, talk, logLine: (id, text) => note(id, text) };
  const acts = createActs(kit);
  state.acts = acts;

  let lastLine = '';
  function note(id, text) {
    state.action = id;
    if (text && text !== lastLine) { lastLine = text; state.line = text; state.history.push({ at: state.time, id, text }); if (state.history.length > 200) state.history.shift(); log(text, id); }
  }

  // ---------------------------------------------------------------- the day: one thing after another, with a reason
  /** Runs an act; ends it early, but tidily, when she is asked for something. */
  function* through(gen) {
    let step = gen.next();
    while (!step.done) {
      yield step.value;
      if (state.asked && !state.asked.kept) { gen.return?.(); break; }
      step = gen.next();
    }
    tidyUp();
    return step.value;
  }
  const own = new Set(hero.children);                  // everything else on her is something she holds or has before her
  /** A starfish is thin: exactly from the side it would be a mere board. So it always shows the viewer a little of its front (or back), however it walks. */
  const flatness = new Map();
  function thin(dt) {
    const W = state.friends?._world; if (!W?.camera) return; const eye = Math.atan2(W.camera.x, W.camera.z), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
    for (const a of W.agents) {
      if (a.kind !== 'starfish') continue; let me = flatness.get(a); if (!me) flatness.set(a, me = { back: false, add: 0 });
      const r = wrap(eye - a.yaw), far = Math.abs(r), touch = a.scene && /five|hug|push|bump|pat|tap|hold|clap|lift/.test(a.act?.clip ?? '');
      if (me.back ? far < 1.05 : far > 2.1) me.back = !me.back;
      const show = me.back ? Math.max(far, 2.1) : Math.min(far, 1.02), want = touch ? 0 : Math.sign(r) * (far - show);
      me.add += wrap(want - me.add) * (1 - Math.exp(-9 * dt)); a.body.holder.rotation.y = a.yaw + me.add;
    }
  }
  function tidyUp() {
    eat.still(); read.nod({}); state.actLooks = false; state.busyHands = false; state.climbing = false;
    for (const o of [...hero.children]) if (!own.has(o)) { let seen = false; o.traverse(m => { seen ||= m.isMesh && m.visible; }); if (seen) eat.puffRing(o, 6, 0.04); o.removeFromParent(); }
    for (const clean of state.tidy.splice(0)) clean();
    state.party?.cancel?.(); state.party = null; state.eating = null;
  }
  state.tidy = [];
  function* daily() {
    if (!state.begun) { state.begun = true; yield* opening(); }
    for (;;) {
      const asked = state.asked; state.asked = null;
      if (asked) { yield* through(acts.asked(asked)); continue; }
      if (state.wish) { const w = state.wish; state.wish = null; const act = acts.all[w.id]; if (act) { mind.did(w.id); yield* through(act.run(w)); } continue; }
      const working = state.working?.on;
      const due = !working || maybe(0.7) ? mind.mealDue() : null;
      if (due && !(state.sleeping && mind.need.energy < 30)) { mind.mealDone(due.index); mind.did('eat'); yield* through(acts.all.eat.run({ meal: due })); continue; }
      const { id, why } = mind.choose(acts.all, { distance: k => acts.all[k].spot ? flat(hero.position, acts.all[k].spot()) : 0, working });
      if (maybe(0.45) && mind.past.length && state.posture === 'stand') yield* through(acts.between());
      if (state.asked || state.wish) continue;
      mind.did(id);
      yield* through(acts.all[id].run({ why }));
    }
  }
  /** The other motions may still be on their way when the room opens. Until then she stands, sits or sleeps where she is. */
  function* arrive() { while (!has('sit') || !has('wave')) yield { duration: 0.2, clip: idleOf(), keep: true }; }
  /** The visitor was here before: just now, and she is where she was; longer ago, and her day has gone on without them. */
  function* goOn({ away, act, posture, seat, x, z, yaw }) {
    const SEATS = { read: 'sofa', nap: 'sofa', work: 'work', eat: 'meal', snack: 'meal', sleep: 'bed' }, near = away < 240;
    let id = near && acts.all[act] && !/^(hide|proud|letter|lonely)$/.test(act) ? act : null, place = near ? (posture === 'stand' ? null : seat) : null;
    if (!near) { id = mind.night() && mind.need.energy < 75 ? 'sleep' : mind.choose(acts.all, { working: state.working?.on }).id; place = SEATS[id] ?? null; }
    if (id === 'eat') id = 'snack';
    if (place === 'bed' && posture !== 'lie' && near) place = null;
    if (place === 'bed') { hero.position.copy(anchors.sleep.p); hero.rotation.y = anchors.sleep.yaw; state.posture = 'lie'; state.seat = 'bed'; state.sleeping = true; body.play('bed_sleep', { blend: 0 }); mind.did('sleep'); yield* arrive(); yield* through(acts.all.sleep.run({ already: true })); return; }
    if (place && SEAT[place]) { const a = anchors[SEAT[place].anchor]; hero.position.copy(a.p); hero.rotation.y = a.yaw; state.posture = SEAT[place].kind; state.seat = place; body.play(SEAT[place].idle, { blend: 0 }); if (id && SEATS[id] === place) state.wish = { id }; }
    else {
      const spot = acts.all[id]?.spot?.(), p = near && nav.room(x, z) > 0.2 ? V(x, 0, z) : nav.anywhere(rnd, { near: spot ?? anchors.rug.p, r: spot ? 0.9 : 1.4 });
      hero.position.set(p.x, 0, p.z); hero.position.y = nav.floor(hero.position); hero.rotation.y = near ? yaw : range(0, 1.4); body.play('idle', { blend: 0 }); if (id && !SEATS[id]) state.wish = { id };
    }
    yield* arrive();
    if (away > 900) speak(talk.line('welcome', { meal: mind.missed(away), did: pick(mind.night() ? ['read'] : ['read', 'window', 'aquarium', 'stroll', 'water', 'ball', 'beach', 'work'].filter(k => k !== id)) }));
  }
  function* opening() { // where the visitor finds her depends on the hour
    const h = mind.hour();
    if (back && !start) { yield* goOn(back); return; }
    if (start) { state.wish = { id: start }; const p = nav.anywhere(rnd, { near: anchors.rug.p, r: 1 }); hero.position.set(p.x, nav.floor(p), p.z); hero.rotation.y = 0.7; yield* arrive(); return; }
    if (mind.night()) {
      hero.position.copy(anchors.sleep.p); hero.rotation.y = anchors.sleep.yaw; state.posture = 'lie'; state.seat = 'bed'; state.sleeping = true;
      body.play('bed_sleep', { blend: 0 }); mind.did('sleep'); yield* arrive(); yield* through(acts.all.sleep.run({ already: true })); return;
    }
    const seat = h < 9 ? null : pick(['sofa', 'work', null, null, 'meal']);
    if (seat) { const a = anchors[SEAT[seat].anchor]; hero.position.copy(a.p); hero.rotation.y = a.yaw; state.posture = SEAT[seat].kind; state.seat = seat; body.play(SEAT[seat].idle, { blend: 0 }); state.wish = { id: { sofa: 'read', work: 'work', meal: 'snack' }[seat] }; yield* arrive(); return; }
    const p = nav.anywhere(rnd, { near: anchors.rug.p, r: 1.4 }); hero.position.set(p.x, nav.floor(p), p.z); hero.rotation.y = range(0, 1.4); body.play('idle', { blend: 0 }); yield* arrive();
    yield* once(pick(['stretch_stand', 'hum', 'look_around', 'wave']));
  }

  // ---------------------------------------------------------------- from outside
  /** Do this next: an act by name (and options, such as { food }). now: leave the present one at once. */
  state.request = (id, options = {}, { now: at = true } = {}) => { state.wish = { id, ...options }; if (at) state.asked = { kind: 'next' }; };
  /** Something the visitor does: 'call' | 'startle' | 'meal' | 'touch' | 'stroke' | 'poke' | 'say' ... */
  state.ask = (kind, detail = {}) => acts.hear(kind, detail);
  state.react = { answer, wave: s => { waving = s; }, look };
  state.tap = () => state.ask('touch', { part: 'head' });
  state.meal = food => state.ask('meal', { food });
  state.startle = () => state.ask('startle');
  state.call = () => state.ask('call');
  state.update = dt => { const n = Math.max(1, Math.ceil(dt * 45)); for (let i = 0; i < n; i++) advance(dt / n); };
  state.kit = kit;
  state.speak = speak;
  state.puff = o => eat.puffRing(o, 7, 0.05);
  task = daily();
  return state;
}
