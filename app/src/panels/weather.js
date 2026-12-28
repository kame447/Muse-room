// 浜松の天気。部屋のページが外を読めない時は null を返す（うその天気は出さない）。
//   使っているのは Open-Meteo（登録いらず、送るのは浜松の緯度と経度だけ）
const WORD = (c) => (c === 0 ? '快晴' : c <= 2 ? '晴れ' : c === 3 ? 'くもり' : c <= 48 ? 'きり' : c <= 57 ? '霧雨' : c <= 67 || (c >= 80 && c <= 82) ? '雨' : c <= 77 || c === 85 || c === 86 ? '雪' : '雷雨');
export async function weather(get = globalThis.fetch) {
  try {
    const r = await get('https://api.open-meteo.com/v1/forecast?latitude=34.71&longitude=137.73&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Asia%2FTokyo&forecast_days=3'); if (!r.ok) return null;
    const { current: c, daily: d } = await r.json(), n = Math.round; return { place: '浜松', text: WORD(c.weather_code), now: n(c.temperature_2m), high: n(d.temperature_2m_max[0]), low: n(d.temperature_2m_min[0]), next: [1, 2].map((i) => ({ day: ['', '明日', 'あさって'][i], text: WORD(d.weather_code[i]), high: n(d.temperature_2m_max[i]), low: n(d.temperature_2m_min[i]) })) };
  } catch { return null; }
}
