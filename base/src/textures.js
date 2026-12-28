// 手続き生成のテクスチャ（外部画像なしで完結させるため、すべて canvas で描く）
import * as THREE from 'three';

let _seed = 20261225;
export function rand() {
  _seed = (_seed * 16807) % 2147483647;
  return (_seed - 1) / 2147483646;
}
export const rr = (a, b) => a + (b - a) * rand();

function cv(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}
function toTex(c, { repeat, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  return t;
}

// 白っぽい流木風フローリング
export function floorTexture() {
  const [c, g] = cv(1024);
  const rows = 8, h = 1024 / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rr(0, 400);
    while (x < 1024) {
      const w = rr(300, 560);
      const l = rr(86, 92), hue = rr(34, 40);
      g.fillStyle = `hsl(${hue},${rr(22, 32)}%,${l}%)`;
      g.fillRect(x, r * h, w, h);
      // 木目
      for (let i = 0; i < 14; i++) {
        g.strokeStyle = `hsla(${hue},30%,${rr(70, 82)}%,${rr(0.08, 0.22)})`;
        g.lineWidth = rr(0.6, 2);
        const y = r * h + rr(4, h - 4);
        g.beginPath(); g.moveTo(x, y);
        g.bezierCurveTo(x + w * 0.3, y + rr(-6, 6), x + w * 0.6, y + rr(-6, 6), x + w, y + rr(-4, 4));
        g.stroke();
      }
      g.fillStyle = 'rgba(120,100,80,0.35)';
      g.fillRect(x, r * h, 2, h);
      x += w;
    }
    g.fillStyle = 'rgba(120,100,80,0.28)';
    g.fillRect(0, r * h, 1024, 2);
  }
  return toTex(c, { repeat: [1.4, 1.4] });
}

