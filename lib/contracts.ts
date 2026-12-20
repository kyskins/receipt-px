import type { ContractMetric } from "@prisma/client";
import { db, type Tx, atomic, Fault } from "./db";
import { week } from "./game-config";
import { enqueue } from "./webhooks/sender";
import { evaluateAndAward } from "./achievements";
export async function squadPost(
  t: Tx,
  squadId: string,
  delta: number,
  reason: string,
  referenceType: string,
  referenceId: string,
  createdById?: string,
) {
  if (!Number.isSafeInteger(delta) || !delta) throw new Fault("Invalid XP");
  const s = await t.squad.update({
    where: { id: squadId, totalXp: { gte: Math.max(-delta, 0) } },
    data: { totalXp: { increment: delta } },
  });
  await t.squad.update({
    where: { id: squadId },
    data: { level: 1 + Math.floor(s.totalXp / 1000) },
  });
  return t.ledgerEntry.create({
    data: {
      squadId,
      account: "squad:" + squadId,
      asset: "SQUAD_XP",
      amountDelta: delta,
      balanceAfter: s.totalXp,
      reason,
      referenceType,
      referenceId,
      createdById,
    },
  });
}
export async function ensureWeek(t: Tx, squadId: string) {
  const weekKey = week(),
    expiresAt = new Date();
  expiresAt.setUTCHours(0, 0, 0, 0);
  expiresAt.setUTCDate(
    expiresAt.getUTCDate() + 8 - (expiresAt.getUTCDay() || 7),
  );
  await t.squadContract.updateMany({
    where: { squadId, status: "ACTIVE", expiresAt: { lte: new Date() } },
    data: { status: "EXPIRED" },
  });
  const templates = await t.squadContractTemplate.findMany({
    where: { isActive: true },
  });
  if (templates.length)
    await t.squadContract.createMany({
      data: templates.map((x) => ({
        squadId,
        weekKey,
        expiresAt,
        templateId: x.id,
        targetCount: x.targetCount,
      })),
      skipDuplicates: true,
    });
}
export async function weekly() {
  const all = await db.squad.findMany({
    take: 200,
    where: {
      disbandedAt: null,
      isFrozen: false,
      contracts: { none: { weekKey: week() } },
    },
    select: { id: true },
  });
  for (const s of all) await atomic((t) => ensureWeek(t, s.id));
  return { count: all.length, week: week() };
}
export async function contribute(
  t: Tx,
  userId: string,
  sourceType: "RECEIPT" | "WAR" | "BATTLE",
  sourceId: string,
  metrics: ContractMetric[],
) {
  const m = await t.squadMember.findUnique({
    where: { userId },
    include: { squad: true },
  });
  if (!m || m.squad.isFrozen) return;
  const { squadId } = m;
  await evaluateAndAward(
    t,
    userId,
    "LOYAL_CLAN",
    Date.now() - +m.joinedAt >= 30 * 86400000,
  );
  if (sourceType === "RECEIPT") {
    const ok = await t.user.updateMany({
      where: {
        id: userId,
        OR: [
          { lastSquadPrintAt: null },
          { lastSquadPrintAt: { lte: new Date(Date.now() - 21600000) } },
        ],
      },
      data: { lastSquadPrintAt: new Date() },
    });
    if (!ok.count)
      metrics = metrics.filter((metric) => metric !== "VERIFIED_RECEIPTS");
    if (ok.count) {
      await squadPost(t, squadId, 20, "Verified print", "RECEIPT", sourceId);
      await t.squadMember.update({
        where: { userId },
        data: { contributedXp: { increment: 20 } },
      });
    }
  }
  await ensureWeek(t, squadId);
  const contracts = await t.squadContract.findMany({
    where: {
      squadId,
      status: "ACTIVE",
      weekKey: week(),
      template: { metric: { in: metrics }, isActive: true },
    },
    include: { template: true },
  });
  for (const c of contracts) {
    if (
      !(
        await t.squadContractContribution.createMany({
          data: [{ userId, contractId: c.id, sourceType, sourceId }],
          skipDuplicates: true,
        })
      ).count
    )
      continue;
    const updated = await t.squadContract.update({
      where: { id: c.id, status: "ACTIVE" },
      data: { currentCount: { increment: 1 } },
    });
    if (updated.currentCount < c.targetCount) continue;
    await t.squadContract.update({
      where: { id: c.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
    if (c.template.xpReward)
      await squadPost(
        t,
        squadId,
        c.template.xpReward,
        c.template.title,
        "CONTRACT_DONE",
        c.id,
      );
    const key = c.template.rewardFrameKey;
    if (key)
      await t.squad.updateMany({
        where: { id: squadId, NOT: { unlockedFrames: { has: key } } },
        data: { unlockedFrames: { push: key } },
      });
    await t.squadActivityLog.create({
      data: {
        squadId,
        actorUserId: userId,
        type: "CONTRACT_DONE",
        payloadJson: { title: c.template.title },
      },
    });
    await enqueue(t, squadId, "CONTRACT_DONE");
  }
}
