// node bake_shaders.mjs : 部屋が使うシェーダーの文を、使う順に書き出して app/models/programs.bin に書く。材質、光、room_fx.js、muse_fur.js を変えた時に動かす。
import { open, noDrawing, MODELS } from './room.mjs'; import fs from 'node:fs'; import zlib from 'node:zlib';
const room=await open(), all=new Map();
async function run(q){ const p=await room.page(300,560,noDrawing); await p.addInitScript(()=>{ const g=WebGL2RenderingContext.prototype;
    const src=new Map(), at=new Map(), bind=new Map(), P=window.__P=[]; const w=(k,f)=>{ const o=g[k]; g[k]=function(...a){ f.call(this,...a); return o.apply(this,a); }; }; w('shaderSource',(s,t)=>src.set(s,t)); w('attachShader',(p,s)=>{ if(!at.has(p)) at.set(p,[]); at.get(p).push(s); }); w('bindAttribLocation',(p,i,n)=>bind.set(p,n)); w('linkProgram',p=>P.push([...at.get(p).map(s=>src.get(s)),bind.get(p)??'',window.__ready?1:0])); });
  await p.goto(room.url+`?trust=1&seed=5&early=0${q}`); await p.waitForFunction(()=>window.__alldone,null,{timeout:300000,polling:300}); const l=await p.evaluate(()=>window.__P); await p.close();
  for(let [v,f,a,late] of l){ [v,f]=[v,f].map(t=>t.replace(/^#define SHADER_NAME .*\n/m,'')); const k=v+'\0'+f+'\0'+a, h=all.get(k)??{v,f,a,late,n:0,at:all.size}; h.n++; h.late=Math.min(h.late,late); all.set(k,h); } console.log(q.slice(4),'シェーダー',l.length,'合わせて',all.size); }
for(const q of (process.env.RUNS??'&at=2026-12-28T12:00:00|&at=2026-12-28T20:30:00').split('|')) await run(q);
const list=[...all.values()].sort((x,y)=>x.late-y.late||x.at-y.at), lines=new Map(), id=s=>{ if(!lines.has(s)) lines.set(s,lines.size); return lines.get(s); }, code=t=>t.split('\n').map(id);
const progs=list.map(o=>({v:code(o.v),f:code(o.f),a:o.a,late:o.late}));
// 続いた行は [はじめ, 行の数] で書く
const pack=l=>{ const r=[]; for(let i=0;i<l.length;){ let n=1; while(i+n<l.length&&l[i+n]===l[i]+n) n++; r.push(l[i],n); i+=n; } return r; };
const out=JSON.stringify({v:1,lines:[...lines.keys()],programs:progs.map(o=>[pack(o.v),pack(o.f),o.a,o.late])}); const z=zlib.gzipSync(out,{level:9});
console.log('programs.bin',list.length,'個、部屋が見える前に要る物',list.filter(o=>!o.late).length,'個、',z.length,'バイト');
await room.close(); fs.writeFileSync(MODELS+'/programs.bin',z); process.exit();