// 淡い水色の漆喰
export function plasterTexture() {
  const [c, g] = cv(512);
  g.fillStyle = '#e4efee'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '150,180,180'},${rr(0.03, 0.09)})`;
    const s = rr(1, 4);
    g.fillRect(rr(0, 512), rr(0, 512), s, s);
  }
  return toTex(c, { repeat: [3, 2] });
}

// 腰壁の波（青海波）タイル
export function waveTileTexture() {
  const [c, g] = cv(256, 128);
  g.fillStyle = '#f3f8f6'; g.fillRect(0, 0, 256, 128);
  const R = 32;
  const cols = ['#7fb2b8', '#f3f8f6', '#a9cfd1', '#f3f8f6', '#cfe5e4'];
  for (let row = -1; row < 6; row++) {
    for (let col = -1; col < 6; col++) {
      const cx = col * R * 2 + (row % 2 ? R : 0);
      const cy = row * R * 0.5 + R;
      for (let k = 0; k < cols.length; k++) {
        g.beginPath();
        g.arc(cx, cy, R * (1 - k * 0.19), Math.PI, 0);
        g.fillStyle = cols[k];
        g.fill();
      }
    }
  }
  return toTex(c, { repeat: [10, 1] });
}

// 背中の甲羅：茶緑の六角模様
export function hexShellTexture() {
  const [c, g] = cv(512);
  g.fillStyle = '#6d6c40'; g.fillRect(0, 0, 512, 512);
  const r = 46, w = Math.sqrt(3) * r;
  for (let row = -1; row < 8; row++) {
    for (let col = -1; col < 8; col++) {
      const cx = col * w + (row % 2 ? w / 2 : 0);
      const cy = row * r * 1.5;
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 6 + k * Math.PI / 3;
        g.lineTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
      }
      g.closePath();
      const grd = g.createRadialGradient(cx, cy, 2, cx, cy, r);
      grd.addColorStop(0, '#8d8a55'); grd.addColorStop(1, '#727040');
      g.fillStyle = grd; g.fill();
      g.lineWidth = 7; g.strokeStyle = '#4c4a2b'; g.stroke();
    }
  }
  return toTex(c, { repeat: [1.5, 1] });
}

// お腹の甲羅（腹甲）：クリーム色に浅い溝
export function plastronTexture() {
  const [c, g] = cv(256);
  g.fillStyle = '#f5e8c8'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(170,140,90,0.45)'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(128, 30); g.lineTo(128, 226); g.stroke();
  for (const y of [80, 128, 176]) {
    g.beginPath(); g.moveTo(60, y); g.quadraticCurveTo(128, y + 10, 196, y); g.stroke();
  }
  return toTex(c);
}

// ふわふわ用のノイズ（バンプ兼アルファ）
export function fuzzNoise(size = 256) {
  const [c, g] = cv(size);
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = Math.floor(rand() * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return toTex(c, { srgb: false, repeat: [6, 6] });
}

// コースティクス（ボロノイのF2-F1で光の網目）
export function causticsTexture(size = 256) {
  const [c, g] = cv(size);
  const pts = [];
  for (let i = 0; i < 26; i++) pts.push([rand() * size, rand() * size]);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let d1 = 1e9, d2 = 1e9;
    for (const [px, py] of pts) {
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const dx = x - (px + ox * size), dy = y - (py + oy * size);
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
    }
    const e = Math.max(0, 1 - (d2 - d1) / 7);
    const v = Math.pow(e, 2.2) * 255;
    const i = (y * size + x) * 4;
    img.data[i] = v * 0.85; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return toTex(c, { srgb: false, repeat: [4, 3] });
}

// やわらかい丸（接地影・光だまり・発光の滲みに使う）
export function radialTexture(inner = 'rgba(0,0,0,0.55)', outer = 'rgba(0,0,0,0)') {
  const [c, g] = cv(256);
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, inner); grd.addColorStop(1, outer);
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const t = toTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// 丸窓の外の海
export function oceanViewTexture() {
  const [c, g] = cv(256);
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, '#bfe6ee'); grd.addColorStop(0.45, '#5fb2c6'); grd.addColorStop(1, '#1f6f8f');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  // 光の筋
  for (let i = 0; i < 6; i++) {
    g.fillStyle = 'rgba(255,255,255,0.08)';
    const x = rr(20, 230);
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 18, 0); g.lineTo(x - 30, 256); g.lineTo(x - 50, 256); g.fill();
  }
  // 遠くの魚影
  g.fillStyle = 'rgba(20,60,80,0.35)';
  for (let i = 0; i < 7; i++) {
    const x = rr(30, 220), y = rr(100, 210), s = rr(5, 10);
    g.beginPath(); g.ellipse(x, y, s, s * 0.45, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(x + s, y); g.lineTo(x + s * 1.7, y - s * 0.5); g.lineTo(x + s * 1.7, y + s * 0.5); g.fill();
  }
  g.fillStyle = 'rgba(30,80,70,0.5)';
  for (let i = 0; i < 5; i++) {
    const x = rr(0, 256);
    g.beginPath(); g.moveTo(x, 256); g.quadraticCurveTo(x + rr(-20, 20), 200, x + rr(-8, 8), rr(160, 210)); g.lineTo(x + 6, 256); g.fill();
  }
  const t = toTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// 二枚貝の放射状の筋
export function shellRibTexture(base = '#f4e3d8', rib = '#e2c2b2') {
  const [c, g] = cv(512, 64);
  g.fillStyle = base; g.fillRect(0, 0, 512, 64);
  for (let i = 0; i < 24; i++) {
    const x = (i + 0.5) * 512 / 24;
    const grd = g.createLinearGradient(x - 10, 0, x + 10, 0);
    grd.addColorStop(0, base); grd.addColorStop(0.5, rib); grd.addColorStop(1, base);
    g.fillStyle = grd; g.fillRect(x - 10, 0, 20, 64);
  }
  return toTex(c);
}

// 貝殻模様の丸いラグ
export function rugTexture() {
  const [c, g] = cv(512);
  g.fillStyle = '#e8dcc5'; g.beginPath(); g.arc(256, 256, 254, 0, Math.PI * 2); g.fill();
  const rings = ['#d9c8aa', '#efe5d2', '#cdb894', '#efe5d2', '#d9c8aa'];
  rings.forEach((col, i) => {
    g.strokeStyle = col; g.lineWidth = 10;
    g.beginPath(); g.arc(256, 256, 230 - i * 40, 0, Math.PI * 2); g.stroke();
  });
  g.strokeStyle = '#c4ab84'; g.lineWidth = 3;
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    g.beginPath(); g.moveTo(256 + Math.cos(a) * 40, 256 + Math.sin(a) * 40); g.lineTo(256 + Math.cos(a) * 150, 256 + Math.sin(a) * 150); g.stroke();
  }
  const t = toTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// 砂だまり
export function sandTexture() {
  const [c, g] = cv(256);
  const grd = g.createRadialGradient(128, 128, 60, 128, 128, 128);
  grd.addColorStop(0, '#e6d3ad'); grd.addColorStop(0.85, '#e9d9b8'); grd.addColorStop(1, 'rgba(233,217,184,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2500; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 112;
    g.fillStyle = `rgba(${rand() < 0.5 ? '160,130,90' : '255,250,240'},${rr(0.2, 0.5)})`;
    g.fillRect(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 1.5, 1.5);
  }
  const t = toTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// チンアナゴの斑点
export function spotTexture() {
  const [c, g] = cv(128);
  g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#2a2a2a';
  for (let i = 0; i < 70; i++) { g.beginPath(); g.arc(rr(0, 128), rr(0, 128), rr(1.5, 3), 0, Math.PI * 2); g.fill(); }
  return toTex(c, { repeat: [1, 4] });
}

// ─────────────────────────────────────────────────────────────
// 第1周（部品ごとの作り直し）で足したテクスチャ。
// 既存の rand() の並びを崩さないように、それぞれ独立した乱数を使う。
function seeded(seed) {
  let s = seed;
  const r = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  return { r, rr: (a, b) => a + (b - a) * r() };
}
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ── Muse：背中の甲羅（ドーム）。茶色〜オリーブの区画に緑の差し色、区画の縁は濃い茶、中に成長輪。
//   SphereGeometry の半球（背中側）に貼る前提：u＝左右、v＝上下。
export function museCarapaceTexture() {
  const { r, rr: R } = seeded(7101);
  const W = 1024, H = 512;
  const [c, g] = cv(W, H);
  g.fillStyle = '#3d331d'; g.fillRect(0, 0, W, H);
  const cols = 7, rows = 4;
  const cw = W / cols, ch = H / rows;
  for (let row = 0; row < rows; row++) {
    for (let col = -1; col <= cols; col++) {
      const x0 = col * cw + (row % 2 ? cw / 2 : 0), y0 = row * ch;
      const inset = 7;
      // 少し丸めた六角の区画
      const pts = [
        [x0 + cw * 0.18, y0 + inset], [x0 + cw * 0.82, y0 + inset], [x0 + cw - inset, y0 + ch * 0.5],
        [x0 + cw * 0.82, y0 + ch - inset], [x0 + cw * 0.18, y0 + ch - inset], [x0 + inset, y0 + ch * 0.5],
      ];
      const path = () => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
      const cx = x0 + cw / 2, cy = y0 + ch / 2;
      const greenish = r() < 0.45;
      const base = greenish ? `hsl(${R(70, 82)},${R(30, 40)}%,${R(30, 36)}%)` : `hsl(${R(38, 48)},${R(35, 45)}%,${R(34, 42)}%)`;
      const grd = g.createRadialGradient(cx, cy, 4, cx, cy, cw * 0.6);
      grd.addColorStop(0, greenish ? '#7d8a4a' : '#a08a52'); grd.addColorStop(1, base);
      path(); g.fillStyle = grd; g.fill();
      // 緑の差し色（筋状）と成長輪
      g.save(); path(); g.clip();
      for (let k = 0; k < 3; k++) {
        g.fillStyle = `rgba(${R(60, 90)},${R(110, 130)},${R(50, 70)},${R(0.25, 0.5)})`;
        g.beginPath(); g.ellipse(cx + R(-cw * 0.3, cw * 0.3), cy + R(-ch * 0.3, ch * 0.3), R(8, 22), R(14, 34), R(0, 3), 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = 'rgba(50,40,20,0.35)'; g.lineWidth = 2.2;
      for (const s of [0.68, 0.42]) {
        g.beginPath();
        pts.forEach(([x, y], i) => { const px = cx + (x - cx) * s, py = cy + (y - cy) * s; i ? g.lineTo(px, py) : g.moveTo(px, py); });
        g.closePath(); g.stroke();
      }
      g.restore();
      path(); g.lineWidth = 6; g.strokeStyle = '#3a2f19'; g.stroke();
    }
  }
  return toTex(c);
}

// ── Muse：甲羅のふち（縁甲板）。ふちのチューブに沿って u 方向に区画が並ぶ。
export function museMarginalTexture(n = 30) {
  const { r, rr: R } = seeded(7202);
  const W = 1536, H = 128;
  const [c, g] = cv(W, H);
  g.fillStyle = '#3a2f19'; g.fillRect(0, 0, W, H);
  const w = W / n;
  for (let i = 0; i < n; i++) {
    const x = i * w;
    const greenish = r() < 0.4;
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, greenish ? '#5f7038' : '#7a6236');
    grd.addColorStop(0.5, greenish ? '#83904e' : '#a48a50');
    grd.addColorStop(1, greenish ? '#56652f' : '#6e5830');
    g.fillStyle = grd;
    g.beginPath(); g.roundRect(x + 4, 6, w - 8, H - 12, 8); g.fill();
    g.fillStyle = `rgba(70,105,50,${R(0.2, 0.45)})`;
    g.fillRect(x + R(8, w * 0.5), R(10, 50), R(5, 12), R(30, 60));
    g.strokeStyle = 'rgba(50,40,20,0.35)'; g.lineWidth = 2;
    g.beginPath(); g.roundRect(x + 12, 20, w - 24, H - 40, 6); g.stroke();
  }
  return toTex(c);
}

// ── Muse：お腹の甲羅（腹甲）。盾形の外形（アルファ）＋縦1本・横2本の溝で 2×3＝6区画。
//   返り値 { map, bump }。map のアルファで外形を抜く（alphaTest）。
export function musePlastronTextures() {
  const S = 512;
  const [c, g] = cv(S);
  const [cb, gb] = cv(S);
  // 盾形：上辺はゆるい弧、左右はふくらみ、下は丸いU字
  const shield = ctx => {
    ctx.beginPath();
    ctx.moveTo(S * 0.16, S * 0.07);
    ctx.quadraticCurveTo(S * 0.5, S * 0.0, S * 0.84, S * 0.07);
    ctx.bezierCurveTo(S * 0.99, S * 0.2, S * 1.0, S * 0.55, S * 0.93, S * 0.72);
    ctx.bezierCurveTo(S * 0.84, S * 0.94, S * 0.66, S * 0.99, S * 0.5, S * 0.99);
    ctx.bezierCurveTo(S * 0.34, S * 0.99, S * 0.16, S * 0.94, S * 0.07, S * 0.72);
    ctx.bezierCurveTo(S * 0.0, S * 0.55, S * 0.01, S * 0.2, S * 0.16, S * 0.07);
    ctx.closePath();
  };
  shield(g);
  const grd = g.createRadialGradient(S * 0.45, S * 0.4, S * 0.05, S * 0.5, S * 0.5, S * 0.62);
  grd.addColorStop(0, '#f4e9cc'); grd.addColorStop(0.75, '#ecdfbc'); grd.addColorStop(1, '#dccb9f');
  g.fillStyle = grd; g.fill();
  // 溝（縦1本、横2本）
  const grooves = ctx => {
    ctx.beginPath(); ctx.moveTo(S * 0.5, S * 0.02); ctx.lineTo(S * 0.5, S * 0.99);
    for (const y of [0.37, 0.72]) { ctx.moveTo(0, S * y); ctx.quadraticCurveTo(S * 0.5, S * (y + 0.025), S, S * y); }
  };
  g.save(); shield(g); g.clip();
  g.strokeStyle = 'rgba(150,120,70,0.55)'; g.lineWidth = 5; grooves(g); g.stroke();
  g.translate(3, 3); g.strokeStyle = 'rgba(255,250,235,0.6)'; g.lineWidth = 2; grooves(g); g.stroke();
  g.restore();
  // 縁を少し暗く（厚みの見え）
  g.save(); shield(g); g.clip();
  g.strokeStyle = 'rgba(160,130,80,0.45)'; g.lineWidth = 16; shield(g); g.stroke();
  g.restore();
  // バンプ：中央が高く、溝と縁が低い
  gb.fillStyle = '#000'; gb.fillRect(0, 0, S, S);
  shield(gb); gb.fillStyle = '#c8c8c8'; gb.fill();
  gb.save(); shield(gb); gb.clip();
  gb.strokeStyle = '#7a7a7a'; gb.lineWidth = 26; shield(gb); gb.stroke();
  gb.filter = 'blur(3px)';
  gb.strokeStyle = '#3a3a3a'; gb.lineWidth = 7; grooves(gb); gb.stroke();
  gb.restore();
  const map = toTex(c); map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const bump = toTex(cb, { srgb: false }); bump.wrapS = bump.wrapT = THREE.ClampToEdgeWrapping;
  return { map, bump };
}

// ── ほっぺ：中心がピンクで外へ透明にぼける
export function blushTexture() {
  const [c, g] = cv(128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(240,130,135,0.55)');
  grd.addColorStop(0.45, 'rgba(242,140,142,0.32)');
  grd.addColorStop(1, 'rgba(245,150,150,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ── 部屋：深い青の壁＋下端の砂色の帯。壁1面ぶん（wU×hU、単位は部屋の座標）を1枚に描く。
//   floorU は壁の下端にある床の厚みぶん。帯は床面から bandU の高さまで。上の縁はゆるく波打つ。
export function seaWallTexture(wU, hU, { floorU = 4, bandU = 6, seed = 7301 } = {}) {
  const { r, rr: R } = seeded(seed);
  const ppu = 10;
  const W = Math.round(wU * ppu), H = Math.round(hU * ppu);
  const [c, g] = cv(W, H);
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#2a5a96'); grd.addColorStop(0.6, '#2f62a0'); grd.addColorStop(1, '#3468a6');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  // 塗りのむら（横長のにじみ）
  for (let i = 0; i < 160; i++) {
    const light = r() < 0.5;
    g.fillStyle = light ? `rgba(120,165,215,${R(0.03, 0.08)})` : `rgba(20,50,95,${R(0.03, 0.08)})`;
    g.beginPath(); g.ellipse(R(0, W), R(0, H), R(40, 180), R(8, 30), R(-0.2, 0.2), 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 6000; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? '200,225,250' : '15,40,80'},${R(0.03, 0.07)})`;
    g.fillRect(R(0, W), R(0, H), 1.5, 1.5);
  }
  // 下端の砂色の帯
  const yFloor = H - floorU * ppu;
  const top = x => yFloor - bandU * ppu + Math.sin(x / ppu * 0.21) * 0.9 * ppu + Math.sin(x / ppu * 0.53 + 1.3) * 0.4 * ppu;
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= W; x += 4) g.lineTo(x, top(x));
  g.lineTo(W, H); g.closePath();
  const sg = g.createLinearGradient(0, yFloor - bandU * ppu - ppu, 0, yFloor);
  sg.addColorStop(0, '#e4cf9f'); sg.addColorStop(1, '#d9bf88');
  g.fillStyle = sg; g.fill();
  g.strokeStyle = 'rgba(30,60,100,0.25)'; g.lineWidth = 3;
  g.beginPath(); for (let x = 0; x <= W; x += 4) g.lineTo(x, top(x) - 1.5); g.stroke();
  for (let i = 0; i < W * 3; i++) {
    const x = R(0, W), y = R(top(x) + 2, H);
    g.fillStyle = `rgba(${r() < 0.5 ? '160,130,85' : '255,248,230'},${R(0.15, 0.4)})`;
    g.fillRect(x, y, 1.5, 1.5);
  }
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ── 部屋：床全面（wU×dU）。明るい木の板張り＋手前2辺に白砂（境目は波形）。
//   キャンバスの左＝-x、右＝+x、上＝奥（-z）、下＝手前（+z）。
//   sandFront(x)：手前の辺からの砂の幅、sandRight(z)：右の辺からの砂の幅（x・z は床の左奥を 0 とする単位）
export function woodSandFloorTexture(wU, dU, { sandFront, sandRight, seed = 7401 } = {}) {
  const { r, rr: R } = seeded(seed);
  const ppu = 12;
  const W = Math.round(wU * ppu), H = Math.round(dU * ppu);
  const [c, g] = cv(W, H);
  // 板：奥→手前に流れる。幅は約7単位、継ぎ目は互い違い
  const plankW = 7 * ppu;
  for (let x = 0; x < W; x += plankW) {
    let y = -R(0, 30) * ppu;
    while (y < H) {
      const len = R(28, 52) * ppu;
      const hue = R(30, 36), sat = R(42, 52), lit = R(66, 73);
      g.fillStyle = `hsl(${hue},${sat}%,${lit}%)`;
      g.fillRect(x, y, plankW, len);
      for (let i = 0; i < 9; i++) {
        g.strokeStyle = `hsla(${hue},${sat}%,${lit - R(8, 16)}%,${R(0.12, 0.3)})`;
        g.lineWidth = R(0.8, 2.2);
        const gx = x + R(4, plankW - 4);
        g.beginPath(); g.moveTo(gx, y);
        g.bezierCurveTo(gx + R(-5, 5), y + len * 0.33, gx + R(-5, 5), y + len * 0.66, gx + R(-3, 3), y + len);
        g.stroke();
      }
      g.fillStyle = 'rgba(110,75,40,0.45)'; g.fillRect(x, y, plankW, 2);
      y += len;
    }
    g.fillStyle = 'rgba(110,75,40,0.5)'; g.fillRect(x, 0, 2, H);
  }
  // 白砂：ピクセルごとに「砂の内側へどれだけ入っているか」を計算して塗り重ねる
  const img = g.getImageData(0, 0, W, H), d = img.data;
  const sand = [244, 238, 226], edge = [226, 211, 184];
  for (let py = 0; py < H; py++) {
    const z = py / ppu;
    const right = sandRight(z);
    for (let px = 0; px < W; px++) {
      const x = px / ppu;
      const inF = sandFront(x) - (dU - z);
      const inR = right > 0 ? right - (wU - x) : -99;
      const inside = Math.max(inF, inR);
      if (inside < -0.5) continue;
      const a = smooth(-0.5, 0.2, inside);
      const rim = Math.exp(-Math.pow((inside - 0.8) / 0.8, 2)) * 0.6; // 境目のすぐ内側をわずかに濃く
      const n = (r() - 0.5) * 16;
      const i = (py * W + px) * 4;
      for (let k = 0; k < 3; k++) {
        const s = sand[k] * (1 - rim) + edge[k] * rim + n;
        d[i + k] = d[i + k] * (1 - a) + s * a;
      }
    }
  }
  g.putImageData(img, 0, 0);
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
