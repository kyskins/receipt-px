import { post, type Tx } from "./db";
import { constants } from "./game-config";
export type Badge = keyof typeof constants.achievements;
export async function evaluateAndAward(
  t: Tx,
  userId: string,
  eventType: Badge,
  payload = true,
) {
  if (!payload) return;
  const a = await t.achievement.findFirst({
    where: { key: eventType, isActive: true },
  });
  if (!a) return;
  const r = await t.userAchievement.createMany({
    data: [{ userId, achievementKey: a.key }],
    skipDuplicates: true,
  });
  if (!r.count) return;
  if (
    a.xpReward &&
    !(await t.ledgerEntry.findFirst({
      where: { userId, referenceType: "ACHIEVEMENT", referenceId: a.key },
    }))
  )
    await post(
      t,
      userId,
      "XP",
      a.xpReward,
      a.title,
      "ACHIEVEMENT",
      undefined,
      a.key,
    );
  await t.notification.create({
    data: { userId, content: "ACHIEVEMENT UNLOCKED · " + a.title },
  });
}
