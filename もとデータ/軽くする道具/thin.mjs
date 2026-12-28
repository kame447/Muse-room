// shade.py のあとに動かす。shade.py が足した点（_NEW）から、なくても見た目が変わらない物を間引く。もとの形の点は全部残る。 node thin.mjs from.glb to.glb ['{"shape":0.0007,"tone":0.035}']
//  shape: how far a surface may move, in room units; tone: how far a colour may be off (0..1); bend: normals; uv: picture coordinates
import { NodeIO, PropertyType } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, weldPrimitive, prune } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer'; import { statSync } from 'node:fs';
await MeshoptSimplifier.ready; MeshoptSimplifier.useExperimentalFeatures = true;
const [from, to, opts = '{}'] = process.argv.slice(2), o = { shape: 0.0007, tone: 0.035, wide: 0.003, bend: 0.12, uv: 0.004, ...JSON.parse(opts) };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), doc = await io.read(from), root = doc.getRoot(); let a0 = 0, a1 = 0, v1 = 0; const most = [];
for (const node of root.listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const size = Math.max(...node.getWorldScale().map(Math.abs));
  for (const p of mesh.listPrimitives()) {
    const n0 = p.getIndices().getCount() / 3; a0 += n0; if (!p.getAttribute('_NEW')) { a1 += n0; v1 += p.getAttribute('POSITION').getCount(); continue; }
    weldPrimitive(p); const pos = p.getAttribute('POSITION'), N = pos.getCount(), P = new Float32Array(N * 3), e = []; for (let i = 0; i < N; i++) { pos.getElement(i, e); P.set(e.slice(0, 3), i * 3); }
    const scale = MeshoptSimplifier.getScale(P, 3), rel = Math.max(/sand/.test(mesh.getName()) ? 0.0003 : 0.002, o.shape / size / scale), fresh = p.getAttribute('_NEW'), keep = new Uint8Array(N); for (let i = 0; i < N; i++) keep[i] = fresh && fresh.getScalar(i) > 0.99 ? 0 : 1;
    const use = [['NORMAL', 3, rel / o.bend], ['COLOR_0', 3, rel / (scale * size > 1.5 ? o.wide : o.tone)], ['TEXCOORD_0', 2, rel / o.uv]].filter(([k]) => p.getAttribute(k));
    const S = use.reduce((s, u) => s + u[1], 0), A = new Float32Array(N * S), W = use.flatMap((u) => Array(u[1]).fill(u[2])); let at = 0;
    for (const [k, c] of use) { const a = p.getAttribute(k); for (let i = 0; i < N; i++) { a.getElement(i, e); for (let j = 0; j < c; j++) A[i * S + at + j] = k === 'COLOR_0' ? Math.sqrt(Math.max(0, e[j])) : e[j]; } at += c; }
    const [res] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(p.getIndices().getArray()), P, 3, A, S, W, keep, 0, rel, []); p.setAttribute('_NEW', null);
    p.getIndices().setArray(res); compactPrimitive(p); a1 += res.length / 3; v1 += p.getAttribute('POSITION').getCount(); most.push([res.length / 3, n0, mesh.getName()]);
  } }
await doc.transform(prune({ propertyTypes: [PropertyType.ACCESSOR], keepLeaves: true, keepAttributes: true })); await io.write(to, doc);
console.log('tris', a0, '->', a1, 'points', v1, (statSync(to).size / 1e6).toFixed(1), 'MB'); if (process.env.V) console.log(most.sort((a, b) => b[0] - a[0]).slice(0, 24).map((x) => x.join(' ')).join('\n'));
