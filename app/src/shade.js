// 影。太陽は1つ、影の絵は2枚（動かない家具と、Muse や生き物）。どちらかの影に入れば日ざしは全部さえぎられる。
// それだけでは物が浮いて見えるので、触れている所のやわらかい暗がりを足す：Muse は体に入れた玉から（床にもソファにも寝床にも落ちる）、生き物と手紙は足もとの丸い影で。
//   oneSun(T) は最初の材質を作る前に 1 度だけ。createShade(T, ...) の add(root) は、影を受ける物に。
const BALLS = 8;

/** Both suns shine from one place: the first carries all the light, the second only its shadows. Cheaper too: the light is worked out once instead of twice. */
export function oneSun(T) {
  const C = T.ShaderChunk; if (C.lights_fragment_begin.includes('sunShade')) return;
  const look = i => `getShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, directionalLightShadows[ ${i} ].shadowIntensity, directionalLightShadows[ ${i} ].shadowBias, directionalLightShadows[ ${i} ].shadowRadius, vDirectionalShadowCoord[ ${i} ] )`;
  // the fur is drawn in many layers and hides the edge of a shadow by itself: four looks are enough there (material.defines.SHADE_FAST)
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace('float getShadow(', `float quickShadow( sampler2D map, vec2 size, float bias, vec4 at ) {
		at.xyz /= at.w; at.z += bias; if ( at.x < 0. || at.x > 1. || at.y < 0. || at.y > 1. || at.z > 1. ) return 1.;
		vec2 t = 1.6 / size;
		return .25 * ( texture2DCompare( map, at.xy + vec2( t.x, .4 * t.y ), at.z ) + texture2DCompare( map, at.xy + vec2( -.4 * t.x, t.y ), at.z ) + texture2DCompare( map, at.xy + vec2( -t.x, -.4 * t.y ), at.z ) + texture2DCompare( map, at.xy + vec2( .4 * t.x, -t.y ), at.z ) );
	}
	float getShadow(`);
  const quick = i => `quickShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, directionalLightShadows[ ${i} ].shadowBias, vDirectionalShadowCoord[ ${i} ] )`;
  let s = C.lights_fragment_begin;
  s = s.replace('IncidentLight directLight;', `IncidentLight directLight;
	float sunShade = 1.;                       // 1 in the sun, 0 in any shadow
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	if ( receiveShadow ) {
	#ifdef SHADE_FAST
	sunShade = ${quick(0)};
	#if NUM_DIR_LIGHT_SHADOWS > 1
	if ( sunShade > .002 ) sunShade *= ${quick(1)};
	#endif
	#else
	sunShade = ${look(0)};
	#if NUM_DIR_LIGHT_SHADOWS > 1
	if ( sunShade > .002 ) sunShade *= ${look(1)};
	#endif
	#endif
	}
	#endif`);
  s = s.replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \][^;]+;/, 'directLight.color *= sunShade;');
  const at = s.indexOf('directionalLight = directionalLights[ i ];'), end = s.indexOf('#pragma unroll_loop_end', at), last = s.lastIndexOf('}', end);
  s = s.slice(0, at) + '#if UNROLLED_LOOP_INDEX != 1 || NUM_DIR_LIGHT_SHADOWS < 2\n\t\t' + s.slice(at, last) + '\n#endif\n\t' + s.slice(last);
  C.lights_fragment_begin = s;
}

