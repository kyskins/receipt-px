import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { db, atomic, asJson, Fault, type Tx } from "./db";
import {
  json,
  metadata,
  requireAuth,
  sessionName,
  validateSession,
} from "./security";
import { regions, roles } from "./model";
import { configSchema, hex, nameSchema, preset, week } from "./game-config";
import { settings, rename } from "./username";
import { walletChange } from "./wallets";
import { streakLabel } from "./streaks";
import { squadPost, ensureWeek } from "./contracts";
import { evaluateAndAward, type Badge } from "./achievements";
import {
  dissolve,
  removeMember,
  membership,
  roleChange,
  warList,
  badge,
} from "./squads";
import { warAction, advanceWar } from "./wars/engine";
import { hookSelect } from "./webhooks/sender";
const sections = z.enum([
  "person",
  "squads",
  "wars",
  "ranks",
  "contracts",
  "settings",
  "hall",
  "achievements",
  "usernames",
  "webhooks",
]);
const text = z.string().trim().min(1).max(80),
  positive = z.coerce.number().int().min(0).max(1000000);
const privateUser = {
  id: true,
  walletAddress: true,
  username: true,
  role: true,
  status: true,
  bio: true,
  badges: true,
  countryCode: true,
  displayName: true,
  tier: true,
  currentWinStreak: true,
  bestWinStreak: true,
  streakLabel: true,
  avatarVersion: true,
  linkedWallets: true,
  squadMember: true,
  achievements: true,
  receipts: {
    select: { id: true, isHidden: true, removedAt: true, slug: true },
    where: { simulated: false },
    take: 200,
    orderBy: { createdAt: "desc" as const },
  },
  _count: { select: { reactions: true } },
} as const;
async function adminData(t: Tx, s: string, id: string) {
  switch (s) {
    case "person": {
      const person = await t.user.findUnique({
        where: { id },
        select: privateUser,
      });
      if (!person) return null;
      const blocked = await t.blockedWallet.findMany({
        where: {
          walletAddress: {
            in: person.linkedWallets.map((w) => w.walletAddress),
          },
        },
        select: { walletAddress: true },
      });
      return { ...person, blocked: blocked.map((w) => w.walletAddress).sort() };
    }
    case "squads":
      return t.squad.findMany({
        take: 250,
        where: { disbandedAt: null },
        select: {
          ...badge,
          isFrozen: true,
          members: {
            select: {
              userId: true,
              role: true,
              user: { select: { username: true } },
            },
          },
        },
        orderBy: { name: "asc" },
      });
    case "wars":
      return t.squadWar.findMany({
        select: {
          ...warList,
          id: true,
          winnerSquadId: true,
          revision: true,
          currentPhaseStep: true,
          turnExpiresAt: true,
          endsAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
    case "ranks":
      return t.receiptRankTier.findMany({ orderBy: { sortOrder: "asc" } });
    case "contracts":
      return t.squadContractTemplate.findMany({
        include: { _count: { select: { contracts: true } } },
        orderBy: { key: "asc" },
      });
    case "settings":
      return settings(t);
    case "hall":
      return t.hallSubmission.findMany({
        orderBy: { createdAt: "desc" },
        take: 500,
        include: { receipt: { select: { slug: true } } },
      });
    case "achievements":
      return t.achievement.findMany({
        include: { _count: { select: { users: true } } },
        orderBy: { key: "asc" },
      });
    case "usernames":
      return {
        reserved: await t.reservedUsername.findMany({
          take: 500,
          orderBy: { word: "asc" },
        }),
        history: await t.usernameHistory.findMany({
          orderBy: { createdAt: "desc" },
          take: 200,
        }),
      };
    case "webhooks":
      return t.squadWebhook.findMany({
        take: 250,
        select: {
          ...hookSelect,
          squad: { select: { tag: true } },
          deliveries: { orderBy: { createdAt: "desc" }, take: 12 },
        },
      });
    default:
      throw new Fault("Unknown section", 404);
  }
}
async function auditState(
  t: Tx,
  section: string,
  id: string,
  payload: Record<string, unknown>,
) {
  switch (section) {
    case "webhooks":
      return t.squadWebhook.findUnique({ where: { id }, select: hookSelect });
    case "squads":
      return t.squad.findUnique({
        where: { id },
        select: {
          ...badge,
          isFrozen: true,
          disbandedAt: true,
          members: { select: { userId: true, role: true }, take: 250 },
        },
      });
    case "wars":
      return t.squadWar.findFirst({
        where:
          typeof payload.slug === "string" ? { slug: payload.slug } : { id },
        select: {
          id: true,
          status: true,
          revision: true,
          currentPhaseStep: true,
          winnerSquadId: true,
          scoreA: true,
          scoreB: true,
        },
      });
    case "ranks":
      return t.receiptRankTier.findUnique({ where: { id } });
    case "hall":
      return t.hallSubmission.findUnique({ where: { id } });
    case "achievements":
      return t.achievement.findUnique({ where: { key: id } });
    case "contracts":
      return payload.op === "weekly"
        ? {
            week: week(),
            count: await t.squadContract.count({ where: { weekKey: week() } }),
          }
        : t.squadContractTemplate.findUnique({ where: { id } });
    case "usernames":
      return t.reservedUsername.findUnique({
        where: {
          word: String(payload.word ?? id)
            .trim()
            .toLowerCase(),
        },
      });
    default:
      return adminData(t, section, id);
  }
}
async function editPerson(
  t: Tx,
  id: string,
  body: unknown,
  admin: string,
  reason: string,
) {
  const u = await t.user.findUniqueOrThrow({ where: { id } });
  const c = z
    .discriminatedUnion("op", [
      z.object({
        op: z.literal("identity"),
        username: z.union([nameSchema, z.literal("")]),
        displayName: z.string().trim().max(40),
        bio: z.string().max(180),
        countryCode: z.union([z.enum(regions), z.literal("")]),
        tier: z.enum(["USER", "PRO", "VIP"]),
        quarantine: z.boolean(),
      }),
      z.object({
        op: z.enum(["reset", "shadow", "restore", "clearReactions", "kick"]),
      }),
      z.object({ op: z.literal("streak"), current: positive, best: positive }),
      z.object({
        op: z.enum(["unlink", "block", "primary", "unblock"]),
        walletAddress: z.string().min(1).max(100),
      }),
      z.object({
        op: z.enum([
          "grant",
          "revokeBadge",
          "title",
          "transfer",
          "promote",
          "demote",
          "move",
          "deleteReceipt",
        ]),
        target: text,
      }),
    ])
    .parse(body);
  switch (c.op) {
    case "identity": {
      if (c.username)
        await rename(t, "USER", id, c.username, true, c.quarantine);
      await t.user.update({
        where: { id },
        data: {
          displayName: c.displayName,
          bio: c.bio,
          countryCode: c.countryCode || null,
          tier: c.tier,
        },
      });
      break;
    }
    case "reset":
      await t.user.update({
        where: { id },
        data: {
          avatarVersion: { increment: 1 },
          bio: null,
          badges: [],
          pinnedAchievements: [],
        },
      });
      break;
    case "shadow":
    case "restore":
      if (
        c.op === "shadow"
          ? !["VIP", "ACTIVE"].includes(u.status)
          : u.status !== "SHADOWBANNED"
      )
        throw new Fault("Change the existing restriction first", 409);
      await t.user.update({
        where: { id },
        data: {
          status: c.op === "shadow" ? "SHADOWBANNED" : "ACTIVE",
          banReason: c.op === "shadow" ? reason : null,
          bannedUntil: null,
        },
      });
      break;
    case "clearReactions":
      await t.receiptReaction.deleteMany({ where: { userId: id } });
      break;
    case "streak":
      await t.user.update({
        where: { id },
        data: {
          currentWinStreak: c.current,
          bestWinStreak: Math.max(c.current, c.best),
          streakLabel: streakLabel(c.current, await settings(t)),
        },
      });
      break;
    case "primary":
    case "unlink":
    case "block":
      await walletChange(t, id, c.walletAddress, c.op, admin, reason);
      break;
    case "unblock":
      await t.linkedWallet.findFirstOrThrow({
        where: { userId: id, walletAddress: c.walletAddress },
      });
      await t.blockedWallet.delete({
        where: { walletAddress: c.walletAddress },
      });
      break;
    case "grant":
      await t.achievement.findFirstOrThrow({
        where: { key: c.target, isActive: true },
      });
      await evaluateAndAward(t, id, c.target as Badge);
      break;
    case "revokeBadge":
      await t.userAchievement.delete({
        where: {
          userId_achievementKey: { userId: id, achievementKey: c.target },
        },
      });
      await t.user.update({
        where: { id },
        data: {
          pinnedAchievements: u.pinnedAchievements.filter(
            (k) => k !== c.target,
          ),
        },
      });
      break;
    case "title":
      await t.user.update({
        where: { id },
        data: {
          badges: u.badges.includes(c.target)
            ? u.badges.filter((v) => v !== c.target)
            : [...u.badges, c.target],
        },
      });
      break;
    case "kick":
    case "move":
      if (u.activeSquadId) await removeMember(t, id, u.activeSquadId);
      if (c.op === "move") await membership(t, id, c.target, true);
      break;
    case "transfer":
    case "promote":
    case "demote":
      if (!u.activeSquadId) throw new Fault("No squad");
      await roleChange(t, u.activeSquadId, id, c.op);
      break;
    case "deleteReceipt":
      await t.receipt.update({
        where: { id: c.target, createdByUserId: id },
        data: { removedAt: new Date(), isHidden: true },
      });
      break;
  }
}
async function editSquad(
  t: Tx,
  id: string,
  body: unknown,
  actor: string,
  reason: string,
) {
  const s = await t.squad.findFirstOrThrow({
    where: { id, disbandedAt: null },
  });
  const c = z
    .discriminatedUnion("op", [
      z.object({
        op: z.literal("save"),
        tag: text.toUpperCase().regex(/^[A-Z0-9]{2,6}$/),
        name: text.max(36),
        handle: nameSchema,
        maxMembers: positive.min(2).max(200),
      }),
      z.object({ op: z.enum(["freeze", "disband", "reset"]) }),
      z.object({ op: z.literal("leader"), target: text }),
      z.object({
        op: z.literal("xp"),
        delta: z.coerce.number().int().min(-1000000).max(1000000),
      }),
    ])
    .parse(body);
  switch (c.op) {
    case "save":
      if (
        c.maxMembers < (await t.squadMember.count({ where: { squadId: id } }))
      )
        throw new Fault("Below member count");
      if (c.handle !== s.handle) await rename(t, "SQUAD", id, c.handle, true);
      await t.squad.update({
        where: { id },
        data: {
          tag: c.tag,
          tagNormalized: c.tag,
          name: c.name,
          maxMembers: c.maxMembers,
        },
      });
      break;
    case "freeze":
      await t.squad.update({ where: { id }, data: { isFrozen: !s.isFrozen } });
      break;
    case "reset":
      await t.squad.update({ where: { id }, data: { emblemJson: preset(0) } });
      break;
    case "leader":
      await roleChange(t, id, c.target, "transfer");
      break;
    case "xp":
      await squadPost(
        t,
        id,
        c.delta,
        reason,
        "ADMIN_ADJUST",
        randomUUID(),
        actor,
      );
      break;
    case "disband":
      await dissolve(t, s);
      break;
  }
}
export async function gameAdmin(
  req: NextRequest,
  parts: string[],
  body: unknown,
) {
  const view = parts[1] === "view",
    exit = view && parts[2] === "exit";
  const section = view
    ? "person"
    : sections.parse(parts[1] === "game" ? parts[2] : parts[1]);
  const role = view || section === "webhooks" ? "SUPER_ADMIN" : "ADMIN";
  await requireAuth(req, role);
  if (req.method === "GET") {
    if (view) throw new Fault("POST required", 405);
    const id = req.nextUrl.searchParams.get("id") ?? "";
    return json(await adminData(db, section, id));
  }
  const { id, reason, payload } = exit
    ? { id: "exit", reason: "Exit read-only view", payload: {} }
    : z
        .object({
          id: text.default("global"),
          reason: text.max(180),
          payload: z.record(z.string(), z.unknown()),
        })
        .strict()
        .parse(body);
  const output = await atomic(async (t) => {
    const actor = await requireAuth(req, role, t),
      session = await validateSession(req.cookies.get(sessionName)?.value, t);
    if (!session || (session.viewAsId && !exit))
      throw new Fault("Read-only view", 403);
    let targetId = id,
      action = section + "." + String(payload.op ?? "save"),
      warSlug = "";
    let before: unknown, after: unknown;
    if (view) {
      const target = exit ? session.viewAsId : id;
      if (!target || target === actor.id)
        throw new Fault("Select another user");
      await t.user.findUniqueOrThrow({ where: { id: target } });
      before = { viewAsId: session.viewAsId };
      after = { viewAsId: exit ? null : target };
      targetId = target;
      action = exit ? "VIEW_EXIT" : "VIEW_ENTER";
      await t.session.update({
        where: { id: session.id },
        data: { viewAsId: exit ? null : target },
      });
    } else {
      before = (await auditState(t, section, id, payload)) ?? {};
      switch (section) {
        case "person": {
          const u = await t.user.findUniqueOrThrow({ where: { id } });
          if (
            id === actor.id ||
            roles.indexOf(u.role) >= roles.indexOf(actor.role)
          )
            throw new Fault("Protected account", 403);
          await editPerson(t, id, payload, actor.id, reason);
          break;
        }
        case "settings": {
          const cfg = configSchema.parse(payload);
          await t.siteSetting.upsert({
            where: { key: "game" },
            create: { key: "game", valueJson: cfg, updatedById: actor.id },
            update: { valueJson: cfg, updatedById: actor.id },
          });
          break;
        }
        case "usernames": {
          const c = z
              .object({
                op: z.enum(["reserve", "release"]),
                word: z
                  .string()
                  .trim()
                  .toLowerCase()
                  .regex(/^[a-z0-9_]{1,20}$/),
              })
              .parse(payload),
            word = c.word;
          if (c.op === "reserve")
            await t.reservedUsername.upsert({
              where: { word },
              create: { word, reason },
              update: { reason },
            });
          else await t.reservedUsername.delete({ where: { word } });
          targetId = word;
          break;
        }
        case "squads":
          await editSquad(t, id, payload, actor.id, reason);
          break;
        case "wars": {
          const w = await warAction(t, actor, payload, true);
          warSlug = w.slug;
          targetId = w.id;
          break;
        }
        case "ranks": {
          const money = z.coerce
            .number()
            .nonnegative()
            .max(1e13)
            .multipleOf(0.01);
          const c = z
            .object({
              label: text.max(20),
              tagline: text.max(100),
              minUsd: money,
              maxUsd: money.nullable(),
              isBossBanner: z.boolean(),
              colorHex: hex,
            })
            .strict()
            .parse(payload);
          const rank = await t.receiptRankTier.update({
            where: { id },
            data: c,
          });
          const prev = await t.receiptRankTier.findFirst({
              where: { sortOrder: rank.sortOrder - 1 },
            }),
            next = await t.receiptRankTier.findFirst({
              where: { sortOrder: rank.sortOrder + 1 },
            });
          if (
            (!prev && c.minUsd !== 0) ||
            (next === null) !== (c.maxUsd === null) ||
            (c.maxUsd != null && c.minUsd > c.maxUsd) ||
            (prev && Number(prev.minUsd) >= c.minUsd) ||
            (next && next.maxUsd !== null && Number(next.maxUsd) <= c.maxUsd!)
          )
            throw new Fault("Invalid tier boundaries");
          if (prev)
            await t.receiptRankTier.update({
              where: { id: prev.id },
              data: { maxUsd: (Math.round(c.minUsd * 100) - 1) / 100 },
            });
          if (next)
            await t.receiptRankTier.update({
              where: { id: next.id },
              data: { minUsd: (Math.round(c.maxUsd! * 100) + 1) / 100 },
            });
          break;
        }
        case "hall":
          await t.hallSubmission.update({
            where: { id },
            data: { isHidden: z.boolean().parse(payload.hidden) },
          });
          break;
        case "achievements":
          await t.achievement.update({
            where: { key: id },
            data: z
              .object({ isActive: z.boolean(), xpReward: positive })
              .strict()
              .parse(payload),
          });
          break;
        case "contracts": {
          if (payload.op === "weekly") {
            for (const s of await t.squad.findMany({
              take: 100,
              select: { id: true },
              where: {
                disbandedAt: null,
                isFrozen: false,
                contracts: { none: { weekKey: week() } },
              },
            }))
              await ensureWeek(t, s.id);
            action += "." + week();
            break;
          }
          if (payload.op === "delete") {
            if (await t.squadContract.count({ where: { templateId: id } }))
              await t.squadContractTemplate.update({
                where: { id },
                data: { isActive: false },
              });
            else await t.squadContractTemplate.delete({ where: { id } });
            break;
          }
          const c = z
            .object({
              key: text.toUpperCase().regex(/^[A-Z0-9_]{2,36}$/),
              title: text,
              description: text.max(180),
              metric: z.enum([
                "VERIFIED_RECEIPTS",
                "BATTLES_WON",
                "RANK_5K_PULLS",
                "GOAT_PULLS",
                "WARS_WON",
              ]),
              targetCount: positive.min(1),
              xpReward: positive,
              isActive: z.boolean(),
              rewardFrameKey: z
                .string()
                .regex(/^[A-Z0-9_]{1,40}$/)
                .nullable(),
            })
            .strict()
            .parse(payload);
          if (id === "new")
            targetId = (await t.squadContractTemplate.create({ data: c })).id;
          else await t.squadContractTemplate.update({ where: { id }, data: c });
          break;
        }
        case "webhooks":
          await t.squadWebhook.update({
            where: { id },
            data: { isEnabled: false },
          });
          break;
      }
      after = (await auditState(t, section, targetId, payload)) ?? {};
    }
    await t.auditLog.create({
      data: {
        actorId: actor.id,
        action,
        targetId,
        targetType: section,
        reason,
        beforeJson: asJson(before),
        afterJson: asJson(after),
        ...metadata(req),
      },
    });
    return { ok: true, slug: warSlug };
  });
  if (output.slug) void advanceWar(output.slug).catch(() => {});
  return json(output);
}
