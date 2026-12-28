// 部屋（app/）を配って、ブラウザーで開く。bake_*.mjs が使う。
//   Chromium が見つからない時は、CHROMIUM_PATH に場所を書く。three.js は、この中の node_modules から渡す。
//   サンドボックスを外すのは、root の時（Chromium が使えない）と、CHROMIUM_SANDBOX=0 と書いた時だけ。args は、CPUで3Dを描かせる。
import http from 'node:http'; import { readFileSync, existsSync } from 'node:fs'; import { extname, join, normalize } from 'node:path'; import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
export const HERE = fileURLToPath(new URL('.', import.meta.url)), APP = [join(HERE, '../../app'), join(HERE, '../..')].find(d => existsSync(join(d, 'src/aquarium.js'))), MODELS = join(APP, 'models');
const KIND = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' };
export async function open() {
  const server = http.createServer((q, r) => { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)), f = join(APP, p === '/' ? 'index.html' : p); try { const b = readFileSync(f); r.writeHead(200, { 'content-type': KIND[extname(f)] ?? 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
  await new Promise(f => server.listen(0, '127.0.0.1', f)); const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, chromiumSandbox: process.getuid?.() !== 0 && process.env.CHROMIUM_SANDBOX !== '0', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle'] });
  async function page(width, height, before) {
    const p = await browser.newPage({ viewport: { width, height } }); p.on('pageerror', e => console.log('間違い:', e.message));
    await p.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => r.fulfill({ body: readFileSync(join(HERE, 'node_modules/three', new URL(r.request().url()).pathname.split('three@0.170.0/')[1])), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }));
    if (before) await p.addInitScript(before); return p;
  }
  return { url, page, close: async () => { await browser.close(); server.close(); } };
}
/** 描く命令だけを空にする。計算とシェーダーの用意はそのまま進むので、GPUのない機械でも速い。 */
export const noDrawing = () => { const g = WebGL2RenderingContext.prototype; for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) g[k] = () => {}; };
