import "server-only";
import { db } from "../db";
import { env } from "../env";
import { rpc } from "../providers";
import { walletAddress } from "../wallet";
import { userAddresses } from "../valuation/engine";
export async function suggestLinked(id: string) {
  if (!env().HELIUS_API_KEY) return [];
  const keys = await userAddresses(id);
  const candidates = [
    ...new Set(
      await Promise.all(
        keys.slice(0, 5).map((k) => rpc.fundedBy(k).catch(() => undefined)),
      ),
    ),
  ].filter(
    (v): v is string =>
      !!v && !keys.includes(v) && walletAddress.safeParse(v).success,
  );
  const where = { walletAddress: { in: candidates } },
    select = { walletAddress: true };
  const unavailable = [
    ...(await db.blockedWallet.findMany({ where, select })),
    ...(await db.linkedWallet.findMany({ where, select })),
  ];
  return candidates.filter(
    (k) => !unavailable.some((v) => v.walletAddress === k),
  );
}
