import "server-only";
import { z } from "zod";
import { verifiedWallets } from "../wallets";
import { db } from "../db";
import { env } from "../env";
import { summarize, type PortfolioRow } from "../portfolio";
import { normalizeAddress } from "../chains/address";
import { evaluate, valuations } from "../valuation/multichain";
async function get(url: string, init: RequestInit) {
  const res = await fetch(url, {
    ...init,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Error("Jupiter unavailable");
  return res.json();
}
export async function jupiter() {
  const key = env().JUPITER_API_KEY;
  if (!key) throw Error("Jupiter unavailable");
  const items = z
    .array(
      z.object({
        id: z.string(),
        symbol: z.string(),
        usdPrice: z.number().nullish(),
        liquidity: z.number().nullish(),
        isVerified: z.boolean().optional(),
        audit: z
          .object({
            isSus: z.boolean().optional(),
            mintAuthorityDisabled: z.boolean().optional(),
            freezeAuthorityDisabled: z.boolean().optional(),
          })
          .nullish(),
        stats24h: z
          .object({
            buyVolume: z.number().nullish(),
            sellVolume: z.number().nullish(),
          })
          .nullish(),
      }),
    )
    .min(1)
    .parse(
      await get("https://api.jup.ag/tokens/v2/tag?query=verified", {
        headers: { "x-api-key": key },
      }),
    );
  return new Map(items.map((item) => [item.id, item]));
}
export async function loadPortfolio(userId: string, watch = false) {
  const list = watch
    ? await db.portfolioAddress.findMany({ where: { userId, verified: false } })
    : [];
  const wallets = await verifiedWallets(db, userId);
  const [valuation] = await valuations([userId]);
  const rows: PortfolioRow[] = [];
  for (const [address, verified, chain] of [
    ...wallets.map(
      (w) =>
        [
          w.walletAddress,
          true,
          (
            {
              EVM: "ETH",
              BITCOIN: "BTC",
              SOLANA: "SOL",
              TON: "TON",
              TRON: "TRON",
              SUI: "SUI",
            } as const
          )[w.chainFamily],
        ] as const,
    ),
    ...list.map(
      (a) =>
        [
          a.address,
          false,
          z.enum(["BTC", "SOL", "ETH"]).parse(a.chain),
        ] as const,
    ),
  ]) {
    const family =
      chain === "BTC" ? "BITCOIN" : chain === "ETH" ? "EVM" : "SOLANA";
    const v = verified
      ? valuation
      : await evaluate([normalizeAddress(family, address)]);
    const entries = v.assets.filter((t) => t.address === address);
    const assets = entries.map(({ item, chainId }) => ({
      id: chainId + "/" + item.contractOrMint,
      symbol: item.symbol,
      amount: Number(item.balanceRaw) / 10 ** item.decimals,
      usd: Number(item.usd),
    }));
    rows.push({
      address,
      verified,
      chain,
      assets,
      incomplete: !v.complete,
      usd:
        entries.length || v.complete
          ? assets.reduce((n, v) => n + v.usd, 0)
          : null,
    });
  }
  return {
    rows,
    demo: valuation.demo,
    usd: summarize(rows, true),
    ...(valuation.limitedCoverage ? { limitedUsd: valuation.totalUsd } : {}),
    watchUsd: summarize(rows, false),
    time: valuation.at,
  };
}
export async function matchUSD(host: string, rival: string) {
  const [a, b] = await valuations([host, rival], 0, true);
  const cents: [string, string] = [a.cents, b.cents];
  return { cents, time: new Date().toISOString() };
}
