// panels/ がまだ無い時の、いちばん簡単な画面。行動の一行と、ふきだしだけ。
export function createPanels({ root, room }) {
  const line = document.querySelector('.log') ?? root.appendChild(document.createElement('p')), bubble = root.appendChild(document.createElement('p'));
  bubble.className = 'plain-bubble'; bubble.style.cssText = 'position:fixed;z-index:9;margin:0;padding:.4em .9em;border-radius:1.2em;background:#fffdf7ee;color:#24423f;font:500 15px/1.5 sans-serif;pointer-events:none;transform:translate(-50%,-100%);opacity:0;transition:opacity .25s;white-space:nowrap';
  let left = 0; const place = () => { const p = room.locate('muse'); if (p) { bubble.style.left = p.x + 'px'; bubble.style.top = p.y + 'px'; } if (performance.now() > left) bubble.style.opacity = 0; requestAnimationFrame(place); }; place();
  const state = 'watch';
  const by = (label, f) => { const b = document.querySelector(`.icons [aria-label^="${label}"]`); if (b) b.onclick = f; };
  by('呼ぶ', () => room.act('call')); by('ごはん', () => room.act('meal')); by('カメラ', () => room.act('camera')); by('泡', () => room.act('bubbles'));
  document.body.classList.add('show-ui');
  return { state, waiting: null, sky: null, tap() {}, touching() {}, open() {}, close() {}, notice() {}, weather() {}, on() {}, say(text, seconds) { bubble.textContent = text; bubble.style.opacity = 1; left = performance.now() + (seconds ?? Math.max(2.2, 1.2 + text.length * 0.16)) * 1000; }, log(text) { line.textContent = text; line.hidden = false; } };
}
