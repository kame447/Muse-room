// Museのことば。吹き出しに出る短いひとこと。小さくておっとりした亀の話し方で、同じ言葉が続かないように選ぶ。
//   line(場面) … その場面のひとこと   reply(文) … 話しかけられた時の返事 { text, face, gesture?, wish?, wave?, need? }
//   本物のMuse（エージェント）とつながっている時の返事は link.js が受け取り、ここはつながっていない時と、すぐ返すひとことを受け持つ。
import { MEALS } from './mind.js';

export const NAMES = { crab: 'カニ', hermit_crab: 'ヤドカリ', starfish: 'ヒトデ', jellyfish: 'クラゲ', fish: '小魚', seahorse: 'タツノオトシゴ', garden_eel: 'チンアナゴ' };

const LINES = {
  itadakimasu: ['いただきます', 'いただきまーす', 'わあ、いただきます', 'おいしそう'],
  gochisou: ['ごちそうさま', 'おいしかったぁ', 'ふう、まんぷく', 'ごちそうさまでした'],
  hungry: ['おなかすいたなぁ', 'なにか食べよっと', 'おやつ、おやつ', 'ぐぅって鳴っちゃった'],
  mealtime: ({ name = 'ごはん' } = {}) => [`${name}だ！`, `${name}の時間だよ`, `まってました、${name}`, `${name}、なにかな`],
  given: ['くれるの？ ありがとう', 'わぁ、うれしい', 'ちょうど食べたかったの', 'やったぁ'],
  more: ['もうひとつだけ', 'まだ入るかも', 'おかわり、いいよね'],
  full: ['いま食べてるよぉ', 'もぐもぐ、まってね', 'これを食べてからね'],
  stuck: ['うーん', 'どうしようかな', 'むずかしいなぁ', 'あれれ？'],
  solved: ['わかった！', 'できた！', 'ひらめいた', 'これだ！'],
  workdone: ['おわったよ', 'できあがり！', 'ふう、おしごと完了'],
  goodnight: ['ねむたいなぁ', 'おやすみ…', 'そろそろねるね', 'ふわぁ、もうねる'],
  sleeptalk: ['むにゃ…', 'もう食べられないよ…', 'すぅ…', 'まってぇ、おさかな…', 'ぷかぷか…', 'パンが…おおきい…'],
  wake: ['ん…おはよう', 'よくねたぁ', 'あれ、いま何時？', 'おはよぉ'],
  dozed: ['はっ、ねてない！', 'ね、ねてないよ', 'どこまで読んだっけ'],
  welcome: ({ meal, did } = {}) => { const DID = { read: '絵本を読んでたの', window: '海をながめてたの', aquarium: '水そうを見てたの', stroll: 'おさんぽしてたの', water: 'お花にお水をあげてたの', ball: 'ボールであそんでたの', beach: '貝がらさがしてたの', work: 'おしごとしてたの' }; return ['おかえり', 'おかえりぃ', ...(meal ? [`おかえり、${meal}おいしかったよ`] : []), ...(DID[did] ? [`おかえり、${DID[did]}`, `あ、おかえり。${DID[did]}`] : [])]; },
  boat: ['おーい', 'ヨットさーん', 'いってらっしゃーい', '波がきれいだねぇ'],
  conch: ['ざざーんって聞こえる', '海の音だ', 'なつかしい音', 'だれかの声がするかも'],
  missed: ['あっ', 'まってぇ', 'ころころ…'],
  pop: ['ぱちんっ', 'わっ、はじけた', 'あらら'],
  dizzy: ['ぐるぐるするぅ', 'おへやがまわってる', 'まわりすぎた…'],
  taste: ['ん、おいしい', 'もうちょっと塩かな', 'いいにおい', 'できたかな'],
  plant: ['おおきくなぁれ', 'のどかわいてたね', 'はっぱ、ぴかぴか', 'またあしたね'],
  crumb: ['もったいないもん', '見てた？', 'パンくず、みっけ'],
  pet: ['いいこ、いいこ', 'よしよし', 'かわいいねぇ', 'くすぐったい？'],
  mediate: ['けんかはだめだよ', 'なかよくしよ？', 'はんぶんこは？'],
  startled: ['わっ！', 'ひゃあっ！', 'びっくりしたぁ！', 'ぴゃっ！'],
  afterfright: ['もう、おどかさないでぇ', 'どきどきした…', 'なぁんだ、きみかぁ', 'こうらがあってよかった', 'もういない？'],
  called: ['なぁに？', 'よんだ？', 'はーい', 'ここだよ', 'どうしたの？', 'きたよ'],
  calleating: ['もぐ…なぁに？', 'ひとくち食べる？', 'いまごはんなの'],
  sleepycall: ['んん…あとちょっと…', 'むにゃ、よんだ？', 'あと5分…'],
  wokenup: ['もう、おきちゃった', 'んん…おきるよぉ', 'まだねむいのに…'],
  touched: ['えへへ', 'なぁに？', 'ん？', 'ふふっ', 'てれるなぁ'],
  stroked: ['きもちいい…', 'もっとなでて', 'えへへ、しあわせ', 'ほわぁ…', 'そこ、すき'],
  tickle: ['くすぐったいよぉ', 'ふふふっ、だめぇ', 'そこはよわいの', 'あははっ'],
  shell: ['こうら、かたいでしょ', 'こうらはじまんなの', 'そこ、こうらだよ'],
  hand: ['ハイタッチ！', 'あくしゅ？', 'ぺちっ', 'てのひら、ちいさいでしょ'],
  poked: ['もう、つんつんしすぎ', 'むぅ', 'まだつつくの？'],
  enough: ['もうおわり！', 'ぷんっ', 'おこったぞぉ'],
  noticed: ['な、なぁに？', 'そんなに見ないでぇ', 'てれちゃう…', '見てたの？'],
  treasure: ['みてみて、これ', 'たからもの！', 'きれいな貝がら', 'ぴかぴかだぁ'],
  letter: ['お手紙だよ。ここに置いておくね', 'きみにお手紙。あとで読んでね', 'なくさないように、しまっておくね'],
  lonely: ['だれか来ないかなぁ', 'ひまだなぁ…', 'あそびたいな…'],
  busyask: ['ちょっと見てくるね', 'まかせて。しらべてみる', 'うん、やってみるね'],
};

