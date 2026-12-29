// 部屋と、スペースのアクションをつなぐ所の見本。client/src に置き、App.tsx で openRoom({ files: './assets/room/', space }) のように渡す。
// 部屋は、ここの call(名前, 中身) だけを使う。左の名前は部屋との約束で、右の api の名前と形を、いまのスペースのアクションに合わせて書きかえる。
import { api } from "./api";            // スペースのひな形にある createActionClient() の結果

type Input = Record<string, any>;
const id = (v: unknown) => Number(v), str = (v: unknown) => (typeof v === "string" ? v : "");
/** 部屋の画面は、GitHub の動きを「返信」「merge」「クローズ」の3つに分ける。num は数で渡す */
const github = (g: any) => ({ ...g, event: /クローズ|close/i.test(g.event) ? "クローズ" : /マージ|merge/i.test(g.event) ? "merge" : "返信", num: Number(String(g.num).replace(/\D/g, "")) });

const actions: Record<string, (i: Input) => Promise<unknown>> = {
  // 部屋で話す
  roomTalk: (i) => api.roomTalk({ text: str(i.text), clientId: str(i.clientId), doing: str(i.doing), mood: str(i.mood), history: Array.isArray(i.history) ? i.history : [] }),
  roomTurns: (i) => api.roomTurns({ ids: (i.ids ?? []).map(id) }),
  roomStatus: () => api.roomStatus({}),

  // 6つの画面を読む。返す形は app/src/panels/sample.js と同じ。weather を入れると、muse-place.json の天気の代わりに出る
  async getroom() {
    const [room, memos] = await Promise.all([api.getRoom({}), api.listMemos({})]);
    return { ...room, github: { ...room.github, items: room.github.items.map(github) }, memos: memos.memos.map((m: any) => ({ id: m.id, text: m.body, createdAt: m.createdAt, updatedAt: m.updatedAt })) };
  },

  // TODO。settodos には全部の一覧が来る。丸ごと入れかえると、終わった印と並び順が消えるので、1つずつ直す
  addtodo: (i) => api.addTodo({ text: str(i.text), due: str(i.due) }),
  toggletodo: (i) => api.toggleTodo({ id: id(i.id), done: i.done === true }),
  deletetodo: (i) => api.deleteTodo({ id: id(i.id) }),
  async settodos(i) { for (const t of i.todos ?? []) if (typeof t.id === "number") await api.updateTodo({ id: t.id, text: str(t.text), due: str(t.due) }); return { ok: true }; },

  // メモ
  addmemo: (i) => api.addMemo({ body: str(i.text) }),
  updatememo: (i) => api.updateMemo({ id: id(i.id), body: str(i.text) }),
  deletememo: (i) => api.deleteMemo({ id: id(i.id) }),

  // アップデート管理室
  setcandidatestate: (i) => api.setCandidateState({ id: id(i.id), state: str(i.state) }),
  getthread: (i) => api.getThread({ candidateId: i.candidateId == null ? null : id(i.candidateId) }),
  postconsultmessage: (i) => api.postConsultMessage({ candidateId: i.candidateId == null ? null : id(i.candidateId), body: str(i.text) }),
};

export const space = {
  call(name: string, input: Input = {}): Promise<unknown> {
    const go = actions[name]; if (!go) throw new Error(`知らない呼び出しです: ${name}`);      // 書けなかったことは、部屋が画面で知らせる
    return go(input);
  },
};
