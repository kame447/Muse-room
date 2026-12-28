// 海をイメージした広い部屋：壁2面（奥の左＝x=-80、奥の右＝z=-60）＋床1枚のカットアウェイ型ジオラマ。
// 単位は cm 相当。部屋 幅160 × 奥行120 × 壁の高さ56。Muse は身長12。
import * as THREE from 'three';
import * as T from './textures.js';

export const ROOM = { minX: -80, maxX: 80, minZ: -60, maxZ: 60, H: 56, T: 4 };

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
const cyl = (rt, rb, h, mat, seg = 32) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
const sph = (r, mat, s = [1, 1, 1]) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), mat); m.scale.set(...s); return m; };
function at(m, x, y, z) { m.position.set(x, y, z); return m; }

const C = {
  wood: '#8b6a4b', woodDark: '#6e5139', drift: '#cdbb9d', driftDark: '#a89474',
  shell: '#f3e2d6', coral: '#ec8f7b', kelp: '#6f8f4f', kelpDark: '#4f6e3a', brass: '#b99a5f',
  linen: '#efe7d8', seaweed: '#7c9a6a', pot: '#e9e2d4',
};

// ── 部品2：部屋の躯体（床・壁2面・接地影だけ）。家具や光の演出は含めない。
//   壁：深い青（#2f62a0 前後）＋下端に砂色の帯。断面と外側はクリーム色。
//   床：明るい木の板張り。手前の2辺（+z の辺と +x の辺）に白砂、境目は波形。コースティクスは無し。
export function buildShell() {
  const shell = new THREE.Group(); shell.name = 'RoomShell';
  const { minX, maxX, minZ, maxZ, H, T: th } = ROOM;
  const W = maxX - minX, D = maxZ - minZ;

  // 接地影
  const shadowBlob = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.9, D * 1.9),
    new THREE.MeshBasicMaterial({ map: T.radialTexture('rgba(60,70,80,0.26)', 'rgba(60,70,80,0)'), transparent: true, depthWrite: false }));
  shadowBlob.rotation.x = -Math.PI / 2; shadowBlob.position.set(-6, -th - 0.3, -6); shell.add(shadowBlob);

  // 床（厚み＝断面を見せる）。テクスチャは床の上面全体（壁の厚みぶんを含む）に1枚で貼る
  const FW = W + th, FD = D + th;
  const sandFront = x => 15 + 4.5 * Math.sin(x * 0.075 + 0.6) + 2.2 * Math.sin(x * 0.19 + 2.1) + Math.max(0, (40 - x) * 0.08);
  const sandRight = z => {
    const zz = z - th + minZ;                    // 部屋の z 座標に戻す
    const taper = Math.min(1, Math.max(0, (zz + 34) / 26));
    return taper * (13 + 3.5 * Math.sin(zz * 0.09 + 1.2) + 1.8 * Math.sin(zz * 0.23));
  };
  const floorTex = T.woodSandFloorTexture(FW, FD, { sandFront, sandRight });
  const floorMat = std('#ffffff', { map: floorTex, roughness: 0.78 });
  const sideMat = std('#efe6d4', { roughness: 0.9 });
  const floor = box(FW, th, FD, [sideMat, sideMat, floorMat, sideMat, sideMat, sideMat]);
  at(floor, (minX + maxX) / 2 - th / 2, -th / 2, (minZ + maxZ) / 2 - th / 2);
  floor.receiveShadow = true; shell.add(floor);

  // 壁：内側の面だけ青、断面（上端・手前の端）と外側はクリーム
  const cutMat = std('#f1e9da', { roughness: 0.9 });
  const backMat = std('#ffffff', { map: T.seaWallTexture(W + th, H + th, { floorU: th, seed: 7301 }), roughness: 0.92 });
  const leftMat = std('#ffffff', { map: T.seaWallTexture(D, H + th, { floorU: th, seed: 7302 }), roughness: 0.92 });
  const backWall = box(W + th, H + th, th, [cutMat, cutMat, cutMat, cutMat, backMat, cutMat]);
  at(backWall, (minX + maxX) / 2 - th / 2, (H - th) / 2, minZ - th / 2);
  const leftWall = box(th, H + th, D, [leftMat, cutMat, cutMat, cutMat, cutMat, cutMat]);
  at(leftWall, minX - th / 2, (H - th) / 2, (minZ + maxZ) / 2);
  for (const w of [backWall, leftWall]) { w.receiveShadow = true; w.castShadow = true; shell.add(w); }

  return shell;
}

