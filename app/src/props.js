// ごはん、本、手に持つ小物。形は models/props/*.glb（1口ごとの形がはじめから入っている）、数字は models/props/props.json。
//   const props = await loadProps(T, files);          // files.js。props.load('pan') で1つずつ、使う前に読む。props.has('pan') で、もうあるか
//   const food = props.food('pan');  food.stage(3);  food.group ...
export const FOODS = ['pan', 'onigiri', 'suika', 'cookie', 'corn', 'dango', 'softcream', 'soup', 'pancake', 'cocoa'];
const THINGS = ['plate', 'spoon', 'fork', 'book', 'conch', 'watering_can', 'bubble_wand', 'bubble_pot', 'ball'];

/** How much larger than modelled each thing is shown. Muse's paws are thick; smaller food disappears between them. */
export const SIZE = { pan: 1.6, onigiri: 1.5, suika: 1.5, cookie: 1.75, corn: 1.45, dango: 1.4, softcream: 1.45, soup: 1.3, pancake: 1.3, cocoa: 1.45, plate: 1.45, spoon: 1.6, fork: 1.6, book: 1.4, conch: 2, watering_can: 2.1, bubble_wand: 1.9, bubble_pot: 2, ball: 1.9 };

export async function loadProps(T, files, { all = false } = {}) {
  const data = await files.json('props/props.json'), models = {}, coming = {};
  const has = (...ids) => ids.every(id => models[id]);
  const load = id => (coming[id] ??= files.glb('props/' + id + '.glb').then(g => { models[id] = g.scene; return g.scene; }).catch(e => { delete coming[id]; throw e; }));
  if (all) await Promise.all([...FOODS, ...THINGS].map(load));
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
  const lights = [];                                    // (root) => {} : the wavering light and other things that every new prop gets
  function copy(id) {
    const root = models[id].clone(true);
    root.name = 'prop_' + id;
    root.scale.setScalar(SIZE[id] ?? 1);
    root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    for (const f of lights) f(root);
    return root;
  }
  const find = (root, name) => root.getObjectByName(name);
  /** A named point, in the space the prop's group stands in (its own size included, its place and turn not). */
  const spot = (root, name) => { const o = find(root, name); if (!o) return null; root.updateMatrixWorld(true); return root.worldToLocal(o.getWorldPosition(V())).multiply(root.scale); };
  /** Moves a node without losing the transform that packing gave its mesh. */
  function carrier(node) {
    const holder = new T.Group();
    holder.name = node.name + '_at';
    node.parent.add(holder);
    holder.position.copy(node.position); node.position.set(0, 0, 0);
    holder.add(node);
    return holder;
  }

  function food(id) {
    const info = data[id], root = copy(id), me = { id, ja: info.ja, how: info.how, info, group: root, at: 0, bites: info.bites ?? 0 };
    const crumb = find(root, id + '_crumb');
    if (crumb) { crumb.removeFromParent(); crumb.position.set(0, 0, 0); me.crumb = crumb; }
    const stages = [];
    for (let k = 0; ; k++) { const n = find(root, `${id}_${k}`); if (!n) break; stages.push(n); }
    const point = (k, what) => spot(root, `${id}_${k}_${what}`);
    me.spots = stages.map((_, k) => ({ bite: point(k, 'bite') ?? point(k, 'cut') ?? point(k, 'dip'), L: point(k, 'grip_L'), R: point(k, 'grip_R') }));
    if (id === 'softcream') for (const s of me.spots) for (const g of [s.L, s.R]) if (g) g.y -= 0.045;   // further down the cone, so that the ice cream stays in sight
    me.last = stages.length - 1;
    me.stage = k => { me.at = k; stages.forEach((n, i) => { n.visible = i === k; }); };
    if (stages.length) me.stage(0);
    if (id === 'pancake') { me.piece = new T.Group(); me.piece.name = 'pancake_piece_at'; me.piece.add(find(root, 'pancake_piece')); }      // in a holder: the size that packing gave the mesh stays its own
    if (id === 'cocoa') {
      const drink = carrier(find(root, 'cocoa_drink')), sweets = carrier(find(root, 'cocoa_marshmallow'));
      const r = info.innerRadius, wide = y => { for (let i = 1; i < r.length; i++) if (y <= r[i][0]) return T.MathUtils.lerp(r[i - 1][1], r[i][1], (y - r[i - 1][0]) / (r[i][0] - r[i - 1][0])); return r[r.length - 1][1]; };
      const base = drink.position.y;
      me.level = share => {                              // 1 full, 0 empty
        const y = T.MathUtils.lerp(info.bottomY, info.fullY, share), w = wide(y) / 0.0394;
        drink.position.y = base - info.fullY + y; drink.scale.set(w, 1, w); drink.visible = share > 0.01;
        sweets.position.y = drink.position.y; sweets.scale.setScalar(Math.max(0.001, Math.min(1, share * 3) * Math.min(1, w)));
        sweets.visible = share > 0.12;
      };
      me.level(1);
      me.grips = { L: spot(root, 'cocoa_grip_L'), R: spot(root, 'cocoa_grip_R') };
      me.lip = spot(root, 'cocoa_lip');
    }
    return me;
  }

  function tool(id, tipName) {
    const root = copy(id), fill = find(root, id + '_fill');
    if (fill) fill.visible = false;
    return { id, group: root, tip: spot(root, tipName ?? id + '_tip'), fill };
  }

  /** The picture book. open 0..1, turn 0..1 (a page goes from Muse's right to her left), page = number of the left-hand page. */
  function book() {
    const root = copy('book'), get = n => find(root, n);
    const covers = [get('book_cover_L'), get('book_cover_R')], blocks = [get('book_block_L'), get('book_block_R')], sheet = get('book_page');
    const prints = {};
    root.traverse(o => { if (o.isMesh && /^book_(print|page)/.test(o.material.name)) { o.material = o.material.clone(); o.material.map = o.material.map.clone(); prints[o.material.name] = o.material.map; } });
    const sheets = []; sheet.traverse(o => { if (o.morphTargetInfluences) sheets.push(o); });
    const halves = []; blocks.forEach(b => b.traverse(o => { if (o.morphTargetInfluences) halves.push(o); }));
    const COUNT = 8, show = (map, n) => { n = ((n % COUNT) + COUNT) % COUNT; map.offset.set((n % 4) * 0.25, Math.floor(n / 4) * 0.5); };
    const me = { group: root, page: 0, turning: 0 };
    me.paint = () => { // L, R lie still; the sheet carries the old right page and the new left one
      show(prints.book_print_L, me.page); show(prints.book_page_front, me.page + 1); show(prints.book_page_back, me.page + 2);
      show(prints.book_print_R, me.turning > 0 ? me.page + 3 : me.page + 1);
    };
    me.open = u => {
      const a = (1 - u) * Math.PI / 2 + u * 0.2;
      covers[0].rotation.y = a; covers[1].rotation.y = -a;
      for (const o of halves) o.morphTargetInfluences[0] = 1 - Math.cos(Math.min(1, 1 - u) * Math.PI / 2);
      if (u < 0.98) sheet.visible = false;
    };
    me.turn = u => {
      const was = me.turning > 0;
      me.turning = u;
      sheet.visible = u > 0 && u < 1;
      const at = u * 8, i = Math.floor(at), f = at - i;
      for (const o of sheets) { o.morphTargetInfluences.fill(0); if (i > 0) o.morphTargetInfluences[i - 1] = 1 - f; if (i < 8) o.morphTargetInfluences[i] = f; }
      if (u >= 1) { me.page = (me.page + 2) % COUNT; me.turning = 0; sheet.visible = false; }
      if (was !== me.turning > 0 || u >= 1) me.paint();
    };
    // where the paws hold it: on the outside of the covers; closed near the back so that both paws are seen, open at the outer edges
    const edge = ['L', 'R'].map((k, i) => { root.updateMatrixWorld(true); return covers[i].worldToLocal(get('book_grip_' + k).getWorldPosition(V())); });
    me.grips = (open = 1) => { root.updateMatrixWorld(true); const f = 0.42 + 0.58 * open, o = {}; ['L', 'R'].forEach((k, i) => { o[k] = covers[i].localToWorld(V(edge[i].x * f, edge[i].y + 0.012 * (1 - open), edge[i].z + 0.006 * (1 - open))); }); return o; };
    me.open(0); me.turn(0); me.paint();
    return me;
  }

  // ---- crumbs: a small crowd of bits that fall, bounce once and stay a while. One mesh for all.
  function createCrumbs(scene, floor, count = 48) {
    const shape = new T.IcosahedronGeometry(0.0052, 0), mesh = new T.InstancedMesh(shape, new T.MeshStandardMaterial({ roughness: 0.9 }), count);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = true; mesh.count = count;
    const bits = Array.from({ length: count }, (_, i) => { mesh.setColorAt(i, new T.Color(1, 1, 1)); return { p: V(0, -9, 0), v: V(), r: new T.Euler(), spin: V(), life: 0, size: 0, rest: null }; });
    scene.add(mesh);
    let next = 0;
    const o = new T.Object3D();
    return {
      mesh, bits,
      burst(point, colour, n = 5, { ground, toward = V(0, 0, 1), spread = 0.16, life = 0 } = {}) {
        for (let k = 0; k < n; k++) {
          const i = next++ % count, b = bits[i];
          b.p.copy(point).add(V((Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.02));
          b.v.set((Math.random() - 0.5) * spread, 0.05 + Math.random() * 0.16, (Math.random() - 0.5) * spread).addScaledVector(toward, 0.05 + Math.random() * 0.14);
          b.spin.set(Math.random() * 9, Math.random() * 9, Math.random() * 9);
          b.size = 0.45 + Math.random() * 0.9; b.life = life || 9 + Math.random() * 14; b.ground = ground; b.rest = false;
          mesh.setColorAt(i, new T.Color(colour).multiplyScalar(0.85 + Math.random() * 0.25));
        }
        mesh.instanceColor.needsUpdate = true;
      },
      update(dt) {
        bits.forEach((b, i) => {
          if (b.life <= 0) { o.scale.setScalar(0); o.position.set(0, -9, 0); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); return; }
          b.life -= dt;
          if (!b.rest) {
            b.v.y -= 2.6 * dt; b.p.addScaledVector(b.v, dt);
            b.r.x += b.spin.x * dt; b.r.y += b.spin.y * dt;
            const g = b.ground?.(b.p) ?? floor(b.p);
            if (b.p.y < g + 0.004) { b.p.y = g + 0.004; if (b.v.y < -0.25) { b.v.y *= -0.32; b.v.x *= 0.5; b.v.z *= 0.5; } else b.rest = true; }
          }
          o.position.copy(b.p); o.rotation.copy(b.r); o.scale.setScalar(b.size * Math.min(1, b.life / 0.8)); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
      },
      near(point, r) { return bits.find(b => b.life > 0 && b.rest && b.p.distanceTo(point) < r); },
      eat(b) { b.life = 0; },
      get left() { return bits.reduce((n, b) => n + (b.life > 0 && b.rest ? 1 : 0), 0); },
    };
  }

  /** Soft white puffs: steam from a hot cup, breath that cools the soup, a bit of flour. */
  function createPuffs(scene, count = 26) {
    const shape = new T.PlaneGeometry(1, 1), c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,.9)'); grad.addColorStop(0.5, 'rgba(255,255,255,.35)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    const map = new T.CanvasTexture(c), all = [];
    for (let i = 0; i < count; i++) { const s = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: 0, toneMapped: false })); s.visible = false; scene.add(s); all.push({ s, life: 0, total: 1, v: V(), size: 0.03, strong: 0.4 }); }
    shape.dispose();
    let next = 0;
    return {
      add(point, { v = V(0, 0.07, 0), size = 0.035, life = 1.6, strong = 0.4 } = {}) { const p = all[next++ % count]; p.s.position.copy(point); p.v.copy(v); p.size = size; p.life = p.total = life; p.strong = strong; p.s.visible = true; },
      update(dt) { for (const p of all) { if (p.life <= 0) continue; p.life -= dt; const u = 1 - p.life / p.total; p.s.position.addScaledVector(p.v, dt); p.s.position.x += Math.sin(u * 7 + p.size * 99) * 0.006 * dt * 8; p.s.scale.setScalar(p.size * (0.6 + u * 1.5)); p.s.material.opacity = p.strong * Math.sin(Math.min(1, u * 1.02) * Math.PI); if (p.life <= 0) p.s.visible = false; } },
    };
  }
  /** Soap bubbles: drawn as one round picture each, they drift, wobble and burst. */
  function createBubbles(scene, count = 40) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'); g.scale(2, 2);
    const film = g.createRadialGradient(64, 64, 20, 64, 64, 61); film.addColorStop(0, 'rgba(255,255,255,.05)'); film.addColorStop(0.7, 'rgba(200,232,255,.20)'); film.addColorStop(0.93, 'rgba(178,214,255,.48)'); film.addColorStop(1, 'rgba(150,190,245,.62)');
    g.fillStyle = film; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill();
    const rim = g.createConicGradient(0.6, 64, 64); [['#ff9ccb', 0], ['#ffd48a', 0.17], ['#8fe6d2', 0.36], ['#7fb8ff', 0.55], ['#b79bff', 0.76], ['#ff9ccb', 1]].forEach(([k, at]) => rim.addColorStop(at, k));
    g.strokeStyle = rim; g.globalAlpha = 0.9; g.lineWidth = 3.2; g.beginPath(); g.arc(64, 64, 59, 0, 7); g.stroke(); g.globalAlpha = 0.35; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 53, 0, 7); g.stroke(); g.globalAlpha = 1;
    g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineCap = 'round'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 43, 3.6, 4.35); g.stroke(); g.lineWidth = 4; g.beginPath(); g.arc(64, 64, 45, 0.7, 1.1); g.stroke();
    const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace;
    const all = Array.from({ length: count }, () => { const s = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })); s.visible = false; scene.add(s); return { s, p: s.position, v: V(), size: 0.03, life: 0, age: 0, held: false, k: Math.random() * 9 }; });
    let next = 0;
    return {
      all,
      add(point, { v = V(), size = 0.03, life = 4 + Math.random() * 6, held = false } = {}) { const b = all[next++ % count]; b.p.copy(point); b.v.copy(v); Object.assign(b, { size, life, held, age: 0 }); b.s.visible = true; b.s.material.opacity = 1; return b; },
      update(dt) {
        for (const b of all) {
          if (b.life <= 0) continue;
          b.age += dt; if (!b.held) { b.life -= dt; b.v.multiplyScalar(Math.exp(-0.7 * dt)); b.p.addScaledVector(b.v, dt); b.p.y += (0.035 + 0.02 * Math.sin(b.age * 1.3 + b.k)) * dt; b.p.x += 0.03 * Math.sin(b.age * 0.9 + b.k) * dt; b.p.z += 0.03 * Math.cos(b.age * 0.7 + b.k) * dt; }
          const w = 1 + 0.06 * Math.sin(b.age * 7 + b.k), end = b.life < 0.09 ? 1 + (0.09 - b.life) * 6 : 1;
          b.s.scale.set(b.size * 2 * w * end, (b.size * 2 / w) * end, 1); b.s.material.opacity = b.life < 0.09 ? Math.max(0, b.life / 0.09) : 1;
          if (b.life <= 0) b.s.visible = false;
        }
      },
      pick(point, r = 0.1) { return all.find(b => b.life > 0.1 && b.p.distanceTo(point) < r + b.size); },
      burst(b) { b.life = Math.min(b.life, 0.09); b.held = false; },
    };
  }
  return { has, load, names: [...FOODS, ...THINGS], createBubbles, data, size: SIZE, food, tool, book, thing: copy, spot, lights, createCrumbs, createPuffs };
}
