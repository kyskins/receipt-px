import { PrismaClient, Prisma, Asset } from "@prisma/client";
import { randomUUID } from "node:crypto";
const g = globalThis as typeof globalThis & { prisma?: PrismaClient };
export const db = (g.prisma ??= new PrismaClient());
export type Tx = Prisma.TransactionClient;
export class Fault extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export async function atomic<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++)
    try {
      return await db.$transaction(fn, {
        isolationLevel: "Serializable",
        timeout: 10000,
      });
    } catch (e) {
      if (
        i >= 3 ||
        !(e instanceof Prisma.PrismaClientKnownRequestError) ||
        e.code !== "P2034"
      )
        throw e;
    }
}
export const asJson = (v: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(v));
export async function post(
  t: Tx,
  userId: string,
  asset: Asset,
  delta: number,
  reason: string,
  referenceType: string,
  createdById?: string,
  referenceId: string = randomUUID(),
) {
  if (asset === "SQUAD_XP") throw new Fault("Use squad ledger");
  if (!Number.isSafeInteger(delta) || !delta || !reason.trim())
    throw new Fault("Invalid ledger entry");
  const field =
    asset === "SANDBOX"
      ? "sandboxCredits"
      : asset === "XP"
        ? "xpBalance"
        : asset === "ELO"
          ? "eloRating"
          : "scanCredits";
  const ok = await t.user.updateMany({
    where: { id: userId, [field]: { gte: Math.max(0, -delta) } },
    data: { [field]: { increment: delta } },
  });
  if (!ok.count) throw new Fault("Insufficient balance");
  const balanceAfter = (
    await t.user.findUniqueOrThrow({ where: { id: userId } })
  )[field];
  return t.ledgerEntry.create({
    data: {
      userId,
      account: userId + ":" + asset,
      asset,
      amountDelta: delta,
      balanceAfter,
      reason,
      referenceType,
      referenceId,
      createdById,
    },
  });
}
