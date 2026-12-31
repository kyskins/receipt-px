import { z } from "zod";
import { Prisma, type SquadWar, type User, type WarLane } from "@prisma/client";
import { asJson, atomic, db, Fault, type Tx } from "../db";
import { lanes } from "../game-config";
import { settings } from "../username";
import { snapshot, hasPnl } from "../providers";
import { duel, round, type Metrics } from "../model";
import { policy, slug, duration } from "../service";
import { roster, type Player } from "./classes";
import { badge } from "../squads";
import { enqueue } from "../webhooks/sender";
import { squadPost, contribute } from "../contracts";
import { evaluateAndAward } from "../achievements";
import { victory } from "../streaks";
export const sequence = [0, 1, 1, 0, 0, 1, 1, 0, 0, 1];
const include = {
  slots: true,
  squadA: { select: badge },
  squadB: { select: badge },
} as const;
type War = Prisma.SquadWarGetPayload<{ include: typeof include }>;
const pool = (w: SquadWar) => (w.roster ?? []) as unknown as Player[];
const teams = (w: SquadWar) => [w.squadAId, w.squadBId];
const where = (w: SquadWar) => ({ id: w.id, revision: w.revision });
function write(
  t: Tx,
  w: SquadWar,
  data: Prisma.SquadWarUncheckedUpdateInput,
  event: string,
) {
  const events = ((w.eventsLogJson ?? []) as string[]).slice(-99);
  return t.squadWar.update({
    where: where(w),
    data: {
      ...data,
      eventsLogJson: [...events, event],
      revision: { increment: 1 },
    },
    include,
  });
}
const cmd = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("challenge"),
    target: z.string().trim().min(2).max(24),
    timeframe: z.enum(["H24", "D7"]),
    from: z.string().max(80).optional(),
    practice: z.boolean().optional(),
  }),
  z.object({
    op: z.enum(["open", "ready", "cancel", "step", "finish", "dqA", "dqB"]),
    slug: z.string().min(1).max(80),
  }),
  z.object({
    op: z.enum(["ban", "pick"]),
    slug: z.string().min(1).max(80),
    userId: z.string().min(1).max(80),
    lane: z.enum(lanes).optional(),
  }),
]);
const after = (sec: number) => new Date(Date.now() + sec * 1000);
async function choose(t: Tx, w: War, userId?: string, lane?: WarLane) {
  const [a, b] = teams(w),
    turn = w.currentTurnSquadId!,
    ban = w.status === "BAN_PHASE",
    team = ban ? (turn === a ? b : a) : turn,
    c = await settings(t);
  const eligible = new Set((await roster(team, t, true)).map((p) => p.id));
  const free = pool(w)
    .filter(
      (p) =>
        eligible.has(p.id) &&
        p.squadId === team &&
        p.id !== w.banPlayerAId &&
        p.id !== w.banPlayerBId &&
        !w.slots.some((s) => s.userId === p.id),
    )
    .sort((x, y) => y.consistency - x.consistency || x.id.localeCompare(y.id));
  const player = userId ? free.find((p) => p.id === userId) : free[0];
  if (!player)
    throw new Fault("Choose an available player from the correct squad", 409);
  const label = (userId ? "" : "AUTO · ") + player.name;
  if (ban)
    return write(
      t,
      w,
      turn === a
        ? {
            banPlayerAId: player.id,
            currentTurnSquadId: b,
            currentPhaseStep: 1,
            turnExpiresAt: after(c.banSec),
          }
        : {
            banPlayerBId: player.id,
            status: "PICK_PHASE",
            currentTurnSquadId: a,
            currentPhaseStep: 0,
            turnExpiresAt: after(c.pickSec),
          },
      "BAN · " + label,
    );
  const size = Math.min(
    5,
    ...teams(w).map((id) => pool(w).filter((p) => p.squadId === id).length),
  );
  const empty = lanes
    .slice(0, size)
    .filter((l) => !w.slots.some((s) => s.squadId === team && s.lane === l));
  const chosen = lane ?? empty[0];
  if (!empty.includes(chosen)) throw new Fault("Choose an open lane", 409);
  await t.squadWarSlot.create({
    data: {
      warId: w.id,
      squadId: team,
      userId: player.id,
      autoClass: player.autoClass,
      lane: chosen,
    },
  });
  const next = w.currentPhaseStep + 1,
    done = next === size * 2;
  return write(
    t,
    w,
    {
      status: done ? "LOCKED" : "PICK_PHASE",
      currentTurnSquadId: done ? null : teams(w)[sequence[next]],
      currentPhaseStep: next,
      turnExpiresAt: done ? null : after(c.pickSec),
    },
    "PICK · " + chosen + " · " + label,
  );
}
export async function warAction(t: Tx, u: User, body: unknown, admin = false) {
  const c = cmd.parse(body),
    member = await t.squadMember.findFirst({
      where: {
        userId: u.id,
        role: { in: ["LEADER", "OFFICER"] },
        squad: { isFrozen: false },
      },
    });
  if (!admin && !member) throw new Fault("Captain access required", 403);
  if (c.op === "challenge") {
    const a = admin ? c.from : member?.squadId,
      query = c.target.replace(/^@|^\[|\]$/g, "");
    if (!a) throw new Fault("Choose the challenging squad");
    const rival = await t.squad.findFirstOrThrow({
      where: {
        isFrozen: false,
        disbandedAt: null,
        ...(c.target.startsWith("[")
          ? { tagNormalized: query.toUpperCase() }
          : c.target.startsWith("@")
            ? { handleNormalized: query.toLowerCase() }
            : {
                OR: [
                  { handleNormalized: query.toLowerCase() },
                  { tagNormalized: query.toUpperCase() },
                ],
              }),
      },
    });
    const b = rival.id;
    if (
      a === b ||
      !(await t.squad.findFirst({
        where: { id: a, isFrozen: false, disbandedAt: null },
      }))
    )
      throw new Fault("Select two distinct squads");
    const config = await settings(t),
      size = Math.min(
        (await roster(a, t, true)).length,
        (await roster(b, t, true)).length,
      );
    if (size < config.minPlayers)
      throw new Fault(
        "Each squad needs " + config.minPlayers + " verified Solana members",
        409,
      );
    if (
      await t.squadWar.count({
        where: {
          squadAId: a,
          squadBId: b,
          status: { notIn: ["CANCELLED", "FINISHED"] },
        },
      })
    )
      throw new Fault("A challenge is already open", 409);
    const practice = (admin && !!c.practice) || size < 6;
    if (!practice && !hasPnl())
      throw new Fault(
        "Connect a P&L provider before starting a ranked war",
        503,
      );
    return t.squadWar.create({
      data: {
        slug: slug(),
        squadAId: a,
        squadBId: b,
        createdByUserId: u.id,
        timeframe: c.timeframe,
        practice,
        eventsLogJson: ["LOBBY"],
      },
    });
  }
  const w = await t.squadWar.findUniqueOrThrow({
      where: { slug: c.slug },
      include,
    }),
    a = w.squadAId,
    b = w.squadBId,
    team = member?.squadId;
  if (!admin && (!team || !teams(w).includes(team)))
    throw new Fault("Captains only", 403);
  if (["FINISHED", "CANCELLED"].includes(w.status))
    throw new Fault("War closed", 409);
  if (
    c.op === "cancel" &&
    (admin || ["LOBBY", "READY_CHECK"].includes(w.status))
  )
    return write(
      t,
      w,
      { status: "CANCELLED", turnExpiresAt: null },
      "CANCELLED",
    );
  if (admin && (c.op === "dqA" || c.op === "dqB"))
    return write(
      t,
      w,
      {
        status: "FINISHED",
        winnerSquadId: c.op === "dqA" ? b : a,
        turnExpiresAt: null,
      },
      c.op + " · DISQUALIFIED",
    );
  if (admin && c.op === "finish" && w.status === "LIVE")
    return write(t, w, { endsAt: new Date() }, "MANUAL CLOSE");
  if (!admin && w.turnExpiresAt && +w.turnExpiresAt <= Date.now())
    throw new Fault("Turn expired", 409);
  const cfg = await settings(t);
  if ((c.op === "open" || (admin && c.op === "step")) && w.status === "LOBBY") {
    if (!admin && team !== b)
      throw new Fault("The challenged squad accepts", 403);
    const rosters = [await roster(a, t, true), await roster(b, t, true)],
      min = Math.min(...rosters.map((x) => x.length));
    if (min < cfg.minPlayers || (!w.practice && min < 6))
      throw new Fault("Not enough verified players");
    return write(
      t,
      w,
      {
        status: "READY_CHECK",
        roster: asJson(rosters.flat()),
        turnExpiresAt: after(cfg.readySec),
      },
      "READY CHECK",
    );
  }
  if (
    (c.op === "ready" || (admin && c.op === "step")) &&
    w.status === "READY_CHECK"
  ) {
    const readyA = admin || w.readyA || team === a,
      readyB = admin || w.readyB || team === b;
    const bans = teams(w).every(
      (id) => pool(w).filter((x) => x.squadId === id).length >= 6,
    );
    return write(
      t,
      w,
      {
        readyA,
        readyB,
        ...(readyA && readyB
          ? {
              status: bans ? "BAN_PHASE" : "PICK_PHASE",
              currentTurnSquadId: a,
              turnExpiresAt: after(bans ? cfg.banSec : cfg.pickSec),
            }
          : {}),
      },
      "READY · " + (admin ? "ADMIN" : team === a ? "A" : "B"),
    );
  }
  if (["BAN_PHASE", "PICK_PHASE"].includes(w.status)) {
    if (admin && c.op === "step") return choose(t, w);
    if (
      team === w.currentTurnSquadId &&
      ((c.op === "ban" && w.status === "BAN_PHASE") ||
        (c.op === "pick" && w.status === "PICK_PHASE" && c.lane))
    )
      return choose(t, w, c.userId, c.lane);
  }
  throw new Fault("Invalid phase or turn", 409);
}
async function scoreWar(w: War) {
  const closing = w.status === "LIVE",
    cfg = (await policy()).config;
  const claim = await db.squadWar.updateMany({
    where: {
      ...where(w),
      OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
    },
    data: { leaseUntil: after(150), revision: { increment: 1 } },
  });
  if (!claim.count) return;
  const lock = { ...w, revision: w.revision + 1 };
  try {
    const frame = w.timeframe === "H24" ? "24h" : "7d";
    const samples = new Map<string, Metrics>();
    for (const slot of w.slots) {
      const user = await db.user.findFirstOrThrow({
        where: {
          id: slot.userId,
          status: { in: ["ACTIVE", "VIP"] },
          squadMember: { squadId: slot.squadId, squad: { isFrozen: false } },
        },
      });
      const key = closing
        ? (slot.startSnapshotJson as unknown as Metrics).wallet
        : user.primarySolanaWallet;
      if (!key) throw new Fault("Solana required for P&L wars", 409);
      if (
        !(await db.linkedWallet.findFirst({
          where: { userId: user.id, walletAddress: key, isVerified: true },
        })) ||
        (await db.blockedWallet.findUnique({ where: { walletAddress: key } }))
      )
        throw new Fault("Roster verification failed");
      let m: Metrics;
      if (w.practice) {
        const prev = await db.receipt.findFirst({
          where: {
            createdByUserId: slot.userId,
            walletAddress: key,
            isVerifiedOwner: true,
            isHidden: false,
            simulated: false,
            timeframe: { notIn: ["SOL", "MULTI"] },
          },
          orderBy: { createdAt: "desc" },
        });
        if (!prev)
          throw new Fault(
            "Practice requires a verified P&L print for each player",
          );
        m = prev.metricsJson as unknown as Metrics;
      } else m = await snapshot(key, frame, cfg, { mode: "STANDARD" }, true);
      if (
        closing &&
        m.source !== (slot.startSnapshotJson as unknown as Metrics).source
      )
        throw new Fault("Changed provider");
      samples.set(slot.id, m);
    }
    await atomic(async (t) => {
      if (!closing) {
        for (const s of w.slots)
          await t.squadWarSlot.update({
            where: { id: s.id },
            data: { startSnapshotJson: asJson(samples.get(s.id)) },
          });
        await write(
          t,
          lock,
          {
            status: "LIVE",
            leaseUntil: null,
            startedAt: new Date(),
            endsAt: new Date(Date.now() + duration(frame)),
            frozenWeights: cfg.weights,
          },
          "LIVE",
        );
        return;
      }
      let scoreA = 0,
        scoreB = 0,
        totalA = 0,
        totalB = 0;
      for (const lane of lanes) {
        const a = w.slots.find(
            (x) => x.lane === lane && x.squadId === w.squadAId,
          ),
          b = w.slots.find((x) => x.lane === lane && x.squadId === w.squadBId);
        if (!a || !b) continue;
        const metric = (x: typeof a) => {
          const end = samples.get(x.id)!,
            start = x.startSnapshotJson as unknown as Metrics;
          return { ...end, roi: end.roi - start.roi };
        };
        const d = duel(metric(a), metric(b), w.frozenWeights as number[]);
        const boost = (x: typeof a, y: typeof a) =>
          x.autoClass === "BROKE" && ["WHALE", "GOAT"].includes(y.autoClass);
        const extraA = d.scoreA > d.scoreB && boost(a, b),
          extraB = d.scoreB > d.scoreA && boost(b, a),
          x = round(d.scoreA * (extraA ? 1.15 : 1)),
          y = round(d.scoreB * (extraB ? 1.15 : 1));
        totalA += x;
        totalB += y;
        scoreA += Number(x > y);
        scoreB += Number(y > x);
        for (const s of [a, b])
          await t.squadWarSlot.update({
            where: { id: s.id },
            data: {
              endSnapshotJson: asJson(samples.get(s.id)),
              duelScore: s === a ? x : y,
              isWinner: x === y ? null : s === a ? x > y : y > x,
              giantSlayerBonus: s === a ? extraA : extraB,
            },
          });
        if (!w.practice && x !== y) {
          const usd = async (id: string) => {
            const r = await t.receipt.findFirst({
              where: {
                createdByUserId: id,
                isVerifiedOwner: true,
                simulated: false,
                balanceUsdSnapshot: { not: null },
              },
              orderBy: { createdAt: "desc" },
            });
            return r ? Number(r.balanceUsdSnapshot) : null;
          };
          const [win, lose] =
            x > y ? [a.userId, b.userId] : [b.userId, a.userId];
          await victory(
            t,
            win,
            lose,
            w.id,
            await usd(win),
            await usd(lose),
            true,
            !!(
              samples.get(a.id)?.funder &&
              samples.get(a.id)?.funder === samples.get(b.id)?.funder
            ),
          );
        }
      }
      const delta = scoreA - scoreB || round(totalA - totalB),
        winner = delta > 0 ? w.squadAId : delta < 0 ? w.squadBId : null;
      await write(
        t,
        lock,
        {
          status: "FINISHED",
          scoreA,
          scoreB,
          totalDuelScoreA: round(totalA),
          totalDuelScoreB: round(totalB),
          winnerSquadId: winner,
          leaseUntil: null,
        },
        "FINAL · " + scoreA + " : " + scoreB,
      );
      if (w.practice) return;
      for (const s of w.slots)
        await evaluateAndAward(
          t,
          s.userId,
          "WAR_HERO",
          (await t.squadWarSlot.count({
            where: {
              userId: s.userId,
              war: { status: "FINISHED", practice: false },
              endSnapshotJson: { not: Prisma.DbNull },
            },
          })) >= 3,
        );
      if (!winner) return;
      const loser = winner === w.squadAId ? w.squadBId : w.squadAId;
      await t.squad.update({
        where: { id: winner },
        data: { winsCount: { increment: 1 } },
      });
      await t.squad.update({
        where: { id: loser },
        data: { lossesCount: { increment: 1 } },
      });
      await squadPost(t, winner, 1000, "Clan war victory", "WAR_WIN", w.id);
      await contribute(
        t,
        w.slots.find((s) => s.squadId === winner)!.userId,
        "WAR",
        w.id,
        ["WARS_WON"],
      );
      await enqueue(t, winner, "WAR_WIN");
      await t.squadActivityLog.create({
        data: {
          squadId: winner,
          type: "WAR_WIN",
          payloadJson: { slug: w.slug },
        },
      });
    });
  } catch {
    await db.squadWar.updateMany({
      where: where(lock),
      data: {
        leaseUntil: after(20),
        eventsLogJson: [
          ...((w.eventsLogJson ?? []) as string[]).filter(
            (e) => !e.startsWith("Waiting for"),
          ),
          "Waiting for verified P&L snapshots · retrying",
        ],
      },
    });
  }
}
export async function advanceWar(slug: string) {
  const w = await db.squadWar.findUnique({ where: { slug }, include });
  if (!w) return;
  if (
    w.status === "LOCKED" ||
    (w.status === "LIVE" && w.endsAt && +w.endsAt <= Date.now())
  ) {
    if (!w.leaseUntil || +w.leaseUntil < Date.now()) await scoreWar(w);
  } else if (w.turnExpiresAt && +w.turnExpiresAt <= Date.now())
    await atomic(async (t) => {
      const current = await t.squadWar.findUniqueOrThrow({
        where: { slug },
        include,
      });
      if (current.revision !== w.revision) return;
      if (current.status === "READY_CHECK")
        await write(
          t,
          current,
          { status: "CANCELLED", turnExpiresAt: null },
          "READY TIMEOUT",
        );
      else if (["BAN_PHASE", "PICK_PHASE"].includes(current.status))
        await choose(t, current);
    });
}
export async function tickWars() {
  const now = new Date(),
    list = await db.squadWar.findMany({
      where: {
        OR: [
          { status: "LOCKED" },
          { status: "LIVE", endsAt: { lte: now } },
          {
            status: { in: ["READY_CHECK", "BAN_PHASE", "PICK_PHASE"] },
            turnExpiresAt: { lte: now },
          },
        ],
      },
      take: 20,
      select: { slug: true },
    });
  await Promise.allSettled(list.map((x) => advanceWar(x.slug)));
}
export async function warInfo(slug: string, u?: User) {
  const w = await db.squadWar.findUnique({ where: { slug }, include });
  if (!w) throw new Fault("War unavailable", 404);
  const live = [...(await roster(w.squadAId)), ...(await roster(w.squadBId))];
  const rosterList = w.roster
    ? pool(w)
        .filter((p) => live.some((v) => v.id === p.id))
        .map((p) => ({ ...live.find((v) => v.id === p.id)! }))
    : live;
  const removed = pool(w).filter((p) => !live.some((v) => v.id === p.id));
  const events = ((w.eventsLogJson ?? []) as string[]).filter(
    (e) => !removed.some((p) => e.includes(p.name)) && !e.includes("…"),
  );
  const captain = u
    ? await db.squadMember.findFirst({
        where: {
          userId: u.id,
          squadId: { in: teams(w) },
          role: { in: ["LEADER", "OFFICER"] },
        },
      })
    : null;
  return {
    ...w,
    now: Date.now(),
    captain: captain?.squadId ?? null,
    roster: rosterList,
    eventsLogJson: events,
    slots: w.slots
      .filter((s) => rosterList.some((p) => p.id === s.userId))
      .map((s) => ({
        id: s.id,
        lane: s.lane,
        squadId: s.squadId,
        userId: s.userId,
        autoClass: s.autoClass,
        duelScore: s.duelScore,
        isWinner: s.isWinner,
        giantSlayerBonus: s.giantSlayerBonus,
      })),
  };
}
export type WarInfo = Awaited<ReturnType<typeof warInfo>>;
