import type { WarAutoClass } from "@prisma/client";
import { db, type Tx } from "../db";
import type { Metrics } from "../model";
import { publicName, rankDefaults } from "../game-config";
export function classify(
  usd: number | null,
  wr: number | null,
  trades: number,
  tiers: { key: string; minUsd: unknown }[] = rankDefaults,
): WarAutoClass {
  const min = (k: string, v: number) =>
    Number(tiers.find((t) => t.key === k)?.minUsd ?? v);
  if (usd != null && usd >= min("GOAT", 500000)) return "GOAT";
  if (usd != null && usd >= min("WHALE", 100000)) return "WHALE";
  if (usd != null && usd < min("DECENT", 500)) return "BROKE";
  if ((wr ?? 0) >= 62 && trades >= 20) return "SNIPER";
  if (trades >= 80) return "DEGEN";
  return (wr ?? 0) >= 50 ? "SNIPER" : "DEGEN";
}
export async function roster(squadId: string, t: Tx = db, forDraft = false) {
  const [members, tiers] = await Promise.all([
    t.squadMember.findMany({
      where: {
        squadId,
        user: {
          isDemo: false,
          ...(forDraft ? { primarySolanaWallet: { not: null } } : {}),
          status: { in: ["ACTIVE", "VIP"] },
          linkedWallets: { some: { isVerified: true, isPrimary: true } },
        },
      },
      take: 250,
      orderBy: { joinedAt: "asc" },
      include: {
        squad: { select: { tag: true } },
        user: {
          select: {
            id: true,
            username: true,
            walletAddress: true,
            primarySolanaWallet: true,
            showBalancePublic: true,
            streakLabel: true,
            avatarVersion: true,
            receipts: {
              where: {
                isVerifiedOwner: true,
                isHidden: false,
                simulated: false,
                hideUsd: false,
              },
              select: { balanceUsdSnapshot: true, rankTierKey: true },
              orderBy: { balanceUsdSnapshot: { sort: "desc", nulls: "last" } },
              take: 1,
            },
          },
        },
      },
    }),
    t.receiptRankTier.findMany(),
  ]);
  const ids = members.map((m) => m.userId);
  const [recent, best, blocked] = await Promise.all([
    t.receipt.findMany({
      where: {
        createdByUserId: { in: ids },
        timeframe: "30d",
        simulated: false,
        isVerifiedOwner: true,
        hideUsd: false,
        removedAt: null,
        isHidden: false,
      },
      distinct: ["createdByUserId"],
      orderBy: { createdAt: "desc" },
      select: { createdByUserId: true, metricsJson: true },
    }),
    t.receipt.findMany({
      where: {
        createdByUserId: { in: ids },
        simulated: false,
        isVerifiedOwner: true,
        hideUsd: false,
        removedAt: null,
        isHidden: false,
        balanceUsdSnapshot: { not: null },
      },
      distinct: ["createdByUserId"],
      orderBy: { createdAt: "desc" },
      select: { createdByUserId: true, balanceUsdSnapshot: true },
    }),
    t.blockedWallet.findMany({
      where: {
        walletAddress: {
          in: members.flatMap(({ user: u }) => [
            u.walletAddress,
            u.primarySolanaWallet ?? u.walletAddress,
          ]),
        },
      },
    }),
  ]);
  return members
    .filter(
      (m) =>
        !blocked.some(
          (b) =>
            b.walletAddress === m.user.walletAddress ||
            (forDraft && b.walletAddress === m.user.primarySolanaWallet),
        ),
    )
    .map((m) => {
      const u = m.user,
        data = recent.find((x) => x.createdByUserId === u.id)
          ?.metricsJson as unknown as Metrics | undefined,
        b = best.find((x) => x.createdByUserId === u.id)?.balanceUsdSnapshot,
        usd = b == null || !u.showBalancePublic ? null : Number(b);
      return {
        id: u.id,
        squadId,
        role: m.role,
        contributed: m.contributedXp,
        name: publicName({ ...u, squadMember: m }),
        username: u.username,
        rank: u.showBalancePublic ? (u.receipts[0]?.rankTierKey ?? null) : null,
        streak: u.streakLabel,
        avatar: u.id + u.avatarVersion,
        autoClass: classify(usd, data?.win ?? null, data?.trades ?? 0, tiers),
        consistency: data?.consistency ?? 0,
        roi: data?.roi ?? null,
        win: data?.win ?? null,
        trades: data?.trades ?? null,
      };
    });
}
export type Player = Awaited<ReturnType<typeof roster>>[number];
