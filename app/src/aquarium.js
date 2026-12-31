// 部屋を組み立てて動かす所。読み込み、光、毎フレームの順番、画面のボタンや部屋の仕掛けとのつなぎ。
//   行動は life.js、カメラと指は view.js、海の光と窓は room_fx.js、生き物は friends.js、画面の文字やパネルは panels/ が受け持つ。
import * as T from 'three';
import { createFiles } from './files.js';
import * as roomFx from './room_fx.js';
import { loadProps } from './props.js';
import { createLife } from './life.js';
import { createView } from './view.js';
import { createPost } from './post.js';
import { createPeep } from './peep.js';
import { createShade, oneSun } from './shade.js';
import { createStay } from './stay.js';
import { createPlate } from './plate.js';
import { createLink } from './link.js';
import { createWatch } from './watch.js';
import { weather, place } from './panels/weather.js';
import { whiteByDefault, painted, likeMuse, likeCreatures } from './kinds.js';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const at = globalThis.MUSE_ROOM?.files;                        // where the files lie when the room is opened inside another page (space.js); otherwise beside the page

// The room is shown once, finished: room, Muse with her fur and all her motions, the creatures. The room's own files come first, and while the others are still on their way
// it is built and drawn once behind the cover. Food, book and the like follow later, a little at a time.
export async function loadRoom(files, progress = () => {}) {
  const [layout, props, room] = await Promise.all([files.json('room_layout.json'), loadProps(T, files), files.glb('room_all.glb')].map(p => p.then(x => (progress(), x))));
  return { layout, props, room: room.scene };
}
export async function loadFirst(files) { const [first, rig, muse] = await Promise.all([loadRoom(files), files.json('muse_rig.json'), files.glb('muse.glb')]); return { ...first, rig, muse }; }      // for the tools
/** Beside the main thread: a function that needs nothing but itself is worked out by a Worker. null when that is not possible here. */
const aside = fn => new Promise(ok => {
  const no = () => ok(null); setTimeout(no, 3000);
  try { const at = URL.createObjectURL(new Blob([`onmessage=()=>{const d=(${fn})();postMessage(d,[d.buffer])}`], { type: 'text/javascript' })), w = new Worker(at); w.onmessage = e => { ok(e.data); w.terminate(); URL.revokeObjectURL(at); }; w.onerror = w.onmessageerror = no; w.postMessage(0); } catch { no(); }
});
function begin(files, progress) {
  const calm = p => (p.then(progress, () => {}), p), sheet = files.json('creatures/creatures_rig.json');
  return {
    her: Promise.all([files.json('muse_rig.json'), files.glb('muse.glb')].map(calm)), moves: calm(files.glb('muse_moves.glb')), fur: calm(files.glb('muse_fur.glb')), grain: roomFx.seaGrain ? aside(roomFx.seaGrain) : null, hairs: import('./muse_fur.js').then(m => (m.hairs ? aside(m.hairs) : null)).catch(() => null), code: calm(import('./friends.js')),
    ways: files.raw('room_ways.bin').catch(() => null),
    cast: calm(sheet.then(({ creatures }) => Promise.all(Object.entries(creatures).map(async ([name, data]) => ({ name, data, gltf: await files.glb(data.glb.replace(/^models\//, '')) }))))),
  };
}

/** How far a thing with changing shapes reaches: from the shape at rest and a margin. Asked by three.js it would go through all the shapes, point by point. */
function ball(o) { const g = o.geometry, m = g?.morphAttributes; if (!m?.position || g.boundingSphere) return; g.morphAttributes = {}; g.computeBoundingSphere(); g.boundingSphere.radius *= 1.5; g.morphAttributes = m; }
/** Vertex colours with an opacity that is always 1 would need shaders of their own: read them as three numbers. */
function plainColour(o) {
  const c = o.geometry?.attributes.color; if (!c || c.itemSize !== 4 || o.material.transparent) return;
  o.geometry.attributes.color = c.isInterleavedBufferAttribute ? new T.InterleavedBufferAttribute(c.data, 3, c.offset, c.normalized) : new T.InterleavedBufferAttribute(new T.InterleavedBuffer(c.array, 4), 3, 0, c.normalized);
}

/** Light of the room: a warm sun from the open side, sky from above, and a little painted world for reflections. */
function createLight(renderer, scene) {
  oneSun(T);
  // The sun stands to the side of whoever looks, not behind them: only so its shadows can be seen. Lower and longer in the morning and evening. [hour, round the room in degrees (45 = from the viewer), height]
  const WAY = [[0, 96, 47], [5, 96, 47], [7, 104, 38], [10, 94, 50], [13, 84, 55], [16, 74, 46], [18, 66, 37], [19.5, 96, 45], [24, 96, 47]], FROM = V(0, 1, 0), drawn = V();
  const aim = hour => { let i = 1; while (i < WAY.length - 1 && WAY[i][0] < hour) i++; const a = WAY[i - 1], b = WAY[i], k = T.MathUtils.clamp((hour - a[0]) / (b[0] - a[0]), 0, 1), r = T.MathUtils.degToRad(T.MathUtils.lerp(a[1], b[1], k)), h = T.MathUtils.degToRad(T.MathUtils.lerp(a[2], b[2], k)); FROM.set(Math.sin(r) * Math.cos(h), Math.sin(h), Math.cos(r) * Math.cos(h)); };
  aim(12);
  const sun = (half, size, bias) => {
    const l = new T.DirectionalLight(0xffffff, 1); l.castShadow = true; l.shadow.mapSize.set(size, size);
    Object.assign(l.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 30 }); l.shadow.radius = 3; l.shadow.autoUpdate = false; l.shadow.normalBias = bias; l.shadow.bias = -0.0006;
    l.position.copy(FROM).multiplyScalar(14); scene.add(l, l.target); return l;
  };
  // two suns from one direction: one holds the furniture's shadows and is drawn only when they change, the other goes with Muse and the creatures
  const still = sun(8.2, 2048, 0.03), live = sun(2.3, 1024, 0.01); live.shadow.radius = 3.6;
  const fill = new T.DirectionalLight(0xffffff, 0.45); fill.position.set(0.54, 0.34, 0.77); scene.add(fill);
  const sky = new T.HemisphereLight(0xffffff, 0xffffff, 0.5); scene.add(sky);
  const world = new T.Scene(), shape = new T.SphereGeometry(20, 24, 16), y = shape.attributes.position, colours = [];
  for (let i = 0; i < y.count; i++) { const c = new T.Color(0.62, 0.6, 0.56).lerp(new T.Color(0.31, 0.42, 0.62), T.MathUtils.clamp(y.getY(i) / 12, 0, 1)); colours.push(c.r, c.g, c.b); }
  shape.setAttribute('color', new T.Float32BufferAttribute(colours, 3)); world.add(new T.Mesh(shape, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
  const pane = new T.Mesh(new T.PlaneGeometry(4, 4), new T.MeshBasicMaterial({ color: new T.Color(5, 5, 5), side: T.DoubleSide })); pane.position.set(5, 7, 5); pane.lookAt(0, 0.5, 0); world.add(pane);
  const sheen = () => { const maker = new T.PMREMGenerator(renderer); scene.environment = maker.fromScene(world, 0.03).texture; maker.dispose(); }; sheen();
  // the day: [hour, sun colour, sun strength, sky colour, sky strength, reflections, background]
  const DAY = [[0, 0xb4c8ff, 1.42, 0x8a9fd6, 0.44, 0.23, 0x3d4d72], [4.6, 0xb4c8ff, 1.42, 0x8a9fd6, 0.44, 0.23, 0x3d4d72], [6, 0xffc9a0, 2.1, 0xc9cde8, 0.52, 0.3, 0xe9d8cc], [8, 0xffe6c0, 3.3, 0xe6e6ee, 0.62, 0.37, 0xfaf4ea], [15.5, 0xffe2b8, 3.4, 0xe6e6ee, 0.62, 0.37, 0xfaf4ea], [17.2, 0xffdab2, 3.25, 0xe2e0e8, 0.6, 0.36, 0xf3d9c4], [18.6, 0xe0a8c8, 1.7, 0x9f9cd0, 0.42, 0.24, 0x9d90b4], [20, 0xb8c8ff, 1.46, 0x8fa0d4, 0.45, 0.23, 0x46547a], [24, 0xb4c8ff, 1.42, 0x8a9fd6, 0.44, 0.23, 0x3d4d72]].map(r => [r[0], new T.Color(r[1]), r[2], new T.Color(r[3]), r[4], r[5], new T.Color(r[6])]);
  const back = scene.background = new T.Color(0xfaf4ea);
  let half = 0; const centre = V(), tune = { sun: 1, sky: 1.12, fill: 1, env: 1.04 }, cool = new T.Color(0xc7deff);
  return {
    still, live, FROM, tune, sheen,
    day(hour) {
      if (tune.way) FROM.copy(tune.way); else aim(hour);
      let i = 1; while (i < DAY.length - 1 && DAY[i][0] < hour) i++; const a = DAY[i - 1], b = DAY[i], k = T.MathUtils.clamp((hour - a[0]) / (b[0] - a[0]), 0, 1), mix = j => T.MathUtils.lerp(a[j], b[j], k);
      still.color.copy(a[1]).lerp(b[1], k); live.color.copy(still.color); still.intensity = tune.sun * mix(2); live.intensity = 0; sky.color.copy(a[3]).lerp(b[3], k); sky.groundColor.set(0xffe6c7).multiplyScalar(0.35 + 0.65 * Math.min(1, mix(2) / 2.4)); sky.intensity = tune.sky * mix(4); fill.intensity = tune.fill * 0.36 * Math.min(1, 0.35 + mix(2) / 3.6); fill.color.set(0xe9e4ea).lerp(cool, 1 - Math.min(1, mix(2) / 2.4)); scene.environmentIntensity = tune.env * mix(5); back.copy(a[6]).lerp(b[6], k);
    },
    /** Sharper furniture shadows when the camera is close: the same picture for a smaller piece of the room. Returns true when it has to be drawn anew. */
    fit(at, size, held = false) {
      const want = size > 3.4 ? 8.2 : 3.4, c = still.shadow.camera; if (held && half && want <= half && drawn.distanceTo(FROM) <= 0.012) return false;      // not in the middle of a movement of the fingers
      const moved = drawn.distanceTo(FROM) > 0.012;
      if (!moved && want === half && (want === 8.2 || Math.hypot(at.x - centre.x, at.z - centre.z) < 1.1)) return false;
      drawn.copy(FROM); half = want; centre.copy(want === 8.2 ? V() : at).setY(0); Object.assign(c, { left: -want, right: want, top: want, bottom: -want }); c.updateProjectionMatrix();
      still.target.position.copy(centre); still.position.copy(FROM).multiplyScalar(14).add(centre); still.shadow.normalBias = want === 8.2 ? 0.03 : 0.018; still.shadow.radius = want === 8.2 ? 2 : 4.2; return true;
    },
    with(p) { live.target.position.set(p.x, 0.5, p.z); live.position.copy(FROM).multiplyScalar(12).add(live.target.position); },
  };
}

/** Does this device have the room for something large that is only there to be quick? Told by what happened before: the drawing part was taken away while someone was looking, or the page
 *  was gone without a goodbye and back within seconds, twice (so a phone ends a page that wants too much). Then no is true for a day. let go() is called whenever the page is left. */
function memoryWatch(KEY, mark) {
  const box = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* then nothing is known */ } } };
  const HERE = KEY + '.here', FELL = KEY + '.fell', me = { no: false, taken: false, never: () => box.set(KEY, mark), pause: () => box.set(KEY, 'until:' + (Date.now() + 864e5)) };
  const v = box.get(KEY); me.no = v === mark || (!!v?.startsWith('until:') && +v.slice(6) > Date.now());
  const last = +(box.get(HERE) ?? 0), fell = last && Date.now() - last < 9000, before = +(box.get(FELL) ?? 0); box.set(HERE, null); if (fell) { if (Date.now() - before < 3e5) { me.pause(); me.no = true; box.set(FELL, null); } else box.set(FELL, String(Date.now())); }
  me.begin = (canvas, letGo) => {
    let since = performance.now(), beat = 0; const here = on => { clearInterval(beat); box.set(HERE, on ? String(Date.now()) : null); if (on) beat = setInterval(() => box.set(HERE, String(Date.now())), 5000); };
    here(!document.hidden); document.addEventListener('visibilitychange', () => { here(!document.hidden); if (document.hidden) letGo(); else since = performance.now(); }); addEventListener('pagehide', () => here(false)); addEventListener('pageshow', () => here(!document.hidden));
    canvas.addEventListener('webglcontextlost', () => { me.taken = !document.hidden && performance.now() - since > 10000; });
  };
  return me;
}

// No graphics part in the machine (an agent's browser, a server): the picture is reckoned by the processor and takes seconds. The browser names whoever draws; phones and ordinary computers never have one of these names.
const noGPU = gl => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? ''); };

export async function start(params) {
  const still = params.get('still') === '1', movie = params.has('movie'), quietUI = params.get('ui') === '0' || movie;
  const stage = document.querySelector('#stage'), headstart = globalThis.MUSE_GL, brush = o => new T.WebGLRenderer({ ...o, preserveDrawingBuffer: movie || still, powerPreference: 'high-performance' });
  let renderer = brush({ ...(headstart && { canvas: headstart.canvas, context: headstart.gl }), antialias: params.get('aa') !== '0' });
  const bare = !still && !movie && (params.has('gpu') ? params.get('gpu') === '0' : globalThis.MUSE_SOFT ?? noGPU(renderer.getContext()));      // then: one picture at the start, and later only now and then, so that the page and its sheets stay quick
  if (bare && renderer.getContext().getContextAttributes().antialias) { renderer.dispose(); renderer.forceContextLoss(); renderer = brush({ antialias: false }); }      // smooth edges are dear here
  whiteByDefault(renderer.getContext());
  renderer.debug.checkShaderErrors = params.has('check');      // asking each program for its errors would wait for each in turn
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = params.get('soft') === '1' ? T.PCFSoftShadowMap : T.PCFShadowMap; renderer.toneMapping = T.NeutralToneMapping; renderer.toneMappingExposure = 1;
  const canvas = renderer.domElement, scene = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 65); scene.add(camera);
  canvas.setAttribute('role', 'img'); canvas.style.cssText = 'display:block;position:relative;z-index:1;width:100%;height:100%'; canvas.setAttribute('aria-label', 'Museの部屋');
  const files = createFiles(), watch = createWatch(), loaded = { first: 0, watch, all: 0, steps: [], get bytes() { return files.count.bytes; }, get kept() { return files.count.kept; } }, mark = what => loaded.steps.push([what, Math.round(performance.now())]);
  // the bar under the picture: five files for the room, four more for who lives in it, then four steps of getting ready
  let done = 0; const cover = document.querySelector('#loading'), progress = () => { cover?.style.setProperty('--done', Math.min(1, ++done / 13)); };
  const first = loadRoom(files, progress), soon = begin(files, progress), models = await first; soon.her.catch(() => {});
  if (roomFx.made) roomFx.made.grain = await soon.grain; mark('models'); const { room, layout } = models;
  scene.add(room);
  const lights = createLight(renderer, scene), solid = [];
  const glass = new Map();
  room.traverse(o => {
    if (!o.isMesh) return;
    let m = o.material; plainColour(o); if (glass.has(m)) m = o.material = glass.get(m); if (m.side === T.DoubleSide) m.forceSinglePass = true;
    if (m.isMeshPhysicalMaterial && (m.transparent || m.transmission > 0) && !m.sheen && m.specularIntensity === 1) { // glass in one kind: every kind of material is a program that has to be prepared before the first picture
      const n = T.MeshStandardMaterial.prototype.copy.call(new T.MeshStandardMaterial(), m); n.transmission = m.transmission; glass.set(m, n); m = o.material = n; if (m.side === T.DoubleSide) m.forceSinglePass = true; }
    if (m.transmission) { m.transparent = true; m.opacity = Math.max(0.12, 1 - m.transmission); m.transmission = 0; m.depthWrite = false; }
    o.castShadow = !m.transparent && !/sparkle|window|sky|sea_|wall_/.test(o.name); o.receiveShadow = !m.transparent;
    if (o.castShadow) solid.push(o);
  });
  painted(room); room.updateMatrixWorld(true);

  // ---------------------------------------------------------------- the clock. ?at=2026-12-27T19:00 shows another hour; it runs on from there
  const from = params.get('at') ? Date.parse(params.get('at')) : 0, t0 = performance.now(), clock = { from, rate: 1 };
  let shift = from ? from - Date.now() : 0; const now = () => new Date(Date.now() + shift + (still || movie ? 0 : 0));
  const keep = { load() { try { return JSON.parse(localStorage.getItem('muse.life') ?? '{}'); } catch { return {}; } }, save(v) { try { localStorage.setItem('muse.life', JSON.stringify(v)); } catch {} } };
  let seed = +(params.get('seed') ?? 0); const rnd = seed ? () => (seed = (seed * 16807) % 2147483647) / 2147483647 : Math.random;

  // ---------------------------------------------------------------- the screen: buttons, panels, speech. panels/ brings it; without it the room still lives
  let ui = null, life = null, view = null, post = null; const early = [];
  const say = (text, seconds) => { try { ui ? ui.say?.(text, seconds) : early.push(text); } catch (e) { console.warn('吹き出し', e); } }, log = text => ui?.log?.(text);
  mark('light'); const fx = roomFx.createRoomFx(T, { renderer, scene, room, sun: lights.still });
  for (const o of solid) if (o.customDepthMaterial) o.customDepthMaterial = undefined;      // their shadows are drawn once and stand still: no programs of their own for the swaying
  mark('fx'); const peep = createPeep(T, room); peep.add(room, 'room');
  const shade = createShade(T, { scene, camera, floor: p => life.kit.nav.floor(p) }); shade.add(room);
  // All of the room is drawn once now, in a corner of a few pixels: its points and pictures go to the drawing part while Muse and the creatures are still being fetched.
  if (!still && !movie && !bare) { await new Promise(r => setTimeout(r, 0)); try {
    fx.update(0, 0); const loose = [], away = []; room.traverse(o => { if (!o.visible) { o.visible = true; away.push(o); } if (o.frustumCulled) { o.frustumCulled = false; loose.push(o); } }); renderer.setSize(6, 6, false); lights.still.shadow.needsUpdate = lights.live.shadow.needsUpdate = true; renderer.render(scene, camera); for (const o of loose) o.frustumCulled = true; for (const o of away) o.visible = false;
  } catch (e) { console.warn('部屋の準備', e); } mark('room drawn'); }
  Object.assign(models, Object.fromEntries((await soon.her).map((x, i) => [['rig', 'muse'][i], x]))); mark('muse here');
  const stay = createStay({ use: !quietUI && !still && !params.has('do') && params.get('fresh') !== '1', away: params.has('away') ? +params.get('away') : null, given: await Promise.race([globalThis.MUSE_NOW ?? null, new Promise(r => setTimeout(r, 1200, null))]) });
  mark('peep'); life = createLife(scene, models, { rnd, now, keep, say, log, start: params.get('do'), back: stay.was && { away: stay.away, ...stay.was.life } });
  mark('life'); const hero = life.body.root;
  likeMuse(T, hero);
  shade.meet(life.body); models.props.lights.push(o => shade.add(o));
  if (fx.screen) life.desk = fx;
  fx.light(hero); models.props.lights.push(o => fx.light(o));
  // While a sheet is open another Muse stands on it: the one in the room dissolves into dots, with whatever she holds, and comes back the same way.
  const her = { away: false, k: 0, wait: 0, own: { value: 0 }, time: 0, meshes: [] }, hers = o => { o.traverse(m => { for (const x of m.isMesh ? [m.material].flat() : []) x.userData.peepOwn = her.own; }); peep.add(o, 'cast'); return o; };
  hers(hero); models.props.lights.push(hers); hero.traverse(o => { if (o.isMesh) her.meshes.push(o); });

  // The still room is drawn once and kept (plate.js, 30 to 60 MB). Not on a device that turned out not to keep it, until the room's programs change; and not for a day where the memory seems to have run out.
  const plateMark = globalThis.MUSE_FILES?.['programs.glb'] ?? '1', memory = memoryWatch('muse.plate', plateMark), noPlate = !still && !movie && memory.no;
  // On iPhone and iPad the kept drawing (plate.js, MRT) drops textured faces to black
  // (walls and floor go black while the furniture stays lit), so draw every frame there.
  const ios = /iPhone|iPad|iPod/.test(globalThis.navigator?.userAgent ?? '') || (globalThis.navigator?.platform === 'MacIntel' && globalThis.navigator?.maxTouchPoints > 1);
  const plate = params.get('plate') === '0' || noPlate || ios ? null : createPlate(T, { renderer, scene, camera, room, lights, peep }); if (plate && (bare || params.has('trust'))) plate.tested = 2;      // trust: for tools that leave the drawing out

  // ---------------------------------------------------------------- things in the room that open something
  const nodes = re => { const out = []; room.traverse(o => { if (re.test(o.name) && !re.test(o.parent?.name ?? '')) out.push(o); }); return out; };
  const DEVICES = { laptop: /^(laptop|pc_mouse|pc_pad)/, github: /^dev_bottle/, news: /^dev_paper/, routine: /^dev_clock(?!_hour|_minute)/, todo: /^dev_board/, updates: /^dev_crate(?!_new)/, weather: /^room_window/ };
  const devices = Object.entries(DEVICES).map(([name, re]) => [name, nodes(re)]).filter(([, n]) => n.length), device = Object.fromEntries(devices), screen = nodes(/^pc_screen/)[0], slips = nodes(/^dev_slip_/), hands = [nodes(/^dev_clock_hour/)[0], nodes(/^dev_clock_minute/)[0]], fresh = nodes(/^dev_crate_new/)[0];
  function showWaiting() {
    const w = ui?.waiting; if (!w) return;
    for (const n of device.github ?? []) n.visible = (w.github ?? 1) > 0;
    if (fresh) fresh.visible = (w.updates ?? 1) > 0;
    slips.sort((a, b) => a.name.localeCompare(b.name)).forEach((n, i) => { n.visible = i < (w.todo ?? 5); }); stillDirty = true;
  }
  const screenPoint = o => { const p = new T.Box3().setFromObject(o).getCenter(V()); return view.locate(p); };
  let laptopOpen = 0, openedAt = 0;
  view = createView(T, {
    camera, dom: canvas, room, life, devices, peep,
    on: {
      tap(hit, at) {
        if (hit.kind === 'muse') { life.ask('touch', { part: hit.part }); return; }
        if (hit.kind === 'creature') { life.friends?.tap?.(hit.name); return; }
        const paper = post?.at(at, p => view.locate(p)); if (paper) { post.touch(paper, at); return; }
        if (hit.kind === 'device') {
          if (hit.name === 'laptop') { if (fx.screen?.()?.mode === 'code') { fx.screen('hold'); life.desk = null; } view.laptop(layout.devices?.laptop ?? screen); laptopOpen = 1; ratio.now(); return; }
          if (hit.name === 'letter') { post?.touch(hit.node, at); return; }
          if (hit.name === 'weather') { ui?.weather?.(); return; }
          ui?.open?.(hit.name, { from: at }); return;
        }
        ui?.tap?.();
      },
      stroke(part, k, point) { if (k) life.ask('stroke', { part }); else life.react.look(() => point, 1.2); },
      touching() { ui?.touching?.(); }, drag() { ui?.touching?.(); },
      change(mode, who) { life.watched = mode === 'follow' && who === 'Muse'; ui?.view?.(mode, who); },
    },
  });
  const roomApi = {
    frame: f => view.frame(f),
    act(name) { ({ call: life.call, meal: () => life.meal(), bubbles: () => { fx.bubbles?.(); life.react.look(() => hero.position.clone().add(V(0.5, 1.8, 0.5)), 3); }, startle: life.startle, camera: () => view.toggle() })[name]?.(); },
    mood(what) { if (what === 'heard') life.react.look(life.kit.eyeOfViewer, 3); },
    away(on) { if (her.away === !!on) return; her.away = !!on; her.time = 0; her.wait = on ? 0 : 0.18; covered = false; stay.covered = her.away; redraw ||= !bare; },
    leaveLaptop() { laptopOpen = 0; view.laptop(null); if (fx.screen && !life.desk) { life.desk = fx; if (life.action === 'work') fx.screen('code'); else fx.screen('idle'); } },
    locate(name) { if (name === 'muse' || !name) return view.locate(headSeen ?? life.body.headPoint(0, 1.0, 0)); const n = device[name]?.[0]; return n ? screenPoint(n) : null; },
    hear: text => link.hear(text), link: null, life, view,
  };
  const seek = (url, o) => fetch(/^https:/.test(url) ? url : (at ?? '') + url, o);      // muse-place.json lies with the other files
  const link = createLink({ ...(at && { statusFile: at + 'muse-status.json' }), life, say: (t, s) => life.speak(t, s), notice: k => ui?.notice?.(k) }); roomApi.link = link; life.link = link;
  if (!quietUI) {
    const panels = await import('./panels/panels.js').catch(e => (console.warn(e), import('./plain_ui.js')));
    ui = panels.createPanels({ root: document.querySelector('#muse-room') ?? document.body, store: link.store, room: roomApi, ...(at && { base: at + 'src/panels/', say: { styles: false }, fetchWeather: () => weather(seek) }) });
    ui.on?.('change', () => { showWaiting(); hourShown = -9; });
    for (const t of early.splice(0)) ui.say?.(t);
  }

  // ---------------------------------------------------------------- letters: what is unread lies in the room
  if (ui?.letters && !movie) { post = createPost({ life, ui, scene, room, fx }); devices.push(['letter', post.nodes]); roomApi.post = post; }

  // ---------------------------------------------------------------- how sharp: more pixels when the picture is close and quiet, fewer when the phone gets slow
  let stillDirty = true, slow = 0, calm = 0, covered = false, under = false, across = false, owed = 0;      // across: the sheet reaches from edge to edge. On a wide screen the room shows beside it, down to the ground, so all of it is drawn
  // Muse's fur: up to 28 thin layers and a soft edge; a device that draws slowly gets fewer layers, then no edge, taking turns with a coarser picture
  /** Muse and the creatures have a ball around them, wide enough for every pose: outside the picture (and outside a lamp's reach) they are not drawn. */
  const HER = 0.85, chest = new T.Vector3(), back = new T.Matrix4();
  function bounds(root, at, r) {
    root.updateWorldMatrix(true, true); const ball = new T.Sphere(root.localToWorld(at.clone()), r * root.getWorldScale(new T.Vector3()).x);
    root.traverse(o => { if (o.isSkinnedMesh && o.name !== 'creature_sign_view') { o.boundingSphere = ball.clone().applyMatrix4(o.matrixWorld.clone().invert()); o.frustumCulled = true; } });
  }
  /** Her clips carry her away from where she stands (steps, sofa, bed): her ball goes with her chest. */
  function ballWithHer() {
    const bone = life.body.bones.chest; if (!bone) return; chest.setFromMatrixPosition(bone.matrixWorld);
    life.body.root.traverse(o => { if (o.isSkinnedMesh && o.boundingSphere) o.boundingSphere.center.copy(chest).applyMatrix4(back.copy(o.matrixWorld).invert()); });
  }
  let hair = null; const COAT = [[28, true], [13, true], [12, false], [9, false]], coat = {
    level: 0, now: 28,
    /** at once, or (while someone looks) a layer at a time, so that the change is not seen */
    dress(slowly = false) { if (!hair) return; const [layers, edge] = COAT[coat.level]; if (!slowly) coat.now = layers; else if (coat.now !== layers) coat.now += Math.sign(layers - coat.now); hair.settings.layers = coat.now; hair.rim.visible = edge || coat.now > layers; },
    hair: () => hair,
  };
  // Every step is a little lighter than the one before: the fur's layers, then fewer pixels, taking turns. A quick device stays on the first one for ever.
  const RUNGS = [[1, 0], [1, 1], [0.86, 1], [0.86, 2], [0.74, 2], [0.74, 3], [0.64, 3], [0.55, 3]], KEPT = 'muse.pace', shape = () => `${innerWidth}x${innerHeight}@${devicePixelRatio}`;
  const ratio = {
    value: 0, rung: 0, sharp: 1, capped: false, every: 1, tried: [], calls: 0, get pace() { return slow; }, get power() { return RUNGS[ratio.rung][0]; },
    set(r) { r = Math.round(r * 20) / 20; if (Math.abs(r - ratio.value) < 0.04) return; ratio.value = r; redraw = true; },      // fitCanvas does it
    slim: 1, base: () => (bare ? Math.min(devicePixelRatio, 1) * ratio.slim : Math.min(devicePixelRatio, 2) * ratio.power),
    /** The extra sharpness of a still close picture, only where there is time for it. */
    now() { ratio.set(bare || ratio.rung || !ratio.sharp ? ratio.base() : Math.max(ratio.base(), Math.min(2.5, Math.max(devicePixelRatio, 2)))); },
    go(rung, slowly) { ratio.rung = T.MathUtils.clamp(rung, 0, RUNGS.length - 1); coat.level = RUNGS[ratio.rung][1]; coat.dress(slowly); ratio.set(ratio.base()); if (fx.settings?.wear) fx.settings.wear.strength = ratio.rung === RUNGS.length - 1 ? 0 : ratio.wear ??= fx.settings.wear.strength; },
    keep() { try { localStorage.setItem(KEPT, JSON.stringify({ v: 2, mark: plateMark, shape: shape(), rung: ratio.rung, every: ratio.every, capped: ratio.capped })); } catch { /* not kept, then found again */ } },
    recall() { try { const k = JSON.parse(localStorage.getItem(KEPT)); if (k?.v === 2 && k.shape === shape() && k.mark === plateMark) { Object.assign(ratio, { every: k.every, capped: k.capped, known: true }); return k.rung; } } catch { /* the first visit */ } return 0; },
    good: 0, ups: 2, bad: 0, calm: 0, tries: 2,
    /** Held at an even 30, though every picture is finished in time for 60? Then 60 is tried. */
    raise(gap) { ratio.calm = gap < 0.0195 ? ratio.calm + gap : Math.max(0, ratio.calm - 1); if (ratio.calm > 6 && ratio.tries && watch.age > 5) { ratio.calm = 0; ratio.tries--; ratio.every = 1; ratio.capped = false; slow = 0.0167; ratio.bad = 0; } },
    update(dt) {
      if (still || movie || bare || !loaded.first) return;
      if (coat.now !== COAT[coat.level][0] && tick % 3 === 0) coat.dress(true);
      if (view.held) { calm = 0; return; }              // nothing changes under the fingers
      slow = T.MathUtils.lerp(slow, Math.min(dt, 0.12), 0.04); calm = view.moving < 0.03 ? calm + dt : 0;
      if (view.mode === 'laptop') ratio.now(); else if (calm > 0.45 && view.near > 0.5) ratio.now(); else if (view.near < 0.4) ratio.set(ratio.base());
      if (watch.age < 4) return;
      const most = ratio.every === 2 || ratio.capped ? 0.0385 : 0.0215;      // 26 or 46 pictures a second: below that it is lightened, though never in haste
      ratio.bad = slow > most ? ratio.bad + dt : 0; ratio.good = slow < most * 0.86 ? ratio.good + dt : 0;
      if (ratio.bad > (slow > 0.045 ? 0.6 : 1.6)) { ratio.bad = 0; if (ratio.value > ratio.base() + 0.1) { ratio.sharp = 0; ratio.set(ratio.base()); } else if (ratio.rung < 4 || (ratio.rung < RUNGS.length - 1 && ratio.every === 2)) ratio.go(ratio.rung + 1, true); else if (ratio.every === 1 && !ratio.capped) { ratio.every = 2; ratio.keep(); } slow = most * 0.9; if (ratio.good === 0 && ratio.climbed && watch.age - ratio.climbed < 30) ratio.ups = 0; }
      else if (ratio.rung && ratio.ups && ratio.good > 25) { ratio.good = 0; ratio.ups--; ratio.climbed = watch.age; ratio.go(ratio.rung - 1, true); }      // the heavy moment is over: one step back up
    },
  };
  /** How quickly does this very device draw the finished room? Tried out behind the cover, so that nothing has to be changed while someone looks. */
  async function tryOut() {
    const beat = () => new Promise(r => { const t = setTimeout(() => r(performance.now()), 160); requestAnimationFrame(() => { clearTimeout(t); r(performance.now()); }); });
    let own = 0; const pace = async (n = 9) => { const g = [], js = []; let a = await beat(); const from = performance.now(); for (let i = 0; i < n + 2; i++) { const c = performance.now(); frame(1 / 60); js.push(performance.now() - c); const b = await beat(); if (i > 2) g.push(b - a); a = b; if (b - from > 500 && g.length) break; } g.sort((x, y) => x - y); js.sort((x, y) => x - y); own = js[js.length >> 1]; const ms = g[Math.floor(g.length * 0.6)]; ratio.tried.push([ratio.rung, Math.round(ms * 10) / 10]); return ms; };
    const end = performance.now() + 1500, left = () => performance.now() < end; let ms = await pace(ratio.known ? 4 : 7);
    if (document.hidden || ms < 20) { ratio.every = 1; ratio.capped = false; return; }
    if (ratio.every === 2 || ratio.capped) { while (ms > 36 && ratio.rung < RUNGS.length - 1 && left()) { ratio.go(ratio.rung + 1); ms = await pace(); } return; }      // found out on an earlier visit
    if (own > ms * 0.55) { ratio.capped = true; ratio.every = ms < 31 ? 2 : 1; return; }      // the reckoning is what takes the time, not the drawing: a coarser picture would gain nothing
    if (ms > 70) { ratio.go(3); ratio.every = 2; return; }      // so slow that trying would take longer than it brings: the ladder goes on finding out later
    const from = ratio.rung; ratio.go(RUNGS.length - 1); const least = await pace(5);
    if ((least > 28 && least < 36.5 && ms < 37) || least > ms * 0.86) { ratio.capped = true; ratio.every = ms > 24 && ms < 31 ? 2 : 1; ratio.go(from); return; }      // held at 30 whatever is drawn (a phone that saves its battery): then it may as well be beautiful
    ratio.go(from); while (ms > 20 && ratio.rung < 4 && left()) { ratio.go(ratio.rung + 1); ms = await pace(); }
    if (ms > 20) { // an even 30 looks calmer than an uneven 40
      ratio.every = 2; ratio.go(from); ms = await pace(); while (ms > 29 && ratio.rung < RUNGS.length - 1 && left()) { ratio.go(ratio.rung + 1); ms = await pace(); }
    }
  }
  Object.assign(stage.style, { webkitUserSelect: 'none', userSelect: 'none', webkitTouchCallout: 'none' });      // no copy menu over the room after a long press
  // ---- The canvas is empty from the moment its size changes, or something small is drawn on it, until the whole picture is drawn. A browser shows whatever is there after each turn.
  // So nobody but frame() touches it: sizes and rehearsals are only asked for, and are done right before the whole picture, in the same go.
  const asked = { w: 0, h: 0 }, onCanvas = { w: 0, h: 0, ratio: 0 }, corner = [];
  function resize() { const w = stage.clientWidth || innerWidth, h = stage.clientHeight || innerHeight; if (!w || !h || (w === asked.w && h === asked.h)) return; Object.assign(asked, { w, h }); view.resize(w, h); under = false; redraw = true; }
  function fitCanvas() {
    const { w, h } = asked, r = ratio.value; if (!w || (w === onCanvas.w && h === onCanvas.h && r === onCanvas.ratio)) return;
    watch.did('細かさの切りかえ', () => { renderer.setDrawingBufferSize(w, h, r); });      // both at once: every change of the size makes the canvas anew
     Object.assign(onCanvas, { w, h, ratio: r });
  }
  /** A small drawing in the corner, with the next whole picture. Resolves when it has been done. */
  const inCorner = (job, calm = false) => new Promise(done => { corner.push(() => { try { job(); } finally { done(); } }); if (!calm) redraw = true; if (!looping) frame(0); });      // calm: with the next picture that comes anyway
  let redraw = false, looping = false;
  if (still || movie) ratio.set(+(params.get('dpr') ?? 1)); else ratio.go(bare ? RUNGS.length - 1 : params.has('hair') ? 0 : ratio.recall()); if (params.has('hair')) coat.level = Math.min(3, +params.get('hair')); resize(); addEventListener('resize', resize); view.jump(); if (stay.was) { life.update(0.01); if (stay.was.view) view.recall(stay.was.view); }      // she is at her place first

  life.camera = { get position() { return camera.position; }, get target() { return view.now.at; } };
  const heroMeshes = [], moves = o => o.traverse(m => { if (m.isMesh && m.castShadow) heroMeshes.push(m); }); moves(hero);
  let tick = 0, hourShown = -9, skyWord = null, headSeen = null;
  const dark = new T.WebGLRenderTarget(4, 4), blind = new T.OrthographicCamera(-0.01, 0.01, 0.01, -0.01, 0.1, 0.2); blind.position.set(0, 90, 0); blind.lookAt(0, 200, 0); blind.updateMatrixWorld(true); blind.layers.enable(1);      // looks at nothing: only the shadows are drawn
  const herShadows = her.meshes.filter(o => o.castShadow);
  function withdraw(dt) {
    her.time += dt; if (her.wait > 0) her.wait -= dt; const was = her.k; if (her.wait <= 0 || her.away) her.k = T.MathUtils.clamp(her.k + (her.away ? dt / 0.3 : -dt / 0.6), 0, 1);
    if (was !== her.k) { her.own.value = her.k * her.k * (3 - 2 * her.k); hero.visible = her.k < 1; if ((was > 0.5) !== (her.k > 0.5)) for (const o of herShadows) o.castShadow = her.k <= 0.5; }
    covered = her.away && her.time > 0.7 && view.mode !== 'laptop' && view.under > 0.3 && view.settled;      // the sheet lies still over the lower part of the room
    if (covered && !under) across = (ui?.el?.querySelector('.surface')?.offsetWidth ?? 0) >= (stage.clientWidth || innerWidth) - 2; under = covered;
  }
  /** Only the part of the room above the sheet: the same picture, cut out of the whole one. What lies outside is not even looked at. */
  function strip() {
    const { w, h } = onCanvas, high = Math.min(h, Math.ceil(h * (1 - view.under)) + 48);
    camera.setViewOffset(w, h, 0, 0, w, high); renderer.setViewport(0, h - high, w, high); renderer.setScissor(0, h - high, w, high); renderer.setScissorTest(true);
    renderer.render(scene, camera);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, w, h); camera.clearViewOffset();
  }
  function frame(dt) {
    const all = dt + owed; owed = 0; if (!covered) ratio.update(dt);                                  // before drawing: a canvas that changes its size is empty until the next picture
    life.update(dt); for (let left = all, step = bare ? 0.1 : all; ; left -= step) { const d = Math.min(left, step); post?.update(d); view.update(d); if (left <= step) break; } fx.update(all, view.time); withdraw(all);
    const d = now(), h = d.getHours() + d.getMinutes() / 60;
    if (Math.abs(h - hourShown) > 0.03) { hourShown = h; lights.day(h); if (!still && !movie) stage.style.backgroundColor = document.body.style.backgroundColor = '#' + scene.background.getHexString(); const word = skyWord ?? ui?.sky?.text ?? null; life.weather = word; fx.sky?.(word ?? '晴れ', h); if (hands[0]) hands[0].rotation.x = -(h / 12) * Math.PI * 2; if (hands[1]) hands[1].rotation.x = -(h % 1) * Math.PI * 2; }
    if (laptopOpen === 1 && view.laptopness > 0.9 && view.moving < 0.5) { laptopOpen = 2; openedAt = performance.now(); const c = view.locate(view.now.at); ui?.home?.({ from: c }); if (!ui?.home) setTimeout(roomApi.leaveLaptop, 1500); }
    if (!(bare && loaded.first) && lights.fit(view.now.at, view.now.size, view.held)) stillDirty = true;
    const p = view.mode === 'follow' && view.who !== 'Muse' ? view.now.at : hero.position; lights.with(p);
    fitCanvas(); const small = corner.shift(); if (small) small(); plate?.aim();
    if (stillDirty) watch.did('影の描き直し', () => { // the furniture's shadows: drawn alone, once
      stillDirty = false; for (const o of solid) o.castShadow = true; for (const o of heroMeshes) o.castShadow = false;
      const others = scene.children.filter(o => o !== room && !o.isLight && o.visible), loose = []; room.traverseVisible(o => { if (o.frustumCulled === false && !o.castShadow && (o.isMesh || o.isPoints || o.isSprite)) loose.push(o); });
      for (const o of others) o.visible = false; for (const o of loose) o.visible = false;
      lights.still.shadow.needsUpdate = true; renderer.setRenderTarget(dark); renderer.render(scene, blind); renderer.setRenderTarget(null);
      for (const o of others) o.visible = true; for (const o of loose) o.visible = true;
      plate?.stale(); plate?.aim();
      for (const o of solid) o.castShadow = false; for (const o of heroMeshes) o.castShadow = true; if (her.k > 0.5) for (const o of herShadows) o.castShadow = false;
    });
    shade.update({ agents: life.friends?._world?.agents, letters: post?.flat?.(), her: 1 - her.own.value });
    plate?.draw();
    lights.live.shadow.needsUpdate = tick++ % 2 === 0 || dt === 0 || movie;
    ballWithHer(); if (covered && across) strip(); else renderer.render(scene, camera); redraw = false; if (bare) headSeen = life.body.headPoint(0, 1.0, 0).clone();
    watch.did('続きの保存', () => stay.tick(dt));
  }
  // ---------------------------------------------------------------- getting ready behind the cover, and what follows
  const parts = root => { const l = []; root.traverse(o => { if ((o.isMesh || o.isPoints || o.isSprite) && !plate?.has(o)) l.push(o); }); return l; }, onlyThese = l => ({ traverse: f => l.forEach(f), traverseVisible() {} });
  /** Asks for the programs of these things. The browser works at them beside us; nobody waits here. */
  const ask = list => { try { renderer.compile(onlyThese(list), camera, scene); } catch (e) { console.warn('描く準備', e); } };
  const AWAY = 9, limitless = [];      // a layer of its own for the rehearsal
  /** Draws these things once, in a corner of a few pixels, whether they can be seen or not, shadows too. Only a first drawing makes the phone finish its programs and take in the points and pictures: afterwards nothing stops when one of them appears. */
  function rehearse(list, furniture = false) {
    const open = [], loose = [];
    for (const o of list) { for (let q = o; q && q !== scene; q = q.parent) if (!q.visible) { q.visible = true; open.push(q); } o.layers.enable(AWAY); if (o.frustumCulled) { o.frustumCulled = false; loose.push(o); } }
    const mask = camera.layers.mask, size = renderer.getSize(new T.Vector2()); camera.layers.set(AWAY); scene.traverse(o => { if (o.isLight && !o.layers.isEnabled(AWAY)) { o.layers.enable(AWAY); limitless.push(o); } });
    renderer.setViewport(0, 0, 6, 6); renderer.setScissor(0, 0, 6, 6); renderer.setScissorTest(true); if (furniture) { lights.still.shadow.needsUpdate = true; stillDirty = true; } lights.live.shadow.needsUpdate = true;
    try { renderer.render(scene, camera); } catch (e) { console.warn('描く練習', e); }
    renderer.setScissorTest(false); renderer.setViewport(0, 0, size.x, size.y); camera.layers.mask = mask;
    for (const o of list) o.layers.disable(AWAY); for (const o of open) o.visible = false; for (const o of loose) o.frustumCulled = true; tick = 0;
  }
  /** Until the drawing part has done all it was given. */
  const settled = most => new Promise(ok => {
    const gl = renderer.getContext(), end = performance.now() + most, s = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (!s) return ok();
    const look = () => { const r = gl.clientWaitSync(s, 0, 0); if (r === gl.TIMEOUT_EXPIRED && performance.now() < end) setTimeout(look, 8); else { gl.deleteSync(s); ok(); } }; look();
  });
  /** What is dear about a first drawing is its kind: program, layout of the points, way of blending, and a large picture that has to be sent. Of those that are out of sight, the first of every kind
   *  is drawn before the cover goes. The others cost next to nothing each, and follow a few thousandths of a second at a time with the pictures after it. */
  function kindOf(o) {
    const P = renderer.properties, l = []; let sent = 0;
    for (const m of [o.material].flat()) { l.push(P.get(m).currentProgram?.id ?? m.uuid, m.side, m.transparent, m.depthWrite, m.blending, m.alphaTest > 0); for (const v of Object.values(m)) if (v?.isTexture && v.image && !P.get(v).__webglTexture) sent += (v.image.width ?? 0) * (v.image.height ?? 0); }
    for (const [n, a] of Object.entries(o.geometry.attributes)) l.push(n, a.itemSize, a.normalized, (a.array ?? a.data?.array)?.constructor.name); l.push(!!o.geometry.index, o.isInstancedMesh, o.isSkinnedMesh, !!o.geometry.morphAttributes.position, o.isPoints, o.castShadow); return sent > 3e4 ? null : l.join();
  }
  /** What is owed: a little with every picture. */
  async function pay() { while (owing.length) await inCorner(() => watch.did('描く準備', () => { const end = performance.now() + 3.5; do rehearse(owing.splice(0, 3)); while (owing.length && performance.now() < end); }), true); }
  const until = (ms, p) => Promise.race([p, new Promise(r => setTimeout(r, ms, 'late'))]), pause = () => new Promise(r => setTimeout(r, 0));
  /** Later on, a small piece of work at a time: right after a picture, while nobody moves the view and Muse stands still, or after two seconds at the latest. */
  const quietly = async () => { if (still || movie) return; if (bare) return void await new Promise(r => setTimeout(r, 200)); const end = performance.now() + 2000, at = hero.position.clone(); for (let n = 0; n < 3 || performance.now() < end; n++) { await new Promise(r => (document.hidden ? setTimeout(r, 200) : requestAnimationFrame(() => setTimeout(r, 0)))); const moved = at.distanceToSquared(hero.position) > 1e-7; at.copy(hero.position); if (n > 1 && !moved && view.moving < 0.02 && !view.held && !covered) return; } };
  async function warm(list) {
    if (bare) return;
    const maps = new Set(), seen = new Set(), had = renderer.info.programs.length; for (const o of list) for (const m of [o.material].flat()) if (!seen.has(m)) { seen.add(m); for (const v of Object.values(m)) if (v?.isTexture && v.image) maps.add(v); }
    for (const t of maps) { await quietly(); watch.did('絵を画面へ送る', () => renderer.initTexture(t)); }
    await quietly(); watch.did('描く準備', () => ask(list)); if (renderer.info.programs.length > had) await until(4000, renderer.compileAsync(onlyThese(list), camera, scene).catch(() => {}));
    await quietly(); await inCorner(() => watch.did('描く準備', () => rehearse(list)));
  }
  /** Her other motions, her fur, the creatures: what still has to be there before the room is shown. */
  async function motions() { const g = await soon.moves; life.body.addClips(g); life.ready = true; mark('motions'); }
  async function dressed() {
    const g = await soon.fur, f = life.body.addFur(g); if (!f) return;
    if (f.geometry.attributes._fur) { const { createFur } = await import('./muse_fur.js'), hairs = await soon.hairs; hair = createFur(T, f, { smooth: renderer.getContextAttributes().antialias, hairs }); for (const m of hair.materials) m.defines = { ...m.defines, SHADE_FAST: 1 }; coat.dress(); }
    bounds(hero, new T.Vector3(0, 0.45, 0), HER); fx.light(f); hers(f); ask(parts(f)); mark('fur');
  }
  // One of everything that comes and goes (signs over their heads, letters, food in the paw) stays out of sight, so that the next one finds its programs ready.
  const shone = o => { fx.light(o); peep.add(o, 'cast'); }, spares = new T.Group(); spares.name = 'spares'; spares.visible = false; scene.add(spares);
  const spare = o => { if (!o) return []; const g = o.group ?? o; spares.add(g); painted(g); shone(g); const l = parts(g); for (const m of l) m.raycast = () => {}; return l; };
  let late = false, owing = [], paid = null;
  async function cast() {
    const [more, list, ways] = await Promise.all([soon.code, soon.cast, soon.ways]); if (!more?.createCreatures) return []; if (late) await quietly();
    for (const { gltf } of list) likeCreatures(T, gltf.scene);
    const nav = ways && more.openRoom && params.get('ways') !== '0' ? more.openRoom(ways, files.size('room_all.glb')) : null; if (!nav) console.warn('歩ける所を、ここで計算します');
    const friends = more.createCreatures(T, scene, list, { hero, room, layout, random: rnd, nav: nav ?? undefined, arrive: late && !(still || movie) }), all = friends.all ?? Object.values(friends.actors);
    if (friends.mail) friends.onMake = o => { painted(o); shone(o); };
    for (const o of all) o.traverse(ball);
    for (const o of all) shone(o);
    for (const a of friends._world?.agents ?? []) { const b = a.body.box, lo = new T.Vector3(...b.min), hi = new T.Vector3(...b.max); bounds(a.body.holder, lo.clone().add(hi).multiplyScalar(0.5), lo.distanceTo(hi) * (a.kind === 'garden_eel' ? 1.25 : 0.95) + 0.03); }
    for (const o of all) moves(o);
    if (late) for (const o of [...all, spares]) await warm(parts(o));
    life.friends = friends; Object.assign(life.actors, friends.actors); mark('creatures'); return all;
  }
  /** Those whom nobody sees at first: the signs over the creatures' heads and the gull who brings letters. One after the other, as soon as the room is there. */
  async function strangers() {
    const f = life.friends; if (!f) return; const signs = f._world?.signs?.mesh, l = [];
    if (signs) for (const n of ['heart', 'star', 'note', 'notes', 'drop', 'anger', 'bang', 'what', 'zzz', 'puff', 'bubble', 'pearl']) { await quietly(); try { l.push(...watch.did('小物の組み立て', () => spare(signs(n)))); } catch { /* another version has other signs */ } }
    if (l.length) await warm(l);
    if (!f.mail?.prepare) return; const [more, shape] = await Promise.all([soon.code, files.raw('gull.bin').catch(() => null)]); if (shape) more.keepGull?.(shape); await quietly();
    const bird = watch.did('カモメの組み立て', () => f.mail.prepare()); if (bird) { moves(bird); await warm(parts(bird)); }
  }
  /** Food, plate, book and the other things in her paws: when nothing else is going on. */
  async function later() {
    await paid; await strangers().catch(e => console.warn('カモメ', e)); globalThis.MUSE_GET?.save?.();
    const { props } = models, near = life.mind.menu(), first = [...near, 'plate', 'spoon', 'fork', 'book'], rest = props.names.filter(id => !first.includes(id));
    const sample = id => (id === 'book' ? props.book() : /^(spoon|fork)$/.test(id) ? props.tool(id) : /bite|skewer|lick|spoon|fork|drink/.test(props.data[id]?.how) ? props.food(id) : props.thing(id));
    const thing = async id => { await quietly(); await watch.during('小物を読む', props.load(id)); await quietly(); const o = watch.did('小物の組み立て', () => spare(sample(id))); await warm(o); };
    for (const id of first) await thing(id).catch(e => console.warn(id, e)); mark('first things');
    for (const id of rest) await thing(id).catch(e => console.warn(id, e)); mark('other things');
    await waiting; loaded.all = Math.round(performance.now()); window.__alldone = true; globalThis.MUSE_GET?.tidy?.();
  }

  bounds(hero, new T.Vector3(0, 0.45, 0), HER);
  mark('view'); lights.day(12);
  Object.assign(window, { MUSE: { place: () => place(seek), life, view, fx, ui, link, stay, scene, camera, renderer, bare, frame, ballWithHer, lights, ratio, coat, shade, plate, T, layout, peep, room: roomApi, device, rig: models.rig, loaded, watch, early: headstart, setSky: w => { skyWord = w; hourShown = -9; }, setClock: iso => { shift = Date.parse(iso) - Date.now(); hourShown = -9; } } });
  const seenNow = () => { const l = []; scene.traverseVisible(o => { if ((o.isMesh || o.isPoints || o.isSprite) && !plate?.has(o)) l.push(o); }); return l; };
  if (!bare) ask(parts(scene)); const kept = plate?.prepare(); progress(); mark('asked');                                   // the room's programs are being made while the others arrive
  let waiting = Promise.all([motions(), dressed(), cast().catch(e => console.warn('生き物', e))].map(p => p.catch(e => console.warn(e))));
  if (await until(still || movie ? 60000 : 9000, waiting) === 'late') late = true;      // a very slow line: the room opens without those who are still on their way
  life.friends && post && [...post.prepare()].forEach(spare); const everything = bare ? seenNow() : parts(scene); ask(everything); progress(); await until(bare ? 120000 : 12000, Promise.all([kept, renderer.compileAsync(onlyThese(everything), camera, scene).catch(() => {})])); mark('shaders'); progress();
  stage.append(canvas);      // under the cover
  if (bare) { frame(0); await settled(60000); mark('first picture'); }      // nothing is rehearsed: that would be several more pictures
  else if (!still && !movie) {
    frame(0); await pause();      // what stands in the picture; then all that is hidden or outside of it, and one of each kind that throws a shadow
    const eye = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), drawnNow = new Set(), kinds = new Map();
    scene.traverseVisible(o => { if ((o.isMesh || o.isPoints || o.isSprite) && (o.frustumCulled === false || o.isSprite || eye.intersectsObject(o))) drawnNow.add(o); });
    for (const o of everything) if (o.isMesh && (o.castShadow || solid.includes(o))) { const m = [o.material].flat()[0], k = [o.isSkinnedMesh, o.isInstancedMesh, !!o.morphTargetInfluences && Object.keys(o.geometry.morphAttributes).join(), o.geometry.morphAttributes.position?.length, m.side, m.alphaTest > 0, !!m.alphaMap].join('|'); if (!kinds.has(k)) kinds.set(k, o); }
    const had = new Set([...drawnNow].map(kindOf)), first = [...kinds.values()]; for (const o of everything) if (!drawnNow.has(o)) { const k = kindOf(o); if (k === null || !had.has(k)) { had.add(k); first.push(o); } else owing.push(o); }
    const now1 = [...new Set(first)]; owing = owing.filter(o => !now1.includes(o)); loaded.kinds = [now1.length, owing.length];
    if (ratio.known) { owing = [...now1, ...owing]; stillDirty = true; await settled(1500); mark('rehearsal'); progress(); }      // someone who has been here before sees the last picture, and wants it to move: the rest is drawn while that one fades
    else { for (let i = 0; i < now1.length; i += 90) { rehearse(now1.slice(i, i + 90), i === 0); await pause(); } await settled(Math.max(1500, 7500 - performance.now())); mark('rehearsal'); progress(); frame(0); await tryOut(); } mark('tried'); ratio.keep(); if (plate && !plate.on) memory.never(); headstart?.tidy();
  }
  if ((still || movie) && !params.has('quick')) { fx.update(0, 0); await later(); }
  let drawn = performance.now(), seen = drawn;
  if (!movie && !still) stay.watch({ life, view, canvas, hour: () => { const d = now(); return d.getHours() + d.getMinutes() / 60; }, draw: () => frame(0), wake: () => { drawn = performance.now(); slow = ratio.every === 2 ? 0.033 : 0.017; } });
  if (!bare) frame(0); if (!movie && !still && !params.has('trust')) await until(700, stay.first?.()); mark('frame'); loaded.first = Math.round(performance.now()); window.__ready = true;
  if (movie || still) { window.advance = dt => { frame(dt); return { time: life.time, action: life.action, position: hero.position.toArray() }; }; return; }
  if (plate?.on) memory.begin(canvas, () => plate.renew());
  watch.begin(); drawn = seen = performance.now();
  stay.busy = p => watch.during('続きの絵を写す', p).catch(() => {});
  stay.renew = () => { whiteByDefault(renderer.getContext()); if (plate?.on && memory.taken) { memory.pause(); plate.switch(false); } plate?.renew(); fx.renew?.(); lights.sheen(); stillDirty = true; hourShown = -9; if (hair) coat.dress(); frame(0); };       // everything that had been drawn once and kept in the drawing part
  /** Without a graphics part: life goes on ten times a second, but a new picture is drawn only when something has to be seen (the view, the size), or after a while, and none behind an open sheet. Between two pictures the machine always gets time for the page. */
  let busy = false, took = 2000, heavy = 0, shown = performance.now();
  const wanted = () => redraw || view.held || view.goal.at.distanceTo(view.now.at) > view.now.size * 0.04 || Math.abs(Math.log(view.goal.size / view.now.size)) > 0.03 || Math.abs(view.goal.yaw - view.now.yaw) + Math.abs(view.goal.pitch - view.now.pitch) > 0.04;
  const rarely = t => {
    if (t - drawn < 95) return; const dt = Math.min(0.1, (t - drawn) / 1000); drawn = t; view.update(0); if (busy || t - shown < (her.away && !redraw ? Infinity : wanted() ? Math.min(10000, took * 1.5) : Math.max(12000, took * 10))) { life.update(dt); owed += dt; return; }
    busy = true; const a = performance.now(); frame(dt); settled(60000).then(() => { shown = performance.now(); took = Math.round(shown - a); ratio.tried.push([ratio.rung, took]); if (ratio.tried.length > 40) ratio.tried.shift(); busy = false;
      if (took < 6000) heavy = 0; else if (++heavy > 1 && ratio.slim > 0.6) { heavy = 0; ratio.slim -= 0.25; ratio.set(ratio.base()); }      // a very slow machine: fewer pixels
    });
  };
  const loop = t => {
    if (document.hidden || stay.lost || MUSE.paused) { drawn = t; watch.skip(); return; } if (bare) return rarely(t);
    watch.beat(t); if (ratio.every === 2) { ratio.raise((t - seen) / 1000); seen = t; if (t - drawn < 25 && !redraw) return; }  const dt = Math.min(0.1, (t - drawn) / 1000); drawn = t;
    const rest = covered ? owed + dt < 0.048 : laptopOpen === 2 && (t - openedAt > 1600 || (tick % 4 && dt < 0.09));      // under a sheet 20 pictures a second are plenty; behind the laptop's open screen nothing of the room is seen at all
    const a = performance.now(); if (!rest || redraw) { frame(dt); watch.drew(performance.now() - a); } else { life.update(dt); if (covered) owed += dt; else tick++; }
  };
  const steady = t => { requestAnimationFrame(steady); try { loop(t); } catch (e) { if (!steady.told) console.error(e); steady.told = true; if (onCanvas.w) { fitCanvas(); renderer.render(scene, camera); } } };      // one bad moment must not stop the room
  looping = true; requestAnimationFrame(steady);
  window.__alldone = false; paid = pay(); setTimeout(later, 1500);
}
