// スペースの server/src/schema.ts に足す、表2つの見本。書き方は Drizzle と SQLite の時の物。
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** 部屋で話しかけられたこと、その返事、頼みごとの結果 */
export const roomTurns = sqliteTable("room_turns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clientId: text("client_id").notNull().unique(),                          // 部屋が付けた番号。2度届いても1つにする
  text: text("text").notNull(),
  state: text("state").notNull().default("working"),                       // working | done | failed
  job: integer("job", { mode: "boolean" }).notNull().default(false),       // 頼みごとかどうか
  segments: text("segments"),                                              // JSON [{ emotion, text }]
  result: text("result"),                                                  // JSON { title, body, short, url }
  error: text("error"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/** いま仕事中かどうか。行はいつも1つ */
export const roomStatus = sqliteTable("room_status", {
  id: integer("id").primaryKey(),
  working: integer("working", { mode: "boolean" }).notNull().default(false),
  text: text("text").notNull().default(""),
  at: integer("at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* migration（drizzle/ の次の空き番号で。例: 0004_room.sql）
CREATE TABLE room_turns (
  id integer PRIMARY KEY AUTOINCREMENT,
  client_id text NOT NULL UNIQUE,
  text text NOT NULL,
  state text NOT NULL DEFAULT 'working',
  job integer NOT NULL DEFAULT 0,
  segments text,
  result text,
  error text,
  created_at integer NOT NULL,
  updated_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE room_status (
  id integer PRIMARY KEY,
  working integer NOT NULL DEFAULT 0,
  text text NOT NULL DEFAULT '',
  at integer NOT NULL
);
*/
