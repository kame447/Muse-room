// はじめに要るファイルを、プログラムが届く前から読み始める。index.html から、ふつうの <script> で読む。files.js と early.js がここから受け取る。
window.MUSE_GET = (() => {
  const at = window.MUSE_ROOM?.files ?? '', open = {}, get = name => (open[name] ??= fetch(at + 'models/' + name).then(async r => { if (!r.ok) throw new Error(name + ' ' + r.status); return { data: await r.arrayBuffer(), kept: false }; }));
  get.forget = name => { delete open[name]; };
  get.tidy = async () => { for (const name in open) delete open[name]; };        // 全部そろったら、手ばなす
  if (!/[?&](part|shot)=/.test(location.search)) for (const name of ['programs.bin', 'room_layout.json', 'props/props.json', 'room_ways.bin', 'room_all.glb']) get(name).catch(() => {});
  return get;
})();
