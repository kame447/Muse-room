import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { setupAutoHideUI } from './ui.js';
import { createLife } from './life.js';

// GLTFLoader removes dots from node names. Match the part before its numeric suffix.
function roomCutaway(room) {
  const walls = [], furniture = [];
  room.traverse(node => {
    if (/^wall_left/.test(node.name)) walls.push([node,'x']);
    if (/^(wall_back|room_window)/.test(node.name)) walls.push([node,'z']);
    if (/^wall_decor/.test(node.name)) {
      for (const item of node.children) {
        const p = new T.Box3().setFromObject(item).getCenter(new T.Vector3());
        walls.push([item, Math.abs(p.x+5) < Math.abs(p.z+4.5) ? 'x' : 'z']);
      }
    }
    if (/^(partition|bookshelf|kitchen|aquarium|plant)[.\d]/.test(node.name) && node.children.length) {
      furniture.push([node,new T.Box3().setFromObject(node)]);
    }
  });
  const ray = new T.Ray(), hit = new T.Vector3();
  return (camera,target,close) => {
    ray.origin.copy(camera.position);
    ray.direction.subVectors(target,camera.position).normalize();
    for (const [node,axis] of walls) node.visible = ray.direction[axis] <= 0;
    for (const [node,box] of furniture) {
      node.visible = !close || box.containsPoint(target) || !ray.intersectBox(box,hit)
        || hit.distanceToSquared(camera.position) >= target.distanceToSquared(camera.position);
    }
  };
}

async function loadModels() {
  // The local three package is already used by tools/shoot.mjs.
  const { GLTFLoader } = await import('../tools/node_modules/three/examples/jsm/loaders/GLTFLoader.js')
    .catch(() => import('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js'));
  const loader = new GLTFLoader();
  const json = file => fetch('models/' + file + '.json').then(r => r.json());
  const [layout, rig, { creatures }, room, muse] = await Promise.all([
    json('room_layout'), json('muse_rig'), json('creatures/creatures_rig'),
    loader.loadAsync('models/room_all.glb'), loader.loadAsync('models/muse.glb')
  ]);
  const friends = await Promise.all(Object.entries(creatures).map(async ([name, data]) =>
    ({ name, data, gltf: await loader.loadAsync(data.glb) })));
  return { layout, rig, room: room.scene, muse, friends };
}

