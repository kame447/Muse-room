/** 部屋を画面いっぱいに開く。files は、models/、poster/、src/panels/、muse-place.json を置いた所。 */
export function openRoom(options?: { files?: string; space?: { call(name: string, input?: unknown): Promise<unknown> } }): Promise<unknown>;
