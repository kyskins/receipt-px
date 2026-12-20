import "server-only";
import { createHash } from "node:crypto";
import { db, Fault } from "./db";
import { env } from "./env";
const memory = new Map<string, number>();
let bucket = -1;
async function count(id: string, minute: number) {
  const { REDIS_URL, REDIS_TOKEN, RATE_STORE } = env();
  if (REDIS_URL) {
    try {
      const resp = await fetch(REDIS_URL + "/multi-exec", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(1400),
        cache: "no-store",
        headers: {
          authorization: "Bearer " + REDIS_TOKEN,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", "px:" + id],
          ["EXPIRE", "px:" + id, 120],
        ]),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Number.isSafeInteger(data?.[0]?.result) && data[1]?.result === 1)
          return data[0].result as number;
      }
    } catch {
      /* The database remains the shared fallback. */
    }
  }
  if (RATE_STORE === "memory") {
    if (minute !== bucket) {
      memory.clear();
      bucket = minute;
    }
    if (!memory.has(id) && memory.size >= 10000)
      throw new Fault("Rate limit", 429);
    const hits = (memory.get(id) ?? 0) + 1;
    memory.set(id, hits);
    return hits;
  }
  return (
    await db.rateLimit.upsert({
      where: { key: id },
      create: { key: id, hits: 1, expiresAt: new Date((minute + 1) * 60000) },
      update: { hits: { increment: 1 } },
    })
  ).hits;
}
let swept = -1;
export async function limit(key: string, max: number) {
  const minute = Math.floor(Date.now() / 60000),
    id = createHash("sha256")
      .update(key + ":" + minute)
      .digest("hex");
  if ((await count(id, minute)) > max) throw new Fault("Rate limit · 60s", 429);
  if (swept !== minute && minute % 5 === 0) {
    swept = minute;
    const expiresAt = { lt: new Date() };
    await Promise.all([
      db.rateLimit.deleteMany({ where: { expiresAt } }),
      db.walletNonce.deleteMany({ where: { expiresAt } }),
    ]);
  }
}
