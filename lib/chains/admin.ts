import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { db, asJson, atomic, Fault, type Tx } from "../db";
import { limit, metadata, json, requireAuth } from "../security";
import { health } from "../valuation/multichain";
import { isDemo } from "./providers";
import { rpcUrl, rpc } from "./providers/http";
import { normalizeAddress } from "./address";
import { families } from "./types";
const id = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,30}$/)
  .refine((v) => !Object.hasOwn(Object.prototype, v));
const address = z.string().trim().min(1).max(100);
const usd = z.coerce.number().min(1).max(1e12);
const base = z
  .object({ id, reason: z.string().trim().min(3).max(200) })
  .strict();
const command = z.discriminatedUnion("op", [
  base.extend({
    op: z.literal("configure"),
    isEnabled: z.boolean(),
    supportsAuth: z.boolean(),
    supportsValuation: z.boolean(),
    minPoolLiquidityUsd: usd,
    stakeMinLiquidityUsd: usd,
    cacheTtlSec: z.coerce.number().int().min(5).max(3600),
    sortOrder: z.coerce.number().int().min(0).max(1000),
  }),
  base.extend({
    op: z.literal("evm"),
    name: z.string().trim().min(2).max(50),
    chainIdNumeric: z.coerce.number().int().positive().max(2147483647),
    nativeSymbol: z.enum(["ETH", "AVAX", "BNB", "POL"]),
  }),
  base.extend({ op: z.literal("clear"), address: address.optional() }),
  base.extend({
    op: z.literal("stable"),
    address,
    symbol: z.enum(["USDT", "USDC", "DAI"]),
    decimals: z.coerce.number().int().min(0).max(30),
    isVerified: z.boolean(),
  }),
  base.extend({
    op: z.literal("moderate"),
    address,
    status: z.enum(["HIDDEN", "FLAGGED", "VERIFIED"]),
    symbol: z.string().trim().min(1).max(24),
  }),
]);
export async function invalidate(t: Tx, id: string, address?: string) {
  if (!address)
    await t.chainConfig.update({
      where: { id },
      data: { updatedAt: new Date() },
    });
  await t.walletValuationCache.deleteMany({
    where: {
      OR: ["live", "demo"].map((mode) => ({
        walletAddress: {
          startsWith:
            "v2/" + mode + "/" + id + "/" + (address ? address + "/" : ""),
        },
      })),
    },
  });
  await t.user.updateMany({
    where: {
      cachedBalanceAt: { not: null },
      ...(address
        ? { linkedWallets: { some: { addressCanonical: address } } }
        : {}),
    },
    data: { cachedBalanceAt: null, cachedBalanceUsdt: null },
  });
}
export async function chainAdmin(req: NextRequest, body: unknown) {
  const actor = await requireAuth(req, "ADMIN");
  await limit("chains-admin:" + actor.id, 90);
  if (req.method === "GET") {
    const chains = await db.chainConfig.findMany({
      include: { stables: true },
      orderBy: { sortOrder: "asc" },
    });
    const assets = await db.tokenModeration.findMany({
      take: 300,
      orderBy: { updatedAt: "desc" },
    });
    return json({
      chains,
      assets,
      demo: isDemo(),
      status: Object.fromEntries(health),
      cex: process.env.ENABLE_CEX_READONLY === "true",
    });
  }
  const c = command.parse(body);
  if (c.op === "evm") {
    const url = rpcUrl(c.id);
    if (
      !url ||
      BigInt(String(await rpc(url, "eth_chainId", []))) !==
        BigInt(c.chainIdNumeric)
    )
      throw new Fault("Configure a matching HTTPS RPC in EVM_RPC_URLS_JSON");
  }
  await atomic(async (t) => {
    const user = await requireAuth(req, "ADMIN", t);
    if (user.id !== actor.id) throw new Fault("Session changed", 403);
    const before = await t.chainConfig.findUnique({
      where: { id: c.id },
      include: { stables: true },
    });
    if (c.op === "evm") {
      await t.chainConfig.create({
        data: {
          id: c.id,
          chainFamily: "EVM",
          name: c.name,
          nativeSymbol: c.nativeSymbol,
          chainIdNumeric: c.chainIdNumeric,
          sortOrder: 100,
        },
      });
    } else {
      if (!before) throw new Fault("Unknown chain");
      if (c.op === "configure") {
        if (c.stakeMinLiquidityUsd < c.minPoolLiquidityUsd)
          throw new Fault("Stake threshold below receipt threshold");
        await t.chainConfig.update({
          where: { id: c.id },
          data: {
            isEnabled: c.isEnabled,
            supportsAuth: c.supportsAuth,
            supportsValuation: c.supportsValuation,
            sortOrder: c.sortOrder,
            minPoolLiquidityUsd: c.minPoolLiquidityUsd,
            stakeMinLiquidityUsd: c.stakeMinLiquidityUsd,
            cacheTtlSec: c.cacheTtlSec,
          },
        });
      } else {
        let contractOrMint = "";
        if (c.address)
          try {
            contractOrMint = normalizeAddress(
              z.enum(families).parse(before.chainFamily),
              c.address,
            ).addressCanonical;
          } catch {
            throw new Fault("Invalid address for selected chain");
          }
        const pair = { chainId: c.id, contractOrMint };
        if (c.op === "stable") {
          if (before.chainFamily === "BITCOIN")
            throw new Fault("No token contracts on Bitcoin");
          const values = {
            symbol: c.symbol,
            decimals: c.decimals,
            isVerified: c.isVerified,
          };
          await t.canonicalStablecoin.upsert({
            where: { chainId_contractOrMint: pair },
            create: { ...pair, ...values },
            update: values,
          });
        } else if (c.op === "moderate") {
          const values = {
            symbol: c.symbol,
            name: c.symbol,
            status: c.status,
            note: c.reason,
          };
          await t.tokenModeration.upsert({
            where: { chainId_contractOrMint: pair },
            create: {
              ...pair,
              ...values,
              mintAddress:
                c.id === "solana"
                  ? contractOrMint
                  : c.id + "/" + contractOrMint,
            },
            update: values,
          });
        } else if (contractOrMint) await invalidate(t, c.id, contractOrMint);
      }
    }
    if (c.op !== "clear" || !c.address) await invalidate(t, c.id);
    if (c.op === "evm" || c.op === "configure") {
      const evm = await t.chainConfig.findMany({
        where: { isEnabled: true, chainFamily: "EVM" },
      });
      await t.linkedWallet.updateMany({
        where: { chain: "EVM" },
        data: { enabledNetworks: evm.map((x) => x.id) },
      });
    }
    await t.auditLog.create({
      data: {
        actorId: actor.id,
        targetId: c.id,
        targetType: "ChainConfig",
        action: "CHAIN_" + c.op,
        reason: c.reason,
        beforeJson: asJson(before ?? {}),
        afterJson: asJson(c),
        ...metadata(req),
      },
    });
  });
  return json({ ok: true });
}
