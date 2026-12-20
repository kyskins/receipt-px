import { db, asJson } from "../lib/db";
import { newDefaults, rankDefaults, constants } from "../lib/game-config";
export async function catalog() {
  await db.siteSetting.upsert({
    where: { key: "game" },
    update: {},
    create: { key: "game", valueJson: asJson(newDefaults) },
  });
  await db.reservedUsername.createMany({
    data: "admin root support mod moderator staff api app login receipt battle battles war wars squad squads hall leaderboard lab docs settings profile wallet solana phantom goat official u s r null undefined"
      .split(" ")
      .map((word) => ({ word, reason: "System" })),
    skipDuplicates: true,
  });
  await db.receiptRankTier.createMany({
    data: rankDefaults,
    skipDuplicates: true,
  });
  await db.achievement.createMany({
    data: Object.entries(constants.achievements).map(([key, title], i) => ({
      key,
      title,
      description: [
        "Print with a verified wallet",
        "Hold more than $0 and less than $50",
        "Defeat a rival with 5× your balance",
        "Stay in a squad for 30 days",
        "Print a verified GOAT",
        "Link two wallets",
        "Win three matches in a row",
        "Win ten matches in a row",
        "Enter the Hall of Shame",
        "Finish three squad wars",
        "Get 25 reactions on a receipt",
      ][i],
      iconKey: key,
      rarity:
        i === 4 || i === 7
          ? "LEGENDARY"
          : i % 3 === 0
            ? "COMMON"
            : i % 3 === 1
              ? "RARE"
              : "EPIC",
    })),
    skipDuplicates: true,
  });
  await db.squadContractTemplate.createMany({
    data: constants.templates.map(
      ([key, title, metric, targetCount, xpReward]) => ({
        key,
        title,
        metric,
        targetCount,
        xpReward,
        description: metric.replaceAll("_", " "),
        rewardFrameKey: key === "SERIOUS" ? "SEASON_GOLD" : null,
      }),
    ),
    skipDuplicates: true,
  });
}
