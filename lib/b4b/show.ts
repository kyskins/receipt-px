import { asJson, type Tx } from "../db";
import { publicName } from "../game-config";
import { scoreView, type Scores } from "./engine";
import { type Metrics } from "../model";
import { z } from "zod";
import { rulesSchema } from "../stakes/settings";
import { db } from "../db";
export async function rules(t: Tx = db) {
  return rulesSchema.parse(
    (await t.siteSetting.findUnique({ where: { key: "arena" } }))?.valueJson ??
      {},
  );
}
const stats = z.object({
  stack: z.number().nullable(),
  top: z.number().nullable(),
  accuracy: z.number().nullable(),
  trades: z.number(),
  exSol: z.number().nullable(),
});
export function readStats(raw: unknown, hide: boolean) {
  return scoreView(z.array(stats).parse(raw), hide);
}
export const sideFor = (o: string | null) =>
  o === "CreatorWins"
    ? "A"
    : o === "OpponentWins"
      ? "B"
      : o === "Draw"
        ? "Draw"
        : null;
export async function createShow(
  t: Tx,
  ids: string[],
  stacks: (number | null)[],
  opt: {
    slug: string;
    stakeId?: string;
    roomCode?: string;
    result?: string | null;
    startsAt?: Date;
    privateRoom?: boolean;
  },
) {
  const people = await Promise.all(
    ids.map((id) =>
      t.user.findUniqueOrThrow({
        where: { id },
        select: {
          username: true,
          showBalancePublic: true,
          squadMember: { select: { squad: { select: { tag: true } } } },
        },
      }),
    ),
  );
  const hidden = !!opt.privateRoom || people.some((p) => !p.showBalancePublic);
  const scores: Scores[] = await Promise.all(
    ids.map(async (id, i) => {
      const r = await t.receipt.findFirst({
        where: {
          createdByUserId: id,
          isVerifiedOwner: true,
          isHidden: false,
          removedAt: null,
          simulated: false,
          hideUsd: false,
          timeframe: { in: ["24h", "7d", "30d", "All"] },
        },
        orderBy: { createdAt: "desc" },
        select: { metricsJson: true },
      });
      const m = r?.metricsJson as unknown as Metrics | undefined;
      const profits =
        m?.coins
          ?.map((c) => c.pnl)
          .filter((x): x is number => typeof x === "number") ?? [];
      return {
        stack: stacks[i] ?? null,
        top: profits.length ? Math.max(...profits) : null,
        accuracy: m?.win ?? null,
        trades: m?.trades ?? 0,
        exSol: m?.exSol ?? null,
      };
    }),
  );
  return t.bandBattle.create({
    data: {
      slug: opt.slug,
      roomCode: opt.roomCode,
      stakeId: opt.stakeId,
      startsAt: opt.startsAt ?? new Date(Date.now() + 10000),
      result: opt.result,
      labelA: opt.privateRoom ? "Player A" : publicName(people[0]),
      labelB: opt.privateRoom ? "Player B" : publicName(people[1]),
      hideUsd: hidden,
      metrics: asJson(scoreView(scores, hidden)),
    },
  });
}
