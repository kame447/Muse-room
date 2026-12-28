// Museの毛。体の面を毛の向きへ少しずつずらして重ね、細い毛の断面を描く（層を重ねる毛）。three.js 0.170 と 0.180 で動く。ビルド不要。
//   import { createFur } from './muse_fur.js';
//   const fur = createFur(THREE, mesh);      // mesh = muse.glb の 'fur'（SkinnedMesh）。骨につないだあとでも前でもよい
//   fur.settings.length = 1;                 // 長さの倍率。layers は重ねる枚数の上限
// 材質は MeshLambertMaterial なので、部屋の光（room_fx）や点描で消す仕組み（peep）を、ほかの材質と同じようにあとから足せる。
export const FUR_MAX = 0.040;                 // _FUR の 4 つ目（毛の長さ）が 1 のときの長さ（m）

/** 毛 1 本ずつの断面の絵（くり返せる 64³ の立体）。R: 毛の高さ（まん中ほど高い）、GBA: 毛のまん中への向き。 */
export function hairs(N = 64, cell = 4, seed = 7) { // ほかの物を使わない計算だけなので、裏側（Worker）でも作れる
  let s = seed; const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296);
  const M = N / cell, P = new Float32Array(M * M * M * 4), D = new Uint8Array(N * N * N * 4);
  const tuft = Array.from({ length: 40 }, () => [rnd() * M, rnd() * M, rnd() * M, 0.80 + 0.20 * rnd()]), gap = (a, b) => { const d = Math.abs(a - b); return Math.min(d, M - d); };
  for (let i = 0, n = 0; i < P.length; i += 4, n++) {
    P[i] = rnd(); P[i + 1] = rnd(); P[i + 2] = rnd(); const x = n % M + P[i], y = (n / M | 0) % M + P[i + 1], z = (n / M / M | 0) + P[i + 2];
    let near = 9, high = 1; for (const t of tuft) { const d = Math.hypot(gap(x, t[0]), gap(y, t[1]), gap(z, t[2])); if (d < near) { near = d; high = t[3]; } }
    P[i + 3] = (0.42 + 0.14 * rnd() + 0.44 * rnd() ** 5) * high * (1.06 - 0.055 * near);                 // 房のまん中の毛ほど長い
  }
  for (let z = 0, k = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, k += 4) {
    const X = (x + 0.5) / cell, Y = (y + 0.5) / cell, Z = (z + 0.5) / cell, a = X | 0, b = Y | 0, c = Z | 0;
    let best = 9, bx = 0, by = 0, bz = 0, len = 1;
    for (let k2 = -1; k2 < 2; k2++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
      const o = (((c + k2 + M) % M * M + (b + j + M) % M) * M + (a + i + M) % M) * 4;
      const dx = a + i + P[o] - X, dy = b + j + P[o + 1] - Y, dz = c + k2 + P[o + 2] - Z, d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; bx = dx; by = dy; bz = dz; len = P[o + 3]; }
    }
    D[k] = 255 * len * Math.max(0, 1 - best / 0.62);
    D[k + 1] = 127.5 + 127.5 * Math.max(-1, Math.min(1, bx)); D[k + 2] = 127.5 + 127.5 * Math.max(-1, Math.min(1, by)); D[k + 3] = 127.5 + 127.5 * Math.max(-1, Math.min(1, bz));
  }
  return D;
}
function strands(T, D = hairs(), N = 64) { // D: 先に作っておいた hairs()
  const t = new T.Data3DTexture(D, N, N, N);
  t.format = T.RGBAFormat; t.type = T.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping;
  t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** なめらかなむら（くり返せる 16³）。毛のなびく向き・長さ・明るさを、場所ごとに少しずつ変える。 */
function drift(T, N = 16, seed = 5) {
  let s = seed; const D = new Uint8Array(N * N * N * 4); for (let i = 0; i < D.length; i++) { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0; D[i] = (s ^ (s >>> 13)) >>> 0 & 255; }
  const t = new T.Data3DTexture(D, N, N, N); t.format = T.RGBAFormat; t.type = T.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t;
}

export function createFur(T, mesh, options = {}) {
  const settings = { length: 1, layers: 28, least: 7, strand: 0.0011, drift: 0.011, pixels: 1.0, sharp: 0.0009, long: 3.6, gain: 1.6, patch: 0.4, bias: -1.4, nearBias: -1.2, nearEdge: 0.7, farGain: 1.6, farLong: 1.0, farRim: 1, smooth: true, ...options };      // smooth: ふちをなめらかにする（renderer の antialias が true のとき）
  const from = mesh.geometry, g = new T.InstancedBufferGeometry();
  g.index = from.index; for (const k in from.attributes) if (!/^uv|^color_/.test(k)) g.setAttribute(k === '_fur' ? 'fur' : k, from.attributes[k]);
  g.boundingBox = from.boundingBox; g.boundingSphere = from.boundingSphere; g.instanceCount = settings.layers;
  // 軽くしたファイルでは位置の目もりが 1 = 1m でないので、骨の行列から元の大きさを出す
  const e = mesh.skeleton?.boneInverses[0]?.elements, unit = e ? Math.hypot(e[0], e[1], e[2]) : 1;
  const u = {
    uHair: { value: strands(T, options.hairs ?? undefined) }, uDrift: { value: drift(T) }, uWave: { value: 1 }, uLayers: { value: settings.layers }, uLen: { value: new T.Vector2(FUR_MAX, unit) },
    uFine: { value: new T.Vector3(1, 1, 0) }, uRim: { value: options.rim ?? .55 }, uSoft: { value: options.soft ?? .97 }, uLight: { value: new T.Vector3(options.direct ?? .38, options.even ?? .5, options.wrap ?? .85) }, uShade: { value: new T.Color(...(options.shade ?? [1.02, 1.03, 1.0])) }, uSharp: { value: 1 }, uGain: { value: 1.55 }, uLong: { value: 1 }, uFine1: { value: 1 }, uPatch: { value: 1 }, uStray: { value: options.stray ?? .5 }, uBias: { value: 0 }, uFar: { value: 0 }, uMean: { value: new T.Color(options.mean ?? 0xb2c188) },
    uRoot: { value: new T.Color(options.root ?? 0x4e6135) }, uMid: { value: new T.Color(options.mid ?? 0xbcca8f) }, uTip: { value: new T.Color(options.tip ?? 0xf3f5d4) },
  };
  const rim0 = u.uRim.value;
  const make = fin => { const m = new T.MeshLambertMaterial({ vertexColors: !!g.attributes.color, alphaToCoverage: settings.smooth, side: fin ? T.DoubleSide : T.FrontSide });
  // 透け具合は「画素のどこまで塗るか」にだけ使い、画面の透明度には書かない（ページの地の色が透けて白っぽくならない）
  if (settings.smooth) Object.assign(m, { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.ZeroFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor });
  m.name = 'FurLayers';
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = `attribute vec4 fur; ${fin ? 'attribute float fin;' : ''} precision highp sampler3D; uniform sampler3D uDrift; uniform float uLayers, uWave; uniform vec2 uLen; uniform float uLong, uFine1, uPatch, uStray; varying vec3 vRest, vComb; varying vec4 vHair;\n` + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  { ${fin ? 'float turn = abs(normalize(vNormal).z);' : ''} float h = ${fin ? 'fin' : '1. - (float(gl_InstanceID) + .5) / uLayers'}, L = fur.w * uLen.x; vec3 comb = fur.xyz * 2. - 1.; ${fin ? 'if (turn > .46) L = 0.;' : ''}
    vec3 rest = position * uLen.y; vec4 wide = textureLod(uDrift, rest * uWave, 0.), far = textureLod(uDrift, rest * uWave * .23 + .4, 0.);
    vRest = rest - ((wide.rgb - .5) * .022 + (far.rgb - .5) * .018) * uStray * h${fin ? ' * .4' : ''};                // 毛先は、場所ごとに少し違う方へなびく
    vComb = comb * uLong / uFine1; vHair = vec4(h, .97 + .34 * (wide.a - .5) * uPatch, 1. + (.30 * (far.a - .5) + .26 * (wide.a - .5)) * uPatch, L);
    transformed += (normalize(normal) * (h * (.58 - .12 * h) + ${fin ? '.75 * h * h +' : ''} 2.2 * max(0., h - .72) * max(0., h - .72)) + comb * h * (.72 + .28 * h)) * (L / uLen.y) + normalize(normal) * min(.0012, L * .1) / uLen.y; }`);
    // 影の境を、毛先と根元で少しずらして、毛の中でにじませる
    shader.vertexShader = shader.vertexShader.replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  { vec3 slip = (textureLod(uDrift, position * uLen.y * uWave * 2.7, 0.).rgb - .5) * .030 + vec3(.5, -.3, .8) * (vHair.x - .5) * .034;
    #pragma unroll_loop_start
    for (int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i++) { vDirectionalShadowCoord[i] += directionalShadowMatrix[i] * vec4(slip, 0.); }
    #pragma unroll_loop_end
  }
#endif`);
    shader.fragmentShader = `precision highp sampler3D; uniform sampler3D uHair; uniform vec3 uFine, uRoot, uMid, uTip; uniform float uLayers, uSoft, uSharp, uGain; uniform vec3 uMean, uLight, uShade; uniform float uRim, uBias, uFar; varying vec3 vRest, vComb; varying vec4 vHair;
vec3 furTilt; const mat3 TURN = mat3(0.5483, 0.2383, -0.8016, 0.1027, 0.9321, 0.3474, 0.8300, -0.2728, 0.4866);                             // くり返しの向きを毛並みとずらす（編み目のように見えない）\n` + shader.fragmentShader
      .replace('#include <map_fragment>', `
  float h = vHair.x; if (vHair.w < .0008) discard;
  ${fin ? 'float rim = 1. - smoothstep(.18, .42, abs(dot(normalize(vNormal), vec3(0., 0., 1.)))); if (rim < .02) discard;' : ''}
  ${fin ? 'vec4 hair = texture(uHair, TURN * vRest * uFine.x * 1.6, uBias); hair.r = pow(hair.r, 1.8) * 1.45;                 // 長い毛はまばらに、短い毛は多く' : `vec3 at = TURN * vRest * uFine.x, way = TURN * vComb; vec4 hair = texture(uHair, at, uBias);
  hair.r = clamp(((hair.r + texture(uHair, at + way, uBias).r + texture(uHair, at - way, uBias).r) * .333 - .30) * uGain + .30, 0., 1.);         // 毛の向きに少しのばして、細長い毛筋にする`}
  float thick = hair.r * 1.20 * vHair.y + .14 * (1. - h) * (1. - h), edge = clamp(fwidth(hair.r) * .55, .03, .16), cover = smoothstep(h - edge, h + edge, thick)${fin ? ' * rim * (1. - .55 * h)' : ''};
  ${settings.smooth ? 'if (cover < .08) discard;' : 'if (cover < .5) discard; cover = 1.;'}
  vec3 off = (hair.gba * 2. - 1.) * TURN; float fat = dot(off, off), own = smoothstep(.22, .62, hair.r), round = 1. - min(1., fat / .5);      // 毛 1 本ごとの長さと、まるみ
  float up = h / .55;
  vec3 tint = mix(uRoot, uMid, smoothstep(.08, .66, up)); tint = mix(tint, uTip, smoothstep(.45, 1.35, up) * (.55 + .45 * own));
  tint *= (.80 + .34 * own) * vHair.z * (.62 + .50 * round);
  tint = mix(uMean * vHair.z, tint, uSharp);                                          // 遠くでは毛 1 本ずつの明暗をおさえる（ちらつかない）
  ${fin ? 'tint = mix(mix(uMid * .92, uTip * .9, h * .65), uMean * (.70 + .62 * own), uFar) * vHair.z;' : ''}
  diffuseColor.rgb *= tint; diffuseColor.a = cover;
  furTilt = -off * .6 * uSharp * smoothstep(.0, .4, h);`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  ${fin ? 'normal = normalize(vNormal);' : ''}
  normal = normalize(normal + (viewMatrix * vec4(furTilt, 0.)).xyz * .55);`)
      .replace('#include <aomap_fragment>', `#if NUM_DIR_LIGHTS > 0
  { float d; vec3 soft = vec3(0.); DirectionalLight sunny;                          // 毛の中へ回りこむ光：影の境をやわらかくする
    #pragma unroll_loop_start
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) { sunny = directionalLights[i]; d = dot(normal, sunny.direction); soft += sunny.color * (pow(d * .5 + .5, uLight.z) - max(0., d) * .5); }
    #pragma unroll_loop_end
    // 明かりの色みを 4 割うすめる：昼の陰が青緑に、夜の毛が青くなりすぎない
    vec3 own = max(BRDF_Lambert(diffuseColor.rgb), vec3(1e-4)), lit = (reflectedLight.directDiffuse * uLight.x + reflectedLight.indirectDiffuse * uShade) / own + soft * uSoft;
    lit = mix(vec3(dot(lit, vec3(.2126, .7152, .0722))), lit, uLight.y) * (1. + uRim * ${fin ? '.8' : 'pow(1. - abs(normalize(vNormal).z), 1.5)'});                 // 輪郭の毛は光が透けて明るい
    reflectedLight.directDiffuse = vec3(0.); reflectedLight.indirectDiffuse = lit * own; }
#endif
#include <aomap_fragment>`);
  };
  m.customProgramCacheKey = () => 'muse-fur-1' + settings.smooth + fin;
  return m; };
  const m = make(false), edge = make(true);
  mesh.geometry = g; mesh.material = m; mesh.castShadow = false; mesh.receiveShadow = true; mesh.frustumCulled = false;
  // 輪郭のところは層が真横から見えて毛が途切れるので、面の辺ごとに毛先の方へ立てた薄い板を足す（正面を向いた所では描かない）
  const f = new T.BufferGeometry(), n0 = from.attributes.position.count, steps = 2;
  for (const k in g.attributes) { const q = g.attributes[k], z = q.itemSize, d = new q.array.constructor(n0 * z * steps), t = new Array(z); for (let i = 0; i < n0; i++) for (let s = 0; s < steps; s++) for (let j = 0; j < z; j++) d[(i * steps + s) * z + j] = q.isInterleavedBufferAttribute ? q.data.array[i * q.data.stride + q.offset + j] : q.array[i * z + j]; f.setAttribute(k, new T.BufferAttribute(d, z, q.normalized)); }
  { const up = new Float32Array(n0 * steps), seen = new Set(), ix = [], I = from.index.array; for (let i = 0; i < up.length; i++) up[i] = (i % steps) / (steps - 1);
    for (let i = 0; i < I.length; i += 3) for (let e = 0; e < 3; e++) { const p = I[i + e], q = I[i + (e + 1) % 3], key = p < q ? p * 65536 + q : q * 65536 + p; if (seen.has(key)) continue; seen.add(key); for (let s = 0; s + 1 < steps; s++) { const A = p * steps + s, B = q * steps + s; ix.push(A, B, B + 1, A, B + 1, A + 1); } }
    f.setAttribute('fin', new T.BufferAttribute(up, 1)); f.setIndex(ix); }
  const rim = new T.SkinnedMesh(f, edge); rim.name = 'fur_rim'; rim.castShadow = false; rim.receiveShadow = true; rim.frustumCulled = false; rim.bindMode = mesh.bindMode; mesh.add(rim); rim.bind(mesh.skeleton, mesh.bindMatrix);
  const size = new T.Vector2(), a = new T.Vector3(), b = new T.Vector3();
  let fixed = 0;
  /** 画面の 1 画素が何 m か。近いほど細かい毛と多い枚数にする。 */
  mesh.onBeforeRender = (renderer, _s, camera) => {
    const target = renderer.getRenderTarget(); if (target) size.set(target.width, target.height); else renderer.getDrawingBufferSize(size);
    let px = fixed;
    if (!px) { a.setFromMatrixPosition(mesh.skeleton?.bones[0]?.matrixWorld ?? mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse); const p = camera.projectionMatrix.elements; px = 2 / (p[5] * size.y) * (camera.isPerspectiveCamera ? Math.max(0.1, -a.z) : 1); }
    const n = Math.round(T.MathUtils.clamp(0.026 / px * 0.6 + 3, settings.least, settings.layers));
    u.uLayers.value = g.instanceCount = n; u.uLen.value.x = FUR_MAX * settings.length;
    const want = Math.max(0, Math.log2(px * settings.pixels / settings.strand)), one = 1 / (settings.strand * 16);
    u.uFine.value.set(one / 2 ** want, 0, 0); u.uFine1.value = 1; { const far = T.MathUtils.smoothstep(px, 0.0006, 0.0013); u.uLong.value = settings.long / 16 * (0.5 + 0.5 * far); u.uGain.value = settings.gain + 0.12 * far; } u.uSharp.value = T.MathUtils.clamp(settings.sharp / px, 0.28, 1); u.uWave.value = 1 / (settings.drift * 16); { const far = T.MathUtils.smoothstep(px, .0008, .0018); u.uPatch.value = T.MathUtils.lerp(1, settings.patch, far); u.uBias.value = T.MathUtils.lerp(settings.nearBias, settings.bias, far); u.uFar.value = Math.max(settings.nearEdge, far); u.uRim.value = rim0 * (1 - (1 - settings.farRim) * far); if (settings.farGain) { u.uGain.value = T.MathUtils.lerp(settings.gain, settings.farGain, far); u.uLong.value = T.MathUtils.lerp(settings.long * .5, settings.farLong, far) / 16; } }
    f.setDrawRange(0, px > 0.005 ? 0 : Infinity);
    m.uniformsNeedUpdate = edge.uniformsNeedUpdate = true;
  };
  return { mesh, rim, material: m, materials: [m, edge], settings, uniforms: u, setPixel: v => { fixed = v; }, dispose() { u.uHair.value.dispose(); u.uDrift.value.dispose(); m.dispose(); edge.dispose(); g.dispose(); f.dispose(); } };
}
