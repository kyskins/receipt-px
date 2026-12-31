import { z } from "zod";
import type { ChainConfig } from "@prisma/client";
import type { RawAsset } from "../types";
import { readApi } from "./http";

// These read-only endpoints are never used to validate signatures or authorize logins.
const endpoints = new Map(
  Object.entries({
    ethereum: "https://ethereum-rpc.publicnode.com",
    arbitrum: "https://arbitrum-one-rpc.publicnode.com",
    base: "https://base-rpc.publicnode.com",
    optimism: "https://optimism-rpc.publicnode.com",
    polygon: "https://polygon-bor-rpc.publicnode.com",
    bsc: "https://bsc-rpc.publicnode.com",
    avalanche: "https://avalanche-c-chain-rpc.publicnode.com",
  }),
);
export function publicBalanceRpc(chain: string) {
  return process.env.EVM_PUBLIC_BALANCE_RPC === "true"
    ? endpoints.get(chain)
    : undefined;
}

export type Stable = Pick<RawAsset, "contractOrMint" | "symbol" | "decimals">;
const reply = z.array(
  z.object({
    jsonrpc: z.literal("2.0"),
    id: z.number().int().nonnegative(),
    result: z.string().regex(/^0x[0-9a-fA-F]{1,64}$/),
    error: z.never().optional(),
  }),
);

export async function balanceBatch(
  url: string,
  chain: Pick<ChainConfig, "chainIdNumeric" | "nativeSymbol">,
  address: string,
  stables: readonly Stable[],
  request = readApi,
): Promise<RawAsset[]> {
  const account = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
  const data = "0x70a08231" + account.parse(address).slice(2).padStart(64, "0");
  const calls = [
    { method: "eth_chainId", params: [] },
    { method: "eth_getBalance", params: [address, "latest"] },
    ...stables.map((s) => ({
      method: "eth_call",
      params: [{ to: account.parse(s.contractOrMint), data }, "latest"],
    })),
  ].map((call, id) => ({ jsonrpc: "2.0", id, ...call }));
  const rows = reply
    .parse(await request(url, {}, calls))
    .sort((a, b) => a.id - b.id);
  if (
    rows.length !== calls.length ||
    rows.some((r, i) => r.id !== i || (i >= 2 && r.result.length !== 66)) ||
    !chain.chainIdNumeric ||
    BigInt(rows[0].result) !== BigInt(chain.chainIdNumeric)
  )
    throw Error("Invalid balance batch");
  return [
    {
      contractOrMint: "NATIVE",
      assetStandard: "NATIVE",
      symbol: chain.nativeSymbol,
      decimals: 18,
      balanceRaw: BigInt(rows[1].result).toString(),
    },
    ...stables
      .map(({ contractOrMint, symbol, decimals }, i) => ({
        contractOrMint,
        symbol,
        decimals,
        assetStandard: "ERC20" as const,
        balanceRaw: BigInt(rows[i + 2].result).toString(),
      }))
      .filter((a) => a.balanceRaw !== "0"),
    // A bounded contract list cannot prove that other ERC-20 balances are absent.
    {
      contractOrMint: "PARTIAL",
      assetStandard: "NATIVE",
      symbol: chain.nativeSymbol,
      decimals: 0,
      balanceRaw: "0",
      excludeReason: "INDEXER_OFFLINE",
    },
  ];
}
