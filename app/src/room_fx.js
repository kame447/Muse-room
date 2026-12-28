// Museの部屋: 浅瀬の光、窓の外の海、水槽、風でゆれる物。three.js 0.170 と 0.180 で動く。ビルド不要。
//   import { createRoomFx } from './room_fx.js';
//   const fx = createRoomFx(THREE, { renderer, scene, room, sun });   // room = room_all.glb の scene、sun = 影を落とす DirectionalLight
//   fx.light(muse); fx.light(creature);                               // Muse と生き物にも同じ光を当てる
//   毎フレーム: fx.update(dt, t);   終わり: fx.dispose();   強さ: fx.settings.light.strength = 0.6 など、いつでも変えられる

// ---- core: one clock, one place for the numbers, and a way to add to a material's shader without losing what is there.
const FX_DEFAULTS = {
  light: { strength: 1, shade: 1, beams: 1, tint: 1, scale: 1, speed: 1 },  // wavering light: how strong, in the shade, beams, sea colour of the shade, size, pace
  sea: { boats: 1, waves: 1 }, wind: 1, tank: { fish: 1, speed: 1 }, air: { motes: 1, bubbles: 1, steam: 1 }, lamps: 1,
  jelly: { size: 1, glow: 1, drift: 1 },  // the floating jellyfish lamps
  wear: { strength: 0.6 },                // how used the hard things look: 0 new, 0.6 loved, 1 old
  screen: 1,                              // the light of the laptop's screen on Muse and the desk
};
function fxContext(THREE, { renderer, scene, room, sun, settings = {} }) {
  const mix = (a, b = {}) => { const o = { ...b }; for (const k in a) o[k] = a[k] && typeof a[k] === 'object' ? mix(a[k], b[k]) : b[k] ?? a[k]; return o; };
  const ctx = {
    THREE, renderer, scene, room, sun, settings: mix(FX_DEFAULTS, settings),
    u: { uTime: { value: 0 } },          // uniforms every part may share
    steps: [], bin: [],                  // steps: (dt, t) => {} called each frame; bin: things with dispose()
    api: {},                             // what the parts offer to the page: fx.sky(), fx.bubbles() ...
  };
  /** How dark it is outside, 0 to 1: what the lamps go by. */
  ctx.dark = () => { const o = ctx.outside ?? {}, h = o.hour ?? 12, s = THREE.MathUtils.smoothstep; return Math.max(o.night ?? 0, s(h, 16.4, 18.6), 1 - s(h, 5.4, 7.4), 0.4 * (o.grey ?? 0)); };
  const hooks = new WeakMap();
  /** Adds fn(shader) to a material. `key` names the change: materials with the same keys share one program. */
  ctx.hook = (material, key, fn) => {
    let list = hooks.get(material);
    if (!list) {
      list = []; hooks.set(material, list);
      const before = material.onBeforeCompile, keyBefore = material.customProgramCacheKey.call(material);
      material.onBeforeCompile = (shader, r) => { before.call(material, shader, r); for (const h of list) h.fn(shader); };
      material.customProgramCacheKey = () => keyBefore + list.map((h) => h.key).join('|');
    }
    if (list.some((h) => h.key === key)) return material;
    list.push({ key, fn }); material.needsUpdate = true;
    return material;
  };
  ctx.piece = (name) => { const out = []; room?.traverse((o) => { if (o.isMesh && (o.name === name || o.name.replace(/[._]?\d+$/, '') === name || o.parent?.name === name)) out.push(o); }); return out; };
  /** Every mesh whose own or parent name matches. GLTFLoader drops the dots of names and may split a mesh by material. */
  ctx.find = (re) => { const out = []; room?.traverse((o) => { if (o.isMesh && (re.test(o.name) || re.test(o.parent?.name ?? ''))) out.push(o); }); return out; };
  /** Many small pictures in one draw: a quad per instance (position.xy from -0.5 to 0.5) and the named numbers for each. */
  ctx.cards = (count, numbers, material, order = 0) => {
    const shape = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
    shape.index = quad.index; shape.setAttribute('position', quad.attributes.position); shape.instanceCount = count;
    for (const [name, [size, fill]] of Object.entries(numbers)) {
      const data = new Float32Array(count * size);
      for (let i = 0; i < count; i++) data.set(fill(i), i * size);
      shape.setAttribute(name, new THREE.InstancedBufferAttribute(data, size));
    }
    const mesh = new THREE.Mesh(shape, material);
    Object.assign(mesh, { frustumCulled: false, castShadow: false, receiveShadow: false, renderOrder: order, raycast() {} });
    ctx.bin.push(shape, material);
    return mesh;
  };
  /** A lighter twin for solid pieces: thin varnish and cloth sheen hardly show at this size but cost a phone a third of its
   *  shading time and a shader of their own each. `paint` gives the mesh white vertex colours if it has none, so that painted
   *  and plain pieces share one shader. */
  const twins = new Map();
  ctx.lighten = (mesh, paint) => {
    const m = mesh.material;
    if (Array.isArray(m) || !m.isMeshStandardMaterial || m.transparent || m.transmission > 0 || hooks.has(m)) return m;
    if (paint && !m.map && !m.vertexColors && !mesh.geometry.attributes.color) {
      const n = mesh.geometry.attributes.position.count;
      mesh.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); // three numbers like the painted pieces: four would be a program of its own
    }
    const id = m.uuid + (paint && !m.map ? 'p' : '');
    if (!twins.has(id)) {
      const t = m.isMeshPhysicalMaterial ? THREE.MeshStandardMaterial.prototype.copy.call(new THREE.MeshStandardMaterial(), m) : m.clone();
      if (m.isMeshPhysicalMaterial) { t.defines = { STANDARD: '' }; t.roughness = Math.max(0.3, m.roughness - 0.18 * Math.min(1, m.clearcoat)); }
      if (paint && !m.map) t.vertexColors = true;
      twins.set(id, t); ctx.bin.push(t);
    }
    return (mesh.material = twins.get(id));
  };
  return ctx;
}

