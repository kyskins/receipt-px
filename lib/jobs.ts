import "server-only";
import { tickWars } from "./wars/engine";
import { flush } from "./webhooks/sender";
import { tickRooms } from "./rooms";
import { db, atomic } from "./db";
import { evaluateAndAward } from "./achievements";
import { ensureWeek } from "./contracts";
import { week } from "./game-config";
let nextMaintenance = 0;
async function maintain() {
  if (Date.now() < nextMaintenance) return;
  nextMaintenance = Date.now() + 60000;
  await db.walletValuationCache.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });
  await (await import("./leaderboard")).refreshBoard(db, false);
  const members = await db.squadMember.findMany({
    where: {
      joinedAt: { lte: new Date(Date.now() - 30 * 86400000) },
      user: { achievements: { none: { achievementKey: "LOYAL_CLAN" } } },
    },
    select: { userId: true },
    take: 30,
  });
  for (const { userId } of members)
    await atomic(async (t) => {
      if (
        await t.squadMember.findFirst({
          where: {
            userId,
            joinedAt: { lte: new Date(Date.now() - 30 * 86400000) },
          },
        })
      )
        await evaluateAndAward(t, userId, "LOYAL_CLAN");
    });
  const squads = await db.squad.findMany({
    where: {
      isFrozen: false,
      disbandedAt: null,
      contracts: { none: { weekKey: week() } },
    },
    select: { id: true },
    take: 25,
  });
  for (const s of squads) await atomic((t) => ensureWeek(t, s.id));
}
import { policy, settle } from "./service";
const g = globalThis as typeof globalThis & {
  pxTimer?: NodeJS.Timeout;
  pxRunning?: boolean;
};
export async function finishDue() {
  if (g.pxRunning) return;
  g.pxRunning = true;
  try {
    await (
      await import("./stakes/service")
    )
      .tickStakes()
      .catch(() => console.warn("Stake worker unavailable"));
    const p = await policy();
    if (p.flags.maintenance) return;
    if (p.flags.battles) await tickRooms();
    const tasks = Promise.all([
      maintain().catch(() => console.warn("Scheduled maintenance deferred")),
      flush().catch(() => console.warn("Delivery queue unavailable")),
      p.flags.battles
        ? tickWars().catch(() => console.warn("Draft worker unavailable"))
        : undefined,
    ]);
    // A scheduled request must stay alive until its work is complete.
    await tasks;
    const matches = await db.battle.findMany({
      where: {
        simulated: false,
        status: "ACTIVE",
        endsAt: { lte: new Date() },
      },
      orderBy: { endsAt: "asc" },
      take: 10,
    });
    if (!matches.length) return;

    for (const b of matches) {
      try {
        await settle(b, p.config);
      } catch {
        console.warn("Battle close deferred", b.slug);
      }
    }
  } finally {
    g.pxRunning = false;
  }
}
export function start() {
  g.pxTimer ??= setInterval(() => {
    void finishDue().catch(() => console.warn("Settlement worker unavailable"));
  }, 5000).unref();
}
