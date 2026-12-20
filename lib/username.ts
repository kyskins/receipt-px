import { db, Fault, type Tx } from "./db";
import { nameSchema, configSchema } from "./game-config";
import type { HandleEntityType } from "@prisma/client";
export async function settings(t: Tx = db) {
  return configSchema.parse(
    (await t.siteSetting.findUnique({ where: { key: "game" } }))?.valueJson ??
      {},
  );
}
export async function available(
  value: string,
  entityType: HandleEntityType = "USER",
  entityId = "",
  t: Tx = db,
) {
  if (!nameSchema.safeParse(value).success) return false;
  const v = value.trim().toLowerCase();
  return !(
    (await t.reservedUsername.findUnique({ where: { word: v } })) ||
    (await t.usernameHistory.findFirst({
      where: {
        entityType,
        entityId: { not: entityId },
        oldNormalized: v,
        releasedAt: { gt: new Date() },
      },
    })) ||
    (entityType === "USER"
      ? await t.user.findFirst({
          where: { usernameNormalized: v, id: { not: entityId } },
        })
      : await t.squad.findFirst({
          where: { handleNormalized: v, id: { not: entityId } },
        }))
  );
}
export async function rename(
  t: Tx,
  entityType: HandleEntityType,
  entityId: string,
  raw: string,
  admin = false,
  quarantine = true,
) {
  const username = nameSchema.parse(raw),
    v = username.toLowerCase(),
    where = { id: entityId };
  const u =
    entityType === "USER" ? await t.user.findUniqueOrThrow({ where }) : null;
  const old = u
    ? u.usernameNormalized
    : (await t.squad.findUniqueOrThrow({ where })).handleNormalized;
  if (u?.username === username) return u;
  if (u?.usernameChangedAt && !admin) {
    const until =
      +u.usernameChangedAt + (await settings(t)).usernameDays * 86400000;
    if (Date.now() < until)
      throw new Fault("Available " + new Date(until).toISOString(), 409);
  }
  if (!(await available(username, entityType, entityId, t)))
    throw new Fault("Handle taken, reserved or quarantined", 409);
  if (old && old !== v && quarantine)
    await t.usernameHistory.create({
      data: {
        entityType,
        entityId,
        oldNormalized: old,
        releasedAt: new Date(Date.now() + 30 * 86400000),
      },
    });
  if (u)
    return t.user.update({
      where,
      data: { username, usernameNormalized: v, usernameChangedAt: new Date() },
    });
  return t.squad.update({
    where,
    data: { handle: username, handleNormalized: v },
  });
}
