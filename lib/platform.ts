import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { db, Fault, atomic } from "./db";
import {
  json,
  limit,
  metadata,
  requireAuth,
  sessionName,
  validateSession,
} from "./security";
import { families } from "./chains/types";
import { evaluate } from "./valuation/multichain";
import { assertAllowedWallets, verifiedWallets } from "./wallets";
import { valuations } from "./valuation/engine";
import { suggestLinked } from "./wallets/suggest-linked";
import { arena } from "./b4b/api";
import { devnetControls } from "./stakes/controls";
import { stakeApi } from "./stakes/service";
import { arenaAdmin } from "./arena-admin";
import { networkProfit } from "./board-query";
import { board, eligible } from "./leaderboard";
import { nameSchema, publicName } from "./game-config";
import { profileCard } from "./social";
import { type Metrics } from "./model";
import { normalizeAddress, detectChainFromAddress } from "./chains/address";
import { isDemo } from "./chains/providers";
const visible = {
  status: { in: ["ACTIVE", "VIP"] as ("ACTIVE" | "VIP")[] },
  isDemo: false,
};
async function search(raw: string) {
  const term = raw.trim().replace(/^[@[]|\]$/g, "");
  if (!/^[A-Za-z0-9_:/+\-]{2,100}$/.test(term)) return [];
  const addresses = detectChainFromAddress(term).map(
    (f) => normalizeAddress(f, term).addressCanonical,
  );
  const blocked = await db.blockedWallet.findMany({
    where: { walletAddress: { in: addresses } },
  });
  const available = addresses.filter(
    (a) => !blocked.some((b) => b.walletAddress === a),
  );
  const rows = await db.user.findMany({
    where: {
      ...visible,
      username: { not: null },
      OR: [
        { usernameNormalized: { contains: term.toLowerCase() } },
        { squadMember: { squad: { tagNormalized: term.toUpperCase() } } },
        ...(available.length
          ? [
              {
                showWalletsPublic: true,
                linkedWallets: {
                  some: {
                    addressCanonical: { in: available },
                    isVerified: true,
                  },
                },
              },
            ]
          : []),
      ],
    },
    select: {
      username: true,
      squadMember: { select: { squad: { select: { tag: true } } } },
    },
    take: 16,
  });
  return rows.map((u) => ({ name: publicName(u), href: "/u/" + u.username }));
}
export async function platform(
  req: NextRequest,
  parts: string[],
  body: unknown,
) {
  const [kind, id, sub] = parts,
    path = parts.join("/"),
    query = req.nextUrl.searchParams,
    ip = metadata(req).ip,
    post = req.method === "POST";
  if (path === "chains" && !post)
    return json({
      demo: isDemo(),
      projectId:
        Reflect.get(process.env, "NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID") ||
        null,
      chains: await db.chainConfig.findMany({
        where: { isEnabled: true },
        select: {
          id: true,
          name: true,
          chainFamily: true,
          chainIdNumeric: true,
          supportsAuth: true,
          supportsValuation: true,
        },
        orderBy: { sortOrder: "asc" },
      }),
    });
  if (kind === "valuation") await limit("valuation-ip:" + ip, 60);
  if (path === "valuation/detect" && post) {
    const { address } = z
      .object({ address: z.string().max(100) })
      .strict()
      .parse(body);
    return json(detectChainFromAddress(address));
  }
  if (path === "valuation/lookup" && post) {
    await limit("valuation-lookup:" + ip, 10);
    const session = await validateSession(req.cookies.get(sessionName)?.value);
    if (session) await limit("valuation-lookup-user:" + session.userId, 10);
    const x = z
      .object({
        address: z.string().trim().min(1).max(100),
        chainFamily: z.enum(families).optional(),
        network: z.string().min(1).max(40).optional(),
      })
      .strict()
      .parse(body);
    const possible = detectChainFromAddress(x.address);
    const family =
      x.chainFamily ?? (possible.length === 1 ? possible[0] : undefined);
    if (!family || !possible.includes(family))
      throw new Fault("Check address and choose its network", 400);
    const a = normalizeAddress(family, x.address);
    await assertAllowedWallets(db, [a.addressCanonical]);
    const v = await evaluate([a], { network: x.network });
    return json({
      status: "UNVERIFIED / LOOKUP",
      verified: false,
      demo: v.demo,
      estimated: v.estimated,
      at: v.at,
      networks: v.networks,
      amountUsdt: v.networks.length ? v.totalVerifiedUsdt : null,
      tokens: v.tokens,
      shares: v.shares,
      partialErrors: v.partialErrors,
      hasPartialData: v.hasPartialData,
    });
  }
  if (path === "admin/stakes/devnet") {
    await limit("devnet-controls:" + ip, 24);
    return devnetControls(req, body);
  }
  if (kind === "stakes") return stakeApi(req, parts, body);
  if (kind === "b4b") return arena(req, parts, body);
  if (
    kind === "admin" &&
    parts.length === 2 &&
    ["b4b", "stakes", "leaderboard"].includes(id)
  ) {
    await limit("arena-staff:" + ip, 120);
    return arenaAdmin(req, id, body);
  }
  if (!post && path === "users/search") {
    await limit("lookup:" + ip, 90);
    return json(await search(query.get("q") ?? ""));
  }
  if (!post && path === "leaderboard" && query.has("tab")) {
    await limit("board:" + ip, 100);
    return json(
      await board(
        query,
        (await validateSession(req.cookies.get(sessionName)?.value))?.userId,
      ),
    );
  }
  if (post && path === "wallets/suggest") {
    const u = await requireAuth(req);
    await limit("suggest:" + u.id, 5);
    return json(await suggestLinked(u.id));
  }
  if (
    (path === "valuation" && !post) ||
    (path === "valuation/refresh" && post)
  ) {
    const u = await requireAuth(req);
    await limit("price-user:" + u.id, 12);
    if (post) {
      await limit("manual:" + u.id, 1);
      if (u.cachedBalanceAt && Date.now() - +u.cachedBalanceAt < 60000)
        throw new Fault("Refresh in 60 seconds", 429);
    }
    return json((await valuations([u.id], 0, post))[0]);
  }
  if (kind !== "u" || !id || parts.length > 3) return;
  await limit("profile-public:" + ip, 100);
  const usernameNormalized = nameSchema.parse(id).toLowerCase();
  if (post && sub === "follow") {
    const follow = z
      .object({ follow: z.boolean() })
      .strict()
      .parse(body).follow;
    const actor = await requireAuth(req);
    await limit("follow:" + actor.id, 30);
    await atomic(async (t) => {
      const target = await t.user.findFirstOrThrow({
        where: { ...visible, usernameNormalized },
      });
      if (actor.id === target.id) throw new Fault("Cannot follow yourself");
      const data = { followerId: actor.id, followedId: target.id };
      if (follow)
        await t.userFollow.createMany({ data: [data], skipDuplicates: true });
      else await t.userFollow.deleteMany({ where: data });
    });
    return json({ ok: true });
  }
  if (post || sub) throw new Fault("Not found", 404);
  const viewer = (await validateSession(req.cookies.get(sessionName)?.value))
    ?.user;
  const u = await db.user.findFirst({
    where: { usernameNormalized, isDemo: false },
    select: {
      id: true,
      status: true,
      showBalancePublic: true,
      showWalletsPublic: true,
      acceptChallenges: true,
      cachedBalanceUsdt: true,
      cachedBalanceAt: true,
      cachedBreakdown: true,
      excludeFromLeaderboard: true,
      followers: {
        where: { followerId: viewer?.id ?? "-" },
        select: { createdAt: true },
      },
      _count: { select: { followers: true } },
      receipts: {
        where: {
          isVerifiedOwner: true,
          simulated: false,
          isHidden: false,
          removedAt: null,
          hideUsd: false,
          timeframe: "30d",
        },
        select: { metricsJson: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!u) throw new Fault("Profile unavailable", 404);
  if (u.status === "BANNED") return json({ banned: true });
  const profile = await profileCard(id, viewer);
  const owner = viewer?.id === u.id,
    privileged = owner || ["ADMIN", "SUPER_ADMIN"].includes(viewer?.role ?? "");
  const wallets = await verifiedWallets(db, u.id);
  const profits = u.showBalancePublic ? await networkProfit(u.id) : [];
  const matches = await db.stakedMatch.findMany({
    take: 20,
    where: {
      OR: [{ creatorId: u.id }, { opponentId: u.id }],
      status: "RESOLVED",
      creator: visible,
      opponent: visible,
    },
    orderBy: { endsAt: "desc" },
    select: {
      creatorId: true,
      mode: true,
      network: true,
      stakeAmountRaw: true,
      outcome: true,
      feeBps: true,
      matchCode: true,
    },
  });
  const m = u.receipts[0]?.metricsJson as unknown as Metrics | undefined;
  const valid =
    u.showBalancePublic &&
    u.cachedBalanceAt &&
    +u.cachedBalanceAt > Date.now() - 86400000 &&
    u.cachedBalanceUsdt !== null;
  const rank =
    valid && !u.excludeFromLeaderboard
      ? 1 +
        (await db.user.count({
          where: {
            ...eligible,
            showBalancePublic: true,
            cachedBalanceAt: { gt: new Date(Date.now() - 86400000) },
            cachedBalanceUsdt: { gt: u.cachedBalanceUsdt! },
          },
        }))
      : null;
  return json({
    ...profile,
    owner,
    verified: !!wallets.length,
    followed: !!u.followers.length,
    followers: u._count.followers,
    challenge: u.acceptChallenges,
    position: rank,
    usdt: valid ? Number(u.cachedBalanceUsdt) : null,
    roi: m?.roi,
    win: m?.win,
    publicKeys: u.showWalletsPublic,
    breakdown:
      valid && (privileged || u.showWalletsPublic)
        ? u.cachedBreakdown
        : undefined,
    walletGroups:
      u.showWalletsPublic || privileged
        ? wallets.map((w) => ({
            family: w.chainFamily,
            displayAddress: w.displayAddress,
          }))
        : undefined,
    addresses:
      u.showWalletsPublic || privileged
        ? wallets.map((w) => w.walletAddress)
        : undefined,
    profit: u.showBalancePublic
      ? ["SANDBOX", "DEVNET", "MAINNET"].map((network) => ({
          network,
          value: profits.find((p) => p.network === network)?.value ?? 0,
        }))
      : undefined,
    replays: matches
      .slice(0, 20)
      .map((s) => ({ slug: s.matchCode, network: s.network, mode: s.mode })),
  });
}
