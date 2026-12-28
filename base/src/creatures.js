// 部屋を闊歩する生き物たち。どれも Muse（身長12）より小さい。
import * as THREE from 'three';
import * as T from './textures.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
const sph = (r, mat, s = [1, 1, 1], seg = 20) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75)), mat); m.scale.set(...s); return m; };
const cyl = (rt, rb, h, mat) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 10), mat);

function eyeStalk(x, y, z, h = 0.9, r = 0.22) {
  const g = new THREE.Group();
  const s = cyl(0.07, 0.09, h, std('#d8664a')); s.position.y = h / 2; g.add(s);
  const e = sph(r, std('#141414', { roughness: 0.2 })); e.position.y = h; g.add(e);
  const hl = sph(r * 0.3, new THREE.MeshBasicMaterial({ color: '#fff' })); hl.position.set(r * 0.35, h + r * 0.4, r * 0.6); g.add(hl);
  g.position.set(x, y, z);
  return g;
}

// 2節の脚（付け根→ひざ→先）
function leg(mat, root, knee, tip, r = 0.13) {
  const g = new THREE.Group();
  for (const [a, b] of [[root, knee], [knee, tip]]) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const len = A.distanceTo(B);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r, len, 6), mat);
    c.position.copy(A).lerp(B, 0.5);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    g.add(c);
  }
  return g;
}

function finish(g, name) {
  g.name = name;
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ヤドカリ（全長 約4）：巻貝の殻＋赤橙の体＋目の柄＋はさみ
export function hermitCrab({ shell = '#efc79a', stripe = '#c98f5f' } = {}) {
  const g = new THREE.Group();
  const shellG = new THREE.Group();
  const mats = [std(shell, { roughness: 0.5 }), std(stripe, { roughness: 0.5 })];
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const r = 1.55 * (1 - t * 0.72);
    const a = t * Math.PI * 2.2;
    const s = sph(r, mats[i % 2], [1, 1, 1], 24);
    s.position.set(Math.sin(a) * 0.5 * (1 - t), 1.6 + t * 1.9, -0.6 - Math.cos(a) * 0.9 * (1 - t) - t * 0.4);
    shellG.add(s);
  }
  const lip = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.25, 8, 20), std('#f7e1c4'));
  lip.position.set(0, 1.45, 0.55); lip.rotation.x = 0.15; shellG.add(lip);
  g.add(shellG);
  const bodyMat = std('#de6a48');
  const head = sph(0.85, bodyMat, [1.05, 0.8, 0.9]); head.position.set(0, 1.0, 1.1); g.add(head);
  g.add(eyeStalk(-0.38, 1.5, 1.55), eyeStalk(0.38, 1.5, 1.55));
  // はさみ（右が大きい）
  for (const [sx, s] of [[-1, 0.7], [1, 1]]) {
    const claw = sph(0.6 * s, bodyMat, [0.9, 0.7, 1.2]); claw.position.set(sx * 0.95, 0.65, 1.85); g.add(claw);
    const tip = sph(0.25 * s, std('#f0a07c'), [0.8, 0.6, 1.4]); tip.position.set(sx * 0.95, 0.55, 2.5); g.add(tip);
  }
  for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) {
    g.add(leg(bodyMat, [sx * 0.6, 0.9, 1.0 - i * 0.6], [sx * 1.5, 0.9, 1.2 - i * 0.8], [sx * 1.9, 0.0, 1.4 - i * 1.0], 0.12));
  }
  return finish(g, 'HermitCrab');
}

// カニ（甲羅の幅 約4、脚を入れて6）
export function crab({ color = '#e0573c' } = {}) {
  const g = new THREE.Group();
  const mat = std(color, { roughness: 0.55 });
  const body = sph(2, mat, [1.05, 0.5, 0.75], 28); body.position.y = 1.6; g.add(body);
  const belly = sph(1.8, std('#f2c6a6'), [1, 0.3, 0.68]); belly.position.y = 1.25; g.add(belly);
  g.add(eyeStalk(-0.6, 2.2, 1.0, 0.8, 0.26), eyeStalk(0.6, 2.2, 1.0, 0.8, 0.26));
  for (const sx of [-1, 1]) {
    g.add(leg(mat, [sx * 1.4, 1.7, 0.9], [sx * 2.4, 2.1, 1.6], [sx * 2.2, 2.0, 2.4], 0.2));
    const claw = sph(0.75, mat, [0.8, 0.65, 1.1]); claw.position.set(sx * 2.1, 2.1, 2.8); g.add(claw);
    const pin = sph(0.32, std('#f19a7a'), [0.7, 0.5, 1.3]); pin.position.set(sx * 1.85, 2.0, 3.6); g.add(pin);
    for (let i = 0; i < 3; i++) {
      const z = 0.4 - i * 0.65;
      g.add(leg(mat, [sx * 1.8, 1.5, z], [sx * 3.0, 2.0, z - 0.2], [sx * 3.6, 0.0, z - 0.4], 0.14));
    }
  }
  return finish(g, 'Crab');
}

