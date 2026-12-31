import { normalizeAddress, detectChainFromAddress } from "./chains/address";
import { families } from "./chains/types";
import { evaluate } from "./valuation/multichain";
import { z } from "zod";
import type { PortfolioPrint } from "./live";
import { verifiedWallets, assertAllowedWallets } from "./wallets";
import "server-only";
import { aggregate, commitReceipt, decorations, analysisSet } from "./ranks";
import { victory } from "./streaks";
import { publicName } from "./game-config";
import { metadata, requireAuth } from "./security";
import type { NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import type { Battle, Receipt, User } from "@prisma/client";
import { db, Fault, atomic, asJson } from "./db";
import { snapshot, hasPnl, market } from "./providers";
import { readSol } from "./providers/chain";
import type { BalanceSlip, SolSnapshot } from "./live";
import {
  defaults,
  options,
  stamp,
  duel,
  round,
  type Frame,
  type Metrics,
  type Slip,
  type Filter,
  type Policy,
  type Match,
  type Ranked,
  type Mode,
  type Settings,
} from "./model";
import { post } from "./db";
export const slug = () => randomBytes(12).toString("base64url");
export async function policy(): Promise<Policy> {
  const [v, f] = await Promise.all([
    db.siteSetting.findUnique({ where: { key: "policy" } }),
    db.featureFlag.findMany(),
  ]);
  return {
    config: options.parse(v?.valueJson ?? defaults),
    flags: Object.fromEntries(f.map((r) => [r.key, r.enabled])),
    pnl: hasPnl(),
  };
}
export function allowed(p: Policy, key: string) {
  if (p.flags.maintenance || !p.flags[key])
    throw new Fault("Temporarily disabled", 503);
}
function projectMetrics(m: Metrics, wallet: string, hidden: boolean): Metrics {
  const money = (value: number | null) => (hidden ? null : value);
  return {
    wallet,
    frame: m.frame,
    source: m.source,
    time: m.time,
    basis: m.basis,
    realized: money(m.realized),
    unrealized: money(m.unrealized),
    total: money(m.total),
    roi: m.roi,
    win: m.win,
    wins: m.wins,
    losses: m.losses,
    trades: m.trades,
    avg: money(m.avg),
    exSol: money(m.exSol),
    fees: money(m.fees),
    volume: money(m.volume),
    consistency: m.consistency,
    drawdown: money(m.drawdown),
    sol: null,
    flags: m.flags,
    series: hidden ? [] : m.series,
    coins: m.coins
      .slice(0, 100)
      .map(({ symbol, mint, roi, meme, dust, pnl }) => ({
        symbol: symbol.slice(0, 32),
        mint,
        roi,
        meme,
        dust,
        ...(hidden ? {} : { pnl }),
      })),
  };
}
export function safeReceipt(r: Receipt): Slip {
  const { slug, metricsJson, verdictStamp, hideUsd, excludeSol, hideDust } = r;
  const m = metricsJson as unknown as Metrics;
  const metrics = projectMetrics(
    m,
    hideUsd || r.isVerifiedOwner || r.isAggregated ? "" : m.wallet,
    hideUsd,
  );
  return {
    slug,
    decor: decorations(r),
    metricsJson: metrics,
    verdictStamp,
    hideUsd,
    excludeSol,
    hideDust,
  };
}
function publicSol(r: Receipt): BalanceSlip {
  const m = r.metricsJson as unknown as SolSnapshot;
  return {
    kind: "balance",
    decor: decorations(r),
    slug: r.slug,
    metricsJson: {
      wallet: r.hideUsd || r.isVerifiedOwner || r.isAggregated ? "" : m.wallet,
      verified: r.isVerifiedOwner,
      slot: m.slot,
      time: m.time,
      lamports: r.hideUsd ? null : m.lamports,
      market: r.hideUsd ? null : m.market,
    },
    hideUsd: r.hideUsd,
    verdictStamp: r.verdictStamp,
  };
}
export async function saveSol(
  m: SolSnapshot,
  hideUsd: boolean,
  p: Policy,
  u?: User,
  addresses = [m.wallet],
) {
  allowed(p, "receipts");
  return publicSol(
    await commitReceipt(
      {
        walletAddress: m.wallet,
        timeframe: "SOL",
        slug: slug(),
        metricsJson: asJson(m),
        topTradesJson: [],
        createdByUserId: u?.id,
        hideUsd,
        verdictStamp: m.verified ? "SIGNED IN" : "ON CHAIN",
      },
      addresses,
      u,
      m,
    ),
  );
}
export async function printSol(
  wallet: string,
  hideUsd: boolean,
  p: Policy,
  u?: User,
  all = false,
) {
  allowed(p, "receipts");
  const addresses = await analysisSet(wallet, u, all);
  wallet = addresses[0];
  const [r, quote] = await Promise.all([
    readSol(addresses),
    hideUsd ? null : market().catch(() => null),
  ]);
  return saveSol(
    {
      wallet,
      slot: r.slot,
      time: r.time,
      market: quote,
      lamports: r.lamports.reduce((a, b) => a + BigInt(b), 0n).toString(),
      verified: wallet === u?.walletAddress,
    },
    hideUsd,
    p,
    u,
    addresses,
  );
}
function publicPortfolio(r: Receipt): BalanceSlip {
  const m = r.metricsJson as unknown as PortfolioPrint;
  return {
    kind: "balance",
    slug: r.slug,
    verdictStamp: m.status,
    hideUsd: r.hideUsd,
    decor: decorations(r),
    portfolio: {
      ...m,
      amount: r.hideUsd ? null : m.amount,
      tokens: r.hideUsd ? [] : m.tokens,
    },
    metricsJson: {
      wallet: "",
      verified: r.isVerifiedOwner,
      market: null,
      time: m.time,
      lamports: null,
      slot: 0,
    },
  };
}
export async function printPortfolio(body: unknown, p: Policy, u?: User) {
  allowed(p, "receipts");
  const x = z
    .object({
      wallet: z.string().trim().max(100).optional(),
      family: z.enum(families).optional(),
      network: z.string().max(40).optional(),
      all: z.boolean().default(false),
      hideUsd: z.boolean().default(false),
    })
    .strict()
    .parse(body);
  const keys = u ? await verifiedWallets(db, u.id) : [];
  if (x.all && !keys.length) throw new Fault("Sign in first", 401);
  const raw = x.wallet || u?.walletAddress || "";
  const detected = detectChainFromAddress(raw),
    f = x.family ?? (detected.length === 1 ? detected[0] : undefined);
  if (!x.all && (!f || !detected.includes(f)))
    throw new Fault("Check your address and choose a network");
  const a = x.all ? null : normalizeAddress(f!, raw);
  const owned = a
    ? keys.find(
        (k) =>
          k.chainFamily === a.chainFamily &&
          k.addressCanonical === a.addressCanonical,
      )
    : null;
  const wallets = a ? [owned ?? a] : keys,
    lookup = !!a && !owned;
  await assertAllowedWallets(
    db,
    wallets.map((w) => w.addressCanonical),
  );
  const v = await evaluate(wallets, { network: x.network });
  const m: PortfolioPrint = {
    networks: v.networks,
    tokens: v.tokens,
    amount: v.networks.length ? v.totalVerifiedUsdt : null,
    time: v.at,
    status:
      [
        lookup ? "UNVERIFIED / LOOKUP" : "",
        v.demo ? "DEMO DATA" : "",
        v.hasPartialData ? "PARTIAL" : "",
        v.estimated ? "EST." : "",
      ]
        .filter(Boolean)
        .join(" · ") || "VERIFIED",
  };
  if (v.demo || !v.complete) m.status = m.status || "PARTIAL";
  return publicPortfolio(
    await commitReceipt(
      {
        slug: slug(),
        timeframe: "MULTI",
        walletAddress: v.addresses[0],
        hideUsd: x.hideUsd,
        metricsJson: asJson(m),
        topTradesJson: [],
        createdByUserId: lookup ? null : u?.id,
        verdictStamp: m.status,
      },
      v.addresses,
      lookup ? undefined : u,
      undefined,
      v,
      lookup,
    ),
  );
}
export async function receipt(id: string) {
  const r = await db.receipt.findFirst({
    where: {
      slug: id,
      isHidden: false,
      simulated: false,
      removedAt: null,
      OR: [
        { creator: null },
        { creator: { status: { in: ["ACTIVE", "VIP"] } } },
      ],
    },
    include: { creator: { select: { showBalancePublic: true } } },
  });
  if (!r) throw new Fault("Receipt unavailable", 404);
  if (r.creator && !r.creator.showBalancePublic) r.hideUsd = true;
  if (r.timeframe === "MULTI") return publicPortfolio(r);
  if (r.timeframe === "SOL") return publicSol(r);
  const out = safeReceipt(r);
  const hidden = await db.tokenModeration.findMany({
    where: {
      status: "HIDDEN",
      mintAddress: { in: out.metricsJson.coins.map((c) => c.mint) },
    },
    select: { mintAddress: true },
  });
  out.metricsJson.coins = out.metricsJson.coins.filter(
    (c) => !hidden.some((x) => x.mintAddress === c.mint),
  );
  return out;
}
export async function printReceipt(
  walletAddress: string,
  timeframe: Frame,
  f: Filter & { hideUsd: boolean },
  p: Policy,
  u?: User,
  all = false,
) {
  allowed(p, "receipts");
  const addresses = await analysisSet(walletAddress, u, all);
  walletAddress = addresses[0];
  const m = aggregate(
    await Promise.all(
      addresses.map((a) => snapshot(a, timeframe, p.config, f)),
    ),
  );
  const r = await commitReceipt(
    {
      slug: slug(),
      walletAddress,
      timeframe,
      createdByUserId: u?.id,
      metricsJson: asJson(m),
      topTradesJson: asJson(m.coins),
      hideUsd: f.hideUsd,
      hideDust: f.hideDust,
      excludeSol: f.excludeSol,
      verdictStamp: stamp(m, p.config),
    },
    addresses,
    u,
  );
  return safeReceipt(r);
}
export const duration = (frame: Frame) =>
  frame === "24h" ? 86400000 : frame === "7d" ? 604800000 : 2592000000;
function clean(m: unknown, hideUsd: boolean) {
  if (!m) return null;
  const v = projectMetrics(m as Metrics, "", hideUsd);
  return {
    ...v,
    coins: v.coins.slice(0, 1),
    series: [],
    sol: null,
  };
}
export function publicBattle(b: Battle): Match {
  // Public feeds can load snapshots without their owners' current privacy flags.
  const hideUsd = !!(b.creatorUserId || b.opponentUserId);
  return {
    slug: b.slug,
    status: b.status,
    title: b.title,
    type: b.type,
    mode: b.mode,
    timeframe: b.timeframe as Frame,
    walletA: "Player A",
    walletB: b.walletB ? "Player B" : null,
    isFeatured: b.isFeatured,
    scoreA: b.scoreA,
    scoreB: b.scoreB,
    winnerWallet: b.winnerWallet
      ? b.winnerWallet === b.walletA
        ? "Player A"
        : "Player B"
      : null,
    flagsJson: (b.flagsJson ?? []) as string[],
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
    startSnapshotA: clean(b.startSnapshotA, hideUsd),
    startSnapshotB: clean(b.startSnapshotB, hideUsd),
    endSnapshotA: clean(b.endSnapshotA, hideUsd),
    endSnapshotB: clean(b.endSnapshotB, hideUsd),
  };
}
async function pair(
  a: string,
  b: string,
  frame: Frame,
  c: Settings,
  mode: Mode,
  fresh: boolean,
) {
  await assertAllowedWallets(db, [a, b]);
  if (a === b) throw new Fault("Choose two different wallets");
  const x = await snapshot(a, frame, c, { mode }, fresh),
    y = await snapshot(b, frame, c, { mode }, fresh);
  if (x.source !== y.source) throw new Fault("Incompatible data sources", 409);
  return [x, y];
}
export async function instant(
  walletA: string,
  walletB: string,
  timeframe: Frame,
  p: Policy,
  user?: User,
) {
  allowed(p, "battles");
  const [a, b] = await pair(
    walletA,
    walletB,
    timeframe,
    p.config,
    "STANDARD",
    false,
  );
  const now = new Date();
  const result = await atomic(async (t) => {
    const result = await t.battle.create({
      data: {
        walletA,
        walletB,
        timeframe,
        creatorUserId: user?.id,
        slug: slug(),
        type: "INSTANT",
        status: "FINISHED",
        startsAt: now,
        endsAt: now,
        weights: p.config.weights,
        endSnapshotA: asJson(a),
        endSnapshotB: asJson(b),
        ...duel(a, b, p.config.weights),
      },
    });
    await t.bandBattle.create({
      data: {
        slug: result.slug,
        labelA: "Player A",
        labelB: "Player B",
        hideUsd: true,
        startsAt: new Date(Date.now() + 10000),
        result:
          result.winnerWallet === walletA
            ? "A"
            : result.winnerWallet === walletB
              ? "B"
              : "Draw",
        metrics: [a, b].map((v) => ({
          stack: null,
          top: null,
          trades: v.trades,
          accuracy: v.win,
          exSol: null,
        })),
      },
    });
    return result;
  });
  return { ...publicBattle(result), arena: result.slug };
}
export async function join(id: string, u: User, p: Policy) {
  allowed(p, "challenges");
  allowed(p, "battles");
  if (!u.primarySolanaWallet)
    throw new Fault("Link Solana for historical P&L", 409);
  u = { ...u, walletAddress: u.primarySolanaWallet };
  const b = await db.battle.findFirst({
    where: { slug: id, status: "PENDING", simulated: false },
  });
  if (
    !b ||
    b.creatorUserId === u.id ||
    b.walletA === u.walletAddress ||
    (b.walletB && b.walletB !== u.walletAddress)
  )
    throw new Fault("Challenge unavailable", 409);
  const [a, d] = await pair(
    b.walletA,
    u.walletAddress,
    b.timeframe as Frame,
    p.config,
    b.mode,
    true,
  );
  const startsAt = new Date(),
    endsAt = new Date(+startsAt + duration(b.timeframe as Frame));
  return publicBattle(
    await db.battle.update({
      where: { id: b.id, status: "PENDING" },
      data: {
        startsAt,
        endsAt,
        opponentUserId: u.id,
        walletB: u.walletAddress,
        startSnapshotA: asJson(a),
        startSnapshotB: asJson(d),
        status: "ACTIVE",
      },
    }),
  );
}
function delta(end: Metrics, start: Metrics) {
  if (start.source !== end.source)
    throw new Fault("Snapshot provider changed", 409);
  return {
    ...end,
    roi: round(end.roi - start.roi),
    total: round((end.total ?? 0) - (start.total ?? 0)),
  };
}
export async function settle(
  b: Battle,
  c: Settings,
  refresh = false,
  admin?: { req: NextRequest; reason: string },
) {
  if (!b.walletB || b.status === "CANCELLED" || b.status === "PENDING")
    throw new Fault("No active pair", 409);
  const instant = b.type === "INSTANT";
  if (!instant && b.status === "FINISHED")
    throw new Fault("Season result is final", 409);
  if (!instant && b.endsAt > new Date())
    throw new Fault("This match is still running", 409);
  const [a, d] = await pair(
    b.walletA,
    b.walletB,
    b.timeframe as Frame,
    c,
    b.mode,
    true,
  );
  const x = instant ? a : delta(a, b.startSnapshotA as unknown as Metrics),
    y = instant ? d : delta(d, b.startSnapshotB as unknown as Metrics);
  const score = duel(
    x,
    y,
    refresh ? c.weights : (b.weights as number[]),
    b.mode,
  );
  return atomic(async (t) => {
    const actor = admin ? await requireAuth(admin.req, "ADMIN", t) : null;
    const updated = await t.battle.update({
      where: { id: b.id, status: b.status },
      data: {
        ...score,
        status: "FINISHED",
        weights: refresh ? c.weights : (b.weights as number[]),
        endSnapshotA: asJson(a),
        endSnapshotB: asJson(d),
      },
    });
    if (!instant)
      await t.bandBattle.upsert({
        where: { slug: b.slug },
        update: {},
        create: {
          slug: b.slug,
          labelA: "Player A",
          labelB: "Player B",
          hideUsd: true,
          startsAt: new Date(Date.now() + 10000),
          result:
            score.winnerWallet === b.walletA
              ? "A"
              : score.winnerWallet === b.walletB
                ? "B"
                : "Draw",
          metrics: [x, y].map((v) => ({
            stack: null,
            top: null,
            trades: v.trades,
            accuracy: v.win,
            exSol: null,
          })),
        },
      });
    if (!instant && score.winnerWallet) {
      const participant = (id: string | null, walletAddress: string) =>
        id
          ? t.user.findFirst({
              where: {
                id,
                linkedWallets: { some: { walletAddress, isVerified: true } },
              },
            })
          : null;
      const host = await participant(b.creatorUserId, a.wallet);
      const rival = await participant(b.opponentUserId, d.wallet);
      const [winner, loser] =
        score.winnerWallet === a.wallet ? [host, rival] : [rival, host];
      if (
        winner &&
        loser &&
        winner.id !== loser.id &&
        ["ACTIVE", "VIP"].includes(winner.status) &&
        ["ACTIVE", "VIP"].includes(loser.status)
      ) {
        const last = async (id: string) => {
          const r = await t.receipt.findFirst({
            where: {
              createdByUserId: id,
              isVerifiedOwner: true,
              balanceUsdSnapshot: { not: null },
            },
            orderBy: { createdAt: "desc" },
          });
          return r ? Number(r.balanceUsdSnapshot) : null;
        };
        await victory(
          t,
          winner.id,
          loser.id,
          b.id,
          await last(winner.id),
          await last(loser.id),
          false,
          !!(a.funder && a.funder === d.funder),
        );
        await post(
          t,
          winner.id,
          "XP",
          100,
          "Battle win",
          "VICTORY",
          undefined,
          b.id,
        );
        await post(
          t,
          winner.id,
          "ELO",
          16,
          "Battle win",
          "VICTORY",
          undefined,
          b.id,
        );
        if (!winner.badges.includes("DUELIST"))
          await t.user.update({
            where: { id: winner.id },
            data: { badges: { push: "DUELIST" } },
          });
        if (loser && loser.eloRating > 0)
          await post(
            t,
            loser.id,
            "ELO",
            -Math.min(16, loser.eloRating),
            "Battle loss",
            "MATCH",
            undefined,
            b.id,
          );
      }
    }
    if (admin && actor)
      await t.auditLog.create({
        data: {
          actorId: actor.id,
          action: "recalculate",
          targetType: "battle",
          targetId: b.id,
          beforeJson: asJson(b),
          afterJson: asJson(updated),
          reason: admin.reason,
          ...metadata(admin.req),
        },
      });
    return updated;
  });
}
export async function battle(id: string) {
  const b = await db.battle.findUnique({
    where: { slug: id, simulated: false },
  });
  if (!b) throw new Fault("Battle not found", 404);
  const users = await db.user.findMany({
    where: {
      id: {
        in: [b.creatorUserId, b.opponentUserId].filter(
          (id): id is string => !!id,
        ),
      },
      isDemo: false,
    },
    select: {
      id: true,
      status: true,
      username: true,
      streakLabel: true,
      squadMember: { select: { squad: { select: { tag: true } } } },
    },
  });
  if (users.some((u) => !["ACTIVE", "VIP"].includes(u.status)))
    throw new Fault("Battle not found", 404);
  const names: Record<string, string> = {};
  for (const u of users)
    if (
      u.username &&
      b.type !== "INSTANT" &&
      ["ACTIVE", "VIP"].includes(u.status)
    )
      names[u.id === b.creatorUserId ? "Player A" : "Player B"] =
        publicName(u) + (u.streakLabel ? " · " + u.streakLabel : "");
  const show = await db.bandBattle.findUnique({
    where: { slug: b.slug },
    select: { slug: true },
  });
  return { ...publicBattle(b), names, arena: show?.slug };
}
export async function leaders(frame: Frame): Promise<Ranked[]> {
  const users = await db.user.findMany({
    where: {
      showBalancePublic: true,
      excludeFromLeaderboard: false,
      status: { in: ["ACTIVE", "VIP"] },
      isDemo: false,
    },
    include: { squadMember: { include: { squad: { select: { tag: true } } } } },
    orderBy: { xpBalance: "desc" },
    take: 1000,
  });
  const receipts = await db.$queryRaw<
    { createdByUserId: string; metricsJson: unknown }[]
  >`SELECT DISTINCT ON (r."createdByUserId") r."createdByUserId",r."metricsJson" FROM "Receipt" r JOIN "User" u ON r."createdByUserId"=u.id AND r."walletAddress"=u."walletAddress" WHERE r."isVerifiedOwner" AND NOT r."simulated" AND r.timeframe=${frame} AND NOT r."isHidden" AND NOT r."hideUsd" AND r."removedAt" IS NULL AND r."createdByUserId" = ANY(${users.map((u) => u.id)}::text[]) ORDER BY r."createdByUserId", r."createdAt" DESC`;
  const own = new Map(receipts.map((r) => [r.createdByUserId, r]));
  const wins = await db.battle.groupBy({
    by: ["winnerWallet"],
    where: {
      simulated: false,
      timeframe: frame,
      winnerWallet: { in: users.map((u) => u.walletAddress) },
      status: "FINISHED",
      type: { not: "INSTANT" },
    },
    _count: true,
  });
  return users
    .flatMap((u) => {
      const r = own.get(u.id);
      if (!r) return [];
      const m = r.metricsJson as Metrics;

      return [
        {
          wallet: u.id,
          handle: u.username,
          name: publicName(u),
          country: u.countryCode,
          roi: m.roi,
          consistency: m.consistency,
          trades: m.trades,
          wins:
            wins.find((w) => w.winnerWallet === u.walletAddress)?._count ?? 0,
          xp: u.xpBalance,
          elo: u.eloRating,
          bot: u.isBot,
        },
      ];
    })
    .sort((a, b) => b.roi - a.roi);
}
export const visibleBattle = {
  NOT: [
    { creator: { status: { notIn: ["ACTIVE" as const, "VIP" as const] } } },
    { opponent: { status: { notIn: ["ACTIVE" as const, "VIP" as const] } } },
  ],
};
export async function home() {
  const [r, b, w, featured, recent, ranking] = await Promise.all([
    db.receipt.count({
      where: {
        isHidden: false,
        simulated: false,
        removedAt: null,
        OR: [
          { creator: null },
          { creator: { status: { in: ["ACTIVE", "VIP"] } } },
        ],
      },
    }),
    Promise.all([
      db.battle.count({
        where: { ...visibleBattle, simulated: false, status: "FINISHED" },
      }),
      db.liveRoom.count({ where: { state: "FINISHED" } }),
    ]).then(([x, y]) => x + y),
    db.$queryRaw<
      { n: bigint; v: number }[]
    >`SELECT COUNT(DISTINCT "walletAddress") as n,COALESCE(SUM(("metricsJson"->>'volume')::float8),0) as v FROM "Receipt" r WHERE NOT "simulated" AND NOT "isHidden" AND NOT "hideUsd" AND "removedAt" IS NULL AND NOT EXISTS(SELECT 1 FROM "User" u WHERE u.id=r."createdByUserId" AND (u.status NOT IN ('ACTIVE','VIP') OR NOT u."showBalancePublic"))`,
    db.battle.findFirst({
      where: {
        simulated: false,
        ...visibleBattle,
        isFeatured: true,
        status: { not: "CANCELLED" },
      },
    }),
    db.battle.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
      where: {
        ...visibleBattle,
        simulated: false,
        status: { not: "CANCELLED" },
      },
    }),
    leaders("7d"),
  ]);
  return {
    pnl: hasPnl(),
    stats: [r, b, Number(w[0].n), w[0].v],
    featured: featured ? publicBattle(featured) : null,
    recent: recent.map(publicBattle),
    leaders: ranking,
  };
}
