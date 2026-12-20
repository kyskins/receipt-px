import { z } from "zod";
import bs58 from "bs58";
export const roles = [
  "USER",
  "SUPPORT",
  "MODERATOR",
  "ADMIN",
  "SUPER_ADMIN",
] as const;
export const frames = ["24h", "7d", "30d", "All"] as const;
export const modes = ["STANDARD", "HIGH_VOLUME", "MEME_ONLY"] as const;
export const regions = [
  "US",
  "GB",
  "JP",
  "KR",
  "BR",
  "DE",
  "FR",
  "SG",
  "KG",
  "RU",
  "UA",
  "IN",
  "CA",
  "TR",
  "ID",
  "AU",
  "AE",
  "VN",
  "NG",
  "MX",
  "PL",
  "NL",
] as const;
export type Frame = (typeof frames)[number];
export type Mode = (typeof modes)[number];
export const address = z
  .string()
  .trim()
  .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
  .refine((s) => {
    try {
      const bytes = bs58.decode(s);
      return bytes.length === 32 && bs58.encode(bytes) === s;
    } catch {
      return false;
    }
  });
export const short = (a: string) =>
  !a ? "PRIVATE" : a.length <= 12 ? a : a.slice(0, 5) + "…" + a.slice(-5);
export const fmt = (v: number, p = 2) =>
  v.toLocaleString("en-US", {
    minimumFractionDigits: p,
    maximumFractionDigits: p,
  });
export const usd = (v: number | null | undefined, sign = false) =>
  v == null
    ? "—"
    : (v < 0 ? "−" : v > 0 && sign ? "+" : "") + "$" + fmt(Math.abs(v));
export const pct = (v: number | null, sign = false) =>
  v === null ? "—" : (v > 0 && sign ? "+" : "") + fmt(v, 1) + "%";
export const round = (v: number) => Math.round(v * 100) / 100;
export const date = (v: string | Date) =>
  new Date(v).toISOString().slice(0, 16).replace("T", " ") + " UTC";
