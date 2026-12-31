import { Prisma } from "@prisma/client";
import type { RawAsset } from "../chains/types";
const Decimal = Prisma.Decimal.clone({ precision: 100 });
export type Policy = {
  chainId: string;
  family: string;
  min: number;
  stables: Map<string, { symbol: string; decimals: number }>;
  moderation: Map<string, string>;
};
export function score(
  asset: RawAsset,
  p: Policy,
  rates: Record<string, string>,
) {
  const id = asset.contractOrMint,
    stable = p.stables.get(id),
    moderation = p.moderation.get(id);
  const native =
    id === "NATIVE" && ["NATIVE", "BTC_UTXO"].includes(asset.assetStandard);
  const a = { ...asset };
  if (stable && a.excludeReason === "UNKNOWN_METADATA") {
    a.decimals = stable.decimals;
    delete a.excludeReason;
  }
  if (stable) a.symbol = stable.symbol;
  const price = new Decimal(
    (stable || native ? rates[a.symbol] : undefined) ??
      (stable?.symbol === "USDT" ? "1" : a.priceUsd) ??
      0,
  );
  let reason = a.excludeReason;
  if (a.risk || moderation === "HIDDEN" || moderation === "FLAGGED")
    reason = "SCAM_FLAG";
  if (!reason && !native) {
    if (
      stable
        ? stable.decimals !== a.decimals
        : /^(USDT|USDC|DAI)$/i.test(a.symbol)
    )
      reason = "UNVERIFIED_CONTRACT";
    else if (!stable) {
      if (!a.trusted && moderation !== "VERIFIED")
        reason = "UNVERIFIED_CONTRACT";
      else if (
        !Number.isFinite(a.liquidityUsd) ||
        (a.liquidityUsd ?? 0) < p.min
      )
        reason = "LOW_LIQUIDITY";
      else if (!Number.isFinite(a.volume24h) || !(a.volume24h! > 0))
        reason = "NO_VOLUME";
    }
  }
  if (
    !/^-?\d{1,78}$/.test(a.balanceRaw) ||
    !Number.isInteger(a.decimals) ||
    a.decimals < 0 ||
    a.decimals > 255 ||
    (!reason && BigInt(a.balanceRaw) < 0)
  )
    throw Error("Invalid units");
  if (!price.isFinite() || price.lt(0) || price.gte("1e14"))
    throw Error("Invalid price");
  if (!reason && !price.gt(0) && BigInt(a.balanceRaw) !== 0n)
    reason = "UNPRICED";
  const usd = reason
    ? new Decimal(0)
    : new Decimal(a.balanceRaw)
        .div(new Decimal(10).pow(a.decimals))
        .times(price);
  if (usd.gte("1e15")) throw Error("Invalid valuation");
  const usdt = usd.div(rates.USDT ?? 1);
  if (!usdt.isFinite() || usdt.lt(0) || usdt.gte("1e15"))
    throw Error("Invalid valuation");
  return {
    ...a,
    priceUsd: price.toFixed(10),
    usd: usd.toString(),
    usdt: usdt.toString(),
    excludeReason: reason,
    isVerifiedCounted: !reason,
  };
}
export type Evaluated = ReturnType<typeof score>;
export type Row = {
  chainId: string;
  address: string;
  family: string;
  items: Evaluated[];
  partial: boolean;
  at: string;
};
export function summarize(rows: Row[], errors: string[]) {
  const seen = new Set<string>(),
    byChain: Record<string, number> = {},
    byFamily: Record<string, number> = {},
    byToken = new Map<string, number>();
  const assets: { chainId: string; address: string; item: Evaluated }[] = [],
    excludedAssets: typeof assets = [];
  let total = new Decimal(0),
    usd = new Decimal(0);
  for (const r of rows) {
    if (r.partial) errors.push(r.chainId);
    byChain[r.chainId] ??= 0;
    byFamily[r.family] ??= 0;
    for (const item of r.items) {
      const key = [r.family, r.chainId, r.address, item.contractOrMint].join(
        "/",
      );
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = { chainId: r.chainId, address: r.address, item };
      if (!item.isVerifiedCounted) {
        excludedAssets.push(entry);
        continue;
      }
      assets.push(entry);
      total = total.plus(item.usdt);
      usd = usd.plus(item.usd);
      byChain[r.chainId] += Number(item.usdt);
      byFamily[r.family] += Number(item.usdt);
      byToken.set(
        item.symbol,
        (byToken.get(item.symbol) ?? 0) + Number(item.usdt),
      );
    }
  }
  if (total.gte("1e15")) throw Error("Balance overflow");
  const shares = (entries: [string, number][]) =>
    entries
      .filter((x) => x[1] > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([label, v]) => ({
        label,
        pct: Number(((100 * v) / total.toNumber()).toFixed(2)),
      }));
  return {
    byChain,
    byFamily,
    assets,
    excludedAssets,
    totalVerifiedUsdt: total.toDecimalPlaces(6).toNumber(),
    totalUsd: usd.toDecimalPlaces(6).toNumber(),
    cents: total.times(100).toFixed(0),
    networks: Object.keys(byChain),
    tokens: shares([...byToken]).slice(0, 6),
    shares: shares(Object.entries(byChain)),
    partialErrors: [...new Set(errors)],
    hasPartialData: !!errors.length,
  };
}
export class SingleFlight {
  private tasks = new Map<string, Promise<unknown>>();
  async run<T>(k: string, load: () => Promise<T>) {
    const hit = this.tasks.get(k);
    if (hit) return hit as Promise<T>;
    if (this.tasks.size >= 120) throw Error("Busy");
    const task = load();
    this.tasks.set(k, task);
    try {
      return await task;
    } finally {
      this.tasks.delete(k);
    }
  }
}