export function buildRoom(scene) {
  const room = new THREE.Group(); room.name = 'Room';
  const { minX, maxX, minZ, maxZ, H } = ROOM;

  // ── 躯体（床・壁）
  const shell = buildShell(); room.add(shell);
  room.userData.shell = shell;
  room.userData.caustics = []; // コースティクスは廃止（第1周）

  // ── 丸窓（奥の左の壁）＋ 光の筋 ＋ 床の光だまり（日なたぼっこの場所）
  const porthole = (x, y, z, r, rotY) => {
    const g = new THREE.Group();
    const view = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshBasicMaterial({ map: T.oceanViewTexture() }));
    const frame = new THREE.Mesh(new THREE.TorusGeometry(r + 0.6, 1.1, 16, 48), std(C.brass, { metalness: 0.6, roughness: 0.35 }));
    frame.position.z = 0.4;
    const glass = new THREE.Mesh(new THREE.CircleGeometry(r, 48),
      new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0, clearcoat: 1 }));
    glass.position.z = 0.25;
    g.add(view, frame, glass);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      const b = sph(0.35, std(C.brass, { metalness: 0.6, roughness: 0.3 }));
      b.position.set(Math.cos(a) * (r + 0.6), Math.sin(a) * (r + 0.6), 1.3); g.add(b);
    }
    g.position.set(x, y, z); g.rotation.y = rotY;
    frame.castShadow = true;
    return g;
  };
  room.add(porthole(minX + 0.1, 32, -6, 9, Math.PI / 2));
  room.add(porthole(-6, 36, minZ + 0.1, 5.5, 0));

  const beamMat = new THREE.MeshBasicMaterial({ map: T.radialTexture('rgba(255,250,225,0.5)', 'rgba(255,250,225,0)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const sunPatch = new THREE.Mesh(new THREE.PlaneGeometry(40, 26), beamMat);
  sunPatch.rotation.x = -Math.PI / 2; at(sunPatch, -56, 0.12, -2); room.add(sunPatch);
  for (let i = 0; i < 4; i++) {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(5 + i, 46),
      new THREE.MeshBasicMaterial({ color: '#fffbe8', transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    shaft.position.set(-68 + i * 2, 18, -10 + i * 3.5);
    shaft.rotation.set(0, Math.PI / 2, 0.75);
    room.add(shaft);
  }

  // ── 寝る場所：大きな二枚貝のベッド（奥の左の角）
  {
    const g = new THREE.Group();
    const ribs = T.shellRibTexture();
    const shellMat = std('#ffffff', { map: ribs, roughness: 0.6, side: THREE.DoubleSide });
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), shellMat);
    bottom.scale.set(17, 6, 13); bottom.position.y = 6;
    const lid = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), shellMat);
    lid.scale.set(17, 7, 13); lid.rotation.x = -1.25; lid.position.set(0, 13.5, -13);
    const futon = sph(1, std(C.seaweed, { roughness: 1 }), [13, 1.6, 9.5]); futon.position.set(0, 6.2, 1);
    const pillow = sph(3.4, std('#f7efe1', { roughness: 1 }), [1.3, 0.55, 0.8]); pillow.position.set(0, 7.4, -7);
    const pearl = sph(1.8, new THREE.MeshPhysicalMaterial({ color: '#fdf6f0', roughness: 0.15, sheen: 1, sheenColor: '#ffd9ef', emissive: '#fff1e2', emissiveIntensity: 0.35 }));
    pearl.position.set(15, 1.8, 6);
    g.add(bottom, lid, futon, pillow, pearl);
    g.position.set(-56, 0, -36); g.rotation.y = 0.25;
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    room.add(g);
  }

  // ── 仕事机：流木の机＋ホタテのノートPC（左の壁ぞい・手前）
  {
    const g = new THREE.Group();
    const top = box(26, 1.4, 11, std(C.drift, { roughness: 0.9 })); top.position.y = 10;
    g.add(top);
    for (const [x, z, r] of [[-11, -4, 0.15], [11, -4, -0.12], [-11, 4, -0.1], [11, 4, 0.14]]) {
      const leg = cyl(0.7, 1.0, 10, std(C.driftDark)); leg.position.set(x, 5, z); leg.rotation.z = r; g.add(leg);
    }
    // ホタテPC
    const pc = new THREE.Group();
    const scallop = new THREE.Mesh(new THREE.CircleGeometry(3.4, 24, 0, Math.PI), std('#f1d8c4', { side: THREE.DoubleSide, roughness: 0.6 }));
    const base = scallop.clone(); base.rotation.x = -Math.PI / 2; base.position.y = 0.1;
    const lid = scallop.clone(); lid.rotation.x = -0.25; lid.position.set(0, 0, -0.1);
    const screen = new THREE.Mesh(new THREE.CircleGeometry(2.7, 24, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#bff2f0' }));
    screen.position.set(0, 0.25, 0.08); lid.add(screen);
    pc.add(base, lid); pc.position.set(0, 10.8, 0.5); pc.scale.setScalar(1.1); g.add(pc);
    // 小物：巻貝のペン立て、ヒトデの付箋
    const cup = cyl(0.9, 1.2, 2.4, std('#eac9a8')); cup.position.set(8, 11.9, -2); g.add(cup);
    // 椅子（ホタテの背もたれ）
    const chair = new THREE.Group();
    const seat = cyl(3.2, 3.2, 1, std(C.wood)); seat.position.y = 6;
    const post = cyl(0.5, 0.5, 6, std(C.woodDark)); post.position.y = 3;
    const back = new THREE.Mesh(new THREE.CircleGeometry(4, 20, 0, Math.PI), std('#f0d4c0', { side: THREE.DoubleSide }));
    back.position.set(0, 6.5, 2.8);
    chair.add(seat, post, back); chair.position.set(0, 0, 9);
    g.add(chair);
    g.position.set(-64, 0, 34); g.rotation.y = Math.PI / 2;
    room.add(g);
    // 机の上の壁：貝殻の額
    const frame = box(14, 10, 0.8, std(C.wood)); frame.position.set(minX + 0.5, 30, 34); frame.rotation.y = Math.PI / 2;
    const art = new THREE.Mesh(new THREE.PlaneGeometry(12, 8), new THREE.MeshBasicMaterial({ map: T.shellRibTexture('#e8f1ee', '#bcd6d3') }));
    art.position.set(minX + 0.95, 30, 34); art.rotation.y = Math.PI / 2;
    room.add(frame, art);
  }

  // ── レコード：沈没船の木箱＋巻貝の蓄音機（奥の右の壁ぞい、左寄り）
  {
    const g = new THREE.Group();
    const crate = box(18, 9, 9, std(C.wood, { roughness: 0.75 })); crate.position.y = 4.5; g.add(crate);
    for (const y of [2, 5, 8]) { const s = box(18.2, 0.4, 9.2, std(C.woodDark)); s.position.y = y; g.add(s); }
    const turntable = cyl(3, 3, 0.6, std('#2d2a28')); turntable.position.set(-3, 9.3, 0); g.add(turntable);
    const horn = new THREE.Mesh(new THREE.LatheGeometry(
      [...Array(12)].map((_, i) => new THREE.Vector2(0.3 + Math.pow(i / 11, 2.2) * 3.4, i * 0.6)), 32),
      std('#f2c9a0', { side: THREE.DoubleSide, roughness: 0.5 }));
    horn.position.set(4, 9.2, 0); horn.rotation.z = -0.7; g.add(horn);
    g.position.set(-22, 0, minZ + 5.5);
    room.add(g);
    // フジツボ時計
    const clock = new THREE.Group();
    const face = cyl(4.2, 4.2, 0.8, std('#f7f3ea')); face.rotation.x = Math.PI / 2; clock.add(face);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      const b = cyl(0.25, 0.7, 1.0, std('#d8cfbf')); b.rotation.x = Math.PI / 2;
      b.position.set(Math.cos(a) * 3.4, Math.sin(a) * 3.4, 0.6); clock.add(b);
    }
    const hh = box(0.3, 2.2, 0.2, std('#3c3a36')); hh.position.set(0.5, 0.8, 0.6); hh.rotation.z = -0.6;
    const mh = box(0.25, 3.0, 0.2, std('#3c3a36')); mh.position.set(-0.3, 1.3, 0.65); mh.rotation.z = 0.25;
    clock.add(hh, mh);
    clock.position.set(-30, 32, minZ + 0.9); room.add(clock);
  }

  // ── 壁埋め込みの水槽棚（奥の右の壁の中央）
  {
    const g = new THREE.Group();
    const frameMat = std(C.wood);
    const fw = 26, fh = 15;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), new THREE.MeshBasicMaterial({ map: T.oceanViewTexture() }));
    back.position.z = 0.7; g.add(back);
    for (const [w, h, x, y] of [[fw + 2, 1.4, 0, fh / 2], [fw + 2, 1.4, 0, -fh / 2], [1.4, fh, -fw / 2, 0], [1.4, fh, fw / 2, 0]]) {
      const b = box(w, h, 5, frameMat); b.position.set(x, y, 2.5); b.castShadow = true; g.add(b);
    }
    const sand = box(fw, 2, 4, std('#e6d6b4')); sand.position.set(0, -fh / 2 + 1.6, 2.4); g.add(sand);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), new THREE.MeshPhysicalMaterial({ color: '#e8fbff', transparent: true, opacity: 0.14, roughness: 0.05, clearcoat: 1 }));
    glass.position.z = 4.9; g.add(glass);
    g.position.set(16, 30, minZ);
    room.add(g);
    room.userData.tankShelf = g;
  }

  // ── キッチン（奥の右の壁ぞい、右寄り）
  {
    const g = new THREE.Group();
    const cab = box(42, 13, 10, std(C.wood, { roughness: 0.7 })); cab.position.y = 6.5; g.add(cab);
    const counter = box(43, 1.2, 11, std('#f3efe6', { roughness: 0.4 })); counter.position.y = 13.6; g.add(counter);
    for (const x of [-14, 0, 14]) {
      const door = box(13, 10.5, 0.3, std('#7a5c41')); door.position.set(x, 6.5, 5.1); g.add(door);
      const knob = sph(0.45, std(C.brass, { metalness: 0.6, roughness: 0.3 })); knob.position.set(x + 4.6, 9, 5.4); g.add(knob);
    }
    // 貝殻のシンク
    const sink = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), std('#f4e4d8', { side: THREE.DoubleSide, roughness: 0.4 }));
    sink.scale.set(5, 2.2, 3.4); sink.position.set(-9, 14.4, 0.5); g.add(sink);
    const tap = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.3, 8, 16, Math.PI), std(C.brass, { metalness: 0.7, roughness: 0.3 }));
    tap.position.set(-9, 15.2, -3.2); tap.rotation.y = Math.PI / 2; g.add(tap);
    // コンロとやかん
    const stove = box(9, 0.6, 6, std('#3a3836')); stove.position.set(9, 14.4, 0); g.add(stove);
    const kettle = sph(1.9, std('#e2efe9', { roughness: 0.35 }), [1, 0.85, 1]); kettle.position.set(9, 16.3, 0); g.add(kettle);
    // 吊り棚と瓶
    const shelf = box(30, 0.8, 4.5, std(C.wood)); shelf.position.set(2, 30, -2.6); g.add(shelf);
    const jarCols = ['#cfe6e2', '#f2d9b8', '#d9e7c4', '#f0cfc6', '#e6e1f2'];
    for (let i = 0; i < 6; i++) {
      const j = cyl(1.2, 1.2, T.rr(2.6, 4.2), new THREE.MeshPhysicalMaterial({ color: jarCols[i % 5], roughness: 0.2, transparent: true, opacity: 0.85 }));
      j.position.set(-10 + i * 4.6, 30.4 + j.geometry.parameters.height / 2, -2.6); g.add(j);
    }
    g.position.set(52, 0, minZ + 5);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    room.add(g);
  }

  // ── 食卓：丸テーブル＋ホタテ皿＋貝のスツール
  {
    const g = new THREE.Group();
    const top = cyl(9, 9, 1.2, std(C.drift, { roughness: 0.7 }), 48); top.position.y = 10; g.add(top);
    const ped = cyl(1.2, 1.8, 10, std(C.driftDark)); ped.position.y = 5; g.add(ped);
    const foot = cyl(4.5, 5, 0.8, std(C.driftDark)); foot.position.y = 0.4; g.add(foot);
    for (const [x, z] of [[-3.5, 2], [3.5, -2]]) {
      const plate = new THREE.Mesh(new THREE.CircleGeometry(2.6, 20), std('#f6e7dc', { side: THREE.DoubleSide }));
      plate.rotation.x = -Math.PI / 2; plate.position.set(x, 10.65, z); g.add(plate);
      for (let i = 0; i < 3; i++) {
        const dango = sph(0.75, std('#7fa566', { roughness: 0.9 })); dango.position.set(x + (i - 1) * 1.1, 11.3, z + (i % 2) * 0.5); g.add(dango);
      }
    }
    for (const a of [0.6, 2.9, 4.6]) {
      const stool = new THREE.Group();
      const s = cyl(2.6, 2.2, 1.2, std('#eccab6'));
      s.position.y = 6.5; stool.add(s);
      const l = cyl(0.5, 0.7, 6, std(C.driftDark)); l.position.y = 3; stool.add(l);
      stool.position.set(Math.cos(a) * 12, 0, Math.sin(a) * 12); g.add(stool);
    }
    g.position.set(46, 0, -14);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    room.add(g);
  }

  // ── くつろぐ場所：サンゴ岩のソファ＋丸いラグ＋クラゲのランプ
  {
    const rug = new THREE.Mesh(new THREE.CircleGeometry(17, 64), std('#ffffff', { map: T.rugTexture(), roughness: 1 }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(-10, 0.1, 4); rug.receiveShadow = true; room.add(rug);

    const g = new THREE.Group();
    const rockMat = std('#e9c2b2', { roughness: 0.95, flatShading: true });
    const seatGeo = new THREE.IcosahedronGeometry(1, 3);
    const pos = seatGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i);
      v.multiplyScalar(1 + (T.rand() - 0.5) * 0.08);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    seatGeo.computeVertexNormals();
    const base = new THREE.Mesh(seatGeo, rockMat); base.scale.set(14, 4.2, 6); base.position.y = 3.6; g.add(base);
    const back = new THREE.Mesh(seatGeo, rockMat); back.scale.set(14, 7, 3); back.position.set(0, 7, -4.5); g.add(back);
    for (const sx of [-1, 1]) { const arm = new THREE.Mesh(seatGeo, rockMat); arm.scale.set(3, 4.5, 5.5); arm.position.set(sx * 12.5, 5.5, 0); g.add(arm); }
    for (const x of [-5.5, 5.5]) {
      const cushion = new THREE.Mesh(new THREE.CapsuleGeometry(2.6, 5, 8, 16), std(C.seaweed, { roughness: 1 }));
      cushion.rotation.z = Math.PI / 2; cushion.scale.set(1, 1, 0.75); cushion.position.set(x, 7.9, 0.5); g.add(cushion);
    }
    // 枝サンゴの飾り
    g.position.set(-10, 0, -10);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    room.add(g);

    // クラゲのランプ
    const lamp = new THREE.Group();
    const pole = cyl(0.35, 0.35, 22, std('#cbbfa8', { metalness: 0.3 })); pole.position.y = 11; lamp.add(pole);
    const foot = cyl(3, 3.2, 0.7, std('#cbbfa8')); foot.position.y = 0.35; lamp.add(foot);
    const bell = new THREE.Mesh(new THREE.SphereGeometry(4.2, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#fff4e6', emissive: '#ffe7c4', emissiveIntensity: 0.9, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
    bell.scale.y = 0.8; bell.position.y = 22; lamp.add(bell);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2;
      const curve = new THREE.CatmullRomCurve3([0, 1, 2, 3].map(k => new THREE.Vector3(Math.cos(a) * (3 - k * 0.3) + Math.sin(k + i) * 0.4, 22 - k * 2.2, Math.sin(a) * (3 - k * 0.3))));
      const t = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.12, 6), new THREE.MeshBasicMaterial({ color: '#ffe9cf', transparent: true, opacity: 0.8 }));
      lamp.add(t);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radialTexture('rgba(255,235,200,0.55)', 'rgba(255,235,200,0)'), blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(22, 22, 1); glow.position.y = 21; lamp.add(glow);
    const light = new THREE.PointLight('#ffdcae', 140, 45, 1.6); light.position.y = 19.5; lamp.add(light);
    lamp.position.set(12, 0, -14);
    room.add(lamp);
  }

  // ── 植物：鉢植えのケルプと枝サンゴ
  const kelpPot = (x, z, h = 26, n = 6) => {
    const g = new THREE.Group();
    const pot = cyl(3.4, 2.6, 5, std(C.pot)); pot.position.y = 2.5; pot.castShadow = true; g.add(pot);
    for (let i = 0; i < n; i++) {
      const hh = h * T.rr(0.65, 1);
      const geo = new THREE.PlaneGeometry(1.6, hh, 1, 16);
      const p = geo.attributes.position;
      const ph = T.rr(0, 6);
      for (let k = 0; k < p.count; k++) {
        const y = p.getY(k) + hh / 2;
        p.setX(k, p.getX(k) * (1 - y / hh * 0.5) + Math.sin(y * 0.25 + ph) * 1.2);
        p.setZ(k, Math.cos(y * 0.2 + ph) * 0.8);
        p.setY(k, y);
      }
      geo.computeVertexNormals();
      const leaf = new THREE.Mesh(geo, std(i % 2 ? C.kelp : C.kelpDark, { side: THREE.DoubleSide, roughness: 0.7 }));
      leaf.position.set(T.rr(-1.2, 1.2), 4.5, T.rr(-1.2, 1.2)); leaf.rotation.y = T.rr(0, Math.PI);
      leaf.castShadow = true; g.add(leaf);
    }
    g.position.set(x, 0, z); room.add(g); return g;
  };
  kelpPot(-74, 14);
  kelpPot(-38, -54, 22, 5);
  kelpPot(76, -30, 20, 5);

  const coralBranch = (x, z, col) => {
    const g = new THREE.Group();
    const mat = std(col, { roughness: 0.8 });
    const grow = (p, dir, len, r, d) => {
      const end = p.clone().addScaledVector(dir, len);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r, len, 8), mat);
      c.position.copy(p).lerp(end, 0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); g.add(c);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(r * 0.75, 8, 6), mat); tip.position.copy(end); g.add(tip);
      if (d > 0) for (let i = 0; i < 2; i++) {
        const nd = dir.clone().add(new THREE.Vector3(T.rr(-0.7, 0.7), T.rr(0.1, 0.4), T.rr(-0.7, 0.7))).normalize();
        grow(end, nd, len * 0.72, r * 0.7, d - 1);
      }
    };
    grow(new THREE.Vector3(0, 3, 0), new THREE.Vector3(0, 1, 0), 4, 0.8, 3);
    const pot = cyl(2.8, 2.2, 3.5, std(C.pot)); pot.position.y = 1.75; g.add(pot);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    g.position.set(x, 0, z); room.add(g);
  };
  coralBranch(74, 6, C.coral);
  coralBranch(-74, -24, '#f2b48c');

  // ── 砂だまり（ヤドカリの砂場、チンアナゴの砂だまり）
  const sandPatch = (x, z, r) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 48), std('#ffffff', { map: T.sandTexture(), transparent: true, roughness: 1, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.15, z); m.receiveShadow = true; room.add(m);
    for (let i = 0; i < 6; i++) {
      const a = T.rand() * Math.PI * 2, rr2 = T.rr(0.3, 0.8) * r;
      const pebble = sph(T.rr(0.5, 1.1), std(['#d9cdb8', '#c9d7d3', '#efe6d6'][i % 3]), [1, 0.55, 0.8]);
      pebble.position.set(x + Math.cos(a) * rr2, 0.3, z + Math.sin(a) * rr2); room.add(pebble);
    }
  };
  sandPatch(-24, 40, 12);
  sandPatch(58, 38, 12);

  // ── 浮遊微粒子（マリンスノー）
  {
    const n = 420, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = T.rr(minX + 2, maxX); arr[i * 3 + 1] = T.rr(1, H + 6); arr[i * 3 + 2] = T.rr(minZ + 2, maxZ);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.45, color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false,
      map: T.radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)'),
    }));
    room.add(pts); room.userData.snow = pts;
  }

  room.traverse(o => { if (o.isMesh && o.castShadow === false && o.material && !o.material.transparent) o.receiveShadow = true; });
  scene.add(room);
  return room;
}

// 泡の列（水槽のエアストーン、チンアナゴの砂だまり など）
export function bubbleColumn(x, y0, z, n = 10, spread = 1.2, height = 26) {
  const g = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, roughness: 0.05, clearcoat: 1, depthWrite: false });
  for (let i = 0; i < n; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(T.rr(0.25, 0.7), 12, 8), mat);
    b.position.set(x + T.rr(-spread, spread), y0 + (i / n) * height, z + T.rr(-spread, spread));
    b.userData.speed = T.rr(3, 6); b.userData.base = [b.position.x, y0, height];
    g.add(b);
  }
  return g;
}
