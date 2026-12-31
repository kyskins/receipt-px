import "server-only";
import { asJson, type Tx } from "./db";
import { rankedPage } from "./board-query";
import { z } from "zod";
export const eligible = {
  status: { in: ["ACTIVE", "VIP"] as ("ACTIVE" | "VIP")[] },
  isDemo: false,
  isBot: false,
  excludeFromLeaderboard: false,
  username: { not: null },
};
const key = "players-v1";
export async function refreshBoard(t: Tx, force = true) {
  if (
    !force &&
    (await t.leaderboardSnapshot.findFirst({
      where: { key, updatedAt: { gt: new Date(Date.now() - 300000) } },
      select: { key: true },
    }))
  )
    return;
  const count = await t.user.count({ where: eligible }),
    data = asJson({ count });
  await t.leaderboardSnapshot.upsert({
    where: { key },
    create: { key, data },
    update: { data },
  });
  return count;
}
export function profit(
  s: {
    creatorId: string;
    stakeAmountRaw: string;
    feeBps: number;
    outcome: string | null;
  },
  id: string,
) {
  if (!s.outcome || s.outcome === "Draw") return 0;
  const win = (s.creatorId === id) === (s.outcome === "CreatorWins"),
    n = BigInt(s.stakeAmountRaw);
  return Number(win ? n - (n * 2n * BigInt(s.feeBps)) / 10000n : -n) / 1e6;
}
export async function board(q: URLSearchParams, viewer?: string) {
  const family = z
    .enum(["ALL", "SOLANA", "EVM", "TON", "TRON", "BITCOIN"])
    .parse(q.get("family") ?? "ALL");
  const tab = z
    .enum(["balance", "roi", "stakes", "elo", "squads", "countries"])
    .parse(q.get("tab") ?? "balance");
  const period = z
    .enum(["24h", "7d", "30d", "All"])
    .parse(q.get("period") ?? "All");
  const network = z
    .enum(["SANDBOX", "DEVNET", "MAINNET"])
    .parse(q.get("network") ?? "SANDBOX");
  const cutoff =
    period === "All"
      ? 0
      : Date.now() - { "24h": 1, "7d": 7, "30d": 30 }[period] * 86400000;
  const per = q.get("size") === "50" ? 50 : 25,
    min = Number(q.get("min")) || 10;
  const search = (q.get("search") ?? "").toLowerCase().slice(0, 48),
    region = q.get("country");
  return rankedPage({
    tab,
    family,
    network,
    period,
    cutoff,
    per,
    min,
    search,
    region,
    q,
    viewer,
  });
}
export type Board = Awaited<ReturnType<typeof board>>;
