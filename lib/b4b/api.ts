import "server-only";
import { NextRequest } from "next/server";
import { z } from "zod";
import { db, atomic, Fault, post as postEntry } from "../db";
import { limit, json, metadata, requireAuth } from "../security";
import { publicName } from "../game-config";
import { chatText, duration } from "./engine";
import { readStats, rules } from "./show";
import { frames, online, react, stream } from "../realtime/bus";
const visible = {
  status: { in: ["ACTIVE", "VIP"] as ("ACTIVE" | "VIP")[] },
  isDemo: false,
};
const user = {
  select: {
    username: true,
    squadMember: { select: { squad: { select: { tag: true } } } },
  },
};
const command = z.discriminatedUnion("op", [
  z.object({ op: z.literal("chat"), body: z.string().max(160) }).strict(),
  z.object({ op: z.literal("predict"), side: z.enum(["A", "B"]) }).strict(),
  z
    .object({
      op: z.literal("react"),
      emote: z.string().max(24),
      side: z.enum(["A", "B", "N"]),
    })
    .strict(),
]);
const include = {
  stake: {
    select: {
      network: true,
      mode: true,
      stakeAmountRaw: true,
      feeBps: true,
      creator: { select: { showBalancePublic: true, status: true } },
      opponent: { select: { showBalancePublic: true, status: true } },
    },
  },
} as const;
export async function battleInfo(slug: string) {
  const b = await db.bandBattle.findUnique({ where: { slug }, include });
  return present(b);
}
function present(
  b:
    | import("@prisma/client").Prisma.BandBattleGetPayload<{
        include: typeof include;
      }>
    | null,
) {
  if (
    !b ||
    (b.stake &&
      [b.stake.creator, b.stake.opponent].some(
        (u) => !u || !["ACTIVE", "VIP"].includes(u.status),
      ))
  )
    throw new Fault("Battle unavailable", 404);
  const hide = !!(
    b.hideUsd ||
    (b.stake &&
      (!b.stake.creator.showBalancePublic ||
        !b.stake.opponent?.showBalancePublic))
  );
  const st = b.stake,
    pot = st ? BigInt(st.stakeAmountRaw) * 2n : 0n;
  return {
    slug: b.slug,
    a: b.labelA,
    b: b.labelB,
    demo: b.demo,
    starts: +b.startsAt,
    result: Date.now() < +b.startsAt + 15000 ? null : b.result,
    stats: readStats(b.metrics, hide),
    hidden: hide,
    prize: st ? String(pot - (pot * BigInt(st.feeBps)) / 10000n) : null,
    network: st?.network,
    mode: st?.mode,
    online: online(b.slug),
  };
}
export async function arena(req: NextRequest, parts: string[], body: unknown) {
  const [, slug, resource] = parts,
    ip = metadata(req).ip,
    post = req.method === "POST";
  if (
    parts.length > 3 ||
    (resource &&
      (post ? resource !== "react" : !["stream", "events"].includes(resource)))
  )
    throw new Fault("Not found", 404);
  await limit("arena:" + ip, post ? 360 : 240);
  const r = await rules();
  if (!slug && !post) {
    const rows = await db.bandBattle.findMany({
      orderBy: { startsAt: "desc" },
      take: 60,
      include,
    });
    const items = rows.map((b) => {
      try {
        return present(b);
      } catch (e) {
        if (e instanceof Fault && e.status === 404) return null;
        throw e;
      }
    });
    return json({
      items: items.filter(Boolean),
      featured: r.featured,
      now: Date.now(),
    });
  }
  if (!slug) throw new Fault("Not found", 404);
  const info = await battleInfo(slug);
  if (!post) {
    if (resource === "stream") return stream(slug, ip, req.signal);
    const since = z.coerce
      .number()
      .nonnegative()
      .parse(req.nextUrl.searchParams.get("since") ?? 0);
    const messages = await db.bandChatMessage.findMany({
      where: { slug, deleted: false, user: visible },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: { id: true, body: true, createdAt: true, user },
    });
    const [emotes, stats, predictions] = await Promise.all([
      db.bandEmote.findMany({
        where: { enabled: true },
        orderBy: { key: "asc" },
      }),
      db.bandReactionStat.findMany({ where: { slug } }),
      db.bandPrediction.groupBy({
        by: ["side"],
        where: { slug },
        _count: true,
      }),
    ]);
    return json({
      info,
      now: Date.now(),
      messages: messages
        .reverse()
        .map(({ user, ...m }) => ({ ...m, name: publicName(user) })),
      emotes,
      stats,
      predictions,
      chat: r.chatEnabled,
      frames: frames(slug, since),
    });
  }
  const u = await requireAuth(req),
    cmd = command.parse(body);
  if (resource === "react" && cmd.op !== "react")
    throw new Fault("Expected reaction");
  if (!["ACTIVE", "VIP"].includes(u.status) || u.isDemo)
    throw new Fault("Unavailable", 403);
  await limit("arena-user:" + u.id, 180);
  if (cmd.op === "predict") {
    if (Date.now() >= info.starts) throw new Fault("Calls closed", 409);
    await atomic(async (t) => {
      const actor = await requireAuth(req, "USER", t);
      if (
        actor.id !== u.id ||
        actor.isDemo ||
        !["ACTIVE", "VIP"].includes(actor.status)
      )
        throw new Fault("Unavailable", 403);
      const show = await t.bandBattle.findUniqueOrThrow({
        where: { slug },
        select: { startsAt: true, demo: true },
      });
      if (+show.startsAt <= Date.now()) throw new Fault("Calls closed", 409);
      await t.bandPrediction.create({
        data: { userId: u.id, slug, side: cmd.side },
      });
      if (show.demo) return;
      // A participation bonus, independent of stake, prediction side or result.
      const day = new Date();
      day.setUTCHours(0, 0, 0, 0);
      const awards = await t.ledgerEntry.count({
        where: {
          userId: u.id,
          asset: "XP",
          referenceType: "PREDICTION",
          createdAt: { gte: day },
        },
      });
      if (awards < 5)
        await postEntry(
          t,
          u.id,
          "XP",
          1,
          "Arena prediction",
          "PREDICTION",
          undefined,
          "prediction:" + slug,
        );
    });
  } else if (cmd.op === "react") {
    await limit("arena-react:" + u.id, 120);
    if (Date.now() > info.starts + duration)
      throw new Fault("Replay only", 409);
    if (
      !(await db.bandEmote.findFirst({
        where: { key: cmd.emote, enabled: true },
      }))
    )
      throw new Fault("Invalid reaction");
    react(slug, {
      side: cmd.side,
      emote: cmd.emote,
      second: Math.max(0, Math.floor((Date.now() - info.starts) / 1000)),
    });
  } else {
    const text = chatText(cmd.body);
    if (!text || !r.chatEnabled)
      throw new Fault("Chat disabled or unsafe text", 400);
    await atomic(async (t) => {
      if (
        await t.bandChatMute.findFirst({
          where: { userId: u.id, until: { gt: new Date() } },
        })
      )
        throw new Fault("Muted", 403);
      if (
        await t.bandChatMessage.findFirst({
          where: {
            slug,
            userId: u.id,
            createdAt: { gt: new Date(Date.now() - r.chatSlowModeSec * 1000) },
          },
        })
      )
        throw new Fault("Slow mode", 429);
      await t.bandChatMessage.create({
        data: { userId: u.id, slug, body: text },
      });
    });
  }
  return json({ ok: true });
}
