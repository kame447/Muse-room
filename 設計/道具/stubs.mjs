// the body, eating and reading, reduced to the time they take
import { Object3D, Vector3 } from 'three';
export function createBody(T, muse, rig) {
  const root = new Object3D('Muse'), bones = {}, put = { hips: .3, spine: .36, chest: .45, neck: .56, head: .6, grip_L: .33, grip_R: .33 };
  for (const n of rig.bones) { const b = bones[n] = new Object3D(n); b.position.set(/_L$/.test(n) ? .15 : /_R$/.test(n) ? -.15 : 0, put[n] ?? .3, .05); root.add(b); }
  const clips = Object.fromEntries(rig.clips.map(c => [c.name, { ...c, length: c.seconds }])), missing = globalThis.__missing ??= { clip: new Set(), face: new Set() };
  const hand = { to() {} }, me = { root, bones, clips, clip: null, time: 0, speed: 1, layers: [], hands: { L: hand, R: hand }, has: n => !!clips[n], holding: null,
    play(n, { speed = 1, again, time } = {}) { if (!clips[n]) missing.clip.add(n); const c = clips[n] ?? clips.idle; me.speed = speed; if (c === me.clip && !again) return c; me.clip = c; me.time = time ?? 0; return c; },
    face(f) { if (typeof f === 'string' && !rig.expressions[f]) missing.face.add(f); if (f && typeof f === 'object') for (const k in f) if (!rig.morphs.includes(k)) missing.face.add(k); me.shown = f; }, look() {}, cue: () => 'smile',
    mouth: () => root.localToWorld(new Vector3(0, .713, .226)), headPoint: (x, y, z) => root.localToWorld(new Vector3(x, y, z)), update(dt) { me.time += dt * me.speed; for (const l of me.layers) l(dt, bones); me.onPose?.(dt); } };
  return me;
}
const seg = (duration, clip, face = 'happy') => ({ duration, clip, face, pose() {} });
export const createEating = () => ({ nod() {}, still() {}, puffRing() {}, *arrive(l, clip) { yield seg(1, clip); }, *depart(l, clip) { yield seg(.8, clip); for (const o of l) o.removeFromParent(); }, *meal(food, seat) { yield { ...seg(25, seat.clip), mouthBusy: true }; }, *finish({ clip }) { yield seg(2, clip); } });
export const createReading = () => ({ nod() {}, *session({ clip }) { yield seg(40, clip, 'focus'); return {}; } });
