// node まとめる.mjs          app/src/ のプログラムと見た目と three.js を、1つの room.js にまとめる。app/src/ を変えた時に動かす。はじめに1回だけ npm install
// node まとめる.mjs --check  いまの room.js が app/src/ と合っているかだけを見る
import { build } from 'esbuild'; import { existsSync, readFileSync, writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; import { join } from 'node:path';
const here = fileURLToPath(new URL('.', import.meta.url)), src = join(here, '../app/src'), read = f => readFileSync(join(src, f), 'utf8');
const SHEETS = JSON.parse(/const SHEETS = (\{.*?\});/.exec(read('space.js'))[1].replaceAll("'", '"'));
const cover = s => /<!--LOADING-->(.*?)<!--\/LOADING-->/s.exec(s)?.[1]; if (cover(readFileSync(join(src, '../index.html'), 'utf8')) !== /const COVER = `(.*?)`;/s.exec(read('space.js'))[1]) throw new Error('index.html と space.js の、待つ間の絵の所が違います');
const styles = {}; for (const [dir, names] of Object.entries(SHEETS)) styles[dir] = (await build({ stdin: { contents: names.map(n => read(`${dir}${n}.css`)).join('\n'), loader: 'css' }, minify: true, write: false, bundle: false, legalComments: 'none', charset: 'utf8' })).outputFiles[0].text;
const made = await build({ write: false, stdin: { contents: `import { openRoom as open } from './space.js';\nconst styles = ${JSON.stringify(styles)};\nexport const openRoom = o => open({ styles, ...o });`, resolveDir: src }, outfile: join(here, 'room.js'), bundle: true, format: 'esm', minify: true, target: ['es2020'], charset: 'utf8', legalComments: 'eof', nodePaths: [join(here, 'node_modules')], logLevel: 'warning',
  define: { 'import.meta.url': '"https://muse-room.invalid/src/panels/panels.js"' },      // panels/ は files の場所を使うので、ここは読まない
  banner: { js: '// Museの部屋を1つにまとめた物。もとは app/src/、作るのは スペース用/まとめる.mjs。直す時は、もとを直してまとめ直す。 Apache-2.0（three.js などは MIT。スペース用/LICENSE-three.txt）' } });
const out = join(here, 'room.js'), text = made.outputFiles[0].contents;
if (process.argv.includes('--check')) { const same = existsSync(out) && Buffer.compare(readFileSync(out), Buffer.from(text)) === 0; console.log(same ? 'room.js は app/src/ と合っています' : 'room.js が古いままです。node まとめる.mjs を動かしてください'); process.exit(same ? 0 : 1); }
writeFileSync(out, text); console.log('room.js', Math.round(text.length / 1024) + 'KB');
