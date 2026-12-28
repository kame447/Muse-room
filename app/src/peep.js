// 手前にある物をどける。注視中、大きな家具（仕切り、本棚、水そう、植物…）はまるごと、すわっている物の背などは見たい所だけ、
// パソコンに近づく時はMuseも、点描のように消えて、またもどる。並べ替えがいらないので、毛や影はそのまま。
export function createPeep(T, room) {
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
  const sets = {
    room: { uPeepAt: { value: V() }, uPeep: { value: new T.Vector4(0, 0.5, 1, 0.3) }, uPeepOwn: { value: 0 } },   // strength, inner radius, outer radius, how far in front it begins
    cast: { uPeepAt: { value: V() }, uPeep: { value: new T.Vector4(0, 9, 10, 0.02) }, uPeepOwn: { value: 0 } },
  };
  const never = { value: new T.Vector4(0, 0, 1, 0) };
  const done = new WeakSet(), p = V();
  function add(root, kind = 'room', skip = null) {
    const set = sets[kind];
    root.traverse(o => {
      if (!o.isMesh || skip?.test(o.name) || skip?.test(o.parent?.name ?? '')) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m.isMeshStandardMaterial && !m.isMeshLambertMaterial && !m.isMeshPhongMaterial) continue;
        if (done.has(m)) continue; done.add(m);
        const before = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
        m.onBeforeCompile = (shader, r) => {
          before.call(m, shader, r);
          Object.assign(shader.uniforms, set, m.userData.peepOwn ? { uPeepOwn: m.userData.peepOwn } : null, m.userData.peepNever ? { uPeep: never } : null);
          shader.fragmentShader = 'uniform vec3 uPeepAt; uniform vec4 uPeep; uniform float uPeepOwn;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  { float peepK = uPeep.x < .002 ? 0. : uPeep.x * smoothstep(uPeep.w, uPeep.w + .16, uPeepAt.z - vViewPosition.z) * (1. - smoothstep(uPeep.y, uPeep.z, length(-vViewPosition.xy - uPeepAt.xy)));
    peepK = max(peepK, uPeepOwn);
    if (peepK > .002 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) < peepK * 1.004) discard; }`);
        };
        m.customProgramCacheKey = () => key() + '|peep';
        m.needsUpdate = true;
      }
    });
    return root;
  }
  // the large pieces that leave as a whole. Those whose node is empty (a device that is out) don't count
  const whole = [];
  room.updateMatrixWorld(true);
  room.traverse(o => { if (/^(partition|bookshelf|kitchen|aquarium|plant2?|jelly_lamp|lantern|hanging_plant|pendant_lamp|dev_crate|dev_board)\d*$/.test(o.name) && !/^(partition|bookshelf|kitchen|aquarium|plant)/.test(o.parent?.name ?? '')) whole.push({ node: o, box: new T.Box3().setFromObject(o).expandByScalar(0.02), k: 0, own: { value: 0 }, pop: /^aquarium/.test(o.name) }); });
  // what belongs to such a piece: its own parts and whatever stands on or in it. The floor, the walls, the platform and the rug never do.
  // Their materials get a copy of their own (the same shader), so that nothing else goes with them.
  const STAYS = /^(room_|floor|wall|slab|platform|rug|mat_|woven|sand|skirting|step|doormat|fx_|curtain)/, GROUND = /(^| )(floor|slab|platform|rug|mat_|woven|sand|doormat)/, small = new T.Box3(), size = V(), copies = new Map();
  const stays = o => { for (let n = o; n && n !== room; n = n.parent) if (STAYS.test(n.name)) return true; return false; };
  const inside = (n, o) => { for (; o; o = o.parent) if (o === n) return true; return false; };
  room.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh) return;
    let w = whole.find(p => !p.pop && inside(p.node, o));
    if (!w && GROUND.test(o.name + ' ' + o.parent?.name)) { const own = m => { const k = m.uuid + 'ground'; if (!copies.has(k)) { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.userData = { ...m.userData, peepNever: true }; copies.set(k, c); } return copies.get(k); }; o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material); return; }
    if (!w && !stays(o)) { small.setFromObject(o); small.getSize(size); if (size.lengthSq()) w = whole.find(p => !p.pop && p.box.containsBox(small)); }
    if (!w) return;
    const own = m => { const k = m.uuid + w.node.uuid; if (!copies.has(k)) { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.userData = { ...m.userData, peepOwn: w.own }; copies.set(k, c); } return copies.get(k); };
    o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
  });
  const board = whole.find(w => /^dev_board/.test(w.node.name)), wall = whole.find(w => /^partition/.test(w.node.name));
  const ray = new T.Ray(), hit = V(), right = V(), up = V(), back = V(), from = V();
  function inFront(w, at, reach) {
    if (w.box.containsPoint(at) || (!w.node.visible && !w.pop)) return false;
    for (const [x, y] of reach ? [[0, 0], [-0.34, 0], [0.34, 0], [0, 0.4], [0, -0.36], [0.25, 0.3], [-0.25, 0.3]] : [[0, 0]]) {
      from.copy(at).addScaledVector(right, x).addScaledVector(up, y); ray.origin.copy(from).addScaledVector(back, 30); ray.direction.copy(back).negate();
      if (ray.intersectBox(w.box, hit) && hit.distanceTo(from) > 0.12 && hit.distanceTo(ray.origin) < 30) return true;
    }
    return false;
  }
  return {
    add, sets, whole,
    /** at: the point to be seen. room / cast: how strongly the hole works. clear: 0 nothing, 1 the point itself, 2 a whole figure of Muse's size. */
    aim(camera, at, dt, { room: hole = 0, cast = 0, inner = 0.5, outer = 0.58, gap = 0.42, clear = 0, keep = null }) {
      p.copy(at).applyMatrix4(camera.matrixWorldInverse); p.z = -p.z;
      for (const s of [sets.room, sets.cast]) s.uPeepAt.value.copy(p);
      sets.room.uPeep.value.set(hole, inner, outer, gap); sets.cast.uPeep.value.x = cast;
      camera.matrixWorld.extractBasis(right, up, back);
      for (const w of whole) w.want = clear > 0 && !keep?.test(w.node.name) && inFront(w, at, clear > 1 && !w.pop);
      if (board && wall) board.want = wall.want ||= board.want;                              // the board hangs on the partition
      for (const w of whole) { w.k = T.MathUtils.clamp(w.k + (w.want ? 1 : -1) * dt * 3.2, 0, 1); if (w.pop) w.node.visible = w.k < 0.6; else w.own.value = w.k; }
    },
    /** Is this point of the room out of sight at the moment? */
    gone(point) { return whole.some(w => w.k > 0.5 && w.box.containsPoint(point)); },
  };
}
