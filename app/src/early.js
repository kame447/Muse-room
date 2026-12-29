// いちばん先に動く小さな所。形と絵のファイルが届くまでの間に、描く部品（WebGL）へ、使うと分かっているプログラムを先に渡しておく。
// three.js があとで同じ文のプログラムを作ろうとした時は、できあがっている物を渡す。文が 1 字でも違えば、ふつうどおりに作る。
//   models/programs.bin … プログラムの文（もとデータ/軽くする道具/ の bake_shaders.mjs が、動いている部屋から書き出す）。無ければ何もしない
const NAME = globalThis.MUSE_FILES?.['programs.glb'] ? 'programs.glb' : 'programs.bin', OFF = 'muse.early', params = new URLSearchParams(location.search);
const NAMED = /^#define SHADER_NAME .*\n/m;      // the name of whichever material asked first: it changes nothing
async function open() {
  const get = globalThis.MUSE_GET, b = get ? (await get(NAME)).data : await fetch((globalThis.MUSE_ROOM?.files ?? '') + 'models/' + NAME).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))));
  return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
function begin() {
  if (params.get('early') === '0' || params.has('still') || params.has('movie') || params.has('check') || params.has('aa')) return null;
  const mark = globalThis.MUSE_FILES?.[NAME] ?? '1'; try { if (localStorage.getItem(OFF) === mark) return null; } catch { /* then without this knowledge */ }
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { alpha: true, depth: true, stencil: false, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });
  if (!gl) return null; const who = gl.getExtension('WEBGL_debug_renderer_info'); globalThis.MUSE_SOFT = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gl.getParameter(who ? who.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  if (globalThis.MUSE_SOFT && params.get('gpu') !== '1') { gl.getExtension('WEBGL_lose_context')?.loseContext(); document.querySelector('#loading')?.classList.add('bare'); return null; }      // the processor draws (aquarium.js: bare): what is made here could not be used
  gl.getExtension('KHR_parallel_shader_compile');
  const ready = [], todo = [], same = (l, v, f, name) => l.findIndex(r => r.v.length === v.length && r.f.length === f.length && r.name === name && r.f === f && r.v === v), text = new WeakMap(), parts = new WeakMap(), names = new WeakMap(); const me = { canvas, gl, asked: 0, hits: 0, misses: 0, at: 0, over: false };
  const plain = {}; for (const k of ['shaderSource', 'compileShader', 'attachShader', 'bindAttribLocation', 'linkProgram', 'createShader', 'createProgram', 'deleteShader', 'deleteProgram']) plain[k] = gl[k].bind(gl);
  const make = (v, f, name, p = plain.createProgram()) => { for (const [kind, t] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = plain.createShader(kind); plain.shaderSource(s, t); plain.compileShader(s); plain.attachShader(p, s); plain.deleteShader(s); } if (name) plain.bindAttribLocation(p, 0, name); plain.linkProgram(p); return p; };
  // three.js speaks to these: nothing is compiled until a program is linked, and then only if it is not there yet
  Object.assign(gl, {
    shaderSource(s, t) { text.set(s, t); }, compileShader() {}, deleteShader(s) { if (!text.has(s)) plain.deleteShader(s); },
    attachShader(p, s) { let l = parts.get(p); if (!l) parts.set(p, l = []); l.push(s); }, bindAttribLocation(p, i, name) { if (i === 0) names.set(p, name); else plain.bindAttribLocation(p, i, name); },
    linkProgram(p) {
      const [v, f] = (parts.get(p) ?? []).map(s => text.get(s)?.replace(NAMED, '')), name = names.get(p) ?? ''; if (!v || !f) return plain.linkProgram(p); parts.delete(p);
      const i = same(ready, v, f, name);
      if (i >= 0) { p.ready = ready[i].p; ready.splice(i, 1); me.hits++; } else { const k = same(todo, v, f, name); if (k >= 0) { todo.splice(k, 1); me.hits++; } else me.misses++; make(v, f, name, p); }      // asked for before its turn came
    },
  });
  for (const k of ['getProgramParameter', 'getProgramInfoLog', 'getUniformLocation', 'getActiveUniform', 'getActiveAttrib', 'getAttribLocation', 'getUniformBlockIndex', 'uniformBlockBinding', 'validateProgram', 'useProgram', 'deleteProgram', 'isProgram']) { const f = gl[k].bind(gl); gl[k] = (p, a, c) => f(p?.ready ?? p, a, c); }
  canvas.addEventListener('webglcontextlost', () => { ready.length = todo.length = 0; });
  // a few at a time, and the next ones only when the drawing part has done those: otherwise whoever asks it a question meanwhile has to wait for all of them
  const free = () => new Promise(ok => { const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), end = performance.now() + 1500; gl.flush(); const look = () => { if (!f || performance.now() > end || gl.getSyncParameter(f, gl.SYNC_STATUS) === gl.SIGNALED) { gl.deleteSync(f); ok(); } else setTimeout(look, 4); }; setTimeout(look, 0); });
  me.done = open().then(async ({ v, lines, programs }) => {
    if (v !== 1) return; const say = l => { const o = []; for (let i = 0; i < l.length; i += 2) for (let k = 0; k < l[i + 1]; k++) o.push(lines[l[i] + k]); return o.join('\n'); };
    for (const [a, b, name, late] of programs) if (!late) { todo.push({ v: say(a), f: say(b), name }); me.asked++; }
    for (let n = 1; todo.length && !me.over; n++) { const r = todo.shift(); r.p = make(r.v, r.f, r.name); ready.push(r); if (n % 3 === 0) await free(); }
    me.at = Math.round(performance.now());
  }).catch(e => { me.why = String(e?.message ?? e); });
  /** When the room is there: programs that nobody took are thrown away. A phone for which most of them did not fit goes without from now on. */
  me.tidy = () => { me.over = true; for (const r of ready.splice(0)) plain.deleteProgram(r.p); if (me.asked && me.hits < me.misses) try { localStorage.setItem(OFF, mark); } catch { /* asked again next time */ } };
  return me;
}
try { globalThis.MUSE_GL = begin(); } catch (e) { globalThis.MUSE_GL = null; console.warn('先の準備', e); }
