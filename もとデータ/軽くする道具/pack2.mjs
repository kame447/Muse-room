// node pack2.mjs <from> <to> '<json options>' : a light copy for the app and the page. Names, bones, spots, faces and bite shapes stay.
//  err: how far a surface may move (in the file's own units), only: names to thin, skip: names to leave; tex: longest side; q: picture quality; sizes: {name: side}; clips: 'keep these' (regex), drop: true = only motions
//  The file is packed with gzip as well; the loader looks at the first bytes.
import { NodeIO, PropertyType } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, meshopt, resample, compactPrimitive, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer'; import sharp from 'sharp'; import { statSync, writeFileSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready; MeshoptSimplifier.useExperimentalFeatures = true;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const [from, to, opts = '{}'] = process.argv.slice(2), o = { err: 0, only: '.', skip: '^$', tex: 1024, q: 80, nq: 82, sizes: {}, pos: 14, nrm: 8, uv: 12, min: 120, ...JSON.parse(opts) };
const doc = await io.read(from), root = doc.getRoot(); let before = 0, after = 0;
for (const n of root.listNodes()) { const e = { ...n.getExtras() }; if (e.muse_rig) { delete e.muse_rig; n.setExtras(e); } }
if (o.clips) { const re = new RegExp(o.clips); for (const a of root.listAnimations()) if (re.test(a.getName()) === !!o.not) { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); } }
if (o.drop) { for (const n of root.listNodes()) { n.setMesh(null); n.setSkin(null); } for (const m of root.listMeshes()) m.dispose(); for (const m of root.listSkins()) m.dispose(); for (const m of root.listMaterials()) m.dispose(); for (const t of root.listTextures()) t.dispose(); }
// a motion that keeps a bone where it rests anyway says nothing
let idle = 0; for (const a of root.listAnimations()) for (const c of a.listChannels()) { const n = c.getTargetNode(), path = c.getTargetPath(), out = c.getSampler()?.getOutput(); if (!n || !out || path === 'weights') continue; const rest = { rotation: n.getRotation(), translation: n.getTranslation(), scale: n.getScale() }[path], e = []; let same = true; for (let i = 0; same && i < out.getCount(); i++) { out.getElement(i, e); const d = path === 'rotation' ? Math.min(Math.hypot(...e.map((v, j) => v - rest[j])), Math.hypot(...e.map((v, j) => v + rest[j]))) : Math.hypot(...e.map((v, j) => v - rest[j])); if (d > 2e-4) same = false; } if (same) { c.dispose(); idle++; } }
if (o.mesh) { const re = new RegExp(o.mesh); for (const n of root.listNodes()) { const m = n.getMesh(); if (m && re.test(m.getName()) === !!o.meshNot) { n.setMesh(null); n.setSkin(null); } } for (const m of root.listMeshes()) if (!root.listNodes().some(n => n.getMesh() === m)) m.dispose(); }
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { const c = p.getAttribute('COLOR_0'); if (c?.getType() === 'VEC4') { const e = [], a = new Float32Array(c.getCount() * 3); let solid = true; for (let i = 0; i < c.getCount(); i++) { c.getElement(i, e); if (e[3] < 0.99) solid = false; a.set(e.slice(0, 3), i * 3); } if (solid) p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(a).setBuffer(root.listBuffers()[0])); }
  if (m.getName() === 'fur') { const I = p.getIndices(), seen = new Set(), keep = []; const A = I.getArray(); for (let i = 0; i < A.length; i += 3) { const k = [A[i], A[i + 1], A[i + 2]].sort((a, b) => a - b).join(); if (seen.has(k)) continue; seen.add(k); keep.push(A[i], A[i + 1], A[i + 2]); } I.setArray(new Uint32Array(keep)); } }
if (o.noTex) for (const m of root.listMaterials()) if (new RegExp(o.noTex).test(m.getNormalTexture()?.getName() ?? '-')) { m.setExtras({ ...m.getExtras(), fuzz: m.getNormalScale() }); m.setNormalTexture(null); }
/** Points that should be one place but differ by a hair become one: otherwise the surface has pinholes. */
function snap(pos, r) { const seen = new Map(), e = [], n = pos.getCount(); let moved = 0; for (let i = 0; i < n; i++) { pos.getElement(i, e); const c = e.map(v => Math.floor(v / r)); let hit = null; for (let x = -1; !hit && x < 2; x++) for (let y = -1; !hit && y < 2; y++) for (let z = -1; !hit && z < 2; z++) for (const q of seen.get(`${c[0] + x},${c[1] + y},${c[2] + z}`) ?? []) if (Math.hypot(q[0] - e[0], q[1] - e[1], q[2] - e[2]) < r) { hit = q; break; }
  if (hit) { if (hit[0] !== e[0] || hit[1] !== e[1] || hit[2] !== e[2]) { moved++; pos.setElement(i, hit); } } else { const k = c.join(); if (!seen.has(k)) seen.set(k, []); seen.get(k).push([...e]); } } if (process.env.V) console.log('snapped', moved, 'of', n); }
