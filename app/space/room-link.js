// スペースのページ側で、部屋を読み込む前に1回動かす。部屋の src/link.js は window.MUSE_SPACE だけを見る。
// 注意: ここは本物のスペースではまだ動かしていません。api の作り方だけ、いまのスペースの書き方に合わせてください。
import { api } from './api';            // スペースのひな形にある createActionClient() の結果

window.MUSE_SPACE = {
  /** action: 'getroom' や 'addtodo' など、もとからあるアクションの名前と、下の3つ（roomTalk, roomTurns, roomStatus） */
  call: (action, input = {}) => api[action](input),
};