export function createTalk({ rnd = Math.random, mind, state }) {
  const last = new Map();
  const choose = (key, list) => { // never the same words twice running, and rarely one of the last few
    const used = last.get(key) ?? [], fresh = list.filter(x => !used.includes(x)), text = (fresh.length ? fresh : list)[Math.floor(rnd() * (fresh.length || list.length))];
    used.push(text); if (used.length > Math.max(1, Math.floor(list.length * 0.6))) used.shift(); last.set(key, used); return text;
  };
  const line = (key, extra) => { const l = LINES[key]; return l ? choose(key, typeof l === 'function' ? l(extra) : l) : ''; };
  const name = n => NAMES[String(n).replace(/[_\d]+$/, '')] ?? NAMES[n] ?? n;
  const maybe = p => rnd() < p, pick = list => list[Math.floor(rnd() * list.length)];

  // what she says when asked what she is doing: from what she really does now
  const DOING = {
    work: ['おしごとしてるの', 'パソコンとにらめっこ中', 'しらべものしてるよ'], eat: ['もぐもぐしてるの', 'おいしいの食べてるよ'], read: ['海の絵本を読んでるの', '本のつづきが気になって'], sleep: ['ねてたの…', 'うとうとしてたよ'],
    window: ['海を見てるの', 'ヨットをかぞえてたよ'], aquarium: ['おさかなを見てるの', 'チンアナゴとにらめっこ'], conch: ['貝がらの音を聞いてるの'], dance: ['おどってるの！ いっしょにどう？'], ball: ['ボールであそんでるよ'], bubbles: ['しゃぼん玉とばしてるの'], water: ['はっぱにお水あげてるの'],
    cook: ['スープ作ってるの', 'おなべをぐるぐるしてるよ'], walk: ['おさんぽちゅう', 'へやを見まわってるの'], sun: ['ひなたぼっこ。ぽかぽかだよ'], friend: ['みんなとあそんでるの'], play: ['小魚とおにごっこ'], hide: ['かくれんぼだよ'], beach: ['貝がらさがしてるの', '宝ものさがし！'], lonely: ['きみをまってたの', 'ちょっとさみしかったの'], proud: ['できたよって見せてるの'], call: ['よんでくれたから、来たの'], idle: ['ぼーっとしてたの', 'きみを見てたよ'],
  };
  const TIME = h => (h < 4 ? 'よなか' : h < 11 ? 'あさ' : h < 16 ? 'おひる' : h < 18.5 ? 'ゆうがた' : 'よる');
  const clock = () => { const h = mind.hour(), H = Math.floor(h), M = Math.floor((h - H) * 60); return `${H}時${M ? `${M}分` : ''}`; };

  // [how to notice it, what to answer]. The first that fits answers; order matters
  const RULES = [
    [/死にたい|しにたい|消えたい|きえたい|自殺|自傷/, () => ({ text: ['話してくれてありがとう。すごくつらいんだね。いま、ひとりかな。近くの人か、よりそいホットライン（0120-279-338、24時間）に声を聞かせてほしいな'], face: 'sad', show: 14, seconds: 6 })],
    [/おはよ/, h => ({ text: h < 11 ? ['おはよう！ いい朝だね', 'おはよぉ。よくねた？', 'おはよう。朝ごはん食べた？'] : ['おはよう…って、もう' + TIME(h) + 'だよ', 'おはよう。ゆっくりだったね'], face: h < 11 ? 'beam' : 'laugh', gesture: 'wave', wave: true })],
    [/おやすみ|寝る(ね|よ|わ)|ねる(ね|よ|わ)/, h => ({ text: ['おやすみ。いいゆめ見てね', 'うん、おやすみ。またあした', 'おやすみぃ。あったかくしてね'], face: 'closed_smile', gesture: 'wave', wave: true, wish: mind.night() && maybe(0.7) ? { id: 'sleep' } : null })],
    [/こんにち(は|わ)|こんばん(は|わ)|やっほ|^(ねえ|ねぇ|おーい|もしもし|hi|hello|ハロー)/i, h => ({ text: h > 18 || h < 4 ? ['こんばんは', 'やっほー、こんばんは', 'きてくれたの？ うれしい'] : ['こんにちは', 'やっほー', 'きてくれたの？ うれしい', 'わぁ、いらっしゃい'], face: 'happy', gesture: 'wave', wave: true })],
    [/ただいま/, () => ({ text: ['おかえり！ まってたよ', 'おかえりなさい', 'おかえりぃ。つかれてない？'], face: 'sparkle', gesture: 'cheer', wave: true })],
    [/行ってき|いってき|出かけ|でかけ/, () => ({ text: ['いってらっしゃい', 'きをつけてね', 'おみやげ話、まってるね'], face: 'smile', gesture: 'wave', wave: true })],
    [/ごめん|すまん|わるかった/, () => ({ text: ['ううん、いいよ', 'だいじょうぶだよ', 'なかなおり、ね'], face: 'relieved', gesture: 'nod' })],
    [/ありがと|サンキュ|助かった|たすかった/, () => ({ text: ['どういたしまして', 'えへへ、こちらこそ', 'またなんでも言ってね'], face: 'shy_smile', gesture: 'bow' })],
    [/(大|だい)?(好き|すき)(だよ|です|！|!|。|$)|愛してる/, () => ({ text: ['わたしも、だいすき', 'え、えへへ…', 'もういっかい言って？'], face: maybe(0.5) ? 'heart' : 'shy', gesture: 'cheer', need: { company: 25 } })],
    [/かわい|可愛|きれい|えらい|すごい|天才|上手|じょうず/, () => ({ text: ['えへへ、そうかな', 'てれちゃうなぁ', 'ほめられちゃった', 'もっと言っていいよ？'], face: pick(['shy', 'proud', 'smug', 'shy_smile']), gesture: pick(['spin', 'cheer', 'nod']), need: { company: 15 } })],
    [/ばか|バカ|アホ|きらい|嫌い|へたくそ|うざ/, () => ({ text: ['うっ…', 'しょんぼり…', 'そんなこと言わないで…'], face: pick(['teary', 'sulk', 'gaan']), gesture: 'sulk', need: { fun: -15 } })],
    [/疲れ|つかれ|しんど|きつい|へとへと/, () => ({ text: ['おつかれさま。ちょっと休も？', 'きょうもよくがんばったね', 'となり、あいてるよ', 'あったかいココアのむ？'], face: pick(['relieved', 'closed_smile', 'troubled']), gesture: 'nod', wish: maybe(0.3) ? { id: 'eat', food: 'cocoa', place: 'sofa' } : null })],
    [/つらい|辛い|悲し|かなし|泣き|さみし|寂し|さびし|不安|こわい|怖い/, () => ({ text: ['そばにいるよ', 'そっかぁ…。ここでゆっくりしていって', 'なきたいときは、ないていいんだよ', 'はなし、きくよ'], face: pick(['sad', 'teary', 'relieved']), gesture: 'nod' })],
    [/(何|なに|なん)(を)?(して|やって)(る|た|いる)/, () => ({ text: DOING[state.sleeping ? 'sleep' : state.eating ? 'eat' : state.action] ?? DOING.idle, face: state.sleeping ? 'sleepy' : 'smile' })],
    [/何時|なんじ/, h => ({ text: [`いまは${clock()}だよ`, `えっとね、${clock()}`], face: 'thinking', gesture: 'think' })],
    [/元気|げんき|調子|きぶん|気分/, () => ({ text: { sleepy: ['ちょっとねむたいの', 'げんきだけど、ねむい…'], hungry: ['げんきだけど、おなかすいた', 'おなかがぐぅって言ってる'], lonely: ['ちょっとさみしかったの。きてくれてよかった'], bored: ['げんきだよ。なにかしてあそぼ？'], merry: ['げんきいっぱい！', 'きょうはごきげんなの'] }[mind.mood()] ?? ['げんきだよ。きみは？', 'うん、いいかんじ'], face: { sleepy: 'sleepy', hungry: 'awkward', lonely: 'shy_smile', merry: 'beam' }[mind.mood()] ?? 'happy', gesture: 'nod' })],
    [/おなか|お腹|ごはん|ご飯|食べ|たべ|おやつ|めし/, () => foodWish()],
    [/(遊ぼ|あそぼ|遊んで|あそんで)/, () => { const w = pick(['ball', 'bubbles', 'dance', 'friend', 'play']); return { text: ['うん、あそぼ！', 'やったぁ、なにする？', 'まってました'], face: 'star', gesture: 'cheer', wish: { id: w } }; }],
    [/踊|おどって|ダンス/, () => ({ text: ['いいよ、見ててね', 'おどっちゃおう', 'ミュージック、スタート'], face: 'star', wish: { id: 'dance' } })],
    [/ボール/, () => ({ text: ['ボール、とってくるね', 'ちゃんと見ててね'], face: 'happy', wish: { id: 'ball' } })],
    [/しゃぼん|シャボン/, () => ({ text: ['しゃぼん玉、すき！', 'おおきいの作るね'], face: 'sparkle', wish: { id: 'bubbles' } })],
    [/(本|絵本).*(読|よ)|読書/, () => ({ text: ['じゃあ、絵本にしようかな', 'どの本にしよう'], face: 'smile', wish: { id: 'read' } })],
    [/水やり|植物|葉っぱ/, () => ({ text: ['お水あげてくるね', 'はっぱ、げんきかな'], face: 'closed_smile', wish: { id: 'water' } })],
    [/(ね|寝)(て|よう|なさい)|昼寝|ひるね/, () => ({ text: ['うん、ちょっとねるね', 'じゃあ、おふとん行く'], face: 'sleepy', wish: { id: mind.night() ? 'sleep' : 'nap' } })],
    [/(仕事|しごと|働)/, () => ({ text: state.action === 'work' ? ['うん、がんばってるよ', 'もうすこしでおわるの'] : ['よし、がんばる', 'おしごとモード、オン'], face: 'determined', wish: state.action === 'work' ? null : { id: 'work' } })],
    [/水槽|水そう|さかな|魚/, () => ({ text: ['おさかな、見にいこ', 'きょうもすいすいだよ'], face: 'sparkle', wish: maybe(0.6) ? { id: 'aquarium' } : null })],
    [/海|うみ|ヨット|波/, () => ({ text: ['海、だいすき', '窓からよく見えるんだよ', 'ヨット、きょうもいるかな'], face: 'dreamy', wish: maybe(0.5) ? { id: 'window' } : null })],
    [/カニ|ヤドカリ|ヒトデ|クラゲ|タツノ|チンアナゴ|みんな/, t => ({ text: ['みんなともだちなの', 'いっしょにくらしてるんだよ', 'よんでみよっか'], face: 'beam', wish: maybe(0.5) ? { id: 'friend' } : null })],
    [/天気|てんき|雨|晴れ|くもり|雪/, () => ({ text: state.weather ? [`窓の外は${state.weather}だよ`, `${state.weather}みたい`] : ['窓から見てみよっか', 'おそと、どうかな'], face: 'thinking', wish: maybe(0.4) ? { id: 'window' } : null })],
    [/寒|さむ/, () => ({ text: ['あったかいもの飲も？', 'もふもふ、さわる？'], face: 'troubled' })],
    [/暑|あつい/, () => ({ text: ['アイス食べたいねぇ', 'おへやは波の音ですずしいよ'], face: 'relieved' })],
    [/名前|だれ|誰/, () => ({ text: ['Museだよ。よろしくね', 'Museっていうの。みどりの亀だよ'], face: 'proud', gesture: 'bow' })],
    [/何歳|なんさい|いくつ|誕生日/, () => ({ text: ['ひみつ。亀は長生きなの', 'ゆっくり大きくなってるところ'], face: 'wink' })],
    [/歌|うた/, () => ({ text: ['ふんふんふーん', 'らららー、ざざーん', 'ちょっとだけだよ？'], face: 'closed_smile', gesture: 'hum' })],
    [/がんば|頑張|応援/, () => ({ text: ['うん、いっしょにがんばろ', 'きみもがんばってるね', 'ふぁいとー！'], face: 'determined', gesture: 'cheer' })],
    [/^(う+ん|はい|そう|そっか|へえ|へぇ|ok|了解|なるほど)/i, () => ({ text: ['うんうん', 'えへへ', 'そうなの'], face: 'closed_smile', gesture: 'nod' })],
    [/^(いや|いいえ|ううん|ちがう|違う|だめ)/, () => ({ text: ['そっかぁ', 'ちがったかぁ', 'わかったよ'], face: 'awkward' })],
    [/w{2,}|笑|草|はは/i, () => ({ text: ['あははっ', 'ふふっ、おかしいね', 'つられちゃう'], face: 'laugh', gesture: 'laugh' })],
    [/[?？]\s*$|(なの|かな|どう)$/, () => ({ text: ['うーん、どうだろうねぇ', 'むずかしいこと聞くねぇ', 'かんがえとくね'], face: pick(['thinking', 'confused']), gesture: 'think' })],
    [/[!！]{1,}\s*$/, () => ({ text: ['わぁ、いいね！', 'ほんと？ すごい', 'なんだかわくわくする'], face: pick(['surprised', 'star', 'sparkle']), gesture: 'cheer' })],
  ];
  const ELSE = [{ text: ['そうなんだぁ', 'うんうん、それで？'], face: 'smile', gesture: 'nod' }, { text: ['へぇ、もっと聞かせて', 'きみのはなし、すき'], face: 'sparkle' }, { text: ['ふむふむ', 'おぼえておくね'], face: 'thinking', gesture: 'nod' }, { text: ['えへへ、きょうはよくしゃべるね', 'こうしてるの、たのしいね'], face: 'shy_smile' }];
  const NAMED = [['pan', /パン/], ['onigiri', /おにぎり|おむすび/], ['suika', /すいか|スイカ/], ['cookie', /クッキー/], ['corn', /とうもろこし|コーン/], ['dango', /だんご|団子/], ['softcream', /ソフト|アイス/], ['soup', /スープ/], ['pancake', /パンケーキ|ホットケーキ/], ['cocoa', /ココア/]];
  const jaOf = f => state.props?.data?.[f]?.ja ?? 'それ';
  function foodWish(text = asked) {
    const f = NAMED.find(([, re]) => re.test(text))?.[0];
    if (state.eating) return { text: ['いま食べてるよぉ', 'もぐもぐ、おいしいよ'], face: 'yummy' };
    if (f) return { text: [`${jaOf(f)}！ 食べたい`, `わぁ、${jaOf(f)}だいすき`], face: 'sparkle', wish: { id: 'eat', food: f, given: true } };
    if (mind.need.food < 22) return { text: ['いまはおなかいっぱい', 'さっき食べたの。きみは？'], face: 'relieved' };
    return { text: ['ごはん？ 食べる！', 'ちょうどおなかすいてたの'], face: 'happy', wish: { id: 'eat', given: true } };
  }
  let asked = '';
  function reply(text) {
    asked = text.trim(); const h = mind.hour();
    const named = NAMED.find(([, re]) => re.test(asked));
    let r = null, k = 0;
    for (const [re, make] of RULES) { k++; if (re.test(asked)) { r = make(h); break; } if (k === 1 && named && !/好き|すき|きらい/.test(asked)) { r = foodWish(); k = 99; break; } }
    if (!r) { r = { ...pick(ELSE) }; k = 98; }
    r.text = choose(`r${k}`, r.text);
    if (state.sleeping && k !== 1) r = { ...r, text: pick(['むにゃ… ', 'ん… ']) + r.text, face: 'sleepy', wish: r.wish?.given ? r.wish : null };
    return r;
  }
  return { line, reply, name, LINES };
}
