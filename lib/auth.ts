import "server-only";
import { NextRequest } from "next/server";
import { z } from "zod";
import bs58 from "bs58";
import { walletAddress, verifySignature } from "./wallet";

import { atomic, db, Fault, post } from "./db";
import { env } from "./env";
import {
  active,
  hash,
  json,
  limit,
  metadata,
  newSession,
  secret,
  sessionCookie,
  sessionName,
  validateSession,
} from "./security";
import { ensureCapacity } from "./wallets";
import { evaluateAndAward } from "./achievements";
import { publicName } from "./game-config";
import { balance } from "./providers";
import { inputFor } from "./siws";
import {
  verifySignIn,
  createSignInMessageText,
} from "@solana/wallet-standard-util";
export async function auth(req: NextRequest, path: string, body: unknown) {
  const info = metadata(req),
    token = req.cookies.get(sessionName)?.value;
  const linking = path.startsWith("POST wallets/link/");
  const link = linking ? await validateSession(token) : null;
  if (linking && !link) throw new Fault("Sign in first", 401);
  if (linking) path = path.replace("wallets/link/", "auth/");
  if (path === "GET auth/me") {
    const s = await validateSession(token);
    if (!s) return json(null);
    const { walletAddress, role, id, lastSeenAt } = s.user;
    if (!s.viewAsId && Date.now() - lastSeenAt.getTime() > 300000)
      await db.user.update({ where: { id }, data: { lastSeenAt: new Date() } });
    return json({
      id,
      walletAddress,
      role,
      xp: s.user.xpBalance,
      signedWallet: s.signedWallet,
      username: s.user.username,
      sfxEnabled: s.user.sfxEnabled,
      sfxVolume: s.user.sfxVolume,
      label: publicName(
        await db.user.findUniqueOrThrow({
          where: { id },
          include: {
            squadMember: { include: { squad: { select: { tag: true } } } },
          },
        }),
      ),
      viewAs: s.viewAsId
        ? await db.user.findUnique({
            where: { id: s.viewAsId },
            select: { id: true, username: true, walletAddress: true },
          })
        : null,
      badge: await db.notification.findFirst({
        where: { userId: id, content: { startsWith: "ACHIEVEMENT UNLOCKED" } },
        orderBy: { createdAt: "desc" },
        select: { id: true, content: true },
      }),
      ...(await balance(walletAddress)),
    });
  }
  if (path === "POST auth/logout") {
    if (token)
      await db.session.updateMany({
        where: { tokenHash: hash(token), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    return sessionCookie(json({ ok: true }), "");
  }
  if (!["POST auth/nonce", "POST auth/verify"].includes(path))
    throw new Fault("Not found", 404);
  await limit(path + info.ip, 30);
  if (path === "POST auth/nonce") {
    const { publicKey } = z
      .object({ publicKey: walletAddress })
      .strict()
      .parse(body);
    if (
      await db.blockedWallet.findUnique({ where: { walletAddress: publicKey } })
    )
      throw new Fault("Wallet blocked", 403);
    const createdAt = new Date(),
      expiresAt = new Date(+createdAt + 300000),
      nonce = secret();
    const input = inputFor(
      env().APP_ORIGIN,
      publicKey,
      nonce,
      createdAt,
      expiresAt,
      link?.user.walletAddress,
      env().SIWS_CHAIN_ID,
    );
    await db.walletNonce.create({
      data: {
        walletAddress: publicKey,
        nonce,
        payloadJson: input,
        purpose: link ? "LINK" : "LOGIN",
        linkUserId: link?.userId,
        linkSessionId: link?.id,
        createdAt,
        expiresAt,
      },
    });
    return json({ input, nonce });
  }
  const { publicKey, signature, nonce, ref, provider, format } = z
    .object({
      publicKey: walletAddress,
      signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/),
      nonce: z.string().regex(/^[a-f0-9]{64}$/),
      format: z.enum(["siws", "ocms-v0", "ocms-v1"]).default("siws"),
      provider: z
        .enum([
          "PHANTOM",
          "BACKPACK",
          "SOLFLARE",
          "LEDGER",
          "METAMASK",
          "OTHER",
        ])
        .default("OTHER"),
      ref: z.string().max(40).optional(),
    })
    .strict()
    .parse(body);
  const challenge = await db.walletNonce.findUnique({ where: { nonce } }),
    sig = bs58.decode(signature);
  if (
    !challenge ||
    challenge.purpose !== (link ? "LINK" : "LOGIN") ||
    challenge.linkSessionId !== (link?.id ?? null) ||
    challenge.linkUserId !== (link?.userId ?? null) ||
    challenge.walletAddress !== publicKey ||
    challenge.usedAt ||
    +challenge.expiresAt - +challenge.createdAt !== 300000 ||
    +challenge.createdAt > Date.now() + 30000 ||
    challenge.expiresAt <= new Date() ||
    Math.abs(Date.now() - +challenge.createdAt) > 600000
  )
    throw new Fault("Expired or invalid challenge", 401);
  const input = inputFor(
    env().APP_ORIGIN,
    publicKey,
    nonce,
    challenge.createdAt,
    challenge.expiresAt,
    link?.user.walletAddress,
    env().SIWS_CHAIN_ID,
  );
  const message = createSignInMessageText(input);
  if (
    !verifySignature(message, publicKey, sig, format) ||
    (format === "siws" &&
      !verifySignIn(input, {
        account: {
          address: publicKey,
          publicKey: bs58.decode(publicKey),
          chains: [input.chainId],
          features: ["solana:signIn"],
        },
        signature: sig,
        signedMessage: new TextEncoder().encode(message),
      }))
  )
    throw new Fault("Invalid signature", 401);
  const session = newSession();
  const result = await atomic(async (t) => {
    const used = await t.walletNonce.updateMany({
      where: { nonce, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw new Fault("Nonce used", 401);
    if (
      await t.blockedWallet.findUnique({ where: { walletAddress: publicKey } })
    )
      throw new Fault("Wallet blocked", 403);
    const linked = await t.linkedWallet.findUnique({
      where: { walletAddress: publicKey },
      include: { user: true },
    });
    if (link) {
      const live = await validateSession(token, t);
      if (
        !live ||
        live.id !== link.id ||
        live.viewAsId ||
        live.user.walletAddress !== link.user.walletAddress
      )
        throw new Fault("Session changed", 403);
      if (linked || env().ADMIN_WALLETS.includes(publicKey))
        throw new Fault(
          "Wallet already linked or reserved. Unlink it in the original profile or contact support.",
          409,
        );
      const count = await ensureCapacity(t, live.userId, live.user.tier);
      await t.user.update({
        where: { id: live.userId },
        data: { cachedBalanceAt: null, cachedBalanceUsdt: null },
      });
      await t.portfolioAddress.deleteMany({
        where: {
          userId: live.userId,
          chain: "SOL",
          address: publicKey,
          verified: false,
        },
      });
      await t.linkedWallet.create({
        data: {
          userId: live.userId,
          walletAddress: publicKey,
          isVerified: true,
          verifiedAt: new Date(),
          walletProvider: provider,
        },
      });
      await evaluateAndAward(t, live.userId, "MULTI_WALLET", count >= 1);
      return true;
    }
    const old = linked?.user;
    if (linked && !linked.isVerified) return false;
    if (linked)
      await t.linkedWallet.update({
        where: { id: linked.id },
        data: { lastUsedAt: new Date(), walletProvider: provider },
      });
    if (old && !active(old)) return false;
    const referredById =
      !old && ref
        ? (await t.user.findUnique({ where: { referralCode: ref } }))?.id
        : undefined;
    const user = old
      ? await t.user.update({
          where: { id: old.id },
          data: {
            lastSeenAt: new Date(),
            ...(env().ADMIN_WALLETS.includes(publicKey)
              ? { role: "SUPER_ADMIN" as const }
              : {}),
            ...(old.status === "SUSPENDED" && old.bannedUntil
              ? { status: "ACTIVE", bannedUntil: null, banReason: null }
              : {}),
          },
        })
      : await t.user.create({
          data: {
            walletAddress: publicKey,
            primaryWalletAddress: publicKey,
            linkedWallets: {
              create: {
                walletAddress: publicKey,
                isPrimary: true,
                isVerified: true,
                verifiedAt: new Date(),
                walletProvider: provider,
              },
            },
            role: env().ADMIN_WALLETS.includes(publicKey)
              ? "SUPER_ADMIN"
              : "USER",
            tags: [],
            badges: [],
            referredById,
          },
        });
    if (!old)
      await post(t, user.id, "SCAN_CREDIT", 10, "Welcome credits", "GRANT");
    if (token)
      await t.session.updateMany({
        where: { tokenHash: hash(token) },
        data: { revokedAt: new Date() },
      });
    await t.session.create({
      data: {
        userId: user.id,
        tokenHash: hash(session),
        signedWallet: publicKey,
        expiresAt: new Date(Date.now() + 604800000),
        ...info,
      },
    });
    await t.eventLog.create({
      data: { kind: "LOGIN", userId: user.id, detail: "SIWS · Ed25519" },
    });
    return true;
  });
  if (!result) throw new Fault("Account restricted", 403);
  if (link) return json({ ok: true });
  return sessionCookie(json({ ok: true }), session);
}