// ヒトデ（直径 約4.5）
export function starfish({ color = '#ef8a58' } = {}) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = i / 10 * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.95 : 2.3;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    i ? shape.lineTo(x, y) : shape.moveTo(x, y);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.45, bevelSegments: 4, curveSegments: 4 });
  const m = new THREE.Mesh(geo, std(color, { roughness: 0.85 }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.35;
  const g = new THREE.Group(); g.add(m);
  for (let i = 0; i < 14; i++) {
    const a = T.rand() * Math.PI * 2, r = T.rr(0.2, 1.8);
    const d = sph(0.13, std('#fff0d8'));
    d.position.set(Math.cos(a) * r * 0.7, 1.0, -Math.sin(a) * r * 0.7); g.add(d);
  }
  return finish(g, 'Starfish');
}

// クラゲ（傘の直径 約5、ゆるく発光）
export function jellyfish({ color = '#f5d2ee', glow = '#ffd6f2' } = {}) {
  const g = new THREE.Group();
  const bellMat = new THREE.MeshPhysicalMaterial({ color, emissive: glow, emissiveIntensity: 0.35, transparent: true, opacity: 0.62, roughness: 0.2, side: THREE.DoubleSide, depthWrite: false });
  const bell = new THREE.Mesh(new THREE.SphereGeometry(2.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), bellMat);
  bell.scale.y = 0.78; g.add(bell);
  const inner = sph(1.1, new THREE.MeshBasicMaterial({ color: '#ffe7f6', transparent: true, opacity: 0.7, depthWrite: false }), [1, 0.6, 1]);
  inner.position.y = 0.8; g.add(inner);
  const tMat = new THREE.MeshBasicMaterial({ color: '#fbe3f4', transparent: true, opacity: 0.6, depthWrite: false });
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    const pts = [0, 1, 2, 3, 4].map(k => new THREE.Vector3(Math.cos(a) * 2.2 + Math.sin(k * 1.3 + i) * 0.35, -k * 1.4, Math.sin(a) * 2.2 + Math.cos(k + i) * 0.35));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.06, 5), tMat));
  }
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI * 2 + 0.4;
    const pts = [0, 1, 2, 3].map(k => new THREE.Vector3(Math.cos(a) * 0.5 + Math.sin(k * 2 + i) * 0.45, -0.2 - k * 1.1, Math.sin(a) * 0.5));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.22, 6), new THREE.MeshBasicMaterial({ color: '#f7c9ea', transparent: true, opacity: 0.75, depthWrite: false })));
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radialTexture('rgba(255,210,240,0.45)', 'rgba(255,210,240,0)'), blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.set(11, 11, 1); halo.position.y = 0.3; g.add(halo);
  g.name = 'Jellyfish';
  return g;
}

// 小魚（全長 約3）
export function smallFish({ body = '#f6d36b', fin = '#f0a64a' } = {}) {
  const g = new THREE.Group();
  const prof = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push(new THREE.Vector2(Math.sin(t * Math.PI) * 0.75 * (1 - t * 0.25), t * 3 - 1.5)); }
  const b = new THREE.Mesh(new THREE.LatheGeometry(prof, 16), std(body, { roughness: 0.4 }));
  b.rotation.x = Math.PI / 2; b.scale.set(0.6, 1, 1); g.add(b);
  const tail = new THREE.Mesh(new THREE.CircleGeometry(0.9, 3), std(fin, { side: THREE.DoubleSide }));
  tail.rotation.y = Math.PI / 2; tail.position.z = -1.9; g.add(tail);
  for (const sx of [-1, 1]) { const e = sph(0.14, std('#111')); e.position.set(sx * 0.4, 0.15, 0.85); g.add(e); }
  return finish(g, 'SmallFish');
}

// タツノオトシゴ（高さ 約4.5）
export function seahorse({ color = '#f0b45c' } = {}) {
  const g = new THREE.Group();
  const mat = std(color, { roughness: 0.6 });
  const curve = new THREE.CatmullRomCurve3([
    [0.3, 4.0, 0], [0.8, 3.0, 0], [0.6, 1.8, 0], [0.0, 1.0, 0], [-0.3, 0.3, 0], [0.2, -0.3, 0], [0.7, -0.1, 0], [0.6, 0.3, 0],
  ].map(p => new THREE.Vector3(...p)));
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.5, 10), mat);
  const geo = tube.geometry, pos = geo.attributes.position;
  // しっぽに向かって細く
  const seg = 49, rad = 11;
  for (let i = 0; i < pos.count; i++) {
    const k = Math.floor(i / rad) / (seg - 1);
    const s = 1 - k * 0.75;
    const p = curve.getPointAt(Math.min(1, k));
    const v = new THREE.Vector3().fromBufferAttribute(pos, i).sub(p).multiplyScalar(s).add(p);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  g.add(tube);
  const head = sph(0.62, mat, [1, 0.9, 0.8]); head.position.set(0.1, 4.3, 0); g.add(head);
  const snout = cyl(0.16, 0.26, 1.2, mat); snout.rotation.z = Math.PI / 2; snout.position.set(-0.75, 4.15, 0); g.add(snout);
  for (const sz of [-1, 1]) { const e = sph(0.13, std('#111')); e.position.set(-0.1, 4.45, sz * 0.48); g.add(e); }
  const fin = new THREE.Mesh(new THREE.CircleGeometry(0.6, 12, 0, Math.PI), std('#f8d6a0', { side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
  fin.position.set(1.1, 2.6, 0); fin.rotation.z = -Math.PI / 2; g.add(fin);
  return finish(g, 'Seahorse');
}

// チンアナゴ（砂から体を出す。高さ 約5）
export function gardenEel(h = 5, lean = 0.6) {
  const g = new THREE.Group();
  const mat = std('#ffffff', { map: T.spotTexture(), roughness: 0.6 });
  const pts = [0, 1, 2, 3, 4].map(k => new THREE.Vector3(Math.sin(k * 0.5) * lean * (k / 4), k / 4 * h, 0));
  const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.36, 8), mat);
  g.add(tube);
  const top = pts[4];
  const head = sph(0.42, mat, [1, 1, 1.2]); head.position.copy(top); head.position.z += 0.1; g.add(head);
  for (const sx of [-1, 1]) { const e = sph(0.14, std('#111')); e.position.set(top.x + sx * 0.26, top.y + 0.1, 0.38); g.add(e); }
  return finish(g, 'GardenEel');
}
