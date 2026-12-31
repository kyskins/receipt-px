import { z } from "zod";
import { db, Fault, atomic } from "./db";
import type { User } from "@prisma/client";
import { createHmac } from "node:crypto";
import { loadPortfolio } from "./providers/portfolio";
import { publicTotal } from "./portfolio";
import { nameSchema } from "./game-config";
import { env } from "./env";
import { evaluateAndAward as award } from "./achievements";
import { week, publicName, reacts } from "./game-config";
import { badge } from "./squads";
import { regions, type Metrics } from "./model";
import { visibleBattle, receipt } from "./service";
export async function updatePrefs(u: User, body: unknown) {
  const data = z
    .object({
      bio: z.string().trim().max(180),
      countryCode: z.enum(regions).optional(),
      showBalancePublic: z.boolean(),
      showWalletsPublic: z.boolean().optional(),
      acceptChallenges: z.boolean().optional(),
      pinnedAchievements: z.array(z.string().max(60)).max(3),
      equippedFrameKey: z.string().max(48).nullable(),
    })
    .strict()
    .parse(body);
  return atomic(async (t) => {
    if (
      data.pinnedAchievements.length !==
      (await t.userAchievement.count({
        where: {
          userId: u.id,
          achievementKey: { in: data.pinnedAchievements },
        },
      }))
    )
      throw new Fault("Pin up to three unlocked badges");
    if (
      data.equippedFrameKey &&
      !(await t.squadMember.findFirst({
        where: {
          userId: u.id,
          squad: { unlockedFrames: { has: data.equippedFrameKey } },
        },
      }))
    )
      throw new Fault("Frame locked");
    await t.user.update({ where: { id: u.id }, data });
    return { ok: true };
  });
}
export async function profileBalance(value: string) {
  const where = {
    usernameNormalized: nameSchema.parse(value).toLowerCase(),
    status: { in: ["ACTIVE", "VIP"] as ("ACTIVE" | "VIP")[] },
    isDemo: false,
    showBalancePublic: true,
  };
  const user = await db.user.findFirst({ where, select: { id: true } });
  if (!user) throw new Fault("Balance unavailable", 404);
  const total = publicTotal(await loadPortfolio(user.id));
  if (
    !(await db.user.findFirst({
      where: { ...where, id: user.id },
      select: { id: true },
    }))
  )
    throw new Fault("Balance unavailable", 404);
  return total;
}
export type PublicBalance = Awaited<ReturnType<typeof profileBalance>>;
export async function profileCard(value: string, viewer?: User) {
  nameSchema.parse(value);
  const u = await db.user.findFirst({
    where: {
      usernameNormalized: value.toLowerCase(),
      OR: [
        { status: { in: ["ACTIVE", "VIP"] } },
        {
          status: "SHADOWBANNED",
          ...(["ADMIN", "SUPER_ADMIN"].includes(viewer?.role ?? "")
            ? {}
            : { id: viewer?.id ?? "-" }),
        },
      ],
      isDemo: false,
    },
    select: {
      id: true,
      username: true,
      showWalletsPublic: true,
      cachedBreakdown: true,
      cachedBalanceAt: true,
      avatarVersion: true,
      bio: true,
      countryCode: true,
      badges: true,
      showBalancePublic: true,
      streakLabel: true,
      currentWinStreak: true,
      bestWinStreak: true,
      pinnedAchievements: true,
      squadMember: { select: { squad: { select: badge } } },
      achievements: {
        where: { achievement: { isActive: true } },
        orderBy: { unlockedAt: "desc" },
        take: 100,
        select: {
          unlockedAt: true,
          achievement: {
            select: { key: true, title: true, description: true, rarity: true },
          },
        },
      },
      receipts: {
        where: {
          isVerifiedOwner: true,
          simulated: false,
          isHidden: false,
          removedAt: null,
        },
        select: {
          slug: true,
          timeframe: true,
          rankTierKey: true,
          hideUsd: true,
          balanceUsdSnapshot: true,
        },
        take: 30,
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!u) throw new Fault("Profile unavailable", 404);
  const battles = await db.battle.findMany({
    where: {
      ...visibleBattle,
      status: "FINISHED",
      simulated: false,
      OR: [{ creatorUserId: u.id }, { opponentUserId: u.id }],
    },
    take: 20,
    select: { slug: true, scoreA: true, scoreB: true },
    orderBy: { createdAt: "desc" },
  });
  const best = u.receipts
    .filter((x) => !x.hideUsd && x.rankTierKey)
    .sort(
      (a, b) => Number(b.balanceUsdSnapshot) - Number(a.balanceUsdSnapshot),
    )[0];
  return {
    name: publicName(u),
    networks:
      u.showWalletsPublic && u.showBalancePublic && u.cachedBalanceAt
        ? (u.cachedBreakdown as { networks?: string[] } | null)?.networks
        : undefined,
    avatar: u.id + u.avatarVersion,
    bio: u.bio,
    badges: u.badges,
    country: u.countryCode,
    rank: u.showBalancePublic ? best?.rankTierKey : null,
    streak: u.streakLabel,
    wins: u.currentWinStreak,
    record: u.bestWinStreak,
    squad: u.squadMember?.squad,
    achievements: u.achievements
      .map(({ achievement, unlockedAt }) => ({
        ...achievement,
        unlockedAt: unlockedAt.toISOString(),
        pinned: u.pinnedAchievements.includes(achievement.key),
      }))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    showBalance: u.showBalancePublic,
    receipts: u.receipts.slice(0, 30).map((r) => ({
      slug: r.slug,
      timeframe: r.timeframe,
      rank: !u.showBalancePublic || r.hideUsd ? null : r.rankTierKey,
    })),
    battles,
  };
}
export async function social(
  slug: string,
  u: User | undefined,
  ip: string,
  body?: unknown,
) {
  const voterHash =
    u?.id ??
    createHmac("sha256", env().SESSION_SECRET)
      .update("reaction:" + ip)
      .digest("hex");
  const r = await db.receipt.findFirst({
    where: {
      slug,
      isHidden: false,
      simulated: false,
      removedAt: null,
      OR: [
        { creator: null },
        { creator: { status: { in: ["ACTIVE", "VIP"] } } },
      ],
    },
    include: { hallSubmission: true },
  });
  if (!r) throw new Fault("Receipt unavailable", 404);
  const receiptId = r.id,
    where = { receiptId_voterHash: { receiptId, voterHash } };
  if (body !== undefined) {
    const type = z
      .object({ type: z.enum(reacts) })
      .strict()
      .parse(body).type;
    await atomic(async (t) => {
      const a = await t.receiptReaction.findUnique({ where });
      if (a?.type === type) await t.receiptReaction.delete({ where });
      else
        await t.receiptReaction.upsert({
          where,
          create: { receiptId, voterHash, type, userId: u?.id },
          update: { type },
        });
      if (r.isVerifiedOwner && r.createdByUserId)
        await award(
          t,
          r.createdByUserId,
          "CROWD_FAVORITE",
          (await t.receiptReaction.count({ where: { receiptId } })) >= 25,
        );
    });
  }
  const [counts, mine] = await Promise.all([
    db.receiptReaction.groupBy({
      by: ["type"],
      where: { receiptId },
      _count: true,
    }),
    db.receiptReaction.findUnique({ where }),
  ]);
  return {
    counts: reacts.map((v) => counts.find((x) => x.type === v)?._count ?? 0),
    mine: mine?.type,
    submitted: !!r.hallSubmission,
    eligible:
      !!u &&
      r.createdByUserId === u.id &&
      r.isVerifiedOwner &&
      !r.hideUsd &&
      !["SOL", "MULTI"].includes(r.timeframe),
  };
}
export async function submit(u: User, slug: string) {
  await receipt(slug);
  return atomic(async (t) => {
    const r = await t.receipt.findFirst({
      where: {
        slug,
        createdByUserId: u.id,
        isVerifiedOwner: true,
        isHidden: false,
        hideUsd: false,
        simulated: false,
        timeframe: { notIn: ["SOL", "MULTI"] },
      },
    });
    if (!r || !u.showBalancePublic || u.status === "SHADOWBANNED")
      throw new Fault("Your verified public P&L receipt is required", 403);
    const m = r.metricsJson as unknown as Metrics;
    if (
      !m.total ||
      !m.roi ||
      Math.sign(m.total) !== Math.sign(m.roi) ||
      week(r.createdAt) !== week()
    )
      throw new Fault("Choose a non-zero P&L receipt from this week");
    await t.hallSubmission.create({
      data: {
        weekKey: week(),
        userId: u.id,
        receiptId: r.id,
        roiPercent: m.roi,
        pnlUsd: m.total,
        board: m.total > 0 ? "FAME" : "SHAME",
      },
    });
    await award(t, u.id, "HALL_BOLD", m.total < 0);
    return { ok: true };
  });
}
export async function hall(last: boolean) {
  const rows = await db.hallSubmission.findMany({
    take: 500,
    orderBy: { id: "desc" },
    where: {
      weekKey: week(new Date(Date.now() - (last ? 604800000 : 0))),
      isHidden: false,
      user: {
        isDemo: false,
        showBalancePublic: true,
        excludeFromLeaderboard: false,
        status: { in: ["ACTIVE", "VIP"] },
      },
      receipt: {
        isHidden: false,
        simulated: false,
        isVerifiedOwner: true,
        hideUsd: false,
        removedAt: null,
      },
    },
    select: {
      user: {
        select: {
          username: true,
          showWalletsPublic: true,
          cachedBreakdown: true,
          cachedBalanceAt: true,
          squadMember: { select: { squad: { select: { tag: true } } } },
        },
      },
      receipt: {
        select: { slug: true, _count: { select: { reactions: true } } },
      },
      roiPercent: true,
      pnlUsd: true,
      board: true,
    },
  });
  return rows.map(({ user, receipt, ...r }) => ({
    ...r,
    slug: receipt.slug,
    name: publicName(user),
    username: user.username,
    reactions: receipt._count.reactions,
  }));
}
export type Social = Awaited<ReturnType<typeof social>>;
export type Hall = Awaited<ReturnType<typeof hall>>;
export type PublicProfile = Awaited<ReturnType<typeof profileCard>>;
