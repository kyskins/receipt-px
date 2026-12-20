import "server-only";
import { db, asJson, type Tx } from "./db";
import { publicName } from "./game-config";
import type { Metrics } from "./model";
import { z } from "zod";
export const eligible = {
  status: { in: ["ACTIVE", "VIP"] as ("ACTIVE" | "VIP")[] },
  isDemo: false,
  isBot: false,
  excludeFromLeaderboard: false,
  username: { not: null },
};
const key = "players-v1";
async function collect(t: Tx) {
  const users = await t.user.findMany({
    where: eligible,
    select: {
      id: true,
      eloRating: true,
      currentWinStreak: true,
      cachedBalanceAt: true,
      cachedBalanceUsdt: true,
      showBalancePublic: true,
    },
  });
  return users.map((u) => ({
    id: u.id,
    elo: u.eloRating,
    streak: u.currentWinStreak,
    at: u.cachedBalanceAt?.getTime() ?? 0,
    balance:
      u.showBalancePublic && u.cachedBalanceUsdt !== null
        ? Number(u.cachedBalanceUsdt)
        : null,
  }));
}
export async function refreshBoard(t: Tx, force = true) {
  if (
    !force &&
    (await t.leaderboardSnapshot.findFirst({
      where: { key, updatedAt: { gt: new Date(Date.now() - 300000) } },
      select: { key: true },
    }))
  )
    return;
  const rows = await collect(t),
    data = asJson(rows);
  await t.leaderboardSnapshot.upsert({
    where: { key },
    create: { key, data },
    update: { data },
  });
  return rows.length;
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
  const cached = await db.leaderboardSnapshot.findUnique({ where: { key } });
  const data =
    cached && +cached.updatedAt > Date.now() - 300000
      ? (cached.data as unknown as Awaited<ReturnType<typeof collect>>)
      : await collect(db);
  const lookup = new Map(data.map((d) => [d.id, d]));
  const players = await db.user.findMany({
    where: {
      ...eligible,
      ...(region ? { countryCode: region } : {}),
      ...(q.get("open") === "1"
        ? {
            createdMatches: {
              some: {
                status: "OPEN",
                expectedOpponent: null,
                joinDeadline: { gt: new Date() },
              },
            },
          }
        : {}),
    },
    select: {
      id: true,
      username: true,
      countryCode: true,
      showBalancePublic: true,
      cachedBalanceAt: true,
      linkedWallets: {
        where: { isVerified: true },
        select: { id: true },
        take: 1,
      },
      squadMember: {
        select: {
          squad: {
            select: {
              tag: true,
              handle: true,
              totalXp: true,
              winsCount: true,
              isFrozen: true,
              disbandedAt: true,
            },
          },
        },
      },
    },
  });
  const trades = new Map<string, Metrics>();
  if (tab === "roi") {
    const receipts = await db.receipt.findMany({
      where: {
        isVerifiedOwner: true,
        simulated: false,
        isHidden: false,
        removedAt: null,
        hideUsd: false,
        createdAt: { gte: new Date(cutoff) },
        timeframe: period,
      },
      orderBy: { createdAt: "desc" },
      distinct: ["createdByUserId"],
      select: { createdByUserId: true, metricsJson: true },
    });
    for (const r of receipts)
      if (r.createdByUserId)
        trades.set(r.createdByUserId, r.metricsJson as unknown as Metrics);
  }
  const pnl = new Map<string, number>();
  if (tab === "stakes") {
    const matches = await db.stakedMatch.findMany({
      where: { network, status: "RESOLVED", endsAt: { gte: new Date(cutoff) } },
      select: {
        creatorId: true,
        opponentId: true,
        stakeAmountRaw: true,
        feeBps: true,
        outcome: true,
      },
    });
    for (const m of matches)
      for (const id of [m.creatorId, m.opponentId])
        if (id) pnl.set(id, (pnl.get(id) ?? 0) + profit(m, id));
  }
  type Row = {
    name: string;
    country: string | null;
    href: string;
    value: number;
    detail: string;
    mine: boolean;
    verified: boolean;
    total: number;
  };
  const rows: Row[] = [],
    groups = new Map<string, Row>();
  for (const u of players) {
    const d = lookup.get(u.id),
      verified = !!u.linkedWallets.length;
    if (!d || (!verified && (q.get("verified") === "1" || tab !== "elo")))
      continue;
    const name = publicName(u),
      country = u.countryCode;
    if (
      !name.toLowerCase().includes(search) &&
      !country?.toLowerCase().includes(search)
    )
      continue;
    const balance =
      u.showBalancePublic &&
      u.cachedBalanceAt?.getTime() === d.at &&
      d.at >= Math.max(cutoff, Date.now() - 86400000)
        ? d.balance
        : null;
    const base = {
      name,
      country,
      href: "/u/" + u.username,
      value: 0,
      detail: "",
      mine: u.id === viewer,
      verified,
      total: 0,
    };
    if (tab === "elo")
      rows.push({ ...base, value: d.elo, detail: "×" + d.streak });
    if (!u.showBalancePublic) continue;
    if (tab === "balance" && balance !== null)
      rows.push({ ...base, value: balance, detail: "USDT" });
    if (tab === "stakes" && pnl.has(u.id))
      rows.push({ ...base, value: pnl.get(u.id)!, detail: network });
    const r = trades.get(u.id);
    if (
      tab === "roi" &&
      r &&
      Number.isFinite(r.roi) &&
      r.trades >= Math.max(10, min)
    )
      rows.push({
        ...base,
        value: r.roi,
        detail: "% · " + r.trades + " trades",
      });
    if (tab === "countries" && country && balance !== null) {
      const g = groups.get(country) ?? {
        ...base,
        name: country,
        href: "",
        detail: "USDT",
      };
      g.value += balance;
      g.mine ||= base.mine;
      groups.set(country, g);
    }
    const s = u.squadMember?.squad;
    if (tab === "squads" && s && !s.disbandedAt && !s.isFrozen) {
      const g = groups.get(s.handle) ?? {
        ...base,
        name: "[" + s.tag + "] @" + s.handle,
        country: null,
        href: "/squad/" + s.handle,
        value: s.totalXp,
      };
      g.total += balance ?? 0;
      g.mine ||= base.mine;
      g.detail = "XP · " + g.total.toFixed(2) + " USDT · " + s.winsCount + " W";
      groups.set(s.handle, g);
    }
  }
  const ranked = rows
    .concat([...groups.values()])
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .map((v, i) => ({ ...v, rank: i + 1 }));
  const mine = ranked.find((v) => v.mine);
  const pages = Math.max(1, Math.ceil(ranked.length / per)),
    page = Math.min(
      pages,
      Math.max(
        1,
        q.has("around") && mine
          ? Math.ceil(mine.rank / per)
          : Math.floor(Number(q.get("page"))) || 1,
      ),
    );
  return {
    mine,
    rows: ranked.slice((page - 1) * per, page * per),
    pages,
    page,
    total: ranked.length,
    updatedAt: cached?.updatedAt,
  };
}
export type Board = Awaited<ReturnType<typeof board>>;
