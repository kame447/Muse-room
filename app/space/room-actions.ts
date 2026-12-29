// スペースのサーバー側に足すアクションの見本。いまの actions の中へ足す。表2つは room-schema.ts。
// アクションの名前、渡す物、返す物は、部屋との約束なので変えない。書き方は、いまのスペースのほかのアクションに合わせる。
import { defineAction, z } from "@hatch/space-sdk";
import { desc, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";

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
   emotion は次から選ぶ: ${EMOTIONS}。部屋の表情の名前（sparkle, heart など）も使える
2. 調べものや作業を頼まれた時は、1 の job を true にして「やってみるね」のような返事を先に送り、roomSetStatus を { "working": true, "text": "何をしているか20字まで" } で呼んでから、いつもどおり仕事をする。
3. 仕事が終わったら roomDone を { "id": ${id}, "title": "題名", "body": "結果", "short": "ふきだしに出すひとこと" } で呼び、roomSetStatus を { "working": false } で呼ぶ。
   できなかった時は roomDone を { "id": ${id}, "error": "理由" } で呼ぶ。
お金、送信、削除、公開など、ユーザーの確認がいることは、いつもと同じように先に確認する。その確認も roomReply の返事で聞く。`;
}

/** 残っている JSON を読む。こわれていたら null */
const read = (t: string | null) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
const words = (v: unknown) => (Array.isArray(v) ? v.filter((s) => typeof s?.emotion === "string" && typeof s?.text === "string").map((s) => ({ emotion: s.emotion as string, text: s.text as string })) : null);
const outcome = (v: any) => (v && typeof v === "object" ? Object.fromEntries(["title", "body", "short", "url"].filter((k) => typeof v[k] === "string").map((k) => [k, v[k] as string])) : null);

export const RoomActions = {
  // ---- 部屋のページが呼ぶ
  roomTalk: defineAction({
    description: "部屋で話しかけられた言葉を受け取り、エージェントに渡す。",
    request: z.object({ text: z.string().trim().min(1).max(2000), clientId: z.string().trim().min(1).max(60), doing: z.string().max(200).optional(), mood: z.string().max(100).optional(), history: z.array(z.object({ user: z.string().max(2000), muse: z.string().max(2000) })).max(8).optional() }),
    response: z.object({ id: z.number() }),
    async handler(ctx, input) {
      const db = ctx.db<typeof schema>();
      const old = await db.select().from(schema.roomTurns).where(eq(schema.roomTurns.clientId, input.clientId)).limit(1);
      if (old[0]) return { id: old[0].id };                                    // 同じ話しかけが2度届いても、1つにする
      const [row] = await db.insert(schema.roomTurns).values({ clientId: input.clientId, text: input.text }).returning();
      if (!row) throw new Error("話しかけを残せませんでした");
      // expectsAction: 返事が戻ってくるアクション。dedupeKey: 同じ話しかけで、仕事を2つ起こさない
      const task = await ctx.agent.spawnTask(prompt(row.id, input), { expectsAction: "roomReply", dedupeKey: `room-talk-${row.id}` });
      if (!task.ok) await db.update(schema.roomTurns).set({ state: "failed", error: "返事の準備に失敗しました。もう一度話しかけてみてください。", updatedAt: new Date() }).where(eq(schema.roomTurns.id, row.id));
      return { id: row.id };
    },
  }),
  roomTurns: defineAction({
    description: "話しかけへの返事と、頼みごとの結果を返す。ページが数秒おきに見に来る。",
    request: z.object({ ids: z.array(z.number().int()).max(60) }),
    response: z.object({ turns: z.array(z.object({ id: z.number(), state: z.string(), job: z.boolean(), segments: z.array(z.object({ emotion: z.string(), text: z.string() })).nullable(), result: z.object({ title: z.string().optional(), body: z.string().optional(), short: z.string().optional(), url: z.string().optional() }).nullable(), error: z.string().nullable() })) }),
    async handler(ctx, input) {
      if (!input.ids.length) return { turns: [] };
      const rows = await ctx.db<typeof schema>().select().from(schema.roomTurns).where(inArray(schema.roomTurns.id, input.ids)).orderBy(desc(schema.roomTurns.id));
      return { turns: rows.map((r) => ({ id: r.id, state: r.state, job: r.job, segments: words(read(r.segments)), result: outcome(read(r.result)), error: r.error ?? null })) };
    },
  }),
  roomStatus: defineAction({
    description: "Muse が仕事中かどうか。部屋の Muse は、仕事中はパソコンに向かう。",
    request: z.object({}),
    response: z.object({ working: z.boolean(), text: z.string(), at: z.string() }),
    async handler(ctx) {
      const [s] = await ctx.db<typeof schema>().select().from(schema.roomStatus).limit(1);
      return { working: s?.working ?? false, text: s?.text ?? "", at: (s?.at ?? new Date(0)).toISOString() };
    },
  }),

  // ---- エージェントが呼ぶ。ctx.invalidateQueries() は呼ばない（部屋のページが読み直しになるため）
  roomReply: defineAction({
    description: "部屋で話しかけられたことへの返事。文ごとに感情を付ける。",
    request: z.object({ id: z.number(), segments: z.array(z.object({ emotion: z.string().trim().min(1).max(40), text: z.string().trim().min(1).max(200) })).min(1).max(5), job: z.boolean().default(false) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, input) {
      const db = ctx.db<typeof schema>(), [now] = await db.select().from(schema.roomTurns).where(eq(schema.roomTurns.id, input.id)).limit(1);
      const state = now?.result || now?.error ? now.state : input.job ? "working" : "done";      // 結果が返事より先に届いていたら、そのままにする
      await db.update(schema.roomTurns).set({ segments: JSON.stringify(input.segments), job: input.job || !!now?.job, state, updatedAt: new Date() }).where(eq(schema.roomTurns.id, input.id));
      return { ok: true };
    },
  }),
  roomDone: defineAction({
    description: "部屋で頼まれた仕事の結果、またはできなかった理由。",
    request: z.object({ id: z.number(), title: z.string().max(200).optional(), body: z.string().max(20000).optional(), url: z.string().max(1000).optional(), short: z.string().max(60).optional(), error: z.string().max(2000).optional() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, { id, error, ...result }) {
      await ctx.db<typeof schema>().update(schema.roomTurns).set({ job: true, updatedAt: new Date(), state: error ? "failed" : "done", result: error ? null : JSON.stringify(result), error: error ?? null }).where(eq(schema.roomTurns.id, id));
      return { ok: true };
    },
  }),
  roomSetStatus: defineAction({
    description: "仕事を始めた時と終えた時に呼ぶ。15分より古い「仕事中」は、部屋では無視される。長い仕事では10分おきに呼び直す。",
    request: z.object({ working: z.boolean(), text: z.string().max(40).default("") }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, input) {
      const db = ctx.db<typeof schema>(), row = { id: 1, working: input.working, text: input.text, at: new Date() };
      await db.insert(schema.roomStatus).values(row).onConflictDoUpdate({ target: schema.roomStatus.id, set: row });
      return { ok: true };
    },
  }),
};