export function createShade(T, { scene, camera, body = null, floor }) {
  const V = () => new T.Vector3(), balls = Array.from({ length: BALLS }, () => new T.Vector4(0, 0, 0, 0)), u = { uBall: { value: balls }, uBallDark: { value: 0.95 }, uBallRound: { value: new T.Vector4(0, 0, 0, 0) } };
  const seen = new WeakSet();
  const HEAD = `uniform vec4 uBall[${BALLS}]; uniform float uBallDark; uniform vec4 uBallRound;
float ballShade(vec3 p, vec3 n) {
  float open = 1.; vec3 off = p - uBallRound.xyz; if (dot(off, off) > uBallRound.w) return open;      // nearly all of the room is further away
  for (int i = 0; i < ${BALLS}; i++) {
    vec4 b = uBall[i]; vec3 d = b.xyz - p; float q = dot(d, d), r = b.w * b.w, far = r * 12.;
    if (q > far) continue;
    float k = clamp((dot(n, d) / sqrt(q + 1e-6) + .3) / 1.3, 0., 1.) * min(1., r / q), out1 = 1. - q / far;
    open *= 1. - uBallDark * k * out1;
  }
  return open;
}
`;
  /** What stands still or is carried: it gets darker where Muse touches it or comes close. */
  function add(root) {
    root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) {
      if (!m || seen.has(m) || m.isMeshBasicMaterial || m.isShaderMaterial || m.isPointsMaterial || m.isSpriteMaterial) continue; seen.add(m);
      const before = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
      m.onBeforeCompile = (shader, r) => {
        before.call(m, shader, r); Object.assign(shader.uniforms, u);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD).replace('#include <aomap_fragment>', `#include <aomap_fragment>
	{ float open = ballShade(-vViewPosition, normal); reflectedLight.indirectDiffuse *= open; reflectedLight.indirectSpecular *= open; reflectedLight.directDiffuse *= mix(1., open, .6); }`);
      };
      m.customProgramCacheKey = () => key() + '|shade'; m.needsUpdate = true;
    } });
    return root;
  }

  // ---- the balls in Muse: [bone, how far along the bone, radius]
  const PLACES = [['shin_L', 0.095, 0.092], ['shin_R', 0.095, 0.092], ['hips', 0.04, 0.2], ['chest', -0.02, 0.19], ['head', 0.14, 0.24], ['hand_L', 0.03, 0.075], ['hand_R', 0.03, 0.075], ['shell', 0, 0.19]]; let MUSE = []; const meet = b => { body = b; MUSE = PLACES.filter(([n]) => b.bones[n]); }; if (body) meet(body);
  const p = V(), axis = V();

  // ---- round shadows under the creatures and letters: one draw for all. It comes among the solid things (no `transparent`): after the room (renderOrder 0), before the letters (2), which are too thin to hide it
  const MOST = 40, disc = new T.InstancedMesh(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new T.ShaderMaterial({
    blending: T.CustomBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { uTone: { value: new T.Color(0x3a2418) } },
    vertexShader: 'attribute float dark; varying vec2 vAt; varying float vDark; void main() { vAt = position.xz; vDark = dark; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 uTone; varying vec2 vAt; varying float vDark; void main() { float r = dot(vAt, vAt); if (r > 1.) discard; float a = 1. - r; gl_FragColor = vec4(uTone, vDark * a * a * (.45 + .55 * a)); }',
  }), MOST);
  disc.geometry.setAttribute('dark', new T.InstancedBufferAttribute(new Float32Array(MOST), 1)); disc.instanceMatrix.setUsage(T.DynamicDrawUsage); disc.frustumCulled = false; disc.renderOrder = 1; disc.count = 0; disc.name = 'round_shadows'; scene.add(disc);
  const m4 = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), size = V(), dark = disc.geometry.attributes.dark;

  return {
    add, uniforms: u, disc, meet,      // meet(body): she may come after the room
    update({ agents = [], letters = [], her = 1 } = {}) {
      const there = body.root.visible ? her : 0;
      let n = 0;
      for (const [name, along, r] of MUSE) { const b = body.bones[name]; b.getWorldPosition(p); axis.set(0, 1, 0).transformDirection(b.matrixWorld); p.addScaledVector(axis, along); p.applyMatrix4(camera.matrixWorldInverse); balls[n++].set(p.x, p.y, p.z, r * there); }
      body.bones.hips.getWorldPosition(p).applyMatrix4(camera.matrixWorldInverse); u.uBallRound.value.set(p.x, p.y, p.z, there ? 1.3 * 1.3 : 0);
      while (n < BALLS) balls[n++].set(0, 0, 0, 0);
      let k = 0;
      const put = (x, y, z, rx, rz, yaw, a) => { if (k >= MOST || a < 0.02) return; p.set(x, y + 0.006, z); size.set(rx, 1, rz); m4.compose(p, q.setFromAxisAngle(up, yaw), size); disc.setMatrixAt(k, m4); dark.setX(k, a); k++; };
      for (const a of agents) { if (!a.body?.holder?.visible || a.K.fixed) continue; const c = a.pos, g = a.K.swims ? floor(c) : c.y, h = Math.max(0, c.y - g), r = (a.K.r ?? 0.12) * (1.25 + h * 0.5); put(c.x, g, c.z, r, r * 0.92, a.yaw ?? 0, a.K.swims ? 0.34 * Math.max(0, 1 - h / 1.3) : 0.5); }
      for (const l of letters) put(l.x, l.y, l.z, 0.17, 0.13, l.yaw ?? 0, 0.42);
      disc.count = k; disc.visible = k > 0; if (k) { disc.instanceMatrix.needsUpdate = true; dark.needsUpdate = true; }
    },
  };
}