const only = new RegExp(o.only), skip = new RegExp(o.skip);
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  if (p.getMode() !== 4) continue; let n = (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3; before += n;
  if (o.err && n > o.min && only.test(mesh.getName()) && !skip.test(mesh.getName())) {
    if (o.snap) snap(p.getAttribute('POSITION'), o.snap); weldPrimitive(p); const pos = p.getAttribute('POSITION'), N = pos.getCount(), P = new Float32Array(N * 3), e = []; for (let i = 0; i < N; i++) { pos.getElement(i, e); P.set(e, i * 3); }
    const use = [['NORMAL', 3, o.wn ?? 0.35], ['COLOR_0', 3, o.wc ?? 0.6], ['TEXCOORD_0', 2, o.wt ?? 0.3]].filter(([k]) => p.getAttribute(k)), S = use.reduce((s, u) => s + u[1], 0), A = new Float32Array(N * S), W = use.flatMap(u => Array(u[1]).fill(u[2]));
    let at = 0; for (const [k, c] of use) { const a = p.getAttribute(k); for (let i = 0; i < N; i++) { a.getElement(i, e); for (let j = 0; j < c; j++) A[i * S + at + j] = e[j]; } at += c; }
    // faces and bite shapes: a point that moves in a morph must not be thrown away for a neighbour that doesn't
    const lock = new Uint8Array(N); if (o.lockMorph !== false) for (const t of p.listTargets()) { const d = t.getAttribute('POSITION'); if (d) for (let i = 0; i < N; i++) { d.getElement(i, e); if (Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2]) > 1e-5) lock[i] = 1; } }
    const idx = new Uint32Array(p.getIndices().getArray()), scale = MeshoptSimplifier.getScale(P, 3), [res] = MeshoptSimplifier.simplifyWithAttributes(idx, P, 3, A, S, W, o.lockMorph === false ? null : lock, 0, o.err / scale, o.border ? ['LockBorder'] : []);
    p.getIndices().setArray(res); compactPrimitive(p); n = res.length / 3; if (process.env.V) console.log(mesh.getName(), idx.length / 3 | 0, '->', n | 0);
  }
  after += n;
}
for (const t of root.listTextures()) { const img = sharp(Buffer.from(t.getImage()), { limitInputPixels: false }), m = await img.metadata(), nrm = /_nrm|normal/i.test(t.getName() + t.getURI()), side = Object.entries(o.sizes).find(([k]) => new RegExp(k).test(t.getName()))?.[1] ?? o.tex, k = Math.min(1, side / Math.max(m.width, m.height));
  const out = await (k < 1 ? img.resize(Math.round(m.width * k), Math.round(m.height * k), { kernel: 'lanczos3' }) : img).webp({ quality: nrm ? o.nq : (Object.entries(o.qs ?? {}).find(([k]) => new RegExp(k).test(t.getName()))?.[1] ?? o.q), effort: 6, smartSubsample: true }).toBuffer(); if (out.length < t.getImage().byteLength || t.getMimeType() !== 'image/webp') t.setImage(new Uint8Array(out)).setMimeType('image/webp'); }
if (root.listTextures().length) { const { EXTTextureWebP } = await import('@gltf-transform/extensions'); doc.createExtension(EXTTextureWebP).setRequired(true); }
const steps = [dedup({ propertyTypes: [PropertyType.TEXTURE, PropertyType.ACCESSOR] })];
if (root.listAnimations().length) steps.push(resample({ tolerance: o.move ?? 2e-4 }));
steps.push(prune({ keepLeaves: true, keepAttributes: false }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: o.pos, quantizeNormal: o.nrm, quantizeTexcoord: o.uv, quantizeColor: 8, quantizeWeight: 8, quantizationVolume: o.vol ?? 'mesh' }));
await doc.transform(...steps); const raw = Buffer.from(await io.writeBinary(doc)), z = gzipSync(raw, { level: 9 }); writeFileSync(to, o.plain ? raw : z);
const kb = n => (n / 1000).toFixed(0) + 'k'; console.log(from.split('/').pop(), 'still channels', idle, kb(statSync(from).size), '->', to.split('/').pop(), kb(raw.length), 'gz', kb(z.length), 'tris', before | 0, '->', after | 0);
