// 自動で隠れるUI（PLAN 第6章の最小実装）。
//   ・最後の操作から5秒（起動直後だけ8秒）で、上のグループは上へ、下のグループは下へ隠れる
//   ・隠れている時に画面をタップ → 出る。ドラッグ・ピンチでは出さない
//   ・出ている時に何もない所（3D側）をタップ → すぐ隠れる
//   ・UIのボタン（ショートカット6つ・下のアイコン・上の丸ボタン）を押すとタイマーを戻す
//   ・PCでマウスを画面の上端・下端から60px以内に動かす／キーボードでUIにフォーカス → 出る
// 対象は .ui（.ui-top と .ui-bottom）。ショートカット（Muse新聞・TODO・GitHub通知・定期タスク・アップデート管理室・メモ）は .ui-bottom の中にあるので一緒に隠れる。
export function setupAutoHideUI({ enabled = true, idleMs = 5000, firstMs = 8000 } = {}) {
  const groups = [...document.querySelectorAll('.ui')];
  const stage = document.getElementById('stage');
  let timer = 0, hidden = false;

  const setHidden = h => {
    hidden = h;
    document.body.classList.toggle('ui-hidden', h);
    for (const g of groups) {
      if (h) { g.setAttribute('aria-hidden', 'true'); g.inert = true; }
      else { g.removeAttribute('aria-hidden'); g.inert = false; }
    }
  };
  const arm = (ms = idleMs) => {
    clearTimeout(timer);
    if (enabled) timer = setTimeout(() => setHidden(true), ms);
  };
  const show = () => { if (hidden) setHidden(false); arm(); };

  // ショートカットのボタン：いまは接続先が未定なので、押したことだけ小さく知らせる
  const toast = document.querySelector('.toast');
  let toastTimer = 0;
  document.querySelectorAll('[data-action]').forEach(b => b.addEventListener('click', () => {
    arm();
    if (!toast) return;
    toast.textContent = `${b.dataset.label || b.getAttribute('aria-label')}（接続はこれから）`;
    toast.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('on'), 1600);
  }));

  if (!enabled) return { show, hide: () => setHidden(true) };

  // UIの上での操作はタイマー延長
  for (const g of groups) g.addEventListener('pointerdown', () => arm());

  // 3D側：タップかドラッグかを見分ける
  let down = null, multi = false;
  stage.addEventListener('pointerdown', e => {
    if (down) multi = true; // 2本目の指＝ピンチ
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (!hidden) arm(); // カメラ操作中もタイマーは延長
  });
  addEventListener('pointerup', e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const isTap = !multi && moved < 10 && performance.now() - down.t < 350;
    down = null; multi = false;
    if (!isTap || e.target.closest?.('.ui')) return;
    if (hidden) show(); else { clearTimeout(timer); setHidden(true); }
  });
  addEventListener('pointercancel', () => { down = null; multi = false; });

  // PC：上端・下端に寄せたら出す
  addEventListener('mousemove', e => {
    if (e.clientY < 60 || e.clientY > innerHeight - 60) show();
  });
  // キーボード
  addEventListener('focusin', e => { if (e.target.closest?.('.ui')) show(); });

  arm(firstMs);
  return { show, hide: () => setHidden(true) };
}
