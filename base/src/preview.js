// Stage 0：静止シーン（見た目の確認用）。
// URL パラメータ
//   ?shot=overview | muse | creature | crab | front | right | back | left | mobile
//   ?part=muse | shell  … 部品だけを無地の背景で大きく表示（部品ごとに作って見比べるため）
//        &az=<度>  … 部品を見る方位。0＝正面、90＝部品の右側面、180＝背面、270＝左側面
//        &el=<度>  … 見下ろす角度
//   ?ui=1     … 上下のUIを重ねる
//   ?still=1  … 1フレームだけ描いて止める（撮影用。window.__ready = true になる）。UIの自動非表示もしない
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildRoom, buildShell, bubbleColumn, ROOM } from './room.js';
import { createMuse } from './muse.js';
import * as Cr from './creatures.js';
import * as T from './textures.js';
import { setupAutoHideUI } from './ui.js';

const params = new URLSearchParams(location.search);
const PART = params.get('part');
const SHOT = PART ? null : (params.get('shot') || 'overview');
const STILL = params.get('still') === '1';
const SHOW_UI = !PART && (params.get('ui') === '1' || SHOT === 'mobile');
const ISO = ['front', 'right', 'back', 'left'].includes(SHOT);
const numParam = (k, d) => (params.has(k) && !isNaN(parseFloat(params.get(k))) ? parseFloat(params.get(k)) : d);

const BG = '#eef5f4';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);
const camera = new THREE.PerspectiveCamera(20, innerWidth / innerHeight, 1, 4000);

// ── 光
const hemi = new THREE.HemisphereLight('#e6f6f6', '#d9cbb0', 1.7); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff6e6', 2.3);
sun.position.set(70, 140, 95);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 130, bottom: -130, near: 10, far: 420 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.25;
scene.add(sun);
const fill = new THREE.DirectionalLight('#cfeff2', 0.5); fill.position.set(-40, 60, 120); scene.add(fill);

