// node bake_ways.mjs : 生き物が歩ける所、跳べる所、泳げる所を、動いている部屋から計算して app/models/room_ways.bin に書く。家具を動かした時、room_all.glb を変えた時に動かす。
import { open, noDrawing, APP, MODELS } from './room.mjs'; import fs from 'node:fs'; import zlib from 'node:zlib'; import { pathToFileURL } from 'node:url';
const { openRoom } = await import(pathToFileURL(APP + '/src/friends.js').href);
const size=fs.statSync(MODELS+'/room_all.glb').size, room=await open(), p=await room.page(200,300,noDrawing);
await p.goto(room.url+'?seed=5&ways=0&at=2026-12-28T12:00:00'); await p.waitForFunction(()=>window.__alldone,null,{timeout:300000});
const r=await p.evaluate(async size=>{ const { packRoom }=await import('./src/friends.js'), T=MUSE.T, room=MUSE.scene.children.find(o=>o.getObjectByName('floor')||o.getObjectByName('window_sill001')), n=(await import('./src/friends.js')).readRoom(T,room), a=[]; for(let i=0;i<4000;i++) a.push([ (i*37%97)/97*9-4.5, (i*53%89)/89*2.5+0.1, (i*71%83)/83*8-4]);
  const d=packRoom(n,size); let s=''; for(let i=0;i<d.length;i+=8192) s+=String.fromCharCode(...d.subarray(i,i+8192)); return { data:btoa(s), ground:[...n.ground].map(v=>Number.isNaN(v)?null:v), dist:[...n.dist], m:[...n.region].map(v=>v===n.main?1:0), posts:n.posts.length, leaps:n.leaps.size, a, air:a.map(q=>n.air(...q)) }; },size);
const d=Buffer.from(r.data,'base64'), z=zlib.gzipSync(d,{level:9}), n=openRoom(d.buffer.slice(d.byteOffset,d.byteOffset+d.length),size); let g=0,q=0,m=0,far=0;
r.ground.forEach((v,i)=>{ const w=n.ground[i]; if((v===null)!==Number.isNaN(w)||(v!==null&&Math.abs(v-w)>1.1e-4)) g++; if(Math.abs(Math.min(6,r.dist[i])-n.dist[i])>1.1e-4) q++; if(r.m[i]!==(n.region[i]===n.main?1:0)) m++; }); r.air.forEach((v,i)=>{ far=Math.max(far,v>1.4?0:Math.abs(v-n.air(...r.a[i]))); });
if(q) console.log(r.dist.map((v,i)=>[i,v,n.dist[i],r.m[i]]).filter(x=>Math.abs(Math.min(6,x[1])-x[2])>1.1e-4).slice(0,6).join(' | ')); console.log('room_ways.bin',d.length,'->',z.length,'バイト。書いた物と計算した物の違い: 床',g,'距離',q,'届く所',m,'宙は最大',far.toFixed(3));
await room.close(); if(g||q||m||far>0.006) { console.log('書いていません。計算した物と合いません'); process.exit(1); }
fs.writeFileSync(MODELS+'/room_ways.bin',z); process.exit();
