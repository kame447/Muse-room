import * as T from 'three';

const { damp, smoothstep } = T.MathUtils;
const point = (x,z,y=0) => new T.Vector3(x,y,z);
const angle = (a,b) => Math.atan2(b.x-a.x,b.z-a.z);
const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z);
function turn(actor, yaw, dt) {
  const delta = yaw-actor.rotation.y;
  actor.rotation.y += Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-10*dt));
}

function actor(scene,gltf,data,scale) {
  const root = gltf.scene;
  root.scale.setScalar(scale);
  scene.add(root);
  const mixer = new T.AnimationMixer(root);
  const clips = Object.fromEntries(gltf.animations.map(c=>[c.name,mixer.clipAction(c)]));
  const faces = [];
  root.traverse(o=>{
    if (!o.isMesh) return;
    o.castShadow = true;
    if (o.isSkinnedMesh) o.frustumCulled = false;
    if (o.morphTargetDictionary?.ex_smile !== undefined) {
      faces.push(o);
      o.material.polygonOffset = true;
      o.material.polygonOffsetFactor = -1;
    }
  });
  let current;
  root.play = (name,dt,expression=data.clip_expression[name],speed=1,sample,cut=false) => {
    const action = clips[name];
    if (action !== current) {
      if (cut) current?.stop();
      else current?.fadeOut(.16);
      action.reset().play();
      if (current && !cut) action.fadeIn(.16);
      current = action;
    }
    if (sample !== undefined) {
      // The task clock owns this one-shot, including its exact last frame.
      action.setLoop(T.LoopOnce,1);
      action.clampWhenFinished = true;
      action.time = sample;
      action.timeScale = 0;
    } else action.timeScale = speed;
    mixer.update(dt);
    for (const face of faces) {
      const weights = face.morphTargetInfluences;
      const index = face.morphTargetDictionary['ex_'+expression];
      for (let i=0;i<weights.length;i++) weights[i]=damp(weights[i],Number(i===index),22,dt);
    }
  };
  return root;
}