// ── カメラ配置
const deg = THREE.MathUtils.degToRad;
function place(target, azDeg, elDeg, dist) {
  const az = deg(azDeg), el = deg(elDeg);
  camera.position.set(
    target.x + dist * Math.sin(az) * Math.cos(el),
    target.y + dist * Math.sin(el),
    target.z + dist * Math.cos(az) * Math.cos(el));
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

// 部屋の角の点が、画面の指定範囲（NDC）にちょうど収まるように距離と注視点を調整する
function fitRoom(azDeg, elDeg, rect) {
  const { minX, maxX, minZ, maxZ, H, T: th } = ROOM;
  const pts = [];
  for (const x of [minX - th, maxX]) for (const z of [minZ - th, maxZ]) for (const y of [-th, H]) pts.push(new THREE.Vector3(x, y, z));
  const target = new THREE.Vector3(0, 12, 0);
  let dist = 500;
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  for (let it = 0; it < 40; it++) {
    place(target, azDeg, elDeg, dist);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of pts) {
      const v = p.clone().project(camera);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    const s = Math.max((x1 - x0) / (rect[1] - rect[0]), (y1 - y0) / (rect[3] - rect[2]));
    const halfH = Math.tan(deg(camera.fov / 2)) * dist, halfW = halfH * camera.aspect;
    camera.matrixWorld.extractBasis(right, up, new THREE.Vector3());
    target.addScaledVector(right, ((x0 + x1) / 2 - (rect[0] + rect[1]) / 2) * halfW * 0.8);
    target.addScaledVector(up, ((y0 + y1) / 2 - (rect[2] + rect[3]) / 2) * halfH * 0.8);
    dist *= 1 + (s - 1) * 0.8;
  }
  place(target, azDeg, elDeg, dist);
  return target;
}

// 正面以外でも明るさが揃うように、光をカメラ側に回す（az はワールドの方位）
function lightFrom(azWorld, { range = 130 } = {}) {
  sun.position.set(Math.sin(deg(azWorld + 35)) * 120, 140, Math.cos(deg(azWorld + 35)) * 120);
  fill.position.set(Math.sin(deg(azWorld - 60)) * 100, 50, Math.cos(deg(azWorld - 60)) * 100);
  Object.assign(sun.shadow.camera, { left: -range, right: range, top: range, bottom: -range });
  sun.shadow.camera.updateProjectionMatrix();
}

function softGround(r) {
  const blob = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshBasicMaterial({ map: T.radialTexture('rgba(40,60,50,0.22)', 'rgba(40,60,50,0)'), transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02; scene.add(blob);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(r * 6, r * 6), new THREE.ShadowMaterial({ opacity: 0.16 }));
  sh.rotation.x = -Math.PI / 2; sh.receiveShadow = true; scene.add(sh);
}

let target = new THREE.Vector3();
let room = null, muse = null, creatures = null, bubbles = null;

if (PART) {
  // ════ 部品ごとの表示 ════
  // az は「部品のどの面を見るか」：0＝正面、90＝部品の右側面（部品は +z を向いている前提なので、カメラは -x 側）
  const az = numParam('az', PART === 'shell' ? 42 : 0);
  const el = numParam('el', PART === 'shell' ? 32 : 6);
  const azWorld = -az;
  switch (PART) {
    case 'muse': {
      scene.background = new THREE.Color('#f4f4f1');
      muse = createMuse(); scene.add(muse);
      softGround(9);
      camera.fov = 22; camera.updateProjectionMatrix();
      target = new THREE.Vector3(0, 6.1, 0);
      // 全身（高さ12＋甲羅の張り出し）が縦に収まる距離
      const dist = numParam('dist', 8.4 / Math.tan(deg(camera.fov / 2)));
      place(target, azWorld, el, dist);
      lightFrom(azWorld, { range: 20 });
      break;
    }
    case 'shell': {
      scene.background = new THREE.Color('#f6f3ee');
      scene.add(buildShell());
      camera.fov = 20; camera.updateProjectionMatrix();
      target = fitRoom(az, el, [-0.9, 0.9, -0.8, 0.8]); // 部屋は方位をそのまま（既定 42°＝俯瞰と同じ）
      break;
    }
    default: {
      // まだ部品として切り出していないもの（bed / sofa / desk …）は空の背景だけ出して止める
      console.warn(`part=${PART} はまだありません（第1周は muse と shell のみ）`);
      scene.background = new THREE.Color('#f4f4f1');
      place(target, 0, 20, 100);
    }
  }
} else {
  // ════ 全体のシーン ════
  room = buildRoom(scene);

  muse = createMuse();
  muse.position.set(18, 0, 24);
  muse.rotation.y = 0.55;
  scene.add(muse);

  // ── 生き物（どれも Muse より小さい。部屋のあちこちを歩いている配置）
  creatures = new THREE.Group(); creatures.name = 'Creatures'; scene.add(creatures);
  const put = (obj, x, y, z, ry = 0, s = 1) => { obj.position.set(x, y, z); obj.rotation.y = ry; obj.scale.setScalar(s); creatures.add(obj); return obj; };

  const hermitA = put(Cr.hermitCrab(), 27, 0, 31, -1.9);                                     // Muse の足元で一緒に遊ぶ
  const hermitB = put(Cr.hermitCrab({ shell: '#f3dcc4', stripe: '#9fb7c0' }), -22, 0.2, 38, 0.7); // 砂場
  put(Cr.hermitCrab({ shell: '#e9b7b0', stripe: '#c27f78' }), -31, 0.2, 45, 2.2, 0.85);
  put(Cr.crab(), 52, 0, 8, 0.4, 0.85);                                                       // 食卓のそばを横歩き
  put(Cr.crab({ color: '#e98a4a' }), -44, 0, 20, -0.8, 0.7);                                  // 窓の光だまりのそば
  put(Cr.starfish(), 6, 0, -36, 0.3);
  put(Cr.starfish({ color: '#f2a65a' }), -46, 0, 8, 1.1, 0.8);
  put(Cr.starfish({ color: '#e88aa0' }), 36, 0, 44, 0.6, 0.75);
  const tankStar = Cr.starfish({ color: '#f07e5c' });
  tankStar.rotation.x = Math.PI / 2; tankStar.position.set(28, 33, -54.6); tankStar.scale.setScalar(0.7); creatures.add(tankStar);
  put(Cr.jellyfish(), -30, 26, 14, 0, 0.9);
  put(Cr.jellyfish({ color: '#d8e6fb', glow: '#d6e8ff' }), 38, 30, 18, 0, 0.75);
  put(Cr.jellyfish({ color: '#efe0fb', glow: '#eedcff' }), -2, 34, -30, 0, 0.8);
  put(Cr.seahorse(), -68, 9, 20, 0.6, 0.9);
  // 小魚の群れ
  const fishCols = [['#f6d36b', '#f0a64a'], ['#9fd3e6', '#5fa8c4'], ['#f6d36b', '#f0a64a'], ['#f4b7a0', '#e57f62'], ['#9fd3e6', '#5fa8c4'], ['#f6d36b', '#f0a64a']];
  fishCols.forEach(([b, f], i) => {
    put(Cr.smallFish({ body: b, fin: f }), 26 + (i % 3) * 5 + T.rr(-1, 1), 20 + Math.floor(i / 3) * 3.5 + T.rr(-1, 1), -18 + (i % 2) * 4, -1.35 + T.rr(-0.15, 0.15), 0.85);
  });
  // 水槽棚の中の小さな魚
  for (let i = 0; i < 3; i++) put(Cr.smallFish({ body: '#ff9a6b', fin: '#ffffff' }), 8 + i * 7, 29 + (i % 2) * 3, -56.5, Math.PI / 2 * (i % 2 ? 1 : -1), 0.5);
  // チンアナゴ
  [[54, 36, 5.2, 0.6], [57, 40, 4.4, -0.5], [61, 35, 5.6, 0.4], [63, 41, 4.0, 0.7], [59, 31, 3.6, -0.3]].forEach(([x, z, h, l], i) => {
    put(Cr.gardenEel(h, l), x, 0, z, -0.7 + i * 0.25);
  });
  // 泡
  bubbles = new THREE.Group(); scene.add(bubbles);
  bubbles.add(bubbleColumn(24, 24, -56.5, 8, 0.6, 14));
  bubbles.add(bubbleColumn(59, 3, 37, 6, 3, 22));
  bubbles.add(bubbleColumn(22, 13.5, 27, 4, 0.8, 9));

  // ── 4方向（無地背景）用
  if (ISO) {
    room.visible = false; creatures.visible = false; bubbles.visible = false;
    muse.position.set(0, 0, 0); muse.rotation.y = 0;
    softGround(14);
  }

  const museHead = () => muse.position.clone().add(new THREE.Vector3(0, muse.userData.headY, 0));
  switch (SHOT) {
    case 'overview':
      camera.fov = 20; camera.updateProjectionMatrix();
      target = fitRoom(42, 32, [-0.88, 0.88, -0.86, 0.86]);
      break;
    case 'mobile':
      camera.fov = 20; camera.updateProjectionMatrix();
      // 上下のUIの帯のあいだ（ショートカット列を足したぶん下の帯が高い）に部屋が収まる構図
      target = fitRoom(42, 32, [-0.94, 0.94, -0.5, 0.46]);
      break;
    case 'muse':
      camera.fov = 30; camera.updateProjectionMatrix();
      target = museHead().add(new THREE.Vector3(1.5, -3.4, 0));
      place(target, 58, 20, 52);
      break;
    case 'creature':
      camera.fov = 32; camera.updateProjectionMatrix();
      target = hermitB.position.clone().add(new THREE.Vector3(-3, 1.8, 2.5));
      place(target, 22, 26, 34);
      break;
    case 'crab':
      camera.fov = 32; camera.updateProjectionMatrix();
      target = new THREE.Vector3(56, 3.5, 20);
      place(target, 30, 22, 48);
      break;
    default: { // front / right / back / left
      camera.fov = 24; camera.updateProjectionMatrix();
      const az = { front: 0, left: 90, back: 180, right: 270 }[SHOT];
      target = new THREE.Vector3(0, 6.3, 0);
      place(target, az, 10, 52);
      scene.background = new THREE.Color('#f4f7f6');
      lightFrom(az);
    }
  }
}

// ── UI（上下のグループ。放置で隠れ、タップで戻る）
if (SHOW_UI) {
  document.body.classList.add('show-ui');
  setupAutoHideUI({ enabled: !STILL && params.get('autohide') !== '0' });
}

// ── 操作（確認用。本実装は Stage 5 で camera-controls に置き換える）
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(target);
controls.enableDamping = true;
controls.update();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ── ちょっとした動き（確認用。撮影時は止める）
const clock = new THREE.Clock();
function animate() {
  const t = clock.getElapsedTime();
  creatures?.children.forEach((c, i) => {
    if (c.name === 'Jellyfish') { c.position.y += Math.sin(t * 0.9 + i) * 0.01; c.children[0].scale.x = c.children[0].scale.z = 1 + Math.sin(t * 2.2 + i) * 0.05; }
  });
  bubbles?.traverse(b => {
    if (!b.isMesh) return;
    const [, y0, h] = b.userData.base;
    b.position.y += b.userData.speed * 0.016;
    if (b.position.y > y0 + h) b.position.y = y0;
  });
  if (muse && !PART) muse.userData.body.position.y = Math.sin(t * 2) * 0.08;
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

async function start() {
  if (document.fonts) await document.fonts.ready;
  renderer.render(scene, camera);
  if (STILL) {
    // 影マップが確実に入るように2回描く
    requestAnimationFrame(() => { renderer.render(scene, camera); window.__ready = true; });
  } else {
    animate();
  }
}
start();
