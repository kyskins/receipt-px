import { catalog } from "./catalog";
import { db, asJson } from "../lib/db";
import { defaults, features } from "../lib/model";
async function seed() {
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