// ---- light: sunlight as it falls through shallow water. A small water surface (twelve waves) bends a grid of sun rays; where they
// crowd together it gets bright. That is drawn once per frame into one tiling picture, and every material multiplies the sun
// by it: so the net of light lies on floor, walls, furniture, Muse and creatures alike, respects shadows, and costs two
// small texture reads: the net (8 bits a channel, read much faster than half floats) and its broad swell, kept in a picture of its own of 32 x 32.
function fxLight(ctx) {
  const { THREE, renderer, u, settings: S } = ctx, gl = renderer.getContext();
  const SIZE = 512, GRID = 168, TILE = 4.6;       // picture, rays per side, how many room units one tile covers
  const half = !!(renderer.extensions.has?.('EXT_color_buffer_float') || renderer.extensions.has?.('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const kind = { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };
  const raw = new THREE.WebGLRenderTarget(SIZE, SIZE, { ...kind, minFilter: THREE.LinearFilter });
  const picture = new THREE.WebGLRenderTarget(SIZE, SIZE, { ...kind, type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const broad = new THREE.WebGLRenderTarget(SIZE / 16, SIZE / 16, { ...kind, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter });
  picture.texture.name = 'fx_caustics';
  const gain = half ? 1 : 0.2, GAIN = 1 / 7;          // raw picture and finished picture: how much light a full channel holds
  // Waves: whole numbers of crests per tile so that the picture repeats without a seam. x, z, height, phase.
  const waves = [[4, -1, 1.34, 2.5], [-2, 3, 1.63, 2.5], [3, -8, 0.45, 4.8], [3, 4, 1, 1.7], [-4, -2, 1.18, 5.2], [7, -3, 0.53, 1.2], [-2, 5, 0.89, 4.6], [-1, -8, 0.49, 0.5], [6, 3, 0.64, 3.2], [-4, 2, 1.18, 0.6], [6, -6, 0.45, 3.4], [0, 5, 1, 3.6]];
  const list = waves.map(([x, z, h, p]) => { const k = Math.hypot(x, z); return `W(${x.toFixed(1)},${z.toFixed(1)},${(h / k / k * 0.047).toFixed(6)},${(Math.sqrt(k) * 0.86).toFixed(4)},${p.toFixed(1)})`; }).join('\n');
  const grid = new THREE.PlaneGeometry(1.24, 1.24, GRID, GRID);
  const water = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uT: { value: 0 }, uGain: { value: gain } },
    vertexShader: `uniform float uT; varying vec2 vRay;
#define W(x,z,h,w,p) { float a = 6.2831853 * dot(q, vec2(x, z)) - w * uT + p; q2 += vec2(x, z) * h * sin(a); }
void main() { vec2 q = position.xy + .5, q2 = vec2(0.); vRay = q;
${list}
  gl_Position = vec4((q + q2) * 2. - 1., 0., 1.); }`,
    fragmentShader: `uniform float uGain; varying vec2 vRay;
void main() { vec2 a = dFdx(vRay), b = dFdy(vRay); float light = abs(a.x * b.y - a.y * b.x) * ${(SIZE * SIZE).toFixed(1)};
  gl_FragColor = vec4(vec3(min(light, 7.) * uGain), 1.); }`,
  });
  const sheet = new THREE.Mesh(grid, water); sheet.frustumCulled = false;
  const pond = new THREE.Scene(); pond.add(sheet);
  // The sun is not a point: its disc softens the net a little.
  const soft = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { uRaw: { value: raw.texture } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2., 0., 1.); }',
    fragmentShader: `uniform sampler2D uRaw; varying vec2 vUv;
void main() { vec2 a = vec2(1.25, .5) / ${SIZE.toFixed(1)}, b = vec2(1.1, 2.6) / ${SIZE.toFixed(1)};
  float s = texture2D(uRaw, vUv).r * .16, n = 0., f = 0.;
  n += texture2D(uRaw, vUv + a).r + texture2D(uRaw, vUv - a).r + texture2D(uRaw, vUv + vec2(-a.y, a.x)).r + texture2D(uRaw, vUv + vec2(a.y, -a.x)).r;
  f += texture2D(uRaw, vUv + b).r + texture2D(uRaw, vUv - b).r + texture2D(uRaw, vUv + vec2(-b.y, b.x)).r + texture2D(uRaw, vUv + vec2(b.y, -b.x)).r;
  gl_FragColor = vec4(vec3(s + n * .13 + f * .08) * ${(GAIN / gain).toFixed(3)}, 1.); }` });
  const few = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: { uNet: { value: picture.texture } }, vertexShader: soft.vertexShader,
    fragmentShader: 'uniform sampler2D uNet; varying vec2 vUv; void main() { gl_FragColor = vec4(min(textureLod(uNet, vUv, 4.2).r * 2., 1.)); }' }); // 0 to 3.5 instead of 0 to 7: finer steps
  const haze = new THREE.Scene(), pane = new THREE.PlaneGeometry(1, 1), film = new THREE.Mesh(pane, soft); film.frustumCulled = false; haze.add(film);
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  u.uCaustics = { value: picture.texture }; u.uSwell = { value: broad.texture };
  u.uFxSun = { value: new THREE.Vector3(0.35, 0.89, 0.27) };
  u.uFxLight = { value: new THREE.Vector4() };       // strength, shade, tint, 1 / tile
  u.uFxDrift = { value: new THREE.Vector4() };       // slow wandering of the two layers
  u.uFxGain = { value: 1 / GAIN };
  // the floating lamps (lamp.js): soft light without shadows on whatever is near
  const lampAt = (u.uFxLampAt = { value: [] }), lampLight = (u.uFxLampLight = { value: [] });
  const lampHead = (n) => (n ? `uniform vec4 uFxLampAt[${n}]; uniform vec3 uFxLampLight[${n}];
vec3 fxLamps(vec3 nor) { vec3 sum = vec3(0.);
  for (int i = 0; i < ${n}; i++) { vec3 d = uFxLampAt[i].xyz - vFxW; float q = dot(d, d), r = q / (uFxLampAt[i].w * uFxLampAt[i].w), fall = 1. - r;
    if (fall > 0.) sum += uFxLampLight[i] * fall * fall * (q + .25) / ((q + .9) * (1. + .27 * q)) * max(0., (dot(nor, (viewMatrix * vec4(d, 0.)).xyz) / sqrt(q + 1e-4) + .3) / 1.3); }
  return sum; }
` : '');
  const head = `uniform sampler2D uCaustics, uSwell; uniform vec3 uFxSun; uniform vec4 uFxLight, uFxDrift; uniform float uFxGain; varying vec3 vFxW;
// x: the net of light (1 on average), y: the broad swell behind it
vec2 fxNet() {
  vec2 p = (vFxW.xz - uFxSun.xz * (vFxW.y / max(uFxSun.y, .25))) * uFxLight.w;
  float fine = texture2D(uCaustics, p + uFxDrift.xy, .35).r;
  float swell = texture2D(uSwell, mat2(.83, -.56, .56, .83) * p * .31 + uFxDrift.zw).r;
  return vec2(fine * uFxGain, swell * 3.5);
}
`;
  const begin = THREE.ShaderChunk.lights_fragment_begin
    .replace(/(IncidentLight directLight;)/, `$1
	vec2 fxC = fxNet();
	float fxSwell = 1. + (fxC.y - 1.) * 1.5;
	float fxN = (fxC.x - 1.) * .8 * fxSwell + (fxSwell - 1.) * .9;
	vec3 fxSunView = normalize((viewMatrix * vec4(uFxSun, 0.)).xyz);`)
    .replace(/(getDirectionalLightInfo\([^;]+;)/, `$1
		if (dot(directLight.direction, fxSunView) > .998) {
			float fxLow = 1. + .75 * smoothstep(.75, .15, dot(geometryNormal, fxSunView));   // walls catch the sun at a slant: keep the net readable there
			directLight.color *= max(vec3(.12), 1. + uFxLight.x * fxLow * fxN * (fxN > 0. ? vec3(1.02, 1., .93) : vec3(1.12, .98, .9)));
		}`)
    .replace(/(vec3 irradiance = getAmbientLightIrradiance\([^;]+;)/, `$1`)
    .replace(/(vec3 iblIrradiance = vec3\( 0\.0 \);)/, `$1`);
  const after = `#include <lights_fragment_maps>
	#if defined( RE_IndirectDiffuse )
		irradiance *= mix(vec3(1.), vec3(.86, 1., 1.07), uFxLight.z) * max(.3, 1. + uFxLight.y * fxN);
		/*lamps*/
	#endif`;
  const seen = new WeakSet();
  function dress(m) {
    if (!m || seen.has(m)) return; seen.add(m);
    if (m.userData.fxOwn || m.isShaderMaterial || m.isMeshBasicMaterial || m.isRawShaderMaterial || !m.isMaterial || m.isPointsMaterial || m.isLineBasicMaterial || m.isSpriteMaterial || m.isShadowMaterial) return;
    const n = ctx.lamps?.length ?? 0;
    ctx.hook(m, 'fxLight' + n, (s) => {
      if (!s.fragmentShader.includes('#include <lights_fragment_begin>')) return;
      for (const k of ['uCaustics', 'uSwell', 'uFxSun', 'uFxLight', 'uFxDrift', 'uFxGain', ...(n ? ['uFxLampAt', 'uFxLampLight'] : [])]) s.uniforms[k] = u[k];
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFxW;')
        .replace('#include <project_vertex>', `#include <project_vertex>
	{ vec4 fxW = vec4(transformed, 1.);
	#ifdef USE_INSTANCING
	fxW = instanceMatrix * fxW;
	#endif
	vFxW = (modelMatrix * fxW).xyz; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + head + lampHead(n))
        .replace('#include <lights_fragment_begin>', begin).replace('#include <lights_fragment_maps>', n ? after.replace('/*lamps*/', 'irradiance += fxLamps(geometryNormal);') : after);
    });
  }
  const sunAt = new THREE.Vector3(), sunTo = new THREE.Vector3(), clear = new THREE.Color();
  let phase = 0, last = null;
  ctx.steps.push((dt, t) => {
    const L = S.light;
    if (ctx.lamps?.length && !lampAt.value.length) { lampAt.value = ctx.lamps.map((l) => l.at); lampLight.value = ctx.lamps.map((l) => l.light); }
    phase += (last === null ? t : t - last) * L.speed * 0.78; last = t;
    if (ctx.sun) { ctx.sun.getWorldPosition(sunAt); ctx.sun.target.getWorldPosition(sunTo); u.uFxSun.value.subVectors(sunAt, sunTo).normalize(); }
    u.uFxLight.value.set(0.52 * L.strength, 0.24 * L.shade, 0.7 * L.tint, 1 / (TILE * L.scale));
    u.uFxDrift.value.set(phase * 0.004, phase * 0.0026, phase * -0.006, phase * 0.0045);
    water.uniforms.uT.value = phase;
    const target = renderer.getRenderTarget(), auto = renderer.autoClear, alpha = renderer.getClearAlpha(), shadows = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate, xr = renderer.xr.enabled;
    renderer.getClearColor(clear);
    renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false;
    renderer.setClearColor(0, 1); renderer.autoClear = true;
    renderer.setRenderTarget(raw); renderer.render(pond, eye);
    renderer.setRenderTarget(picture); film.material = soft; renderer.render(haze, eye);
    renderer.setRenderTarget(broad); film.material = few; renderer.render(haze, eye);
    renderer.setRenderTarget(target); renderer.setClearColor(clear, alpha); renderer.autoClear = auto; renderer.shadowMap.autoUpdate = shadows; renderer.shadowMap.needsUpdate = need; renderer.xr.enabled = xr;
  });
  ctx.bin.push(raw, picture, broad, grid, water, pane, soft, few);
  return { add(root) { root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) dress(m); }); }, texture: picture.texture };
}

/** The grain of clouds and waves: numbers only, always the same. A Worker may make it in advance (made.grain). */
export const made = { grain: null };
const grainHash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function seaGrain() {
  const N = 256, grain = new Uint8Array(N * N * 4), hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const lump = (x, y, px, py, s) => { const X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y, f = a * a * (3 - 2 * a), g = b * b * (3 - 2 * b), at = (i, j) => hash((X + i + px) % px, (Y + j + py) % py, s);
    return (at(0, 0) * (1 - f) + at(1, 0) * f) * (1 - g) + (at(0, 1) * (1 - f) + at(1, 1) * f) * g; };
  const puff = (x, y, n, s) => { const X = Math.floor(x * n), Y = Math.floor(y * n); let best = 9; // distance to the nearest of scattered points: round heads of cloud
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const a = (X + i + n) % n, b = (Y + j + n) % n, k = (b * 64 + a) * 2; const dx = X + i + spots[s][k] - x * n, dy = Y + j + spots[s][k + 1] - y * n; best = Math.min(best, dx * dx + dy * dy); }
    return 1 - Math.min(1, Math.sqrt(best)); };
  const spots = [81, 82, 83].map((s) => Float32Array.from({ length: 64 * 64 * 2 }, (_, k) => hash(k >> 1, k & 1, s)));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N; let r = 0, g = 0.58 * puff(x, y, 10, 0) + 0.29 * puff(x, y, 21, 1) + 0.16 * puff(x, y, 43, 2), b = 0, a = 0.5, k = (j * N + i) * 4;
    for (let o = 0, f = 4; o < 5; o++, f *= 2, a *= 0.52) { r += a * lump(x * f, y * f, f, f, 11 + o); }
    for (let o = 0, f = 6, c = 0.5; o < 4; o++, f *= 2, c *= 0.58) b += c * lump(x * f, y * f * 2, f, f * 2, 51 + o);
    grain[k] = r * 255; grain[k + 1] = g * 255; grain[k + 2] = b * 1.02 * 255; grain[k + 3] = lump(x * 128, y * 128, 128, 128, 71) * 255;
  }
  return grain;
}

// ---- sea: the world outside the window, drawn on the pane itself. The shader takes the line of sight and shifts every layer
// (sky, island, boats, water, beach, grass) by its own depth, softly limited: so the horizon always sits well in the opening,
// from above, from the side or straight ahead, and things still slide against each other when the camera turns. One draw call.
// The boats, the island, the gulls, the dolphin and the grass are pictures inside the sea_backdrop texture (room_sea_sprites.py).
function fxSea(ctx) {
  const { THREE, u, settings: S } = ctx, set = (S.sea ??= { boats: 1, waves: 1 });
  ctx.api ??= {};
  const pane = ctx.find(/^sea_backdrop/)[0], atlas = pane && (pane.material.emissiveMap ?? pane.material.map), pic = atlas?.image;
  if (!pic || Math.abs((pic.width ?? 0) / (pic.height || 1) - 1.5) > 0.01) { ctx.api.sky = () => {}; return null; } // the old painted backdrop: leave it
  const AW = 1536, AH = 1024, W = 3.1, H = 3.3;   // the opening: 3.1 wide, 3.3 high (room.py WIN)
  const CELLS = { yacht: [[0, 0, 336, 512], [336, 0, 320, 512], [656, 0, 272, 512], [928, 0, 208, 512], [1136, 0, 176, 512]], boat: [1312, 0, 224, 256], dolphin: [1312, 256, 224, 160],
    still: [0, 512, 480, 512], island: [480, 512, 640, 160], grass: [1120, 512, 416, 256], gull: [[480, 680, 176, 112], [656, 680, 176, 112], [832, 680, 176, 112], [480, 800, 176, 112], [656, 800, 176, 112]] };
  const v4 = (a = [0, 0, 0, 0]) => new THREE.Vector4(...a), smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ---------- one small tiling picture of noise for clouds and waves. r: soft lumps, g: rounded heaps, b: long crests, a: fine grain
  const N = 256, grain = made.grain ?? seaGrain(), hash = grainHash; made.grain = null;
  const noise = new THREE.DataTexture(grain, N, N, THREE.RGBAFormat); noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true; noise.needsUpdate = true; ctx.bin.push(noise);

  const colour = () => ({ value: new THREE.Color() }), val = (v = 0) => ({ value: v });
  const U = {
    uAtlas: val(atlas), uNoise: val(noise), uNet: u.uCaustics ?? val(noise), uNetOn: val(u.uCaustics ? 1 : 0), uNetGain: u.uFxGain ?? val(1),
    uAxX: val(new THREE.Vector3(1, 0, 0)), uAxY: val(new THREE.Vector3(0, 1, 0)), uAxZ: val(new THREE.Vector3(0, 0, 1)), uHold: val(new THREE.Vector3(0, 0, 0)),
    uT: val(), uDrift: val(v4()), uWaves: val(1),
    uTop: colour(), uLow: colour(), uFar: colour(), uMid: colour(), uNear: colour(), uTint: colour(), uLit: colour(), uShade: colour(), uSand: colour(),
    uSun: val(v4()),      // x of the light on the water, its strength, its warmth, night 0..1
    uAir: val(v4()),      // cloud, rain, snow, fog
    uFlash: val(0), uMoon: val(new THREE.Vector3(1.72, 2.78, 0)),
    uBoat: val(v4()), uBoatB: val(v4()), uBoatC: val(v4()), uBoatM: val(v4()), uCellA: val(v4()), uCellB: val(v4()),        // yacht: x, y, size, facing / tilt, blend, wake, heading
    uSmall: val(v4()), uDolphin: val(v4()), uSplash: val(v4()),
    uGull: val([v4(), v4(), v4()]), uGullA: val([v4(), v4(), v4()]), uGullB: val([v4(), v4(), v4()]), uGullM: val(new THREE.Vector3()),
  };
  const f = (n) => Number(n).toFixed(4), cell = (c) => `vec4(${c.map((n) => n.toFixed(1)).join(',')})`;
  const pane2 = new THREE.ShaderMaterial({
    name: 'fx_sea', uniforms: U, toneMapped: false,
    vertexShader: `varying vec2 vP; varying vec3 vW;
void main() { vP = (vec2(uv.x * ${f(AW)}, uv.y * ${f(AH)}) - vec2(${f(CELLS.still[0])}, ${f(CELLS.still[1])})) / vec2(${f(CELLS.still[2])}, ${f(CELLS.still[3])});
  vP = vec2(vP.x, 1. - vP.y) * vec2(${f(W)}, ${f(H)}); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `precision highp float;
uniform sampler2D uAtlas, uNoise, uNet; uniform float uNetOn, uNetGain, uT, uWaves, uFlash; uniform vec3 uAxX, uAxY, uAxZ, uHold, uMoon, uGullM;
uniform vec3 uTop, uLow, uFar, uMid, uNear, uTint, uLit, uShade, uSand; uniform vec4 uDrift, uSun, uAir, uBoat, uBoatB, uBoatC, uBoatM, uCellA, uCellB, uSmall, uDolphin, uSplash, uGull[3], uGullA[3], uGullB[3];
varying vec2 vP; varying vec3 vW;
const float HZ = 1.76, SHORE = .60;                 // horizon and water's edge, seen straight ahead
float gPix;                                          // room units per screen pixel, for picking the right size of picture
float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec4 pic(vec4 c, vec2 px, float perUnit) {           // px: place inside the cell in its own pixels, y up
  if (px.x < 1. || px.y < 0. || px.x > c.z - 1. || px.y > c.w - 1.) return vec4(0.);
  return textureLod(uAtlas, (c.xy + vec2(px.x, c.w - px.y)) / vec2(${f(AW)}, ${f(AH)}), max(0., log2(perUnit * gPix) - .35));
}
float gNoise(float f) { return max(0., log2(256. * f * gPix)); }       // the same for the noise, where the graphics chip can't work it out
vec2 hull(vec2 px, float k, vec2 mast) { // draws a picture to the width and the lean of the heading in between: its mast falls on the other one's
  float up = max(0., px.y - 60.) / 440.; vec2 now = mix(uBoatM.xy, uBoatM.zw, uBoatB.y);
  return vec2((px.x - now.x - now.y * up) * k + mast.x + mast.y * up, px.y); }
void over(inout vec3 a, vec4 b) { a = mix(a, b.rgb, b.a); }
mat2 rot(float a) { float s = sin(a), c = cos(a); return mat2(c, s, -s, c); }

void main() {
  vec3 d = isOrthographic ? -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(vW - cameraPosition);
  vec3 l = vec3(dot(d, uAxX), dot(d, uAxY), max(.08, -dot(d, uAxZ)));
  vec2 slope = uHold.z > .5 ? uHold.xy : l.xy / l.z;
  vec2 g = vec2(.50 * tanh(slope.x / .50), .37 * tanh(slope.y * .85));   // how far a layer one unit behind the pane slides
  vec2 p = vP, dx = dFdx(p), dy = dFdy(p);
  gPix = sqrt(abs(dx.x * dy.y - dx.y * dy.x)) + 1e-5;
  float cloud = uAir.x, night = uSun.w, fog = uAir.w;
  vec2 far = p + g * 1.2;                             // sky, island
  float hy = HZ - g.y * 1.2;                          // the horizon on the pane
  vec3 col;
  vec3 low = uLow;

  if (p.y > hy - .012) {
    // ---- sky
    float up = max(0., p.y - hy), k = up / 1.62;
    col = mix(low, uTop, 1. - exp(-k * 2.4));
    float glow = exp(-length((far - vec2(uSun.x, HZ + .02)) * vec2(.62, 1.5)) * 2.1) * uSun.z;
    col += vec3(1., .46, .20) * glow * (1. - cloud * .8);
    if (night > .02) {
      vec2 sq = far * 15., id = floor(sq); float r = h2(id);
      vec2 o = fract(sq) - vec2(.2 + .6 * h1(r * 91.), .2 + .6 * h1(r * 57.));
      float star = step(.80, r) * smoothstep(.055 + .05 * r + gPix * 15., .0, length(o)) * (.35 + .9 * h1(r * 23.)) * (.55 + .45 * sin(uT * (1. + 2. * h1(r * 7.)) + r * 40.));
      col += vec3(.85, .92, 1.) * star * night * (1. - cloud) * smoothstep(.05, .6, k) * 1.25;
      float m = length(far - uMoon.xy), disc = smoothstep(.150 + gPix, .150 - gPix, m);
      float spots = .86 + .14 * texture2D(uNoise, far * .55 + .2).r * 1.6;
      col += vec3(.55, .68, .95) * exp(-m * 4.2) * .55 * night * (1. - .75 * cloud);
      col = mix(col, vec3(1., .96, .84) * spots, disc * smoothstep(.35, .9, night) * (1. - .8 * cloud));
    }
    // clouds: heaps with a flat foot, lit from the upper left; more of them and greyer as the weather turns
    vec2 c = vec2(far.x * .115 + uDrift.x, (far.y - HZ) * .20 * (1. + .5 * exp(-k * 2.)));
    vec4 a = texture2D(uNoise, c * vec2(.62, .74) + vec2(.13, .41)), b = texture2D(uNoise, c * 1.25 + vec2(uDrift.y * .3, .0)), o = texture2D(uNoise, c * 1.25 + vec2(uDrift.y * .3 - .011, .015));
    float foot = smoothstep(.05, .20, k) * (1. - .55 * smoothstep(.62, 1.2, k) * (1. - cloud));
    float heap = a.r + (b.g - .5) * .30 - (1. - foot) * .30 * (1. - cloud * .95), thr = mix(.600, .26, cloud);
    float body = smoothstep(thr, thr + mix(.045, .22, cloud), heap), thick = smoothstep(thr, thr + .24, heap);
    float sun = clamp(.74 + (b.g - o.g) * 1.9 - .34 * thick * (1. - smoothstep(.1, .9, k)) + .16 * (1. - thick), 0., 1.);
    vec3 cc = mix(uShade, uLit, mix(sun, .30 + .5 * sun + (b.r - .5) * .7, cloud * .8));
    col = mix(col, cc, body * mix(.95, .97, cloud));
    col = mix(col, low, (.55 * exp(-k * 9.) + fog * .85 * exp(-k * 1.6)) * (1. - .3 * night));
    col += vec3(.7, .78, 1.) * uFlash * (.35 + .65 * b.r);
    // the island, a little hazy
    vec2 ip = (far - vec2(-.42, HZ)) / .00305 + vec2(0., 3.);
    vec4 isl = pic(${cell(CELLS.island)}, ip, 328.);
    if (isl.a > .003) { isl.rgb = mix(isl.rgb * uTint, low, .20 + .10 * cloud + .62 * fog); isl.a *= 1. - .55 * fog; over(col, isl); }
    float beam = pow(max(0., sin(uT * .9)), 24.) * night;
    col += vec3(1., .85, .55) * (exp(-length(far - vec2(1.243, HZ + .205)) * 30.) * (.35 + 1.6 * beam)) * night;
  }
  if (p.y < hy + .012) {
    // ---- water
    float wash = .035 * sin(p.x * 1.9 + .6) + .018 * sin(p.x * 4.3 + 2.);
    float by = SHORE - g.y * .5 + wash;               // the water's edge on the pane
    float q = clamp((hy - p.y) / (hy - by), 0., 1.6), z = 1. / (min(q, 1.) + .040);
    float wx = p.x - 1.55 + g.x * mix(1.2, .5, min(q, 1.));
    vec2 w = vec2(wx * z * .30, z * .55);
    vec3 n1 = texture2D(uNoise, w * vec2(.36, .50) + vec2(uDrift.z, -uDrift.w)).rgb, n2 = texture2D(uNoise, w * vec2(1.05, 1.55) + vec2(-uDrift.z * 1.6, -uDrift.w * 2.1)).rgb;
    float swell = (n1.b - .47) + .62 * (n2.b - .47);
    vec3 sea = mix(uFar, uMid, smoothstep(.02, .42, q + swell * .10)); sea = mix(sea, uNear, smoothstep(.40, 1.02, q + swell * .16));
    sea *= 1. + swell * uWaves * mix(.55, .95, smoothstep(0., .5, q)) * (1. + .5 * uAir.y);
    sea = mix(sea, low, .38 * exp(-q * 15.) + .10 * smoothstep(.12, .3, swell) + fog * .8 * exp(-q * 2.2));
    if (uNetOn > .5 && q > .45) { float net = texture2D(uNet, w * vec2(.62, .95) + swell * .05).r * uNetGain; sea *= 1. + (min(net, 3.) - 1.) * .26 * smoothstep(.45, .95, q) * (1. - night) * (1. - .75 * cloud); }
    // glitter: small level flashes, thick below the sun or the moon
    float lx = p.x + g.x * mix(1.2, .5, min(q, 1.)), path = exp(-pow((lx - mix(uSun.x, uMoon.x, night)) / (.20 + .55 * q + .55 * (1. - night)), 2.));
    vec2 sp = vec2(wx * z * 1.05, z * 2.1); float tw = texture2D(uNoise, sp * vec2(.31, .85) + vec2(uDrift.y * 9., -uDrift.w * 3.)).a * .62 + n2.b * .55;
    float glint = smoothstep(.80 - .10 * path, .93 - .06 * path, tw) * (.16 + .84 * path) * smoothstep(1.05, .55, q) * smoothstep(0., .035, q);
    sea += mix(vec3(1., .98, .90), vec3(.75, .85, 1.), night) * glint * uSun.y * (1. - .85 * cloud);
    float caps = smoothstep(.17, .30, swell) * smoothstep(.06, .30, q) * smoothstep(.95, .6, q) * (.18 + .55 * max(uAir.y, uFlash)) * uWaves;
    vec3 white = mix(vec3(.96, .99, 1.), uTint * 1.05, .75);
    sea = mix(sea, white, caps);
    if (uAir.y > .01 && q > .1) { // rings of rain on the water
      vec2 rq = vec2(wx * z, z * 1.9) * 4.4, id = floor(rq); float ph = fract(uT * 1.4 + h2(id)); vec2 o = fract(rq) - .5 - .3 * (vec2(h2(id + 3.), h2(id + 7.)) - .5);
      sea += white * .32 * uAir.y * (1. - ph) * smoothstep(.06, .0, abs(length(o) - ph * .34)) * step(ph * .34 + .06, .5) * smoothstep(.1, .4, q);
    }
    vec3 wcol = sea;
    if (q > .55 && q < 1.05) for (int i = 0; i < 2; i++) { // the next crests roll in: a dark face, a bright lip, lace trailing behind it
      float n = uT / 9. + .62 + float(i) * .5, cph = fract(n), at = mix(.60, 1.0, cph) + .022 * sin(p.x * 2.1 + float(i) * 2.) + .030 * (n1.r - .5), e = q - at, power = smoothstep(0., .35, cph) * smoothstep(1., .86, cph);
      wcol *= 1. - .16 * power * smoothstep(.0, .012, e) * smoothstep(.055, .012, e);
      if (e > -.12 && e < .012) {
        float torn = smoothstep(.40, .58, textureLod(uNoise, vec2(wx * .42 + float(i) * .3, .13 + floor(n) * .37), gNoise(.42)).r + .10 * power);
        float lip = smoothstep(.010, .003, abs(e)) * torn, trail = smoothstep(.0, -.012, e) * smoothstep(-.10 * cph - .02, -.0, e) * smoothstep(.50, .66, n2.r + .06) * torn;
        wcol = mix(wcol, white, power * clamp(lip * .85 + trail * .75, 0., 1.));
      }
    }
    col = mix(p.y > hy ? col : wcol, wcol, smoothstep(hy + gPix, hy - gPix, p.y));
    // ---- beach. The wave runs up fast, stops, slides back; two of them in turn
    float s = (by - p.y) / .34;                        // 0 at the water's edge, 1 a good step up the sand
    if (s > -.40) {
      vec3 sand = uSand * (.97 + .10 * (n1.r - .5) + .05 * (textureLod(uNoise, vec2(wx * 1.9, p.y * 2.4), gNoise(2.2)).a - .5));
      float lace = textureLod(uNoise, vec2(wx * .55, s * .5) + vec2(0., uDrift.w), gNoise(1.)).r, foam = 0., film = 0.;
      for (int i = 0; i < 2; i++) {
        float n = uT / 9. + float(i) * .5, ph = fract(n), run = ph < .34 ? 1. - pow(1. - ph / .34, 2.2) : 1. - pow((ph - .34) / .66, 1.7);
        float reach = run * (.36 + .16 * sin(p.x * 1.3 + float(i) * 2.4 + floor(n) * 1.7)) + (lace - .5) * .16 * run, back = smoothstep(.30, .95, ph);
        film = max(film, smoothstep(.012, -.03, s - reach) * (1. - .5 * back));
        foam = max(foam, smoothstep(.055, .0, abs(s - reach + .012)) * (1. - .65 * back) + smoothstep(.0, -.30, s - reach) * smoothstep(-.42, -.02, s - reach) * smoothstep(.50 + .22 * back, .72, lace + .10) * .75 * (1. - back));
      }
      float wet = smoothstep(.62, .30, s + (lace - .5) * .2);
      sand *= mix(1., .80, wet); sand = mix(sand, low, wet * .14);
      col = mix(col, mix(sand, mix(sand, uNear, .55), film), smoothstep(-.10, .02, s));
      col = mix(col, white, clamp(foam, 0., 1.) * .92 * smoothstep(-.35, -.05, s));
    }
  }

  vec3 lampGlow = vec3(1., .74, .38);
  // ---- the small boat far off
  { vec2 b = p + g * 1.12 - uSmall.xy; float per = 38. / uSmall.z; vec2 px = vec2(b.x * uSmall.w, b.y) * per; px = rot(-.035 * sin(uT * 1.1)) * px;
    if (uSmall.z > 0. && abs(px.x) < 130. && px.y > -60. && px.y < 260.) {
      vec4 c = pic(${cell(CELLS.boat)}, px + vec2(108., 15.), per); c.rgb = mix(c.rgb * uTint, low, .16 + .6 * fog); c.a *= smoothstep(-2., 2., px.y - 1.5 * sin(px.x * .12 + uT)) * (1. - .4 * fog); over(col, c);
      col = mix(col, white3(uTint), .40 * smoothstep(5., 0., abs(px.y + 1.)) * smoothstep(100., 60., abs(px.x)));
      col += lampGlow * night * exp(-length(px - vec2(-20., 60.)) * .09) * .8; } }
  // ---- the yacht: two neighbouring headings blended while she turns, a wobbling mirror image, bow wave and wake
  { vec2 b = p + g * uBoatB.w - uBoat.xy; float per = 37. / uBoat.z; vec2 px = vec2(b.x * uBoat.w, b.y) * per;
    if (uBoat.z > 0. && abs(px.x) < 900. && px.y > -190. && px.y < 520.) {
      float side = smoothstep(.15, .9, uBoatB.z);
      if (px.y < 14.) {
        vec2 m = vec2(px.x + (5. + .10 * -px.y) * sin(px.y * .16 + uT * 2.1) + 5. * sin(px.y * .07 - uT * 1.3), -px.y * 1.7);
        vec4 c = pic(uCellA, hull(m, uBoatC.x, uBoatM.xy) + vec2(uCellA.z * .5, 20.), per); c.rgb *= uTint * .92; c.a *= .34 * smoothstep(-185., -8., px.y); over(col, c);
        float tail = smoothstep(120., 170., px.x) * smoothstep(860., 170., px.x) * smoothstep(5. + .035 * px.x, 0., abs(px.y + 2. + .012 * px.x)) * side;
        col = mix(col, white3(uTint), .38 * tail * smoothstep(.34, .62, textureLod(uNoise, vec2(px.x * .0045 + uT * .02, px.y * .012), 0.).r + .10 * smoothstep(500., 150., px.x)));
      }
      vec2 r = rot(uBoatB.x) * px;
      vec4 c = pic(uCellA, hull(r, uBoatC.x, uBoatM.xy) + vec2(uCellA.z * .5, 20.), per);
      if (uBoatB.y > .003) { vec4 e = pic(uCellB, hull(r, uBoatC.y, uBoatM.zw) + vec2(uCellB.z * .5, 20.), per); float al = mix(c.a, e.a, uBoatB.y); c = vec4(mix(c.rgb * c.a, e.rgb * e.a, uBoatB.y) / max(al, .001), al); }
      float line = 2.5 * sin(px.x * .055 + uT * 1.7) + 1.5 * sin(px.x * .13 - uT * 2.3);
      c.a *= smoothstep(-1.5, 2.5, px.y - line); c.rgb = mix(c.rgb * uTint, low, .02 + .5 * fog); over(col, c);
      float hw = uBoatC.z, bow = smoothstep(9., 0., abs(px.y - line + 1.)) * smoothstep(hw + 14., hw - 20., abs(px.x)); bow += .9 * smoothstep(16., 0., length((px - vec2(-hw * .93, 3.)) * vec2(.55, 1.))) * side;
      col = mix(col, white3(uTint), .62 * clamp(bow, 0., 1.));
      if (night > .02) { col += lampGlow * night * (1.4 * exp(-length(r - vec2(-28., 462.)) * .16) + .9 * smoothstep(8., 2., abs(r.y - 46.)) * smoothstep(58., 40., abs(r.x + 22.)) * side + .30 * exp(-length(vec2(px.x * .02, (px.y + 40.) * .02)) * 1.6)); }
    } }
  // ---- a dolphin's leap and the two splashes
  if (uSplash.w > 0. || uDolphin.w > 0.) {
    vec2 b = p + g * .9; float per = 520.;
    if (uDolphin.w > 0.) { vec2 px = rot(uDolphin.z) * ((b - uDolphin.xy) * vec2(uSplash.z, 1.)) * per; vec4 c = pic(${cell(CELLS.dolphin)}, px + vec2(108., 92.), per); c.rgb *= uTint; c.a *= smoothstep(uSplash.y - .004, uSplash.y + .012, b.y); over(col, c); }
    for (int i = 0; i < 2; i++) { float age = i == 0 ? uSplash.w : uSplash.w - uDolphin.w; if (age > 0. && age < 1.) {
      vec2 o = b - vec2(uSplash.x + (i == 0 ? 0. : -.46 * uSplash.z), uSplash.y); float r = .03 + .13 * age;
      float ring = smoothstep(.016, .0, abs(length(o * vec2(1., 3.4)) - r)), jet = smoothstep(.055, .0, abs(o.x) - .02 * age) * step(0., o.y) * smoothstep(.13 * sin(age * 3.1), .0, o.y) * step(.42, h2(floor(o * 95.) + floor(age * 14.)));
      col = mix(col, white3(uTint), clamp(ring * .7 + jet * .9, 0., 1.) * (1. - age)); } }
  }
  // ---- gulls
  for (int i = 0; i < 3; i++) if (uGull[i].z > 0.) { vec4 q = uGull[i]; vec2 b = p + g * .85 - q.xy; float per = 176. / q.z; vec2 px = rot(q.w) * (vec2(b.x * uGullM[i], b.y) * per);
    if (abs(px.x) < 90. && abs(px.y) < 60.) { vec4 A = uGullA[i], B = uGullB[i]; float m = fract(A.x); vec4 c = pic(vec4(A.y, A.z, 176., 112.), px + vec2(88., 48.), per), e = pic(vec4(B.y, B.z, 176., 112.), px + vec2(88., 48.), per);
      float al = mix(c.a, e.a, m); c = vec4(mix(c.rgb * c.a, e.rgb * e.a, m) / max(al, .001), al); c.rgb = mix(c.rgb * uTint, low, .08 + .4 * fog); over(col, c); } }
  // ---- grass on the dune right below the window, leaning in the wind
  { vec2 b = p + g * .25 - vec2(.36, -.04); float bend = (.045 * sin(uT * 1.3 + b.x * 1.6) + .022 * sin(uT * 2.9 + b.x * 4.)) * (1. + 1.4 * uAir.y); b.x -= bend * b.y * b.y; 
    vec4 c = pic(${cell(CELLS.grass)}, b * 268., 268.); c.rgb *= uTint; over(col, c);
    vec2 e = p + g * .22 - vec2(3.12, -.16); e.x -= bend * e.y * e.y; c = pic(${cell(CELLS.grass)}, vec2(-e.x, e.y) * 330., 330.); c.rgb *= uTint * .96; over(col, c); }

  // ---- weather in the air
  if (uAir.y > .01) for (int i = 0; i < 2; i++) { float n = float(i), k = 9. + 7. * n; vec2 r = vec2((p.x + g.x * (.3 + .4 * n)) * k + p.y * (1.1 + .3 * n), p.y * (.9 + .5 * n) + uT * (3.4 + 1.2 * n)); vec2 id = floor(r); float a = h2(id + n * 17.);
      r.x += .6 * (h2(vec2(id.x, 3.)) - .5); r.y = fract(r.y + h1(id.x)); float line = smoothstep(.055 + gPix * k, .0, abs(fract(r.x) - .5)) * smoothstep(.0, .25, r.y) * smoothstep(.62, .3, r.y); col = mix(col, mix(low, vec3(1.), .45), line * step(.35, a) * uAir.y * .42); }
  if (uAir.z > .01) for (int i = 0; i < 3; i++) { float n = float(i), k = 2.6 + 2.0 * n; vec2 r = (p + g * (.2 + .35 * n)) * k + vec2(.55 * sin(uT * .7 + p.y * 1.7 + n * 2.), uT * (.62 + .22 * n)); vec2 id = floor(r); vec2 o = fract(r) - .5 - .55 * (vec2(h2(id + n), h2(id + 9. + n)) - .5);
      col = mix(col, mix(vec3(1.), uTint, night * .7), smoothstep(.030 + .040 * h2(id + 2.), .012, length(o)) * step(1. - .85 * uAir.z, h2(id + 5.)) * .92); }

  // ---- the pane sits in a thick wall: a soft shade along the frame, and the faintest sheen on the glass
  vec2 a = vec2(p.x, p.y), c = vec2(${f(W - 1.5)}, ${f(H - 1.5)}); float edge = min(min(a.x, a.y), min(${f(W)} - a.x, ${f(H)} - a.y)); if (a.x > c.x && a.y > c.y) edge = min(edge, 1.5 - length(a - c));
  col *= mix(.74, 1., smoothstep(-.02, .26, edge)) * mix(.90, 1., smoothstep(0., .5, ${f(H)} - a.y));
  float sheen = p.x * .8 + p.y * .55 - slope.x * .9; col += (1. - .8 * night) * .035 * (smoothstep(.0, .05, sheen - 2.35) * smoothstep(.55, .5, sheen - 2.35) + smoothstep(.0, .05, sheen - 3.0) * smoothstep(.16, .11, sheen - 3.0));
  gl_FragColor = vec4(max(col, 0.), 1.);
  #include <colorspace_fragment>
}`.replace('void over(', 'vec3 white3(vec3 t) { return mix(vec3(.96, .99, 1.), t * 1.05, .75); }\nvoid over('),
  });
  pane.material = pane2; pane.castShadow = pane.receiveShadow = false; ctx.bin.push(pane2);
  for (const g of ctx.find(/^window_glass/)) g.visible = false;   // the sheen is in the picture: a second clear layer would only grey it

  // ---------- weather and hour
  const KEYS = [ // hour: sky above, sky at the horizon, far, middle and shallow water, light on things, clouds lit and shaded, sand | light on the water, warmth, night, where it comes from
    [0, 0x0b1a40, 0x2a4a7a, 0x0d2347, 0x163b60, 0x2b6276, 0x52699a, 0x6179a6, 0x22355f, 0x8d8a90, 0.75, 0, 1, 2.1], [4.6, 0x0f2047, 0x35517f, 0x10284d, 0x1a4166, 0x30687a, 0x586f9e, 0x6c82ab, 0x283b66, 0x908d92, 0.6, 0, 1, 2.1],
    [5.9, 0x6d8cc6, 0xffd2b4, 0x4a78a6, 0x77a3b8, 0xb8cbbf, 0xf0c9b8, 0xffd9c2, 0x9d9cc0, 0xf0dcc6, 0.8, 0.55, 0.08, 2.5], [7.6, 0x64acdf, 0xe9f3ee, 0x3486bb, 0x44a9c9, 0x98dccd, 0xfff6e6, 0xfffaf0, 0xb7cde0, 0xf6e8cc, 0.9, 0.08, 0, 2.0],
    [10, 0x5ca8da, 0xd9eff7, 0x3682b4, 0x42a8c6, 0x95dfd0, 0xffffff, 0xffffff, 0xb4d0e4, 0xf7e9cd, 0.85, 0, 0, 1.5], [15, 0x5ca8da, 0xdcf0f7, 0x3682b4, 0x42a8c6, 0x95dfd0, 0xffffff, 0xffffff, 0xb4d0e4, 0xf7e9cd, 0.85, 0, 0, 0.9],
    [16.9, 0x6a9fd2, 0xffe2b4, 0x3a7fb0, 0x56a5b8, 0xaed6bf, 0xffe7c6, 0xfff0d6, 0xd3b5ae, 0xf8e2be, 1, 0.45, 0, 0.8], [18.3, 0x53639f, 0xffb184, 0x43608f, 0x7785a6, 0xc0a8a4, 0xe6b09c, 0xffc6a2, 0x8f7ea8, 0xd9b8a4, 1, 0.8, 0.12, 0.9],
    [19.4, 0x1f2f62, 0x7a6f9a, 0x24396a, 0x37557f, 0x5b7b90, 0x7f7fa6, 0x8c85ad, 0x3f4676, 0x9f94a0, 0.6, 0.12, 0.7, 1.4], [20.6, 0x0b1a40, 0x2a4a7a, 0x0d2347, 0x163b60, 0x2b6276, 0x52699a, 0x6179a6, 0x22355f, 0x8d8a90, 0.75, 0, 1, 2.1], [24, 0x0b1a40, 0x2a4a7a, 0x0d2347, 0x163b60, 0x2b6276, 0x52699a, 0x6179a6, 0x22355f, 0x8d8a90, 0.75, 0, 1, 2.1],
  ];
  const GREY = [0x9fb0bd, 0xdbe3e6, 0x587f95, 0x769fab, 0xa7cac4, 0xe4e9ea, 0xe6ebed, 0x93a5b3, 0xdcd3c1], names = ['uTop', 'uLow', 'uFar', 'uMid', 'uNear', 'uTint', 'uLit', 'uShade', 'uSand'];
  const now = { cloud: 0.36, grey: 0, rain: 0, snow: 0, fog: 0, storm: 0, hour: 11 }, aim = { ...now }, one = new THREE.Color(), two = new THREE.Color();
  ctx.outside = now;                                  // other parts may look: cloud, grey, rain, snow, fog, storm, hour, night
  /** The weather outside in Japanese words (晴れ, 晴れ時々くもり, くもり, 雨, 雷雨, 雪, 霧 ...). hour 0 to 24 is optional (day if left out).
   *  It changes over some seconds; { now: true } changes it at once. */
  ctx.api.sky = (text = '', hour, { now: quick = false } = {}) => {
    const s = String(text ?? ''), has = (re) => re.test(s), first = s.search(/晴|快晴/), dull = s.search(/曇|くもり|雲/), partly = has(/時々|一時|のち|後|ところ|とき|薄/);
    const wet = has(/雨|しぐれ|雷/), snow = has(/雪|みぞれ|霙|あられ/), fog = has(/霧|もや|靄|かすみ|霞/), fine = first >= 0, strong = has(/大雨|豪雨|激し|強い|暴風|大雪|吹雪/), light = has(/小雨|弱い|にわか|こさめ|霧雨|小雪/);
    const share = partly && (fine || dull >= 0) && (wet || snow) ? 0.6 : 1;
    let cloud = 0.36, grey = 0;
    if (has(/快晴/)) cloud = 0.18;
    if (dull >= 0) { cloud = fine ? (first < dull ? 0.56 : 0.70) : has(/薄/) ? 0.62 : 0.94; grey = fine ? 0.16 : 0.62; }
    if (wet || snow) { cloud = share < 1 ? 0.78 : 1; grey = share < 1 ? 0.5 : snow ? 0.7 : 0.86; }
    if (fog) { cloud = Math.max(cloud, 0.6); grey = Math.max(grey, 0.5); }
    Object.assign(aim, { cloud, grey, rain: wet && !(snow && !has(/雨/)) ? share * (strong ? 1 : light ? 0.45 : 0.75) : 0, snow: snow ? share * (strong ? 1 : light ? 0.5 : 0.8) : 0, fog: fog ? 0.85 : snow ? 0.18 : wet ? 0.12 : 0, storm: has(/雷/) ? 1 : 0, hour: Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 11 });
    if (quick || !ready) { Object.assign(now, aim); paint(); }
  };
  let ready = false;
  function paint() {
    const h = now.hour; let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] <= h) i++;
    const a = KEYS[i], b = KEYS[i + 1], k = smooth(0, 1, (h - a[0]) / (b[0] - a[0])), night = a[12] + (b[12] - a[12]) * k; now.night = night;
    names.forEach((n, j) => { // grey weather takes the colour out, but keeps the hour's brightness
      one.setHex(a[j + 1]).lerp(two.setHex(b[j + 1]), k); const l = one.r * 0.3 + one.g * 0.6 + one.b * 0.1; two.setHex(GREY[j]); const m = two.r * 0.3 + two.g * 0.6 + two.b * 0.1;
      two.multiplyScalar(THREE.MathUtils.lerp(1, Math.min(1.1, l / m), Math.max(night, 0.35))); U[n].value.copy(one).lerp(two, now.grey);
    });
    U.uSun.value.set(a[13] + (b[13] - a[13]) * k, a[10] + (b[10] - a[10]) * k, a[11] + (b[11] - a[11]) * k, night);
    U.uAir.value.set(now.cloud, now.rain, now.snow, now.fog);
  }

  // ---------- what moves, as a function of the time alone
  const tau = Math.PI * 2, wrap = (x) => x - Math.floor(x), gullAt = (i, t) => { // wide lazy rounds
    const k = [0.105, 0.083, 0.061][i], a = t * k + [0.4, 2.9, 4.6][i], cx = [1.35, 1.7, 0.95][i], cy = [2.66, 2.38, 2.92][i], rx = [1.25, 1.55, 1.0][i], ry = [0.16, 0.13, 0.10][i];
    return [cx + rx * Math.sin(a) + 0.12 * Math.sin(a * 2.7 + i), cy + ry * Math.sin(a * 2 + i) + 0.05 * Math.sin(a * 5.3)];
  };
  const MAST = [[-27, 0], [-20, 19], [-14, 29], [-8, 22], [-1, 0]];   // foot and lean of the mast in the five pictures, in their pixels
  const axis = [U.uAxX.value, U.uAxY.value, U.uAxZ.value];
  function step(dt, t) {
    pane.matrixWorld.extractBasis(...axis); axis.forEach((v) => v.normalize());
    if (!ready) { ready = true; paint(); }
    else if (dt > 0) { let moved = false; const f0 = 1 - Math.exp(-dt / 3.2);
      for (const n in aim) { let d = aim[n] - now[n]; if (n === 'hour' && Math.abs(d) > 12) d -= 24 * Math.sign(d); if (Math.abs(d) > 1e-4) { now[n] += d * f0; if (n === 'hour') now[n] = ((now[n] % 24) + 24) % 24; moved = true; } } if (moved) paint(); }
    const boats = set.boats > 0, w = set.waves;
    U.uT.value = t % 6283.185; U.uWaves.value = 0.62 * w;
    U.uDrift.value.set(wrap(t * 0.00085), wrap(t * 0.0016), wrap(t * 0.0021), wrap(t * 0.0105));
    // Lightning: two quick flashes now and then
    const L = t / 11.3, lk = Math.floor(L), lp = (L - lk) * 11.3 - 2 - 6 * hash(lk, 5, 9); U.uFlash.value = now.storm * (lp > 0 && lp < 0.9 ? Math.exp(-lp * 9) + 0.7 * (lp > 0.22 ? Math.exp(-(lp - 0.22) * 7) : 0) : 0);
    // The yacht sails a long lying figure of eight, so that she always turns towards us
    const th = t * tau / 150 + 0.95, X = Math.cos(th), D = Math.sin(2 * th), vx = -Math.sin(th), vz = 0.30 * Math.cos(2 * th);
    const near = 0.5 + 0.5 * D * 0.9, size = (0.0680 + 0.0165 * near) * boats, head = Math.atan2(Math.max(0, vz), Math.abs(vx)) * 180 / Math.PI;   // 0 side on, 90 towards us
    const F = [0, 22, 45, 67, 90]; let i = 0; while (i < 3 && F[i + 1] < head) i++;
    const blend = smooth(0.12, 0.88, (head - F[i]) / (F[i + 1] - F[i]));
    U.uCellA.value.set(...CELLS.yacht[i]); U.uCellB.value.set(...CELLS.yacht[i + 1]);
    const bob = 0.006 * w * (Math.sin(t * 0.93) + 0.6 * Math.sin(t * 1.61 + 1)), tilt = 0.022 * w * Math.sin(t * 0.81 + 0.6) + 0.010 * Math.sin(t * 1.37);
    const wide = (h) => { const r = h * Math.PI / 180; return 8.6 * Math.cos(r) + 2.0 * Math.sin(r); }; // how wide she looks: both pictures are drawn to the width in between, so they fall on each other
    U.uBoatC.value.set(wide(F[i]) / wide(head), wide(F[i + 1]) / wide(head), 18 * wide(head), 0);
    U.uBoatM.value.set(...MAST[i], ...MAST[i + 1]);
    U.uBoat.value.set(1.26 + 0.76 * X, 1.76 - 0.13 - 0.15 * near + bob, size, vx < 0 ? 1 : -1);
    U.uBoatB.value.set(tilt, blend, Math.cos(head * Math.PI / 180), 1.04);
    // The small boat goes along the horizon and comes back the same way
    const sm = Math.sin(t * tau / 410 + 2.2), sv = Math.cos(t * tau / 410 + 2.2);
    U.uSmall.value.set(1.45 + 1.7 * sm, 1.722 + 0.003 * w * Math.sin(t * 1.2 + 2), (set.boats > 0.5 ? 0.052 : 0), sv > 0 ? 1 : -1);
    // A dolphin every half minute or so, never at the same place
    const J = t / 31, jk = Math.floor(J), jt = (J - jk) * 31 - 4 - 14 * hash(jk, 3, 2), jd = 1.25, dir = hash(jk, 8, 4) > 0.5 ? 1 : -1, jx = 0.55 + 1.6 * hash(jk, 1, 6), jy = 1.44 - 0.12 * hash(jk, 2, 7);
    const fair = now.night < 0.5 && now.storm < 0.5;
    if (fair && jt > 0 && jt < jd + 1.1) { const k = jt / jd; // splash x, y, direction, age of the first; the second one starts when she dives
      U.uSplash.value.set(jx, jy, dir, Math.min(0.999, jt / 1.1)); U.uSplash.value.w = jt / 1.1;
      if (k < 1) U.uDolphin.value.set(jx - dir * 0.46 * k, jy - 0.05 + 0.92 * k * (1 - k), (0.5 - k) * 1.75, jd / 1.1); else U.uDolphin.value.set(-9, -9, 0, jd / 1.1);
    } else { U.uSplash.value.w = 0; U.uDolphin.value.w = 0; }
    // Gulls: some beats, then a long glide; they lean into the curve
    for (let g = 0; g < 3; g++) {
      const p = gullAt(g, t), q = gullAt(g, t + 0.25), dx = q[0] - p[0], dy = q[1] - p[1], face = THREE.MathUtils.clamp(dx / 0.012, -1, 1);
      const beat = smooth(-0.15, 0.35, Math.sin(t * [0.52, 0.43, 0.61][g] + g * 2.1)), wing = beat * Math.sin(t * [8.2, 7.3, 8.9][g] + g) + (1 - beat) * (0.18 + 0.05 * Math.sin(t * 1.3 + g)), fr = THREE.MathUtils.clamp((1 - wing) * 1.9 + 0.1, 0, 3.98), a = Math.floor(fr);
      const on = now.rain < 0.5 && now.night < 0.6 && now.storm < 0.4 ? 1 : 0;
      U.uGull.value[g].set(p[0], p[1] - 0.012 * wing, [0.34, 0.25, 0.20][g] * on, THREE.MathUtils.clamp(Math.atan2(dy, Math.abs(dx) + 0.012), -0.35, 0.35));
      const A = CELLS.gull[a], B = CELLS.gull[a + 1]; U.uGullA.value[g].set(fr - a, A[0], A[1], 0); U.uGullB.value[g].set(0, B[0], B[1], 0);
      U.uGullM.value.setComponent(g, -(Math.sign(face) || 1) / Math.max(0.22, Math.abs(face)));
    }
  }
  ctx.steps.push(step);
  ctx.sea = { hold: (x, y) => U.uHold.value.set(x, y, 1), material: pane2, pane }; // hold: a fixed line of sight, for the still picture in the glb
  return ctx.sea;
}

// ---- sway: what a breeze moves in a lived-in room. One breeze for all: it comes in at the window and passes to the front, so
// the curtain stirs first and the grass by the sofa last. Everything is bent in the vertex shader around the point where it
// hangs or grows; pieces that belong together (stem and leaf, rope and lamp) share one formula, so they never come apart.
const FX_WIND = `uniform float uTime; uniform vec4 uFxA, uFxB, uFxC; uniform vec3 uFxAir;   // uFxAir: wind, lamps, 1 = shadows are drawn every frame
const vec3 fxTo = vec3(-.53, 0., .85);
float fxBreeze(vec3 p) { float s = dot(p - vec3(3.2, 0., -4.4), fxTo);
  float a = .5 + .5 * sin(uTime * .37 - s * .5), b = .5 + .5 * sin(uTime * .23 + 1.7 - s * .28);
  return uFxAir.x * (.18 + .82 * smoothstep(.08, .75, a * (.45 + .75 * b))) / (1. + .06 * max(s, 0.)); }
vec3 fxFlutter(vec3 p) { return vec3(sin(uTime * 2.3 + dot(p, vec3(5., 9., 7.))), sin(uTime * 2.9 + dot(p, vec3(8., 5., 6.))), sin(uTime * 2.6 + dot(p, vec3(7., 8., 5.)))); }
`;
// uFxA: the fixed point and a phase. fxMove answers how far a point of the room moves.
const FX_MOVES = {
  // hangs from uFxA.y; uFxB: length, how far, flutter; uFxC: the free side (away from what it hangs on)
  hang: `vec3 fxMove(vec3 p) { float u = clamp((uFxA.y - p.y) / uFxB.x, 0., 1.), w = u * u * (1.7 - .7 * u), g = fxBreeze(p);
  float s = sin(uTime * 1.05 - u * 2.1 + dot(p, vec3(1.3, 0., 1.7)) + uFxA.w), c = sin(uTime * .77 - u * 1.6 + p.z * 1.9 + uFxA.w * 2.);
  vec3 side = vec3(uFxC.z, 0., -uFxC.x);
  return (side * s + uFxC.xyz * (.6 + .5 * c)) * w * g * uFxB.y + fxFlutter(p) * uFxB.z * g * min(u * 5., 1.); }`,
  // grows out of uFxA; uFxB: reach, how far, flutter
  grow: `vec3 fxMove(vec3 p) { vec3 q = p - uFxA.xyz; float r = length(q) / uFxB.x, w = pow(min(r, 1.3), 1.7), g = fxBreeze(p);
  float az = atan(q.z, q.x + 1e-5), n = sin(uTime * .93 + az * 3. + uFxA.w), m = sin(uTime * 1.21 - az * 2. + uFxA.w * 1.7);
  vec3 round = vec3(-q.z, 0., q.x) / (length(q.xz) + .05);
  return (fxTo * g * (.6 + .3 * n) + round * m * .4 * g + vec3(0., n * (.12 * uFxAir.x + .5 * g) - .18 * g, 0.)) * w * uFxB.y + fxFlutter(p) * uFxB.z * g * min(r * r, 1.); }`,
  // blades and stalks standing on uFxA.y; uFxB: height, how far
  blade: `vec3 fxMove(vec3 p) { float u = clamp((p.y - uFxA.y) / uFxB.x, 0., 1.), g = fxBreeze(p), s = sin(uTime * 1.35 + dot(p, vec3(1.6, 0., 1.1)) + uFxA.w);
  vec3 d = fxTo * g * (.62 + .38 * s) + vec3(.85, 0., .53) * g * .3 * sin(uTime * .9 + dot(p, vec3(1.1, 0., 2.3)));
  return (d - vec3(0., .25 * g, 0.) * u) * u * u * uFxB.y; }`,
  // swings as one from uFxA; uFxB: angle, pace, how far the vines trail, where they begin
  swing: `vec3 fxMove(vec3 p) { vec3 q = p - uFxA.xyz; float g = fxBreeze(uFxA.xyz), a = uTime * uFxB.y + uFxA.w;
  vec3 turn = vec3(sin(a), .5 * sin(a * .41), .7 * sin(a * .87 + 1.2)) * uFxB.x * (.35 * uFxAir.x + .75 * g);
  float u = clamp((uFxB.w - p.y) / .6, 0., 1.);
  return cross(turn, q) + (vec3(sin(uTime * .9 + q.z * 4.), 0., sin(uTime * .8 + q.x * 4.)) * u * u * .045 + fxFlutter(p) * .0045 * min(u * 6., 1.)) * uFxB.z * g; }`,
  // curtain: rod uFxA.y, tie uFxB.x, hem uFxB.y; uFxB.z how far, uFxB.w width
  cloth: `float fxFold;
vec3 fxMove(vec3 p) { float up = (p.y - uFxB.x) / (uFxA.y - uFxB.x), low = (uFxB.x - p.y) / (uFxB.x - uFxB.y), g = fxBreeze(uFxA.xyz);
  float w = up > 0. ? .42 * pow(sin(3.14159 * clamp(up, 0., 1.)), 1.4) : pow(clamp(low, 0., 1.), 1.35);
  float x = clamp((p.x - uFxA.x) / uFxB.w, 0., 1.), a = 8. * p.x - uTime * 1.25 + p.y * 1.4, k = w * .026 * (.35 * uFxAir.x + g);
  fxFold = k * 8. * cos(a);
  return vec3(w * g * uFxB.z * .62 * (.35 + .65 * sin(uTime * .61 + p.y * .8)) * (.3 + .7 * x), w * w * g * uFxB.z * .12, w * g * uFxB.z * (.6 + .4 * sin(uTime * .73 - p.y * 1.2)) * (.4 + .6 * x) + k * sin(a)); }`,
  // jellyfish lamp: uFxA the middle of the bell's rim; uFxB: height of the bell, length of the arms, radius
  jelly: `vec3 fxMove(vec3 p) { vec3 q = p - uFxA.xyz; float beat = .5 + .5 * sin(uTime * .85 + uFxA.w), c = beat * beat * uFxAir.y;
  float up = clamp(q.y / uFxB.x, 0., 1.), down = clamp(-q.y / uFxB.y, 0., 1.), rim = (1. - up * up) * (1. - .75 * down), az = atan(q.z, q.x + 1e-5);
  vec3 d = vec3(-q.x, 0., -q.z) * .075 * c * rim; d.y = .022 * uFxB.z * c * (1. - down) * (up - .3);
  float r = min(length(q.xz) / uFxB.z * 3., 1.), s = down * down * (1.4 - .4 * down) * uFxB.z * .2 * (.45 * uFxAir.x + .7 * fxBreeze(uFxA.xyz));
  return d + vec3(sin(uTime * .62 - down * 3.2 + az * 2. * r + uFxA.w), 0., sin(uTime * .53 - down * 2.7 + az * r + uFxA.w * 1.7)) * s; }`,
  flame: `float fxLick(float t) { return .5 * sin(t * 6.1) + .3 * sin(t * 9.7 + 1.) + .2 * sin(t * 14.3 + 2.); }
vec3 fxMove(vec3 p) { float u = clamp((p.y - uFxA.y) / uFxB.x, 0., 1.);
  return vec3(fxLick(uTime * .7 + .6 * u) * .1 * u * u, fxLick(uTime + 3.) * .16 * u, fxLick(uTime * .63 + 7. + .5 * u) * .1 * u * u) * uFxB.x * uFxAir.y; }`,
};
// One program for all of them but the curtain: a number says which way to move. (Every program more makes the page open later.)
const FX_KINDS = ['hang', 'grow', 'blade', 'swing', 'jelly', 'flame'];
const FX_ALL = `uniform int uFxKind;
` + FX_KINDS.map((k) => FX_MOVES[k].replace('vec3 fxMove(', `vec3 fx_${k}(`)).join('\n') + `
vec3 fxMove(vec3 p) { ${FX_KINDS.map((k, i) => `if (uFxKind == ${i}) return fx_${k}(p);`).join(' ')} return vec3(0.); }`;
const FX_GLOWS = { jelly: '.8 + .17 * uFxAir.y * sin(uTime * .85 + uFxA.w - .7)', flame: '1. + .16 * uFxAir.y * (.5 * sin(uTime * 6.1) + .3 * sin(uTime * 9.7 + 1.) + .2 * sin(uTime * 14.3 + 2.))' };

function fxSway(ctx) {
  const { THREE, u, settings: S } = ctx, V4 = THREE.Vector4;
  const air = (u.uFxAir = { value: new THREE.Vector3(1, 1, 1) });
  const bounds = (list) => { const b = new THREE.Box3(), one = new THREE.Box3(); for (const o of list) { o.updateWorldMatrix(true, false); b.union(one.setFromObject(o)); } return b; };
  const bend = (kind, own, isDepth) => (s) => {
    Object.assign(s.uniforms, { uTime: u.uTime, uFxAir: air, uFxKind: { value: FX_KINDS.indexOf(kind) } }, own);
    const glow = !isDepth && kind !== 'cloth';
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${FX_WIND}${kind === 'cloth' ? FX_MOVES.cloth : FX_ALL}\n`)
      .replace('#include <project_vertex>', `vec3 fxRest = transformed;
	{ mat3 m = mat3(modelMatrix); vec3 d = fxMove((modelMatrix * vec4(transformed, 1.)).xyz);
	transformed += d * m / dot(m[0], m[0])${isDepth ? ' * uFxAir.z' : ''};
	${kind === 'cloth' && !isDepth ? `#ifndef FLAT_SHADED
	vNormal = normalize(vNormal - mat3(viewMatrix) * vec3(fxFold * sign((mat3(modelMatrix) * objectNormal).z), 0., 0.));
	#endif
` : ''} }
#include <project_vertex>`)
      // where shadows are drawn only once, look them up where the piece hangs at rest: else it would shade itself
      .replace('#include <worldpos_vertex>', 'transformed = mix(fxRest, transformed, uFxAir.z);\n#include <worldpos_vertex>');
    if (glow) s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform int uFxKind; uniform float uTime; uniform vec4 uFxA; uniform vec3 uFxAir;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n	if (uFxKind == 4) totalEmissiveRadiance *= ${FX_GLOWS.jelly}; else if (uFxKind == 5) totalEmissiveRadiance *= ${FX_GLOWS.flame};`);
  };
  /** Gives these meshes their own copy of the material and lets it move. A: fixed point + phase, B and C: numbers of the kind. */
  const move = (list, kind, A, B, C = [0, 0, 1, 0]) => {
    const key = kind === 'cloth' ? 'fxSway-cloth' : 'fxSway';
    const own = { uFxA: { value: new V4(...A) }, uFxB: { value: new V4(...B) }, uFxC: { value: new V4(...C) } }, copies = new Map();
    const depth = ctx.hook(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), key, bend(kind, own, true));
    for (const o of list) {
      if (Array.isArray(o.material)) continue;
      if (kind !== 'cloth') ctx.lighten(o, true);
      if (!copies.has(o.material)) copies.set(o.material, ctx.hook(o.material.clone(), key, bend(kind, own)));
      o.material = copies.get(o.material);
      o.customDepthMaterial = depth;
      ctx.bin.push(o.material);
    }
    if (list.length) ctx.bin.push(depth);
  };
  const some = (...names) => names.flatMap((n) => ctx.piece(n));
  const mid = (b, y) => [(b.min.x + b.max.x) / 2, y, (b.min.z + b.max.z) / 2];

  const curtain = some('curtain');
  for (const c of curtain) {
    const b = bounds([c]), tie = some('curtain_tie').map((o) => bounds([o])).find((t) => t.max.x > b.min.x && t.min.x < b.max.x), tieY = tie ? (tie.min.y + tie.max.y) / 2 : b.min.y + (b.max.y - b.min.y) * 0.36;
    move([c], 'cloth', [b.min.x, b.max.y, b.max.z, 0], [tieY, b.min.y, 0.36, b.max.x - b.min.x]);
  }
  const hanging = some('hang_loop', 'hang_knot', 'hang_cords', 'hang_pot', 'hang_tassel'), trailing = some('hang_vine_stems', 'hang_vine_leaves');
  if (hanging.length) {
    const b = bounds(hanging), loop = bounds(some('hang_loop').length ? some('hang_loop') : hanging), pot = bounds(some('hang_pot').length ? some('hang_pot') : hanging);
    const at = [...mid(loop, (loop.min.y + loop.max.y) / 2), 0.4];
    move(hanging, 'swing', at, [0.03, 1.25, 0, pot.max.y]);
    move(trailing, 'swing', at, [0.03, 1.25, 1, pot.max.y]);
  }
  const lamp = some('pendant_rope', 'pendant_cap', 'pendant_shade', 'pendant_bulb', 'pendant_pearls'), rope = some('pendant_rope');
  if (lamp.length) { const b = bounds(rope.length ? rope : lamp); move(lamp, 'swing', [...mid(b, b.max.y), 2.1], [0.019, 1.45, 0, 0]); }

  const vine = some('vine_stems', 'vine_leaves'), kitchen = some('kitchen_vine_stems', 'kitchen_vine_leaves'), pot = some('vine_pot');
  if (vine.length) { const b = bounds(vine), top = pot.length ? bounds(pot).max.y - 0.06 : b.max.y - 0.2; move(vine, 'hang', [...mid(b, top), 0.9], [top - b.min.y, 0.075, 0.005, 0], [1, 0, 0, 0]); }
  if (kitchen.length) { const b = bounds(kitchen), top = b.max.y - 0.16; move(kitchen, 'hang', [...mid(b, top), 2.6], [top - b.min.y, 0.065, 0.005, 0], [0, 0, 1, 0]); }
  for (const o of ctx.find(/^towel_/)) { const b = bounds([o]); move([o], 'hang', [...mid(b, b.max.y - 0.02), 4], [b.max.y - b.min.y, 0.02, 0, 0], [0, 0, 1, 0]); }

  const grown = (leaves, stems, holder, far, flutter, phase) => {
    if (!leaves.length) return;
    const b = bounds(leaves), h = holder.length ? bounds(holder) : b, y = holder.length ? h.max.y - 0.03 : b.min.y, m = mid(h, y);
    move([...leaves, ...stems], 'grow', [...m, phase], [Math.max(b.max.x - m[0], m[0] - b.min.x, b.max.y - y), far, flutter, 0]);
  };
  for (const kind of ['plant', 'plant2']) { // each pot with the leaves above it
    for (const holder of some(`${kind}_pot`)) {
      const near = (o) => { const c = bounds([o]).getCenter(new THREE.Vector3()), h = bounds([holder]).getCenter(new THREE.Vector3()); return Math.hypot(c.x - h.x, c.z - h.z) < 0.9; };
      const soil = some(`${kind}_soil`).filter(near);
      grown(some(`${kind}_leaves`).filter(near), some(`${kind}_stems`).filter(near), soil.length ? soil : [holder], kind === 'plant' ? 0.085 : 0.075, 0.004, kind === 'plant' ? 0 : 3);
    }
  }
  grown(some('desk_plant'), [], [], 0.012, 0.0015, 1.2);
  const grass = some('beach_grass'); if (grass.length) { const b = bounds(grass); move(grass, 'blade', [0, b.min.y + 0.02, 0, 0], [b.max.y - b.min.y - 0.02, 0.085, 0, 0]); }
  const bunch = some('vase_flowers', 'vase_stems'), vase = some('vase');
  if (bunch.length) { const b = bounds(bunch), from = vase.length ? bounds(vase).max.y - 0.015 : b.min.y; move(bunch, 'blade', [0, from, 0, 2], [b.max.y - from, 0.026, 0, 0]); }

  const bells = some('jelly_bell'), all = some('jelly_bell', 'jelly_core', 'jelly_dots', 'jelly_tentacles');
  bells.forEach((bell, i) => {
    const b = bounds([bell]), c = b.getCenter(new THREE.Vector3()), mine = all.filter((o) => { const d = bounds([o]).getCenter(new THREE.Vector3()).sub(c); return Math.hypot(d.x, d.z) < 0.5; });
    const low = bounds(mine).min.y, rim = b.min.y + 0.012;
    move(mine, 'jelly', [c.x, rim, c.z, i * 2.4], [b.max.y - rim, rim - low, (b.max.x - b.min.x) / 2, 0]);
  });
  for (const f of some('lantern_flame')) { const b = bounds([f]); move([f], 'flame', [...mid(b, b.min.y), 0], [b.max.y - b.min.y, 0, 0, 0]); }

  ctx.steps.push(() => {
    const map = ctx.renderer.shadowMap, sun = ctx.sun;
    air.value.set(S.wind, S.lamps, map.autoUpdate && (sun?.shadow?.autoUpdate ?? true) ? 1 : 0);
  });
}

// ---- tank: the aquarium. Fish swim on closed paths worked out from the time alone, so any moment can be shown directly.
// The water has its own light and its own colours (not the room's lamps), which keeps it clear and rich in any tone mapping.
function fxTank(ctx) {
  const { THREE } = ctx, V3 = THREE.Vector3, set = (ctx.settings.tank ??= { fish: 1, speed: 1 });
  const first = (re) => ctx.find(re).sort((a, b) => (a.name < b.name ? -1 : 1));
  const base = first(/^aquarium_base/)[0], root = base?.parent;
  if (!root) return null;
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const keep = (d) => { ctx.bin.push(d); return d; };

  // ---------- the pieces, moved into one space: the aquarium's own (x right, y up, z towards the front)
  function baked(mesh) {
    const m = new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld), n = new THREE.Matrix3().getNormalMatrix(m);
    const g = keep(new THREE.BufferGeometry()), src = mesh.geometry.attributes, v = new V3(), count = src.position.count;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3).fill(1);
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(src.position, i).applyMatrix4(m).toArray(pos, i * 3);
      if (src.normal) v.fromBufferAttribute(src.normal, i).applyMatrix3(n).normalize().toArray(nor, i * 3);
      if (src.color) { col[i * 3] = src.color.getX(i); col[i * 3 + 1] = src.color.getY(i); col[i * 3 + 2] = src.color.getZ(i); }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    if (mesh.geometry.index) g.setIndex(mesh.geometry.index);
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
  const place = (mesh, geometry, material) => { // the same object, with the new shape and look
    mesh.geometry = geometry; mesh.material = material; mesh.castShadow = mesh.receiveShadow = false;
    mesh.position.set(0, 0, 0); mesh.quaternion.identity(); mesh.scale.set(1, 1, 1);
    if (mesh.parent !== root) root.add(mesh);
    mesh.updateMatrix(); mesh.updateMatrixWorld(true);
    return mesh;
  };

  // ---------- the inside of the tank, read from the model
  const sandMesh = first(/^aquarium_sand/)[0], surfaceMesh = first(/^aq_surface/)[0], backMesh = first(/^aquarium_back/)[0];
  const sandG = sandMesh && baked(sandMesh), backG = backMesh && baked(backMesh), surfaceG = surfaceMesh && baked(surfaceMesh);
  const inner = (backG ?? sandG)?.boundingBox.clone() ?? new THREE.Box3(new V3(-0.738, 0.74, -0.488), new V3(0.738, 1.585, 0.488));
  const TOP = surfaceG ? surfaceG.boundingBox.max.y : inner.max.y, FLOOR = 0.83 + (sandG ? 0 : 0);
  const half = new V3((inner.max.x - inner.min.x) / 2, (TOP - inner.min.y) / 2, (inner.max.z - inner.min.z) / 2), mid = new V3(0, (TOP + inner.min.y) / 2, 0);

  // ---------- one look for everything in the water
  const u = {
    uTime: ctx.u.uTime, uTau: { value: 0 }, uLamp: { value: 1 }, uMid: { value: mid }, uHalf: { value: half }, uTop: { value: TOP }, uFloor: { value: FLOOR },
    uShade: { value: Array.from({ length: 7 }, () => new THREE.Vector4(0, 9, 0, 0)) },
  };
  const GLSL = /* glsl */`
    uniform float uTau, uLamp, uTop, uFloor; uniform vec3 uMid, uHalf;
    float tankNet(vec2 p, float t) { // the wavering net of light, brighter where waves cross
      p += 0.55 * vec2(sin(p.y * 1.35 + t * 0.9), cos(p.x * 1.15 - t * 0.75));
      p += 0.30 * vec2(sin(p.y * 2.6 - t * 1.3 + 1.7), cos(p.x * 2.3 + t * 1.1));
      float a = sin(p.x) + sin(p.y * 1.07) + sin((p.x + p.y) * 0.71 + t * 0.4), b = sin(p.x * 1.31 - p.y * 0.8 + 2.0) + sin(p.y * 1.47 + p.x * 0.35 - t * 0.5);
      return 0.75 * exp(-a * a * 9.0) + 0.55 * exp(-b * b * 11.0);
    }
    vec3 tankWater(float y) { // colour of the water at a height
      float k = clamp((y - uFloor) / (uTop - uFloor), 0.0, 1.0);
      return mix(vec3(0.004, 0.105, 0.27), vec3(0.035, 0.50, 0.62), k * k * 0.75 + k * 0.25);
    }
    vec3 tankSRGB(vec3 c) { return c; }`;
  const VERT = /* glsl */`
    attribute vec3 aCol; varying vec3 vCol, vPos, vNor, vToCam;
    uniform int uKind;     // 1 stands on the ground, 2 sways, 3 the eel, 4 the seahorse: one program for all but the fish
    uniform vec4 uSway;    // height where it is held, how far, how tight the waves, pace
    uniform mat4 uOwn;
    #if defined(SWIM)
      attribute vec4 aSwim; uniform vec3 uBody; // aSwim: beat, stroke, bend, fins; uBody: nose x, tail x, half width
    #endif
    uniform vec3 uHole, uDir, uEel; // uEel: how far out, look, -
    uniform float uTau;
    void main() {
      vec3 p = position, n = normal;
      vCol = aCol;
      if (uKind == 2) {
        float h = max(0.0, p.y - uSway.x), k = uSway.y * h * h / (h + 0.12), t = uTau * uSway.w;
        vec3 q = p * uSway.z;
        float sx = 0.62 * sin(0.9 * t + q.x * 3.0 + q.z * 2.0 - h * 2.2 * uSway.z) + 0.26 * sin(1.7 * t + q.x * 5.0 - h * 4.0 * uSway.z + 1.3);
        float sz = 0.42 * sin(1.1 * t + q.x * 2.5 + q.z * 4.0 - h * 2.5 * uSway.z + 0.7);
        p += vec3(sx * k, -0.5 * k * k * (sx * sx + sz * sz) / max(h, 0.05), sz * k);
      } else if (uKind == 3) {
        float a = dot(p - uHole, uDir) + uEel.x; p += uDir * uEel.x;
        vec3 side = normalize(vec3(uDir.z, 0.0, -uDir.x)); float w = smoothstep(0.0, 0.22, a);
        p += side * w * (0.030 * sin(uTau * 0.9 - a * 9.0) + 0.055 * uEel.y) + vec3(0.0, w * 0.018 * sin(uTau * 0.63 + 1.0 - a * 6.0), 0.0);
      }
      #if defined(SWIM)
        float len = uBody.x - uBody.y, back = clamp((uBody.x - p.x) / len, 0.0, 1.0);
        // fins beside the body row on their own, before the body bends
        float fin = smoothstep(uBody.z * 0.90, uBody.z * 1.7, abs(p.z)) * aSwim.w;
        p.y += fin * abs(p.z) * 0.55 * sin(aSwim.x * 0.5 + uTau * 5.0 + 1.0);
        float env = aSwim.y * len * (0.10 + 0.90 * back * back), wave = back * 4.4 - aSwim.x;
        float lat = env * sin(wave), dl = -(aSwim.y * 1.8 * back * sin(wave) + env / len * 4.4 * cos(wave)); // sideways push, and its slope along +x
        float ang = atan(dl) + aSwim.z * p.x;
        float c = cos(ang), s = sin(ang);
        vec2 mid2 = vec2(p.x, lat + aSwim.z * p.x * p.x * 0.5);
        p = vec3(mid2.x - s * p.z, p.y, mid2.y + c * p.z);
        n = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
      #endif
      #ifdef USE_INSTANCING
        p = (instanceMatrix * vec4(p, 1.0)).xyz; n = normalize(mat3(instanceMatrix) * n);
      #else
        if (uKind == 4) { p = (uOwn * vec4(p, 1.0)).xyz; n = normalize(mat3(uOwn) * n); }
      #endif
      vPos = p; vNor = n;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vToCam = transpose(mat3(modelViewMatrix)) * (isOrthographic ? vec3(0.0, 0.0, 1.0) : -mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`;
  const FRAG = /* glsl */`
    varying vec3 vCol, vPos, vNor, vToCam; ${GLSL}
    uniform int uKind; uniform vec4 uShade[7];
    uniform vec2 uGloss; // shine, own glow
    void main() {
      vec3 n = normalize(vNor), e = normalize(vToCam);
      if (!gl_FrontFacing) n = -n;
      float depth = clamp((uTop - vPos.y) / (uTop - uFloor), 0.0, 1.0);
      vec3 L = normalize(vec3(-0.25, 1.0, 0.35));
      float d = max(0.0, dot(n, L) * 0.72 + 0.28), up = n.y * 0.5 + 0.5;
      float net = tankNet(vPos.xz * 11.0 + vPos.y * vec2(2.2, -3.1), uTau * 1.15);
      float lit = smoothstep(-0.1, 0.75, n.y);
      vec3 light = vec3(1.02, 1.0, 0.93) * d * mix(1.0, 0.72, depth) + mix(vec3(0.10, 0.20, 0.34), vec3(0.30, 0.44, 0.50), up);
      light += vec3(0.62, 0.86, 0.84) * net * lit * mix(0.30, 0.50, depth);
      if (uKind == 1) {
        float sh = 0.0;
        for (int i = 0; i < 7; i++) { vec2 q = vPos.xz - uShade[i].xy - vec2(0.05, -0.05) * uShade[i].w; float gone = uShade[i].w; sh = max(sh, uShade[i].z * exp(-dot(q, q) / (0.0042 + 0.012 * gone * gone)) * (1.0 - 0.75 * gone)); }
        light *= 1.0 - 0.55 * sh * lit;
      }
      vec3 col = vCol * (light + uGloss.y);
      vec3 hv = normalize(L + e);
      col += uGloss.x * (0.55 * pow(max(0.0, dot(n, hv)), 60.0) + 0.10 * pow(max(0.0, dot(n, hv)), 9.0)) * vec3(1.0, 1.0, 0.96);
      col += uGloss.x * 0.16 * pow(1.0 - max(0.0, dot(n, e)), 3.0) * vec3(0.45, 0.9, 1.0);
      // how much water lies in front, up to the pane the eye looks through
      vec3 o = (sign(e) * uHalf - (vPos - uMid)) / (abs(e) + 1e-4) * sign(e) * sign(e);
      o = max(vec3(0.0), (uHalf - sign(e) * (vPos - uMid)) / (abs(e) + 1e-4));
      float way = min(o.x, min(o.y, o.z));
      col = mix(col, tankWater(vPos.y) * 1.12, 1.0 - exp(-way * 0.50));
      gl_FragColor = vec4(col * uLamp, 1.0);
      #include <colorspace_fragment>
    }`;
  const looks = [];
  const KINDS = ['', 'GROUND', 'SWAY', 'EEL', 'OWN'], rest = { uSway: { value: new THREE.Vector4() }, uOwn: { value: new THREE.Matrix4() }, uHole: { value: new V3() }, uDir: { value: new V3(1, 0, 0) }, uEel: { value: new V3() } };
  function look(which, uniforms = {}, extra = {}) {
    const defines = which.SWIM ? { SWIM: 1 } : {}, uKind = { value: Math.max(0, KINDS.indexOf(Object.keys(which)[0] ?? '')) };
    const m = keep(new THREE.ShaderMaterial({ name: 'tank', defines, uniforms: { ...u, ...rest, uKind, uGloss: { value: new THREE.Vector2(0.25, 0) }, ...uniforms }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, toneMapped: false, ...extra }));
    looks.push(m); return m;
  }

  // ---------- what stands on the ground
  const gloss = (a, b = 0) => ({ uGloss: { value: new THREE.Vector2(a, b) } });
  const stands = [], still = (re, material) => { const out = []; for (const m of first(re)) { const g = baked(m); place(m, g, material); out.push(g); } return out; };
  const ground = look({ GROUND: 1 }, gloss(0.05, -0.16));
  if (sandMesh) { place(sandMesh, sandG, ground); stands.push(sandG); }
  stands.push(...still(/^aq_(rock|airstone)/, ground), ...still(/^aq_coral_(?!1)/, look({}, gloss(0.3, 0.06))));
  const sway = (y, far, tight, pace, a, b) => look({ SWAY: 1 }, { uSway: { value: new THREE.Vector4(y, far, tight, pace) }, ...gloss(a, b) });
  const WEED = [FLOOR, 0.17, 1, 1];
  stands.push(...still(/^aq_coral_1/, sway(FLOOR, 0.10, 1.4, 1.1, 0.25, 0.08)));
  still(/^aq_seaweed/, sway(...WEED, 0.22, 0.05));
  const anemone = still(/^aq_anemone/, sway(FLOOR + 0.07, 0.85, 3.4, 1.35, 0.30, 0.10))[0];
  if (anemone) stands.push(anemone);
  const weedPush = (x, y, z, t, out) => { // the same movement as in the shader, for the seahorse that holds on to a stem
    const h = Math.max(0, y - WEED[0]), k = WEED[1] * h * h / (h + 0.12);
    return out.set(k * (0.62 * Math.sin(0.9 * t + x * 3 + z * 2 - h * 2.2) + 0.26 * Math.sin(1.7 * t + x * 5 - h * 4 + 1.3)), 0, k * 0.42 * Math.sin(1.1 * t + x * 2.5 + z * 4 - h * 2.5 + 0.7));
  };

  // ---------- a map of the ground: how high sand, rocks, coral and anemone reach, with room for a fish's width
  const NX = 60, NZ = 40, X0 = inner.min.x, Z0 = inner.min.z, DX = (inner.max.x - X0) / NX, DZ = (inner.max.z - Z0) / NZ;
  const seahorseMesh = first(/^aq_seahorse/)[0], seahorseG = seahorseMesh && baked(seahorseMesh);
  function heights() {
    let map = new Float32Array(NX * NZ).fill(FLOOR);
    const mark = (g) => { const a = g.attributes.position; for (let i = 0; i < a.count; i++) { const c = Math.floor((a.getX(i) - X0) / DX), r = Math.floor((a.getZ(i) - Z0) / DZ); if (c >= 0 && r >= 0 && c < NX && r < NZ) map[r * NX + c] = Math.max(map[r * NX + c], a.getY(i)); } };
    stands.forEach(mark); if (seahorseG) mark(seahorseG);
    const pass = (fn) => { const out = new Float32Array(NX * NZ); for (let r = 0; r < NZ; r++) for (let c = 0; c < NX; c++) out[r * NX + c] = fn(r, c); map = out; };
    const at = (r, c) => map[Math.min(NZ - 1, Math.max(0, r)) * NX + Math.min(NX - 1, Math.max(0, c))];
    pass((r, c) => { let m = 0; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (i * i + j * j < 11) m = Math.max(m, at(r + i, c + j)); return m; });
    for (let k = 0; k < 14; k++) pass((r, c) => Math.max(at(r, c), Math.max(at(r - 1, c), at(r + 1, c)) - 0.8 * DZ, Math.max(at(r, c - 1), at(r, c + 1)) - 0.8 * DX)); // no cliffs: a slope a fish can follow
    for (let k = 0; k < 3; k++) pass((r, c) => (at(r, c) * 4 + (at(r - 1, c) + at(r + 1, c) + at(r, c - 1) + at(r, c + 1)) * 2 + at(r - 1, c - 1) + at(r + 1, c + 1) + at(r - 1, c + 1) + at(r + 1, c - 1)) / 16);
    return map;
  }
  const high = heights();
  const floorAt = (x, z) => {
    const fx = Math.min(NX - 1.001, Math.max(0, (x - X0) / DX - 0.5)), fz = Math.min(NZ - 1.001, Math.max(0, (z - Z0) / DZ - 0.5)), c = Math.floor(fx), r = Math.floor(fz), a = fx - c, b = fz - r, i = r * NX + c;
    return (high[i] * (1 - a) + high[i + 1] * a) * (1 - b) + (high[i + NX] * (1 - a) + high[i + NX + 1] * a) * b;
  };

  // ---------- the paths. A path is a curve P(s); s only ever grows with time, faster and slower, so a fish never backs up.
  const soft = (x, lim) => x / (1 + (x / lim) ** 6) ** (1 / 6);                     // stays inside +-lim, gently
  const over = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.max(a, b) + h * h * k * 0.25; };
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const kinds = { // around: middle x, z and reach; y: height and how much it changes; pace: turns a second; gap: room over the ground; edge: from the panes
    school: { at: [0.03, 0.03], reach: [0.47, 0.27], y: [1.45, 0.045], pace: 0.34, gap: 0.05, edge: 0.105, dart: 9.5 },
    tang: { at: [0.06, 0.03], reach: [0.45, 0.25], y: [1.235, 0.06], pace: 0.21, gap: 0.10, edge: 0.150, dart: 23 },
    butterfly: { at: [-0.06, 0.12], reach: [0.44, 0.20], y: [1.12, 0.06], pace: 0.19, gap: 0.09, edge: 0.130, dart: 17 },
    clown: { at: [0.20, 0.17], reach: [0.215, 0.150], y: [1.14, 0.045], pace: 0.33, gap: 0.065, edge: 0.125, dart: 6.5 },
  };
  const fishes = [];
  function shoal(kind, re, count, make) {
    const found = first(re);
    if (!found.length) return;
    const g = baked(found[0]), box = g.boundingBox, c = box.getCenter(new V3());
    g.translate(-c.x, -c.y, -c.z); g.computeBoundingBox();
    const L = g.boundingBox.max.x - g.boundingBox.min.x; let wide = 0;
    { const a = g.attributes.position; for (let i = 0; i < a.count; i++) if (a.getX(i) > L * 0.18) wide = Math.max(wide, Math.abs(a.getZ(i))); } // the head is as wide as the body, without the fins
    const material = look({ SWIM: 1 }, { uBody: { value: new V3(g.boundingBox.max.x, g.boundingBox.min.x, wide) }, ...gloss(kind === 'school' ? 0.40 : 0.32, 0.16) });
    const mesh = new THREE.InstancedMesh(g, material, count), swim = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    swim.setUsage(THREE.DynamicDrawUsage); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aSwim', swim); mesh.name = found[0].name; Object.assign(mesh.userData, found[0].userData);
    mesh.boundingSphere = new THREE.Sphere(mid.clone(), half.length());
    for (const f of found) f.removeFromParent();
    root.add(mesh); mesh.updateMatrixWorld(true); keep(mesh);
    for (let i = 0; i < count; i++) fishes.push({ kind, spec: kinds[kind], mesh, swim, i, L, wide, high: (g.boundingBox.max.y - g.boundingBox.min.y) / 2, size: 1, lag: 0, side: 0, rise: 0, turn: 1, seed: i * 2.399 + kind.length, pos: new V3(), ahead: new V3(), way: new V3(), from: new V3(), now: new V3(), off: new V3(), offV: new V3(), ...make(i) });
  }
  const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  shoal('school', /^aq_fish_/, 12, (i) => ({ size: 0.86 + 0.26 * rnd(i, 1), lag: (i % 4) * 0.36 + 0.12 * (Math.floor(i / 4)) + 0.10 * rnd(i, 2), side: ((i % 3) - 1) * 0.075 + 0.020 * (rnd(i, 3) - 0.5), rise: (Math.floor(i / 4) - 1) * 0.052 + 0.020 * (rnd(i, 4) - 0.5), seed: 3 }));
  shoal('tang', /^aq_tang_/, 2, (i) => ({ size: i ? 0.80 : 0.94, lag: i * 0.62, side: i * 0.05, rise: i * -0.035, turn: -1, seed: 1.3 }));
  shoal('butterfly', /^aq_butterfly_/, 2, (i) => ({ size: i ? 0.88 : 1, lag: i * 0.75, side: i * -0.04, rise: i * 0.03, seed: 5.1 }));
  shoal('clown', /^aq_clownfish_/, 3, (i) => ({ size: [1, 0.84, 0.66][i], lag: i * 2.09, rise: [0.02, 0.05, 0][i], side: [0.02, 0, -0.03][i], turn: 1, seed: 2 }));

  function along(f, tau) { // s: how far round the path, and the pace there
    const p = f.spec.pace, q = f.seed;
    let s = tau + 0.42 * Math.sin(0.31 * tau + q) / 0.31 + 0.27 * Math.sin(0.83 * tau + q * 2.1) / 0.83 + 0.14 * Math.sin(1.9 * tau + q * 1.3) / 1.9;
    let v = 1 + 0.42 * Math.cos(0.31 * tau + q) + 0.27 * Math.cos(0.83 * tau + q * 2.1) + 0.14 * Math.cos(1.9 * tau + q * 1.3);
    const w = tau / f.spec.dart + q * 0.37 + 0.35 * Math.sin(0.11 * tau + q), n = Math.floor(w), x = (w - n) * f.spec.dart / 1.5, k = 1.25;   // a short dart now and then
    s += k * (n + ease(x)); if (x < 1) v += k * 6 * x * (1 - x) / 1.5;
    const free = f.kind === 'school' ? 0.25 : 0.6; s += free * Math.sin(0.15 * tau + f.i * 2.1); v += free * 0.15 * Math.cos(0.15 * tau + f.i * 2.1);       // friends drift apart and close up again
    return [s * p, v];
  }
  function curve(f, s, out) {
    const { at, reach, y, gap, edge } = f.spec, q = f.seed, a = s * f.turn;
    const wide = 1 + 0.10 * Math.sin(0.37 * s + q), eight = 0.42 * Math.sin(0.23 * s + q * 1.7);
    const out1 = 1 + f.side * (1 + 0.3 * Math.sin(0.31 * s + f.i * 1.9)) / reach[1];              // beside the leader: on a wider or a narrower round
    let x = at[0] + reach[0] * wide * (1 + (out1 - 1) * 0.6) * Math.cos(a) + 0.05 * Math.sin(0.29 * s + q * 3), z = at[1] + reach[1] * out1 * (Math.sin(a) + eight * Math.sin(2 * a)) + 0.03 * Math.sin(0.41 * s + q);
    x = soft(x, half.x - edge); z = soft(z, half.z - edge);
    let h = y[0] + y[1] * (0.65 * Math.sin(0.47 * s + q) + 0.45 * Math.sin(1.13 * s + q * 2.3)) + f.rise * (1 + 0.3 * Math.sin(0.7 * s + f.i * 2.7));
    h = over(h, floorAt(x, z) + gap * f.size + f.high * 0.35, 0.06);
    const lid = TOP - f.high * f.size - 0.022;
    h = -over(-h, -lid, 0.04);
    return out.set(x, h, z);
  }

  // ---------- moving them
  const BIAS = 0.35, SOFT = 5, SIDE = 0.8, EASY = 0.7, PACE = 8, LEAD = 0.24;                             // giving way: which side, how soft, how much sideways, how much of it at a time
  const RANK = { school: 3, tang: 2, butterfly: 1, clown: 0 };
  const nose = new V3(), tail = new V3(), dir = new V3(), dir2 = new V3(), up = new V3(), right = new V3(), m4 = new THREE.Matrix4(), scl = new V3(), push = new V3();
  let before = NaN;
  function pose(tau) {
    const many = Math.max(0, set.fish ?? 1);
    for (const f of fishes) {
      const [s, v] = along(f, tau - (f.kind === 'school' ? f.lag * 0.6 : 0)); f.s = s - f.lag; f.v = v;
      curve(f, f.s, f.pos);
      curve(f, f.s + 0.01, nose); f.way.subVectors(nose, f.pos); f.rate = Math.max(1e-3, nose.distanceTo(f.pos) / 0.01);     // room covered for each step of s
      f.speed = f.rate * v * f.spec.pace;
    }
    // Nobody swims through anybody: each fish is a long, flat egg, and two eggs that come close give way, early and softly.
    for (const f of fishes) { const d = Math.hypot(f.way.x, f.way.z) + 1e-6; f.hx = f.way.x / d; f.hz = f.way.z / d; f.now.copy(f.pos); const later = tau + LEAD - (f.kind === 'school' ? f.lag * 0.6 : 0); curve(f, along(f, later)[0] - f.lag, f.pos); f.from.copy(f.pos); }
    for (let turn = 0; turn < 5; turn++) {
      for (let i = 1; i < fishes.length; i++) for (let j = 0; j < i; j++) {
        const f = fishes[i], o = fishes[j], dx = f.pos.x - o.pos.x, dz = f.pos.z - o.pos.z, D = Math.hypot(dx, dz) + 1e-6;
        if (D > (f.long + o.long) * 1.9) continue;
        const nx = dx / D, nz = dz / D, c1 = nx * f.hx + nz * f.hz, c2 = nx * o.hx + nz * o.hz;
        const wide = Math.hypot(f.long * c1, f.thick * Math.sqrt(1 - c1 * c1)) + Math.hypot(o.long * c2, o.thick * Math.sqrt(1 - c2 * c2)), tall = f.tall + o.tall;
        const above = (RANK[f.kind] - RANK[o.kind] || o.i - f.i) > 0 ? 1 : -1, x = D / wide;  // who passes above is settled beforehand, so nobody hesitates
        let y = (f.pos.y - o.pos.y) / tall; y += above * BIAS * Math.exp(-x * x * 2 - y * y * 3);
        const q = Math.hypot(x, y) + 1e-4;
        if (q > 1.9) continue;
        const k = ((1 + q ** SOFT) ** (1 / SOFT) - (1 + 1.9 ** SOFT) ** (1 / SOFT) + 1.9) / q - 1; if (k <= 0) continue;
        const mine = o.tall * o.long / (f.tall * f.long + o.tall * o.long), px = dx * k * SIDE, pz = dz * k * SIDE, py = (y * (1 + k)) * tall - (f.pos.y - o.pos.y);
        f.pos.x += px * mine * EASY; f.pos.z += pz * mine * EASY; f.pos.y += py * mine * EASY;
        o.pos.x -= px * (1 - mine) * EASY; o.pos.z -= pz * (1 - mine) * EASY; o.pos.y -= py * (1 - mine) * EASY;
      }
      for (const f of fishes) {
        const e = f.spec.edge * 0.72; f.pos.x = soft(f.pos.x, half.x - e); f.pos.z = soft(f.pos.z, half.z - e);
        f.pos.y = Math.min(TOP - f.high * f.size - 0.012, Math.max(f.pos.y, floorAt(f.pos.x, f.pos.z) + f.high * f.size * 0.5));
      }
    }
    // Giving way takes a moment: the step aside follows softly (a damped spring), or at once when the clock has jumped.
    const gone = tau - before, calm = !(gone >= 0 && gone < 0.6); before = tau;
    for (const f of fishes) {
      push.subVectors(f.pos, f.from);
      if (calm) { f.off.copy(push); f.offV.set(0, 0, 0); }
      else { const w = PACE, n = Math.max(1, Math.ceil(gone / 0.02)), h = gone / n; for (let k = 0; k < n; k++) { dir.subVectors(push, f.off).multiplyScalar(w * w).addScaledVector(f.offV, -2 * w); f.offV.addScaledVector(dir, h); f.off.addScaledVector(f.offV, h); } }
      f.pos.copy(f.now).add(f.off);
      f.pos.y = Math.min(TOP - f.high * f.size - 0.012, Math.max(f.pos.y, floorAt(f.pos.x, f.pos.z) + f.high * f.size * 0.5));
    }
    let big = 0;
    for (const f of fishes) {
      const h = 0.5 * f.L * f.size / f.rate0;
      curve(f, f.s + h, nose); curve(f, f.s - h, tail);
      dir.subVectors(nose, tail);
      const flat = Math.hypot(dir.x, dir.z) + 1e-5; dir.y = Math.max(-0.55, Math.min(0.55, dir.y / flat)) * flat; dir.normalize();
      dir2.subVectors(nose, f.pos); const a1 = Math.atan2(dir2.z, dir2.x); dir2.subVectors(f.pos, tail);
      let bend = a1 - Math.atan2(dir2.z, dir2.x); bend = Math.atan2(Math.sin(bend), Math.cos(bend)); bend = 1.15 * Math.tanh(bend / 1.15);
      up.set(0, 1, 0); right.crossVectors(dir, up).normalize(); up.crossVectors(right, dir);
      const roll = 0.42 * bend * Math.min(1.4, f.speed / 0.09); up.addScaledVector(right, roll).normalize(); right.crossVectors(dir, up).normalize();
      f.ahead.copy(dir); f.bend = bend;
      const show = f.i < Math.ceil(f.mesh.count0 * many) || f.mesh.count0 === undefined ? 1 : 0;
      m4.makeBasis(dir, up, right).scale(scl.setScalar(f.size * show)).setPosition(f.pos);
      f.mesh.setMatrixAt(f.i, m4);
      const quick = f.speed / (f.L * f.size);
      const beat = f.s * f.rate0 / (f.L * f.size) * 5.6 + tau * 3.2 + f.i * 1.7;
      f.swim.setXYZW(f.i, beat, Math.min(0.125, 0.045 + 0.075 * quick), bend / (f.L * 0.5), 1);
      if (f.kind !== 'school' && big < 7) { const g = floorAt(f.pos.x, f.pos.z); u.uShade.value[big++].set(f.pos.x, f.pos.z, show, Math.min(1, (f.pos.y - g) / 0.55)); }
    }
    for (const m of shoals) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aSwim.needsUpdate = true; }
  }
  const shoals = [...new Set(fishes.map((f) => f.mesh))];
  for (const m of shoals) m.count0 = m.count;
  for (const f of fishes) { const { reach } = f.spec; f.long = 0.50 * f.L * f.size; f.tall = 0.92 * f.high * f.size; f.thick = 1.6 * f.wide * f.size; f.rate0 = (reach[0] + reach[1]) / 2 * 1.05; } // mean room per step: the beat follows the way swum

  // ---------- the eel in its hole and the seahorse on its stem
  const eelMesh = first(/^aq_eel/)[0]; let eel = null;
  if (eelMesh) {
    const g = baked(eelMesh), a = g.attributes.position, p = new V3(), q = new V3(), c = g.boundingBox.getCenter(new V3());
    let far = 0; for (let i = 0; i < a.count; i++) { q.fromBufferAttribute(a, i); if (q.distanceTo(c) > far) { far = q.distanceTo(c); p.copy(q); } }
    const tip = p.clone(); far = 0; for (let i = 0; i < a.count; i++) { q.fromBufferAttribute(a, i); if (q.distanceTo(tip) > far) { far = q.distanceTo(tip); p.copy(q); } }
    const head = tip.z > p.z ? tip : p.clone(), end = head === tip ? p : tip, d = head.clone().sub(end).normalize();
    const hole = head.clone().addScaledVector(d, -0.15);
    eel = { uHole: { value: hole }, uDir: { value: d }, uEel: { value: new V3() } };
    place(eelMesh, g, look({ EEL: 1 }, { ...eel, ...gloss(0.35, 0.10) }));
  }
  const horse = seahorseMesh ? { own: { value: new THREE.Matrix4() }, hold: new V3(seahorseG.boundingBox.min.x * 0.35 + seahorseG.boundingBox.max.x * 0.65, seahorseG.boundingBox.min.y + 0.03, (seahorseG.boundingBox.min.z + seahorseG.boundingBox.max.z) / 2) } : null;
  if (horse) place(seahorseMesh, seahorseG, look({ OWN: 1 }, { uOwn: horse.own, ...gloss(0.35, 0.14) }));

  // ---------- bubbles: all in the shader, each one born at a source, wobbling up, growing, gone at the surface
  const bubbleMesh = first(/^aq_bubbles/)[0], air = first(/^aq_airstone/)[0]?.geometry.boundingBox;
  if (bubbleMesh) {
    const src = air ? [(air.min.x + air.max.x) / 2, air.max.y, (air.min.z + air.max.z) / 2] : [0.6, FLOOR + 0.05, -0.3], N = 42;
    const ball = keep(new THREE.IcosahedronGeometry(1, 1)), mesh = new THREE.InstancedMesh(ball, keep(new THREE.ShaderMaterial({
      name: 'tank_bubbles', uniforms: u, transparent: true, depthWrite: false, toneMapped: false,
      vertexShader: /* glsl */`attribute vec4 aFrom, aHow; uniform float uTau, uTop; varying vec3 vN, vE; varying float vA;
        void main() {
          float life = fract(uTau * aHow.x + aHow.y), y = mix(aFrom.y, uTop - 0.004, pow(life, 0.92)), near = uTop - y;
          float r = aHow.z * (0.55 + 0.6 * life) * smoothstep(0.0, 0.05, life) * smoothstep(0.0, 0.012, near);
          float w = 0.006 + 0.030 * life, f = uTau * 3.1 + aFrom.w * 6.28;
          vec3 c = vec3(aFrom.x + w * (sin(f + y * 16.0) + 0.5 * sin(f * 0.6 + y * 9.0)), y, aFrom.z + w * cos(f * 0.9 + y * 13.0));
          vec3 squash = vec3(1.0 + 0.12 * sin(f * 2.3), 1.0 - 0.12 * sin(f * 2.3), 1.0);
          vec4 mv = modelViewMatrix * vec4(c + position * r * squash, 1.0);
          vN = normalize(mat3(modelViewMatrix) * normalize(position)); vE = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-mv.xyz); vA = 1.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`varying vec3 vN, vE; varying float vA; uniform float uLamp;
        void main() {
          vec3 n = normalize(vN); float f = 1.0 - max(0.0, dot(n, normalize(vE)));
          float rim = smoothstep(0.35, 0.95, f), spark = pow(max(0.0, dot(n, normalize(vec3(-0.45, 0.7, 0.6)))), 26.0), under = pow(max(0.0, dot(n, normalize(vec3(0.4, -0.75, 0.5)))), 8.0) * 0.5;
          gl_FragColor = vec4(vec3(0.80, 1.0, 1.0) * uLamp, clamp(0.10 + 0.62 * rim + spark + under, 0.0, 1.0));
          #include <colorspace_fragment>
        }` })), N);
    const from = new Float32Array(N * 4), how = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const spring = i % 7 === 6;                                             // some rise from the sand in front, one by one
      from.set(spring ? [-0.62, FLOOR + 0.03, 0.30, rnd(i, 5)] : [src[0] + 0.03 * (rnd(i, 6) - 0.5), src[1], src[2] + 0.03 * (rnd(i, 7) - 0.5), rnd(i, 5)], i * 4);
      how.set([(spring ? 0.10 : 0.20) * (0.85 + 0.35 * rnd(i, 8)), i / N * 7.13 + rnd(i, 9) * 0.1, spring ? 0.008 : 0.0065 + 0.0085 * rnd(i, 10) ** 2, 0], i * 4);
    }
    ball.setAttribute('aFrom', new THREE.InstancedBufferAttribute(from, 4)); ball.setAttribute('aHow', new THREE.InstancedBufferAttribute(how, 4));
    mesh.name = bubbleMesh.name; Object.assign(mesh.userData, bubbleMesh.userData); mesh.boundingSphere = new THREE.Sphere(mid.clone(), half.length()); mesh.renderOrder = 1;
    bubbleMesh.removeFromParent(); root.add(mesh); mesh.updateMatrixWorld(true); keep(mesh);
  }

  // ---------- the far panes: water that gets lighter towards the top, beams from the lamp, hills in the haze
  const plain = (name, vertex, fragment, extra = {}) => keep(new THREE.ShaderMaterial({ name, uniforms: u, toneMapped: false, vertexShader: vertex, fragmentShader: fragment, ...extra }));
  const PASS = /* glsl */`varying vec3 vPos, vNor, vToCam; void main() { vPos = position; vNor = normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vToCam = transpose(mat3(modelViewMatrix)) * (isOrthographic ? vec3(0.0, 0.0, 1.0) : -mv.xyz); gl_Position = projectionMatrix * mv; }`;
  if (backMesh) place(backMesh, backG, plain('tank_back', PASS, /* glsl */`varying vec3 vPos, vNor, vToCam; ${GLSL}
    void main() {
      float k = clamp((vPos.y - uFloor) / (uTop - uFloor), 0.0, 1.0), a = abs(vNor.x) > 0.5 ? vPos.z + 3.0 : vPos.x;
      vec3 col = tankWater(vPos.y);
      float hill = 0.20 + 0.055 * sin(a * 5.3 + 1.0) + 0.030 * sin(a * 12.7) + 0.012 * sin(a * 31.0), hill2 = 0.32 + 0.05 * sin(a * 3.7 + 2.6) + 0.022 * sin(a * 16.0 + 1.0);
      col = mix(col, vec3(0.008, 0.20, 0.40), 0.45 * smoothstep(0.02, -0.02, k - hill2));
      col = mix(col, vec3(0.004, 0.13, 0.30), 0.60 * smoothstep(0.015, -0.015, k - hill));
      float s = a * 7.0 + (1.0 - k) * 1.5, t = uTau * 0.22;                              // beams lean a little and fade on the way down
      float beam = 0.5 + 0.5 * sin(s + 1.7 * sin(s * 0.41 + t) + t * 1.3); beam *= 0.55 + 0.45 * sin(s * 2.3 - t * 2.1);
      col += vec3(0.10, 0.42, 0.42) * max(0.0, beam) * (0.10 + 0.55 * k * k);
      col += vec3(0.20, 0.55, 0.52) * tankNet(vec2(a * 9.0, k * 5.0), uTau) * smoothstep(0.55, 1.0, k) * 0.30;
      gl_FragColor = vec4(col * uLamp, 1.0);
      #include <colorspace_fragment>
    }`));

  // ---------- the surface, seen from above: ripples, glints, rings where the bubbles come up
  if (surfaceMesh) {
    const m = plain('tank_surface', /* glsl */`uniform float uTau; varying vec3 vPos, vToCam;
      void main() { vec3 p = position; p.y += 0.0035 * sin(p.x * 13.0 + uTau * 2.1) + 0.0030 * sin(p.z * 17.0 - uTau * 1.7 + p.x * 6.0); vPos = p; vec4 mv = modelViewMatrix * vec4(p, 1.0); vToCam = transpose(mat3(modelViewMatrix)) * (isOrthographic ? vec3(0.0, 0.0, 1.0) : -mv.xyz); gl_Position = projectionMatrix * mv; }`,
    /* glsl */`varying vec3 vPos, vToCam; uniform vec2 uAir; ${GLSL}
      void main() {
        vec2 p = vPos.xz; float t = uTau;
        vec2 g = vec2(cos(p.x * 13.0 + t * 2.1) * 0.045 + cos((p.x * 0.8 + p.y) * 27.0 - t * 2.6) * 0.050 + cos((p.x - p.y * 1.4) * 41.0 + t * 3.3) * 0.030,
                      cos(p.y * 17.0 - t * 1.7) * 0.050 + cos((p.x * 0.8 + p.y) * 27.0 - t * 2.6) * 0.060 - cos((p.x - p.y * 1.4) * 41.0 + t * 3.3) * 0.040);
        vec2 q = p - uAir; float r = length(q); g += q / (r + 0.01) * 0.22 * exp(-r * 7.0) * cos(r * 75.0 - t * 9.0);
        vec3 n = normalize(vec3(-g.x * 2.2, 1.0, -g.y * 2.2)), e = normalize(vToCam);
        float f = 0.03 + 0.97 * pow(1.0 - abs(dot(n, e)), 4.0), glint = pow(max(0.0, dot(n, normalize(e + normalize(vec3(-0.18, 1.0, -0.12))))), 260.0) * 0.6;
        float net = tankNet(p * 10.0, t * 1.1);
        vec3 col = mix(vec3(0.20, 0.80, 0.86), vec3(0.93, 1.0, 1.0), clamp(f * 1.4 + glint + net * 0.55, 0.0, 1.0));
        gl_FragColor = vec4(col * uLamp, clamp(0.10 + f * 0.6 + glint * 0.9 + net * 0.16, 0.0, 0.9));
        #include <colorspace_fragment>
      }`, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.uniforms = { ...u, uAir: { value: new THREE.Vector2(air ? (air.min.x + air.max.x) / 2 : 0.6, air ? (air.min.z + air.max.z) / 2 : -0.3) } };
    place(surfaceMesh, surfaceG, m).renderOrder = 2;
  }
  // ---------- one pane of glass: a line where the water stands, soft streaks that slide as the view turns
  const waterMesh = first(/^aquarium_water/)[0], glassMesh = first(/^aquarium_glass/)[0];
  if (glassMesh) {
    if (waterMesh) waterMesh.visible = false;
    place(glassMesh, baked(glassMesh), plain('tank_glass', PASS, /* glsl */`varying vec3 vPos, vNor, vToCam; ${GLSL}
      void main() {
        vec3 n = normalize(vNor), e = normalize(vToCam); if (dot(n, e) < 0.0) discard;
        float a = abs(n.x) > 0.5 ? vPos.z * n.x : vPos.x * n.z, h = vPos.y;
        float line = uTop + 0.0035 * sin(a * 13.0 + uTau * 2.1), up = smoothstep(line - 0.002, line + 0.002, h);
        float s = a * 1.25 - (h - 1.2) * 0.75 + dot(e, vec3(n.z, 0.0, -n.x)) * 0.9;
        float streak = smoothstep(0.30, 0.33, s) * smoothstep(0.50, 0.46, s) + 0.6 * smoothstep(0.55, 0.57, s) * smoothstep(0.62, 0.60, s);
        float rim = exp(-abs(h - line) * 260.0), glow = exp(-abs(h - line + 0.03) * 34.0) * (1.0 - up), fres = pow(1.0 - max(0.0, dot(n, e)), 4.0);
        gl_FragColor = vec4(mix(vec3(0.75, 1.0, 1.0), vec3(1.0), rim), clamp(streak * 0.085 + rim * 0.62 + glow * 0.13 + fres * 0.28, 0.0, 0.85) * min(1.0, uLamp));
        #include <colorspace_fragment>
      }`, { transparent: true, depthWrite: false })).renderOrder = 3;
  }

  // ---------- every frame
  const clock = { speed: set.speed ?? 1, off: 0 };
  function step(dt, t) {
    const speed = set.speed ?? 1;
    if (speed !== clock.speed) { clock.off += t * (clock.speed - speed); clock.speed = speed; } // a new pace goes on from where they are
    const tau = 40 + t * speed + clock.off; u.uTau.value = tau; u.uLamp.value = set.lamp ?? 1;
    pose(tau);
    if (eel) {
      let near = 9; const h = eel.uHole.value, d = eel.uDir.value;
      for (const f of fishes) near = Math.min(near, Math.hypot(f.pos.x - h.x - d.x * 0.14, f.pos.y - h.y - d.y * 0.14, f.pos.z - h.z - d.z * 0.14) - f.L * f.size * 0.4);
      const wish = ease((0.55 + 0.6 * Math.sin(0.26 * tau) + 0.35 * Math.sin(0.61 * tau + 1)) / 1.1), calm = ease((near - 0.03) / 0.12);
      eel.uEel.value.set(-0.185 + 0.25 * wish * calm + 0.006 * Math.sin(tau * 1.6), Math.sin(0.44 * tau) * 0.8 + 0.3 * Math.sin(1.13 * tau), 0); // from 3 cm inside to well out
    }
    if (horse) {
      const h = horse.hold; weedPush(h.x, h.y, h.z, tau, push);
      const tilt = 0.10 * Math.sin(0.8 * tau) + 0.05 * Math.sin(1.9 * tau + 1), yaw = 0.35 * Math.sin(0.33 * tau) + 0.12 * Math.sin(0.9 * tau + 2);
      horse.own.value.makeTranslation(h.x + push.x, h.y + 0.010 * Math.sin(1.15 * tau), h.z + push.z)
        .multiply(m4.makeRotationY(yaw)).multiply(m4.makeRotationZ(tilt)).multiply(m4.makeTranslation(-h.x, -h.y, -h.z));
    }
  }
  ctx.steps.push(step);
  return { fishes, step, floorAt, half, mid, TOP };
}

