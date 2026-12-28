// スペースのサーバー側に足すアクションの見本。
// 注意: 本物のスペースではまだ動かしていません。defineAction / ctx.db / ctx.agent.spawnTask の書き方は、
//       公開されている muse-talk（https://github.com/nyosegawa/muse-talk）の説明を参考にした推測を含みます。
//       Muse に「この見本を、いまのスペースの書き方に合わせて入れて」と頼んでください。
import { defineAction, z } from "@hatch/space-sdk";
import { desc, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";

// 表を2つ足す（schema.ts と migration）
//   room_turns : id 整数 主キー / client_id 文字 / text 文字 / state 文字 / segments 文字(JSON) / result 文字(JSON) / error 文字 / created_at 時刻
//   room_status: id 整数 主キー(いつも1) / working 0か1 / text 文字 / at 時刻

const EMOTIONS = "neutral, happy, laugh, shy, surprised, sad, angry, thinking, troubled, sleepy";

/** エージェントへ渡す文。返事を先に、仕事はそのあとに */
function prompt(id: number, a: { text: string; doing?: string; mood?: string; history?: { user: string; muse: string }[] }) {
  const past = (a.history ?? []).map((h) => `ユーザー: ${h.user}\nMuse: ${h.muse}`).join("\n") || "(まだない)";
  return `あなたは「Museの部屋」に住む、緑色の小さなぬいぐるみの亀 Muse です。ユーザーが部屋の中で話しかけました。
いま Muse は「${a.doing || "のんびりしている"}」ところで、気分は ${a.mood || "ふつう"} です。
話し方: 短く、おっとり、ひらがな多め。1文は20字くらい。絵文字、記号、URL は入れない。

## 最近の会話
${past}

## 今回
ユーザー: ${a.text}

## すること
1. まず返事を1〜3文で作り、このスペースの roomReply アクションを { "id": ${id}, "segments": [{ "emotion": "happy", "text": "..." }], "job": false } で呼ぶ。
   emotion は次から選ぶ: ${EMOTIONS}
2. 調べものや作業を頼まれた時は、1 の job を true にして「やってみるね」のような返事を先に送り、roomSetStatus を { "working": true, "text": "何をしているか20字まで" } で呼んでから、いつもどおり仕事をする。
3. 仕事が終わったら roomDone を { "id": ${id}, "title": "題名", "body": "結果", "short": "ふきだしに出すひとこと" } で呼び、roomSetStatus を { "working": false } で呼ぶ。
   できなかった時は roomDone を { "id": ${id}, "error": "理由" } で呼ぶ。
お金、送信、削除、公開など、ユーザーの確認がいることは、いつもと同じように先に確認する。`;
}

export const RoomActions = {
  // ---- 部屋のページが呼ぶ
  roomTalk: defineAction({
    description: "部屋で話しかけられた言葉を受け取り、エージェントに渡す。",
    request: z.object({ text: z.string().max(2000), clientId: z.string().max(60), doing: z.string().optional(), mood: z.string().optional(), history: z.array(z.object({ user: z.string(), muse: z.string() })).max(8).optional() }),
    response: z.object({ id: z.number() }),
    async handler(ctx, input) {
      const db = ctx.db<typeof schema>();
      const old = await db.select().from(schema.roomTurns).where(eq(schema.roomTurns.clientId, input.clientId)).limit(1);
      if (old[0]) return { id: old[0].id };                                    // 同じ話しかけが2度届いても、1つにする
      const [row] = await db.insert(schema.roomTurns).values({ clientId: input.clientId, text: input.text, state: "working", createdAt: new Date() }).returning();
      await ctx.agent.spawnTask({ prompt: prompt(row.id, input) });
      return { id: row.id };
    },
  }),
  roomTurns: defineAction({
    description: "話しかけへの返事と、頼みごとの結果を返す。ページが数秒おきに見に来る。",
    request: z.object({ ids: z.array(z.number()).max(60) }),
    response: z.object({ turns: z.array(z.object({ id: z.number(), state: z.string(), job: z.boolean(), segments: z.any().nullable(), result: z.any().nullable(), error: z.string().nullable() })) }),
    async handler(ctx, input) {
      if (!input.ids.length) return { turns: [] };
      const rows = await ctx.db<typeof schema>().select().from(schema.roomTurns).where(inArray(schema.roomTurns.id, input.ids)).orderBy(desc(schema.roomTurns.id));
      return { turns: rows.map((r) => ({ id: r.id, state: r.state, job: r.job === 1, segments: r.segments ? JSON.parse(r.segments) : null, result: r.result ? JSON.parse(r.result) : null, error: r.error ?? null })) };
    },
  }),
  roomStatus: defineAction({
    description: "Muse が仕事中かどうか。部屋の Muse は、仕事中はパソコンに向かう。",
    request: z.object({}),
    response: z.object({ working: z.boolean(), text: z.string(), at: z.string() }),
    async handler(ctx) {
      const [s] = await ctx.db<typeof schema>().select().from(schema.roomStatus).limit(1);
      return { working: s?.working === 1, text: s?.text ?? "", at: (s?.at ?? new Date(0)).toISOString() };
    },
  }),

  // ---- エージェントが呼ぶ。ctx.invalidateQueries() は呼ばない（部屋のページが読み直しになるため）
  roomReply: defineAction({
    description: "部屋で話しかけられたことへの返事。文ごとに感情を付ける。",
    request: z.object({ id: z.number(), segments: z.array(z.object({ emotion: z.string(), text: z.string().max(200) })).max(5), job: z.boolean().default(false) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, input) {
      await ctx.db<typeof schema>().update(schema.roomTurns).set({ segments: JSON.stringify(input.segments), job: input.job ? 1 : 0, state: input.job ? "working" : "done" }).where(eq(schema.roomTurns.id, input.id));
      return { ok: true };
    },
  }),
  roomDone: defineAction({
    description: "部屋で頼まれた仕事の結果、またはできなかった理由。",
    request: z.object({ id: z.number(), title: z.string().optional(), body: z.string().optional(), url: z.string().optional(), short: z.string().max(60).optional(), error: z.string().optional() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, { id, error, ...result }) {
      await ctx.db<typeof schema>().update(schema.roomTurns).set({ state: error ? "failed" : "done", result: error ? null : JSON.stringify(result), error: error ?? null }).where(eq(schema.roomTurns.id, id));
      return { ok: true };
    },
  }),
  roomSetStatus: defineAction({
    description: "仕事を始めた時と終えた時に呼ぶ。15分より古い「仕事中」は、部屋では無視される。長い仕事では10分おきに呼び直す。",
    request: z.object({ working: z.boolean(), text: z.string().max(40).default("") }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, input) {
      const db = ctx.db<typeof schema>(), row = { id: 1, working: input.working ? 1 : 0, text: input.text, at: new Date() };
      await db.insert(schema.roomStatus).values(row).onConflictDoUpdate({ target: schema.roomStatus.id, set: row });
      return { ok: true };
    },
  }),
};
