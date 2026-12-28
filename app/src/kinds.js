// 材質の種類をへらす。種類が 1 つ増えるごとに、スマホは描くプログラムを 1 つ作る（はじめに開く時にいちばん時間がかかる仕事の 1 つ）。
// 見た目は変えずに、小さな違いだけをそろえる：頂点の色が無い物は「白い色がある」ことにし、裏側を描くかどうか、黒い（＝何も見えない）つやを足す、など。
const OFF = new URLSearchParams(location.search).get('kinds') === '0';      // くらべる時だけ
/** 色を持たない形には、WebGL の決まった値として白を渡す。three.js はこの値にさわらない（ShaderMaterial の初めの値だけは使わないようにする）。 */
export function whiteByDefault(gl) { for (let i = 0; i < 16; i++) gl.vertexAttrib4f(i, 1, 1, 1, 1); for (const k of ['vertexAttrib1fv', 'vertexAttrib2fv', 'vertexAttrib3fv', 'vertexAttrib4fv']) gl[k] = () => {}; }
const each = (root, f) => root.traverse(o => { if (o.isMesh) for (const m of [o.material].flat()) if (m?.isMeshStandardMaterial || m?.isMeshLambertMaterial) f(m, o); });
/** 閉じた形なら、裏側も描く材質と同じに扱ってよい。影だけは今までどおりの面で作る。 */
const both = (T, m) => { if (m.side === T.FrontSide) { m.side = T.DoubleSide; m.shadowSide ??= T.BackSide; if (m.transparent) m.forceSinglePass = true; m.needsUpdate = true; } };
const dullSheen = m => { if (!m.sheen) { m.sheen = 1; m.sheenColor.set(0); m.needsUpdate = true; } };
/** 頂点の色 */
export function painted(root) { if (OFF) return root; each(root, (m, o) => { if (!m.vertexColors && !o.geometry.attributes.color) { m.vertexColors = true; m.needsUpdate = true; } }); return root; }
/** Muse の体（生き物の体と同じ種類になる物はそろえる） */
export function likeMuse(T, root) { if (OFF) return root; each(root, m => { if (/^(Cave|Face|Eye|Line|MouthIn|Tongue)$/.test(m.name)) dullSheen(m); if (/^Plastron$/.test(m.name)) both(T, m); }); return painted(root); }
/** 生き物の読みこんだばかりの形（createCreatures の前に） */
export function likeCreatures(T, root) {
  if (OFF) return root; const made = new Map(); root.traverse(o => { if (!o.isMesh) return; o.material = [o.material].flat().map(m => {
    if (!/^cr_eye_hl$/.test(m.name) || m.isMeshPhysicalMaterial) return m; if (!made.has(m)) { const n = T.MeshStandardMaterial.prototype.copy.call(new T.MeshPhysicalMaterial(), m); n.defines = { STANDARD: '', PHYSICAL: '' }; made.set(m, n); } return made.get(m); }); if (o.material.length === 1) o.material = o.material[0]; });
  each(root, m => { if (/^(cr_mouth|cr_eye_hl)$/.test(m.name)) both(T, m); if (m.name === 'ge_pebble') dullSheen(m); }); return painted(root);
}
