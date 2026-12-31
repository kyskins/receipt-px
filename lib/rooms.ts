import { matchUSD } from "./providers/portfolio";
import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { User, Prisma } from "@prisma/client";
import { db, atomic, asJson, Fault } from "./db";
import { readSol } from "./providers/chain";
import { active, requireAuth } from "./security";
import { allowed, saveSol } from "./service";
import {
  roomPattern,
  roundLength,
  type Room,
  type Sample,
  type Pair,
} from "./live";
import type { Policy } from "./model";
import type { NextRequest } from "next/server";
import { publicName } from "./game-config";
function solana(u: User) {
  if (!u.primarySolanaWallet)
    throw new Fault("Link a Solana wallet or choose USDT", 409);
  return u.primarySolanaWallet;
}
const member = {
  include: { squadMember: { select: { squad: { select: { tag: true } } } } },
} as const;
import { compare } from "./live";
import { createHmac } from "node:crypto";
import { env } from "./env";
const arenaSlug = (code: string) =>
  createHmac("sha256", env().SESSION_SECRET)
    .update("watch:" + code)
    .digest("hex")
    .slice(0, 32);
const include = { host: member, rival: member } as const;
type Entry = Prisma.LiveRoomGetPayload<{ include: typeof include }>;
const codeSchema = z.string().regex(roomPattern);
const command = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("create"),
      currency: z.enum(["SOL", "USD"]).default("SOL"),
    })
    .strict(),
  z
    .object({
      op: z.enum(["join", "ready", "cancel", "print"]),
      code: codeSchema,
    })
    .strict(),
]);
const slotOf = (r: Entry, u: User) =>
  r.hostId === u.id ? 0 : r.rivalId === u.id ? 1 : null;
