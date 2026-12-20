// Offline maintenance. Stop application workers and back up the database first.
// This command never sends a webhook or prints an endpoint or encryption key.
import { PrismaClient } from "@prisma/client";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
function readKey(name) {
  const k = process.env[name];
  if (!k || !/^[0-9a-f]{64}$/i.test(k)) throw Error("Missing key");
  return Buffer.from(k, "hex");
}
function decrypt(data, key, aad) {
  const parts = data.split(".").map((s) => Buffer.from(s, "base64url"));
  if (parts.length !== 3 || parts[0].length !== 12 || parts[1].length !== 16)
    throw Error("Invalid payload");
  const d = createDecipheriv("aes-256-gcm", key, parts[0]);
  d.setAAD(aad);
  d.setAuthTag(parts[1]);
  return Buffer.concat([d.update(parts[2]), d.final()]);
}
export function rekey(row, oldKey, newKey) {
  const aad = Buffer.from(row.squadId);
  const data = decrypt(row.targetEncrypted, oldKey, aad);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", newKey, iv);
  c.setAAD(aad);
  const cipher = Buffer.concat([c.update(data), c.final()]);
  const next = [iv, c.getAuthTag(), cipher]
    .map((b) => b.toString("base64url"))
    .join(".");
  if (!decrypt(next, newKey, aad).equals(data))
    throw Error("Verification failed");
  return next;
}
async function run() {
  const db = new PrismaClient();
  try {
    const source = readKey("WEBHOOK_ENCRYPTION_KEY"),
      dest = readKey("NEXT_WEBHOOK_KEY");
    if (source.equals(dest)) throw Error("Keys must differ");
    const apply = process.argv[2] === "--apply";
    const total = await db.$transaction(
      async (t) => {
        let last = "",
          count = 0;
        for (;;) {
          const rows = await t.squadWebhook.findMany({
            where: { id: { gt: last }, targetEncrypted: { not: "" } },
            select: { id: true, squadId: true, targetEncrypted: true },
            orderBy: { id: "asc" },
            take: 100,
          });
          if (!rows.length) return count;
          for (const row of rows) {
            const targetEncrypted = rekey(row, source, dest);
            if (apply)
              await t.squadWebhook.update({
                where: { id: row.id, targetEncrypted: row.targetEncrypted },
                data: { targetEncrypted },
              });
            last = row.id;
            count++;
          }
        }
      },
      { isolationLevel: "Serializable", timeout: 120000 },
    );
    console.log(
      apply ? "Re-encrypted" : "Dry run verified",
      total,
      "destinations",
    );
  } catch {
    console.error(
      "Webhook rotation failed. Check credentials, database status and ciphertext before retrying.",
    );
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
if (import.meta.main) await run();