export async function start(params) {
  const still = params.get('still') === '1';
  const movie = params.has('movie');
  const shot = params.get('shot');
  const showUI = params.get('ui') !== '0' && !movie;
  const scene = new T.Scene();
  scene.background = new T.Color(0xfaf6f0);
  const camera = new T.OrthographicCamera(-1,1,1,-1,.1,65);
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: movie });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.AgXToneMapping;
  renderer.toneMappingExposure = 1.24;
  const canvas = renderer.domElement;
  const models = await loadModels();
  const { room } = models;
  scene.add(room);
  scene.add(new T.HemisphereLight(0xfff9f4,0xffdfcb,1.85));
  const sun = new T.DirectionalLight(0xffefd7,2.15);
  sun.position.set(4,10,3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera, { left:-8,right:8,top:8,bottom:-8,near:.1,far:25 });
  sun.shadow.normalBias = .009;
  sun.shadow.bias = -.00015;
  scene.add(sun);
  const fill = new T.DirectionalLight(0xcceaff,1.1);
  fill.position.set(1,3,-5);
  scene.add(fill);
  room.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.transmission) {
      m.transparent = true;
      m.opacity = Math.max(.12,1-m.transmission);
      m.transmission = 0;
      m.depthWrite = false;
    }
    o.castShadow = !m.transparent && !/sparkle|window|sky|sea_|wall_/.test(o.name);
    o.receiveShadow = !m.transparent;
  });
  room.updateMatrixWorld(true);
  const updateCutaway = roomCutaway(room);
  const life = createLife(scene, models, params);
  const controls = new OrbitControls(camera,canvas);
  controls.enablePan = false;
  controls.enableRotate = true;
  controls.touches.TWO = T.TOUCH.DOLLY_ROTATE;
  controls.enableDamping = true;
  controls.dampingFactor = .14;
  controls.minZoom = .65;
  controls.maxZoom = 5;
  controls.minPolarAngle = .12;
  controls.maxPolarAngle = Math.PI/2;
  const orbitSeconds = movie ? Number(params.get('orbit')) : 0;
  if (orbitSeconds > 0) {
    controls.autoRotate = true;
    controls.autoRotateSpeed = 60/orbitSeconds;
    controls.enableDamping = false;
  }
  const center = new T.Vector3(-.15,1.95,-.15);
  let focus = ['muse','creature','crab'].includes(shot);
  let blend = Number(focus);
  const subject = shot === 'crab' ? 'crab' : shot === 'creature' ? 'hermit_crab' : 'Muse';
  camera.position.copy(center).add(new T.Vector3(14,15,15));
  controls.target.copy(center);
  controls.update(0);
  function resize() { renderer.setSize(innerWidth,innerHeight); }
  resize();
  addEventListener('resize',resize);
  function toggleCamera() {
    focus = !focus;
    camera.zoom = 1;
    if (!focus) camera.position.copy(controls.target).add(new T.Vector3(14,15,15));
  }
  if (showUI) {
    document.body.classList.add('show-ui');
    setupAutoHideUI({ enabled: !still && params.get('autohide') !== '0' });
    const [call, meal, view, bubbles] = document.querySelectorAll('.icons button');
    call.onclick = life.tap;
    meal.onclick = life.meal;
    view.onclick = toggleCamera;
    bubbles.onclick = life.tap;
    const now = new Date();
    document.querySelector('.time').textContent = now.toTimeString().slice(0,5);
    document.querySelector('.date').textContent = now.toLocaleDateString('ja-JP',{month:'numeric', day:'numeric',weekday:'short'});
  }
  let down;
  canvas.addEventListener('pointerdown',e => {
    down = e.isPrimary ? [e.clientX,e.clientY,performance.now()] : null;
  });
  canvas.addEventListener('pointercancel',() => down = null);
  canvas.addEventListener('pointerup',e => {
    if (down && Math.hypot(e.clientX-down[0],e.clientY-down[1])<10 && performance.now()-down[2]<350) life.tap();
    down = null;
  });
  // A short fade marks the time cut between the bedroom and the living area.
  const veil = new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial({
    color:0xfff9ef,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
  }));
  veil.renderOrder = 999;
  camera.add(veil);
  scene.add(camera);
  veil.position.z = -1;
  const target = new T.Vector3();
  const museRoot = life.actors.Muse.getObjectByName('root');
  function frame(dt) {
    life.update(dt);
    if (movie && !shot) {
      const t = life.time;
      blend = T.MathUtils.smoothstep(t,1,4) * (1-T.MathUtils.smoothstep(t,life.end+1,life.end+4));
    } else blend = T.MathUtils.damp(blend,Number(focus),5,dt);
    const actor = life.actors[subject];
    target.copy(actor.position);
    if (subject === 'Muse' && life.climbing) {
      museRoot.getWorldPosition(target);
      // The seated root rests below the seat origin. Match the framing at both ends.
      target.y += .089 * (1-T.MathUtils.smoothstep(museRoot.position.x,0,.58));
    }
    target.y += subject === 'Muse' ? (life.sleeping ? .32 : .51) : .15;
    // Wheel and pinch already scale the orthographic projection. Only move the pivot.
    const follow = Math.max(blend,T.MathUtils.smoothstep(camera.zoom,1,2));
    target.lerp(center,1-follow);
    camera.position.sub(controls.target).add(target);
    controls.target.copy(target);
    const aspect = innerWidth/innerHeight;
    const wide = Math.max(12.5,14.6/aspect);
    const close = Math.max(3.1,3.7/aspect) * (subject === 'Muse' ? 1 : .58);
    const h = T.MathUtils.lerp(wide,close,blend)/2;
    camera.top = h; camera.bottom = -h;
    camera.right = h*aspect; camera.left = -camera.right;
    camera.updateProjectionMatrix();
    controls.update(dt);
    updateCutaway(camera,target,follow > .5);
    veil.visible = life.fade>0;
    veil.scale.set(camera.right/camera.zoom,h/camera.zoom,1);
    veil.material.opacity = life.fade;
    renderer.render(scene,camera);
  }
  frame(0);
  document.querySelector('#stage').append(canvas);
  window.__ready = true;
  if (movie || still) {
    if (still && !movie) {
      let pending = false;
      controls.addEventListener('change', () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; frame(0); });
      });
    }
    window.advance = dt => {
      frame(dt);
      return { time:life.time, action:life.action, position:life.actors.Muse.position.toArray() };
    };
  } else {
    let last = performance.now();
    function tick(now) {
      frame(Math.min(.1,(now-last)/1000));
      last = now;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
}
