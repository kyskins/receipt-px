import { seedChains } from "./networks";
import { catalog } from "./catalog";
import { db, asJson } from "../lib/db";
import { defaults, features } from "../lib/model";
async function seed() {
  await seedChains();
  if (process.env.SEED_MULTICHAIN_DEMO === "true")
    await (await import("./chain-fixtures")).demoProfiles();
  await db.bandEmote.createMany({
    data: "BAND FIRE SKULL CLOWN GOAT CROWN POPCORN DIAMOND ICE BROKE SWORDS ROCKET"
      .split(" ")
      .map((key) => ({ key, label: key })),
    skipDuplicates: true,
  });
  if (!(await db.siteSetting.findUnique({ where: { key: "catalog.v3" } }))) {
    await catalog();
    await db.siteSetting.upsert({
      where: { key: "catalog.v3" },
      create: { key: "catalog.v3", valueJson: true },
      update: {},
    });
  }
  await db.siteSetting.upsert({
    where: { key: "policy" },
    create: { key: "policy", valueJson: asJson(defaults) },
    update: {},
  });
  for (const key of features)
    await db.featureFlag.upsert({
      where: { key },
      create: { key, description: key, enabled: key !== "maintenance" },
      update: {},
    });
}
seed().finally(() => db.$disconnect());
