// 部屋にとどく手紙。新しい知らせが来ると、カモメが窓から来て手紙を落とす。さわるとその知らせの画面が開く。
// しばらくそのままなら、Museが拾って、テーブルかびんの所に置いておく。読むまで消えない。ページを閉じていた間の分は、はじめから部屋に落ちている。
//   const post = createPost({ life, ui, view, scene, ... });   post.update(dt);   post.touch(node, at);   post.ring();
import * as T from 'three';
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), KEY = 'muse.post', SIZE = 1.45;

export function createPost({ life, ui, scene, room, fx, box = globalThis.localStorage, wait = 55 }) {
  const { nav, rnd, range } = life.kit, letters = new Map(), nodes = [];      // key -> { key, open, item, title, object, state: 'comes' | 'lies' | 'carried' | 'kept', at, since }
  let seen = null; try { seen = JSON.parse(box?.getItem(KEY) ?? 'null'); } catch {}
  const remember = () => { try { box?.setItem(KEY, JSON.stringify(Object.fromEntries([...letters.keys()].map(k => [k, 1])))); } catch {} };

  // ---- the envelope: cream paper with a scallop seal
  let paper = null;
  function envelope() {
    if (!paper) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 180; const g = c.getContext('2d');
      g.fillStyle = '#fbf2dd'; g.fillRect(0, 0, 256, 180); g.strokeStyle = '#dcc9a4'; g.lineWidth = 3; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(0, 178); g.lineTo(104, 92); g.moveTo(256, 178); g.lineTo(152, 92); g.stroke();
      g.fillStyle = '#f5e8cb'; g.beginPath(); g.moveTo(0, 0); g.lineTo(128, 112); g.lineTo(256, 0); g.closePath(); g.fill(); g.stroke();
      g.translate(128, 104); g.fillStyle = '#e2735f'; g.beginPath(); for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 2, r = 25 + 2.4 * Math.cos(a * 9); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill();
      g.strokeStyle = '#f7b9a8'; g.lineWidth = 2.4; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(0, 14); g.lineTo(Math.sin(k * 0.45) * 19, -Math.cos(k * 0.45) * 17); g.stroke(); }
      const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
      const front = new T.MeshStandardMaterial({ map, roughness: 0.85 }), side = new T.MeshStandardMaterial({ color: 0xf3e6c8, roughness: 0.9 });
      paper = { shape: new T.BoxGeometry(0.2, 0.008, 0.14), skin: [side, side, front, side, side, side], hit: new T.BoxGeometry(0.34, 0.16, 0.3), none: new T.MeshBasicMaterial({ visible: false }) };
    }
    const o = new T.Group(), m = new T.Mesh(paper.shape, paper.skin), h = new T.Mesh(paper.hit, paper.none); m.castShadow = m.receiveShadow = true; o.add(m, h); o.name = 'letter'; h.position.y = 0.05; fx?.light?.(o); return o;
  }
  /** The creatures may bring a letter of their own. Whatever it is gets a generous place for the finger. */
  function dress(l, own = brought()) { const o = own ?? envelope(); if (!paper) envelope(); if (own && !own.getObjectByName('letter_hit')) { const h = new T.Mesh(paper.hit, paper.none); h.name = 'letter_hit'; h.position.y = 0.05; own.add(h); } o.traverse(m => { m.renderOrder = 2; }); o.userData.letter = l.key; l.object = o; nodes.push(o); return o; }
  /** One of the gull's own letters, without the flight. */
  function brought() { try { const h = life.friends?.mail?.({ at: V(1, 0, 3) }); if (!h) return null; h.cancel(); const o = h.take(); o.removeFromParent(); o.scale.setScalar(1); return o; } catch (e) { console.warn('手紙', e); return null; } }
  const drop = l => { letters.delete(l.key); const i = nodes.indexOf(l.object); if (i >= 0) nodes.splice(i, 1); if (l.object?.parent) { if (l.object.visible) life.puff(l.object); l.object.removeFromParent(); } remember(); };

  // ---- places
  const box3 = new T.Box3(), ray = new T.Raycaster(), solid = []; ray.layers.enable(1); room.traverse(o => { if (o.isMesh && !o.isInstancedMesh && /side_table|^floor|^rug|dev_bottle_sand|platform/.test(o.name + ' ' + o.parent?.name)) solid.push(o); });
  const ground = (x, z, from = 1.4) => { ray.set(V(x, from, z), V(0, -1, 0)); return ray.intersectObjects(solid, false)[0]?.point.y ?? 0; };
  const find = re => { let n = null; room.traverse(o => { if (!n && re.test(o.name)) n = o; }); return n; }, table = find(/^side_table_top/), bottle = find(/^dev_bottle\d*$/);
  const tableAt = table ? (box3.setFromObject(table), { x: T.MathUtils.lerp(box3.min.x, box3.max.x, 0.74), z: T.MathUtils.lerp(box3.min.z, box3.max.z, 0.72), y: box3.max.y }) : null;
  const bottleAt = bottle ? (box3.setFromObject(bottle), { x: box3.max.x + 0.02, z: T.MathUtils.lerp(box3.min.z, box3.max.z, 0.35) }) : null;
  /** Where a picked-up letter waits: GitHub's beside the bottle, the others on the small table by the sofa. */
  function shelf(l) {
    const gh = l.open === 'github', n = [...letters.values()].filter(o => o !== l && o.state === 'kept' && (o.open === 'github') === gh).length, turn = (gh ? 0.5 : 0.75) + (n % 2 ? -0.16 : 0.12) * (1 + n % 3);
    if (gh && bottleAt) return { at: V(bottleAt.x, ground(bottleAt.x, bottleAt.z) + 0.012 + n * 0.009, bottleAt.z), yaw: turn };
    if (tableAt) return { at: V(tableAt.x, tableAt.y + 0.006 + n * 0.009, tableAt.z), yaw: turn };
    return { at: V(1.2, 0.01 + n * 0.009, 3.2), yaw: turn };
  }
  function landing() { const p = nav.anywhere(rnd, { near: V(1.7, 0, 2.6), r: 1.1, need: 0.4 }); p.y = ground(p.x, p.z) + 0.008; return p; }
  const lay = (l, { at, yaw }, state) => { const o = l.object ?? dress(l); if (o.parent !== scene) scene.add(o); o.position.copy(at); o.rotation.set(0, yaw, 0); o.scale.setScalar(SIZE); o.visible = true; Object.assign(l, { at: at.clone(), yaw, state, since: life.time }); };

  // ---- what is unread, compared with what lies in the room
  let begun = false, waiting = [], pause = 0;
  function sync(list = ui.letters?.() ?? []) {
    const now = new Map(list.map(l => [l.key, l]));
    for (const l of [...letters.values()]) if (!now.has(l.key) && !l.demo) drop(l);
    for (const [key, l] of now) {
      if (letters.has(key)) continue;
      const n = { ...l, state: 'comes', since: life.time }; letters.set(key, n);
      if (begun) { waiting.push(n); pause = 1.6; }                                        // several that come together are one flight
      else if (!seen || seen[key]) { if (letters.size <= 6) lay(n, shelf(n), 'kept'); else n.state = 'kept'; }   // known from the last visit: where Muse put them
      else lay(n, { at: landing(), yaw: rnd() * 6 }, 'lies');                                        // came while the page was closed
    }
    remember();
  }
  const start = () => { if (begun || !ui.letters) return; sync(); begun = true; ui.on?.('letters', sync); };
  function fly(list) {
    const awake = !life.sleeping, quiet = !awake || (ui.state && ui.state !== 'watch' && ui.state !== 'choose');
    list = list.slice(0, 5); const rest = (p, yaw) => list.slice(1).forEach((l, i) => { const a = yaw + 1.2 + i * 1.5, q = V(p.x + Math.sin(a) * 0.2, 0, p.z + Math.cos(a) * 0.2); q.y = ground(q.x, q.z) + 0.006; lay(l, { at: q, yaw: yaw + (i % 2 ? -0.5 : 0.6) }, 'lies'); life.puff(l.object); });
    let trip = null; try { trip = life.friends?.mail?.({ data: list[0].key }) ?? null; } catch (e) { console.warn('カモメ', e); }
    if (trip) { trips.push({ trip, l: list[0], rest, down: 0 }); if (!quiet) { trips.at(-1).look = 0.9; } return; }
    const at = landing(); lay(list[0], { at, yaw: range(0.2, 1.2) }, 'lies'); life.puff(list[0].object); rest(at, 0.5); if (!quiet) life.react.look(() => at, 3);
  }
  const trips = [];
  function flights(dt) {
    for (let i = trips.length - 1; i >= 0; i--) {
      const t = trips[i], { trip, l } = t;
      if (t.look && trip.lookAt && !life.sleeping && !life.asked) { t.look -= dt; if (t.look < 0) { t.look = 0; if (!/eat|read/.test(life.action)) life.react.answer('surprised', 1.3); life.react.look(() => trip.lookAt ?? l.at ?? V(1, 0.5, 2), 5.5); } }
      if (trip.state === 'dropped' && (t.down += dt) > 0.55 || trip.done) {
        trips.splice(i, 1); const o = trip.take(); if (!letters.has(l.key)) { o?.removeFromParent(); continue; }       // read meanwhile
        const p = trip.spot ?? landing(); if (o) { const yaw = o.rotation.y; o.removeFromParent(); dress(l, o); lay(l, { at: V(p.x, p.y + 0.005, p.z), yaw }, 'lies'); t.rest(l.at, yaw); } else lay(l, { at: V(p.x, p.y + 0.006, p.z), yaw: 0.6 }, 'lies');
      }
    }
  }
  const me = {
    nodes, letters, sync,
    /** Where letters lie flat, for the round shadow under them. */
    flat() { const list = []; for (const l of letters.values()) if (l.object?.visible && l.at && (l.state === 'lies' || l.state === 'kept')) list.push({ x: l.at.x, y: l.at.y - 0.004, z: l.at.z, yaw: l.yaw }); return list; },
    get lying() { return [...letters.values()].filter(l => l.state === 'lies'); },
    shelf, lay,
    /** A finger on a letter: the notice opens from there. */
    touch(node, at) { let k = null; for (let o = node; o && !k; o = o.parent) k = o.userData?.letter; const l = letters.get(k); if (!l) return false; if (l.demo) drop(l); ui.open?.(l.open, { from: at, item: l.item }); return true; },
    /** A letter near a point of the screen: in the view of the whole room it is smaller than a finger. */
    at(at, locate, reach = 26) { let best = null, m = reach; for (const l of letters.values()) { if (!l.object?.visible || l.state === 'comes') continue; const p = locate(l.object.getWorldPosition(V())); const d = p ? Math.hypot(p.x - at.x, p.y - at.y) : 99; if (d < m) { m = d; best = l.object; } } return best; },
    /** For trying: the gull comes with what is unread, or with a letter of its own. */
    ring() { const list = [...letters.values()].filter(l => l.state === 'kept' || l.state === 'lies').slice(0, 1 + Math.floor(rnd() * 2)); for (const l of list) if (l.object) { const i = nodes.indexOf(l.object); if (i >= 0) nodes.splice(i, 1); l.object.removeFromParent(); l.object = null; }
      if (!list.length) { const l = { key: 'demo' + life.time, open: 'news', demo: true, state: 'comes', since: life.time }; letters.set(l.key, l); list.push(l); } for (const l of list) l.state = 'comes'; fly(list); },
    /** Before the room is shown: what is unread lies there from the start. Gives back one letter of each kind, to be drawn once in advance. */
    prepare() { start(); const l = [envelope(), brought()].filter(Boolean); return l; },
    update(dt) {
      if (!begun) { if (!ui.letters || life.time < 1.2 || (!life.friends && life.time < 40)) return; start(); return; }
      if (waiting.length && (pause -= dt) < 0 && !(life.action === 'eat' && life.party)) fly(waiting.splice(0));
      flights(dt);
      for (const l of letters.values()) if (l.state === 'lies' && l.object) { const t = (life.time - l.since) % 5.2; l.object.position.y = l.at.y + (t < 0.7 && life.time - l.since > 3 ? 0.07 * Math.abs(Math.sin(t / 0.7 * Math.PI * 2)) * (1 - t) : 0); }      // a little hop now and then: here I am
      const old = me.lying.find(l => life.time - l.since > wait); if (old && !life.wish && !life.asked && !life.sleeping && life.action !== 'letter' && !life.party) { old.since = life.time; life.request('letter', {}, { now: false }); }
    },
  };
  life.post = me;
  return me;
}
