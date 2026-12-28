// Muse：プリミティブの組み立て。ボーンは使わず Group の入れ子で関節を作る。
// 基準は avatar-ref.webp（正面の立ち姿）。1単位＝参照画像の約100px、足の裏が y=0、頭のてっぺんが約14.4。
//   ・毛色は #93b06e 前後のふわふわ（シェル法の毛：法線方向に少しずつ膨らませた殻をノイズで抜く）
//   ・フードの縁取り（トーラス）は無し。顔のまわりは毛が自然に途切れるだけ
//   ・ほっぺはぼかしたピンク（透明グラデーションのデカール）
//   ・腕は長く太く、先は緑のミトン（手は顔色ではない）
//   ・脚は短い円柱
//   ・お腹の甲羅は前面いっぱいの盾形、縦1本・横2本の溝で6区画
//   ・背中の甲羅は胴より幅が広く、正面から見て両脇にはみ出す。茶緑の区画模様
// やらないこと：ヒレ、くちばし、流線型の甲羅、ウミガメの模様。
import * as THREE from 'three';
import { fuzzNoise, museCarapaceTexture, museMarginalTexture, musePlastronTextures, blushTexture } from './textures.js';

export const MUSE_COLORS = {
  fur: '#93b06e',      // 毛（参照画像の緑）
  face: '#f2e4c4',     // 顔（クリーム）
  plastron: '#efe2bf', // お腹の甲羅
  eye: '#111111',
  mouth: '#1a1714',
};

// 寸法（参照画像から割り出した値。単位は上の通り）
const D = {
  head: { c: [0, 10.95, 0.1], r: [3.4, 3.2, 3.1] },
  face: { c: [0, 0, 1.85], r: [2.75, 2.35, 1.35] },   // 頭のローカル。前面が毛の地肌よりわずかに出る
  torso: { c: [0, 5.6, 0], r: [4.0, 3.6, 3.2] },
  furT: 0.32,                                         // 毛の厚み
  shell: { c: [0, 6.1, -0.35], r: [4.85, 4.5, 3.85] }, // 背甲（背中側の半球）
  arm: { pivot: [3.35, 8.2, 0.25], len: 6.1, r: 0.98, out: 0.22 },
  leg: { x: 1.62, z: 0.15, r: 1.18, h: 3.6 },
};
export const MUSE_RAW_HEIGHT = D.head.c[1] + D.head.r[1] + D.furT;

const ell = (r, w = 48, h = 36) => new THREE.SphereGeometry(1, w, h).scale(r[0], r[1], r[2]);

// 法線方向に d だけ膨らませたジオメトリ（スケールはジオメトリに焼き込んでおくこと）
function inflate(geo, d) {
  const g = geo.clone();
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
  return g;
}

