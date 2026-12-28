// 見本。本物のMuseとつながっていない時だけ出す。形は getroom の返事と同じで、中身はすべて作り話。
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const pad = (n) => String(n).padStart(2, '0'), W = '日月火水木金土';
export const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const label = (d) => `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${W[d.getDay()]}）`;
const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`, at = (h, m) => `${h}:${pad(m)}`;

const today = {
  general: [
    { headline: '三ツ浜の灯台、60年ぶりに点灯へ　有志が部品を一つずつ磨き直す', lead: '役目を終えていた三ツ浜の灯台が、来年2月に再び灯る見通しになった。地元の有志およそ30人が3年かけてレンズと回転台を磨き直し、先週の試験では沖合12キロから光を確かめた。点灯は土曜と日曜の夜に限る。', source: 'うみべ通信 https://example.com/lighthouse' },
    { headline: '年末の特急、30日の下りはほぼ満席　前日なら空きあり', lead: '年末の指定席は30日の下りが午前中を中心にほぼ埋まった。29日の昼すぎと31日の夕方以降はまだ余裕がある。自由席は始発駅で30分ほど並ぶ見込み。', source: 'はまかぜニュース https://example.com/express' },
    { headline: '予約した本を駅のロッカーで　市立図書館が1月から', lead: '市立図書館は1月から、予約した本を駅のロッカーで受け取れるようにする。対象は12駅で、受け取りは24時間、返却もできる。利用には図書館の番号が要る。', source: 'うみべ通信 https://example.com/library' },
    { headline: '冬のシラス、今季は平年の1.4倍　直売所は31日まで', lead: '港の水揚げは今月に入って平年の1.4倍で推移している。直売所は31日の昼まで開き、年明けは5日から。生シラスは漁に出た日だけ並ぶ。', source: 'はまかぜニュース https://example.com/shirasu' },
  ],
  ai: [
    { headline: '小型モデル「Nagi 3」公開　スマホだけで長い文書を要約', lead: '通信なしで動く小型の言語モデルが公開された。A4で40枚ほどの文書を、手元のスマホだけで1分以内に要約できるという。重みは研究と商用のどちらにも使える。', source: 'しおさいAI便り https://example.com/nagi3' },
    { headline: 'コード補助「Kaiki」、直す前に影響する範囲を図で表示', lead: '変更を加える前に、影響を受けるファイルと試験を図で見せる機能が入った。大きな変更は小さな順番に分けて提案する。', source: 'しおさいAI便り https://example.com/kaiki' },
    { headline: 'エージェントの作業記録、共通の形づくりが始まる', lead: '複数の会社のエージェントが残す作業記録を、同じ形で読めるようにする取り組みが始まった。最初の案は来月に公開される。', source: 'しおさいAI便り https://example.com/log' },
  ],
  yesterday: ['発表資料の図を3枚描き直し、本文との番号のずれをなくした。', '写真の整理を途中まで。残りは夏の分だけになった。', '自転車のライトを注文した。届くのは明後日の予定。'],
};
const before = {
  general: [
    { headline: '港の朝市、雨でも開くことに　屋根つきの通りへ移る', lead: '毎週日曜の朝市が、来月から屋根つきの通りに場所を移す。雨の日に中止が続いていたため、出店者の会が決めた。時間は6時から9時で変わらない。', source: 'うみべ通信 https://example.com/market' },
    { headline: '水族館の夜の開館、2月まで延長', lead: '金曜と土曜の夜の開館が2月末まで続く。最終の入館は20時。クラゲの部屋は照明を落とし、写真は光を使わなければ撮れる。', source: 'はまかぜニュース https://example.com/aquarium' },
  ],
  ai: [{ headline: '波の音から天気を読む研究、港で試験はじまる', lead: '浜に置いたマイクの音だけで、3時間先の風の強さを当てる試験が始まった。いまの当たる割合は8割ほど。', source: 'しおさいAI便り https://example.com/wave' }],
  yesterday: ['ゼミの発表の順番を決めた。', '部屋の棚を一段だけ空けた。'],
};
const older = {
  general: [{ headline: '海沿いの自転車道、残り4キロがつながる', lead: '工事が続いていた海沿いの自転車道が、年明けに全線でつながる。橋のたもとに空気入れと水飲み場ができる。', source: 'うみべ通信 https://example.com/bike' }],
  ai: [{ headline: '手書きの地図を読み取るモデル、無料で公開', lead: '紙に描いた地図を写真に撮ると、道と目印を分けて書き出す。学校での利用を想定している。', source: 'しおさいAI便り https://example.com/map' }],
  yesterday: ['図書館に本を4冊返した。'],
};
const old = ['予定表の色をMuseと合わせる', '写真の重複を見つける道具', '論文のPDFに見出しを付ける', '通知を夜だけまとめて受け取る', '音声の読み上げを自然にする', '調べものの出典を自動で控える', '画面の文字を選んで翻訳する', 'ファイル名の付け方をそろえる', '終わったTODOを週ごとに振り返る', '図の番号のずれを見つける'];

export const sample = () => ({
  weather: { sample: true, place: '浜松', text: 'くもり', now: 8, high: 11, low: 3, next: [{ day: '明日', text: '晴れ', high: 12, low: 2 }, { day: 'あさって', text: '晴れ', high: 13, low: 4 }] },
  newspaper: { ...today, dateLabel: label(day(0)) },
  newspaperIssues: [[0, today], [-1, before], [-2, older]].map(([n, p]) => ({ id: n + 9, dateKey: key(day(n)), dateLabel: label(day(n)), newspaper: { ...p, dateLabel: label(day(n)) } })),
  todos: [
    { id: 1, text: '年賀状を3枚だけ出す', due: md(day(1)), done: false }, { id: 2, text: '図書館に本を返す', due: md(day(-2)), done: false },
    { id: 3, text: 'ゼミ資料の図を差し替える', due: md(day(4)), done: false }, { id: 4, text: '自転車のライトを付け替える', due: '', done: false }, { id: 5, text: '冷蔵庫の中を片づける', due: '', done: true },
  ],
  memos: [{ id: 1, text: '牛乳、単三電池、ラップ', updatedAt: day(-1).toISOString() }, { id: 2, text: '灯台の点灯は2月の土日。\n寒そうなのでカイロを持っていく。', updatedAt: day(-2).toISOString() }, { id: 3, text: 'Museの部屋に置きたいもの：流木の棚、丸いランプ', updatedAt: day(-4).toISOString() }],
  github: { dateLabel: `${label(day(0))}の動き`, items: [
    { kind: 'PR', event: '返信', num: 218, repo: 'hamabe/tide-clock', time: at(4, 52), title: '満潮の時刻が日付をまたぐと1日ずれる問題を直す', by: 'sango', url: '' },
    { kind: 'Issue', event: '返信', num: 205, repo: 'hamabe/tide-clock', time: at(1, 14), title: '針の色を設定から変えられるようにしたい', by: 'namima', url: '' },
    { kind: 'PR', event: '返信', num: 77, repo: 'hamabe/shell-ui', time: at(0, 40), title: 'ボタンを長押ししたときの揺れを止める', by: 'sango', url: '' },
    { kind: 'PR', event: 'merge', num: 216, repo: 'hamabe/tide-clock', time: at(3, 30), title: '海の色を時刻に合わせて変える', by: 'namima', url: '' },
    { kind: 'PR', event: 'merge', num: 76, repo: 'hamabe/shell-ui', time: at(2, 5), title: '読み込み中の表示を波の形に替える', by: 'sango', url: '' },
    { kind: 'Issue', event: 'クローズ', num: 198, repo: 'hamabe/tide-clock', time: at(1, 2), title: '古い端末で文字が欠ける', by: 'sango', url: '' },
  ] },
  scheduled: { items: [
    { name: '朝の新聞づくり', cadence: '毎日 7:00', note: '一般とAIのニュース、昨日やったことを1号にまとめる。', status: '実行中' },
    { name: 'アップデート候補さがし', cadence: '毎日 8:00ごろ', note: '多くて5件。80点以上のときだけ知らせる。', status: '実行中' },
    { name: 'GitHubの返信チェック', cadence: '1時間おき', note: '新しい返信やマージがあったときだけ知らせる。', status: '実行中' },
  ] },
  candidates: [
    { id: 1, score: 86, fetched: key(day(0)), state: '未確認', title: 'メモを声で書き取れるようにする', summary: '話した内容をその場で文字にして、メモに残せる拡張。通信なしで動く。', merit: '歩きながらでもメモが取れる。', caution: '固有名詞は直しが要ることがある。', cost: '無料', howto: 'メモの画面にマイクのボタンを足す。', sourceName: 'しおさいAI便り', sourceUrl: 'https://example.com/voice' },
    { id: 2, score: 81, fetched: key(day(0)), state: '未確認', title: '使い終わったブランチを自動で片づける', summary: 'マージ済みのブランチを週に一度まとめて消す設定。消す前に一覧が届く。', merit: '一覧が短くなり、探しやすくなる。', caution: '残したいものは名前で除外しておく。', cost: '無料', howto: 'リポジトリの設定で週1回の予定を入れる。', sourceName: 'うみべの道具箱', sourceUrl: 'https://example.com/branch' },
    { id: 3, score: 79, fetched: key(day(-6)), state: '採用', title: '新聞に昨日やったことを載せる', summary: '前の日の作業を3行でまとめて、新聞の最後に載せる。', merit: '朝に続きから始められる。', caution: '', cost: '無料', howto: '', sourceName: '', sourceUrl: '' },
    { id: 4, score: 58, fetched: key(day(-6)), state: '見送り', title: '部屋に広告つきの音楽を流す', summary: '無料の音楽サービスを部屋で流す。', merit: '静かすぎない。', caution: '広告が入る。', cost: '無料', howto: '', sourceName: '', sourceUrl: '' },
    ...old.map((title, i) => ({ id: 10 + i, score: 76 - i * 2, fetched: key(day(-3 - i)), state: '未確認', title, summary: 'くわしい中身は、つながると入ります。', merit: '', caution: '', cost: '無料', howto: '', sourceName: '', sourceUrl: '' })),
  ],
  jobs: [
    { id: 's1', text: '年末にあいているカフェを調べて', state: 'done', at: day(0).toISOString(), doneAt: day(0).toISOString(), read: false, result: { title: '年末にあいているカフェ', body: '駅の近くで30日まであいているのは3軒でした。\n\n・灯台下珈琲 30日の17時まで\n・なみのおと 30日の20時まで\n・喫茶かもめ 31日の昼まで\n\n31日の夕方以降にあいている店は見つかりませんでした。' } },
    { id: 's2', text: 'ゼミ資料の図の番号を確認して', state: 'working', at: day(0).toISOString(), read: true, result: null },
  ],
});
