// 論文置き場の全文直訳。本文は各論文のフォルダの paper-ja.md、図は figs/ に置き、開いた時だけ読む。
// 本文に節ごとの解説（[[EXPLAIN]] から [[/EXPLAIN]]）がある論文は、explain: true を付けると、解説を隠すボタンが出る。
export const PAPERS = [
  { id: 'firefly', dir: 'paper', title: '蛍効果：マルチエージェントLLMにおける時間的同期の創発', sub: 'arXiv:2612.46851v1（2026年12月29日）・全文直訳・図18点', note: 'LLMエージェントが「いつ行動するか」で同期してしまう現象を、蛍の自発的同期になぞらえて調べた論文。' },
];
// 一段組で出す（スマホで二段組は読みにくいため）。
// 大きい図・表は全幅、小さい図は自然な幅で中央に置く。
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// この論文の記事かどうか（新聞の実データの見出しと出典で見分ける）
export const isPaper = (n) => /今日の論文/.test(n?.headline ?? '') && /2612\.46851/.test(n?.source ?? '');

// 全幅で出す図（横に長いもの）。それ以外は自然な幅で置く
const WIDE = /explain-figs\/|teaser|pop_ridges|flash_fireflies|crowd_grid|pop_daily|pop_mixed|crowd_tasks|figs\/fig\d+\.png/;

const inline = (s) => esc(s)
  .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
  .replace(/(^|[\s（(])(https?:\/\/[^\s）)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\$([^$]+)\$/g, '<i class="math">$1</i>');

/** 直訳の markdown を、一段組の紙面の HTML にする。base は panels/ の場所 */
export function paperHtml(md, base = '', dir = 'paper') {
  const out = [];
  const lines = String(md).split('\n');
  let para = [], list = null, table = null, explain = null;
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
    if (line === '[[EXPLAIN]]') { flush(); explain = []; continue; }
    if (line === '[[/EXPLAIN]]') { if (explain) out.push(`<aside class="explain"><b class="explain-tag">解説</b>${explain.map((x) => `<p>${inline(x)}</p>`).join('')}</aside>`); explain = null; continue; }
    if (explain) { if (line) explain.push(line); continue; }
    const tab = /^\[\[TABLE caption=(.*)\]\]$/.exec(line);
    if (fig) {
      flush();
      const [, file, caption] = fig;
      out.push(`<figure class="pfig${WIDE.test(file) ? ' wide' : ''}"><img src="${base}${dir}/${esc(file)}" alt="${esc(caption)}" loading="lazy"><figcaption>${inline(caption)}</figcaption></figure>`);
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

const cache = {};
/** 全文を読んで HTML にする（論文ごとに1回だけ）。読めなければ null */
export async function loadPaper(base = '', id = 'firefly') {
  const paper = PAPERS.find((x) => x.id === id) ?? PAPERS[0];
  if (cache[paper.id]) return cache[paper.id];
  try {
    const r = await fetch(`${base}${paper.dir}/paper-ja.md`);
    if (!r.ok) return null;
    cache[paper.id] = paperHtml(await r.text(), base, paper.dir);
    return cache[paper.id];
  } catch { return null; }
}
