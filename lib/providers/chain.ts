import "server-only";
import { z } from "zod";
import { Fault } from "../db";
import { env } from "../env";
import { address } from "../model";
const result = z.object({
  result: z.object({
    context: z.object({ slot: z.int().positive() }),
    value: z.array(
      z.object({ lamports: z.string().regex(/^\d{1,20}$/) }).nullable(),
    ),
  }),
});
const pending = new Map<string, ReturnType<typeof loadSol>>();
export async function readSol(wallets: string[], minContextSlot?: number) {
  const keys = z.array(address).min(1).max(100).parse(wallets);
  const key = JSON.stringify([keys, minContextSlot]);
  const hit = pending.get(key);
  if (hit) return hit;
  if (pending.size >= 96) throw new Fault("RPC busy", 429);
  const task = loadSol(keys, minContextSlot);
  pending.set(key, task);
  try {
    return await task;
  } finally {
    pending.delete(key);
  }
}
async function loadSol(wallets: string[], minContextSlot?: number) {
  const { HELIUS_API_KEY, SOLANA_RPC_URL } = env();
  const endpoint =
    SOLANA_RPC_URL ??
    (HELIUS_API_KEY
      ? "https://mainnet.helius-rpc.com/?api-key=" +
        encodeURIComponent(HELIUS_API_KEY)
      : "https://api.mainnet-beta.solana.com");
  const keys = z.array(address).min(1).max(100).parse(wallets);
  const body = {
    jsonrpc: "2.0",
    id: 1,
    method: "getMultipleAccounts",
    params: [
      keys,
      {
        commitment: "confirmed",
        encoding: "base64",
        dataSlice: { offset: 0, length: 0 },
        minContextSlot,
      },
    ],
  };
  const r = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!r?.ok)
    throw new Fault(
      "Solana RPC unavailable. Retry in a moment.",
      r?.status === 429 ? 429 : 502,
    );
  // JSON numbers above 2^53 cannot be rounded when deciding a close match.
  const bodyText = await r.text();
  const parsed = result.safeParse(
    JSON.parse(bodyText.replace(/("lamports"\s*:\s*)(\d+)/g, '$1"$2"')),
  );
  if (!parsed.success || parsed.data.result.value.length !== keys.length)
    throw new Fault("Incomplete Solana response", 502);
  const { context, value } = parsed.data.result;
  if (minContextSlot && context.slot < minContextSlot)
    throw new Fault("RPC returned a stale slot", 502);
  return {
    slot: context.slot,
    time: new Date().toISOString(),
    lamports: value.map((x) => x?.lamports ?? "0"),
  };
}
