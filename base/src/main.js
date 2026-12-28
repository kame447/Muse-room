const params = new URLSearchParams(location.search);
const preview = params.has('part') || ['front','right','back','left'].includes(params.get('shot'));
try {
  if (preview) await import('./preview.js');
  else await (await import('./aquarium.js')).start(params);
  document.querySelector('#loading').remove();
} catch (error) {
  console.error(error);
  window.__error = String(error);
  document.querySelector('#loading').textContent = '読み込みに失敗しました。再読み込みしてください。';
}
