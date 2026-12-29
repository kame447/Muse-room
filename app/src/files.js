// モデルを読む所。models/ の *.glb は gzip で小さくしてあるので、ここで広げてから three に渡す（広げていない glb もそのまま読める）。
//   const files = createFiles();   await files.glb('muse.glb');   await files.json('room_layout.json');
// ページでは、前に読んだファイルをブラウザーに残しておき、次に開く時はそこから出す（window.MUSE_FILES に中身の印がある時だけ）。
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

async function widen(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buffer;
  if (globalThis.DecompressionStream) { try { return await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); } catch { /* the slower way below */ } }
  const { gunzipSync } = await import('three/addons/libs/fflate.module.js'), out = gunzipSync(b);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

export function createFiles({ base = (globalThis.MUSE_ROOM?.files ?? '') + 'models/' } = {}) {      // MUSE_ROOM.files: ほかのページの中で開く時の、ファイルの置き場（space.js）
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const count = { bytes: 0, kept: 0, files: 0 }, sizes = {};
  // index.html may have begun to fetch before this module arrived (window.MUSE_GET); otherwise a plain fetch
  const plain = async name => { const r = await fetch(base + name); if (!r.ok) throw new Error(name + ' ' + r.status); return { data: await r.arrayBuffer(), kept: false }; };
  async function bytes(name, again = 2) {
    try { const { data, kept } = await (globalThis.MUSE_GET ?? plain)(name); count.files++; sizes[name] = data.byteLength; count[kept ? 'kept' : 'bytes'] += data.byteLength; return data; }
    catch (e) { if (!again) throw e; await new Promise(r => setTimeout(r, 900)); globalThis.MUSE_GET?.forget?.(name); return bytes(name, again - 1); }
  }
  const text = new TextDecoder();
  return {
    count, loader, bytes, size: name => sizes[name],
    raw: async name => widen(await bytes(name)),
    json: async name => JSON.parse(text.decode(await widen(await bytes(name)))),
    glb: async name => loader.parseAsync(await widen(await bytes(name)), base),
    async picture(name) {
      const blob = new Blob([await bytes(name)], { type: 'image/webp' });
      try { return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); } catch { /* an older browser */ }
      const url = URL.createObjectURL(blob), img = new Image(); img.src = url; await img.decode(); return img;
    },
  };
}