export function createMuse({ furLayers = 8 } = {}) {
  const root = new THREE.Group();
  root.name = 'Muse';
  const noise = fuzzNoise(256);

  const furMat = new THREE.MeshPhysicalMaterial({
    color: MUSE_COLORS.fur, roughness: 0.92, sheen: 1, sheenColor: new THREE.Color('#e8f6d2'),
    sheenRoughness: 0.55, bumpMap: noise, bumpScale: 0.5,
  });
  const faceMat = new THREE.MeshStandardMaterial({ color: MUSE_COLORS.face, roughness: 0.62 });
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: MUSE_COLORS.eye, roughness: 0.12, clearcoat: 1 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: MUSE_COLORS.mouth, roughness: 0.6 });

  // ── 毛の殻。clip を渡すと、その楕円（頭のローカル座標）の中は毛を描かない＝顔の上に毛がかぶらない
  const furSets = new Map();
  const furMaterials = (clip) => {
    const key = clip ? clip.join(',') : 'none';
    if (furSets.has(key)) return furSets.get(key);
    const mats = [];
    for (let i = 0; i < furLayers; i++) {
      const k = (i + 1) / furLayers;
      const m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(MUSE_COLORS.fur).offsetHSL(0, -0.02 * k, 0.05 * k), // 毛先ほど少し明るく
        roughness: 1, alphaMap: noise, alphaTest: 0.28 + 0.6 * k,
      });
      if (clip) {
        const [cx, cy, rx, ry, zMin] = clip.map(v => v.toFixed(3));
        m.onBeforeCompile = sh => {
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vFurPos;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFurPos = position;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vFurPos;')
            .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
              { vec2 q = vec2((vFurPos.x - ${cx}) / ${rx}, (vFurPos.y - ${cy}) / ${ry});
                if (vFurPos.z > ${zMin} && dot(q, q) < 1.0) discard; }`);
        };
        m.customProgramCacheKey = () => 'furclip:' + key;
      }
      mats.push(m);
    }
    furSets.set(key, mats);
    return mats;
  };
  // mesh（スケール1・ジオメトリに形を焼き込み済み）に毛の殻を重ねる
  const addFur = (mesh, { thick = D.furT, clip = null } = {}) => {
    furMaterials(clip).forEach((mat, i) => {
      const s = new THREE.Mesh(inflate(mesh.geometry, thick * (i + 1) / furLayers), mat);
      s.position.copy(mesh.position); s.quaternion.copy(mesh.quaternion);
      s.userData.fur = true;
      mesh.parent.add(s);
    });
  };
  const furry = (geo, parent, pos, opts) => {
    const m = new THREE.Mesh(geo, furMat);
    if (pos) m.position.set(...pos);
    parent.add(m); addFur(m, opts);
    return m;
  };

  // ── 体（足の裏が y=0）
  const body = new THREE.Group(); root.add(body);

  // 脚：短い円柱（下のふちだけ少し丸める）
  const legProfile = [
    [0, 0], [D.leg.r - 0.22, 0], [D.leg.r - 0.07, 0.06], [D.leg.r, 0.22], [D.leg.r, D.leg.h],
    [D.leg.r - 0.3, D.leg.h + 0.3], [0, D.leg.h + 0.35],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const legGeo = new THREE.LatheGeometry(legProfile, 40);
  const legs = [];
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(sx * D.leg.x, 0, D.leg.z);
    body.add(leg);
    furry(legGeo, leg, [0, 0.08, 0], { thick: 0.26 });
    legs.push(leg);
  }

  // 胴（ずんぐり）
  const torso = furry(ell(D.torso.r), body, D.torso.c);

  // 背中の甲羅：胴より幅広の半球（背中側）＋ふちの縁甲板チューブ
  {
    const [sx, sy, sz] = D.shell.r;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 40, Math.PI, Math.PI).scale(sx, sy, sz),
      new THREE.MeshStandardMaterial({ map: museCarapaceTexture(), roughness: 0.55, side: THREE.DoubleSide }));
    dome.position.set(...D.shell.c);
    body.add(dome);
    const pts = [];
    for (let i = 0; i < 96; i++) {
      const a = i / 96 * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * sx, Math.sin(a) * sy, 0));
    }
    const rim = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 192, 0.42, 14, true),
      new THREE.MeshStandardMaterial({ map: museMarginalTexture(30), roughness: 0.5 }));
    rim.position.set(...D.shell.c);
    rim.scale.z = 1.6; // ふちに少し奥行き（前から見たときの厚み）
    body.add(rim);
  }

  // お腹の甲羅：胴を少し膨らませた楕円体の前面だけを切り出したパネル（盾形はアルファで抜く）
  {
    const { map, bump } = musePlastronTextures();
    const [rx, ry, rz] = D.torso.r;
    const R = [rx + 0.3, ry + 0.3, rz + 0.62];
    const yTop = 8.15 - D.torso.c[1], yBot = 3.0 - D.torso.c[1];
    const th0 = Math.acos(yTop / R[1]), th1 = Math.acos(yBot / R[1]);
    const half = Math.asin(Math.min(0.99, 3.75 / R[0]));
    const geo = new THREE.SphereGeometry(1, 48, 40, Math.PI / 2 - half, half * 2, th0, th1 - th0).scale(...R);
    const plastron = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map, bumpMap: bump, bumpScale: 1.2, roughness: 0.55, alphaTest: 0.5, side: THREE.DoubleSide,
    }));
    plastron.position.set(...D.torso.c);
    body.add(plastron);
  }

  // 腕：肩から長く太く下がり、先は緑のミトン（親指のふくらみ付き）
  const arms = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(sx * D.arm.pivot[0], D.arm.pivot[1], D.arm.pivot[2]);
    arm.rotation.z = sx * D.arm.out;
    body.add(arm);
    const L = D.arm.len, r = D.arm.r;
    furry(new THREE.CapsuleGeometry(r, L - 2 * r - 0.4, 10, 24), arm, [0, -L / 2 + 0.6, 0]);
    const mitten = furry(ell([1.08, 1.22, 1.0], 32, 24), arm, [0, -L + 1.25, 0.05]);
    const thumb = furry(ell([0.42, 0.55, 0.42], 20, 16), arm, [-sx * 0.78, -L + 1.75, 0.45], { thick: 0.22 });
    thumb.rotation.z = -sx * 0.35;
    arms.push(arm);
    arm.userData.mitten = mitten;
  }

  // ── 頭（フード）：縁取りは無し。顔は楕円体で、まわりの毛は shader で抜く
  const head = new THREE.Group(); head.position.set(...D.head.c); body.add(head);
  const fr = D.face.r, fc = D.face.c;
  // 毛を抜く範囲：顔の見えている範囲よりわずかに小さく（毛が顔のふちに少しかかる）
  furry(ell(D.head.r, 64, 48), head, null, { clip: [0, fc[1], fr[0] - 0.12, fr[1] - 0.32, 0.6] });

  const faceC = new THREE.Vector3(...fc), faceR = new THREE.Vector3(...fr);
  const face = new THREE.Mesh(ell(fr, 64, 48), faceMat); face.position.copy(faceC); head.add(face);

  // 顔の表面上の点と法線（顔のパーツを貼りつけるため）
  const onFace = (x, y) => {
    const nx = x / faceR.x, ny = y / faceR.y;
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const p = new THREE.Vector3(faceC.x + x, faceC.y + y, faceC.z + nz * faceR.z);
    const n = new THREE.Vector3(nx / faceR.x, ny / faceR.y, nz / faceR.z).normalize();
    return { p, n };
  };
  const stick = (mesh, x, y, lift = 0.02) => {
    const { p, n } = onFace(x, y);
    mesh.position.copy(p).addScaledVector(n, lift);
    mesh.lookAt(mesh.position.clone().add(n)); // 親に付ける前なのでローカル座標で向きが決まる
    head.add(mesh);
    return mesh;
  };

  // 目：黒いつやのある粒＋小さなハイライト
  const eyes = [];
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(ell([0.3, 0.33, 0.17], 24, 18), eyeMat);
    stick(e, sx * 1.4, 0.25, 0.0);
    const hl = new THREE.Mesh(ell([0.075, 0.075, 0.03], 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    hl.position.set(0.09, 0.12, 0.16); e.add(hl);
    eyes.push(e);
  }
  // ほっぺ：ぼかしたピンク（輪郭なし）
  const blush = blushTexture();
  for (const sx of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.5), new THREE.MeshBasicMaterial({
      map: blush, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }));
    stick(c, sx * 1.85, -0.55, 0.06);
  }
  // 口：細い弧のにっこり（弧の一番下が貼りつけ位置）
  {
    const arc = 1.7, rr = 0.46;
    const g = new THREE.TorusGeometry(rr, 0.042, 8, 28, arc);
    g.rotateZ(-Math.PI / 2 - arc / 2); g.translate(0, rr, 0);
    stick(new THREE.Mesh(g, mouthMat), 0, -0.4, 0.01);
  }

  root.traverse(o => {
    if (!o.isMesh) return;
    if (o.userData.fur || o.material.transparent) { o.castShadow = false; o.receiveShadow = false; }
    else { o.castShadow = true; o.receiveShadow = true; }
  });
  const S = 12 / MUSE_RAW_HEIGHT; // 全身で約12（部屋 160×120 に対して小さめ）
  root.scale.setScalar(S);
  root.userData = { body, head, torso, arms, legs, eyes, height: 12, headY: D.head.c[1] * S };
  return root;
}
