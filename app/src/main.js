const params = new URLSearchParams(location.search);
const el = document.querySelector('#loading');
const preview = params.has('part') || ['front','right','back','left'].includes(params.get('shot'));
try {
  if (preview) await import('./preview.js');
  else await (await import('./aquarium.js')).start(params);
  if (preview) el.remove(); else { el.classList.add('gone'); setTimeout(() => el.remove(), 900); }      // 部屋がすっかりできてから、一度にふわっと出す
} catch (error) {
  console.error(error);
  window.__error = String(error);
  el.classList.add('failed'); el.querySelector('.sea')?.remove(); el.querySelector('p').textContent = '読み込みに失敗しました。再読み込みしてください。';
}
