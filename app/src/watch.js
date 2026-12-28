// 動きの番人。見えてからの絵と絵の間の時間を数え、いちばん長い止まりと、その時にしていた仕事を覚えておく（「ためす」の「この端末」に出る）。何もどこへも送らない。
//   const watch = createWatch();   watch.did('影の描き直し', () => { … });   watch.during('小物を読む', promise);   watch.beat(t) を毎コマ、watch.begin() を見えた時に
export function createWatch() {
  const jobs = [], stops = [], now = () => performance.now(); let from = 0, last = 0, drew = 0, count = 0, inFirst = 0, time = 0, slowOnes = 0, evens = [];
  const note = (a, b, name) => { if (b - a > 3) { jobs.push([a, b, name]); if (jobs.length > 60) jobs.shift(); } };
  /** What was going on between two pictures: the job that filled most of the gap. */
  function why(a, b) {
    const by = {}; for (const [x, y, name] of jobs) { const d = Math.min(b, y) - Math.max(a, x); if (d > 2) by[name] = (by[name] ?? 0) + d; }
    const best = Object.entries(by).sort((p, q) => q[1] - p[1])[0]; if (best && best[1] > (b - a) * 0.25) return best[0];
    return drew > (b - a) * 0.5 ? '動きと絵の計算' : '絵を描く部品か、ほかのアプリ';
  }
  const me = {
    did(name, job) { const a = now(); try { return job(); } finally { note(a, now(), name); } },
    during(name, p) { const a = now(); return p.finally(() => { const b = now(); if (b - a < 400) note(b - Math.min(40, b - a), b, name); }); },
    /** From here on someone is looking. */
    begin() { from = last = now(); document.fonts?.addEventListener?.('loadingdone', () => note(now() - 40, now() + 40, '字の読み込み')); },
    get age() { return from ? (now() - from) / 1000 : 0; }, skip() { last = 0; },
    beat() {
      if (!from) return; const t = now(); if (last) { const gap = t - last; count++; time += gap; if (t - from < 30000) { inFirst++; me.first = time; if (gap > 50) slowOnes++; }
        if (evens.length < 1800) evens.push(gap); if (gap > 34) { stops.push({ ms: Math.round(gap), at: Math.round((last - from) / 100) / 10, why: why(last, t), first: last - from < 30000 }); if (stops.length > 40) { let k = 0; for (let i = 1; i < stops.length; i++) if (stops[i].ms < stops[k].ms) k = i; stops.splice(k, 1); } } } last = t; drew = 0;
    },
    drew(ms) { drew += ms; }, first: 0, jobs,
    /** The first 30 seconds: pictures a second, stops longer than 50 ms, the longest ones and what they were. */
    get told() { const l = stops.filter(s => s.first).sort((a, b) => b.ms - a.ms); return { pictures: me.first ? Math.round(inFirst / me.first * 1000) : 0, over50: slowOnes, longest: l[0] ?? null, more: l.slice(1, 3), later: stops.filter(s => !s.first).sort((a, b) => b.ms - a.ms)[0] ?? null, seconds: Math.min(30, Math.round(me.age)) }; },
  };
  return me;
}
