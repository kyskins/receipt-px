import { randomBytes } from "node:crypto";
import type { User, Squad } from "@prisma/client";
import { z } from "zod";
import { asJson, atomic, db, Fault, type Tx } from "./db";
import { emblem, nameSchema, week, events } from "./game-config";
import { regions } from "./model";
import { settings, available, rename } from "./username";
import { ensureWeek } from "./contracts";
import { target, seal, hookSelect, enqueue } from "./webhooks/sender";
import { roster } from "./wars/classes";
const invite = () => randomBytes(18).toString("hex");
const id = z.string().min(1).max(90);
const form = z.object({
  name: z.string().trim().min(2).max(36),
  handle: nameSchema,
  tag: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/),
  description: z.string().max(280).default(""),
  motd: z.string().max(140).default(""),
  joinPolicy: z.enum(["OPEN", "APPROVAL", "INVITE_ONLY"]),
  countryCode: z.enum(regions),
  emblemJson: emblem,
});
const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create"), form }),
  z.object({ op: z.literal("update"), id, form }),
  z.object({
    op: z.literal("join"),
    id,
    invite: z.string().max(80).optional(),
    message: z.string().max(180).optional(),
  }),
  z.object({
    op: z.enum(["rotate", "leave", "disband"]),
    id,
    confirm: z.string().max(20).optional(),
  }),
  z.object({
    op: z.enum([
      "kick",
      "promote",
      "demote",
      "transfer",
      "approve",
      "reject",
      "test",
      "toggle",
      "removeHook",
    ]),
    id,
    target: id,
  }),
  z.object({
    op: z.literal("hook"),
    id,
    label: z.string().min(1).max(36),
    destination: target,
    events: z.array(z.enum(events)).min(1).max(4),
  }),
]);
export async function membership(
  t: Tx,
  userId: string,
  squadId: string,
  admin = false,
) {
  const u = await t.user.findUniqueOrThrow({
      where: { id: userId },
      include: { squadMember: true },
    }),
    s = await t.squad.findFirstOrThrow({
      where: { id: squadId, isFrozen: false, disbandedAt: null },
      include: { _count: { select: { members: true } } },
    });
  if (
    !u.username ||
    u.squadMember ||
    s._count.members >= s.maxMembers ||
    !["ACTIVE", "VIP"].includes(u.status)
  )
    throw new Fault(
      "Check your username, squad membership and available seats",
      409,
    );
  if (
    !admin &&
    u.lastSquadLeftAt &&
    Date.now() - +u.lastSquadLeftAt < (await settings(t)).squadHours * 3600000
  )
    throw new Fault("Squad change cooldown", 409);
  await t.squadMember.create({
    data: { userId, squadId, role: s._count.members ? "MEMBER" : "LEADER" },
  });
  await t.user.update({
    where: { id: userId },
    data: { activeSquadId: squadId, equippedFrameKey: null },
  });
  await t.squadJoinRequest.updateMany({
    where: { userId, status: "PENDING" },
    data: { status: "REJECTED", reviewedAt: new Date() },
  });
  await t.squadActivityLog.create({
    data: { squadId, actorUserId: userId, type: "MEMBER_JOIN" },
  });
}
export async function removeMember(t: Tx, userId: string, squadId: string) {
  const m = await t.squadMember.findFirstOrThrow({
    where: { userId, squadId },
  });
  if (m.role === "LEADER") throw new Fault("Transfer leadership first", 409);
  if (
    await t.squadWar.count({
      where: {
        OR: [{ squadAId: squadId }, { squadBId: squadId }],
        status: {
          in: ["READY_CHECK", "BAN_PHASE", "PICK_PHASE", "LOCKED", "LIVE"],
        },
      },
    })
  )
    throw new Fault("Roster locked during war", 409);
  await t.squadMember.delete({ where: { userId } });
  await t.user.update({
    where: { id: userId },
    data: {
      activeSquadId: null,
      equippedFrameKey: null,
      lastSquadLeftAt: new Date(),
    },
  });
}
export async function dissolve(t: Tx, s: Squad) {
  const squadId = s.id;
  await t.squadWar.updateMany({
    where: {
      OR: [{ squadAId: squadId }, { squadBId: squadId }],
      status: { notIn: ["FINISHED", "CANCELLED"] },
    },
    data: { status: "CANCELLED", revision: { increment: 1 } },
  });
  await t.user.updateMany({
    where: { activeSquadId: squadId },
    data: {
      activeSquadId: null,
      equippedFrameKey: null,
      lastSquadLeftAt: new Date(),
    },
  });
  await t.squadMember.deleteMany({ where: { squadId } });
  await t.squadWebhook.updateMany({
    where: { squadId },
    data: { isEnabled: false, targetEncrypted: "" },
  });
  await t.usernameHistory.create({
    data: {
      entityId: squadId,
      entityType: "SQUAD",
      oldNormalized: s.handleNormalized,
      releasedAt: new Date(Date.now() + 30 * 86400000),
    },
  });
  await t.squad.update({
    where: { id: squadId },
    data: {
      disbandedAt: new Date(),
      isFrozen: true,
      tagNormalized: "~" + s.id,
      handleNormalized: "~" + s.id,
      inviteCode: invite(),
    },
  });
}
export async function roleChange(
  t: Tx,
  squadId: string,
  userId: string,
  op: "transfer" | "promote" | "demote",
) {
  const m = await t.squadMember.findFirstOrThrow({
    where: { squadId, userId },
  });
  if (m.role === "LEADER") throw new Fault("Choose another member");
  if (op === "transfer")
    await t.squadMember.updateMany({
      where: { squadId, role: "LEADER" },
      data: { role: "OFFICER" },
    });
  await t.squadMember.update({
    where: { userId },
    data: {
      role:
        op === "transfer" ? "LEADER" : op === "promote" ? "OFFICER" : "MEMBER",
    },
  });
}
export async function squadWrite(u: User, body: unknown) {
  const c = command.parse(body),
    userId = u.id;
  return atomic(async (t) => {
    if (c.op === "create") {
      if (!(await available(c.form.handle, "SQUAD", "", t)))
        throw new Fault("Handle unavailable", 409);
      const s = await t.squad.create({
        data: {
          ...c.form,
          handleNormalized: c.form.handle.toLowerCase(),
          tagNormalized: c.form.tag,
          inviteCode: invite(),
          createdByUserId: userId,
        },
      });
      await membership(t, userId, s.id);
      await ensureWeek(t, s.id);
      return { handle: s.handle };
    }
    const s = await t.squad.findFirstOrThrow({
        where: { id: c.id, isFrozen: false, disbandedAt: null },
      }),
      squadId = s.id,
      m = await t.squadMember.findFirst({ where: { userId, squadId } });
    if (c.op === "join") {
      if (!u.username || u.activeSquadId)
        throw new Fault("Choose a username and leave your current squad first");
      if (s.joinPolicy === "OPEN" || s.inviteCode === c.invite)
        await membership(t, userId, squadId);
      else if (s.joinPolicy === "APPROVAL")
        await t.squadJoinRequest.create({
          data: { squadId, userId, message: c.message },
        });
      else throw new Fault("A valid invitation is required", 403);
      return { ok: true };
    }
    if (
      !m ||
      (m.role === "MEMBER" && c.op !== "leave") ||
      (m.role === "OFFICER" &&
        !["leave", "approve", "reject", "rotate", "kick"].includes(c.op))
    )
      throw new Fault("Insufficient squad permissions", 403);
    const log = { squadId, actorUserId: userId, type: c.op.toUpperCase() };
    switch (c.op) {
      case "update":
        await rename(t, "SQUAD", squadId, c.form.handle);
        await t.squad.update({
          where: { id: squadId },
          data: { ...c.form, tagNormalized: c.form.tag },
        });
        break;
      case "rotate":
        await t.squad.update({
          where: { id: squadId },
          data: { inviteCode: invite() },
        });
        break;
      case "leave":
        await removeMember(t, userId, squadId);
        break;
      case "disband":
        if (c.confirm !== s.handle) throw new Fault("Confirm the exact handle");
        await dissolve(t, s);
        break;
      case "kick":
        if (
          m.role === "OFFICER" &&
          !(await t.squadMember.findFirst({
            where: { squadId, userId: c.target, role: "MEMBER" },
          }))
        )
          throw new Fault("Members only", 403);
        await removeMember(t, c.target, squadId);
        break;
      case "promote":
      case "demote":
      case "transfer":
        await roleChange(t, squadId, c.target, c.op);
        break;
      case "approve":
      case "reject": {
        const req = await t.squadJoinRequest.update({
          where: { id: c.target, squadId, status: "PENDING" },
          data: {
            reviewedAt: new Date(),
            reviewedById: userId,
            status: c.op === "approve" ? "APPROVED" : "REJECTED",
          },
        });
        if (c.op === "approve") await membership(t, req.userId, squadId);
        break;
      }
      case "hook": {
        const d = c.destination;
        if (
          (await t.squadWebhook.count({
            where: { squadId, isEnabled: true },
          })) >= 10
        )
          throw new Fault("Integration limit");
        await t.squadWebhook.create({
          data: {
            squadId,
            provider: d.provider,
            label: c.label,
            targetMasked:
              d.provider === "TELEGRAM"
                ? "chat •••" + d.chatId.slice(-4)
                : "discord.com/•••" + d.url.split("/")[5].slice(-4),
            targetEncrypted: seal(d, squadId),
            eventsJson: asJson(c.events),
          },
        });
        break;
      }
      case "test":
        await enqueue(t, squadId, "TEST", c.target);
        break;
      case "toggle":
      case "removeHook": {
        const h = await t.squadWebhook.findFirstOrThrow({
          where: { id: c.target, squadId },
        });
        if (!h.targetEncrypted) throw new Fault("Integration removed");
        await t.squadWebhook.update({
          where: { id: h.id },
          data:
            c.op === "toggle"
              ? { isEnabled: !h.isEnabled }
              : { isEnabled: false, targetEncrypted: "" },
        });
        break;
      }
    }
    await t.squadActivityLog.create({ data: log });
    return { ok: true, handle: c.op === "update" ? c.form.handle : undefined };
  });
}
export const badge = {
  id: true,
  name: true,
  tag: true,
  handle: true,
  emblemJson: true,
  level: true,
  joinPolicy: true,
  countryCode: true,
  totalXp: true,
  winsCount: true,
  lossesCount: true,
  maxMembers: true,
} as const;
export const warList = {
  slug: true,
  status: true,
  scoreA: true,
  scoreB: true,
  squadA: { select: badge },
  squadB: { select: badge },
  timeframe: true,
  practice: true,
} as const;
export async function directory() {
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  now.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
  const rows = await db.squad.findMany({
    take: 500,
    orderBy: { totalXp: "desc" },
    where: { isFrozen: false, disbandedAt: null },
    select: { ...badge, _count: { select: { members: true } } },
  });
  const xp = await db.ledgerEntry.groupBy({
    by: ["squadId"],
    where: {
      squadId: { in: rows.map((x) => x.id) },
      asset: "SQUAD_XP",
      createdAt: { gte: now },
    },
    _sum: { amountDelta: true },
  });
  const sums = await db.$queryRaw<
    { id: string; total: number }[]
  >`SELECT "activeSquadId" id,sum(v)::float8 total FROM (SELECT DISTINCT ON (w."walletAddress") w."walletAddress",u."activeSquadId",r."balanceUsdSnapshot" v FROM "LinkedWallet" w JOIN "User" u ON u.id=w."userId" JOIN "Receipt" r ON r."walletAddress"=w."walletAddress" AND r."createdByUserId"=u.id WHERE u."showBalancePublic" AND r."removedAt" IS NULL AND u."activeSquadId"=ANY(${rows.map((s) => s.id)}::text[]) AND w."isVerified" AND u.status IN ('ACTIVE','VIP') AND NOT u."isDemo" AND r."isVerifiedOwner" AND NOT r."isAggregated" AND NOT r."simulated" AND NOT r."isHidden" AND NOT r."hideUsd" AND r."balanceUsdSnapshot" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "BlockedWallet" b WHERE b."walletAddress"=w."walletAddress") ORDER BY w."walletAddress",r."createdAt" DESC) s GROUP BY "activeSquadId"`;
  return rows.map((s) => ({
    ...s,
    weekly: xp.find((x) => x.squadId === s.id)?._sum.amountDelta ?? 0,
    balance: sums.find((x) => x.id === s.id)?.total ?? null,
  }));
}
export async function squadInfo(handle: string, u?: User) {
  const s = await db.squad.findFirst({
    where: {
      handleNormalized: handle.toLowerCase(),
      disbandedAt: null,
      isFrozen: false,
    },
    select: { ...badge, motd: true, description: true, unlockedFrames: true },
  });
  if (!s) throw new Fault("Squad unavailable", 404);
  const squadId = s.id,
    member = u
      ? await db.squadMember.findFirst({ where: { squadId, userId: u.id } })
      : null,
    captain = member && member.role !== "MEMBER",
    leader = member?.role === "LEADER";

  const [members, requests, hooks, contracts, activities, wars, list, inv] =
    await Promise.all([
      roster(squadId),
      captain
        ? db.squadJoinRequest.findMany({
            take: 100,
            where: {
              squadId,
              status: "PENDING",
              user: { status: { in: ["ACTIVE", "VIP"] } },
            },
            select: {
              id: true,
              message: true,
              user: { select: { username: true } },
            },
          })
        : [],
      leader
        ? db.squadWebhook.findMany({
            where: { squadId, targetEncrypted: { not: "" } },
            select: hookSelect,
          })
        : [],
      db.squadContract.findMany({
        where: { squadId, weekKey: week() },
        include: { template: true },
      }),
      db.squadActivityLog.findMany({
        where: { squadId, NOT: { actorUser: { status: "SHADOWBANNED" } } },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          type: true,
          createdAt: true,
          actorUser: { select: { username: true } },
        },
      }),
      db.squadWar.findMany({
        where: { OR: [{ squadAId: squadId }, { squadBId: squadId }] },
        select: warList,
        take: 30,
        orderBy: { createdAt: "desc" },
      }),
      directory(),
      captain
        ? db.squad.findUnique({
            where: { id: squadId },
            select: { inviteCode: true },
          })
        : null,
    ]);
  return {
    ...s,
    members,
    requests,
    hooks,
    contracts,
    activities,
    wars,
    balance: list.find((x) => x.id === s.id)?.balance ?? null,
    invite: inv?.inviteCode,
    role: member?.role,
  };
}
export type SquadInfo = Awaited<ReturnType<typeof squadInfo>>;
export type SquadDirectory = Awaited<ReturnType<typeof directory>>;
export type SquadForm = z.infer<typeof form>;
