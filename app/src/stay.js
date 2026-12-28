// つづきから。閉じた時の場面を覚えておき、次に開いた時はそこから始める。ほかのアプリから戻った時や、絵を描く部品（WebGL）が失われた時も、開き直さずに続ける。
//   覚える所はこのブラウザーの localStorage だけ: muse.stay（場面、見ていた所、気持ち）と muse.last（最後の絵。ページは開いた瞬間にこれを出す）。
//   覚え書きが無い時や、残せないブラウザーでは、はじめて開いた時と同じに始まる。
const STAY = 'muse.stay', LAST = 'muse.last', OFTEN = 'muse.often';
/** Which light the room has: a picture is shown again only while the light is still the same. index.html asks the same question. */
export const lightOf = h => (h < 5.2 ? 'night' : h < 7 ? 'dawn' : h < 16.4 ? 'day' : h < 18.2 ? 'evening' : h < 19.3 ? 'dusk' : 'night');
const round = (n, d = 1000) => Math.round(n * d) / d;

export function createStay({ use = true, away = null, given = null, box = globalThis.localStorage } = {}) {
  let was = null; try { was = use ? JSON.parse(box.getItem(STAY) ?? 'null') : null; } catch { /* nothing kept */ }
  if (was?.v !== 1 || !(was.at <= Date.now() + 1000)) was = null;
  if (use && given?.v === 1 && given.life && !(was?.at > given.at)) was = given;      // Museのパソコンが置いた「今の部屋」のほうが新しければ、そこから
  const me = { was, away: was ? away ?? Math.max(0, (Date.now() - was.at) / 1000) : Infinity, lost: false };

  me.watch = ({ life, view, canvas, hour, draw, wake }) => {
    let next = 6, picture = 25, kept = 0, hiddenAt = 0;
    const small = document.createElement('canvas'), g = small.getContext('2d');
    const ready = () => use && life.begun && view.mode !== 'laptop' && !me.lost; let often = false, none = true; try { often = box.getItem(OFTEN) === '1'; none = !box.getItem(LAST); } catch { /* nothing kept */ }
    const told = () => { const p = life.kit.hero.position, now = view.now; return { v: 1, at: Date.now(), light: lightOf(hour()), shape: [canvas.clientWidth, canvas.clientHeight],
      life: { x: round(p.x), z: round(p.z), yaw: round(life.kit.hero.rotation.y), posture: life.posture, seat: life.seat, act: life.action, need: life.mind.need, past: life.mind.past.slice(0, 5).map(o => o.id) },
      view: { ...view.memo(), at: now.at.toArray().map(n => round(n)), yaw: round(now.yaw), pitch: round(now.pitch), size: round(now.size) } }; };
    /** The same thing for a computer that runs the room for others: { scene, picture }. scene goes into now.json (with "picture": the picture's name), picture is a JPEG as a data address. */
    me.give = () => { draw(); return { scene: told(), picture: canvas.toDataURL('image/jpeg', 0.86) }; };
    function scene() {
      if (!ready()) return;
      try { box.setItem(STAY, JSON.stringify(told())); } catch { /* full or forbidden */ }
    }
    /** Only right after a picture has been drawn: a moment later the canvas is empty again. */
    function shrink() { const w = Math.round(Math.min(720, canvas.clientWidth * 1.6)), h = Math.round(w * canvas.clientHeight / Math.max(1, canvas.clientWidth)); if (small.width !== w || small.height !== h) { small.width = w; small.height = h; } g.drawImage(canvas, 0, 0, w, h); if (empty()) return false; kept = performance.now(); return true; }
    /** A phone gives a black picture when the page is no longer in front. That one is not worth keeping. */
    const speck = document.createElement('canvas'), s = speck.getContext('2d', { willReadFrequently: true }); speck.width = speck.height = 8;
    function empty() { s.drawImage(small, 0, 0, 8, 8); const d = s.getImageData(0, 0, 8, 8).data; let low = 255, high = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; low = Math.min(low, v / 3); high = Math.max(high, v / 3); } return high - low < 12; }
    const put = data => { try { if (data.length < 900000) box.setItem(LAST, data); } catch { try { box.removeItem(LAST); } catch {} } };
    /** After each drawn picture. */
    me.tick = dt => {
      if ((next -= dt) < 0) { next = 8; scene(); }
      const p = life.kit.hero.position, stands = p.distanceToSquared(was0) < 1e-8; was0.copy(p); quiet = stands && view.moving < 0.02 ? quiet + dt : 0;
      if (often && (picture -= dt) < 0 && !me.covered && ready() && quiet > 1.5) { picture = 120; aside(); }      // only where the picture on leaving once came out empty; at a moment when she stands or sits still
    };
    // ---- the picture is made smaller and written as JPEG by a Worker: here only a copy is taken, so nothing stops
    let hand = null, done = null; const was0 = life.kit.hero.position.clone(); let quiet = 0;
    function helper() {
      if (hand !== null) return hand; hand = false;
      try {
        if (!globalThis.OffscreenCanvas || !globalThis.createImageBitmap) return hand;
        const work = async ({ data: { bitmap, w, h } }) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(bitmap, 0, 0, w, h); bitmap.close();
          const t = new OffscreenCanvas(8, 8), s = t.getContext('2d'); s.drawImage(c, 0, 0, 8, 8); const d = s.getImageData(0, 0, 8, 8).data; let low = 999, high = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; low = Math.min(low, v); high = Math.max(high, v); }
          self.postMessage(high - low < 12 ? null : new FileReaderSync().readAsDataURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }))); };
        hand = new Worker(URL.createObjectURL(new Blob([`onmessage=${work}`], { type: 'text/javascript' }))); hand.onmessage = e => { done?.(); if (e.data) { kept = performance.now(); put(e.data); } }; hand.onerror = () => { hand = false; };
      } catch { hand = false; } return hand;
    }
    function aside() {
      scene(); const w = Math.round(Math.min(720, canvas.clientWidth * 1.6)), h = Math.round(w * canvas.clientHeight / Math.max(1, canvas.clientWidth)), to = helper();
      if (to) { let copy; try { copy = createImageBitmap(canvas, { resizeWidth: w, resizeHeight: h }); } catch { copy = createImageBitmap(canvas); } me.busy?.(copy); return copy.then(bitmap => new Promise(r => { done = r; to.postMessage({ bitmap, w, h }, [bitmap]); })).catch(() => { hand = false; }); }
      if (shrink()) small.toBlob(b => { if (!b) return; const r = new FileReader(); r.onload = () => put(r.result); r.readAsDataURL(b); }, 'image/jpeg', 0.8);
    }
    /** What was seen last also lies behind the canvas: should the phone empty the canvas while the page sleeps, that is what shows, not the bare page. */
    const behind = () => { if (small.isConnected) return; small.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none'; small.setAttribute('aria-hidden', 'true'); canvas.before(small); };
    const leave = () => { if (hiddenAt) return; hiddenAt = Date.now(); if (!ready()) return; scene(); if (!me.covered && performance.now() - kept > 2500) { try { draw(); if (!shrink()) draw(); if (shrink()) { put(small.toDataURL('image/jpeg', 0.8)); behind(); } else box.setItem(OFTEN, '1'); } catch { /* the drawing part is already gone */ } } };
    const back = () => { if (!hiddenAt) return; const gone = (Date.now() - hiddenAt) / 1000; hiddenAt = 0; next = 5; life.mind.pass?.(gone); wake(gone); if (me.lost) hurry(); };
    document.addEventListener('visibilitychange', () => (document.hidden ? leave() : back())); addEventListener('pagehide', leave); addEventListener('pageshow', back);

    /** Where the picture on leaving came out empty: one while the cover still hides the room (right after a drawing). */
    me.first = () => (use && none && often ? aside() : null);

    // ---- the browser may take the drawing part away while the page sleeps. The last picture stands in until it is back
    let cover = null, limit = 0;
    const hurry = () => { clearTimeout(limit); limit = setTimeout(() => { if (!me.lost || document.hidden) return; try { if (sessionStorage.getItem('muse.again')) return; sessionStorage.setItem('muse.again', '1'); location.reload(); } catch {} }, 6000); };
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault(); if (me.lost) return; me.lost = true;
      let last = null; try { last = box.getItem(LAST); } catch {} const still = last ?? globalThis.MUSE_STILL; if (still) { cover = new Image(); cover.alt = ''; cover.src = still; cover.style.cssText = 'position:absolute;inset:0;z-index:2;width:100%;height:100%;object-fit:' + (last ? 'cover' : 'contain') + ';pointer-events:none;transition:opacity .5s'; canvas.after(cover); }
      if (!document.hidden) hurry();
    });
    canvas.addEventListener('webglcontextrestored', () => { clearTimeout(limit); setTimeout(() => { me.lost = false; me.renew?.(); const c = cover; cover = null; if (c) { c.style.opacity = 0; setTimeout(() => c.remove(), 600); } }, 0); });      // three.js has its own turn first
  };
  me.tick = () => {};
  return me;
}
