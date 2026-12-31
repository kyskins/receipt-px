import "server-only";
import { settings } from "./username";
import { z } from "zod";
import type { User } from "@prisma/client";
import { db, atomic, Fault } from "./db";
import { address, regions } from "./model";
import { hash, secret, sessionName } from "./security";
import { publicBattle } from "./service";
import { rpc } from "./providers";
import { env } from "./env";
import type { NextRequest } from "next/server";
export const details = {
  sessions: {
    select: {
      id: true,
      createdAt: true,
      revokedAt: true,
      ip: true,
      userAgent: true,
      expiresAt: true,
    },
    orderBy: { createdAt: "desc" as const },
    take: 40,
  },
  keys: {
    select: {
      id: true,
      name: true,
      prefix: true,
      lastUsedAt: true,
      revokedAt: true,
    },
  },
  watched: { take: 100 },
  linkedWallets: { orderBy: { isPrimary: "desc" as const } },
  achievements: { include: { achievement: true } },
  squadMember: {
    include: {
      squad: {
        select: { id: true, tag: true, handle: true, unlockedFrames: true },
      },
    },
  },
  receipts: {
    where: { simulated: false },
    select: {
      slug: true,
      timeframe: true,
      walletAddress: true,
      verdictStamp: true,
      isHidden: true,
    },
    take: 60,
    orderBy: { createdAt: "desc" as const },
  },
  ledger: { orderBy: { createdAt: "desc" as const }, take: 100 },
  inbox: { orderBy: { createdAt: "desc" as const }, take: 15 },
  tickets: {
    take: 50,
    orderBy: { createdAt: "desc" as const },
    include: {
      messages: { take: 100, orderBy: { createdAt: "asc" as const } },
    },
  },
};
export async function profile(u: User, personal = false, staff = false) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: u.id },
    include: details,
  });
  const battles = await db.battle.findMany({
    where: {
      simulated: false,
      OR: [
        { creatorUserId: u.id },
        { opponentUserId: u.id },
        { walletA: u.walletAddress },
        { walletB: u.walletAddress },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return {
    ...user,
    status: !staff && user.status === "SHADOWBANNED" ? "ACTIVE" : user.status,
    banReason: staff ? user.banReason : undefined,
    bannedUntil: staff ? user.bannedUntil : undefined,
    tags: staff ? user.tags : [],
    sessions: personal || staff ? user.sessions : [],
    keys: personal || staff ? user.keys : [],
    settings: await settings(),
    rooms: personal
      ? await db.liveRoom.findMany({
          where: { OR: [{ hostId: u.id }, { rivalId: u.id }] },
          select: { code: true, currency: true, state: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 30,
        })
      : [],
    asOf: Date.now(),
    battles: battles.map(publicBattle),
    historyAvailable: !!u.primarySolanaWallet && !!env().HELIUS_API_KEY,
  };
}
export type Profile = Awaited<ReturnType<typeof profile>>;
const text = z.string().trim().min(1).max(100),
  id = z.string().min(1).max(100);
const command = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("profile"),
    displayName: text.max(32),
    countryCode: z.enum(regions),
    xHandle: z.string().regex(/^@?[a-zA-Z0-9_]{0,32}$/),
    telegram: z.string().regex(/^@?[a-zA-Z0-9_]{0,32}$/),
  }),
  z.object({
    op: z.literal("watch"),
    walletAddress: address,
    label: z.string().max(40),
  }),
  z.object({ op: z.enum(["unwatch", "revoke", "session"]), id }),
  z.object({ op: z.literal("key"), name: text }),
  z.object({ op: z.literal("logout-all") }),
  z.object({ op: z.literal("ticket"), subject: text, content: text.max(1500) }),
]);
export async function act(u: User, body: unknown, req: NextRequest) {
  const a = command.parse(body),
    userId = u.id;
  switch (a.op) {
    case "profile":
      await db.user.update({
        where: { id: userId },
        data: {
          displayName: a.displayName,
          countryCode: a.countryCode,
          xHandle: a.xHandle,
          telegram: a.telegram,
        },
      });
      break;
    case "watch":
      await atomic(async (t) => {
        if (
          (await t.watchedWallet.count({ where: { userId } })) >=
          { USER: 1, PRO: 3, VIP: 5 }[u.tier] * 10
        )
          throw new Fault("Watchlist full");
        await t.watchedWallet.create({
          data: { userId, walletAddress: a.walletAddress, label: a.label },
        });
      });
      break;
    case "unwatch":
      await db.watchedWallet.delete({ where: { id: a.id, userId } });
      break;
    case "key": {
      const key = "px_" + secret();
      await atomic(async (t) => {
        if ((await t.apiKey.count({ where: { userId, revokedAt: null } })) >= 5)
          throw new Fault("Five active keys allowed");
        await t.apiKey.create({
          data: {
            userId,
            keyHash: hash(key),
            prefix: key.slice(0, 11),
            name: a.name,
          },
        });
      });
      return { key };
    }
    case "revoke":
      await db.apiKey.update({
        where: { id: a.id, userId },
        data: { revokedAt: new Date() },
      });
      break;
    case "session":
      const revoked = await db.session.update({
        where: { id: a.id, userId },
        data: { revokedAt: new Date() },
      });
      return {
        logout:
          revoked.tokenHash === hash(req.cookies.get(sessionName)?.value ?? ""),
      };
    case "logout-all":
      await db.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return { logout: !!req.cookies.get(sessionName) };
    case "ticket":
      await db.supportTicket.create({
        data: {
          userId,
          subject: a.subject,
          messages: { create: { authorId: userId, content: a.content } },
        },
      });
      break;
  }
  return { ok: true };
}
export async function history(u: User) {
  if (!u.primarySolanaWallet)
    return { history: [], transfers: [], identity: null };
  if (!env().HELIUS_API_KEY) throw new Fault("Helius is not configured", 503);
  const [history, transfers, identity] = await Promise.all([
    rpc.history(u.primarySolanaWallet ?? u.walletAddress),
    rpc.transfers(u.primarySolanaWallet ?? u.walletAddress),
    rpc.identity(u.primarySolanaWallet ?? u.walletAddress),
  ]);
  return { history, transfers, identity };
}
