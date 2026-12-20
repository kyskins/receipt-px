import bs58 from "bs58";
import {
  hash32,
  round,
  type Frame,
  type Filter,
  type Metrics,
} from "../lib/model";
export function demoAddress(id: number) {
  let n = hash32("RECEIPT.PX · public demo address " + id);
  return bs58.encode(
    Uint8Array.from({ length: 32 }, () => {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      return n >>> 24;
    }),
  );
}
export const sampleA = demoAddress(1),
  sampleB = demoAddress(2);
export function mock(
  wallet: string,
  frame: Frame,
  at = new Date(),
  filter: Filter = {},
): Metrics {
  const k = hash32(wallet + frame),
    t = Math.floor(+at / 900000);
  const rand = (i: number) =>
    (hash32(wallet + frame + "-" + i + "-" + (i * i + 37)) % 10000) / 10000;
  const coins = [
    "JUP",
    "BONK",
    "SOL",
    "WIF",
    "PYTH",
    "POPCAT",
    "RAY",
    "MEW",
    "JTO",
    "DUST",
  ]
    .map((symbol, i) => {
      const roi = round(
        rand(10 + i) * 99 - 37 + 4 * Math.sin(t * 0.085 + i + k),
      );
      return {
        symbol,
        mint: demoAddress(i + 100),
        roi,
        pnl: round(roi * (i === 9 ? 0.004 : 6 + rand(20 + i) * 38)),
        meme: [1, 3, 5, 7].includes(i),
        dust: i === 9,
      };
    })
    .filter(
      (c) =>
        (!filter.excludeSol || c.symbol !== "SOL") &&
        (!filter.hideDust || !c.dust) &&
        (filter.mode !== "MEME_ONLY" || c.meme),
    )
    .sort((a, b) => b.roi - a.roi);
  const trades = Math.max(
    1,
    Math.floor(
      ((k % 17 === 0
        ? 3
        : 18 +
          rand(1) * { "24h": 60, "7d": 180, "30d": 500, All: 950 }[frame]) *
        coins.length) /
        10,
    ),
  );
  const total = round(coins.reduce((a, c) => a + c.pnl, 0)),
    realized = round(total * (0.56 + rand(2) * 0.57)),
    volume = round(6000 + rand(3) * 90000),
    roi = round((total / (volume * 0.35)) * 100);
  const wins = Math.round(
      trades *
        Math.min(0.96, Math.max(0.06, 0.48 + rand(4) * 0.23 + roi / 390)),
    ),
    drawdown = round(4 + rand(5) * 28);
  const series = Array.from({ length: 32 }, (_, i) =>
    i === 31
      ? total
      : round(
          (total * i) / 31 +
            (rand(i + 50) - 0.5) * Math.max(100, Math.abs(total) * 0.35),
        ),
  );
  return {
    wallet,
    frame,
    time: at.toISOString(),
    source: "DEMO DATA",
    basis: "WAC · simulated",
    total,
    realized,
    unrealized: round(total - realized),
    roi,
    win: round((wins / trades) * 100),
    wins,
    losses: trades - wins,
    trades,
    avg: round(total / trades),
    exSol: round(total - (coins.find((c) => c.symbol === "SOL")?.pnl ?? 0)),
    fees: round(volume * 0.0025 + trades * 0.006),
    volume,
    consistency: round(100 - drawdown * 1.8),
    drawdown,
    coins,
    series,
    flags: k % 7 === 0 ? ["Flagged position"] : [],
    sol: round(rand(7) * 82),
  };
}
