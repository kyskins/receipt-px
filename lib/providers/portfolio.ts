import "server-only";
import { z } from "zod";
import { db, Fault } from "../db";
import { env } from "../env";
import { verifiedWallets } from "../wallets";
import { readSol } from "./chain";
import {
  summarize,
  usdCents,
  type Portfolio,
  type Holding,
  type PortfolioRow,
} from "../portfolio";

// Only contracts with a known denomination can contribute to the score.
const tokens = [
  ["USDT", 6, "0xdac17f958d2ee523a2206206994597c13d831ec7"],
  ["USDC", 6, "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"],
  ["DAI", 18, "0x6b175474e89094c44da98b954eedeac495271d0f"],
  ["WETH", 18, "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2"],
  ["WBTC", 8, "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599"],
  ["LINK", 18, "0x514910771af9ca656af840dff83e8264ecf986ca"],
  ["UNI", 18, "0x1f9840a85d5af5bf1d1762f925bdaddc4201f984"],
  ["AAVE", 18, "0x7fc66500c84a76ad7e9c93437bfc5ac33e2ddae9"],
  ["LDO", 18, "0x5a98fcbea516cf06857215779fd812ca3bef1b32"],
  ["SHIB", 18, "0x95ad61b0a150d79219dcf64e1e6cc01f0b64c4ce"],
  ["PEPE", 18, "0x6982508145454ce325ddbe47a25d4ec3d2311933"],
] as const;
const stableMints = new Map([
  ["Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "USDT"],
  ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "USDC"],
  ["So11111111111111111111111111111111111111112", "SOL"],
]);
type Token = { symbol: string; id: string; amount: number };
async function get(url: string, options: RequestInit = {}): Promise<unknown> {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(5500),
    redirect: "error",
    cache: "no-store",
  });
  if (!res.ok) throw Error("Provider unavailable");
  return res.json();
}
const stats = z.object({
  funded_txo_sum: z.int().nonnegative(),
  spent_txo_sum: z.int().nonnegative(),
});
async function btc(address: string): Promise<Token[]> {
  const { chain_stats: v } = z
    .object({ chain_stats: stats })
    .parse(await get("https://mempool.space/api/address/" + address));
  const amount = (v.funded_txo_sum - v.spent_txo_sum) / 1e8;
  if (amount < 0) throw Error("Invalid BTC balance");
  return [{ symbol: "BTC", id: "BTC", amount }];
}
async function ethBlock() {
  const result = z.object({ result: z.string().regex(/^0x[0-9a-f]+$/i) }).parse(
    await get("https://ethereum-rpc.publicnode.com", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_blockNumber",
        params: [],
      }),
    }),
  );
  return result.result;
}
async function eth(address: string, block: string): Promise<Token[]> {
  const calls = [
    { method: "eth_getBalance", params: [address, block] },
    ...tokens.map(([, , to]) => ({
      method: "eth_call",
      params: [
        { to, data: "0x70a08231" + address.slice(2).padStart(64, "0") },
        block,
      ],
    })),
  ];
  const result = z
    .array(
      z.object({ id: z.int(), result: z.string().regex(/^0x[\da-f]{1,64}$/i) }),
    )
    .parse(
      await get("https://ethereum-rpc.publicnode.com", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          calls.map((c, id) => ({ ...c, id, jsonrpc: "2.0" })),
        ),
      }),
    );
  const byId = new Map(result.map((v) => [v.id, BigInt(v.result)]));
  return calls
    .map((_, i) => {
      const [symbol, decimals, id] = i
        ? tokens[i - 1]
        : (["ETH", 18, "ETH"] as const);
      const amount = Number(byId.get(i)) / 10 ** decimals;
      if (!Number.isFinite(amount)) throw Error("Incomplete RPC batch");
      return { symbol, id, amount };
    })
    .filter((v, i) => !i || v.amount > 0);
}
const pageSchema = z.object({
  balances: z.array(
    z.object({
      mint: z.string(),
      balance: z.number().nonnegative(),
      symbol: z.string().nullish(),
    }),
  ),
  pagination: z.object({ hasMore: z.boolean() }),
});
export async function spl(address: string): Promise<Token[]> {
  const key = env().HELIUS_API_KEY;
  if (!key) throw Error("Helius unavailable");
  const balances = new Map<string, Token>();
  for (let page = 1; page <= 5; page++) {
    const v = pageSchema.parse(
      await get(
        "https://api.helius.xyz/v1/wallet/" +
          address +
          "/balances?limit=100&showNative=true&showZeroBalance=false&page=" +
          page,
        { headers: { "X-Api-Key": key } },
      ),
    );
    for (const a of v.balances) {
      if (
        a.mint === "So11111111111111111111111111111111111111111" ||
        !a.balance
      )
        continue;
      balances.set(a.mint, {
        id: a.mint,
        symbol: a.symbol?.slice(0, 20) || "SPL",
        amount: a.balance,
      });
    }
    if (!v.pagination.hasMore) return [...balances.values()];
  }
  throw Error("Incomplete SPL balances");
}
async function quotes() {
  const rates = z
    .object({ data: z.object({ rates: z.record(z.string(), z.string()) }) })
    .parse(await get("https://api.coinbase.com/v2/exchange-rates?currency=USD"))
    .data.rates;
  return new Map(Object.entries(rates).map(([k, v]) => [k, 1 / Number(v)]));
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
const cache = new Map<string, { until: number; value: Promise<unknown> }>();
function cached<T>(
  key: string,
  fn: () => Promise<T>,
  fresh = false,
): Promise<T> {
  const hit = cache.get(key);
  if (!fresh && hit && hit.until > Date.now()) return hit.value as Promise<T>;
  const value = fn();
  if (!fresh) {
    if (cache.size >= 512) cache.delete(cache.keys().next().value!);
    cache.set(key, { until: Date.now() + 30000, value });
    value.catch(() => {
      if (cache.get(key)?.value === value) cache.delete(key);
    });
  }
  return value;
}
async function accounts(userId: string, watch: boolean): Promise<Holding[]> {
  const [solana, ethereum, extra] = await Promise.all([
    verifiedWallets(db, userId),
    db.ethereumWallet.findMany({ where: { userId } }),
    db.portfolioAddress.findMany({
      where: { userId, ...(!watch && { verified: true }) },
    }),
  ]);
  const rows: Holding[] = [
    ...solana.map((a) => ({
      address: a.walletAddress,
      chain: "SOL" as const,
      verified: true,
    })),
    ...ethereum.map((a) => ({
      address: a.address,
      chain: "ETH" as const,
      verified: true,
    })),
    ...extra.map(({ chain, address, verified }) => ({
      chain: z.enum(["SOL", "ETH", "BTC"]).parse(chain),
      address,
      verified,
    })),
  ];
  return [
    ...new Map(rows.reverse().map((r) => [r.chain + r.address, r])).values(),
  ].reverse();
}
async function snapshot(
  list: Holding[],
  fresh: boolean,
): Promise<PortfolioRow[]> {
  const sol = list.filter((x) => x.chain === "SOL").map((x) => x.address);
  const time = Date.now();
  const pending = Promise.all([
    cached("rates", quotes, fresh).catch(() => null),
    sol.length ? cached("splRates", jupiter).catch(() => null) : null,
    sol.length ? readSol(sol).catch(() => null) : null,
  ]);
  const block =
    fresh && list.some((r) => r.chain === "ETH") ? await ethBlock() : "latest";
  const amounts: (Token[] | null)[] = [];
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const i = next++,
        { chain, address } = list[i];
      const load =
        chain === "ETH"
          ? (address: string) => eth(address, block)
          : chain === "SOL"
            ? spl
            : btc;
      amounts[i] =
        Date.now() - time > 11000
          ? null
          : await cached(chain + address, () => load(address), fresh).catch(
              () => null,
            );
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, list.length) }, worker));
  const [prices, mints, native] = await pending;
  return list.map((r, i) => {
    const isSol = r.chain === "SOL";
    let incomplete = !amounts[i] || !prices || (isSol && (!native || !mints));
    const entries = amounts[i]?.slice() ?? [];
    if (isSol && native)
      entries.unshift({
        id: "SOL",
        symbol: "SOL",
        amount: Number(native.lamports[sol.indexOf(r.address)]) / 1e9,
      });
    const assets = entries.map(({ id, symbol, amount }) => {
      const token = isSol && id !== "SOL",
        mint = token ? mints?.get(id) : undefined;
      const ticker = token
        ? stableMints.get(id)
        : symbol === "WETH"
          ? "ETH"
          : symbol;
      const rate = ticker ? prices?.get(ticker) : mint?.usdPrice;
      const usd =
        rate && rate > 0 && Number.isFinite(amount * rate)
          ? amount * rate
          : null;
      if (usd === null && ticker) incomplete = true;
      return { symbol: mint?.symbol ?? symbol, id, amount, usd };
    });
    const usd = incomplete
      ? null
      : assets.reduce((n, v) => n + (v.usd ?? 0), 0);
    return { ...r, assets, usd, incomplete };
  });
}
function portfolio(rows: PortfolioRow[]): Portfolio {
  return {
    rows,
    usd: summarize(rows, true),
    watchUsd: summarize(rows, false),
    time: new Date().toISOString(),
  };
}
export async function loadPortfolio(userId: string, watch = false) {
  const rows = await accounts(userId, watch);
  return portfolio(await snapshot(rows, false));
}
export async function matchUSD(host: string, rival: string) {
  const [a, b] = await Promise.all([
    accounts(host, false),
    accounts(rival, false),
  ]);
  if (!a.length || !b.length) throw new Fault("Missing portfolio", 409);
  const rows = await snapshot([...a, ...b], true);
  const cents: [string, string] = [
    usdCents(portfolio(rows.slice(0, a.length))),
    usdCents(portfolio(rows.slice(a.length))),
  ];
  return { cents, time: new Date().toISOString() };
}
