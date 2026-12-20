import "server-only";
import type { NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db, Fault, atomic, asJson } from "./db";
import { json, metadata, requireAuth } from "./security";
import { env } from "./env";
import { finishMatch, gate } from "./stakes/service";
import { rulesSchema } from "./stakes/settings";
import { rules } from "./b4b/show";
import { refreshBoard } from "./leaderboard";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  reason = z.string().trim().min(3).max(240);
const commands = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("settings"),
    reason,
    rules: rulesSchema,
    previous: rulesSchema,
  }),
  z.object({ op: z.literal("demo"), reason }),
  z.object({
    op: z.literal("emote"),
    reason,
    key: z.string().regex(/^[A-Z_]{1,24}$/),
    label: z
      .string()
      .trim()
      .min(1)
      .max(18)
      .regex(/^[\p{L}0-9 _-]+$/u),
    enabled: z.boolean(),
  }),
  z.object({ op: z.enum(["delete", "mute"]), id, reason }),
  z.object({
    op: z.literal("dispute"),
    id,
    reason,
    outcome: z.enum(["CreatorWins", "OpponentWins", "Draw"]),
  }),
  z.object({ op: z.enum(["refresh", "purge"]), reason }),
  z.object({ op: z.literal("exclude"), reason, id, exclude: z.boolean() }),
]);
export async function staffData(section: string) {
  const e = env();
  return {
    rules: await rules(),
    mainnet: e.STAKES_MAINNET_ENABLED,
    mint: e.DEVNET_USDC_MINT ?? null,
    disputes:
      section === "stakes"
        ? await db.stakedMatch.findMany({
            where: { status: "DISPUTED" },
            take: 50,
            select: {
              id: true,
              network: true,
              outcome: true,
              mode: true,
              reason: true,
              lockedValuationJson: true,
              finalJson: true,
              resolveDeadline: true,
            },
          })
        : [],
    messages:
      section === "b4b"
        ? await db.bandChatMessage.findMany({
            where: { deleted: false },
            orderBy: { createdAt: "desc" },
            take: 40,
            select: {
              id: true,
              body: true,
              user: { select: { username: true } },
            },
          })
        : [],
    emotes:
      section === "b4b"
        ? await db.bandEmote.findMany({ orderBy: { key: "asc" } })
        : [],
    cache:
      section === "leaderboard"
        ? await db.walletValuationCache.findMany({
            take: 50,
            orderBy: { fetchedAt: "desc" },
            select: { walletAddress: true, fetchedAt: true, expiresAt: true },
          })
        : [],
  };
}
export async function arenaAdmin(
  req: NextRequest,
  section: string,
  body: unknown,
) {
  await requireAuth(req, "ADMIN");
  if (req.method === "GET") return json(await staffData(section));
  const c = commands.parse(body);
  const result = await atomic(async (t) => {
    const u = await requireAuth(
      req,
      ["dispute", "settings"].includes(c.op) ? "SUPER_ADMIN" : "ADMIN",
      t,
    );
    let before: unknown = {},
      after: unknown = {},
      target = "id" in c ? c.id : section;
    if (c.op === "settings") {
      const old = await rules(t);
      if (JSON.stringify(old) !== JSON.stringify(c.previous))
        throw new Fault("Reload the updated rules", 409);
      if (c.rules.network === "MAINNET") {
        if (
          !env().STAKES_MAINNET_ENABLED ||
          !c.rules.audit ||
          !c.rules.multisig ||
          !c.rules.legal
        )
          throw new Fault("Mainnet checklist incomplete", 403);
        throw new Fault("This release supports Devnet only", 403);
      }
      if (c.rules.network === "DEVNET" && !c.rules.paused)
        gate({ ...c.rules, blockedRegions: [] }, req);
      if (
        c.rules.featured &&
        !(await t.bandBattle.findUnique({ where: { slug: c.rules.featured } }))
      )
        throw new Fault("Unknown show");
      const data = { valueJson: asJson(c.rules), updatedById: u.id };
      await t.siteSetting.upsert({
        where: { key: "arena" },
        create: { key: "arena", ...data },
        update: data,
      });
      before = old;
      after = c.rules;
    } else if (c.op === "demo") {
      const slug = "demo-" + randomBytes(10).toString("hex");
      await t.bandBattle.create({
        data: {
          slug,
          startsAt: new Date(Date.now() + 10000),
          demo: true,
          hideUsd: false,
          labelA: "GOAT",
          labelB: "BROKE",
          result: "A",
          metrics: [
            {
              stack: 543210,
              top: 8000,
              trades: 121,
              accuracy: 72,
              exSol: 12000,
            },
            { stack: 321, top: 401, trades: 17, accuracy: 43, exSol: -139 },
          ],
        },
      });
      target = slug;
      after = { slug };
    } else if (c.op === "emote") {
      const { key, label, enabled } = c;
      before = (await t.bandEmote.findUnique({ where: { key } })) ?? {};
      after = await t.bandEmote.upsert({
        where: { key },
        create: { key, label, enabled },
        update: { label, enabled },
      });
      target = key;
    } else if (c.op === "delete" || c.op === "mute") {
      const m = await t.bandChatMessage.findUniqueOrThrow({
        where: { id: c.id },
      });
      if (c.op === "delete") {
        before = { deleted: m.deleted };
        after = await t.bandChatMessage.update({
          where: { id: c.id },
          data: { deleted: true },
          select: { deleted: true },
        });
      } else {
        if (m.userId === u.id) throw new Fault("Cannot mute yourself");
        const until = new Date(Date.now() + 3600000),
          where = { userId: m.userId };
        before = (await t.bandChatMute.findUnique({ where })) ?? {};
        after = await t.bandChatMute.upsert({
          where,
          create: { ...where, until },
          update: { until },
        });
      }
    } else if (c.op === "dispute") {
      const m = await t.stakedMatch.findUniqueOrThrow({ where: { id: c.id } });
      if (
        m.status !== "DISPUTED" ||
        !["SANDBOX", "DEVNET"].includes(m.network) ||
        m.outcome !== null ||
        m.resolveDeadline <= new Date() ||
        [m.creatorId, m.opponentId].includes(u.id)
      )
        throw new Fault("Independent review required", 409);
      before = { status: m.status, reason: m.reason };
      if (m.network === "DEVNET") {
        if (!env().RESOLVER_SECRET_KEY)
          throw new Fault("Devnet resolver offline", 503);
        await t.stakedMatch.update({
          where: { id: m.id, status: "DISPUTED", revision: m.revision },
          data: {
            outcome: c.outcome,
            finalJson: asJson({ review: c.reason, metrics: m.finalJson }),
            revision: { increment: 1 },
          },
        });
        after = { status: "AWAITING_RESOLVER", outcome: c.outcome };
      } else {
        await finishMatch(
          t,
          m,
          c.outcome,
          { review: c.reason, metrics: m.finalJson },
          "review:" + m.id,
        );
        after = { status: "RESOLVED", outcome: c.outcome };
      }
    } else if (c.op === "exclude") {
      const select = { excludeFromLeaderboard: true },
        where = { usernameNormalized: c.id.toLowerCase() };
      before = await t.user.findUniqueOrThrow({ where, select });
      after = await t.user.update({
        where,
        select,
        data: { excludeFromLeaderboard: c.exclude },
      });
    } else if (c.op === "purge") {
      before = await t.walletValuationCache.deleteMany();
      await t.user.updateMany({
        data: { cachedBalanceUsdt: null, cachedBalanceAt: null },
      });
      after = { count: 0 };
    } else if (c.op === "refresh") {
      before =
        (await t.leaderboardSnapshot.findFirst({
          select: { updatedAt: true },
        })) ?? {};
      after = { players: await refreshBoard(t) };
    }
    await t.auditLog.create({
      data: {
        ...metadata(req),
        actorId: u.id,
        targetType: section,
        targetId: target,
        action: "ARENA_" + c.op.toUpperCase(),
        reason: c.reason,
        beforeJson: asJson(before),
        afterJson: asJson(after),
      },
    });
    return { ok: true, slug: c.op === "demo" ? target : undefined };
  });
  return json(result);
}
