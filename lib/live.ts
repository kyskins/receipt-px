export type Market = {
  usd: number;
  change: number | null;
  block: number | null;
  time: string;
};
export type SolSnapshot = {
  wallet: string;
  lamports: string;
  slot: number;
  time: string;
  market: Market | null;
  verified: boolean;
};
export type PortfolioPrint = {
  networks: string[];
  tokens: { label: string; pct: number }[];
  amount: number | null;
  status: string;
  time: string;
};
export type BalanceSlip = {
  portfolio?: PortfolioPrint;
  decor?: import("./ranks").Decorations;
  kind: "balance";
  slug: string;
  metricsJson: Omit<SolSnapshot, "lamports"> & { lamports: string | null };
  hideUsd: boolean;
  verdictStamp: string;
};
export type Pair = { slot: number; time: string; lamports: [string, string] };
export type Member = {
  wallet: string;
  ready: boolean;
  label: string | null;
  streak: string | null;
};
export type Sample = Pair | { cents: [string, string]; time: string };
export type Room = {
  show?: string;
  currency: "SOL" | "USD";
  code: string;
  state:
    | "WAITING"
    | "READY"
    | "COUNTDOWN"
    | "LIVE"
    | "FINISHED"
    | "EXPIRED"
    | "CANCELLED";
  side: 0 | 1 | null;
  players: [Member | null, Member | null];
  sample: Sample | null;
  startsAt: number | null;
  endsAt: number | null;
  expiresAt: number;
  now: number;
};
export const roomPattern = /^[A-F0-9]{16}$/;
export const roundLength = 30000;
export const marketMint = "So11111111111111111111111111111111111111112";
export function formatSol(lamports: string) {
  const n = BigInt(lamports);
  const fraction = String(n % 1000000000n)
    .padStart(9, "0")
    .replace(/0+$/, "")
    .padEnd(2, "0");
  return (n / 1000000000n).toLocaleString("en-US") + "." + fraction;
}
export function compare(pair: Sample) {
  const [a, b] = ("cents" in pair ? pair.cents : pair.lamports).map((x) =>
    BigInt(x),
  );
  return {
    winner: a === b ? null : a > b ? 0 : 1,
    gap:
      "cents" in pair
        ? (Number(a > b ? a - b : b - a) / 100).toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : formatSol(String(a > b ? a - b : b - a)),
    share: a + b === 0n ? 50 : Number((a * 10000n) / (a + b)) / 100,
  };
}
