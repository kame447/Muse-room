// 動かない部屋は 1 回だけ描いて取っておく。カメラは平行投影なので、横や縦に動くだけなら同じ絵をずらせば済む（ちがって見えるのは、回す時と大きさを変える時だけ）。
// 取っておくのは「できあがりの色」だけでなく、明かりの内わけ（日ざしの割合、空の明かりの割合、面の向き、奥行き）。
// だから、ゆれる水の光、Muse や生き物の影、くらげランプの明かりは、毎コマ 1 画素に 1 回だけ、あとから正しくかけ直せる。
//   const plate = createPlate(T, { renderer, scene, camera, room, lights, peep });    部屋の材質への手入れ（room_fx, peep, shade）がすべて済んだあとに
//   毎コマ: plate.aim() カメラとキャンバスの大きさが決まった直後   plate.draw() 家具の影を描いたあと、renderer.render の前
const LAYER = 1, LIVE = /^(pc_mouse|pc_screen|dev_paper|window_(frame|mullions|sill)|curtain_|aquarium_(trim|lamp))/;
const OCT = `vec2 plOct(vec3 n) { n /= abs(n.x) + abs(n.y) + abs(n.z); vec2 p = n.xy; if (n.z < 0.) p = (1. - abs(p.yx)) * vec2(p.x < 0. ? -1. : 1., p.y < 0. ? -1. : 1.); return p * .5 + .5; }
vec3 plUnoct(vec2 e) { e = e * 2. - 1.; vec3 n = vec3(e, 1. - abs(e.x) - abs(e.y)); if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x < 0. ? -1. : 1., n.y < 0. ? -1. : 1.); return normalize(n); }
vec3 plTone(vec3 c) { c = max(c, 0.); float x = min(c.r, min(c.g, c.b)); c -= x < .08 ? x - 6.25 * x * x : .04; float peak = max(c.r, max(c.g, c.b)); if (peak >= .76) { float top = 1. - .0576 / (peak - .52); c *= top / peak; c = mix(c, vec3(top), 1. - 1. / (.15 * (peak - top) + 1.)); }
  c = clamp(c, 0., 1.); return mix(pow(c, vec3(.41666)) * 1.055 - vec3(.055), c * 12.92, vec3(lessThanEqual(c, vec3(.0031308)))); }
vec3 plUntone(vec3 c) { c = mix(pow(c * .9478672986 + vec3(.0521327014), vec3(2.4)), c * .0773993808, vec3(lessThanEqual(c, vec3(.04045)))); float top = min(max(c.r, max(c.g, c.b)), .9965);
  if (top >= .76) { float peak = .0576 / (1. - top) + .52, g = 1. - 1. / (.15 * (peak - top) + 1.); c = max((c - top * g) / (1. - g), 0.) * peak / top; } float x = min(c.r, min(c.g, c.b)); return c + (x < .04 ? sqrt(x / 6.25) - x : .04); }
`;

