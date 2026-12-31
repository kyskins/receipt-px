import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { atomic, Fault, db } from "./db";
import { env } from "./env";
import { json, limit, secret, sessionName, validateSession } from "./security";
import { ensureCapacity, walletChange, assertAllowedWallets } from "./wallets";
import { bitcoinAddress, bitcoinMessage, verifyBitcoin } from "./bitcoin";
import { address as solana } from "./model";
import { ethereumMessage, ethAddress, verifyEthereum } from "./ethereum";

const account = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/)
  .refine((v) => {
    try {
      return !!ethAddress(v);
    } catch {
      return false;
    }
  })
  .transform((v) => v.toLowerCase());

const watch = z.discriminatedUnion("chain", [
  z.object({ chain: z.literal("SOL"), address: solana }).strict(),
  z.object({ chain: z.literal("ETH"), address: account }).strict(),
  z.object({ chain: z.literal("BTC"), address: bitcoinAddress }).strict(),
]);
export async function portfolioLink(
  req: NextRequest,
  network: string,
  action: string,
  body: unknown,
) {
  const token = req.cookies.get(sessionName)?.value;
  const session = await validateSession(token);
  if (!session || session.viewAsId) throw new Fault("Sign in first", 401);
  const { id: linkSessionId, userId: linkUserId } = session;
  await limit("portfolio-link:" + linkUserId, 75);
  if (network === "watch") {
    const { chain, address } = watch.parse(body);
    await atomic(async (t) => {
      const userId = linkUserId,
        where = { userId, chain, address, verified: false };
      if (action === "unlink") {
        if (!(await t.portfolioAddress.deleteMany({ where })).count)
          throw new Fault("Address not found", 404);
        return;
      }
      if (action !== "add") throw new Fault("Not found", 404);
      if (
        (await t.portfolioAddress.count({
          where: { userId, verified: false },
        })) >= 30
      )
        throw new Fault("Watch limit reached", 409);
      if (
        (await t.linkedWallet.count({
          where: { userId, walletAddress: address },
        })) ||
        (chain === "ETH" &&
          (await t.ethereumWallet.count({ where: { userId, address } }))) ||
        !(
          await t.portfolioAddress.createMany({
            data: [where],
            skipDuplicates: true,
          })
        ).count
      )
        throw new Fault("Address already linked", 409);
    });
    return json({ ok: true });
  }
  const btc = network === "bitcoin",
    purpose = btc ? "BITCOIN_LINK" : "ETHEREUM_LINK";
  const request = z
    .object({ address: btc ? bitcoinAddress : account })
    .strict();
  const verification = request.extend({
    nonce: z.string().regex(/^[a-f0-9]{64}$/),
    signature: btc
      ? z
          .string()
          .min(80)
          .max(512)
          .regex(/^[a-zA-Z0-9+/]+={0,2}$/)
      : z.string().regex(/^0x[0-9a-fA-F]{130}$/),
  });
  if (action === "nonce" || action === "verify") {
    const { address } = request.passthrough().parse(body);
    await assertAllowedWallets(db, [address]);
    if (
      !(await db.chainConfig.count({
        where: {
          id: btc ? "bitcoin" : "ethereum",
          isEnabled: true,
          supportsAuth: true,
        },
      }))
    )
      throw new Fault("Network disabled", 403);
  }
  if (action === "nonce") {
    const { address } = request.parse(body);
    const createdAt = new Date(),
      expiresAt = new Date(+createdAt + 300000),
      nonce = secret();
    await db.walletNonce.create({
      data: {
        walletAddress: address,
        chainFamily: btc ? "BITCOIN" : "EVM",
        addressCanonical: address,
        intent: "LINK",
        linkSessionId,
        linkUserId,
        purpose,
        nonce,
        createdAt,
        expiresAt,
        payloadJson: { profile: session.user.walletAddress },
      },
    });
    const proof = {
      nonce,
      issuedAt: createdAt.toISOString(),
      expirationTime: expiresAt.toISOString(),
    };
    return json(
      btc
        ? {
            ...proof,
            message: bitcoinMessage(
              env().APP_ORIGIN,
              address,
              session.user.walletAddress,
              proof,
            ),
          }
        : proof,
    );
  }
  if (action === "unlink") {
    const { address } = request.parse(body);
    await atomic(async (t) => {
      if (
        !(await t.linkedWallet.count({
          where: {
            userId: linkUserId,
            walletAddress: address,
            loginEnabled: false,
          },
        }))
      )
        throw new Fault("Address not linked", 404);
      await walletChange(t, linkUserId, address, "unlink");
    });
    return json({ ok: true });
  }
  if (action !== "verify") throw new Fault("Not found", 404);
  const { address, nonce, signature } = verification.parse(body);
  await atomic(async (t) => {
    const live = await validateSession(token, t);
    if (
      !live ||
      live.viewAsId ||
      live.id !== linkSessionId ||
      live.userId !== linkUserId
    )
      throw new Fault("Session changed", 403);
    const where = {
      walletAddress: address,
      nonce,
      purpose,
      linkSessionId,
      linkUserId,
      usedAt: null,
      expiresAt: { gt: new Date() },
    };
    const c = await t.walletNonce.findFirst({ where });
    if (
      !c ||
      (c.payloadJson as { profile?: string })?.profile !==
        live.user.walletAddress ||
      +c.expiresAt - +c.createdAt !== 300000
    )
      throw new Fault("Expired or invalid challenge", 401);
    const message = (btc ? bitcoinMessage : ethereumMessage)(
      env().APP_ORIGIN,
      address,
      live.user.walletAddress,
      {
        nonce,
        issuedAt: c.createdAt.toISOString(),
        expirationTime: c.expiresAt.toISOString(),
      },
    );
    if (!(btc ? verifyBitcoin : verifyEthereum)(message, address, signature))
      throw new Fault("Invalid signature", 401);
    const used = await t.walletNonce.updateMany({
      where: { ...where, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw new Fault("Nonce used", 401);
    const userId = live.userId;
    await ensureCapacity(t, userId, live.user.tier);
    const chain = btc ? "BTC" : "ETH";
    await t.portfolioAddress.deleteMany({
      where: { userId, chain, address, verified: false },
    });
    await assertAllowedWallets(t, [address]);
    const family = btc ? "BITCOIN" : "EVM";
    await t.linkedWallet.create({
      data: {
        userId,
        chainFamily: family,
        chain: family,
        displayAddress: btc ? address : ethAddress(address),
        walletAddress: address,
        addressCanonical: address,
        loginEnabled: false,
        walletProvider: "OTHER",
        verifiedAt: new Date(),
        enabledNetworks: (
          await t.chainConfig.findMany({
            where: { chainFamily: family, isEnabled: true },
          })
        ).map((x) => x.id),
      },
    });
    await t.user.update({
      where: { id: userId },
      data: { cachedBalanceAt: null, cachedBalanceUsdt: null },
    });
    const inserted = btc
      ? await t.portfolioAddress.createMany({
          data: [{ userId, address, chain, verified: true }],
          skipDuplicates: true,
        })
      : await t.ethereumWallet.createMany({
          data: [{ userId, address }],
          skipDuplicates: true,
        });
    if (!inserted.count) throw new Fault("Address already linked", 409);
  });
  return json({ ok: true });
}
