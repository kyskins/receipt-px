import { chainAdmin, invalidate } from "./chains/admin";
import { assertAllowedWallets } from "./wallets";
import { csvCell } from "./guards";
import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { Prisma, type Role } from "@prisma/client";
import { z } from "zod";
import { db, atomic, post, asJson, Fault } from "./db";
import { requireAuth, requireRole, metadata, json } from "./security";
import { address, roles, features, options, regions, modes } from "./model";
import { details, profile } from "./profile";
import { monthKey, snapshot, hasPnl } from "./providers";
import { policy, slug, duration, settle } from "./service";
import { env } from "./env";
const line = z.string().trim().min(1).max(180),
  id = line.max(90),
  reason = line,
  status = z.enum(["ACTIVE", "SUSPENDED", "BANNED", "SHADOWBANNED", "VIP"]);
const commands = z.discriminatedUnion("op", [
  z.object({ op: z.literal("role"), id, reason, role: z.enum(roles) }),
  z.object({
    op: z.literal("ledger"),
    id,
    reason,
    asset: z.enum(["XP", "SCAN_CREDIT", "ELO"]),
    amount: z
      .int()
      .min(-100000)
      .max(100000)
      .refine((n) => !!n),
  }),
  z.object({
    op: z.literal("users"),
    ids: z.array(id).min(1).max(100),
    reason,
    action: z.enum([
      "ban",
      "suspend",
      "unban",
      "tag",
      "notify",
      "revoke",
      "bot",
      "human",
      "pro",
      "free",
    ]),
    until: z.string().datetime().optional(),
  }),
  z.object({ op: z.literal("note"), id, reason }),
  z.object({ op: z.literal("reply"), id, reason, close: z.boolean() }),
  z.object({
    op: z.literal("flag"),
    id: z.enum(features),
    enabled: z.boolean(),
    reason,
  }),
  z.object({ op: z.literal("settings"), config: options, reason }),
  z.object({ op: z.literal("cache"), reason }),
  z.object({ op: z.literal("receipt"), id, hidden: z.boolean(), reason }),
  z.object({
    op: z.literal("token"),
    mintAddress: address,
    symbol: line.max(15),
    name: line.max(55),
    status: z.enum(["VERIFIED", "FLAGGED", "HIDDEN"]),
    reason,
  }),
  z.object({
    op: z.literal("battle"),
    id,
    action: z.enum(["feature", "cancel", "recalculate"]),
    reason,
  }),
  z.object({
    op: z.literal("official"),
    walletA: address,
    walletB: address,
    title: line.max(55),
    timeframe: z.enum(["24h", "7d"]),
    mode: z.enum(modes),
    reason,
  }),
]);
export const access: Record<string, Role> = {
  chains: "ADMIN",
  assets: "ADMIN",
  stakes: "ADMIN",
  b4b: "ADMIN",
  leaderboard: "ADMIN",
  squads: "ADMIN",
  wars: "ADMIN",
  usernames: "ADMIN",
  ranks: "ADMIN",
  hall: "ADMIN",
  contracts: "ADMIN",
  achievements: "ADMIN",
  webhooks: "SUPER_ADMIN",
  overview: "SUPPORT",
  users: "SUPPORT",
  person: "SUPPORT",
  battles: "SUPPORT",
  receipts: "SUPPORT",
  tokens: "MODERATOR",
  settings: "ADMIN",
  audit: "SUPER_ADMIN",
  support: "SUPPORT",
  system: "SUPER_ADMIN",
  csv: "ADMIN",
};
export async function directory(q: URLSearchParams, exporting = false) {
  const a = z
    .object({
      q: z.string().max(100).default(""),
      role: z.enum(roles).optional(),
      status: status.optional(),
      country: z.enum(regions).optional(),
      key: z.enum(["yes", "no"]).optional(),
      multi: z.enum(["yes", "no"]).optional(),
      sort: z
        .enum([
          "createdAt",
          "walletAddress",
          "xpBalance",
          "eloRating",
          "lastSeenAt",
        ])
        .default("createdAt"),
      dir: z.enum(["asc", "desc"]).default("desc"),
      page: z.coerce.number().int().min(1).max(10000).default(1),
    })
    .parse(Object.fromEntries(q));
  const ips = a.multi
    ? await db.$queryRaw<
        { ip: string }[]
      >`SELECT ip FROM "Session" WHERE ip <> 'unknown' GROUP BY ip HAVING COUNT(DISTINCT "userId")>1`
    : [];
  const search = { contains: a.q, mode: "insensitive" as const };
  const where: Prisma.UserWhereInput = {
    isDemo: false,
    role: a.role,
    status: a.status,
    countryCode: a.country,
    keys: a.key
      ? { [a.key === "yes" ? "some" : "none"]: { revokedAt: null } }
      : undefined,
    sessions: a.multi
      ? {
          [a.multi === "yes" ? "some" : "none"]: {
            ip: { in: ips.map((i) => i.ip) },
          },
        }
      : undefined,
    OR: [
      { username: search },
      { linkedWallets: { some: { walletAddress: search } } },
      { walletAddress: search },
      { email: search },
      { displayName: search },
    ],
  };
  const [rows, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: [{ [a.sort]: a.dir }, { id: "asc" }],
      take: exporting ? 5000 : 15,
      skip: exporting ? 0 : 15 * (a.page - 1),
      include: { _count: { select: { keys: true, receipts: true } } },
    }),
    db.user.count({ where }),
  ]);
  return { rows, total };
}
export type Directory = Awaited<ReturnType<typeof directory>>;
export async function overview() {
  const now = Date.now(),
    since = (days: number) => new Date(now - days * 86400000);
  const [
    total,
    day,
    week,
    fresh,
    receipts,
    active,
    finished,
    stats,
    sybils,
    chart,
  ] = await Promise.all([
    db.user.count({ where: { isDemo: false } }),
    db.user.count({ where: { isDemo: false, lastSeenAt: { gte: since(1) } } }),
    db.user.count({ where: { isDemo: false, lastSeenAt: { gte: since(7) } } }),
    db.user.count({ where: { isDemo: false, createdAt: { gte: since(1) } } }),
    db.receipt.count({ where: { simulated: false } }),
    db.battle.count({ where: { simulated: false, status: "ACTIVE" } }),
    db.battle.count({ where: { simulated: false, status: "FINISHED" } }),
    db.usage.findMany(),
    db.user.count({ where: { isDemo: false, isBot: true } }),
    db.$queryRaw<
      { day: string; users: number; receipts: number }[]
    >`SELECT to_char(d,'MM-DD') AS "day",(SELECT count(*)::int FROM "User" WHERE NOT "isDemo" AND "createdAt"::date=d::date) users,(SELECT count(*)::int FROM "Receipt" WHERE NOT "simulated" AND "createdAt"::date=d::date) receipts FROM generate_series(current_date-13,current_date,'1 day') d ORDER BY d`,
  ]);
  const get = (k: string) => stats.find((x) => x.key === k)?.count ?? 0;
  return {
    stats: {
      Users: total,
      DAU: day,
      WAU: week,
      "New / 24h": fresh,
      Receipts: receipts,
      Active: active,
      Finished: finished,
      "Cache %": Math.round(
        (get("hits") * 100) / Math.max(1, get("hits") + get("misses")),
      ),
      "Bot flags": sybils,
      "Tracker requests": get(monthKey("Tracker")),
    },
    chart,
    usage: stats,
    quota: (await policy()).config.quota,
  };
}
async function adminWrite(req: NextRequest, body: unknown) {
  await requireAuth(req, "SUPPORT");
  const cmd = commands.parse(body);
  const min: Role =
    cmd.op === "role" || cmd.op === "flag"
      ? "SUPER_ADMIN"
      : cmd.op === "note" || cmd.op === "reply"
        ? "SUPPORT"
        : ["ledger", "cache", "settings", "official"].includes(cmd.op) ||
            (cmd.op === "battle" && cmd.action !== "cancel")
          ? "ADMIN"
          : "MODERATOR";
  const actor = await requireAuth(req, min);
  const cfg = (await policy()).config;
  if (cmd.op === "official")
    await assertAllowedWallets(db, [cmd.walletA, cmd.walletB]);
  const snapshots =
    cmd.op === "official"
      ? await Promise.all([
          snapshot(cmd.walletA, cmd.timeframe, cfg, { mode: cmd.mode }, true),
          snapshot(cmd.walletB, cmd.timeframe, cfg, { mode: cmd.mode }, true),
        ])
      : null;
  if (cmd.op === "battle" && cmd.action === "recalculate") {
    const b = await db.battle.findUniqueOrThrow({ where: { id: cmd.id } });
    await settle(b, cfg, true, { req, reason: cmd.reason });
    return json({ ok: true });
  }
  await atomic(async (t) => {
    const me = await requireAuth(req, min, t);
    if (me.id !== actor.id) throw new Fault("Session changed", 403);
    let target = "id" in cmd ? cmd.id : cmd.op,
      before: unknown = {},
      after: unknown = cmd;
    switch (cmd.op) {
      case "role":
      case "ledger":
      case "users": {
        const ids = cmd.op === "users" ? [...new Set(cmd.ids)] : [cmd.id];
        target = ids.join(",");
        const users = await t.user.findMany({ where: { id: { in: ids } } });
        if (users.length !== ids.length) throw new Fault("Unknown user");
        before = users;
        for (const u of users) {
          if (
            u.id === me.id ||
            (roles.indexOf(u.role) >= roles.indexOf(me.role) &&
              !(cmd.op === "role" && u.role === "SUPER_ADMIN"))
          )
            throw new Fault("Protected account", 403);
          const where = { id: u.id };
          if (cmd.op === "ledger") {
            await post(
              t,
              u.id,
              cmd.asset,
              cmd.amount,
              cmd.reason,
              "ADMIN",
              me.id,
            );
            continue;
          }
          if (cmd.op === "role") {
            if (
              cmd.role !== "SUPER_ADMIN" &&
              (await t.linkedWallet.count({
                where: {
                  userId: u.id,
                  walletAddress: { in: env().ADMIN_WALLETS },
                },
              })) > 0
            )
              throw new Fault(
                "Remove environment administrator from ADMIN_WALLETS first",
                409,
              );
            if (
              u.role === "SUPER_ADMIN" &&
              (await t.user.count({
                where: {
                  role: "SUPER_ADMIN",
                  status: { in: ["ACTIVE", "VIP"] },
                },
              })) <= 1
            )
              throw new Fault("Last super administrator");
            await t.user.update({ where, data: { role: cmd.role } });
          } else {
            if (me.role === "MODERATOR" && cmd.action !== "suspend")
              throw new Fault("Admin required", 403);
            if (cmd.action === "tag") {
              await t.user.update({
                where,
                data: { tags: { push: cmd.reason } },
              });
              continue;
            }
            if (cmd.action === "notify") {
              await t.notification.create({
                data: { userId: u.id, content: cmd.reason },
              });
              continue;
            }
            if (cmd.action === "bot" || cmd.action === "human") {
              await t.user.update({
                where,
                data: { isBot: cmd.action === "bot" },
              });
              continue;
            }
            if (cmd.action === "pro" || cmd.action === "free") {
              await t.user.update({
                where,
                data: { tier: cmd.action === "pro" ? "PRO" : "USER" },
              });
              continue;
            }
            if (cmd.action !== "revoke") {
              const until =
                cmd.action === "suspend"
                  ? new Date(cmd.until ?? Date.now() + 86400000)
                  : null;
              if (
                until &&
                (+until <= Date.now() ||
                  (me.role === "MODERATOR" && +until > Date.now() + 604800000))
              )
                throw new Fault("Invalid suspension length");
              await t.user.update({
                where,
                data: {
                  status:
                    cmd.action === "ban"
                      ? "BANNED"
                      : until
                        ? "SUSPENDED"
                        : "ACTIVE",
                  bannedUntil: until,
                  banReason: cmd.action === "unban" ? null : cmd.reason,
                },
              });
            }
          }
          await t.session.updateMany({
            where: { userId: u.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        after = {
          cmd,
          users: await t.user.findMany({ where: { id: { in: ids } } }),
        };
        break;
      }
      case "note":
        after = await t.adminNote.create({
          data: { userId: cmd.id, authorId: me.id, content: cmd.reason },
        });
        break;
      case "reply":
        before = await t.supportTicket.findUniqueOrThrow({
          where: { id: cmd.id },
        });
        after = await t.supportTicket.update({
          where: { id: cmd.id },
          data: {
            status: cmd.close ? "CLOSED" : "ANSWERED",
            messages: { create: { content: cmd.reason, authorId: me.id } },
          },
        });
        break;
      case "flag":
        before = await t.featureFlag.findUniqueOrThrow({
          where: { key: cmd.id },
        });
        after = await t.featureFlag.update({
          where: { key: cmd.id },
          data: { enabled: cmd.enabled },
        });
        break;
      case "settings":
        before = await t.siteSetting.findUniqueOrThrow({
          where: { key: "policy" },
        });
        after = await t.siteSetting.update({
          where: { key: "policy" },
          data: { valueJson: cmd.config, updatedById: me.id },
        });
        break;
      case "cache":
        before = { rows: await t.walletSnapshotCache.count() };
        after = await t.walletSnapshotCache.deleteMany();
        break;
      case "receipt":
        before = await t.receipt.findUniqueOrThrow({ where: { id: cmd.id } });
        after = await t.receipt.update({
          where: { id: cmd.id },
          data: { isHidden: cmd.hidden },
        });
        break;
      case "token": {
        const { mintAddress, symbol, name, status, reason: note } = cmd;
        target = mintAddress;
        before =
          (await t.tokenModeration.findUnique({ where: { mintAddress } })) ??
          {};
        after = await t.tokenModeration.upsert({
          where: { mintAddress },
          create: { mintAddress, symbol, name, status, note },
          update: { status, note, symbol, name },
        });
        await invalidate(t, "solana");
        break;
      }
      case "battle": {
        const b = await t.battle.findUniqueOrThrow({ where: { id: cmd.id } });
        before = b;
        if (cmd.action === "feature") {
          if (b.status === "CANCELLED") throw new Fault("Cancelled");
          await t.battle.updateMany({
            where: { isFeatured: true },
            data: { isFeatured: false },
          });
        }
        if (
          cmd.action === "cancel" &&
          b.status === "FINISHED" &&
          b.type !== "INSTANT"
        )
          throw new Fault("Final score locked");
        after = await t.battle.update({
          where: { id: b.id },
          data:
            cmd.action === "feature"
              ? { isFeatured: true }
              : {
                  status: "CANCELLED",
                  isFeatured: false,
                  flagsJson: ["Disqualified"],
                },
        });
        break;
      }
      case "official": {
        if (!snapshots || cmd.walletA === cmd.walletB)
          throw new Fault("Two wallets required");
        const startsAt = new Date();
        const owners = await t.linkedWallet.findMany({
          where: {
            walletAddress: { in: [cmd.walletA, cmd.walletB] },
            isVerified: true,
            isPrimary: true,
            user: { isDemo: false, status: { in: ["ACTIVE", "VIP"] } },
          },
          select: { userId: true, walletAddress: true },
        });
        const blocked = await t.blockedWallet.count({
          where: { walletAddress: { in: [cmd.walletA, cmd.walletB] } },
        });
        if (blocked) throw new Fault("Wallet blocked", 403);
        after = await t.battle.create({
          data: {
            slug: slug(),
            title: cmd.title,
            type: "OFFICIAL",
            creatorUserId: owners.find((o) => o.walletAddress === cmd.walletA)
              ?.userId,
            opponentUserId: owners.find((o) => o.walletAddress === cmd.walletB)
              ?.userId,
            mode: cmd.mode,
            status: "ACTIVE",
            timeframe: cmd.timeframe,
            walletA: cmd.walletA,
            walletB: cmd.walletB,
            startSnapshotA: asJson(snapshots[0]),
            startSnapshotB: asJson(snapshots[1]),
            weights: cfg.weights,
            startsAt,
            endsAt: new Date(+startsAt + duration(cmd.timeframe)),
          },
        });
        break;
      }
    }
    await t.auditLog.create({
      data: {
        actorId: me.id,
        action: cmd.op,
        targetType: cmd.op,
        targetId: target,
        beforeJson: asJson(before),
        afterJson: asJson(after),
        reason: cmd.reason,
        ...metadata(req),
      },
    });
  });
  return json({ ok: true });
}
export async function admin(req: NextRequest, path: string, body: unknown) {
  if (path === "chains" || path === "assets") return chainAdmin(req, body);
  if (req.method === "POST" && path === "action") return adminWrite(req, body);
  if (req.method !== "GET" || !Object.hasOwn(access, path))
    throw new Fault("Not found", 404);
  const actor = await requireAuth(req, access[path]);
  const query = req.nextUrl.searchParams;
  switch (path) {
    case "overview":
      return json(await overview());
    case "users":
      return json(await directory(query));
    case "csv": {
      requireRole(actor, "ADMIN");
      const { rows } = await directory(query, true);
      return new NextResponse(
        [
          "Wallet,Name,Country,Role,Status,XP,Elo",
          ...rows.map((r) =>
            [
              r.walletAddress,
              r.displayName,
              r.countryCode,
              r.role,
              r.status,
              r.xpBalance,
              r.eloRating,
            ]
              .map(csvCell)
              .join(","),
          ),
        ].join("\r\n"),
        {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="users.csv"',
            "Cache-Control": "no-store",
          },
        },
      );
    }
    case "person": {
      const user = await db.user.findUniqueOrThrow({
        where: { id: id.parse(query.get("id")) },
        include: details,
      });
      const ips = user.sessions.map((s) => s.ip).filter((x) => x !== "unknown");
      return json({
        ...(await profile(user, false, true)),
        notes: await db.adminNote.findMany({ where: { userId: user.id } }),
        shared: await db.session.count({
          where: { ip: { in: ips }, userId: { not: user.id } },
        }),
      });
    }
    case "battles":
      return json(
        await db.battle.findMany({
          where: { simulated: false },
          orderBy: { createdAt: "desc" },
          take: 150,
        }),
      );
    case "receipts":
      return json(
        await db.receipt.findMany({
          where: { simulated: false },
          orderBy: { createdAt: "desc" },
          take: 150,
          select: {
            id: true,
            slug: true,
            walletAddress: true,
            isHidden: true,
            viewsCount: true,
            verdictStamp: true,
          },
        }),
      );
    case "tokens":
      return json(
        await db.tokenModeration.findMany({
          where: { NOT: { name: { endsWith: " · demo" } } },
          orderBy: { updatedAt: "desc" },
          take: 150,
        }),
      );
    case "support":
      return json(
        await db.supportTicket.findMany({
          include: { messages: true },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
      );
    case "audit":
      return json(
        await db.auditLog.findMany({
          orderBy: { createdAt: "desc" },
          take: 150,
        }),
      );
    case "settings":
      return json(await policy());
    case "system":
      return json({
        database: (await db.user.count()) >= 0 ? "OK" : "Unavailable",
        mode: hasPnl() ? "Solana Mainnet + P&L" : "Solana Mainnet",
        helius: !!env().HELIUS_API_KEY,
        jupiter: !!env().JUPITER_API_KEY,
        birdeye: !!env().BIRDEYE_API_KEY,
        solanaTracker: !!env().SOLANA_TRACKER_API_KEY,
        lastProviderResponse: await Promise.all(
          ["Tracker", "Jupiter", "Birdeye", "Helius"].map(async (provider) => ({
            provider,
            last: await db.eventLog.findFirst({
              where: { kind: "PROVIDER_" + provider },
              select: { createdAt: true, detail: true },
              orderBy: { createdAt: "desc" },
            }),
          })),
        ),
        usage: await db.usage.findMany(),
        events: await db.eventLog.findMany({
          orderBy: { createdAt: "desc" },
          take: 40,
        }),
      });
  }
  throw new Fault("Unknown view", 404);
}
