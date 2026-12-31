import type { Prisma, Receipt, User } from "@prisma/client";
import { asJson, atomic, db, Fault } from "./db";
import { settings } from "./username";
import { verifiedWallets, assertAllowedWallets } from "./wallets";
import { evaluate, type Valuation } from "./valuation/multichain";

import { rankDefaults, publicName } from "./game-config";
import { type Metrics, round } from "./model";
import { evaluateAndAward as award } from "./achievements";
import { contribute } from "./contracts";
import { enqueue } from "./webhooks/sender";
import type { SolSnapshot } from "./live";
export type RankInfo = {
  key: string;
  label: string;
  tagline: string;
  colorHex: string;
  isBossBanner: boolean;
};
export type Decorations = {
  author: string | null;
  verified: boolean;
  multi: boolean;
  frameKey: string | null;
  rank: RankInfo | null;
  streak: string | null;
  balanceUsd: number | null;
  rankCurrency?: "USDT" | "USD";
};
export function decorations(r: Receipt): Decorations {
  return {
    author: r.authorName?.includes("…") ? "Player" : r.authorName,
    verified: r.isVerifiedOwner,
    multi: r.isAggregated,
    frameKey: r.frameKey,
    rank: r.hideUsd ? null : (r.rankJson as unknown as RankInfo | null),
    streak: r.streakLabelSnapshot,
    rankCurrency:
      r.timeframe === "MULTI" ||
      (r.metricsJson as { rankCurrency?: string } | null)?.rankCurrency ===
        "USDT"
        ? "USDT"
        : "USD",
    balanceUsd:
      r.hideUsd || r.balanceUsdSnapshot == null
        ? null
        : Number(r.balanceUsdSnapshot),
  };
}
export async function analysisSet(wallet: string, u?: User, all = false) {
  if (!all) {
    await assertAllowedWallets(db, [wallet]);
    return [wallet];
  }
  if (!u) throw new Fault("Sign in first", 401);
  const list = (await verifiedWallets(db, u.id))
    .filter((x) => x.chainFamily === "SOLANA")
    .map((x) => x.walletAddress);
  if (!list.length) throw new Fault("No verified wallets");
  if (list.length > (await settings())[u.tier])
    throw new Fault("Wallet limit reached", 409);
  return list;
}
export function aggregate(ms: Metrics[]): Metrics {
  if (ms.length === 1) return ms[0];
  const sum = (
    k: "total" | "realized" | "unrealized" | "trades" | "fees" | "volume",
  ) =>
    ms.every((m) => m[k] != null)
      ? round(ms.reduce((n, m) => n + m[k]!, 0))
      : null;
  const trades = sum("trades")!,
    total = sum("total"),
    basis = ms.map((m) =>
      m.roi && m.total != null ? (m.total * 100) / m.roi : 0,
    );
  if (total == null || ms.some((m, i) => m.trades && basis[i] <= 0))
    throw new Fault("Portfolio cost basis unavailable for this timeframe", 422);
  const capital = basis.reduce((a, b) => a + b, 0);
  const weighted = (k: "win" | "consistency") =>
    trades && ms.every((m) => m[k] != null)
      ? round(ms.reduce((a, m) => a + m[k]! * m.trades, 0) / trades)
      : null;
  return {
    ...ms[0],
    basis: "Combined cost basis · trade-weighted win rate",
    total,
    realized: sum("realized"),
    unrealized: sum("unrealized"),
    roi: capital ? round((total / capital) * 100) : 0,
    win: weighted("win"),
    trades,
    consistency: weighted("consistency"),
    wins: null,
    losses: null,
    avg: trades ? total / trades : null,
    volume: sum("volume"),
    fees: sum("fees"),
    exSol: null,
    drawdown: null,
    series: [],
    flags: [...new Set(ms.flatMap((m) => m.flags))],
    coins: ms
      .flatMap((m) => m.coins)
      .sort((a, b) => Math.abs(b.pnl ?? 0) - Math.abs(a.pnl ?? 0))
      .slice(0, 8),
  };
}
export async function commitReceipt(
  data: Prisma.ReceiptUncheckedCreateInput,
  addresses: string[],
  u?: User,
  sol?: SolSnapshot,
  portfolio?: Valuation,
  lookup = false,
) {
  const v =
    portfolio ??
    (u
      ? await evaluate(
          (await verifiedWallets(db, u.id)).filter((x) =>
            addresses.includes(x.walletAddress),
          ),
        ).catch(() => null)
      : null);
  const usd = v?.complete && !lookup ? round(v.totalVerifiedUsdt) : null;
  return atomic(async (t) => {
    const user = u
      ? await t.user.findUniqueOrThrow({
          where: { id: u.id },
          include: { squadMember: { include: { squad: true } } },
        })
      : null;
    await assertAllowedWallets(t, addresses);
    if (
      user &&
      addresses.length > 1 &&
      addresses.length > (await settings(t))[user.tier]
    )
      throw new Fault("Wallet limit reached", 409);
    const keys = user ? await verifiedWallets(t, user.id) : [];
    const owned =
      !lookup &&
      !!user &&
      addresses.every((a) => keys.some((k) => k.walletAddress === a));
    if (addresses.length > 1 && !owned)
      throw new Fault("Wallet list changed", 409);
    if (
      v &&
      (await t.chainConfig.count({ where: { OR: v.revision } })) !==
        v.revision.length
    )
      throw new Fault("Chain configuration changed", 409);
    const tiers = await t.receiptRankTier.findMany({
      orderBy: { minUsd: "desc" },
    });
    const tier =
      !owned || usd === null
        ? null
        : (tiers.length ? tiers : rankDefaults).find(
            (r) =>
              usd >= Number(r.minUsd) &&
              (r.maxUsd == null || usd <= Number(r.maxUsd)),
          );
    const rank = tier
      ? {
          key: tier.key,
          label: tier.label,
          colorHex: tier.colorHex,
          isBossBanner: tier.isBossBanner,
          tagline: tier.tagline,
        }
      : null;
    const r = await t.receipt.create({
      data: {
        ...data,
        ...(data.metricsJson && typeof data.metricsJson === "object"
          ? {
              metricsJson: asJson({
                ...data.metricsJson,
                rankCurrency: "USDT",
              }),
            }
          : {}),
        ...(sol
          ? {
              metricsJson: asJson({
                ...sol,
                verified: owned,
                rankCurrency: "USDT",
              }),
              verdictStamp: owned ? "VERIFIED" : "LOOKUP",
            }
          : {}),
        hideUsd: !!data.hideUsd || !!(owned && user && !user.showBalancePublic),
        isVerifiedOwner: owned && (!portfolio || portfolio.complete),
        isAggregated:
          addresses.length > 1 ||
          !!(portfolio && portfolio.networks.length > 1),
        analyzedWalletsJson: addresses,
        rankTierKey: rank?.key,
        rankJson: rank ? asJson(rank) : undefined,
        balanceUsdSnapshot: usd,
        authorName: user && owned ? publicName(user) : null,
        streakLabelSnapshot: owned ? user?.streakLabel : null,
        frameKey: owned ? user?.equippedFrameKey : null,
      },
    });
    if (r.isVerifiedOwner && user && v?.complete) {
      await award(t, user.id, "FIRST_PRINT");
      await award(
        t,
        user.id,
        "SURVIVED_BOTTOM",
        usd != null && usd > 0 && usd < 50,
      );
      if (rank?.key === "GOAT") {
        await award(t, user.id, "GOAT_UNLOCKED");
        if (user.activeSquadId) {
          await t.squadActivityLog.create({
            data: {
              squadId: user.activeSquadId,
              actorUserId: user.id,
              type: "GOAT_PULL",
            },
          });
          await enqueue(t, user.activeSquadId, "GOAT_PULL");
        }
      }
      await contribute(t, user.id, "RECEIPT", r.id, [
        "VERIFIED_RECEIPTS",
        ...(usd != null && usd >= 5000 ? ["RANK_5K_PULLS" as const] : []),
        ...(rank?.key === "GOAT" ? ["GOAT_PULLS" as const] : []),
      ]);
    }
    return r;
  });
}
