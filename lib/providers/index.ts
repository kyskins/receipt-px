import "server-only";
import { z } from "zod";
import { db, Fault, asJson } from "../db";
import { env } from "../env";
import {
  type Frame,
  type Metrics,
  type Filter,
  type Settings,
  round,
  clamp,
} from "../model";
const native = "So11111111111111111111111111111111111111111",
  wsol = "So11111111111111111111111111111111111111112";
import { address } from "../model";
import { readSol } from "./chain";
import { type Market, marketMint } from "../live";
export const hasPnl = () =>
  !!(env().SOLANA_TRACKER_API_KEY || env().BIRDEYE_API_KEY);
export const usage = (key: string) =>
  db.usage.upsert({
    where: { key },
    create: { key, count: 1 },
    update: { count: { increment: 1 } },
  });
export const monthKey = (provider: string) =>
  provider + ":" + new Date().toISOString().slice(0, 7);
async function read<T>(
  url: string,
  headers: Record<string, string>,
  shape: z.ZodType<T>,
  provider: string,
  quota = 1000000,
): Promise<T> {
  if ((await usage(monthKey(provider))).count > quota)
    throw new Fault("Monthly provider limit reached", 429);
  const r = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  }).catch(() => null);
  const record = async (detail: string) =>
    db.eventLog
      .create({ data: { kind: "PROVIDER_" + provider, detail } })
      .catch(() => undefined);
  if (!r?.ok) await record(r ? "HTTP " + r.status : "Network error");
  if (!r?.ok)
    throw new Fault(provider + " unavailable", r?.status === 429 ? 429 : 502);
  const value = shape.safeParse(await r.json().catch(() => null));
  await record(value.success ? "OK" : "Invalid response");
  if (!value.success)
    throw new Fault("Unexpected " + provider + " response", 502);
  return value.data;
}
const inflight = new Map<string, Promise<unknown>>();
async function cache<T>(
  walletAddress: string,
  timeframe: string,
  provider: string,
  ttl: number,
  load: () => Promise<T>,
  fresh = false,
): Promise<T> {
  const where = {
    walletAddress_timeframe_provider: { walletAddress, timeframe, provider },
  };
  const row = await db.walletSnapshotCache.findUnique({ where });
  if (!fresh && row && row.expiresAt > new Date()) {
    await usage("hits");
    return row.dataJson as T;
  }
  const key = JSON.stringify(where);
  if (inflight.has(key)) return inflight.get(key) as Promise<T>;
  if (inflight.size >= 128) throw new Fault("Provider busy", 429);
  const task = (async () => {
    await usage("misses");
    const value = await load();
    const values = {
      dataJson: asJson(value),
      fetchedAt: new Date(),
      expiresAt: new Date(Date.now() + ttl * 60000),
    };
    await db.walletSnapshotCache.upsert({
      where,
      create: { walletAddress, timeframe, provider, ...values },
      update: values,
    });
    return value;
  })();
  inflight.set(key, task);
  try {
    return await task;
  } finally {
    inflight.delete(key);
  }
}
export interface PnlProvider {
  snapshot(
    wallet: string,
    frame: Frame,
    c: Settings,
    f: Filter,
  ): Promise<Metrics>;
}
export interface PriceProvider {
  prices(
    mints: string[],
    c: Settings,
  ): Promise<Record<string, { usd: number; sol: number }>>;
}
export interface RpcHistoryProvider {
  balances(a: string, c: Settings): Promise<unknown>;
  balanceAt(a: string, time: number): Promise<unknown>;
  history(a: string): Promise<unknown>;
  transfers(a: string): Promise<unknown>;
  fundedBy(a: string): Promise<string | undefined>;
  identity(a: string): Promise<unknown>;
}
const n = z.number(),
  counts = z.object({ trades: n }),
  pnl = z.object({ realized: n, unrealized: n, total: n });
