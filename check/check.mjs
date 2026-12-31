// 入れたあとの部屋が、ちゃんと開くかを調べる。
//   すること: 書いたアドレスを、画面を出さない Chromium で開く。家具、Muse、生き物、6つの画面が出るかを見て、いまいるフォルダーに絵（muse-room-check.png）を1枚残す。
//   しないこと: 部屋のファイルを書きかえない。何かを取り込んだり、動かしたままにしたりしない。外とのやりとりは、開いた部屋がいつもする物（three.js、場所を決めてある時の天気、つないである時の本物のデータ）だけ。
//   node check/check.mjs http://127.0.0.1:8010/ <部屋のフォルダー>
// Playwright は <部屋のフォルダー>/tools/node_modules/playwright-core を使う（src/record.mjs と同じ）。ほかの所にある時は PLAYWRIGHT に index.mjs の場所、CHROMIUM_PATH に Chromium の場所を書く。
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [address = 'http://127.0.0.1:8010/', app = '.'] = process.argv.slice(2);
const place = [process.env.PLAYWRIGHT, resolve(app, 'tools/node_modules/playwright-core/index.mjs')].find(p => p && existsSync(p));
if (!place) { console.error('playwright-core が見つかりません。PLAYWRIGHT=<index.mjs の場所> を付けて、もう一度動かしてください。'); process.exit(2); }
const { chromium } = await import(pathToFileURL(resolve(place)).href);
const cached = homedir() + '/.cache/ms-playwright/chromium-1148/chrome-linux/chrome';
// Chromium は、開いたページをサンドボックスの中で動かす。root では Chromium がそれを使えないので、その時だけ外す。ほかの時に外すのは、CHROMIUM_SANDBOX=0 と書いた時だけ
const root = process.getuid?.() === 0, chromiumSandbox = !root && process.env.CHROMIUM_SANDBOX !== '0';
if (!chromiumSandbox) console.log(`知らせ: ${root ? 'root で動いているので' : 'CHROMIUM_SANDBOX=0 なので'}、Chromium をサンドボックスなしで開きます`);
// args は、GPUのない機械でも3Dを描けるように、CPUで描かせる
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || (existsSync(cached) ? cached : undefined), chromiumSandbox, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-gl=angle'] }).catch(e => {
  if (!chromiumSandbox || !/sandbox/i.test(e.message.split('Call log')[0])) throw e;
  console.error('この機械では、Chromium のサンドボックスを使えません。開くのが自分で配っている部屋だけなら、CHROMIUM_SANDBOX=0 を前に付けると、サンドボックスなしで調べられます。'); process.exit(2);
});
let bad = 0;
const say = (ok, text) => { if (!ok) bad++; console.log((ok ? 'OK   ' : 'だめ ') + text); };
const SLOWER = /models\/(room_ways|programs|gull)\.bin/;        // 先に計算しておいた物。なくても動く
const OPTIONAL = /muse-status\.json|muse-place\.json|vendor\/three\/three\.module\.js|api\.open-meteo\.com|favicon/;
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true }), errors = [], missing = [], slower = new Set();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400 && SLOWER.test(r.url())) slower.add(new URL(r.url()).pathname.split('/').pop()); else if (r.status() >= 400 && !OPTIONAL.test(r.url())) missing.push(r.status() + ' ' + r.url()); });
  page.on('requestfailed', r => { if (!OPTIONAL.test(r.url())) missing.push('届かない ' + r.url()); });

  // still=1: 1コマずつ、頼んだ時だけ描く。GPUのない機械でも重くならない
  const url = new URL(address); url.searchParams.set('still', '1'); url.searchParams.set('hair', '3'); url.searchParams.set('at', '2026-12-28T12:00:00');
  console.log('開いています:', url.href);
  await page.goto(url.href, { waitUntil: 'commit', timeout: 60000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000, polling: 500 });
  const failed = await page.evaluate(() => window.__error);
  say(!failed, '部屋が開いた' + (failed ? ': ' + failed : ''));
  if (!failed) {
    const r = await page.evaluate(() => {
      const M = window.MUSE, drawn = o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
      for (let i = 0; i < 20; i++) M.life.update(0.1); M.view.whole(); for (let i = 0; i < 60; i++) M.view.update(0.1); M.frame(0.02); M.frame(0.02);
      const room = ['floor', 'bed', 'sofa', 'aquarium', 'pc_screen'].filter(n => { let hit = false; M.scene.traverse(o => { if (o.name.startsWith(n)) hit = true; }); return !hit; });
      const k = document.createElement('canvas'); k.width = k.height = 60; const g = k.getContext('2d'); g.drawImage(M.renderer.domElement, 0, 0, 60, 60); const px = g.getImageData(0, 0, 60, 60).data, tones = new Set(); for (let i = 0; i < px.length; i += 4) tones.add((px[i] >> 4) + ',' + (px[i + 1] >> 4) + ',' + (px[i + 2] >> 4));
      const actors = Object.values(M.life.friends?.actors ?? {}), kinds = new Set((M.life.friends?._world?.agents ?? []).map(a => a.kind));
      return { room, muse: drawn(M.life.kit.hero), clips: Object.keys(M.life.body.clips ?? {}).length || M.rig.clips?.length || Object.keys(M.rig.clips ?? {}).length, doing: M.life.line, friends: M.life.friends?.all?.length ?? actors.length, kinds: [...kinds], tones: tones.size, link: M.link?.online ?? false };
    });
    say(!r.room.length, '家具がある' + (r.room.length ? '（ない物: ' + r.room.join(', ') + '）' : ''));
    say(r.muse, 'Museがいる' + (r.doing ? `（いま: ${r.doing}）` : ''));
    say(r.kinds.length >= 7, `海の生き物が${r.kinds.length}種類、${r.friends}匹いる`);
    say(r.tones > 40, `絵が描けている（色の数 ${r.tones}）`);
    await page.waitForFunction(() => !document.querySelector('#loading'), null, { timeout: 20000 }).catch(() => {});
    say(await page.evaluate(() => !document.querySelector('#loading')), '待つ間の絵が消えた');
    const names = { news: 'Muse新聞', todo: 'TODO', github: 'GitHub通知', routine: '定期タスク', updates: 'アップデート管理室', memo: '論文置き場' };
    await page.evaluate(() => window.MUSE.ui.tap()); await page.waitForTimeout(900);
    const buttons = await page.evaluate(() => [...new Set([...document.querySelectorAll('.tide [data-open]')].map(b => b.dataset.open))]);
    say(Object.keys(names).every(n => buttons.includes(n)), `6つのボタンが出る（${buttons.map(n => names[n] ?? n).join('、')}）`);
    for (const [n, ja] of Object.entries(names)) {
      await page.evaluate(n => window.MUSE.ui.open(n, { from: { x: 195, y: 400 } }), n); await page.waitForTimeout(700);
      const text = await page.evaluate(() => { const s = document.querySelector('.sheet'); return s && !s.hidden ? s.innerText.trim().length : 0; });
      say(text > 20, `${ja}が開く`); await page.evaluate(() => window.MUSE.ui.close()); await page.waitForTimeout(500);
    }
    const long = await page.evaluate(async () => { const v = window.MUSE.ui.voice; if (!v) return null; v.say('海の図鑑を読んでるよ。サンゴは小さな生き物の集まりなんだって。\n'.repeat(12), 30); await new Promise(r => setTimeout(r, 1500)); const w = document.querySelector('.words'), ok = v.long && w.scrollHeight > w.clientHeight + 40; v.hush(); return ok; });
    if (long !== null) say(long, '長い返事が、吹き出しの中で送って読める'); await page.waitForTimeout(500);
    await page.evaluate(() => { window.MUSE.view.whole(); for (let i = 0; i < 60; i++) window.MUSE.view.update(0.1); window.MUSE.frame(0.02); window.MUSE.frame(0.02); });
    await page.screenshot({ path: 'muse-room-check.png', timeout: 120000 }); console.log('絵:', resolve('muse-room-check.png'));
    const spot = await page.evaluate(async () => { const p = await (window.MUSE.place ?? (await import(new URL('src/panels/weather.js', location.href).href)).place)(), s = window.MUSE.ui.sky; return { ...p, sky: s ? `${s.place}（${s.text} ${s.now}°）` : '', given: !!s && s.place !== p.name }; });
    if (spot.given) console.log(`天気: ${spot.sky} getroom の返事の天気です。muse-place.json は使っていません`);
    else if (spot.ok) console.log(spot.sky ? `天気の場所: ${spot.sky}` : `天気の場所: ${spot.name}（書き方は合っていますが、天気がまだ届きません。api.open-meteo.com につながるかを見てください）`);
    else if (spot.empty) console.log(`天気の場所: まだ決めていません（${spot.why}。決めるまで天気は出ません）`);
    else say(false, `天気の場所: ${spot.why}`);
    console.log('本物のデータ:', r.link ? 'つながっています' : 'まだです（見本が出ます。つなぎ方は app/つなぎ方.md にあります）');
  }
  say(!errors.length, 'プログラムの間違いがない' + (errors.length ? ':\n     ' + [...new Set(errors)].slice(0, 8).join('\n     ') : ''));
  if (slower.size) console.log(`知らせ: ${[...slower].join('、')} がありません。部屋は動きますが、開くのが少しおそくなります`);
  say(!missing.length, '足りないファイルがない' + (missing.length ? ':\n     ' + [...new Set(missing)].slice(0, 12).join('\n     ') : ''));
} finally { await browser.close(); }
console.log(bad ? `だめな所が ${bad} つあります。README の「うまくいかない時」を見てください。` : 'ぜんぶ大丈夫です'); process.exit(bad ? 1 : 0);
