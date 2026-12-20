import { type Tx } from "./db";
import { settings } from "./username";
import { newDefaults } from "./game-config";
import { evaluateAndAward as award } from "./achievements";
import { contribute } from "./contracts";
import { enqueue } from "./webhooks/sender";
export const streakLabel = (n: number, s: typeof newDefaults) =>
  n >= s.godlike
    ? "GODLIKE"
    : n >= s.unstoppable
      ? "UNSTOPPABLE"
      : n >= s.dominating
        ? "DOMINATING"
        : n >= s.spree
          ? "KILLING SPREE"
          : null;
export async function victory(
  t: Tx,
  winner: string,
  loser: string,
  source: string,
  winUsd: number | null,
  loseUsd: number | null,
  lane = false,
  shared = false,
) {
  if (winner === loser) return;
  await t.user.update({
    where: { id: loser },
    data: { currentWinStreak: 0, streakLabel: null },
  });
  const key = [winner, loser].sort().join(":"),
    prior = await t.streakPair.findUnique({ where: { key } });
  if (shared || (prior && Date.now() - +prior.lastWin < 86400000)) return;
  await t.streakPair.upsert({
    where: { key },
    create: { key, lastWin: new Date() },
    update: { lastWin: new Date() },
  });
  const u = await t.user.findUniqueOrThrow({ where: { id: winner } }),
    n = u.currentWinStreak + 1;
  await t.user.update({
    where: { id: winner },
    data: {
      currentWinStreak: n,
      bestWinStreak: Math.max(n, u.bestWinStreak),
      streakLabel: streakLabel(n, await settings(t)),
    },
  });
  await award(t, winner, "SPREE_3", n >= 3);
  await award(t, winner, "GODLIKE_10", n >= 10);
  await award(
    t,
    winner,
    "GIANT_SLAYER",
    winUsd != null && loseUsd != null && loseUsd > 0 && loseUsd >= winUsd * 5,
  );
  if (n === 5 && u.activeSquadId)
    await enqueue(t, u.activeSquadId, "KILLSTREAK_5");
  if (!lane) await contribute(t, winner, "BATTLE", source, ["BATTLES_WON"]);
}
