// Run from the project root while serving the application on localhost.
import { chromium } from '../tools/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';

const [output='muse-room.mp4',seconds='75',rate='24',size='1280x960'] = process.argv.slice(2);
const [width,height] = size.split('x').map(Number);
const fps = Number(rate);
const cached = homedir()+'/.cache/ms-playwright/chromium-1148/chrome-linux/chrome';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync(cached)?cached:undefined),
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--use-gl=angle']
});
try {
  const page = await browser.newPage({viewport:{width,height}});
  page.on('pageerror',console.error);
  page.on('console',m=>{if(m.type()==='error') console.error(m.text());});
  const url = new URL(process.env.ROOM_URL || 'http://127.0.0.1:8000/');
  url.searchParams.set('movie','1');
  await page.goto(url.href,{timeout:120000});
  await page.waitForFunction(()=>window.__ready || window.__error,null,{timeout:120000});
  const error = await page.evaluate(()=>window.__error);
  if (error) throw Error(error);
  const encoder = spawn('ffmpeg',['-n','-loglevel','error','-f','image2pipe','-framerate',rate,
    '-vcodec','mjpeg','-i','-','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',output],
    {stdio:['pipe','inherit','inherit']});
  const done = once(encoder,'close');
  encoder.stdin.on('error',console.error);
  try {
    for (let i=0;i<Math.round(Number(seconds)*fps);i++) {
      const {image,action} = await page.evaluate(dt=>{
        const {action} = window.advance(dt);
        return {image:document.querySelector('canvas').toDataURL('image/jpeg',.97).split(',')[1],action};
      },i===0?0:1/fps);
      if (!image) throw Error('WebGL canvas unavailable');
      if (i%fps===0) console.log(i/fps,action);
      if (encoder.stdin.destroyed) throw Error('ffmpeg stopped');
      await new Promise((resolve,reject)=>encoder.stdin.write(Buffer.from(image,'base64'),err=>err?reject(err):resolve()));
    }
  } finally {
    encoder.stdin.end();
  }
  if ((await done)[0]!==0) throw Error('ffmpeg failed');
} finally {
  await browser.close();
}
