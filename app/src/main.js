// 部屋を開く。index.html と space.js が読む。
const params = new URLSearchParams(location.search), el = document.querySelector('#loading');
const part = params.has('part') || ['front', 'right', 'back', 'left'].includes(params.get('shot')), old = './preview.js';      // preview.js は、前の部屋のアプリにだけある
async function open() {
  try {
    if (part) await import(/* @vite-ignore */ old);
    else await (await import('./aquarium.js')).start(params);
    if (part) el.remove(); else { el.classList.add('gone'); setTimeout(() => el.remove(), 900); }      // 部屋がすっかりできてから、一度にふわっと出す
  } catch (error) {
    console.error(error);
    window.__error = String(error);
    el.classList.add('failed'); el.querySelector('.sea')?.remove(); el.querySelector('p').textContent = '読み込みに失敗しました。再読み込みしてください。';
  }
}
export const opened = open();