export const hash32 = (s: string) =>
  Array.from(s).reduce(
    (a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0,
    2166136261,
  );
export const options = z
  .object({
    ttl: z.int().min(1).max(1440),
    archiveTtl: z.int().min(1).max(10080),
    heliusTtl: z.int().min(1).max(1440),
    priceTtl: z.int().min(1).max(240),
    guest: z.int().min(1).max(300),
    user: z.int().min(1).max(600),
    pro: z.int().min(1).max(1000),
    god: z.number().min(0).max(10000),
    exit: z.number().min(-100).max(0),
    weights: z
      .tuple([z.number(), z.number(), z.number(), z.number()])
      .refine(
        (a) =>
          a.every((n) => n >= 0 && n <= 100) &&
          a.reduce((x, y) => x + y) === 100,
      ),
    banner: z.string().max(140),
    watermark: z.string().max(42),
    quota: z.int().min(1).max(1000000),
  })
  .strict();
export type Settings = z.infer<typeof options>;
export const defaults: Settings = {
  ttl: 15,
  archiveTtl: 60,
  heliusTtl: 15,
  priceTtl: 5,
  guest: 20,
  user: 50,
  pro: 100,
  god: 35,
  exit: -35,
  weights: [40, 20, 20, 20],
  banner: "",
  watermark: "RECEIPT.PX",
  quota: 2500,
};
export const features = [
  "receipts",
  "battles",
  "challenges",
  "exports",
  "maintenance",
] as const;
export type Policy = {
  config: Settings;
  flags: Record<string, boolean>;
  pnl: boolean;
};
export type Coin = {
  symbol: string;
  mint: string;
  roi: number;
  pnl?: number;
  dust: boolean;
  meme: boolean;
};
export type Metrics = {
  wallet: string;
  frame: Frame;
  source: string;
  time: string;
  basis: string;
  realized: number | null;
  unrealized: number | null;
  total: number | null;
  roi: number;
  win: number | null;
  wins: number | null;
  losses: number | null;
  trades: number;
  avg: number | null;
  exSol: number | null;
  fees: number | null;
  volume: number | null;
  consistency: number | null;
  drawdown: number | null;
  coins: Coin[];
  flags: string[];
  series: number[];
  sol: number | null;
  funder?: string;
};
export type Slip = {
  decor?: import("./ranks").Decorations;
  slug: string;
  verdictStamp: string;
  metricsJson: Metrics;
  hideUsd: boolean;
  excludeSol: boolean;
  hideDust: boolean;
};
export type Match = {
  arena?: string;
  names?: Record<string, string>;
  slug: string;
  title: string | null;
  status: string;
  type: string;
  mode: Mode;
  timeframe: Frame;
  walletA: string;
  walletB: string | null;
  scoreA: number | null;
  scoreB: number | null;
  winnerWallet: string | null;
  flagsJson: string[];
  startSnapshotA: Metrics | null;
  startSnapshotB: Metrics | null;
  endSnapshotA: Metrics | null;
  endSnapshotB: Metrics | null;
  startsAt: string;
  endsAt: string;
  isFeatured: boolean;
};
export type Ranked = {
  handle?: string | null;
  wallet: string;
  name: string;
  country: string | null;
  roi: number;
  consistency: number | null;
  trades: number;
  wins: number;
  xp: number;
  elo: number;
  bot: boolean;
};
export type Home = {
  pnl: boolean;
  stats: number[];
  featured: Match | null;
  leaders: Ranked[];
  recent: Match[];
};
export type Filter = { excludeSol?: boolean; hideDust?: boolean; mode?: Mode };
export function stamp(m: Metrics, c = defaults) {
  if (m.flags.some((f) => /flagged|scam/i.test(f)) && m.roi < 0)
    return "RUG MAGNET";
  if (m.roi <= c.exit) return "EXIT LIQUIDITY";
  if (
    m.roi >= c.god &&
    (m.win ?? 0) >= 60 &&
    (m.drawdown ?? 100) < 20 &&
    m.trades >= 10
  )
    return "GODMODE";
  if ((m.drawdown ?? 0) > 26) return "DEGEN";
  return m.roi >= 12 && (m.win ?? 0) > 50 ? "DIAMOND" : "SURVIVOR";
}
export const clamp = (n: number) => Math.min(100, Math.max(0, n));
export function bars(m: Metrics, mode: Mode) {
  return [
    clamp(50 + m.roi),
    m.win,
    m.consistency,
    mode === "HIGH_VOLUME"
      ? m.volume == null
        ? null
        : clamp(m.volume / 1000)
      : clamp(m.trades),
  ];
}
export function duel(
  a: Metrics,
  b: Metrics,
  weights: number[] = defaults.weights,
  mode: Mode = "STANDARD",
) {
  const x = bars(a, mode),
    y = bars(b, mode),
    w = weights.map((n, i) => (x[i] == null || y[i] == null ? 0 : n)),
    sum = w.reduce((x, y) => x + y, 0);
  if (!sum) throw Error("No comparable metrics");
  const score = (v: typeof x) =>
    round(v.reduce<number>((n, t, i) => n + (t ?? 0) * w[i], 0) / sum);
  const scoreA = score(x),
    scoreB = score(y);
  return {
    scoreA,
    scoreB,
    winnerWallet:
      scoreA === scoreB ? null : scoreA > scoreB ? a.wallet : b.wallet,
    flagsJson: [
      ...new Set([
        ...a.flags,
        ...b.flags,
        ...(Math.min(a.trades, b.trades) < 5 ? ["Fewer than 5 trades"] : []),
        ...(a.funder && a.funder === b.funder ? ["Shared funding source"] : []),
        ...(sum < 100 ? ["Missing metrics excluded for both wallets"] : []),
      ]),
    ],
  };
}
export function lab(
  slippage: number,
  priority: number,
  trades: number,
  dex: number,
  fifo: boolean,
) {
  // Two lots: 100 tokens at $1, then 100 at $1.60. Sell 120 at $1.90.
  const cost = fifo ? 100 + 20 * 1.6 : 120 * 1.3,
    proceeds = 120 * 1.9,
    gross = (proceeds - cost) * trades;
  const fees = (priority + (proceeds * (slippage + dex)) / 100) * trades;
  return {
    gross,
    fees,
    net: gross - fees,
    cost,
    roi: ((gross - fees) / (cost * trades)) * 100,
  };
}
