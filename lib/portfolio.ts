export type Chain = "SOL" | "ETH" | "BTC" | "TON" | "TRON" | "SUI";
export type Holding = { chain: Chain; address: string; verified: boolean };
export type AssetLine = {
  symbol: string;
  id: string;
  amount: number;
  usd: number | null;
};
export type PortfolioRow = Holding & {
  assets: AssetLine[];
  usd: number | null;
  incomplete: boolean;
};
export type Portfolio = {
  demo?: boolean;
  rows: PortfolioRow[];
  usd: number | null;
  limitedUsd?: number;
  watchUsd: number | null;
  time: string;
};
export function summarize(rows: PortfolioRow[], verified: boolean) {
  const selected = rows.filter((r) => r.verified === verified);
  if (!selected.length || selected.some((r) => r.incomplete || r.usd === null))
    return null;
  const cents = Math.round(selected.reduce((sum, r) => sum + r.usd!, 0) * 100);
  return Number.isSafeInteger(cents) ? cents / 100 : null;
}
export function publicTotal({ usd, time, limitedUsd }: Portfolio) {
  if (usd === null && limitedUsd != null)
    return { usd: limitedUsd, time, limited: true as const };
  return { usd, time };
}
export function usdCents(p: Portfolio) {
  if (p.usd === null) throw Error("Incomplete portfolio");
  return String(Math.round(p.usd * 100));
}
