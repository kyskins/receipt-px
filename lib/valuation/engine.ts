import "server-only";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { db, asJson, Fault, atomic } from "../db";
import { env } from "../env";
import { verifiedWallets } from "../wallets";
import { readSol } from "../providers/chain";
import { spl, jupiter } from "../providers/portfolio";
import { eligibility, SOL, USDT, USDC } from "./filter";
import type { Flow } from "../stakes/roi";
const tasks = new Map<string, Promise<unknown>>();
async function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (tasks.has(key)) return tasks.get(key) as Promise<T>;
  if (tasks.size >= 120) throw new Fault("Valuation busy", 429);
  const job = fn();
  tasks.set(key, job);
  try {
    return await job;
  } finally {
    tasks.delete(key);
  }
}
let catalog: Awaited<ReturnType<typeof jupiter>> | undefined,
  until = 0;
async function tokens() {
  if (catalog && Date.now() < until) return catalog;
  return once("catalog", async () => {
    const v = await jupiter();
    catalog = v;
    until = Date.now() + 60000;
    return v;
  });
}
async function quote(mints: string[]) {
  const rates = new Map<string, number>(),
    key = env().JUPITER_API_KEY;
  if (!key) throw new Fault("Price feed unavailable", 503);
  const ids = [...new Set([SOL, USDT, ...mints])].sort();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids
      .slice(i, i + 50)
      .map((m) => new PublicKey(m).toBase58())
      .join(",");
    const data = await once("prices:" + batch, async () => {
      const r = await fetch("https://api.jup.ag/price/v3?ids=" + batch, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: { "x-api-key": key },
      });
      if (!r.ok) throw new Fault("Jupiter unavailable", 502);
      return z
        .record(
          z.string(),
          z.object({ usdPrice: z.number().positive() }).nullish(),
        )
        .parse(await r.json());
    });
    for (const [id, v] of Object.entries(data))
      if (v) rates.set(id, v.usdPrice);
  }
  return rates;
}
type Bal = { id: string; amount: number; symbol: string };
async function balances(a: string, fresh: boolean) {
  const walletAddress = new PublicKey(a).toBase58();
  return once("wallet:" + walletAddress + fresh, async () => {
    const hit = await db.walletValuationCache.findUnique({
      where: { walletAddress },
    });
    if (!fresh && hit && hit.expiresAt > new Date())
      return hit.data as unknown as Bal[];
    const items = await spl(walletAddress);
    const data = {
      data: asJson(items),
      expiresAt: new Date(Date.now() + 60000),
      fetchedAt: new Date(),
    };
    await db.walletValuationCache.upsert({
      where: { walletAddress },
      create: { walletAddress, ...data },
      update: data,
    });
    return items;
  });
}
export async function userAddresses(userId: string) {
  return (await verifiedWallets(db, userId)).map((k) => k.walletAddress).sort();
}
export async function valuations(users: string[], min = 25000, fresh = false) {
  const groups = await Promise.all(users.map(userAddresses));
  if (groups.some((a) => !a.length))
    throw new Fault("Missing verified wallet", 409);
  const keys = [...new Set(groups.flat())];
  if (keys.length !== groups.flat().length)
    throw new Fault("Self match not allowed", 409);
  const rows = new Map<string, Bal[]>();
  let next = 0;
  async function worker() {
    while (next < keys.length) {
      const a = keys[next++];
      rows.set(a, [...(await balances(a, fresh))]);
    }
  }
  const [native, list] = await Promise.all([
    readSol(keys),
    tokens(),
    Promise.all(Array.from({ length: Math.min(keys.length, 5) }, worker)),
  ]);
  keys.forEach((k, i) =>
    rows.get(k)!.unshift({
      id: SOL,
      symbol: "SOL",
      amount: Number(native.lamports[i]) / 1e9,
    }),
  );
  const all = [...rows.values()].flat();
  const rates = await quote(
    all.filter((t) => !eligibility(t.id, list.get(t.id), min)).map((t) => t.id),
  );
  if (!rates.has(SOL) || (!rates.has(USDT) && fresh))
    throw new Fault("Missing reference quote", 502);
  const usdtUsd = rates.get(USDT) ?? 1;
  const result = groups.map((addresses) => {
    const excludedTokens: { mint: string; reason: string }[] = [],
      assets: Record<string, number> = {};
    let totalUsd = 0;
    for (const a of addresses)
      for (const token of rows.get(a)!) {
        const { id, amount } = token;
        const reason = eligibility(id, list.get(id), min),
          price = rates.get(id) ?? (id === USDT ? usdtUsd : undefined);
        if (reason || !price) {
          if (!reason && (fresh || id === USDC))
            throw new Fault("Incomplete price data", 502);
          excludedTokens.push({ mint: id, reason: reason ?? "UNPRICED" });
          continue;
        }
        totalUsd += amount * price;
        assets[id] = (assets[id] ?? 0) + amount * price;
      }
    if (!Number.isFinite(totalUsd) || totalUsd >= 1e17)
      throw new Fault("Invalid balance", 502);
    return {
      addresses,
      totalUsd,
      totalVerifiedUsdt: totalUsd / usdtUsd,
      usdtUsd,
      estimated: !rates.has(USDT),
      excludedTokens,
      assets,
      slot: native.slot,
      at: native.time,
    };
  });
  if (!fresh)
    await Promise.all(
      result.map((v, i) =>
        atomic(async (t) => {
          const id = users[i],
            current = (await verifiedWallets(t, id))
              .map((k) => k.walletAddress)
              .sort();
          if (current.join() !== v.addresses.join())
            throw new Fault("Wallet set changed", 409);
          await t.user.update({
            where: { id },
            data: {
              cachedBalanceUsdt: v.estimated ? null : v.totalVerifiedUsdt,
              cachedBalanceAt: new Date(v.at),
            },
          });
        }),
      ),
    );
  return result;
}
const base = z.object({
  fromUserAccount: z.string().nullable(),
  toUserAccount: z.string().nullable(),
});
const history = z.array(
  z.object({
    signature: z.string(),
    timestamp: z.number(),
    type: z.string(),
    transactionError: z.unknown(),
    nativeTransfers: z.array(base.extend({ amount: z.number().nonnegative() })),
    tokenTransfers: z.array(
      base.extend({ mint: z.string(), tokenAmount: z.number().nonnegative() }),
    ),
  }),
);
export async function cashflows(
  keys: string[],
  start: number,
  end: number,
  min: number,
) {
  const apiKey = env().HELIUS_API_KEY;
  if (!apiKey) throw Error("No transfer feed");
  const seen = new Set<string>(),
    moves: { timestampMs: number; mint: string; delta: number }[] = [];
  const list = await tokens();
  for (const k of keys) {
    const url =
      "https://api.helius.xyz/v0/addresses/" +
      new PublicKey(k).toBase58() +
      "/transactions?limit=100&api-key=" +
      encodeURIComponent(apiKey);
    const r = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw Error("Transfer feed unavailable");
    const rows = history.parse(await r.json());
    if (rows.length === 100 && rows[99].timestamp * 1000 >= start)
      throw Error("Incomplete history");
    for (const tx of rows) {
      const timestampMs = tx.timestamp * 1000;
      if (
        seen.has(tx.signature) ||
        timestampMs <= start ||
        timestampMs > end ||
        tx.transactionError
      )
        continue;
      seen.add(tx.signature);
      const legs = [
        ...tx.nativeTransfers.map((t) => ({
          ...t,
          mint: SOL,
          tokenAmount: t.amount / 1e9,
        })),
        ...tx.tokenTransfers,
      ];
      for (const t of legs) {
        const delta =
          t.tokenAmount *
          (Number(keys.includes(t.toUserAccount ?? "")) -
            Number(keys.includes(t.fromUserAccount ?? "")));
        if (!delta || eligibility(t.mint, list.get(t.mint), min)) continue;
        if (tx.type !== "TRANSFER" && tx.type !== "SWAP")
          throw Error("Ambiguous transaction");
        if (tx.type === "SWAP") continue;
        moves.push({ timestampMs, mint: t.mint, delta });
      }
    }
  }
  if (!moves.length) return [];
  const rates = await quote(moves.map((t) => t.mint));
  return moves.map((t): Flow => {
    const price = rates.get(t.mint);
    if (!price) throw Error("Unknown price");
    return { timestampMs: t.timestampMs, usdDelta: price * t.delta };
  });
}
