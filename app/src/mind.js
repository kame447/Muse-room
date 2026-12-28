// Museの気持ち：眠さ、おなか、たのしさ、時刻、さっき何をしたか、から次にすることを決める。three.js は使わない。
// ------------------------------------------------------------------ ここを変えれば、ごはんの時刻が変わる
export const MEALS = [
  { name: '朝ごはん', at: '7:00', foods: { pan: 3, pancake: 3, onigiri: 2, soup: 2, cocoa: 1 } },
  { name: 'お昼ごはん', at: '12:00', foods: { onigiri: 3, soup: 2, pan: 2, corn: 2, suika: 1, pancake: 1 } },
  { name: '晩ごはん', at: '19:00', foods: { soup: 4, onigiri: 3, corn: 2, pan: 1 } },
];
export const SNACKS = { cookie: 3, dango: 3, softcream: 3, suika: 2, cocoa: 3, pan: 1 };
export const BED = { from: 22.5, to: 6.5 };          // 夜ねる時間（時）
const minutes = text => { const [h, m] = text.split(':').map(Number); return h * 60 + m; };
const day = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const chance = text => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 1000) / 1000; };   // the same all day long

export function createMind({ rnd, now = () => new Date(), keep = null, back = null }) {
  const clamp = v => Math.max(0, Math.min(100, v));
  const hour = () => { const d = now(); return d.getHours() + d.getMinutes() / 60; };
  const night = () => { const h = hour(); return h >= BED.from || h < BED.to; };
  const saved = keep?.load?.() ?? {};
  const h0 = hour();
  const need = {
    energy: night() ? 22 + rnd() * 18 : h0 < 10 ? 82 + rnd() * 15 : h0 < 15 ? 58 + rnd() * 25 : 40 + rnd() * 30,   // 元気
    food: 30 + rnd() * 35,                             // おなかのすき具合
    fun: 45 + rnd() * 40,                              // たのしさ
    company: 40 + rnd() * 40,                          // だれかといた気持ち
  };
  const later = { ...need };                           // how she would feel by now if nobody had looked
  if (back?.need) for (const k in need) if (Number.isFinite(back.need[k])) need[k] = clamp(back.need[k] + (later[k] - back.need[k]) * Math.min(1, (back.away ?? 0) / 5400));
  const past = (back?.past ?? []).map(id => ({ id, at: 0 }));      // what she did, newest first
  const nudges = {};                                   // things that just happened make some acts more likely: { id: [factor, why, until] }
  let clock = 0;
  const me = { need, past, hour, night, now };

  me.live = (dt, doing = {}) => {                      // seconds. A visit lasts minutes, so the needs move in minutes too
    clock += dt;
    const m = dt / 60;
    need.energy = clamp(need.energy + m * (doing.sleeping ? 14 : doing.resting ? 3 : doing.lively ? -5 : -2.2) * (night() && !doing.sleeping ? 1.8 : 1));
    need.food = clamp(need.food + m * (doing.sleeping ? 0.6 : 3.2));
    need.fun = clamp(need.fun + m * (doing.fun ? 9 : doing.work ? -4 : -1.6));
    need.company = clamp(need.company + m * (doing.together ? 14 : -2.4));
  };
  me.eaten = big => { need.food = clamp(need.food - (big ? 70 : 34)); need.fun = clamp(need.fun + 8); };
  me.nudge = (id, factor, why, seconds = 90) => { nudges[id] = [factor, why, clock + seconds]; };
  me.did = id => { past.unshift({ id, at: clock }); past.length = Math.min(past.length, 14); };

  /** The meal that is due now, if it has not been eaten yet today. The exact minute differs from day to day. */
  me.mealDue = () => {
    const d = now(), t = d.getHours() * 60 + d.getMinutes(), done = saved.meals?.day === day(d) ? saved.meals.done : [];
    for (const [i, meal] of MEALS.entries()) {
      const start = minutes(meal.at) + Math.round(chance(day(d) + meal.at) * 9) - 3;
      if (t >= start && t < start + 55 && !done.includes(i)) return { ...meal, index: i, late: t - start };
    }
    return null;
  };
  me.mealDone = index => { const d = now(); if (saved.meals?.day !== day(d)) saved.meals = { day: day(d), done: [] }; saved.meals.done.push(index); keep?.save?.(saved); };
  /** The page slept (another app was in front): her day went on. */
  me.pass = seconds => { if (seconds < 60) return; const h = seconds / 3600; need.energy = clamp(need.energy + h * (night() ? 9 : -5)); need.food = clamp(need.food + h * 12); need.fun = clamp(need.fun + (55 - need.fun) * Math.min(1, h)); need.company = clamp(need.company + (45 - need.company) * Math.min(1, h)); };
  /** The last meal whose time went by while nobody was looking. */
  me.missed = seconds => { const d = now(), t = d.getHours() * 60 + d.getMinutes(); return MEALS.filter(m => { const ago = t - minutes(m.at) - 60; return ago > 0 && ago * 60 < seconds; }).at(-1)?.name ?? null; };
  me.saved = saved; me.store = () => keep?.save?.(saved);
  const eatenFoods = [];
  /** What she is most likely to eat next, for fetching it ahead. */
  me.menu = () => { const h = hour(), next = MEALS.find(m => { const d = minutes(m.at) / 60 - h; return d > -0.7 && d < 1; }); const menu = next?.foods ?? SNACKS; return Object.keys(menu).sort((a, b) => menu[b] - menu[a]).slice(0, 2); };
  me.food = (menu = SNACKS, has = () => true) => { const there = Object.entries(menu).filter(([k]) => has(k)); if (there.length) menu = Object.fromEntries(there); const id = weigh(Object.entries(menu).map(([k, w]) => [k, w * (eatenFoods.includes(k) ? 0.12 : 1)])); eatenFoods.unshift(id); eatenFoods.length = Math.min(eatenFoods.length, 4); return id; };
  function weigh(list) { let sum = list.reduce((a, [, w]) => a + w, 0), r = rnd() * sum; for (const [id, w] of list) if ((r -= w) <= 0) return id; return list[list.length - 1][0]; }
  me.weigh = weigh;

  const between = (h, a, b, soft = 1) => { const d = h < a ? a - h : h > b ? h - b : 0; return Math.max(0, 1 - d / soft); };
  /** acts: { id: { base, hours?(h), need?(need), far?, night? } }. Returns { id, why }. */
  me.choose = (acts, { distance = () => 0, working = false } = {}) => {
    const h = hour(), dark = night(), list = [];
    for (const [id, act] of Object.entries(acts)) {
      if (!act.base) continue;
      let w = act.base * (act.hours?.(h, between) ?? 1) * (act.need?.(need) ?? 1), why = act.why?.(need, h);
      const ago = past.findIndex(p => p.id === id);
      w *= ago === 0 ? 0 : ago === 1 ? 0.12 : ago === 2 ? 0.35 : ago > 0 && ago < 6 ? 0.7 : 1.15;
      const kin = past.slice(0, 2).filter(p => acts[p.id]?.kind && acts[p.id].kind === act.kind).length;
      w *= [1, 0.45, 0.2][kin];
      w *= 1 - 0.35 * Math.min(1, distance(id) / 8);
      if (dark) w *= act.night ?? 0.08;
      if (working) w *= act.work ?? 0.1;
      const nudge = nudges[id];
      if (nudge && nudge[2] > clock) { w *= nudge[0]; why = nudge[1] ?? why; }
      if (w > 0) list.push([id, w, why]);
    }
    const id = weigh(list);
    return { id, why: list.find(l => l[0] === id)?.[2] ?? null, list };
  };
  /** One word for how she feels: it colours walking, faces and answers. */
  me.mood = () => (need.energy < 22 ? 'sleepy' : need.food > 82 ? 'hungry' : need.fun > 72 ? 'merry' : need.fun < 22 ? 'bored' : need.company < 18 ? 'lonely' : 'calm');
  return me;
}
