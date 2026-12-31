import "server-only";
import { Prisma } from "@prisma/client";
import { db, asJson, Fault, atomic } from "../db";
import { verifiedWallets } from "../wallets";
import { families, type Identity } from "../chains/types";
import { registry } from "../chains/registry";
import {
  MockMultiChainProvider,
  priceFeed,
  isDemo,
  pools,
  trcMetadata,
  tokenPrices,
} from "../chains/providers";
import { SingleFlight, score, summarize, type Row } from "./scoring";
import { z } from "zod";
const flights = new SingleFlight();
const demoProvider = new MockMultiChainProvider();
export const health = new Map<
  string,
  { status: string; hits: number; calls: number }
>();
let previous: { until: number; rates: Record<string, string> } | undefined;
async function quotes(fresh: boolean) {
  if (!fresh && previous && previous.until > Date.now()) return previous.rates;
  return flights.run("feed", async () => {
    const rates = await priceFeed.quotes();
    health.set("prices", {
      status: rates.USDT ? "CONNECTED" : "ERROR",
      hits: 0,
      calls: 1,
    });
    if (rates.USDT) previous = { until: Date.now() + 30000, rates };
    return rates;
  });
}
type Wallet = Identity & { chain?: string; enabledNetworks?: string[] };
export async function evaluate(
  wallets: Wallet[],
  opt: {
    fresh?: boolean;
    min?: number;
    network?: string;
    stakes?: boolean;
  } = {},
) {
  const demo = isDemo(),
    fresh = !!opt.fresh;
  const [chains, moderation, rates] = await Promise.all([
    db.chainConfig.findMany({
      where: {
        isEnabled: true,
        supportsValuation: true,
        isTestnet: false,
        ...(opt.network ? { id: opt.network } : {}),
      },
      include: { stables: { where: { isVerified: true } } },
      orderBy: { sortOrder: "asc" },
    }),
    db.tokenModeration.findMany({
      select: { chainId: true, contractOrMint: true, status: true },
    }),
    demo ? Promise.resolve({ USDT: "1" }) : quotes(fresh),
  ]);
  if (
    opt.network &&
    (!chains.length ||
      !wallets.some((w) => w.chainFamily === chains[0].chainFamily))
  )
    throw new Fault("Network not available for this address", 400);
  const errors: string[] = [],
    rows: Row[] = [],
    tasks: (() => Promise<void>)[] = [];
  for (const w of wallets) {
    const family = z.enum(families).parse(w.chainFamily),
      address = w.addressCanonical;
    const active = chains.filter(
      (c) =>
        c.chainFamily === family &&
        (!w.chain?.startsWith("EIP1271:") || w.enabledNetworks?.includes(c.id)),
    );
    if (
      !active.length &&
      (!opt.network || w.chainFamily === chains[0].chainFamily)
    )
      errors.push(family);
    for (const c of active)
      tasks.push(async () => {
        const min = Math.max(
          opt.min ?? 0,
          Number(opt.stakes ? c.stakeMinLiquidityUsd : c.minPoolLiquidityUsd),
        );
        const walletAddress = [
          "v2",
          demo ? "demo" : "live",
          c.id,
          address,
          min,
          +c.updatedAt,
          rates.USDT ? "quoted" : "estimated",
          ...(family === "EVM" && !demo && !process.env.EVM_INDEXER_API_KEY
            ? ["limited-v1"]
            : []),
        ].join("/");
        const stat = health.get(c.id) ?? {
          hits: 0,
          calls: 0,
          status: "UNKNOWN",
        };
        health.set(c.id, stat);
        stat.calls++;
        try {
          const row = await flights.run(
            walletAddress + ":" + fresh,
            async (): Promise<Row> => {
              const hit = fresh
                ? null
                : await db.walletValuationCache.findUnique({
                    where: { walletAddress },
                  });
              if (
                hit &&
                +hit.expiresAt > Date.now() &&
                (!hit.hasPartialData || walletAddress.endsWith("/limited-v1"))
              ) {
                stat.hits++;
                stat.status = demo ? "MOCK" : "CACHED";
                const cached = hit.data as unknown as Row;
                return {
                  ...cached,
                  items: cached.items.map((v) =>
                    v.isVerifiedCounted
                      ? {
                          ...v,
                          usdt: new Prisma.Decimal(v.usd)
                            .div(rates.USDT ?? 1)
                            .toString(),
                        }
                      : v,
                  ),
                };
              }
              const stables = new Map(
                  c.stables.map((s) => [s.contractOrMint, s]),
                ),
                mods = new Map(
                  moderation
                    .filter((t) => t.chainId === c.id)
                    .map((t) => [t.contractOrMint, t.status]),
                );
              const items = await (
                demo ? demoProvider : registry[family].assets
              ).load(c, address, c.stables);
              const seen = new Set<string>();
              for (const a of items) {
                if (seen.has(a.contractOrMint)) throw Error("Duplicate asset");
                seen.add(a.contractOrMint);
                if (mods.get(a.contractOrMint) === "VERIFIED") a.trusted = true;
              }
              if (!demo && family === "TRON")
                for (const t of items.filter(
                  (a) => a.trusted && !stables.has(a.contractOrMint),
                ))
                  await trcMetadata(address, t);
              if (!demo && family !== "SOLANA")
                await pools(
                  c,
                  items.filter((a) => !stables.has(a.contractOrMint)),
                );
              if (!demo) await tokenPrices(c.id, items).catch(() => {});
              const evaluated = items.map((a) =>
                score(
                  a,
                  { chainId: c.id, family, min, stables, moderation: mods },
                  rates,
                ),
              );
              const partial = evaluated.some(
                (a) =>
                  a.excludeReason === "INDEXER_OFFLINE" ||
                  a.excludeReason === "UNPRICED",
              );
              const fetchedAt = new Date();
              const out = {
                family,
                chainId: c.id,
                address,
                items: evaluated,
                partial,
                at: fetchedAt.toISOString(),
              };
              const snapshots = evaluated.map((v) => ({
                valuationCacheId: walletAddress,
                chainId: c.id,
                assetStandard: v.assetStandard,
                contractOrMint: v.contractOrMint,
                symbol: v.symbol,
                decimals: v.decimals,
                balanceRaw: v.balanceRaw,
                priceUsd: v.priceUsd,
                usdtValue: v.usdt,
                liquidityUsd: v.liquidityUsd,
                isVerifiedCounted: v.isVerifiedCounted && !demo,
                excludeReason: v.excludeReason,
              }));
              const data = {
                data: asJson(out),
                hasPartialData: partial,
                partialErrorsJson: partial ? [c.id] : [],
                verifiedByChainJson: asJson({
                  [c.id]: demo ? null : summarize([out], []).totalVerifiedUsdt,
                }),
                fetchedAt,
                expiresAt: new Date(+fetchedAt + c.cacheTtlSec * 1000),
              };
              await db.$transaction([
                db.walletValuationCache.upsert({
                  where: { walletAddress },
                  create: { walletAddress, ...data },
                  update: data,
                }),
                db.walletAssetSnapshot.deleteMany({
                  where: { valuationCacheId: walletAddress },
                }),
                db.walletAssetSnapshot.createMany({ data: snapshots }),
              ]);
              stat.status = demo ? "MOCK" : partial ? "ERROR" : "CONNECTED";
              return out;
            },
          );
          rows.push(row);
        } catch (e) {
          stat.status =
            e instanceof Fault && e.status === 429 ? "RATE_LIMITED" : "ERROR";
          errors.push(c.id);
        }
      });
  }
  let i = 0;
  async function work() {
    while (i < tasks.length) await tasks[i++]();
  }
  await Promise.all(Array.from({ length: Math.min(5, tasks.length) }, work));
  rows.sort((a, b) => a.chainId.localeCompare(b.chainId));
  const allNetworksResponded =
    errors.length === 0 && rows.length === tasks.length;
  const result = summarize(rows, errors);
  const estimated = !rates.USDT;
  const addresses = wallets.map((w) => w.addressCanonical).sort();
  return {
    ...result,
    limitedCoverage:
      !demo &&
      !estimated &&
      allNetworksResponded &&
      result.excludedAssets.some(
        ({ item }) => item.excludeReason === "INDEXER_OFFLINE",
      ) &&
      !result.excludedAssets.some(
        ({ item }) => item.excludeReason === "UNPRICED",
      ),
    addresses,
    solanaAddresses: wallets
      .filter((w) => w.chainFamily === "SOLANA")
      .map((w) => w.addressCanonical)
      .sort(),
    at: new Date(
      Math.min(Date.now(), ...rows.map((r) => Date.parse(r.at))),
    ).toISOString(),
    usdtUsd: Number(rates.USDT ?? 1),
    estimated,
    demo,
    complete: !!rows.length && !demo && !estimated && !result.hasPartialData,
    excludedTokens: result.excludedAssets.map(({ chainId, item }) => ({
      mint: chainId + " · " + item.contractOrMint,
      reason: item.excludeReason!,
    })),
    revision: chains.map((c) => ({ id: c.id, updatedAt: c.updatedAt })),
  };
}
export async function valuations(
  users: string[],
  min = 0,
  fresh = false,
  stakes = false,
  solOnly = false,
) {
  const groups = await Promise.all(users.map((id) => verifiedWallets(db, id)));
  const keys = groups
    .flat()
    .map((w) => w.chainFamily + "/" + w.addressCanonical);
  if (groups.some((g) => !g.length) || new Set(keys).size !== keys.length)
    throw new Fault("Missing or shared wallet", 409);
  const results = await Promise.all(
    groups.map((wallets) =>
      evaluate(
        solOnly ? wallets.filter((w) => w.chainFamily === "SOLANA") : wallets,
        { min, fresh, stakes },
      ),
    ),
  );
  if (solOnly)
    results.forEach((r, i) => {
      r.addresses = groups[i].map((w) => w.walletAddress).sort();
    });
  if ((stakes || users.length > 1) && results.some((r) => !r.complete))
    throw new Fault("Complete live valuations required", 503);
  if (!stakes && users.length === 1) {
    const v = results[0],
      id = users[0];
    await atomic(async (t) => {
      const current = (await verifiedWallets(t, id))
        .map((x) => x.walletAddress)
        .sort();
      if (
        current.join() !== v.addresses.join() ||
        (await t.chainConfig.count({ where: { OR: v.revision } })) !==
          v.revision.length
      )
        throw new Fault("Wallet or network changed", 409);
      await t.user.update({
        where: { id },
        data: {
          cachedBalanceAt: v.complete ? new Date(v.at) : null,
          cachedBalanceUsdt: v.complete ? v.totalVerifiedUsdt : null,
          cachedBreakdown: asJson(
            v.complete
              ? {
                  byFamily: v.byFamily,
                  networks: v.networks,
                  shares: v.shares,
                  tokens: v.tokens,
                }
              : {},
          ),
        },
      });
    });
  }
  return results;
}
export type Valuation = Awaited<ReturnType<typeof evaluate>>;
