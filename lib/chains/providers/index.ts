import { balanceBatch, publicBalanceRpc } from "./evm-balance";
import { z } from "zod";
import { AbiCoder } from "ethers";
export { MockMultiChainProvider } from "./mock";
import { Prisma, type ChainConfig } from "@prisma/client";
import { readApi, rpc, rpcUrl } from "./http";
import { normalizeAddress } from "../address";
import type {
  ChainAssetProvider,
  Family,
  PriceFeedAdapter,
  RawAsset,
} from "../types";
import { readSol } from "../../providers/chain";
import { SOL, USDT, USDC } from "../../valuation/filter";
const raw = z
  .union([z.bigint(), z.number().int().safe(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,78}$/));
const decimals = z.coerce.number().int().min(0).max(255);
const symbol = z
  .string()
  .transform((x) => x.replace(/[^\w.\-]/g, "").slice(0, 20) || "?");
const native = (
  c: ChainConfig,
  balanceRaw: string,
  decimals: number,
): RawAsset => ({
  contractOrMint: "NATIVE",
  assetStandard: c.id === "bitcoin" ? "BTC_UTXO" : "NATIVE",
  symbol: c.nativeSymbol,
  balanceRaw,
  decimals,
});
const env = process.env;
export function isDemo() {
  return ![
    env.SOLANA_TRACKER_API_KEY,
    env.HELIUS_API_KEY,
    env.JUPITER_API_KEY,
    env.SOLANA_RPC_URL,
    env.EVM_PUBLIC_BALANCE_RPC === "true",
    env.EVM_INDEXER_API_KEY,
    env.EVM_RPC_URLS_JSON,
    env.TONAPI_KEY,
    env.TRONGRID_API_KEY,
    env.BTC_ESPLORA_URL,
    env.COINGECKO_API_KEY,
  ].some(Boolean);
}
const tickers: Record<string, string> = {
  tether: "USDT",
  "usd-coin": "USDC",
  dai: "DAI",
  bitcoin: "BTC",
  ethereum: "ETH",
  solana: "SOL",
  tron: "TRX",
  "the-open-network": "TON",
  binancecoin: "BNB",
  "polygon-ecosystem-token": "POL",
  "avalanche-2": "AVAX",
};
export const priceFeed: PriceFeedAdapter = {
  async quotes() {
    const rates: Record<string, string> = {};
    if (env.COINGECKO_API_KEY)
      try {
        const rows = z
          .record(z.string(), z.object({ usd: z.number().positive() }))
          .parse(
            await readApi(
              "https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&ids=" +
                Object.keys(tickers).join(","),
              { "x-cg-demo-api-key": env.COINGECKO_API_KEY },
            ),
          );
        for (const [k, s] of Object.entries(tickers))
          if (rows[k]) rates[s] = String(rows[k].usd);
      } catch {}
    if (Object.keys(rates).length < Object.keys(tickers).length)
      try {
        const r = z
          .object({
            data: z.object({ rates: z.record(z.string(), z.string()) }),
          })
          .parse(
            await readApi(
              "https://api.coinbase.com/v2/exchange-rates?currency=USD",
            ),
          );
        for (const k of Object.values(tickers))
          if (Number(r.data.rates[k]) > 0)
            rates[k] ??= new Prisma.Decimal(1).div(r.data.rates[k]).toString();
      } catch {}
    return rates;
  },
};
const btc: ChainAssetProvider = {
  async load(c, a) {
    const base = (env.BTC_ESPLORA_URL || "https://mempool.space/api").replace(
      /\/$/,
      "",
    );
    if (
      !["https://mempool.space/api", "https://blockstream.info/api"].includes(
        base,
      )
    )
      throw Error("Esplora not allowed");
    const stats = z.object({ funded_txo_sum: raw, spent_txo_sum: raw });
    const v = z
      .object({ chain_stats: stats, mempool_stats: stats })
      .parse(await readApi(base + "/address/" + a));
    const diff = (s: z.infer<typeof stats>) =>
      String(BigInt(s.funded_txo_sum) - BigInt(s.spent_txo_sum));
    return [
      native(c, diff(v.chain_stats), 8),
      {
        ...native(c, diff(v.mempool_stats), 8),
        contractOrMint: "MEMPOOL",
        excludeReason: "UNCONFIRMED_MEMPOOL",
      },
    ];
  },
};
const ton: ChainAssetProvider = {
  async load(c, a) {
    const url = "https://tonapi.io/v2/accounts/" + a;
    const get = (path: string) =>
      readApi(
        url + path,
        env.TONAPI_KEY ? { Authorization: "Bearer " + env.TONAPI_KEY } : {},
      );
    const [account, tokens] = await Promise.all([
      get(""),
      get("/jettons?currencies=usd"),
    ]);
    const rows = z
      .object({
        balances: z.array(
          z.object({
            balance: raw,
            jetton: z.object({
              address: z.string(),
              symbol,
              decimals,
              verification: z.string().optional(),
            }),
            price: z
              .object({ prices: z.record(z.string(), z.number()).optional() })
              .nullish(),
          }),
        ),
      })
      .parse(tokens);
    return [
      native(c, z.object({ balance: raw }).parse(account).balance, 9),
      ...rows.balances.map(({ balance, jetton: j, price }): RawAsset => ({
        contractOrMint: normalizeAddress("TON", j.address).addressCanonical,
        assetStandard: "JETTON",
        symbol: j.symbol,
        decimals: j.decimals,
        balanceRaw: balance,
        priceUsd: price?.prices?.USD?.toString(),
        risk: j.verification === "blacklist",
        trusted: j.verification === "whitelist",
      })),
    ];
  },
};
const tron: ChainAssetProvider = {
  async load(c, a) {
    const result = z
      .object({
        success: z.literal(true),
        data: z.array(
          z.object({
            balance: raw.optional(),
            trc20: z.array(z.record(z.string(), raw)).optional(),
          }),
        ),
      })
      .parse(
        await readApi(
          "https://api.trongrid.io/v1/accounts/" + a + "?only_confirmed=true",
          env.TRONGRID_API_KEY
            ? { "TRON-PRO-API-KEY": env.TRONGRID_API_KEY }
            : {},
        ),
      );
    const r = result.data[0];
    return [
      native(c, r?.balance ?? "0", 6),
      ...(r?.trc20 ?? []).flatMap((row) =>
        Object.entries(row).map(([id, balanceRaw]): RawAsset => ({
          assetStandard: "TRC20",
          contractOrMint: normalizeAddress("TRON", id).addressCanonical,
          balanceRaw,
          decimals: 0,
          symbol: "?",
          excludeReason: "UNKNOWN_METADATA",
        })),
      ),
    ];
  },
};
// Only read a reviewed TRC-20 contract. Unsolicited airdrops never trigger calls.
export async function trcMetadata(owner: string, t: RawAsset) {
  const call = async (function_selector: string) => {
    const r = z
      .object({
        result: z.object({ result: z.literal(true) }),
        constant_result: z
          .array(z.string().regex(/^[0-9a-fA-F]{64,1024}$/))
          .min(1),
      })
      .parse(
        await readApi(
          "https://api.trongrid.io/wallet/triggerconstantcontract",
          env.TRONGRID_API_KEY
            ? { "TRON-PRO-API-KEY": env.TRONGRID_API_KEY }
            : {},
          {
            owner_address: owner,
            contract_address: t.contractOrMint,
            function_selector,
            visible: true,
          },
        ),
      );
    return "0x" + r.constant_result[0];
  };
  const [units, name] = await Promise.all([
    call("decimals()"),
    call("symbol()"),
  ]);
  t.decimals = decimals.parse(Number(BigInt(units)));
  t.symbol = symbol.parse(
    AbiCoder.defaultAbiCoder().decode(["string"], name)[0],
  );
  delete t.excludeReason;
}
const platforms: Record<string, string> = {
  ethereum: "ethereum",
  base: "base",
  arbitrum: "arbitrum-one",
  optimism: "optimistic-ethereum",
  avalanche: "avalanche",
  polygon: "polygon-pos",
  bsc: "binance-smart-chain",
  solana: "solana",
  ton: "the-open-network",
  tron: "tron",
};
export async function tokenPrices(id: string, assets: RawAsset[]) {
  const key = env.COINGECKO_API_KEY,
    platform = platforms[id];
  if (!key || !platform) return;
  const tokens = assets.filter(
    (t) =>
      t.trusted &&
      !t.risk &&
      !Number(t.priceUsd) &&
      t.contractOrMint !== "NATIVE",
  );
  for (let i = 0; i < Math.min(150, tokens.length); i += 30) {
    const batch = tokens.slice(i, i + 30);
    const prices = z
      .record(z.string(), z.object({ usd: z.number().positive() }))
      .parse(
        await readApi(
          "https://api.coingecko.com/api/v3/simple/token_price/" +
            platform +
            "?vs_currencies=usd&contract_addresses=" +
            batch.map((t) => t.contractOrMint).join(","),
          { "x-cg-demo-api-key": key },
        ),
      );
    for (const t of batch)
      if (prices[t.contractOrMint])
        t.priceUsd = String(prices[t.contractOrMint].usd);
  }
}
const moralis = z.object({
  cursor: z.string().nullish(),
  result: z.array(
    z.object({
      token_address: z.string().nullish(),
      symbol: symbol.nullish(),
      balance: raw,
      decimals: decimals.nullish(),
      native_token: z.boolean(),
      possible_spam: z.boolean().nullish(),
      verified_contract: z.boolean().nullish(),
      usd_price: z.number().nullish(),
    }),
  ),
});
export interface EvmPortfolioProvider extends ChainAssetProvider {
  includeDefiPositions: false;
}
const evm: EvmPortfolioProvider = {
  includeDefiPositions: false,
  async load(c, a, stables = []) {
    const key = env.EVM_INDEXER_API_KEY,
      url = rpcUrl(c.id) ?? (!key ? publicBalanceRpc(c.id) : undefined);
    if (!key) {
      if (!url) throw Error("No EVM indexer");
      return balanceBatch(url, c, a, stables);
    }
    const v: RawAsset[] = [];
    let cursor = "";
    for (let i = 0; i < 10; i++) {
      const page = moralis.parse(
        await readApi(
          "https://deep-index.moralis.io/api/v2.2/wallets/" +
            a +
            "/tokens?chain=0x" +
            c.chainIdNumeric!.toString(16) +
            "&limit=100" +
            (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
          { "X-API-Key": key },
        ),
      );
      for (const t of page.result) {
        if (t.native_token) {
          v.push({
            ...native(c, t.balance, 18),
            priceUsd: t.usd_price?.toString(),
          });
          continue;
        }
        const contractOrMint = normalizeAddress(
          "EVM",
          t.token_address!,
        ).addressCanonical;
        v.push({
          assetStandard: "ERC20",
          contractOrMint,
          symbol: t.symbol ?? "?",
          balanceRaw: t.balance,
          decimals: t.decimals ?? 0,
          priceUsd: t.usd_price?.toString(),
          risk: !!t.possible_spam || t.decimals == null,
          trusted: t.verified_contract === true && t.possible_spam === false,
        });
      }
      if (!page.cursor) {
        if (!v.some((t) => t.contractOrMint === "NATIVE")) {
          if (!url) {
            const { balance } = z
              .object({ balance: raw })
              .parse(
                await readApi(
                  "https://deep-index.moralis.io/api/v2.2/" +
                    a +
                    "/balance?chain=0x" +
                    c.chainIdNumeric!.toString(16),
                  { "X-API-Key": key },
                ),
              );
            v.push(native(c, balance, 18));
            return v;
          }
          if (
            BigInt(String(await rpc(url, "eth_chainId", []))) !==
            BigInt(c.chainIdNumeric!)
          )
            throw Error("Missing native token");
          v.push(
            native(
              c,
              String(
                BigInt(String(await rpc(url, "eth_getBalance", [a, "latest"]))),
              ),
              18,
            ),
          );
        }
        return v;
      }
      cursor = page.cursor;
    }
    throw Error("Incomplete token index");
  },
};
const tokenAccount = z.object({
  account: z.object({
    data: z.object({
      parsed: z.object({
        info: z.object({
          mint: z.string(),
          state: z.string(),
          tokenAmount: z.object({ amount: raw, decimals }),
        }),
      }),
    }),
  }),
});
const solana: ChainAssetProvider = {
  async load(c, a) {
    const url =
      env.SOLANA_RPC_URL ||
      (env.HELIUS_API_KEY
        ? "https://mainnet.helius-rpc.com/?api-key=" +
          encodeURIComponent(env.HELIUS_API_KEY)
        : "https://api.mainnet-beta.solana.com");
    const map = new Map<string, RawAsset>();
    const programs = [
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    ];
    const sol = await readSol([a]);
    map.set("NATIVE", native(c, sol.lamports[0], 9));
    for (const programId of programs) {
      const { value } = z
        .object({ value: z.array(tokenAccount) })
        .parse(
          await rpc(url, "getTokenAccountsByOwner", [
            a,
            { programId },
            { encoding: "jsonParsed", commitment: "confirmed" },
          ]),
        );
      for (const row of value) {
        const { mint, state, tokenAmount: t } = row.account.data.parsed.info;
        if (t.amount === "0") continue;
        const old = map.get(mint);
        map.set(mint, {
          contractOrMint: mint,
          assetStandard: programId === programs[0] ? "SPL" : "TOKEN_2022",
          symbol:
            mint === SOL
              ? "WSOL"
              : mint === USDT
                ? "USDT"
                : mint === USDC
                  ? "USDC"
                  : "?",
          balanceRaw: String(BigInt(t.amount) + BigInt(old?.balanceRaw ?? 0)),
          decimals: t.decimals,
          risk: old?.risk || state !== "initialized",
        });
      }
    }
    if (env.JUPITER_API_KEY) {
      const headers = { "x-api-key": env.JUPITER_API_KEY },
        ids = [
          ...new Set([SOL, ...[...map.keys()].filter((k) => k !== "NATIVE")]),
        ];
      if (ids.length > 500) throw Error("Incomplete SPL catalog");
      for (let i = 0; i < ids.length; i += 50) {
        const batch = ids.slice(i, i + 50).join(",");
        const prices = z
          .record(z.string(), z.object({ usdPrice: z.number() }).nullish())
          .parse(
            await readApi("https://api.jup.ag/price/v3?ids=" + batch, headers),
          );
        if (prices[SOL])
          map.get("NATIVE")!.priceUsd = String(prices[SOL].usdPrice);
        const items = z
          .array(
            z.object({
              id: z.string(),
              symbol,
              isVerified: z.boolean().optional(),
              liquidity: z.number().nullish(),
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
          .parse(
            await readApi(
              "https://api.jup.ag/tokens/v2/search?query=" + batch,
              headers,
            ),
          );
        for (const t of items) {
          const v = map.get(t.id);
          if (!v) continue;
          v.symbol = t.symbol;
          v.priceUsd = prices[t.id]?.usdPrice.toString();
          v.liquidityUsd = t.liquidity ?? 0;
          v.volume24h =
            (t.stats24h?.buyVolume ?? 0) + (t.stats24h?.sellVolume ?? 0);
          v.risk ||= !!t.audit?.isSus;
          v.trusted = !!(
            t.isVerified &&
            t.audit?.freezeAuthorityDisabled &&
            t.audit.mintAuthorityDisabled
          );
        }
      }
    }
    return [...map.values()];
  },
};
export async function pools(c: ChainConfig, assets: RawAsset[]) {
  const chain = c.id;
  const pending = assets.filter(
    (a) =>
      a.trusted &&
      !a.risk &&
      a.liquidityUsd == null &&
      a.contractOrMint !== "NATIVE",
  );
  if (pending.length > 300) throw Error("Incomplete pool data");
  for (let i = 0; i < pending.length; i += 30) {
    const batch = pending.slice(i, i + 30);
    const data = z
      .array(
        z.object({
          chainId: z.string(),
          baseToken: z.object({ address: z.string() }),
          liquidity: z.object({ usd: z.number().nullish() }).nullish(),
          volume: z.object({ h24: z.number().nullish() }).nullish(),
          priceUsd: z.string().nullish(),
        }),
      )
      .parse(
        await readApi(
          "https://api.dexscreener.com/tokens/v1/" +
            chain +
            "/" +
            batch.map((t) => t.contractOrMint).join(","),
        ),
      );
    for (const t of batch) {
      const pair = data
        .filter(
          (p) =>
            p.chainId === chain &&
            normalizeAddress(c.chainFamily as Family, p.baseToken.address)
              .addressCanonical === t.contractOrMint,
        )
        .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
      t.liquidityUsd = pair?.liquidity?.usd ?? 0;
      t.volume24h = pair?.volume?.h24 ?? 0;
      t.priceUsd ??= pair?.priceUsd ?? undefined;
    }
  }
}
export const providers: Record<Family, ChainAssetProvider> = {
  SOLANA: solana,
  EVM: evm,
  TON: ton,
  TRON: tron,
  BITCOIN: btc,
};