// ---- air: what floats. Dust that shows only where the window's light falls, steam over the cups, bubbles, shafts of light that
// shimmer with the water, and a soft shine around the lamps. All of it is flat cards placed by the vertex shader: one draw each.
function fxAir(ctx) {
  const { THREE, u, room, settings: S, api } = ctx;
  const bounds = (o) => new THREE.Box3().setFromObject(o);
  const seeded = (n) => { let s = n * 9301 + 49297; return () => ((s = (s * 16807) % 2147483647) & 0xfffffff) / 0x10000000; };
  const card = (uniforms, vertexShader, fragmentShader, blending = THREE.NormalBlending) => new THREE.ShaderMaterial({ uniforms: { uTime: u.uTime, ...uniforms }, vertexShader, fragmentShader, blending, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const group = new THREE.Group(); group.name = 'fx_air'; room.add(group);
  ctx.bin.push({ dispose() { group.removeFromParent(); } });
  for (const o of ctx.find(/^fx_(motes|bubbles)/)) o.visible = false;             // the still ones of the glb
  const end = '\n#include <colorspace_fragment>\n}';
  // a card that faces the viewer: `at` in room units, `size` in room units
  const face = 'vec4 fxFace(vec3 at, vec2 size) { vec4 v = viewMatrix * modelMatrix * vec4(at, 1.); v.xy += position.xy * size * length(modelMatrix[0].xyz); return projectionMatrix * v; }\n';

  // ---- dust in the light of the window
  const glass = ctx.piece('window_glass')[0] ?? ctx.piece('window_frame')[0], win = glass ? bounds(glass) : new THREE.Box3(new THREE.Vector3(1.7, 0.5, -4.5), new THREE.Vector3(4.8, 3.8, -4.4));
  const r = seeded(7), motes = { value: 1 };
  const dust = ctx.cards(64, { aAt: [3, () => {
    const far = 0.25 + r() * 0.75, x = win.min.x + 0.25 + r() * (win.max.x - win.min.x - 0.5), y = win.min.y + 0.35 + r() * (win.max.y - win.min.y - 0.7), run = far * Math.min(y / 0.674, 5.2);
    return [x, Math.max(0.12, y - run * 0.674), win.max.z + 0.15 + run];
  }], aSeed: [4, () => [r(), r(), r(), r()]] }, card({ uMotes: motes }, `attribute vec3 aAt; attribute vec4 aSeed; uniform float uTime, uMotes; varying vec2 vP; varying float vA;
${face}void main() { float life = 9. + 8. * aSeed.x, age = fract(uTime / life + aSeed.y), a = 6.2831853 * aSeed.z;
  vec3 p = aAt + vec3(cos(a), .18 - .35 * aSeed.w, sin(a)) * (age - .5) * .55 + .05 * vec3(sin(uTime * .5 + a * 3.), sin(uTime * .37 + a * 5.), sin(uTime * .43 + a * 7.));
  float glint = pow(.5 + .5 * sin(uTime * (.6 + aSeed.w) + a * 9.), 3.);          // it turns, and catches the sun now and then
  vP = position.xy * 2.; vA = sin(3.14159 * age) * (.1 + .5 * glint) * uMotes;
  gl_Position = fxFace(p, vec2(.013 + .016 * aSeed.x * aSeed.x)); }`,
  `varying vec2 vP; varying float vA; void main() { float d = dot(vP, vP); if (d > 1.) discard; float s = (1. - d) * exp(-d * 2.2); gl_FragColor = vec4(vec3(1., .9, .68), s * vA);${end}`, THREE.AdditiveBlending), 6);
  group.add(dust);

  // ---- steam: two soft wisps over each cup of something hot
  const cups = [...ctx.piece('desk_coffee'), ...ctx.piece('side_coffee')].map((o) => { const b = bounds(o); return [(b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2]; }), steam = { value: 1 };
  if (cups.length) group.add(ctx.cards(cups.length * 2, { aAt: [4, (i) => [...cups[i >> 1], i * 1.9]] }, card({ uSteam: steam }, `attribute vec4 aAt; uniform float uTime; varying vec2 vP; varying float vN;
void main() { float h = position.y + .5, n = aAt.w; vP = vec2(position.x * 2., h); vN = n;
  vec3 p = aAt.xyz + vec3(.02 * sin(n * 5.), .005 + h * (.3 + .06 * sin(n * 3.)), .02 * cos(n * 5.));
  p.xz += h * h * .06 * vec2(sin(uTime * .7 - h * 2.4 + n), cos(uTime * .55 - h * 2. + n * 1.7));
  vec4 v = viewMatrix * modelMatrix * vec4(p, 1.); v.x += position.x * (.05 + .1 * h) * length(modelMatrix[0].xyz); gl_Position = projectionMatrix * v; }`,
  `uniform float uTime, uSteam; varying vec2 vP; varying float vN;
void main() { float h = vP.y, bend = .55 * sin(h * 7. - uTime * 1.3 + vN) * h + .25 * sin(h * 15. - uTime * 2.1 + vN * 3.) * h;
  float body = exp(-pow((vP.x - bend * .7) / (.22 + .34 * h), 2.)) * (1. - smoothstep(.75, 1., abs(vP.x)));
  float puff = .55 + .45 * sin(h * 5. - uTime * 1.7 + vN * 2.) * sin(uTime * .4 + vN);
  gl_FragColor = vec4(vec3(1.), body * puff * smoothstep(0., .14, h) * pow(1. - h, 1.4) * .52 * uSteam);${end}`), 7));

  // ---- bubbles: thin films that rise and wobble; the rim shines and carries a faint rainbow
  const POOL = 260, aFrom = [], aLife = [], pool = ctx.cards(POOL, { aFrom: [4, () => [0, -9, 0, 0]], aLife: [4, () => [-99, 1, 0, 0]] }, card({}, `attribute vec4 aFrom, aLife; uniform float uTime; varying vec2 vP; varying vec4 vB;
${face}void main() { float age = uTime - aLife.x, t = age / aLife.y, n = aLife.z, r = aFrom.w; vP = position.xy * 2.;
  if (t < 0. || t > 1.04) { gl_Position = vec4(2., 2., 2., 1.); vB = vec4(0.); return; }
  float up = age * (.42 + .3 * smoothstep(0., 2.5, age)) * aLife.w, sway = min(age, 1.5) * .07;
  vec3 p = aFrom.xyz + vec3(sin(age * 1.15 + n) * sway + sin(age * .43 + n * 3.) * sway * 1.6, up, cos(age * .97 + n * 2.) * sway + cos(age * .37 + n * 5.) * sway * 1.5);
  p.xz -= vec2(.05, -.07) * age * .5;
  float pop = smoothstep(1., 1.04, t), grow = smoothstep(0., .5, age) * (1. + .45 * pop), w = sin(age * 5.2 + n * 4.) * .07 * exp(-age * .25) + sin(age * 2.7 + n) * .03;
  gl_Position = fxFace(p, 2.12 * r * grow * vec2(1. + w, 1. - w)); vB = vec4(n, age, pop, smoothstep(0., .4, age)); }`,
  `varying vec2 vP; varying vec4 vB;
void main() { float d = length(vP) * 1.06; if (d > 1.) discard;
  float edge = 1. - smoothstep(.95, 1., d), z = sqrt(max(0., 1. - d * d)), rim = pow(1. - z, 2.4);
  float film = vB.x * 2. + 7. * (1. - z) + 1.3 * vP.y + .5 * sin(vP.x * 3. + vB.y * .9 + vB.x);          // thickness runs down the skin
  vec3 rainbow = .5 + .5 * cos(film + vec3(0., 2.1, 4.2));
  float shine = exp(-dot(vP - vec2(-.42, .5), vP - vec2(-.42, .5)) * 42.) + .45 * exp(-dot(vP - vec2(.46, -.48), vP - vec2(.46, -.48)) * 30.);
  float bow = smoothstep(.1, .0, abs(length(vP - vec2(.1, -.12)) - .8)) * smoothstep(.1, .9, vP.y - vP.x) * .5;
  vec3 c = mix(vec3(.62, .86, .95), rainbow, .5) * (.75 + .6 * rim) + shine * 1.2 + bow * .5;
  c = mix(c, c * vec3(.62, .84, .96), .55 * rim);                                                          // enough body to show before pale sand too
  float a = (rim * .86 + .05 + shine * .95 + bow * .5) * edge * vB.w;
  a = mix(a, smoothstep(.72, .9, d) * edge * .5, step(.001, vB.z)) * (1. - vB.z);
  gl_FragColor = vec4(c, min(a, .95));${end}`), 8);
  pool.visible = false; group.add(pool);
  let next = 0, quiet = -1, last = null, lastTick = null;
  const box = { x0: -4.6, x1: 4.6, z0: -4.1, z1: 4.1 };
  const blow = (at, radius, start, life, pace) => {
    const { aFrom: f, aLife: l } = pool.geometry.attributes, i = next = (next + 1) % POOL;
    f.setXYZW(i, at[0], at[1], at[2], radius); l.setXYZW(i, start, life, Math.random() * 6.28, pace); f.needsUpdate = l.needsUpdate = true;
    quiet = Math.max(quiet, start + life + 1); pool.visible = true;
  };
  /** Bubbles for the 泡 button. count: how many; from: {x, y, z} they come from (Muse's wand, the tank), or nowhere in particular = all over the room. */
  api.bubbles = ({ count = 80, from = null } = {}) => {
    const now = u.uTime.value, n = Math.min(POOL, Math.round(count * S.air.bubbles));
    for (let i = 0; i < n; i++) {
      const big = Math.random(), radius = (0.05 + 0.2 * big * big) * (from ? 0.6 : 1), a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * 0.22;
      const at = from ? [from.x + Math.cos(a) * d, from.y + Math.random() * 0.1, from.z + Math.sin(a) * d] : [box.x0 + Math.random() * (box.x1 - box.x0), 0.05 + Math.random() * 0.5, box.z0 + Math.random() * (box.z1 - box.z0)];
      const pace = 0.8 + 0.4 * Math.random(), room = (4.05 - at[1]) / (0.68 * pace);       // never above the top of the walls
      blow(at, radius, now + Math.random() * (from ? 2.4 : 1.8), Math.min(room + 0.6, 3.4 + Math.random() * 3), pace);
    }
  };
  const tank = ctx.piece('aquarium_water')[0] ?? ctx.piece('aq_surface')[0], brim = tank ? bounds(tank) : null;

  // ---- shafts of light: leaning cards that contain the sun's direction, so what the water does shows as long streaks
  const beams = { value: 0 };
  if (u.uCaustics) {
    const shafts = ctx.cards(5, { aDepth: [1, (i) => [-3.1 + i * 1.35]] }, card({ uCaustics: u.uCaustics, uSwell: u.uSwell, uFxSun: u.uFxSun, uFxLight: u.uFxLight, uFxDrift: u.uFxDrift, uFxGain: u.uFxGain, uBeams: beams }, `attribute float aDepth; uniform vec3 uFxSun; varying vec3 vP; varying float vSide;
void main() { vec3 eye = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])), across = cross(uFxSun, eye); float turn = length(across); across /= max(turn, 1e-3);
  vec3 flat_ = normalize(vec3(eye.x, 0., eye.z) + 1e-4), mid = vec3(0., 2.1, 0.) + flat_ * aDepth;       // stacked away from the viewer
  vP = mid + across * position.x * 13. + uFxSun * position.y * 11. / max(uFxSun.y, .3);
  vSide = smoothstep(.12, .4, turn) * (1. - smoothstep(.78, .95, eye.y));                                    // nothing when seen along the light or from above
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
    `uniform sampler2D uCaustics, uSwell; uniform vec3 uFxSun; uniform vec4 uFxLight, uFxDrift; uniform float uFxGain, uBeams; varying vec3 vP; varying float vSide;
void main() {
  vec3 v = isOrthographic ? -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(vP - cameraPosition);
  vec2 q = (vP.xz - uFxSun.xz * (vP.y / max(uFxSun.y, .25))) * uFxLight.w;
  float net = textureLod(uCaustics, q * .8 + uFxDrift.xy, 3.1).r * uFxGain, swell = texture2D(uSwell, mat2(.83, -.56, .56, .83) * q * .31 + uFxDrift.zw).r * 3.5;
  float light = smoothstep(.85, 1.9, net * (.35 + .65 * swell) + .25 * (swell - 1.));
  // inside the room only, softly
  vec3 lo = smoothstep(vec3(-4.95, .5, -4.45), vec3(-3.9, 2.3, -3.4), vP), hi = 1. - smoothstep(vec3(3.6, 2.6, 3.0), vec3(4.9, 4.0, 4.4), vP);
  float in_ = lo.x * lo.y * lo.z * hi.x * hi.y * hi.z;
  // what stands behind this point: a blue wall shows a beam, the pale floor hardly, the open sides not at all
  vec2 toLeft = vP.yz + v.yz * ((-5. - vP.x) / min(v.x, -1e-3)), toBack = vP.xy + v.xy * ((-4.5 - vP.z) / min(v.z, -1e-3));
  float left = step(v.x, -.02) * smoothstep(.0, .7, toLeft.x) * (1. - smoothstep(3.6, 4.15, toLeft.x)) * smoothstep(-4.5, -4.3, toLeft.y) * (1. - smoothstep(3.7, 4.4, toLeft.y));
  float back = step(v.z, -.02) * smoothstep(.0, .7, toBack.x) * (1. - smoothstep(3.6, 4.15, toBack.x)) * smoothstep(-5., -4.8, toBack.y) * (1. - smoothstep(4.2, 4.9, toBack.y));
  vec2 toFloor = vP.xz + v.xz * (vP.y / max(-v.y, 1e-3)); vec2 f = smoothstep(vec2(5., 4.5), vec2(4.2, 3.7), abs(toFloor));
  float a = light * in_ * vSide * max(max(left, back), .3 * f.x * f.y * step(v.y, -.02));
  gl_FragColor = vec4(vec3(.62, .9, 1.) , a * .115 * uBeams);${end}`, THREE.AdditiveBlending), 5);
    group.add(shafts);
    ctx.steps.push(() => { beams.value = S.light.beams; shafts.visible = beams.value > 0.001; });
  }

  // ---- the shine around lamps and the candle
  const lights = [], add = (name, size, colour, power, live, dy = 0) => { for (const o of ctx.piece(name)) { const b = bounds(o), c = b.getCenter(new THREE.Vector3()); lights.push([[c.x, c.y + dy, c.z, size], [...colour, power], live]); } };
  add('jelly_core', 2.1, [0.95, 0.72, 1], 0.11, 1, -0.05); add('pendant_bulb', 1.7, [1, 0.78, 0.5], 0.17, 0); add('desk_lamp_bulb', 1.2, [1, 0.78, 0.5], 0.2, 0); add('lamp_bulb', 1.2, [1, 0.78, 0.5], 0.2, 0); add('lantern_flame', 1.25, [1, 0.62, 0.26], 0.33, 2);
  const lamps = { value: 1 };
  if (lights.length) group.add(ctx.cards(lights.length, { aAt: [4, (i) => lights[i][0]], aColour: [4, (i) => lights[i][1]], aLive: [1, (i) => [lights[i][2]]] }, card({ uLamps: lamps }, `attribute vec4 aAt, aColour; attribute float aLive; uniform float uTime, uLamps; varying vec2 vP; varying vec4 vC;
void main() { float f = aLive > 1.5 ? 1. + .16 * (.5 * sin(uTime * 6.1) + .3 * sin(uTime * 9.7 + 1.) + .2 * sin(uTime * 14.3 + 2.)) : 1. + aLive * .22 * sin(uTime * .85 + aAt.x * 9.);
  vP = position.xy * 2.; vC = vec4(aColour.rgb, aColour.a * f * uLamps);
  vec4 v = viewMatrix * modelMatrix * vec4(aAt.xyz, 1.); v.xy += position.xy * aAt.w * (.94 + .06 * f); v.z += .55; gl_Position = projectionMatrix * v; }`,
  `varying vec2 vP; varying vec4 vC; void main() { float d = dot(vP, vP); if (d > 1.) discard; float s = (1. - d); gl_FragColor = vec4(vC.rgb, vC.a * s * s * (.35 + .65 * exp(-d * 5.)));${end}`, THREE.AdditiveBlending), 4));

  ctx.steps.push((dt, t) => {
    motes.value = S.air.motes; steam.value = S.air.steam; lamps.value = S.lamps;
    pool.visible = t < quiet;
    // now and then a single bubble leaves the tank
    const tick = Math.floor(t / 17);
    if (lastTick !== null && tick === lastTick + 1 && t - last < 1 && S.air.bubbles > 0 && brim) blow([brim.min.x + (0.2 + 0.6 * Math.random()) * (brim.max.x - brim.min.x), brim.max.y, brim.min.z + (0.3 + 0.5 * Math.random()) * (brim.max.z - brim.min.z)], 0.035 + 0.03 * Math.random(), t, 2.6 + Math.random(), 0.8);
    lastTick = tick; last = t;
  });
}

// ---- lamp: the glowing jellyfish that floats in the room. It hangs on nothing: it beats, rises a little with each beat, sinks, leans
// where it drifts, and its arms follow late. Dim by day; from dusk on it lights what is around it (light.js adds that light to every
// material: no PointLight). One draw for each jellyfish and one for all their halos. Size, place and number come from the glb
// (blender/room_jelly.py); settings.jelly.{size, glow, drift} change them while it runs.
function fxLamp(ctx) {
  const { THREE, u, room, settings: S } = ctx, bodies = ctx.piece('float_jelly_body');
  ctx.lamps = [];
  if (!bodies.length) return;
  const BEAT = `float jBeat(float t) { float f = fract(t); return smoothstep(0., .17, f) * (1. - smoothstep(.17, .66, f)); }\n`, PACE = 5.2;
  const beat = (t) => { const f = t - Math.floor(t), s = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); }; return s(0, 0.17, f) * (1 - s(0.17, 0.66, f)); };
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), up = V(0, 1, 0), lean = V(), turn = new THREE.Quaternion(), tilt = new THREE.Quaternion(), pose = new THREE.Matrix4(), scale = V(), at = V();
  const power = { value: new THREE.Vector2(1, 0) };         // glow of the body, how dark it is outside
  const all = bodies.map((mesh, i) => {
    mesh.updateWorldMatrix(true, false);
    const home = V().setFromMatrixPosition(mesh.matrixWorld), size = V().setFromMatrixScale(mesh.matrixWorld).x, yaw = Math.atan2(-mesh.matrixWorld.elements[2], mesh.matrixWorld.elements[0]);
    const own = { uJ: { value: new THREE.Vector4(0, 0, i * 1.7, 1) }, uLag: { value: V() } };
    const m = mesh.material.clone(); m.side = THREE.DoubleSide; m.forceSinglePass = true; m.transparent = true; m.depthWrite = false; m.userData.fxOwn = true;
    ctx.hook(m, 'fxJelly', (s) => {
      Object.assign(s.uniforms, own, { uPower: power });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
uniform vec4 uJ; uniform vec3 uLag; varying vec3 vJ; varying vec3 vHeart;   // uJ: beats so far, time, phase, size
${BEAT}`).replace('#include <begin_vertex>', `#include <begin_vertex>
  { vec3 p = position; float down = clamp(-p.y / 1.6, 0., 1.), rim = p.y > 0. ? smoothstep(.46, .02, p.y) : exp(p.y * 2.6), c = jBeat(uJ.x - down * .34);
    vJ = p; vHeart = vec3((modelViewMatrix * vec4(0., .2, 0., 1.)).xy, length(modelMatrix[0].xyz));
    p.xz *= 1. - .15 * c * rim; p.y += p.y > 0. ? c * (.045 * (1. - rim) - .035 * rim) : -.035 * c * exp(p.y * 4.) - down * .07 * c;
    float az = atan(p.z, p.x + 1e-5), r = min(length(p.xz) * 3., 1.), w = pow(down, 1.25);
    p.xz += w * (.085 * vec2(sin(uJ.y * .8 - down * 5.2 + az * 2. * r + uJ.z), sin(uJ.y * .67 - down * 4.6 + az * r + uJ.z * 1.7)) + .03 * vec2(sin(uJ.y * 1.7 - down * 11. + az * 3.), cos(uJ.y * 1.5 - down * 10. + az * 2.)));
    p += uLag * down * (.5 + .9 * down); transformed = p; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform vec4 uJ; uniform vec2 uPower; varying vec3 vJ; varying vec3 vHeart;
${BEAT}`).replace('#include <opaque_fragment>', `{ vec3 eye = isOrthographic ? vec3(0., 0., 1.) : normalize(vViewPosition);
    float edge = pow(1. - abs(dot(normalize(vNormal), eye)), 2.), throb = jBeat(uJ.x - .05), hang = smoothstep(-.02, -.10, vJ.y);
    vec2 off = (-vViewPosition.xy - vHeart.xy) / vHeart.z; float halo = exp(-dot(off, off) * 11.) * (1. - .55 * hang);
    vec3 own = vColor.rgb, warm = vec3(1., .56, .25), lit = own * (.46 + .5 * edge * (1. - hang)) + mix(own, warm, .6) * halo * (1.15 + .45 * throb) * (1. + .45 * uPower.y);
    bool heart = vColor.a > .985; float core = abs(dot(normalize(vNormal), eye));
    if (heart) lit = mix(vec3(1.2, .66, .34), vec3(1.6, 1.28, .82), core) * (.9 + .25 * throb);
    outgoingLight = outgoingLight * .22 + lit * uPower.x * mix(1., 1. - .35 * clamp(-vJ.y / 1.5, 0., 1.), hang);
    diffuseColor.a = heart ? .25 + .6 * core : clamp(vColor.a * mix((.62 + .95 * edge) * (1. - .42 * halo * (1. - uPower.y)) + .3 * halo * uPower.y, .92, hang), 0., .96); }
#include <opaque_fragment>`);
    });
    mesh.material = m; mesh.castShadow = mesh.receiveShadow = false; mesh.renderOrder = 3; mesh.matrixAutoUpdate = false; ctx.bin.push(m);
    const g = mesh.geometry; g.computeBoundingBox(); g.boundingBox.expandByScalar(0.24 / size); g.computeBoundingSphere(); g.boundingSphere.radius += 0.3 / size;
    const lamp = { mesh, home, size, yaw, own, n: i * 2.31, pace: PACE * [1, 1.19, 0.87][i % 3], back: new THREE.Matrix4().copy(mesh.parent.matrixWorld).invert(), at: new THREE.Vector4(home.x, home.y, home.z, 1), light: V() };
    ctx.lamps.push(lamp);
    return lamp;
  });

  // the halo: a soft disc behind the bell and one wide, faint one
  const halos = { value: all.map(() => new THREE.Vector4()) };
  const cards = ctx.cards(all.length, { aWho: [1, (i) => [i]] }, new THREE.ShaderMaterial({ uniforms: { uHalo: halos, uPower: power }, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float aWho; uniform vec4 uHalo[${all.length}]; varying vec2 vP;
void main() { vec4 h = uHalo[int(aWho + .5)]; vP = position.xy * 2.; vec4 v = viewMatrix * vec4(h.xyz, 1.); v.xy += position.xy * h.w; v.z -= .1 * h.w; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform vec2 uPower; varying vec2 vP;
void main() { float d = dot(vP, vP); if (d > 1.) discard; float s = (1. - d) * (1. - d);
  gl_FragColor = vec4(mix(vec3(1., .42, .34), vec3(1., .56, .28), exp(-d * 6.)), s * (.07 + .24 * exp(-d * 7.)) * uPower.x * (.35 + .55 * uPower.y));
  #include <colorspace_fragment>
}` }), 2);
  room.add(cards); ctx.bin.push({ dispose() { cards.removeFromParent(); } });

  const where = (l, t, out) => { const a = 0.55 * Math.min(1, 0.6 + 0.4 * l.size), f = t / l.pace + l.n;   // a slow wandering, and a lift with every beat
    return out.set(l.home.x + a * (0.17 * Math.sin(t * 0.13 + l.n) + 0.06 * Math.sin(t * 0.31 + l.n * 2)), l.home.y + 0.1 * Math.sin(t * 0.17 + l.n * 1.3) * a + 0.055 * l.size * Math.sin((f - 0.2) * Math.PI * 2), l.home.z + a * (0.15 * Math.sin(t * 0.109 + l.n * 1.7 + 1) + 0.05 * Math.sin(t * 0.27 + l.n))); };
  const before = V();
  ctx.steps.push((dt, t) => {
    const J = S.jelly, dark = ctx.dark();
    const glow = J.glow * S.lamps; power.value.set((0.84 + 0.5 * dark) * glow, dark);
    all.forEach((l, i) => {
      const q = t * J.drift, f = q / l.pace + l.n; where(l, q, at); where(l, q - 0.9, before);
      lean.subVectors(at, before); const size = l.size * J.size;                       // where it is going: it leans that way, the arms stay behind
      l.own.uJ.value.set(f % 4096, q % 6283.185, l.n, size);
      turn.setFromAxisAngle(up, l.yaw + 0.5 * Math.sin(q * 0.07 + l.n)); before.set(lean.z * 1.5 + 0.045 * Math.sin(q * 0.41 + l.n), 0, -lean.x * 1.5 + 0.045 * Math.sin(q * 0.35 + l.n * 2));
      const a = before.length(); tilt.setFromAxisAngle(a > 1e-5 ? before.divideScalar(a) : up, Math.min(a, 0.32)); tilt.multiply(turn);
      l.mesh.matrix.multiplyMatrices(l.back, pose.compose(at, tilt, scale.setScalar(size))); l.mesh.matrixWorldNeedsUpdate = true;
      l.own.uLag.value.copy(lean).multiplyScalar(-2.2 / size).applyQuaternion(tilt.invert()); l.own.uLag.value.y *= 0.4;
      const throb = 0.9 + 0.16 * beat(f - 0.05);
      halos.value[i].set(at.x, at.y + 0.12 * size, at.z, 3.3 * size);
      l.at.set(at.x, at.y - 0.05 * size, at.z, 2.6 + 2.4 * size);
      l.light.set(1, 0.62, 0.36).multiplyScalar((0.6 + 8 * dark) * (0.35 + 0.75 * Math.min(1.4, size)) * throb * glow);
    });
  });
}

// ---- code: what Muse writes on the shell laptop. A small program about this very room, made up for it; it really runs (test/code.mjs
// puts every stage on disk and lets node try it). Each piece starts from `from`, then Muse does the steps:
//   ['at', text] cursor behind this text   ['put', text] types it   ['slip', text] types and takes it back   ['cut', n] deletes n letters
//   ['wait', seconds] thinks               ['run', command]          ['bad' | 'ok', lines] what the terminal answers
const FX_CODE = [
  { file: 'kurage.js', from: `// くらげのランプを、ふわふわさせる
import { tide } from './tide.js'

const BEAT = 5.2          // ひと拍の秒数
`, steps: [
    ['at', '秒数\n'], ['put', 'const ease = x => x * x * (3 - 2 * x)\n\n'], ['wait', 1.2],
    ['put', '/** t 秒後の、くらげの高さと明るさ */\nexport function kurage(t) {\n  const p = (t / BEAT) % 1\n'],
    ['slip', '  const squash'], ['put', '  const squeeze = p < 0.2\n    ? ease(p / 0.2)       // きゅっ\n    : ease((1 - p) / 0.8) // ふわあ\n'], ['wait', 1.4],
    ['put', '  return {\n    y: 3 + 0.1 * tide(t) + 0.12 * squeeze,\n    width: 1 - 0.15 * squeeze,\n    glow: isNight(t) ? 1 : 0.2,\n  }\n}\n'],
    ['wait', 0.9], ['run', 'npm test kurage'],
    ['bad', ['✖ くらげは、夜に光る', '  ReferenceError: isNight is not defined', '    at kurage (kurage.js:16:11)']],
    ['at', 'import { tide'], ['put', ', isNight'], ['wait', 0.6], ['run', 'npm test kurage'],
    ['ok', ['✔ くらげは、夜に光る', '✔ きゅっとすると、のぼる', '2 passed  0 failed']],
  ] },
  { file: 'tide.js', from: `// この部屋の潮。12時間25分で、満ちて引く
const MINUTE = 60
const HOUR = 60 * MINUTE
`, steps: [
    ['at', '60 * MINUTE\n'], ['put', 'const PERIOD = 12 * HOUR + 25 * MINUTE\n\n'], ['wait', 0.8],
    ['put', '/** 1 が満ち潮、-1 が引き潮 */\nexport const tide = s =>\n  Math.cos((2 * Math.PI * s) / PERIOD)\n\n'],
    ['put', '/** つぎの満ち潮まで、あと何秒 */\nexport const untilHigh = s =>\n  PERIOD - (s % PERIOD)\n\n'], ['wait', 1.3],
    ['put', 'export const isNight = s => {\n  const hour = (s / HOUR) % 24\n'], ['slip', '  return hour > 19'], ['put', '  return hour >= 18.5 && hour < 5.5\n}\n'],
    ['wait', 0.8], ['run', 'npm test tide'],
    ['bad', ['✖ 夜の 9 時は、夜', '  AssertionError: false !== true', '    at test.js:15:10']],
    ['at', '18.5 &&'], ['cut', 2], ['put', '||'], ['wait', 0.6], ['run', 'npm test tide'],
    ['ok', ['✔ 夜の 9 時は、夜', '✔ 満ち潮は、12時間25分ごと', '2 passed  0 failed']],
  ] },
  { file: 'yacht.js', from: `// 窓の海に、ヨットをうかべる
import { tide } from './tide.js'

`, steps: [
    ['at', "tide.js'\n\n"], ['put', '/** x の場所の、t 秒後の波の高さ */\nexport const wave = (x, t) =>\n  0.06 * Math.sin(x * 1.7 + t) +\n  0.03 * Math.sin(x * 4.1 - t * 1.6)\n\n'], ['wait', 1.2],
    ['put', 'export function yacht(t) {\n  const x = 6 * Math.sin(t / 40)\n'], ['slip', '  const katamuki'], ['put', '  const rise = wave(x + 0.1, t)\n             - wave(x - 0.1, t)\n'],
    ['put', '  return {\n    x,\n    y: 0.1 * tide(t) + wave(x, t),\n    tilt: Math.atan(rise / 0.2) * 180,\n  }\n}\n'],
    ['wait', 0.9], ['run', 'npm test yacht'],
    ['bad', ['✖ ヨットは、ひっくり返らない', '  AssertionError: 転覆しました', '    at test.js:24:12']],
    ['at', '/ 0.2) * 180'], ['wait', 1.0], ['cut', 6], ['wait', 0.6], ['run', 'npm test yacht'],
    ['ok', ['✔ ヨットは、ひっくり返らない', '✔ 波にあわせて、上がり下がり', '2 passed  0 failed']],
  ] },
  { file: 'oyatsu.js', from: `// おやつを、みんなで分ける
const friends = [
  'かに', 'やどかり', 'ひとで', 'くらげ',
]
`, steps: [
    ['at', ']\n'], ['put', '\n/** クッキーを分ける。あまりは Muse の */\nexport function share(cookies) {\n'], ['wait', 0.9],
    ['put', '  const each = Math.floor(\n    cookies / friends.length\n  )\n'], ['slip', '  const amari = '], ['put', '  const rest = cookies % friends.length\n'], ['wait', 0.7],
    ['put', '  return { each, muse: rest }\n}\n'],
    ['wait', 0.9], ['run', 'npm test oyatsu'],
    ['bad', ['✖ Muse も、おやつを食べる', '  AssertionError: Muse のぶんが 0 こ', '    at test.js:29:10']],
    ['at', "'くらげ',"], ['wait', 0.8], ['put', "\n  'Muse',"], ['wait', 0.5], ['at', 'muse: '], ['put', 'each + '], ['wait', 0.6], ['run', 'npm test oyatsu'],
    ['ok', ['✔ Muse も、おやつを食べる', '✔ ひとつも、のこらない', '2 passed  0 failed']],
  ] },
];
const FX_CODE_TEST = `import test from 'node:test'
import assert from 'node:assert/strict'
import { kurage } from './kurage.js'
import { isNight, untilHigh } from './tide.js'
import { yacht, wave } from './yacht.js'
import { share } from './oyatsu.js'

const HOUR = 3600, NIGHT = 21 * HOUR, NOON = 12 * HOUR

test('くらげは、夜に光る', () => assert.ok(
  kurage(NIGHT).glow > kurage(NOON).glow))
test('きゅっとすると、のぼる', () => assert.ok(
  kurage(1).y > kurage(0).y))
test('夜の 9 時は、夜', () =>
  assert.equal(isNight(NIGHT), true))
test('満ち潮は、12時間25分ごと', () =>
  assert.equal(untilHigh(0), 12 * HOUR + 1500))
test('波にあわせて、上がり下がり', () => {
  const { x, y } = yacht(7)
  assert.ok(Math.abs(y - wave(x, 7)) <= 0.1)
})
test('ヨットは、ひっくり返らない', () => {
  for (let t = 0; t < 600; t++)
    assert.ok(Math.abs(yacht(t).tilt) < 0.4,
      '転覆しました')
})
test('Muse も、おやつを食べる', () => {
  const { muse } = share(24)
  assert.ok(muse > 0, \`Muse のぶんが \${muse} こ\`)
})
test('ひとつも、のこらない', () => {
  const { each, muse } = share(23)
  assert.equal(each * 4 + muse, 23)
})
`;
/** What a file looks like when Muse is done with it. */
function fxCodeDone(piece) { let text = piece.from, at = 0; for (const [what, x] of piece.steps) { if (what === 'at') at = text.indexOf(x) + x.length; else if (what === 'put') { text = text.slice(0, at) + x + text.slice(at); at += x.length; } else if (what === 'cut') { text = text.slice(0, at - x) + text.slice(at); at -= x; } } return text; }

// ---- screen: what is on the shell laptop. fx.screen('off' | 'idle' | 'code' | 'hold'), fx.key(), fx.click(), fx.stuck(), fx.solved();
// fx.mouse moves the shell mouse on its pad. The picture is a small canvas that is drawn again only when something on it changed
// and somebody can see it: from afar a small one with coloured bars for words, close by a large one with real letters.
function fxScreen(ctx, options) {
  const { THREE, room } = ctx, clamp = THREE.MathUtils.clamp, mesh = ctx.piece('pc_screen')[0];
  const now = { mode: 'idle', state: 'still', file: '', line: 1 };        // what fx.screen() tells
  const mouse = fxMouse(ctx, now);
  ctx.api.mouse = mouse;
  if (!mesh) { Object.assign(ctx.api, { screen: () => now, key() {}, click() {}, stuck() {}, solved() {} }); return; }
  const W = 1024, H = 640, wall = mesh.material.emissiveMap, bright = mesh.material.emissiveIntensity;
  const m = (mesh.material = mesh.material.clone()); ctx.hook(m, 'fxScreen', () => {}); ctx.bin.push(m);

  // -------------------------------------------------- the two pictures
  const blank = options.canvas ?? ((w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }));
  const sheet = (w) => { let s = null; return () => {
    if (!s) {
      const c = blank(w, w * H / W), t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.name = 'fx_screen_' + w; ctx.bin.push(t);
      s = { c, t, g: c.getContext('2d'), k: w / W, drawn: -9 };
    }
    return s; }; };
  const far = sheet(512), near = sheet(1280);

  // -------------------------------------------------- Muse writes
  const done = Object.fromEntries(FX_CODE.map((p) => [p.file, fxCodeDone(p)])); done['test.js'] = FX_CODE_TEST;
  const files = [...FX_CODE.map((p) => p.file), 'test.js'], text = { ...done };
  const auto = { on: false, last: -99, next: 0 };                          // types by itself while nobody calls key()
  let which = -1, piece = null, step = 0, at = 0, left = 0, typed = 0, budget = 0, rest = 0, rush = null, open = '', peek = 0;
  let term = null, shown = 0, time = 0, dirty = true, top = 0, topTo = 0, blink = 0, pointer = null, ring = -9, faded = 1, mode = 'idle', want = 'idle';
  let stuck = 0, freed = false, scrawl = 0; const HMM = '// うーん…';               // stuck(): the error stays, and what she types now she takes back
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cached = new Map();
  function begin() {
    which = (which + 1) % FX_CODE.length; piece = FX_CODE[which]; step = 0; left = 0; text[piece.file] = piece.from; open = piece.file; at = piece.from.length; now.file = piece.file; rest = 1; typed = 0; dirty = true;
  }
  const state = (s) => { now.state = s; dirty = true; };
  const put = (x) => { const f = piece.file; text[f] = text[f].slice(0, at) + x + text[f].slice(at); at += x.length; dirty = true; };
  const cut = (n) => { const f = piece.file; text[f] = text[f].slice(0, at - n) + text[f].slice(at); at -= n; dirty = true; };
  /** One keystroke. Returns false when the present step needs no key. */
  function stroke() {
    const [what, x] = piece.steps[step];
    if (what === 'put') {
      let n = 1; if (x[left] === '\n') while (x[left + n] === ' ') n++;    // the editor sets the indent
      put(x.slice(left, left + n)); left += n; if (left >= x.length) { step++; left = 0; } return true;
    }
    if (what === 'slip') {
      const n = x.length; if (left === 0 && x[0] === ' ') { const k = x.search(/\S/); put(x.slice(0, k)); left = k; return true; }
      if (left < n) { put(x[left++]); if (left === n) rest = 0.7; } else { cut(1); left++; if (left >= 2 * n) { step++; left = 0; } }
      return true;
    }
    if (what === 'cut') { cut(1); if (++left >= x) { step++; left = 0; } return true; }
    return false;
  }
  function advance(dt) {
    if (rest > 0) { rest -= rush === 'bad' ? dt * 8 : rush ? dt * 1.6 : dt; if (rest > 0) return; }
    const s = piece.steps[step];
    if (!s) { term = null; begin(); state('typing'); return; }
    const [what, x] = s;
    if (what === 'at') { const i = text[piece.file].indexOf(x); if (i >= 0) at = i + x.length; step++; rest = 0.35; dirty = true; return; }
    if (what === 'wait') { step++; rest = x * (0.7 + 0.6 * rnd()); if (!rush) state('thinking'); return; }
    if (what === 'run') { term = { head: x, lines: [], tone: '' }; shown = 0; step++; rest = 1.1; state('running'); return; }
    if (what === 'bad' || what === 'ok') {
      if (!term) term = { head: '', lines: [], tone: '' };
      if (term.lines.length < x.length) { term.lines.push(x[term.lines.length]); term.tone = what; rest = 0.16; dirty = true; if (term.lines.length === 1) state(what === 'bad' ? 'error' : 'fixed'); return; }
      if (rush === what) rush = null;
      if (what === 'bad' && !rush && !freed && (stuck > 0 || !auto.on)) {   // the error stays until solved() is called or, if nobody called stuck(), she types on
        stuck -= dt; if (stuck > 0) { typed += dt; while (budget > 0 && typed > 0.09) { typed -= 0.09; budget--; const n = HMM.length; if (!scrawl) at = text[piece.file].length; scrawl < n ? put(HMM[scrawl]) : cut(1); scrawl = (scrawl + 1) % (2 * n); } typed = Math.min(typed, 0.1); }
        return;
      }
      if (scrawl) { const n = HMM.length; cut(scrawl <= n ? scrawl : 2 * n - scrawl); scrawl = 0; }
      freed = false; stuck = 0; step++; rest = what === 'bad' ? 2.6 : 3; return;
    }
    if (now.state !== 'typing') state('typing');
    // keys: those Muse pressed, or her own rhythm
    if (rush) { typed += dt * (rush === 'bad' ? 170 : 26); while (typed >= 1 && rest <= 0) { typed--; if (!stroke()) { typed = 0; break; } } typed = Math.min(typed, 1); return; }
    if (auto.on) { auto.next -= dt; if (auto.next <= 0) { const c = text[piece.file][at - 1]; stroke(); auto.next = 0.07 + 0.09 * rnd() + (c === '\n' ? 0.25 : c === ' ' ? 0.05 : 0) + (rnd() < 0.03 ? 0.6 : 0); } return; }
    typed += dt; while (budget > 0 && typed > 0.045) { typed -= 0.045; budget--; if (!stroke()) { budget = 0; break; } if (rest > 0) break; } typed = Math.min(typed, 0.05);
  }

  // -------------------------------------------------- colours of words
  const INK = { bg: '#0c2a3a', side: '#092231', bar: '#113648', line: '#123a4d', no: '#4f7f92', text: '#dcf0f1', word: '#ff9f8a', str: '#a4e8c6', num: '#ffd57e', fn: '#84daf2', note: '#7ba6b4', sign: '#a8c8d0', bad: '#ff8274', ok: '#86e8b0', pearl: ['#ff9f8a', '#ffd57e', '#86e8b0'] };
  const TOKEN = /(\/\/.*|\/\*\*.*\*\/)|('(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|\b(import|export|from|const|let|function|return|for|if|new|true|false)\b|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)|(\s+)|(.)/gu;
  const KIND = ['note', 'str', 'word', 'num', 'fn', 'text', '', 'sign'];
  const span = (c) => { const n = c.codePointAt(0); return n > 0x2e7f || n === 0x2716 || n === 0x2714 ? 2 : 1; };      // Japanese letters take two places
  const width = (s) => { let n = 0; for (const c of s) n += span(c); return n; };
  function words(line) {
    let out = cached.get(line);
    if (!out) { out = []; let x = 0; for (const q of line.matchAll(TOKEN)) { const k = q.slice(1).findIndex((v) => v !== undefined), n = width(q[0]); if (k !== 6) out.push([x, n, q[0], KIND[k]]); x += n; } if (cached.size > 400) cached.clear(); cached.set(line, out); }
    return out;
  }

  // -------------------------------------------------- drawing. Everything is laid out on 1024 x 640
  const SIDE = 154, GUT = 52, MAP = 58, ROW = 35, HEAD = 42, FOOT = 26, X0 = SIDE + GUT, CW = 15.05, FONT = 'Menlo, Consolas, "DejaVu Sans Mono", "Hiragino Sans", "Noto Sans CJK JP", IPAGothic, monospace';
  function draw(s, small) {
    const g = s.g, box = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, pill = (x, y, w, h, c, r = h / 2) => { g.fillStyle = c; g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); };
    const write = (str, x, y, c, size = 25, cw = CW) => {                   // letters on a fixed grid, whatever font the phone has
      if (small) { let w = width(str) * cw; if (w > 0) pill(x, y - size * 0.62, w - 3, size * 0.60, c, 3); return; }
      g.fillStyle = c; g.font = `${size}px ${FONT}`;
      if (/^[\x20-\x7e]*$/.test(str)) { const w = g.measureText(str).width, want = str.length * cw; if (Math.abs(w - want) < 0.02 * want + 0.5) { g.fillText(str, x, y); return; } }
      let q = x; for (const ch of str) { const n = span(ch); if (ch !== ' ') g.fillText(ch, n === 2 ? q + (2 * cw - size) / 2 : q, y); q += n * cw; }
    };
    g.setTransform(s.k, 0, 0, s.k, 0, 0); g.textBaseline = 'alphabetic';
    box(0, 0, W, H, INK.bg); box(0, 0, SIDE, H, INK.side); box(0, 0, W, HEAD, INK.bar);
    INK.pearl.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(22 + i * 22, HEAD / 2, 6.5, 0, 7); g.fill(); });
    const file = peek > 0 ? open : piece.file, body = text[file], lines = body.split('\n'), row = body.slice(0, at).split('\n'), cy = row.length - 1, cx = width(row[cy]);
    // tabs, the run button, the list of files
    pill(SIDE, 7, 176, HEAD + 6, INK.bg, 9); write(file, SIDE + 20, 29, INK.text, 19, 11.4);
    pill(W - 60, 8, 44, 27, now.state === 'running' ? INK.ok : '#1b4c60', 8); g.fillStyle = now.state === 'running' ? INK.bg : INK.ok; g.beginPath(); g.moveTo(W - 44, 14.5); g.lineTo(W - 31, 21.5); g.lineTo(W - 44, 28.5); g.fill();
    write('MUSE NO HEYA', 16, 72, INK.no, 14, 8.6);
    files.forEach((f, i) => { const y = 90 + i * 34; if (f === file) pill(6, y, SIDE - 12, 30, INK.line, 6); g.fillStyle = f === 'test.js' ? INK.ok : INK.num; g.beginPath(); g.arc(24, y + 15, 4.5, 0, 7); g.fill(); write(f, 36, y + 21, f === file ? INK.text : INK.sign, 17, 10.3); });
    // the code
    const low = H - FOOT - (term ? 186 : 0);
    g.save(); g.beginPath(); g.rect(SIDE, HEAD + 6, W - SIDE, low - HEAD - 6); g.clip();
    const t0 = peek > 0 ? 0 : top, y0 = HEAD + 12 - t0 * ROW;
    if (peek <= 0) box(SIDE, y0 + cy * ROW, W - SIDE - MAP, ROW, INK.line);
    for (let i = Math.max(0, Math.floor(t0)); i < lines.length && y0 + i * ROW < low; i++) {
      const y = y0 + i * ROW + 26, hurt = now.state === 'error' && peek <= 0 && file === 'kurage.js' && i === 15;
      write(String(i + 1), X0 - 16 - String(i + 1).length * 11, y - 1, i === cy && peek <= 0 ? INK.text : INK.no, 18, 11);
      for (const [x, , str, kind] of words(lines[i])) write(str, X0 + x * CW, y, INK[kind]);
      if (hurt) { g.strokeStyle = INK.bad; g.lineWidth = 2.5; g.beginPath(); for (let x = 0; x <= 7 * CW; x += 5) g.lineTo(X0 + 10 * CW + x, y + 6 + (x / 5 % 2 ? 2.5 : -1)); g.stroke(); }
    }
    if (peek <= 0 && (small || blink < 0.55)) box(X0 + cx * CW - 1, y0 + cy * ROW + 5, 3, ROW - 9, '#ffe9c4');
    lines.forEach((l, i) => { for (const [x, n, , kind] of words(l)) box(W - MAP + 8 + x, HEAD + 16 + i * 5, n * 0.95, 2.6, INK[kind] + '99'); });    // the small map at the edge
    g.restore();
    if (term) {
      box(SIDE, low, W - SIDE, 186, '#071c29'); box(SIDE, low, W - SIDE, 2, '#1d5268');
      write('$', SIDE + 18, low + 36, INK.ok, 22, 13.3); write(term.head, SIDE + 44, low + 36, INK.text, 22, 13.3);
      term.lines.forEach((l, i) => { const c = l[0] === '✖' || /Error/.test(l) ? INK.bad : l[0] === '✔' ? INK.ok : /passed/.test(l) ? INK.ok : INK.note; write(l, SIDE + 18, low + 74 + i * 33, c, 22, 13.3); });
      if (!term.lines.length) for (let i = 0; i < 3; i++) { g.fillStyle = i === Math.floor(time * 3) % 3 ? INK.text : INK.no; g.beginPath(); g.arc(SIDE + 26 + i * 16, low + 68, 4, 0, 7); g.fill(); }
    }
    const tone = term?.tone === 'bad' ? INK.bad : '#1f6f86'; box(0, H - FOOT, W, FOOT, tone);
    if (!small) { const ink = term?.tone === 'bad' ? '#3a0f0a' : '#e6f7f8'; write('main', 16, H - 8, ink, 15, 9); write(`${cy + 1}:${cx + 1}`, W - 210, H - 8, ink, 15, 9); write('JavaScript', W - 118, H - 8, ink, 15, 9); }
    if (pointer && !small) {
      const { x, y } = pointer, q = (time - ring) / 0.45;
      if (q >= 0 && q < 1) { g.strokeStyle = `rgba(255,233,196,${1 - q})`; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 6 + 26 * q, 0, 7); g.stroke(); }
      g.beginPath(); [[0, 0], [0, 25], [6, 19.5], [10.5, 29], [15, 27], [10.8, 17.8], [18.5, 17.5]].forEach(([a, b]) => g.lineTo(x + a, y + b)); g.closePath(); g.fillStyle = '#fffaf0'; g.fill(); g.strokeStyle = '#0c2a3a'; g.lineWidth = 2; g.stroke();
    }
    s.t.needsUpdate = true; s.drawn = time;
  }

  // -------------------------------------------------- who looks, and from how far
  let pixels = 0, seen = -9, close = false; const a = new THREE.Vector3(), b = new THREE.Vector3(), size = new THREE.Vector2();
  const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
  mesh.onBeforeRender = (r, _s, camera) => {
    a.copy(box.min).applyMatrix4(mesh.matrixWorld).project(camera); b.copy(box.max).applyMatrix4(mesh.matrixWorld).project(camera);
    const t = r.getRenderTarget(); if (t) size.set(t.width, t.height); else r.getDrawingBufferSize(size);
    pixels = Math.hypot((a.x - b.x) * size.x, (a.y - b.y) * size.y) / 2; seen = time;
  };

  // -------------------------------------------------- the light it throws on Muse's face and the desk, in the evening
  const front = new THREE.Vector3(), glow = { at: new THREE.Vector4(0, 0, 0, 1.5), light: new THREE.Vector3() }, tint = new THREE.Vector3(), aim = new THREE.Vector3();
  mesh.updateWorldMatrix(true, false); box.getCenter(front).applyMatrix4(mesh.matrixWorld);
  glow.at.set(front.x + 0.10, front.y + 0.03, front.z, 1.5); ctx.lamps.push(glow);     // the screen faces +x

  const show = (map) => { m.emissiveMap = map; };
  ctx.steps.push((dt, t) => {
    time = t;
    // from one picture to the next: down, change, up
    if (mode !== want && !(mode === 'code' && want === 'hold') && !(mode === 'hold' && want === 'code')) { faded -= dt / 0.22; if (faded <= 0) { faded = 0; mode = want; if (mode === 'off' || mode === 'idle') { show(wall); term = null; } else { if (!piece) begin(); dirty = true; far().drawn = -9; if (near.made) near().drawn = -9; } } }
    else { mode = want; if (faded < 1) faded = Math.min(1, faded + dt / 0.3); }
    m.emissiveIntensity = mode === 'off' ? 0 : bright * faded * faded * (mode === 'idle' ? 1 : 1.06);
    now.mode = want;
    const coding = mode === 'code' || mode === 'hold';
    if (coding) {
      auto.on = mode === 'code' && t - auto.last > 4;
      if (peek > 0) { peek -= dt; if (peek <= 0) dirty = true; } else if (mode === 'code') advance(dt);
      const row = text[piece.file].slice(0, at).split('\n').length - 1; if (now.line !== row + 1) now.line = row + 1;
      const fit = (H - FOOT - (term ? 186 : 0) - HEAD - 12) / ROW; topTo = Math.max(0, Math.ceil(clamp(topTo, row - fit + 1.6, Math.max(0, row - 2))));
      if (Math.abs(top - topTo) > 0.01) { top += (topTo - top) * Math.min(1, dt * 9); dirty = true; } else top = topTo;
      const p = mouse.pointer(t); if (p !== pointer && (p === null || pointer === null || Math.hypot(p.x - pointer.x, p.y - pointer.y) > 0.5)) { pointer = p && { ...p }; if (close) dirty = true; }
      if (t - ring < 0.5 && close) dirty = true;
      const on = blink; blink = (blink + dt) % 1.1; if (close && on < 0.55 !== blink < 0.55) dirty = true; if (now.state === 'typing' || now.state === 'running') { if (now.state === 'typing') blink = Math.min(blink, 0.5); else dirty = true; }
      if (t - seen < 0.6 || t < seen) {
        const was = close; close = pixels > (close ? 120 : 150); if (was !== close) dirty = true;
        const s = close ? near() : far(); near.made ||= close;
        if (dirty && t - s.drawn > (close ? (pixels > 500 ? 0.075 : 0.14) : 0.45) || t < s.drawn || m.emissiveMap !== s.t) { draw(s, !close); dirty = false; show(s.t); }
      }
    }
    // light: the sea picture is bright, the editor dark and blue; red for a moment when something is wrong, green when it is right
    const d = ctx.dark(), k = (0.12 + 3.0 * d) * faded * ctx.settings.screen;
    if (mode === 'off') aim.set(0, 0, 0); else if (!coding) aim.set(0.82, 0.92, 0.95); else if (now.state === 'error') aim.set(1.0, 0.52, 0.50); else if (now.state === 'fixed') aim.set(0.50, 1.0, 0.72); else aim.set(0.46, 0.82, 1.0);
    tint.lerp(aim, 1 - Math.exp(-dt * 5)); glow.light.copy(tint).multiplyScalar(k);
  });

  const MODES = ['off', 'idle', 'code', 'hold'];
  Object.assign(ctx.api, {
    /** What is on the laptop. Without a word: tells { mode, state: 'still' | 'typing' | 'thinking' | 'running' | 'error' | 'fixed', file, line }. */
    screen(name) { if (name && MODES.includes(name)) { want = name; if (name === 'off' || name === 'idle') now.state = 'still'; else if (now.state === 'still') now.state = 'typing'; dirty = true; } return now; },
    /** Muse pressed a key (or n keys). As long as such calls come, nothing is typed without them. */
    key(n = 1) { auto.last = time; auto.on = false; if (now.state === 'error' && !(stuck > 0)) freed = true; budget = Math.min(12, budget + 3 * n); if (rest > 0.25 && now.state === 'thinking') rest = 0.25; peek = Math.min(peek, 0.01); },
    /** Muse clicked: the run button when she was about to try it, else a look into another file. */
    click() {
      ring = time; dirty = true; if (!piece || mode !== 'code') return;
      const p = mouse.pointer(time); if (!p) return;
      if (p.y < HEAD && p.x > W - 80) { rush ??= piece.steps.slice(step).find((s) => s[0] === 'bad' || s[0] === 'ok')?.[0] ?? null; return; }
      const i = Math.floor((p.y - 90) / 34); if (p.x < SIDE && files[i] && files[i] !== piece.file) { open = files[i]; peek = 3.2; }
    },
    /** She gets stuck: writes on quickly and the red error comes. solved(): the mistake is put right and all turns green. */
    stuck() { auto.last = time; stuck = 60; if (piece && now.state !== 'error') rush = piece.steps.slice(step).some((s) => s[0] === 'bad') ? 'bad' : null; return now; },
    solved() { auto.last = time; stuck = 0; freed = now.state === 'error'; if (piece) rush = 'ok'; return now; },
  });
  mouse.targets = () => { const i = files.indexOf(piece?.file ?? files[0]), j = (i + 1 + Math.floor(rnd() * (files.length - 1))) % files.length; return [{ x: 60, y: 90 + j * 34 + 16 }, { x: W - 38, y: 21 }]; };
}

/** The shell mouse. fx.mouse.use(): about three seconds in which it glides to something, clicks and comes back; Muse's right palm follows
 *  fx.mouse.palm (world) while fx.mouse.busy. fx.mouse.to(u, v): anywhere in its range, -1 to 1 (u to her right, v away from her). */
function fxMouse(ctx) {
  const { THREE, room } = ctx, V = () => new THREE.Vector3();
  let node = null; room.traverse((o) => { if (!node && /^pc_mouse[._]?\d+$/.test(o.name) && !o.isMesh) node = o; });
  const me = { node, palm: V(), busy: false, u: 0, v: 0, targets: null };
  me.pointer = () => null; me.to = () => {}; me.use = () => 0;
  if (!node) return me;
  const home = node.position.clone(), side = 0.016, ahead = 0.012, up = 0.0464, back = 0.016, goal = { u: 0, v: 0 }, from = { u: 0, v: 0 };
  let plan = null, clock = 0, last = -99, press = 0;
  const ease = (x) => x * x * x * (x * (6 * x - 15) + 10);
  me.palm.set(home.x + back, home.y + up, home.z);
  const world = (p) => ({ u: (p.x / 1024) * 2 - 1, v: 1 - (p.y / 640) * 2 });
  me.to = (u, v) => { plan = null; goal.u = THREE.MathUtils.clamp(u, -1, 1); goal.v = THREE.MathUtils.clamp(v, -1, 1); last = clock; };
  me.use = (what) => {                                                      // what: 'file' | 'run' | nothing = either
    const [file, run] = me.targets?.() ?? [{ x: 60, y: 140 }, { x: 986, y: 21 }], p = world(what === 'run' ? run : file);
    from.u = me.u; from.v = me.v; plan = { t: 0, p, bow: 0.25 * (p.u > from.u ? 1 : -1), hit: false }; me.busy = true; return 3.1;
  };
  me.pointer = (t) => (t - last < 3 || plan ? { x: (me.u + 1) * 512, y: (1 - me.v) * 320 } : null);
  ctx.steps.push((dt, t) => {
    if (t < clock) last = Math.min(last, t); clock = t;
    if (plan) {
      const q = (plan.t += dt); last = t;                                   // 0.35 hand settles, 1.0 glides, 0.25 rests, click, waits, a little way back
      const k = ease(THREE.MathUtils.clamp((q - 0.35) / 1.0, 0, 1)), b = ease(THREE.MathUtils.clamp((q - 2.0) / 0.8, 0, 1)) * 0.45;
      const u = from.u + (plan.p.u - from.u) * k, v = from.v + (plan.p.v - from.v) * k + plan.bow * Math.sin(Math.PI * k) * 0.5;
      me.u = goal.u = u * (1 - b); me.v = goal.v = THREE.MathUtils.clamp(v * (1 - b), -1, 1);
      if (!plan.hit && q > 1.6) { plan.hit = true; ctx.api.click?.(); press = 1; }
      if (q > 3.1) { plan = null; me.busy = false; }
    } else { const k = 1 - Math.exp(-dt * 9); me.u += (goal.u - me.u) * k; me.v += (goal.v - me.v) * k; }
    press = Math.max(0, press - dt / 0.16);
    node.position.set(home.x - ahead * me.v, home.y, home.z - side * me.u);
    me.palm.set(node.position.x + back, home.y + up - 0.004 * Math.sin(Math.PI * press), node.position.z); if (node.parent) me.palm.applyMatrix4(node.parent.matrixWorld);
  });
  return me;
}

// ---- wear: hard things that have been used for years. wear/wear.py measured the shape (room_wear: brighter than grey = near an outer edge, darker = deep in
// a corner or seam, blue = often touched, or the piece's own tint) and wrote what each band of that picture is made of into the materials' extras.
// Here a noise picture, drawn once by the graphics card, breaks those soft fields up into chips, stains, water lines and tarnish: they
// are made for every pixel from the place in the room, so they stay crisp however near one comes and no two copies of a thing look alike.
const FX_WEAR = { // colours are linear light. mul 1: `under` multiplies the colour that is there, 0: it is a colour of its own (paint over wood, enamel over iron)
  none: {},
  enamel: { under: [0.30, 0.25, 0.205], wear: 0.5, chip: 0.6, underRough: 0.55, underMetal: 0.15, dirt: [0.52, 0.45, 0.36, 0.6], blotch: [0.78, 0.84, 0.84, 0.45], ring: 0.12, drip: 0.35, rough: 0.2, bump: 0.7, rim: 0.3, scale: 1.5 },
  iron: { under: [2.6, 2.4, 2.2], mul: 1, wear: 0.55, chip: 0.6, underRough: 0.4, underMetal: 0.5, dirt: [0.7, 0.6, 0.5, 0.5], blotch: [1.5, 1.15, 0.95, 0.5], deep: [0.16, 0.06, 0.025, 0.4], rough: 0.25, bump: 0.6, scale: 2 },
  wood: { under: [1.42, 1.34, 1.22], mul: 1, wear: 0.76, chip: 0.55, soft: 0.11, underRough: 0.42, dirt: [0.5, 0.42, 0.36, 0.75], blotch: [0.72, 0.63, 0.53, 0.6], pale: 0.2, ring: 0.14, fibre: 0.6, rough: 0.16, bump: 0.35, fleck: 0.03 },
  crate: { under: [1.5, 1.42, 1.3], mul: 1, wear: 0.8, chip: 0.9, underRough: 0.75, dirt: [0.42, 0.36, 0.3, 0.85], blotch: [0.72, 0.68, 0.62, 0.55], pale: 0.4, ring: 0.3, fibre: 0.7, rough: 0.1, bump: 1, tint: 0.42, sand: 0.8 },
  paint: { under: [0.5, 0.31, 0.165], wear: 0.57, chip: 0.85, underRough: 0.75, dirt: [0.6, 0.52, 0.42, 0.5], blotch: [0.88, 0.84, 0.75, 0.22], pale: 0.08, ring: 0.2, drip: 0.3, fibre: 0.12, rough: 0.15, bump: 1, rim: 0.35, hand: 0.35, nick: 0.1 },
  brass: { under: [1.5, 1.42, 1.25], mul: 1, wear: 0.75, chip: 0.4, soft: 0.16, underRough: 0.16, underMetal: 0.55, dirt: [0.4, 0.31, 0.24, 0.9], blotch: [0.5, 0.38, 0.32, 0.85], deep: [0.1, 0.4, 0.31, 1], fibre: 0.1, rough: 0.35, bump: 0.3, scale: 2.4, cover: 0.17, fleck: 0.4 },
  copper: { under: [1.4, 1.3, 1.2], mul: 1, wear: 0.65, chip: 0.45, soft: 0.12, underRough: 0.25, underMetal: 0.4, dirt: [0.45, 0.38, 0.32, 0.7], blotch: [0.62, 0.5, 0.42, 0.6], deep: [0.15, 0.4, 0.33, 0.5], ring: 0.3, rough: 0.25, bump: 0.4, sand: 0.4, scale: 1.8, cover: 0.06 },
  tile: { under: [0.6, 0.46, 0.33], wear: 0.45, chip: 0.7, underRough: 0.85, dirt: [0.66, 0.6, 0.5, 0.4], blotch: [0.84, 0.9, 0.9, 0.35], ring: 0.8, drip: 0.45, rough: 0.22, bump: 0.8, tint: 0.3, rim: 0.3 },
  grout: { under: [1.1, 1.1, 1.1], mul: 1, dirt: [0.62, 0.54, 0.44, 0.7], blotch: [0.6, 0.54, 0.44, 0.75], deep: [0.2, 0.2, 0.13, 0.12], pale: 0.15, ring: 0.3, rough: 0.05, bump: 0.7 },
  steel: { under: [1.2, 1.2, 1.2], mul: 1, wear: 0.4, chip: 0.4, soft: 0.15, underRough: 0.2, dirt: [0.65, 0.63, 0.6, 0.6], blotch: [0.86, 0.87, 0.88, 0.5], ring: 0.7, drip: 0.4, fibre: 0.35, rough: 0.3, bump: 0.2 },
  plastic: { under: [0.94, 0.92, 0.88], mul: 1, wear: 0.3, chip: 0.5, underRough: 0.6, dirt: [0.8, 0.76, 0.7, 0.35], blotch: [0.95, 0.93, 0.88, 0.3], rough: 0.12, bump: 0.1 },
  drift: { under: [1.2, 1.18, 1.12], mul: 1, wear: 0.5, chip: 0.5, soft: 0.15, underRough: 0.7, dirt: [0.55, 0.48, 0.4, 0.7], blotch: [0.82, 0.77, 0.7, 0.4], pale: 0.3, ring: 0.4, fibre: 0.35, rough: 0.12, bump: 0.6 },
  panel: { under: [1.2, 1.18, 1.12], mul: 1, wear: 0.4, chip: 0.7, dirt: [0.6, 0.55, 0.48, 0.6], blotch: [0.85, 0.82, 0.76, 0.35], fibre: 0.2, tint: 0.2 },
};
function fxWear(ctx) {
  const { THREE, renderer, settings: S } = ctx, SIZE = 512, K = 9, KINDS = 14, ROWS = 256;
  // the noise: red broad stains, green chips, blue fibres along x, alpha the rims of dried puddles. It repeats without a seam and has smaller copies, so far away it turns into its average instead of flickering.
  const noise = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  noise.texture.name = 'fx_wear_noise'; 
  function draw() {
    const mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2., 0., 1.); }', fragmentShader: `varying vec2 vUv;
vec2 h2(vec2 p) { vec3 a = fract(p.xyx * vec3(.1031, .1030, .0973)); a += dot(a, a.yzx + 33.33); return fract((a.xx + a.yz) * a.zy); }
float grad(vec2 p, vec2 per, float s) { vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.);
  #define G(o) dot(normalize(h2(mod(i + o, per) + s) - .5 + 1e-4), f - o)
  return mix(mix(G(vec2(0., 0.)), G(vec2(1., 0.)), u.x), mix(G(vec2(0., 1.)), G(vec2(1., 1.)), u.x), u.y); }
float fbm(vec2 p, vec2 per, float s) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * grad(p * per, per, s + float(i) * 17.); per *= 2.; a *= .55; } return v; }
float cell(vec2 p, vec2 per, float s) { p *= per; vec2 i = floor(p), f = p - i; float d = 9.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 o = vec2(float(x), float(y)), r = h2(mod(i + o, per) + s); float k = h2(mod(i + o, per) + s + 7.).x; d = min(d, length(o + .15 + .7 * r - f) / (.25 + .75 * k)); } return d; }
void main() { vec2 p = vUv; float w = fbm(p, vec2(5.), 3.);
  float stain = fbm(p + .035 * w, vec2(3.), 11.) * 1.15 + .5;
  float chip = clamp((fbm(p + .012 * w, vec2(14.), 29.) * 1.25 + .5) * .72 + .28 * (1. - smoothstep(.1, 1., cell(p + .02 * w, vec2(22.), 5.))), 0., 1.);
  float fibre = fbm(p + vec2(0., .01 * w), vec2(2., 44.), 41.) * 1.3 + .5;
  float pool = grad(p + .02 * w, vec2(4.), 71.) * .62 + grad(p + .02 * w, vec2(8.), 83.) * .3 + grad(p, vec2(17.), 91.) * .07 + .5;
  float rim = smoothstep(.572, .590, pool) * (.16 + .84 * (1. - smoothstep(.590, .655, pool)));
  gl_FragColor = clamp(vec4(stain, chip, fibre, rim), 0., 1.); }` });
    const pane = new THREE.PlaneGeometry(1, 1), film = new THREE.Mesh(pane, mat), sc = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), was = renderer.getRenderTarget(), sm = renderer.shadowMap.autoUpdate, need = renderer.shadowMap.needsUpdate, xr = renderer.xr.enabled;
    film.frustumCulled = false; sc.add(film); renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(noise); renderer.render(sc, eye); renderer.setRenderTarget(was); renderer.shadowMap.autoUpdate = sm; renderer.shadowMap.needsUpdate = need; renderer.xr.enabled = xr; pane.dispose(); mat.dispose();
  }
  const uN = { value: noise.texture }, uW = { value: new THREE.Vector2(0, 1) }, tables = new Map();
  /** what every band of the mask picture is made of: numbers for the shader, and where the bands lie. A triangle lies in one band, so its number comes from the corners. */
  function table(info) {
    const key = JSON.stringify(info.rows); let t = tables.get(key); if (t) return t;
    const V4 = THREE.Vector4, T = Array.from({ length: K * KINDS }, () => new V4()), R = Array.from({ length: KINDS }, () => new THREE.Vector2(-1, -1));
    info.rows.slice(0, KINDS).forEach(([name, a, b], i) => { const r = { wear: 0, chip: 0.6, mul: 0, underRough: 0.5, underMetal: 0, rough: 0, bump: 0, pale: 0, ring: 0, drip: 0, fibre: 0, tint: 0, sand: 0, rim: 0, hand: 0, soft: 0, scale: 1, cover: 0, nick: 0, fleck: 0.18, ...(FX_WEAR[name] ?? {}) }, z4 = (v) => v ?? [1, 1, 1, 0];
      if (name === 'none') r.chip = 0;
      R[i].set(a, b); [[...(r.under ?? [1, 1, 1]), r.mul], [r.wear, r.chip, r.underRough, r.underMetal], z4(r.dirt), z4(r.blotch), z4(r.deep), [r.pale, r.ring, r.drip, r.fibre], [r.rough, r.bump, r.tint, r.sand], [r.rim, r.hand, r.soft, r.scale], [r.cover, r.nick, r.fleck, 0]].forEach((v, x) => T[i * K + x].set(...v)); });
    t = { T, R }; tables.set(key, t); return t;
  }
  const head = `uniform sampler2D uWearN; uniform vec4 uWearT[${K * KINDS}]; uniform vec2 uWear; uniform float uWearU; varying vec3 vWearP; flat varying int vWearI;
float wrRough = 0., wrMetal = 0., wrH = 0., wrK = 0., wrPx = 0.;
#define wrP(i) uWearT[vWearI + i]
void wear(inout vec3 col, vec3 n) {
  vec4 a1 = wrP(1); if (a1.y <= 0. || uWear.x <= 0.) return;
  vec4 a0 = wrP(0), a2 = wrP(2), a3 = wrP(3), a4 = wrP(4), a5 = wrP(5), a6 = wrP(6), a7 = wrP(7), a8 = wrP(8); vec3 m = texture2D(aoMap, vAoMapUv).rgb; float S = uWear.x, edge = min(1., max(0., m.g * 2.2 - 1.12)), deep = min(1., max(0., .98 - m.g * 2.));
  // the noise lies on the two planes that face the surface most
  vec3 q = vWearP * ${(1 / 0.92).toFixed(4)} * a7.w, an = abs(n); wrPx = max(length(dFdx(q)), length(dFdy(q))); float near = 1. - smoothstep(.0030, .0080, wrPx / a7.w), lod = log2(wrPx * ${SIZE}. + 1e-5) - .5;
  vec3 w3 = an * an; w3 *= w3 * w3; w3 = max(w3 / (w3.x + w3.y + w3.z) - .06, 0.); w3 /= w3.x + w3.y + w3.z; vec4 s = vec4(0.);
  if (w3.x > 0.) s += w3.x * textureLod(uWearN, q.zy + .37, lod);
  if (w3.y > 0.) s += w3.y * textureLod(uWearN, q.xz + .11, lod);
  if (w3.z > 0.) s += w3.z * textureLod(uWearN, q.xy + .73, lod);
  vec2 side = an.x > an.z ? q.zy : q.xy, flat_ = an.y > max(an.x, an.z) ? q.xz : side, g = vAoMapUv * uWearU;                              // side: across and up. g: along and across the grain
  float tint = a6.z > 0. ? m.b - .5 : 0., hand = a6.z > 0. ? 0. : m.b;
  float fib = a5.w > 0. && lod < 5. ? textureLod(uWearN, g * vec2(.5, 1.6) * (.6 + .4 * a7.w) + tint * 7.3, lod + .4).b : .5, fine = near > 0. && edge + hand + a8.y > .15 ? textureLod(uWearN, flat_ * 2.7, lod + 1.43).g : .5;
  float chips = mix(s.g, fine, .38);
  float stain = s.r;
  // --- the piece's own shade, fibres of the grain, sun and salt on what looks up
  float grain = ((fib - .5) - .55 * smoothstep(.6, .78, fib) * near) * a5.w * S; col *= 1. + tint * a6.z * S * vec3(1.1, 1., .85) + grain * .85;
  float upw = smoothstep(.55, .95, n.y), l = dot(col, vec3(.3, .59, .11)); col = mix(col, mix(vec3(l), col, .62) * 1.16 + .035, a5.x * S * (.35 + .65 * upw) * smoothstep(.3, .62, stain + grain));
  // --- stains and tarnish: broad, more in the hollows, less where hands polish
  float bl = smoothstep(.42, .74, stain + a8.x + deep * .3 - edge * .3 - hand * .25 + (chips - .5) * a8.z) * a3.w * S; col *= mix(vec3(1.), a3.rgb, bl);
  // --- dirt that settled in seams and corners
  float di = smoothstep(.2, .85, deep * 1.05 + (stain - .5) * .7 + (chips - .5) * .35) * a2.w * S; col *= mix(vec3(1.), a2.rgb, di);
  float gr = smoothstep(.52, .8, a8.x + deep * .75 + (s.g - .5) * .9 + (stain - .5) * .9) * a4.w * S; col = mix(col, a4.rgb * (1. - .35 * deep), gr);
  // --- dried water: thin pale lines round old puddles, and runs on what stands upright
  float salt = s.a * smoothstep(.35, .7, stain) * near * a5.y * S * (1. - .7 * edge) * (.35 + .65 * upw);
  float run = 0.; if (a5.z > 0. && an.y < .6 && near > 0.) { float k = textureLod(uWearN, vec2(side.x * 1.9, side.y * .13 + .2), lod + .8).g; run = smoothstep(.56, .8, k) * smoothstep(.40, .62, stain) * a5.z * S * near; }
  col = mix(col, vec3(.84, .79, .69) * (1. - .45 * deep), clamp(salt * .5 + run * .3, 0., .6));
  // --- worn edges: the soft field tells how likely, the noise where. Old paint ends in a small step
  float reach = edge * (.62 + .6 * stain) + hand * a7.y * .35 + (chips - .5) * a1.y, th = 1.32 - a1.x * mix(.35, 1., S), soft = max(a7.z, .035) + wrPx * 3.; float nick = a8.y > 0. ? smoothstep(.0, .025, chips - .822 + .04 * a8.y + .07 * a8.y * S + .03 * deep) * smoothstep(.47, .55, stain) : 0.;
  float wo = max(smoothstep(th - soft, th + soft, reach), nick) * step(.001, a1.x) * min(1., S * 4.);
  float lip = max(0., smoothstep(th - soft - .09, th - soft, reach) - wo) * a7.x * S * near; col *= 1. + .55 * lip;
  vec3 un = a0.a > .5 ? col * a0.rgb : a0.rgb * (.82 + .5 * (fib - .5) + .3 * (fine - .5)) * (1. - .5 * deep); col = mix(col, un, wo * (a0.a > .5 ? .8 * S : 1.));
  // --- sand near the floor
  float sa = a6.w <= 0. || vWearP.y > .45 ? 0. : a6.w * S * (smoothstep(.2, .0, vWearP.y) + .25 * smoothstep(.45, .1, vWearP.y) * upw) * smoothstep(.60, .74, textureLod(uWearN, flat_ * vec2(4.1, 3.7) + .31, lod + 2.).g + (stain - .5) * .35 + upw * .10 + deep * .12 + .05 * smoothstep(.12, .0, vWearP.y)); col = mix(col, vec3(.72, .55, .34), sa * .75);
  wrRough = a6.x * S * (stain - .5 + bl * .5 + di * .6) + (salt + run) * .25 + sa * .5; wrMetal = (a1.w) * wo - bl * .1; wrK = wo * S;
  wrUnder = a1.z; wrH = (-wo * a6.y + (fib - .5) * a5.w * .7 + (fine - .5) * a6.y * .12 + sa * .4) * S * near;
}
`.replace('float wrRough', 'float wrUnder = .5, wrRough');
  const seen = new WeakSet(); let drawn = false;
  function dress(o, own) {
    for (const m of [].concat(o.material)) {
      const info = m?.userData?.wear; if (!info || seen.has(m) || !m.aoMap || !m.isMeshStandardMaterial) continue; seen.add(m); if (!drawn) { drawn = true; draw(); }
      const tab = table(info), uP = { value: tab.T }, uR = { value: tab.R }, uU = { value: 1 / info.unit / 0.92 }, uK = { value: (info.scale ?? 1) * (own?.scale ?? 1) }; m.aoMap.anisotropy = 1;
      ctx.hook(m, 'fxWear' + (own ? 'O' : ''), (s) => {
        Object.assign(s.uniforms, { uWearN: uN, uWearT: uP, uWearR: uR, uWear: uW, uWearU: uU, uWearK: uK });
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uWearK; uniform vec2 uWearR[${KINDS}]; varying vec3 vWearP; flat varying int vWearI;`).replace('#include <project_vertex>', `#include <project_vertex>
	${own ? 'vWearP = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)) * transformed * uWearK + 3.;' : 'vWearP = (modelMatrix * vec4(transformed, 1.)).xyz;'}
	vWearI = 0; for (int i = 0; i < ${KINDS}; i++) { float y = vAoMapUv.y * ${ROWS}.; if (y >= uWearR[i].x && y < uWearR[i].y) vWearI = i * ${K}; }`);
        s.fragmentShader = s.fragmentShader.replace('void main() {', head + 'void main() {').replace('#include <color_fragment>', `#include <color_fragment>
	wear(diffuseColor.rgb, normalize(inverseTransformDirection(normalize(vNormal), viewMatrix)));`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n	roughnessFactor = clamp(mix(roughnessFactor + wrRough, wrUnder, wrK), .06, 1.);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n	metalnessFactor = clamp(metalnessFactor + wrMetal, 0., 1.);')
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
	if (wrPx > 0.) { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1) * faceDirection, hx = clamp(dFdx(wrH), -.6, .6), hy = clamp(dFdy(wrH), -.6, .6);
		normal = normalize(abs(det) * normal - .0022 * sign(det) * (hx * r1 + hy * r2)); }`)
          .replace('#include <aomap_fragment>', '');                       // the picture holds masks, not shade
      });
    }
  }
  ctx.bin.push(noise);
  ctx.steps.push(() => { uW.value.x = Math.max(0, S.wear?.strength ?? 0); });
  uW.value.x = Math.max(0, S.wear?.strength ?? 0);
  /** fx.wear(object, { scale }): dresses a thing that wear.py --prop has prepared (a prop that is carried about: its marks go with it). scale 2 = marks half as large. */
  ctx.api.wear = (root, { scale = 1 } = {}) => { root.traverse((o) => { if (o.isMesh) dress(o, { scale }); }); return root; };
  /** Draws the noise again: after the page has lost the graphics card for a moment. */
  ctx.api.renew = () => { if (drawn) draw(); };
  ctx.wearRoom = (root) => root.traverse((o) => { if (o.isMesh) dress(o, false); });
}

export function createRoomFx(THREE, options = {}) {
  const ctx = fxContext(THREE, options);
  const light = fxLight(ctx);
  if (ctx.room) {
    ctx.room.updateMatrixWorld(true);
    if (typeof fxSea === 'function') fxSea(ctx);
    if (typeof fxTank === 'function') fxTank(ctx);
    if (typeof fxSway === 'function') fxSway(ctx);
    if (typeof fxAir === 'function') fxAir(ctx);
    if (typeof fxLamp === 'function') fxLamp(ctx);
    if (typeof fxScreen === 'function') fxScreen(ctx, options);
    if (options.lighter !== false) ctx.room.traverse((o) => { if (o.isMesh) ctx.lighten(o, true); });
    if (typeof fxWear === 'function') { fxWear(ctx); ctx.wearRoom(ctx.room); }
    light.add(ctx.room);
  }
  let clock = 0;
  return {
    settings: ctx.settings,
    /** Lets the wavering light fall on anything else in the scene: Muse, a creature, a prop. Call once per object. */
    light(root) { light.add(root); return root; },
    /** dt = seconds since the last frame; t = seconds since the start (optional). A tab that slept simply goes on. */
    update(dt, t) {
      const step = Math.min(Math.max(dt || 0, 0), 0.1);
      clock = t ?? clock + step; ctx.u.uTime.value = clock;
      for (const s of ctx.steps) s(step, clock);
    },
    /** Frees what lies on the graphics card. The materials keep their last look. */
    dispose() { for (const d of ctx.bin) d.dispose?.(); ctx.steps.length = ctx.bin.length = 0; },
    ...ctx.api,   // sky(), bubbles() ...
  };
}