export function createLife(scene,{room,layout,muse,rig,friends},params) {
  const movie = params.has('movie');
  let seed = 817;
  const random = movie ? () => (seed=seed*16807%2147483647)/2147483647 : Math.random;
  const pick = array => array[Math.floor(random()*array.length)];
  const hero = actor(scene,muse,rig,1);
  const actors = { Muse:hero };
  const state = { actors, time:0, fade:0, end:Infinity, sleeping:false };
  const message = document.querySelector('.log');
  function log(action,text) {
    state.action = action;
    message.textContent = text;
  }

  // Heights are measured in the exported Y-up world, including furniture scale.
  function surface(part,p) {
    const ray = new T.Raycaster(point(p.x,p.z,5),point(0,0,-1));
    return ray.intersectObject(part)[0].point.y;
  }
  const rug = room.getObjectByName('rug002');
  const rugBox = new T.Box3().setFromObject(rug,true);
  const rugCenter = rugBox.getCenter(new T.Vector3());
  const radius = rugBox.max.x-rugCenter.x;
  function floor(p) {
    if (distance(p,rugCenter)<radius) return rugBox.max.y;
    if (distance(p,point(-.31,-1.7))<.89) return .03;
    return 0;
  }
  const work = layout.anchors.work.three;
  const desk = new T.Vector3().fromArray(work.position);
  // sit is authored relative to the seat, starting on the local +X side.
  const sit = T.AnimationClip.findByName(muse.animations,'sit');
  const start = new T.Vector3().fromArray(sit.tracks.find(t=>t.name==='root.position').values);
  const stool = room.getObjectByName('stool23');
  const edge = new T.Raycaster(point(desk.x,desk.z,.78),point(-1,0))
    .intersectObject(room.getObjectByName('desk_top001'))[0].point.x;
  // Allow for the outstretched arms during the pull-up.
  stool.position.x += edge+.32-desk.x;
  stool.updateMatrixWorld(true);
  stool.getWorldPosition(desk);
  desk.y = surface(stool,desk);
  const bed = new T.Vector3().fromArray(layout.anchors.sleep.three.position);
  bed.y = surface(room.getObjectByName('bed04'),bed);
  const chair = room.getObjectByName('chair_rattan28');
  const meal = chair.getWorldPosition(new T.Vector3());
  const table = room.getObjectByName('dining09').getWorldPosition(new T.Vector3());
  const mealYaw = angle(meal,table);
  // Match the chair height to the reach of the same climb on bare floor.
  const forward = point(Math.sin(mealYaw),Math.cos(mealYaw));
  const heightRatio = -start.y / surface(chair,meal);
  chair.scale.x *= heightRatio;
  chair.scale.y *= heightRatio;
  chair.position.addScaledVector(forward,-.30);
  chair.updateMatrixWorld(true);
  chair.getWorldPosition(meal);
  meal.y = surface(chair,meal);
  const snack = new T.Mesh(new T.SphereGeometry(1,24,16),new T.MeshStandardMaterial({color:0xfab461}));
  snack.scale.set(.177,.066,.072);
  hero.add(snack);
  const arms = ['upperarm_L','upperarm_R'].map(n=>hero.getObjectByName(n));
  const armPose = arms.map(a=>a.quaternion.clone());
  const neck = hero.getObjectByName('neck');
  const neckPose = neck.quaternion.clone();
  hero.position.copy(point(.48,2.12));
  hero.rotation.y = .64;

  // A clear lane left of the books leads to both seats. Wander on either
  // side of the decorative star, crossing between lanes via the open rug.
  const hub = point(.4,2.03);
  const lane = point(.29,.23);

  let partner = 'hermit_crab', reaction = 0, requestedMeal = false;
  const starts = {
    hermit_crab:[.85,2.72,2.25], crab:[2.38,2.2,2.55], starfish:[.1,3.31,2.1],
    jellyfish:[1.46,1.82,2.25,.85], fish:[2.95,1.12,2.75,1.13],
    seahorse:[-.08,1.16,2.05,.73], garden_eel:[3.64,2.67,2.2]
  };
  const pets = friends.map(({name,gltf,data},i)=>{
    const [x,z,scale,height=0] = starts[name];
    const body = actors[name] = actor(scene,gltf,data,scale);
    body.position.copy(point(x,z));
    body.rotation.y = .55;
    return { name,body,height,i,wait:i*.17,goal:null };
  });
  function updatePets(dt) {
    for (const pet of pets) {
      const {body,name,height,i} = pet;
      const p = body.position;
      const play = partner===name && state.action==='play';
      const fixed = name==='garden_eel';
      let clip = 'idle';
      if (play) {
        pet.goal = hero.position.clone().add(point(.33,.46));
        turn(hero,angle(hero.position,p),dt);
      } else if ((!pet.goal || distance(p,pet.goal)<.04) && (pet.wait-=dt)<=0) {
        // The northern strip is clear of books. Ground animals stay on
        // one side of the small star when walking south.
        const left = i%2===0;
        pet.goal = height ? point(.05+random()*3.6,.35+random()*3.4)
          : point((left ? .04 : 2.15)+random()*1.24,1.72+random()*2.16);
        pet.wait = .3+random()*1.1;
      }
      if (reaction>0) clip = 'hop';
      else if (state.sleeping && !height) clip = 'sleep_together';
      else if (!fixed && pet.goal && distance(p,pet.goal)>.035) {
        const dir = pet.goal.clone().sub(p);
        dir.y = 0;
        dir.normalize();
        if (height && distance(p,hero.position)<.7) {
          pet.lift = damp(pet.lift||0,.8,6,dt);
        }
        if (!height) {
          for (const other of [hero,...pets.filter(q=>q!==pet&&!q.height).map(q=>q.body)]) {
            const d = distance(p,other.position);
            const limit = other===hero ? .53 : .32;
            if (d<limit) {
              const away = p.clone().sub(other.position);
              away.y = 0;
              dir.addScaledVector(away.normalize(),(limit-d)*18);
            }
          }
        }
        turn(body,Math.atan2(dir.x,dir.z),dt);
        p.addScaledVector(dir.clampLength(0,1),dt*(play ? .84 : height ? .43 : .29));
        clip = 'move';
      } else if (play || distance(p,hero.position)<.83) {
        turn(body,angle(p,hero.position),dt);
        clip = play ? 'pet' : 'look_up';
      }
      if (height && distance(p,hero.position)>=.7) pet.lift = damp(pet.lift||0,0,3,dt);
      p.y = height ? height+(pet.lift||0)+.085*Math.sin(state.time*2+i) : floor(p);
      body.play(clip,dt);
    }
  }

  // Tasks yield short timed segments. Only the optional film mode has
  // a shot list. In live mode each choice is independent of the route.
  function* walk(dest) {
    const from = hero.position.clone();
    const length = distance(from,dest);
    if (length<.01) return;
    log('walk','お部屋をおさんぽ中');
    yield { duration:length/.73, clip:'walk', speed:1.32, pose(t,dt) {
      hero.position.lerpVectors(from,dest,t);
      hero.position.y = floor(hero.position)+.017;
      turn(hero,angle(from,dest),dt);
    }};
  }
  function* seatTask(eat) {
    const seat = eat ? meal : desk;
    const yaw = eat ? mealYaw : work.rotationY;
    const clip = eat ? 'read' : 'work';
    const facing = point(Math.sin(yaw),Math.cos(yaw));
    const side = seat.clone().add(start.clone().applyAxisAngle(new T.Vector3(0,1,0),yaw));
    const lateral = point(facing.z,-facing.x);
    if (eat) side.addScaledVector(facing,.06).addScaledVector(lateral,.105);
    side.y = eat ? floor(side) : surface(room.getObjectByName('woven_mat22'),side);
    const rise = side.y - (seat.y + start.y);
    const approachYaw = yaw-Math.PI/2;
    yield* walk(lane);
    yield* walk(side);
    const fromYaw = hero.rotation.y;
    const delta = approachYaw-fromYaw;
    const fromY = hero.position.y;
    yield { duration:.32,clip:'idle',pose(t) {
      const u = smoothstep(t,0,1);
      hero.rotation.y = fromYaw+Math.atan2(Math.sin(delta),Math.cos(delta))*u;
      hero.position.y = T.MathUtils.lerp(fromY,side.y,u);
    }};
    function climb(reverse) {
      const sample = t=>sit.duration*(reverse ? 1-t : t);
      return { duration:sit.duration/(reverse ? 2 : 1),clip:'sit',sample,cut:!reverse,pose(t) {
        const seconds = sample(t);
        // Feet leave the floor as the hands take the load at 1.5 s.
        hero.position.copy(seat);
        hero.position.y += rise*(1-smoothstep(seconds,1.5,1.85));
        // Keep the shell ahead of the backrest and the turning head clear
        // of the laptop, then scoot forward into the working pose.
        const reach = eat ? .06+.045*smoothstep(seconds,6.2,7.15)
          : -.14*smoothstep(seconds,5.2,6)+.20*smoothstep(seconds,7.53,8);
        hero.position.addScaledVector(facing,reach);
        if (eat) hero.position.addScaledVector(lateral,.105*(1-smoothstep(seconds,.65,1.45)));
        else arms.forEach(a=>a.rotateX(.08*smoothstep(seconds,7.4,7.75)*(1-smoothstep(seconds,7.85,8))));
        hero.rotation.y = yaw;
        state.climbing = true;
      }};
    }
    log('sit','椅子によじ登っています');
    yield climb(false);
    state.climbing = false;
    log(eat?'eat':'work',eat?'おやつの時間':'貝のパソコンでお仕事中');
    yield { duration:eat?4:5,clip, pose(t) {
      if (!eat) {
        arms.forEach(a=>a.rotateX(-.06));
        return;
      }
      const bite = Math.sin(t*2*Math.PI)**2;
      arms.forEach(a=>a.rotateX(.65*bite));
      neck.rotateX(.1*bite);
      snack.visible = true;
      snack.position.set(0,.37+.15*bite,.29);
      snack.scale.x = .177-.046*t;
    }, expression:t=>eat && Math.sin(t*2*Math.PI)**2>.7?'yummy':'smile' };
    log('stand','椅子から降りています');
    yield climb(true);
    state.climbing = false;
    hero.position.copy(side);
    hero.rotation.y = approachYaw;
    yield { duration:.18,clip:'idle',cut:true };
    yield* walk(lane);
    yield* walk(hub);
  }
  function* sleep() {
    const back = hero.position.clone();
    const yaw = hero.rotation.y;
    function* fade(clip,out) {
      yield {duration:.56,clip,pose(t){ state.fade=out?t:1-t; }};
    }
    yield* fade('idle',true);
    log('sleep','貝のベッドでお昼寝中');
    state.sleeping = true;
    hero.position.copy(bed);
    hero.rotation.y = layout.anchors.sleep.three.rotationY;
    yield* fade('sleep',false);
    yield {duration:4,clip:'sleep'};
    yield* fade('sleep',true);
    hero.position.copy(back);
    hero.rotation.y = yaw;
    state.sleeping = false;
    log('idle','おはよう、Muse');
    yield* fade('idle',false);
  }
  function* routine() {
    const list = ['play','dance','work','eat','sleep','watch','wander'];
    const demo = ['play','work','eat','sleep','dance'];
    let previous;
    while (true) {
      const task = requestedMeal ? 'eat' : movie ? demo.shift() :
        previous ? pick(list.filter(n=>n!==previous)) : 'play';
      requestedMeal = false;
      if (!task) {
        state.end=state.time;
        log('watch','みんなとひと休み');
        yield {duration:Infinity,clip:'watch'};
      }
      if (task==='work'||task==='eat') yield* seatTask(task==='eat');
      else if (task==='sleep') yield* sleep();
      else if (task==='wander') {
        yield* walk(point(2.25+random()*1.1,1.94));
        yield* walk(point(2.49+random()*.8,3.3));
        yield* walk(point(2.35,1.94));
        yield* walk(hub);
      } else if (task==='play') {
        partner = previous ? pick(['crab','starfish','hermit_crab']) : 'hermit_crab';
        log('play',({crab:'カニ',hermit_crab:'ヤドカリ',starfish:'ヒトデ'})[partner]+'と遊んでいます');
        yield {duration:4.4,clip:'idle',pose(t){
          neck.rotateX(.34+.08*Math.sin(12*t));
          arms[0].rotateX(.6+.35*Math.sin(18*t));
        }};
      } else {
        log(task,task==='dance'?'みんなでダンス':'海の仲間を観察中');
        yield {duration:task==='dance'?8:3,clip:task,pose(t,dt){turn(hero,.65,dt);}};
      }
      previous = task;
    }
  }
  const tasks = routine();
  let segment,elapsed=0;
  state.tap = () => { reaction=1.5; };
  state.meal = () => { requestedMeal=true; };
  function advance(dt) {
    state.time+=dt;
    if (!segment || elapsed>=segment.duration) {
      segment = tasks.next().value;
      elapsed = 0;
    }
    const {clip,duration,pose,expression,speed,sample,cut} = segment;
    const tapped = reaction>0 && (['walk','watch','dance'].includes(clip) || state.action==='play');
    if (!tapped) elapsed=Math.min(duration,elapsed+dt);
    const t=elapsed/duration;
    snack.visible=false;
    arms.forEach((a,i)=>a.quaternion.copy(armPose[i]));
    neck.quaternion.copy(neckPose);
    hero.play(tapped?'tap':clip,dt,tapped?'happy':expression?.(t),tapped?1:speed,sample?.(t),cut);
    arms.forEach((a,i)=>armPose[i].copy(a.quaternion));
    neckPose.copy(neck.quaternion);
    if (!tapped) pose?.(t,dt);
    if (reaction>0 && !tapped) {
      // Keep seated and sleeping poses anchored during greetings.
      neck.rotateZ(.21*Math.sin(reaction*Math.PI*4));
    }
    if (state.action==='play'||clip==='dance'||clip==='watch') hero.position.y=floor(hero.position)+.003;
    updatePets(dt);
    reaction=Math.max(0,reaction-dt);
  }
  state.update = dt => {
    const steps = Math.max(1,Math.ceil(dt*60));
    for(let i=0;i<steps;i++) advance(dt/steps);
  };
  return state;
}