const missing = () => new Fault("Room not found", 404);
const change = (r: Entry) => ({ code: r.code, revision: r.revision });
function view(r: Entry, u: User): Room {
  const side = slotOf(r, u);
  if (side === null && r.state !== "WAITING")
    throw new Fault("This room is private or already full.", 403);
  const known = side !== null;
  return {
    currency: r.currency === "USD" ? "USD" : "SOL",
    code: r.code,
    state: r.state,
    show: known && r.startsAt ? arenaSlug(r.code) : undefined,
    side,
    players: [
      known
        ? {
            wallet:
              r.currency === "USD"
                ? ""
                : (r.hostWallet ?? r.host.walletAddress),
            ready: r.hostReady,
            label: r.host.username ? publicName(r.host) : null,
            streak: r.host.streakLabel,
          }
        : null,
      known && r.rival
        ? {
            wallet:
              r.currency === "USD"
                ? ""
                : (r.rivalWallet ?? r.rival.walletAddress),
            ready: r.rivalReady,
            label: r.rival.username ? publicName(r.rival) : null,
            streak: r.rival.streakLabel,
          }
        : null,
    ],
    sample: known ? (r.sample as unknown as Sample | null) : null,
    startsAt: r.startsAt?.getTime() ?? null,
    endsAt: r.endsAt?.getTime() ?? null,
    expiresAt: +r.expiresAt,
    now: Date.now(),
  };
}
async function load(code: string) {
  const room = await db.liveRoom.findUnique({ where: { code }, include });
  if (!room) throw missing();
  return room;
}
// Lease each RPC read in PostgreSQL so two browsers see the same confirmed slot.
async function advance(r: Entry) {
  const now = Date.now();
  if (["CANCELLED", "EXPIRED", "FINISHED"].includes(r.state)) return r;
  if (
    !active(r.host) ||
    (r.rival && !active(r.rival)) ||
    r.expiresAt.getTime() <= now ||
    (r.endsAt && now > +r.endsAt + (r.currency === "USD" ? 40000 : 15000))
  ) {
    await db.liveRoom.updateMany({
      where: change(r),
      data: { state: "EXPIRED", revision: { increment: 1 } },
    });
    return load(r.code);
  }
  if (
    !r.rival ||
    !r.startsAt ||
    !r.endsAt ||
    now < +r.startsAt ||
    !r.nextRead ||
    +r.nextRead > now
  )
    return r;
  const lease = await db.liveRoom.updateMany({
    where: change(r),
    data: {
      nextRead: new Date(now + (r.currency === "USD" ? 20000 : 6500)),
      revision: { increment: 1 },
    },
  });
  if (!lease.count) return load(r.code);
  const previous = r.sample as unknown as Pair | null;
  const final = now >= +r.endsAt;
  try {
    let sample: Sample;
    if (r.currency === "USD") {
      sample = await matchUSD(r.hostId, r.rival.id);
    } else {
      const snap = await readSol(
        [
          r.hostWallet ?? r.host.walletAddress,
          r.rivalWallet ?? r.rival.walletAddress,
        ],
        previous ? previous.slot + 1 : undefined,
      );
      sample = {
        slot: snap.slot,
        time: snap.time,
        lamports: [snap.lamports[0], snap.lamports[1]],
      };
    }
    const changed = await db.liveRoom.updateMany({
      where: {
        code: r.code,
        revision: r.revision + 1,
        expiresAt: { gt: new Date() },
      },
      data: {
        sample: asJson(sample),
        state: final ? "FINISHED" : "LIVE",
        nextRead: final
          ? null
          : new Date(
              Math.min(
                +r.endsAt,
                Date.now() + (r.currency === "USD" ? 8000 : 3200),
              ),
            ),
        revision: { increment: 1 },
      },
    });
    if (changed.count && final) {
      const winner = compare(sample).winner;
      await db.bandBattle.updateMany({
        where: { roomCode: r.code },
        data: { result: winner === null ? "Draw" : winner ? "B" : "A" },
      });
    }
  } catch (e) {
    await db.liveRoom.updateMany({
      where: { code: r.code, revision: r.revision + 1 },
      data: {
        nextRead: new Date(Date.now() + 2200),
        revision: { increment: 1 },
      },
    });
    throw e;
  }
  return load(r.code);
}
export async function tickRooms() {
  const now = new Date();
  await db.liveRoom.updateMany({
    where: { state: { in: ["WAITING", "READY"] }, expiresAt: { lte: now } },
    data: { state: "EXPIRED", revision: { increment: 1 } },
  });
  const list = await db.liveRoom.findMany({
    where: { state: { in: ["LIVE", "COUNTDOWN"] }, nextRead: { lte: now } },
    orderBy: { nextRead: "asc" },
    take: 12,
    include,
  });
  await Promise.allSettled(list.map(advance));
}
export async function getRoom(code: string, u: User, p: Policy) {
  const r = await load(codeSchema.parse(code));
  if (slotOf(r, u) === null && r.state !== "WAITING")
    throw new Fault("This room is private or already full.", 403);
  if (["COUNTDOWN", "LIVE"].includes(r.state)) allowed(p, "battles");
  return view(r, u);
}
export async function manageRoom(body: unknown, req: NextRequest, p: Policy) {
  const cmd = command.parse(body);
  if (cmd.op !== "cancel" && cmd.op !== "print") allowed(p, "battles");
  if (cmd.op === "print") {
    const u = await requireAuth(req);
    const r = await load(cmd.code),
      side = slotOf(r, u);
    if (
      r.currency !== "SOL" ||
      side === null ||
      r.state !== "FINISHED" ||
      !r.sample
    )
      throw new Fault("Only participants can print a final balance.", 403);
    const sample = r.sample as unknown as Pair;
    return saveSol(
      {
        wallet: (side === 0 ? r.hostWallet : r.rivalWallet) ?? u.walletAddress,
        slot: sample.slot,
        time: sample.time,
        lamports: sample.lamports[side],
        market: null,
        verified: true,
      },
      true,
      p,
      u,
    );
  }
  return atomic(async (t) => {
    const u = await requireAuth(req, "USER", t);
    if (cmd.op === "create") {
      const existing = await t.liveRoom.findFirst({
        where: {
          hostId: u.id,
          currency: cmd.currency,
          state: "WAITING",
          expiresAt: { gt: new Date() },
        },
        include,
      });
      if (existing) return view(existing, u);
      return view(
        await t.liveRoom.create({
          data: {
            code: randomBytes(8).toString("hex").toUpperCase(),
            hostId: u.id,
            currency: cmd.currency,
            hostWallet: cmd.currency === "SOL" ? solana(u) : u.walletAddress,
            expiresAt: new Date(Date.now() + 600000),
          },
          include,
        }),
        u,
      );
    }
    const r = await t.liveRoom.findUnique({
      where: { code: cmd.code },
      include,
    });
    if (!r) throw missing();
    const side = slotOf(r, u);
    if (
      r.expiresAt <= new Date() ||
      !["WAITING", "READY"].includes(r.state) ||
      !active(r.host) ||
      (r.rival && !active(r.rival))
    )
      throw new Fault("Room is no longer open", 409);
    const update = async (data: Prisma.LiveRoomUncheckedUpdateInput) =>
      view(
        await t.liveRoom.update({
          where: change(r),
          data: { ...data, revision: { increment: 1 } },
          include,
        }),
        u,
      );
    if (cmd.op === "join") {
      if (side !== null || r.state !== "WAITING" || r.rivalId)
        throw new Fault("Two different signed-in wallets are required.", 409);
      return update({
        state: "READY",
        rivalId: u.id,
        rivalWallet: r.currency === "SOL" ? solana(u) : u.walletAddress,
      });
    }
    if (side === null) throw new Fault("Members only", 403);
    if (cmd.op === "cancel") return update({ state: "CANCELLED" });
    if (r.state !== "READY")
      throw new Fault("Waiting for a second wallet", 409);
    const hostReady = r.hostReady || side === 0,
      rivalReady = r.rivalReady || side === 1;
    if (!hostReady || !rivalReady) return update({ hostReady, rivalReady });
    const start = Date.now() + 5000;
    const empty = {
      stack: null,
      top: null,
      exSol: null,
      trades: 0,
      accuracy: null,
    };
    await t.bandBattle.create({
      data: {
        slug: arenaSlug(r.code),
        roomCode: r.code,
        labelA: "Player A",
        labelB: "Player B",
        metrics: [empty, empty],
        hideUsd: true,
        startsAt: new Date(start + roundLength - 19500),
      },
    });
    return update({
      hostReady,
      rivalReady,
      state: "COUNTDOWN",
      startsAt: new Date(start),
      nextRead: new Date(start),
      endsAt: new Date(start + roundLength),
      expiresAt: new Date(
        start + roundLength + (r.currency === "USD" ? 45000 : 20000),
      ),
    });
  });
}