export function createPlate(T, { renderer, scene, camera, room, lights, peep, margin = 0.12, bands = 4 }) {
  const gl = renderer.getContext(), V = () => new T.Vector3(), S = new T.Vector2();
  // ---------------------------------------------------------------- what stands still
  const still = [], shared = new Map(), users = new Map(); let taken = null;
  const moves = o => { for (let n = o; n && n !== room; n = n.parent) if (LIVE.test(n.name)) return true; return false; };
  const fits = o => { const m = o.material; return o.isMesh && !o.isInstancedMesh && !Array.isArray(m) && m.isMeshStandardMaterial && !m.transparent && !m.userData.fxOwn && !/fxSway|fxScreen/.test(m.customProgramCacheKey?.() ?? '') && !moves(o); };
  room.traverse(o => { if (fits(o)) { still.push(o); users.set(o.material, true); } });
  /** The same material, but it writes down the shares of its light. The sun's own shadow stays in, what moves stays out. */
  function apart(m) {
    if (shared.has(m)) return shared.get(m);
    const c = m.clone(), before = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m); c.userData = m.userData;
    c.onBeforeCompile = (s, r) => {
      before.call(m, s, r); let f = s.fragmentShader; const put = (a, b) => { const n = f.replace(a, b); if (n === f) console.warn('plate: not found', String(a).slice(0, 60)); f = n; };
      taken ??= { uniforms: s.uniforms, lamps: f.match(/uniform vec4 uFxLampAt[\s\S]*?return sum; }/)?.[0] ?? '', balls: f.match(/uniform vec4 uBall\[[\s\S]*?return open;\s*}\s*\n/)?.[0] ?? '' };
      put('#include <common>', `#include <common>\nlayout(location = 1) out highp vec4 plA; layout(location = 2) out highp vec4 plB; vec3 plSun = vec3(0.), plIrr = vec3(0.);\n${OCT}`);
      put('vec2 fxC = fxNet();', 'vec2 fxC = vec2(1.);');
      put(/#if NUM_DIR_LIGHT_SHADOWS > 1(\s*if \( sunShade)/g, '#if 0$1');
      const at = f.indexOf('directionalLight = directionalLights[ i ];'), call = f.indexOf('RE_Direct( directLight', at), end = f.indexOf(';', call) + 1; f = f.slice(0, end) + '\n\t\t#if UNROLLED_LOOP_INDEX == 0\n\t\tplSun = reflectedLight.directDiffuse + reflectedLight.directSpecular;\n\t\t#endif' + f.slice(end);
      if (f.includes('irradiance += fxLamps(')) put('irradiance += fxLamps(', 'plIrr = irradiance; irradiance += fxLamps('); else put('/*lamps*/', 'plIrr = irradiance;');
      const near = f.includes('float open = ballShade('); if (near) put('float open = ballShade(-vViewPosition, normal);', 'float open = 1.;');      // worn things take no contact shade: remembered in the last channel
      put('#include <tonemapping_fragment>', `{ vec3 all_ = max(gl_FragColor.rgb, vec3(1e-5)); vec2 o = plOct(normal); gl_FragColor = vec4(plTone(all_), o.x);
	plA = vec4(clamp(plSun / all_, 0., 1.), o.y); plB = vec4(clamp(plIrr * RECIPROCAL_PI * material.diffuseColor / all_, 0., 1.), ${near ? '1.' : '0.'}); }`);
      put('#include <colorspace_fragment>', ''); s.fragmentShader = f;
    };
    c.customProgramCacheKey = () => key() + '|plate'; shared.set(m, c); return c;
  }
  const mine = new Set(still), pairs = still.map(o => ({ o, live: o.material, plate: apart(o.material) }));
  function on(yes) { me.on = yes; for (const p of pairs) { p.o.material = yes ? p.plate : p.live; p.o.layers.set(yes ? LAYER : 0); } picture.visible = yes; ok = false; }

  // ---------------------------------------------------------------- the store: colour, shares, depth
  let target = null, ok = false, MX = 0, MY = 0;
  const kept = { q: new T.Quaternion(), px: 0, x: 0, y: 0, z: 0, mx: 0, my: 0, sign: [], hole: [0, 0, 0, 0], holeAt: V() }, eye = new T.OrthographicCamera(); eye.layers.set(LAYER); eye.matrixAutoUpdate = eye.matrixWorldAutoUpdate = false;
  scene.traverse(o => { if (o.isLight) o.layers.enable(LAYER); });
  // Smooth edges need four samples of everything. So the room is drawn in a few bands one after the other, through one small target with four samples, and each band is put into its place in the store.
  let desk = null;
  function room_for(w, h, high) {
    const plain = { minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false, count: 3 };
    if (!desk || desk.width !== w || desk.height !== high) { desk?.dispose(); desk?.depthTexture?.dispose(); desk = new T.WebGLRenderTarget(w, high, { ...plain, samples: 4, depthTexture: new T.DepthTexture(w, high, T.UnsignedIntType) }); }
    if (target && target.width === w && target.height === h) return; target?.dispose(); target?.depthTexture?.dispose();
    target = new T.WebGLRenderTarget(w, h, { ...plain, depthTexture: new T.DepthTexture(w, h, T.UnsignedIntType) }); ok = false; renderer.initRenderTarget(target);
    u.t0.value = target.textures[0]; u.t1.value = target.textures[1]; u.t2.value = target.textures[2]; u.tD.value = target.depthTexture;
  }
  function file(y, w, h) { // desk -> store
    const P = renderer.properties, st = renderer.state, from = P.get(desk).__webglFramebuffer, to = P.get(target).__webglFramebuffer, C = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2];
    st.bindFramebuffer(gl.READ_FRAMEBUFFER, from); st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    for (let i = 0; i < 3; i++) { gl.readBuffer(C[i]); gl.drawBuffers(C.map((c, k) => (k === i ? c : gl.NONE))); gl.blitFramebuffer(0, 0, w, h, 0, y, w, y + h, gl.COLOR_BUFFER_BIT | (i ? 0 : gl.DEPTH_BUFFER_BIT), gl.NEAREST); }
    gl.readBuffer(C[0]); gl.drawBuffers(C); st.bindFramebuffer(gl.READ_FRAMEBUFFER, null); st.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  // ---------------------------------------------------------------- the picture on the screen: one triangle, first of all things, with the room's depth
  const u = { t0: { value: null }, t1: { value: null }, t2: { value: null }, tD: { value: null }, uShift: { value: new T.Vector2() }, uSee: { value: new T.Vector4() }, uFar: { value: new T.Vector2() }, uWorld: { value: new T.Matrix4() }, uSky: { value: new T.Color() }, uGround: { value: new T.Color() }, uUp: { value: V() }, uTint: { value: V() }, uOld: { value: [] }, uTest: { value: 0 } };
  const shape = new T.BufferGeometry(); shape.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const picture = new T.Mesh(shape, new T.MeshBasicMaterial({ visible: false })); Object.assign(picture, { name: 'plate', frustumCulled: false, renderOrder: -1e6, castShadow: false, receiveShadow: true, raycast() {} }); scene.add(picture);
  function develop() { // once the shared pieces of the room's shaders are known
    const n = taken.uniforms, lamps = (n.uFxLampAt?.value?.length || +(taken.lamps.match(/uFxLampAt\[(\d+)\]/)?.[1] ?? 0)); u.uOld.value = Array.from({ length: lamps }, () => V());
    picture.material = new T.ShaderMaterial({
      glslVersion: T.GLSL3, lights: true, toneMapped: false, depthFunc: T.AlwaysDepth, depthTest: true, depthWrite: true,
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.lights), ...u, ...Object.fromEntries(['uCaustics', 'uSwell', 'uFxSun', 'uFxLight', 'uFxDrift', 'uFxGain', 'uFxLampAt', 'uFxLampLight', 'uBall', 'uBallDark', 'uBallRound'].filter(k => n[k]).map(k => [k, n[k]])) },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `precision highp sampler2D; out highp vec4 colour; uniform sampler2D t0, t1, t2, tD, uCaustics, uSwell; uniform vec2 uShift, uFar; uniform vec4 uSee; uniform mat4 uWorld; uniform vec3 uSky, uGround, uUp, uTint; uniform float uTest;
uniform vec3 uFxSun; uniform vec4 uFxLight, uFxDrift; uniform float uFxGain; vec3 vFxW;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
${OCT}${taken.balls}${taken.lamps}
${lamps ? `uniform vec3 uOld[${lamps}]; vec3 plLampsMore(vec3 nor) { vec3 sum = vec3(0.);      // only what the lamps have changed since the room was drawn
  for (int i = 0; i < ${lamps}; i++) { vec3 d = uFxLampAt[i].xyz - vFxW; float q = dot(d, d), r = q / (uFxLampAt[i].w * uFxLampAt[i].w), fall = 1. - r;
    if (fall > 0.) sum += (uFxLampLight[i] - uOld[i]) * fall * fall * (q + .25) / ((q + .9) * (1. + .27 * q)) * max(0., (dot(nor, (viewMatrix * vec4(d, 0.)).xyz) / sqrt(q + 1e-4) + .3) / 1.3); }
  return sum; }` : 'vec3 plLampsMore(vec3 nor) { return vec3(0.); }'}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy + uShift); vec4 a = texelFetch(t0, at, 0); float d = texelFetch(tD, at, 0).r; if (uTest > .5) { gl_FragDepth = d; colour = vec4(d, texelFetch(t1, at, 0).r, a.g, 1.); return; } if (d >= 1.) { gl_FragDepth = 1.; colour = vec4(a.rgb, 1.); return; }
  vec4 b = texelFetch(t1, at, 0); vec4 c4 = texelFetch(t2, at, 0); vec3 c = c4.rgb, n = plUnoct(vec2(a.a, b.a));
  vec3 see = vec3(uSee.xy + gl_FragCoord.xy * uSee.zw, -mix(uFar.x, uFar.y, d)); mat3 turn = mat3(uWorld); vFxW = (uWorld * vec4(see, 1.)).xyz;
  // how fast the floor slips away under one pixel, from the way the surface faces: so the net of light is read as finely as before
  vec2 lean = -n.xy / max(n.z, .12); gl_FragDepth = d + min(abs(lean.x) + abs(lean.y), 3.) * .5 * uSee.z / (uFar.y - uFar.x);      // half a pixel of slope further back: a thin thing that lies on it (screen, shadow) stays in front
  vec3 dx = turn * vec3(uSee.z, 0., lean.x * uSee.z), dy = turn * vec3(0., uSee.w, lean.y * uSee.w), s = uFxSun / max(uFxSun.y, .25); 
  vec2 p = (vFxW.xz - s.xz * vFxW.y) * uFxLight.w, px = (dx.xz - s.xz * dx.y) * uFxLight.w * 1.2746, py = (dy.xz - s.xz * dy.y) * uFxLight.w * 1.2746;
  float fine = textureGrad(uCaustics, p + uFxDrift.xy, px, py).r * uFxGain, swell = textureLod(uSwell, mat2(.83, -.56, .56, .83) * p * .31 + uFxDrift.zw, 0.).r * 3.5;
  float fxSwell = 1. + (swell - 1.) * 1.5, N = (fine - 1.) * .8 * fxSwell + (fxSwell - 1.) * .9;
  vec3 sunny = normalize((viewMatrix * vec4(uFxSun, 0.)).xyz); float low = 1. + .75 * smoothstep(.75, .15, dot(n, sunny));
  vec3 sun = max(vec3(.12), 1. + uFxLight.x * low * N * (N > 0. ? vec3(1.02, 1., .93) : vec3(1.12, .98, .9)));
  float shade = 1.;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  if (max(b.r, max(b.g, b.b)) > .004) { vec4 q = directionalShadowMatrix[1] * vec4(vFxW + (turn * n) * directionalLightShadows[1].shadowNormalBias, 1.);
    if (all(greaterThan(q.xy, vec2(-.01))) && all(lessThan(q.xy, vec2(1.01)))) shade = getShadow(directionalShadowMap[1], directionalLightShadows[1].shadowMapSize, directionalLightShadows[1].shadowIntensity, directionalLightShadows[1].shadowBias, directionalLightShadows[1].shadowRadius, q); }
  #endif
  float open = ${taken.balls ? 'c4.a > .5 ? ballShade(see, n) : 1.' : '1.'};
  vec3 even = mix(uGround, uSky, .5 * dot(n, uUp) + .5) * uTint, sky = max(.3, 1. + uFxLight.y * N) + plLampsMore(n) / max(even, vec3(1e-3));
  vec3 k = b.rgb * sun * shade * mix(1., open, .6) + c * sky * open + max(1. - b.rgb - c, 0.) * open;
  colour = vec4(plTone(plUntone(a.rgb) * k), 1.);
}` });
  }

  // ---------------------------------------------------------------- when is the kept picture still true
  const right = V(), up = V(), back = V(), pos = V(), q = new T.Quaternion(), scl = V(), sign = [], bg = new T.Color(), white = new T.Color(); let turned = true, want = null, version = 0;
  const seen = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  function look() { // everything besides the camera that the kept picture depends on
    let i = 0; const put = v => { sign[i++] = v; }; put(version); put(S.x); put(S.y); const l = lights.still; put(l.intensity); put(l.color.getHex()); put(l.position.x); put(l.position.y); put(l.position.z); put(scene.environmentIntensity); put(scene.background?.getHex?.() ?? 0);
    for (const w of peep.whole) put(w.own.value);  put(taken?.uniforms.uWear?.value.x ?? 0);
    let bits = 0; for (let k = 0; k < still.length; k++) { bits = (bits << 1) | (seen(still[k]) ? 1 : 0); if (k % 30 === 29) { put(bits); bits = 0; } } put(bits); sign.length = i;
    let same = kept.sign.length === i; for (let k = 0; same && k < i; k++) same = sign[k] === kept.sign[k]; return same;
  }
  /** The round hole in front of whoever is looked at: it may lag behind by three points, its rim is soft. */
  function hole() { const h = peep.sets.room.uPeep.value, a = h.x > 0.002 ? h.x : 0, b = kept.hole; if (!a && !b[0]) return true; holeAt.copy(peep.sets.room.uPeepAt.value); holeAt.z *= -1; holeAt.applyMatrix4(camera.matrixWorld); return Math.abs(a - b[0]) < 0.004 && Math.abs(h.y - b[1]) < 0.004 && Math.abs(h.z - b[2]) < 0.004 && Math.abs(h.w - b[3]) < 0.004 && holeAt.distanceTo(kept.holeAt) < 3 * kept.px; }
  const holeAt = V();
  /** Does this device really keep what it was given? Looked at once, behind the cover: colour, share of the sun and depth have to be there. If not, everything is drawn the old way. */
  const isWide = () => camera.top - camera.bottom > 6;                       // close up everything may lie in the shade: the strict look waits for a wide view
  function sound() {
    for (let i = 0; i < 8 && gl.getError(); i++);      // what went wrong before is not the store's fault
    const alone = new T.Scene(), px = new Uint8Array(4), low = [255, 255, 255], top = [0, 0, 0], wide = isWide(); me.tested = wide ? 2 : 1; if (!picture.material.isShaderMaterial) return true;
    const was = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate, home = picture.parent; renderer.setRenderTarget(null); u.uTest.value = 1; for (const l of scene.children.filter(o => o.isLight)) alone.children.push(l); alone.children.push(picture);
    renderer.shadowMap.autoUpdate = false; renderer.render(alone, camera); for (let i = 0; i < 64; i++) { gl.readPixels((0.06 + 0.88 * ((i * 0.618) % 1)) * S.x | 0, (0.3 + 0.4 * i / 64) * S.y | 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); for (let k = 0; k < 3; k++) { low[k] = Math.min(low[k], px[k]); top[k] = Math.max(top[k], px[k]); } }
    alone.children.length = 0; picture.parent = home; u.uTest.value = 0; renderer.shadowMap.autoUpdate = auto; renderer.setRenderTarget(was);
    me.found = { low, top }; return low[0] > 4 && low[0] < 220 && top[0] > low[0] && top[2] > 8 && (!wide || (top[0] - low[0] > 3 && top[1] > 20 && top[2] - low[2] > 10)) && !gl.getError();
  }
  const me = { tested: 0,
    on: true, still, stats: { drawn: 0, moved: 0, same: 0 }, why: {}, get target() { return target; }, picture, uniforms: u,
    has: o => o === picture || mine.has(o), switch: on, renew() { version++; ok = false; target?.dispose(); desk?.dispose(); target = desk = null; },
    /** Programs, before the first picture: the still room's (they write into the store, so they are made for it), then the one that puts it on the screen. */
    async prepare() {
      const only = l => ({ traverse: f => l.forEach(f), traverseVisible() {} }); renderer.getDrawingBufferSize(S); const mh = Math.round(S.y * margin * 0.6); room_for(S.x + 2 * Math.round(S.x * margin), S.y + 2 * mh, Math.ceil((S.y + 2 * mh) / bands));
      const was = renderer.getRenderTarget(); renderer.setRenderTarget(desk); const first = renderer.compileAsync(only(still), camera, scene); renderer.setRenderTarget(was); develop(); await Promise.all([first, renderer.compileAsync(only([picture]), camera, scene)]).catch(() => {});
    },
    /** Something of the still room has changed (its shadow, a thing that was put elsewhere). */
    stale() { version++; },
    /** After the camera has its place and the canvas its size: moves it by less than half a pixel, onto the grid of the kept picture. */
    aim() {
      if (!me.on) return; if (want) ok = false;      // asked for and never drawn: what is remembered of it is not true
      renderer.getDrawingBufferSize(S); camera.updateMatrixWorld(); camera.matrixWorld.decompose(pos, q, scl); camera.matrixWorld.extractBasis(right, up, back);
      const px = (camera.right - camera.left) / S.x, x = pos.dot(right) + (camera.left + camera.right) / 2, y = pos.dot(up) + (camera.top + camera.bottom) / 2, z = pos.dot(back);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(q.dot(kept.q)))), LEAST = px / 8, near = ok && angle < LEAST &&      // half a pixel for what stands 4 room units behind the middle
         Math.abs(px / kept.px - 1) < 1e-4; want = null;
      const same = look() && hole();
      if (near && same) {
        const sx = Math.round((x - kept.x) / kept.px), sy = Math.round((y - kept.y) / kept.px);
        if (Math.abs(sx) <= kept.mx && Math.abs(sy) <= kept.my) { u.uShift.value.set(sx + kept.mx, sy + kept.my); set(kept.x + sx * kept.px, kept.y + sy * kept.px); me.stats[sx || sy ? 'moved' : 'same']++; turned = false; return; }
      }
      { const w = !ok ? 'new' : !same ? 'room' : angle >= LEAST ? 'turn' : Math.abs(px / kept.px - 1) >= 1e-4 ? 'size' : 'far'; me.why[w] = (me.why[w] ?? 0) + 1; }
      const pan = ok && angle < LEAST && Math.abs(px / kept.px - 1) < 1e-4 && same;                  // only wandered too far: next time with a rim around, so that it lasts
      want = { q: q.clone(), px, x, y, z, rim: pan }; kept.q.copy(q); kept.px = px; kept.x = x; kept.y = y; kept.z = z; kept.sign = sign.slice(); { const h = peep.sets.room.uPeep.value; kept.hole = [h.x > 0.002 ? h.x : 0, h.y, h.z, h.w]; kept.holeAt.copy(peep.sets.room.uPeepAt.value); kept.holeAt.z *= -1; kept.holeAt.applyMatrix4(camera.matrixWorld); }
      kept.mx = pan ? Math.round(S.x * margin) : 0; kept.my = pan ? Math.round(S.y * margin * 0.6) : 0; u.uShift.value.set(kept.mx, kept.my);
    },
    /** Draws the still room anew if it has to be. */
    draw() {
      if (!me.on) return; if (ok && !want && me.tested < 2 && (!me.tested || isWide()) && !sound()) { console.warn('部屋の取り置きは、この端末では使いません', JSON.stringify(me.found)); on(false); return; } const c = scene.background;
      if (want) {
        const mw = Math.round(S.x * margin), mh = Math.round(S.y * margin * 0.6), high = Math.ceil((S.y + 2 * mh) / bands); room_for(S.x + 2 * mw, S.y + 2 * mh, high);
        const w = S.x + 2 * kept.mx, h = S.y + 2 * kept.my, a = camera, k = kept.px; Object.assign(eye, { left: a.left - kept.mx * k, right: a.right + kept.mx * k, near: a.near, far: a.far }); eye.matrixWorld.copy(a.matrixWorld); eye.matrixWorldInverse.copy(a.matrixWorldInverse); eye.matrix.copy(a.matrixWorld);
        const auto = renderer.autoClear, was = renderer.getRenderTarget(), L = lights.live.shadow, need = L.needsUpdate, light = taken?.uniforms.uFxLight?.value; L.needsUpdate = false; const lx = light?.x, ly = light?.y; if (light) light.x = light.y = 0;
        renderer.autoClear = false; scene.background = null; bg.copy(c).convertLinearToSRGB(); picture.visible = false;
        for (let y = 0; y < h; y += high) {
          const n = Math.min(high, h - y); eye.bottom = a.bottom - kept.my * k + y * k; eye.top = eye.bottom + n * k; eye.updateProjectionMatrix(); desk.viewport.set(0, 0, w, n); desk.scissor.set(0, 0, w, n); desk.scissorTest = false; renderer.setRenderTarget(desk); renderer.state.buffers.color.setMask(true); renderer.state.buffers.depth.setMask(true);
          gl.clearBufferfv(gl.COLOR, 0, [bg.r, bg.g, bg.b, 0.5]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0.5]); gl.clearBufferfv(gl.COLOR, 2, [0, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
          renderer.render(scene, eye); file(y, w, n);
        }
        picture.visible = true;
        scene.background = c; renderer.autoClear = auto; L.needsUpdate = need; if (light) { light.x = lx; light.y = ly; } renderer.setRenderTarget(was);
        if (picture.material.isMeshBasicMaterial && taken) develop();
        (taken?.uniforms.uFxLampLight?.value ?? []).forEach((v, i) => u.uOld.value[i]?.copy(v)); ok = true; me.stats.drawn++; want = null;
      }
      const a = camera; u.uSee.value.set(a.left, a.bottom, (a.right - a.left) / S.x, (a.top - a.bottom) / S.y); u.uFar.value.set(a.near, a.far); u.uWorld.value.copy(a.matrixWorld);
      const hemi = me.hemi ??= scene.children.find(o => o.isHemisphereLight); u.uSky.value.copy(hemi.color).multiplyScalar(hemi.intensity); u.uGround.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity); u.uUp.value.set(0, 1, 0).transformDirection(a.matrixWorldInverse); const t = taken?.uniforms.uFxLight?.value.z ?? 0; u.uTint.value.set(1, 1, 1).lerp(right.set(.86, 1, 1.07), t);
    },
  };
  function set(x, y) { // the camera on the grid: same angle, same scale, same distance
    const w = S.x * kept.px / 2, h = S.y * kept.px / 2, cx = (camera.left + camera.right) / 2, cy = (camera.top + camera.bottom) / 2; right.set(1, 0, 0).applyQuaternion(kept.q); up.set(0, 1, 0).applyQuaternion(kept.q); back.set(0, 0, 1).applyQuaternion(kept.q);
    camera.left = cx - w; camera.right = cx + w; camera.top = cy + h; camera.bottom = cy - h; camera.quaternion.copy(kept.q); camera.position.set(0, 0, 0).addScaledVector(right, x - cx).addScaledVector(up, y - cy).addScaledVector(back, kept.z); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  }
  on(true);
  return me;
}
