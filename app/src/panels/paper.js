// 今日の論文の全文直訳（蛍効果、arXiv:2612.46851v1、CC BY 4.0）。
// 本文は paper/paper-ja.md、図は paper/figs/ に置き、開いた時だけ読む。
// 新聞の前画面として二段組で出す。題名・出典・見出しは全幅、
// 図・表は段内に収まるものは段内、大きいものは全幅（column-span: all）。
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// この論文の記事かどうか（新聞の実データの見出しと出典で見分ける）
export const isPaper = (n) => /今日の論文/.test(n?.headline ?? '') && /2612\.46851/.test(n?.source ?? '');

// 全幅で出す図（横に長いもの）。それ以外は段の中に置く
const WIDE = /teaser|pop_ridges|flash_fireflies|crowd_grid|pop_daily|pop_mixed|crowd_tasks/;

const inline = (s) => esc(s)
  .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
  .replace(/(^|[\s（(])(https?:\/\/[^\s）)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\$([^$]+)\$/g, '<i class="math">$1</i>');

/** 直訳の markdown を、二段組の紙面の HTML にする。base は panels/ の場所 */
export function paperHtml(md, base = '') {
  const out = [];
  const lines = String(md).split('\n');
  let para = [], list = null, table = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<ul>${list.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`); list = null; } };
  const flushTable = () => {
    if (!table) return;
    const rows = table.rows.map((r) => r.split('|').map((c) => c.trim()));
    const cols = Math.max(...rows.map((r) => r.length));
    const wide = cols > 4 || rows.some((r) => r.some((c) => c.length > 42));
    const head = rows[0], body = rows.slice(1);
    out.push(`<figure class="ptab${wide ? ' wide' : ''}"><div class="tscroll"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><figcaption>${inline(table.caption)}</figcaption></figure>`);
    table = null;
  };
  const flush = () => { flushPara(); flushList(); flushTable(); };

  for (const raw of lines) {
    const line = raw.trim();
    const fig = /^\[\[FIGURE file=(\S+) caption=(.*)\]\]$/.exec(line);
    const tab = /^\[\[TABLE caption=(.*)\]\]$/.exec(line);
    if (fig) {
      flush();
      const [, file, caption] = fig;
      out.push(`<figure class="pfig${WIDE.test(file) ? ' wide' : ''}"><img src="${base}paper/${esc(file)}" alt="${esc(caption)}" loading="lazy"><figcaption>${inline(caption)}</figcaption></figure>`);
    } else if (tab) {
      flush(); table = { caption: tab[1], rows: [] };
    } else if (line === '[[/TABLE]]') {
      flushTable();
    } else if (table) {
      if (line) table.rows.push(line);
    } else if (!line) {
      flushPara(); flushList();
    } else if (/^#{1,4} /.test(line)) {
      flush();
      const level = line.match(/^#+/)[0].length, text = line.replace(/^#+ /, '');
      out.push(`<h${Math.min(level + 1, 5)} class="ph">${inline(text)}</h${Math.min(level + 1, 5)}>`);
    } else if (/^(-{3,}|\*{3,})$/.test(line)) {
      flush(); out.push('<hr>');
    } else if (/^[-*] /.test(line)) {
      flushPara(); (list ??= []).push(line.replace(/^[-*] /, ''));
    } else if (/^\d+[.)] /.test(line)) {
      flushPara(); (list ??= []).push(line.replace(/^\d+[.)] /, ''));
    } else {
      flushList(); para.push(line);
    }
  }
  flush();
  return `<article class="paper-full">${out.join('\n')}</article>`;
}

let cache = null;
/** 全文を読んで HTML にする（1回だけ）。読めなければ null */
export async function loadPaper(base = '') {
  if (cache) return cache;
  try {
    const r = await fetch(`${base}paper/paper-ja.md`);
    if (!r.ok) return null;
    cache = paperHtml(await r.text(), base);
    return cache;
  } catch { return null; }
}