const coin = z.object({
  token: z.string(),
  meta: z.object({ symbol: z.string().nullish() }).nullish(),
  pnl: z.object({ total: n }),
  roi: n,
});
const history = z.object({
  summary: z.object({
    deltas: z.object({ realized: n, total: n }),
    days: z.object({ positive: n, negative: n }),
    winRate: n.nullish(),
  }),
  days: z.array(
    z.object({
      activity: z.object({
        counts: z.object({ buys: n, sells: n }),
        volume: z.object({ costUsd: n }),
      }),
      cumulative: z.object({ pnl }),
    }),
  ),
});
export const tracker = {
  get<T>(path: string, schema: z.ZodType<T>, c: Settings) {
    return read(
      "https://data.solanatracker.io" + path,
      { "x-api-key": env().SOLANA_TRACKER_API_KEY! },
      schema,
      "Tracker",
      c.quota,
    );
  },
  holdings(wallet: string, c: Settings) {
    return cache(wallet, "holdings", "Tracker", c.ttl, () =>
      this.get(
        "/v2/wallet/" + wallet,
        z.object({
          netWorth: z.object({ usd: n }),
          topHoldings: z.array(
            z.object({
              mint: z.string(),
              amount: n,
              native: z.boolean().optional(),
            }),
          ),
        }),
        c,
      ),
    );
  },
  risk(mint: string, c: Settings) {
    return cache(mint, "risk", "Tracker", c.archiveTtl, () =>
      this.get(
        "/tokens/" + mint,
        z.object({ risk: z.object({ score: n.min(0).max(10) }) }),
        c,
      ),
    );
  },
  async snapshot(
    wallet: string,
    frame: Frame,
    c: Settings,
    f: Filter,
  ): Promise<Metrics> {
    const path = "/v2/pnl/wallets/" + wallet;
    const m = empty(wallet, frame, "Solana Tracker");
    if (f.mode === "MEME_ONLY" || f.hideDust || f.excludeSol)
      throw new Fault(
        "This feed cannot verify the selected filter. Clear it to continue.",
        422,
      );
    if (frame === "All") {
      const { summary: s, analysis: a } = await this.get(
        path + "?pnlMode=strict&currency=usd",
        z.object({
          summary: z.object({ pnl, counts, roi: n, invested: n }),
          analysis: z.object({
            winRate: n.nullish(),
            tokens: z.object({ winning: n, losing: n }),
          }),
        }),
        c,
      );
      Object.assign(m, {
        ...s.pnl,
        roi: s.roi,
        trades: s.counts.trades,
        win: a.winRate ?? null,
        wins: a.tokens.winning,
        losses: a.tokens.losing,
        basis: "Strict · win rate by token",
        volume: s.invested,
      });
      const positions = await this.get(
        path + "/positions?sort=roi&direction=desc&pnlMode=strict",
        z.object({ positions: z.array(coin) }),
        c,
      ).catch(() => null);
      if (positions) {
        m.coins = positions.positions.map((p) => ({
          mint: p.token,
          symbol: p.meta?.symbol?.slice(0, 12) || "Token",
          roi: p.roi,
          pnl: p.pnl.total,
          meme: false,
          dust: false,
        }));
        const sol = m.coins.find((r) => r.mint === native);
        if (sol?.pnl != null) m.exSol = round(s.pnl.total - sol.pnl);
        if (m.coins[0]) {
          const risk = await this.risk(m.coins[0].mint, c).catch(() => null);
          if (risk && risk.risk.score >= 7)
            m.flags.push("Flagged position · risk " + risk.risk.score + "/10");
        }
      }
    } else {
      const h = await this.get(
        path + "/history?period=" + (frame === "24h" ? "1d" : frame),
        history,
        c,
      );
      const vol = h.days.reduce((a, d) => a + d.activity.volume.costUsd, 0),
        trades = h.days.reduce(
          (a, d) => a + d.activity.counts.buys + d.activity.counts.sells,
          0,
        );
      if (!vol) throw new Fault("No measurable cost basis in this period", 422);
      const v = h.summary.deltas;
      Object.assign(m, {
        realized: v.realized,
        total: v.total,
        unrealized: round(v.total - v.realized),
        volume: vol,
        roi: round((100 * v.total) / vol),
        trades,
        win: h.summary.winRate ?? null,
        wins: h.summary.days.positive,
        losses: h.summary.days.negative,
        basis: "PnL / buy cost · win rate by day",
        series: h.days.map((d) => d.cumulative.pnl.total),
      });
    }
    return finish(m);
  },
};
function empty(wallet: string, frame: Frame, source: string): Metrics {
  return {
    wallet,
    frame,
    source,
    time: new Date().toISOString(),
    basis: "WAC",
    trades: 0,
    roi: 0,
    realized: null,
    unrealized: null,
    total: null,
    win: null,
    wins: null,
    losses: null,
    avg: null,
    fees: null,
    volume: null,
    exSol: null,
    drawdown: null,
    consistency: null,
    coins: [],
    flags: [],
    series: [],
    sol: null,
  };
}
function finish(m: Metrics) {
  if (m.trades && m.total != null) m.avg = round(m.total / m.trades);
  if (m.volume != null) m.fees = round(m.volume * 0.0025 + m.trades * 0.006);
  if (m.series.length > 1 && m.volume) {
    let peak = m.series[0],
      dd = 0;
    for (const v of m.series) {
      peak = Math.max(v, peak);
      dd = Math.max(dd, peak - v);
    }
    m.drawdown = round((dd / m.volume) * 100);
    m.consistency = clamp(100 - m.drawdown);
  }
  return m;
}
export class BirdeyePnlProvider implements PnlProvider {
  async snapshot(wallet: string, frame: Frame, _c: Settings, f: Filter) {
    if (f.excludeSol || f.hideDust || f.mode === "MEME_ONLY")
      throw new Fault("Unsupported filter for this source", 422);
    const {
      data: { summary: s },
    } = await read(
      "https://public-api.birdeye.so/wallet/v2/pnl/summary?wallet=" +
        wallet +
        "&duration=" +
        frame.toLowerCase() +
        "&position_scope=duration_only&pnl_method=wac",
      { "X-API-KEY": env().BIRDEYE_API_KEY!, "x-chain": "solana" },
      z.object({
        data: z.object({
          summary: z.object({
            counts: z.object({
              total_trade: n,
              total_win: n,
              total_loss: n,
              win_rate: n.nullish(),
            }),
            cashflow_usd: z.object({ total_invested: n.positive() }),
            pnl: z.object({
              realized_profit_usd: n,
              unrealized_usd: n,
              total_usd: n,
            }),
          }),
        }),
      }),
      "Birdeye",
    );
    const a = s.counts;
    return finish({
      ...empty(wallet, frame, "Birdeye"),
      volume: s.cashflow_usd.total_invested,
      total: s.pnl.total_usd,
      realized: s.pnl.realized_profit_usd,
      unrealized: s.pnl.unrealized_usd,
      roi: round((s.pnl.total_usd / s.cashflow_usd.total_invested) * 100),
      win: a.win_rate ?? null,
      wins: a.total_win,
      losses: a.total_loss,
      trades: a.total_trade,
    });
  }
}
const helius = <T>(wallet: string, path: string, s: z.ZodType<T>) => {
  address.parse(wallet);
  const load = () =>
    read(
      "https://api.helius.xyz/v1/wallet/" + wallet + "/" + path,
      { "X-Api-Key": env().HELIUS_API_KEY! },
      s,
      "Helius",
    );
  const key = path.split("?")[0];
  // Funding and balance endpoints with their own cache are already coalesced.
  if (key === "funded-by" || key === "balances") return load();
  return cache(wallet, key, "Helius", key === "balance-at" ? 0.1 : 0.5, load);
};
const balSchema = z.object({
  balances: z.array(z.object({ mint: z.string(), balance: n })),
  totalUsdValue: n.nullish(),
});
export const rpc = {
  balances: (a: string, c: Settings) =>
    cache(a, "balances", "Helius", c.heliusTtl, () =>
      helius(a, "balances?limit=100&showNative=true", balSchema),
    ),
  balanceAt: (a: string, time: number) =>
    helius(
      a,
      "balance-at?mint=" + native + "&time=" + Math.floor(time / 1000),
      z.object({ balance: z.coerce.number() }),
    ),
  history: (a: string) =>
    helius(
      a,
      "history?limit=100",
      z.object({ data: z.array(z.record(z.string(), z.unknown())) }),
    ),
  transfers: (a: string) =>
    helius(
      a,
      "transfers?limit=100",
      z.object({ data: z.array(z.record(z.string(), z.unknown())) }),
    ),
  fundedBy: async (a: string) =>
    cache(a, "source", "Helius", 1440, async () =>
      helius(a, "funded-by", z.object({ funder: z.string() })),
    )
      .then((v) => v.funder)
      .catch(() => undefined),
  identity: (a: string) =>
    helius(a, "identity", z.object({ name: z.string().nullish() })).catch(
      () => null,
    ),
} satisfies RpcHistoryProvider;
async function jupiter(ids: string[]) {
  z.array(address).min(1).max(100).parse(ids);
  const key = env().JUPITER_API_KEY;
  const step = key ? 1000 : 2100,
    bucket = "jup:" + Math.floor(Date.now() / step) + ":" + step;
  if (
    (
      await db.rateLimit.upsert({
        where: { key: bucket },
        create: {
          key: bucket,
          hits: 1,
          expiresAt: new Date(Date.now() + step),
        },
        update: { hits: { increment: 1 } },
      })
    ).hits > 1
  )
    throw new Fault("Price request limit", 429);
  return read(
    "https://api.jup.ag/price/v3?ids=" + ids.join(","),
    key ? { "x-api-key": key } : {},
    z.record(
      z.string(),
      z.object({
        usdPrice: n.positive(),
        blockId: n.nullish(),
        priceChange24h: n.nullish(),
      }),
    ),
    "Jupiter",
  );
}
export function market() {
  return cache<Market>(marketMint, "spot", "Jupiter V3", 0.5, async () => {
    const v = (await jupiter([marketMint]))[marketMint];
    if (!v) throw new Fault("SOL price unavailable", 502);
    return {
      usd: v.usdPrice,
      change: v.priceChange24h ?? null,
      block: v.blockId ?? null,
      time: new Date().toISOString(),
    };
  });
}
export const prices: PriceProvider = {
  async prices(mints, c) {
    z.array(address).min(1).max(100).parse(mints);
    const ids = [...new Set([wsol, ...mints])].slice(0, 50);
    if (ids.length === 1)
      return { [wsol]: { usd: (await market()).usd, sol: 1 } };
    return cache(ids.join(","), "prices", "Jupiter", c.priceTtl, async () => {
      const p = await jupiter(ids);
      if (!p[wsol]) throw new Fault("SOL price unavailable", 502);
      return Object.fromEntries(
        Object.entries(p).map(([k, v]) => [
          k,
          { usd: v.usdPrice, sol: v.usdPrice / p[wsol].usdPrice },
        ]),
      );
    });
  },
};
export async function snapshot(
  wallet: string,
  frame: Frame,
  c: Settings,
  f: Filter = {},
  fresh = false,
) {
  address.parse(wallet);
  if (!hasPnl())
    throw new Fault(
      "Historical P&L is not connected. Print a live SOL receipt instead.",
      503,
    );
  const source = env().SOLANA_TRACKER_API_KEY ? "Tracker" : "Birdeye";
  const provider: PnlProvider =
    source === "Tracker" ? tracker : new BirdeyePnlProvider();
  const key = [
    frame,
    f.excludeSol ? "ex" : "",
    f.hideDust ? "clean" : "",
    f.mode === "MEME_ONLY" ? "meme" : "",
  ].join(":");
  const m = await cache(
    wallet,
    key,
    source,
    frame === "All" ? c.archiveTtl : c.ttl,
    () => provider.snapshot(wallet, frame, c, f),
    fresh,
  );
  const rules = await db.tokenModeration.findMany({
    where: { mintAddress: { in: m.coins.map((x) => x.mint) } },
  });
  const flags = rules
    .filter((r) => r.status === "FLAGGED")
    .map((r) => "Flagged · " + r.symbol);
  const result = {
    ...m,
    flags: [...m.flags, ...flags],
    coins: m.coins.filter(
      (x) =>
        !rules.some((r) => r.mintAddress === x.mint && r.status === "HIDDEN"),
    ),
  };
  if (env().HELIUS_API_KEY && f.mode) {
    result.funder = await rpc.fundedBy(wallet);
    result.sol = await rpc
      .balanceAt(wallet, Date.now())
      .then((v) => v.balance)
      .catch(() => null);
  }
  return result;
}
export async function balance(wallet: string) {
  address.parse(wallet);
  const amount = await cache(wallet, "native", "Solana RPC", 0.25, () =>
    readSol([wallet]),
  ).catch(() => null);
  return { sol: amount ? Number(amount.lamports[0]) / 1e9 : null };
}
