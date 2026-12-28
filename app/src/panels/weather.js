// 窓の外の天気。どこの天気かは、index.html の隣の muse-place.json に書く（プログラムには書かない）。
//   { "name": "東京", "latitude": 35.68, "longitude": 139.77, "timezone": "Asia/Tokyo" }   timezone は "" なら、緯度と経度から決まる
//   まだ空の時、ファイルがない時、こわれている時は、どこにも問い合わせずに null を返す。天気は出ない（うその天気も出さない）。
//   使っているのは Open-Meteo（登録いらず、送るのは緯度と経度と timezone だけ。name は送らない）。無料で使えるのは、商用でない時だけ
//   天気を出す所のそばに CREDIT を出すのは、Open-Meteo の決まり（https://open-meteo.com/en/licence）。消さない
const FILE = 'muse-place.json';
export const CREDIT = '<a class="by" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather data by Open-Meteo.com</a>';
const WORD = (c) => (c === 0 ? '快晴' : c <= 2 ? '晴れ' : c === 3 ? 'くもり' : c <= 48 ? 'きり' : c <= 57 ? '霧雨' : c <= 67 || (c >= 80 && c <= 82) ? '雨' : c <= 77 || c === 85 || c === 86 ? '雪' : '雷雨');
const blank = (v) => v === undefined || v === null || v === '';
const number = (v, most) => typeof v === 'number' && Math.abs(v) <= most;
const zone = (z) => { try { new Intl.DateTimeFormat('ja', { timeZone: z }); return true; } catch { return false; } };

/** 決めてある場所を読む。使えれば { ok: true, name, latitude, longitude, timezone }、だめなら { ok: false, empty, why }（empty は、まだ決めていないだけの時） */
export async function place(get = globalThis.fetch) {
  const no = (why, empty = false) => ({ ok: false, empty, why });
  let p; try { const r = await get(FILE, { cache: 'no-store' }); if (!r.ok) return no(`${FILE} がありません`, true); p = JSON.parse(await r.text()); } catch { return no(`${FILE} を JSON として読めません`); }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return no(`${FILE} の形が違います`);
  const { name, latitude, longitude, timezone } = p;
  if ([name, latitude, longitude, timezone].every(blank)) return no(`${FILE} がまだ空です`, true);
  if (typeof name !== 'string' || !name.trim()) return no('name に、場所の名前を書いてください');
  if (!number(latitude, 90)) return no('latitude は、-90から90の数字で書いてください（" は付けません）');
  if (!number(longitude, 180)) return no('longitude は、-180から180の数字で書いてください（" は付けません）');
  if (!blank(timezone) && !(typeof timezone === 'string' && zone(timezone))) return no('timezone は、"Asia/Tokyo" のように書くか、"" にしてください');
  return { ok: true, name: name.trim(), latitude, longitude, timezone: blank(timezone) ? 'auto' : timezone };
}

export async function weather(get = globalThis.fetch) {
  try {
    const p = await place(get); if (!p.ok) return null;
    const r = await get(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=${encodeURIComponent(p.timezone)}&forecast_days=3`); if (!r.ok) return null;
    const { current: c, daily: d } = await r.json(), n = Math.round; return { place: p.name, text: WORD(c.weather_code), now: n(c.temperature_2m), high: n(d.temperature_2m_max[0]), low: n(d.temperature_2m_min[0]), next: [1, 2].map((i) => ({ day: ['', '明日', 'あさって'][i], text: WORD(d.weather_code[i]), high: n(d.temperature_2m_max[i]), low: n(d.temperature_2m_min[i]) })) };
  } catch { return null; }
}
