import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { env } from "../env";
import { db, Fault, atomic, type Tx } from "../db";
import { events } from "../game-config";
import { target } from "../guards";
export { target };
type Target = z.infer<typeof target>;
function key() {
  const k = env().WEBHOOK_ENCRYPTION_KEY;
  if (!k) throw new Fault("Webhook encryption is not configured", 503);
  return Buffer.from(k, "hex");
}
export function seal(value: Target, squad: string) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(squad));
  const cipher = Buffer.concat([
    c.update(JSON.stringify(target.parse(value))),
    c.final(),
  ]);
  return [iv, c.getAuthTag(), cipher]
    .map((v) => v.toString("base64url"))
    .join(".");
}
function open(value: string, squad: string) {
  if (
    !/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{1,2048}$/.test(value)
  )
    throw new Fault("Invalid encrypted webhook");
  const [iv, tag, body] = value
      .split(".")
      .map((x) => Buffer.from(x, "base64url")),
    c = createDecipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(squad));
  c.setAuthTag(tag);
  return target.parse(
    JSON.parse(Buffer.concat([c.update(body), c.final()]).toString()),
  );
}
export const hookSelect = {
  id: true,
  label: true,
  provider: true,
  targetMasked: true,
  isEnabled: true,
  lastStatus: true,
  lastError: true,
  lastSentAt: true,
  eventsJson: true,
  squadId: true,
} as const;
export async function enqueue(
  t: Tx,
  squadId: string,
  event: (typeof events)[number] | "TEST",
  id?: string,
) {
  const hooks = await t.squadWebhook.findMany({
    where: { squadId, id, isEnabled: true },
    select: { id: true, eventsJson: true },
  });
  if (id && !hooks.length) throw new Fault("Enable this integration first");
  for (const h of hooks)
    if (
      event === "TEST" ||
      (Array.isArray(h.eventsJson) && h.eventsJson.includes(event))
    )
      await t.hookQueue.create({ data: { squadId, hookId: h.id, event } });
}
async function deliver(id: string) {
  const job = await atomic(async (t) => {
    const task = await t.hookQueue.findUnique({ where: { id } });
    if (!task) return;
    if (!(await t.hookQueue.deleteMany({ where: { id } })).count) return;
    const h = await t.squadWebhook.findFirst({
      where: {
        id: task.hookId,
        isEnabled: true,
        squad: { isFrozen: false, disbandedAt: null },
      },
      include: { squad: { select: { tag: true } } },
    });
    if (!h) return;
    const sent = await t.webhookDeliveryLog.count({
      where: {
        webhook: { squadId: h.squadId },
        createdAt: { gt: new Date(Date.now() - 60000) },
        OR: [{ error: null }, { error: { not: "Rate limited" } }],
      },
    });
    const log = await t.webhookDeliveryLog.create({
      data: {
        webhookId: h.id,
        eventType: task.event,
        error: sent >= 10 ? "Rate limited" : "Pending",
      },
    });
    if (sent >= 10) {
      await t.squadWebhook.update({
        where: { id: h.id },
        data: {
          lastError: "Rate limited",
          lastStatus: 429,
          lastSentAt: new Date(),
        },
      });
      return;
    }
    return { h, log };
  });
  if (!job) return;
  const { h, log } = job;
  let statusCode: number | null = null,
    error: string | null = null;
  try {
    const v = open(h.targetEncrypted, h.squadId),
      d = v.provider === "DISCORD",
      text =
        "RECEIPT.PX · [" +
        h.squad.tag +
        "] · " +
        log.eventType.replaceAll("_", " ");
    const r = await fetch(
      d ? v.url : "https://api.telegram.org/bot" + v.botToken + "/sendMessage",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          d
            ? { content: text, allowed_mentions: { parse: [] } }
            : { chat_id: v.chatId, text },
        ),
      },
    );
    statusCode = r.status;
    error = r.ok ? null : "HTTP " + r.status;
    await r.body?.cancel();
  } catch {
    error = "Delivery failed";
  }
  await db.$transaction([
    db.webhookDeliveryLog.update({
      where: { id: log.id },
      data: { statusCode, error },
    }),
    db.squadWebhook.update({
      where: { id: h.id },
      data: {
        lastSentAt: new Date(),
        lastStatus: statusCode,
        lastError: error,
      },
    }),
  ]);
}
export async function flush() {
  const batch = await db.hookQueue.findMany({
    take: 30,
    orderBy: { createdAt: "asc" },
  });
  await Promise.allSettled(batch.map((x) => deliver(x.id)));
}
