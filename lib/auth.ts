import "server-only";
import { NextRequest } from "next/server";
import { z } from "zod";
import { walletAddress } from "./wallet";
import { families, type Challenge } from "./chains/types";
import { registry } from "./chains/registry";
import { freshChallenge } from "./chains/proofs";
import { asJson } from "./db";
import { verifyMessage, getAddress, isHex } from "viem";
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
const args = z
  .object({
    chainFamily: z.enum(families).default("SOLANA"),
    network: z.string().max(40).optional(),
    intent: z.enum(["LOGIN", "LINK"]).optional(),
    address: z.string().max(100).optional(),
    publicKey: z.string().max(100).optional(),
  })
  .strict();
const verification = args.extend({
  nonce: z.string().regex(/^[a-f0-9]{64}$/),
  signature: z.string().min(2).max(8192),
  ref: z.string().max(40).optional(),
  provider: z.string().trim().max(64).optional(),
  format: z.enum(["siws", "ocms-v0", "ocms-v1"]).optional(),
  proof: z.unknown().optional(),
});
export async function auth(req: NextRequest, path: string, body: unknown) {
  const info = metadata(req),
    token = req.cookies.get(sessionName)?.value;
  if (path === "GET auth/me") {
    const s = await validateSession(token);
    if (!s) return json(null);
    const { walletAddress, role, id } = s.user;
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
      primarySolanaWallet: s.user.primarySolanaWallet,
      ...(s.user.primarySolanaWallet &&
      (await db.chainConfig.count({
        where: { id: "solana", isEnabled: true, supportsValuation: true },
      }))
        ? await balance(s.user.primarySolanaWallet)
        : { sol: null }),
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
  const issuing = path.endsWith("/nonce");
  if (!/^POST (?:auth|wallets\/(?:auth|link))\/(nonce|verify)$/.test(path))
    throw new Fault("Not found", 404);
  await limit("siwx:" + info.ip, 50);
  const verify = issuing ? null : verification.parse(body),
    a = verify ?? args.parse(body);
  const linking =
    path.startsWith("POST wallets/link/") || (issuing && a.intent === "LINK");
  const intent = linking ? "LINK" : "LOGIN";
  if (a.intent && intent !== a.intent) throw new Fault("Invalid intent");
  const actor = await validateSession(token),
    link = linking ? actor : null;
  if (linking && (!link || link.viewAsId))
    throw new Fault("Sign in first", 401);
  if (actor) await limit("siwx-user:" + actor.userId, 40);
  const family = a.chainFamily,
    adapter = registry[family],
    raw = a.address ?? a.publicKey ?? "";
  const pendingTon = issuing && family === "TON" && !raw;
  if (a.publicKey && a.address) throw new Fault("One address required");
  let identity;
  try {
    identity = pendingTon
      ? { addressCanonical: "", displayAddress: "" }
      : adapter.normalize(raw.trim());
  } catch {
    throw new Fault("Invalid address or network");
  }
  const publicKey = identity.addressCanonical;
  if (family === "SOLANA") walletAddress.parse(publicKey);
  const pair = { chainFamily: family, addressCanonical: publicKey };
  if (
    await db.blockedWallet.findUnique({
      where: { chainFamily_addressCanonical: pair },
    })
  )
    throw new Fault("Wallet blocked", 403);
  const row = verify
    ? await db.walletNonce.findUnique({ where: { nonce: verify.nonce } })
    : null;
  const network =
    a.network ??
    row?.network ??
    (family === "SOLANA"
      ? env().SIWS_CHAIN_ID
      : family === "EVM"
        ? "ethereum"
        : family.toLowerCase());
  const sol = family === "SOLANA";
  if (sol && network !== env().SIWS_CHAIN_ID)
    throw new Fault("Wallet network mismatch", 401);
  const id = sol ? "solana" : network;
  const chains = await db.chainConfig.findMany({
    where: { chainFamily: family, isEnabled: true, isTestnet: false },
    orderBy: { sortOrder: "asc" },
  });
  const chain = chains.find((x) => x.id === id && x.supportsAuth);
  if (!chain) throw new Fault("Network sign-in disabled", 403);
  const issuedAt = row?.createdAt ?? new Date(),
    expirationTime = new Date(+issuedAt + 300000),
    nonce = verify?.nonce ?? secret();
  const challenge: Challenge = {
    address: publicKey,
    network,
    origin: env().APP_ORIGIN,
    chainId: chain.chainIdNumeric ?? undefined,
    issuedAt,
    expirationTime,
    nonce,
    linkTo: link?.user.walletAddress,
  };
  const { message, input } = adapter.auth.challenge(challenge);
  const payloadJson = asJson({
    domain: new URL(challenge.origin).host,
    uri: challenge.origin,
    message,
    linkTo: challenge.linkTo,
    ...(input ?? {}),
  });
  if (!verify) {
    await db.walletNonce.create({
      data: {
        ...pair,
        walletAddress: publicKey,
        nonce,
        network,
        intent,
        purpose: intent,
        linkSessionId: link?.id,
        linkUserId: link?.userId,
        payloadJson,
        createdAt: issuedAt,
        expiresAt: expirationTime,
      },
    });
    return json({ nonce, input, message, network, issuedAt, expirationTime });
  }
  const stored = z
    .object({
      uri: z.string(),
      message: z.string(),
      linkTo: z.string().optional(),
    })
    .safeParse(row?.payloadJson);
  if (
    !row ||
    !freshChallenge(row) ||
    row.chainFamily !== family ||
    row.network !== network ||
    row.purpose !== intent ||
    row.intent !== intent ||
    row.linkSessionId !== (link?.id ?? null) ||
    row.linkUserId !== (link?.userId ?? null) ||
    (row.addressCanonical !== publicKey &&
      !(family === "TON" && row.addressCanonical === "")) ||
    !stored.success ||
    stored.data.uri !== challenge.origin ||
    stored.data.message !== message ||
    stored.data.linkTo !== challenge.linkTo
  )
    throw new Fault("Expired or invalid challenge", 401);
  if (
    !(await adapter.auth
      .verify(challenge, verify.signature, sol ? verify.format : verify.proof)
      .catch(() => false))
  )
    throw new Fault(
      family === "BITCOIN"
        ? "Unsupported Bitcoin proof or invalid signature"
        : "Invalid signature",
      401,
    );
  const contract =
    family === "EVM" &&
    isHex(verify.signature) &&
    !(await verifyMessage({
      address: getAddress(publicKey),
      message,
      signature: verify.signature,
    }).catch(() => false));
  const ref = verify.ref,
    providerName = verify.provider ?? "Other";
  const provider = z
    .enum(["PHANTOM", "BACKPACK", "SOLFLARE", "LEDGER", "METAMASK", "OTHER"])
    .catch("OTHER")
    .parse(providerName.toUpperCase());
  const fields = {
    ...pair,
    chain: contract ? "EIP1271:" + network : family,
    displayAddress: identity.displayAddress,
    providerName,
    walletProvider: provider,
    enabledNetworks: contract ? [network] : chains.map((c) => c.id),
    verifiedAt: new Date(),
    loginEnabled: true,
  };
  const session = newSession();
  const result = await atomic(async (t) => {
    const used = await t.walletNonce.updateMany({
      where: { nonce, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date(), ...pair, walletAddress: publicKey },
    });
    if (used.count !== 1) throw new Fault("Nonce used", 401);
    if (
      await t.blockedWallet.findUnique({ where: { walletAddress: publicKey } })
    )
      throw new Fault("Wallet blocked", 403);
    if (
      !(await t.chainConfig.count({
        where: {
          id,
          isEnabled: true,
          supportsAuth: true,
          updatedAt: chain.updatedAt,
        },
      }))
    )
      throw new Fault("Network changed", 409);
    const linked = await t.linkedWallet.findUnique({
      where: { walletAddress: publicKey },
      include: { user: true },
    });
    if (linked && linked.chain !== fields.chain)
      throw new Fault("Account belongs to another network", 409);
    if (link) {
      const live = await validateSession(token, t);
      if (
        !live ||
        live.id !== link.id ||
        live.viewAsId ||
        live.user.walletAddress !== link.user.walletAddress
      )
        throw new Fault("Session changed", 403);
      if (
        linked &&
        !linked.loginEnabled &&
        linked.userId === live.userId &&
        linked.isVerified
      ) {
        await t.linkedWallet.update({ where: { id: linked.id }, data: fields });
        return true;
      }
      if (linked || env().ADMIN_WALLETS.includes(publicKey))
        throw new Fault(
          "Wallet already linked or reserved. Unlink it in the original profile or contact support.",
          409,
        );
      const count = await ensureCapacity(t, live.userId, live.user.tier);
      await t.user.update({
        where: { id: live.userId },
        data: {
          cachedBalanceAt: null,
          cachedBalanceUsdt: null,
          ...(sol && !live.user.primarySolanaWallet
            ? { primarySolanaWallet: publicKey }
            : {}),
        },
      });
      await t.portfolioAddress.deleteMany({
        where: {
          userId: live.userId,
          chain: sol
            ? "SOL"
            : family === "EVM"
              ? "ETH"
              : family === "BITCOIN"
                ? "BTC"
                : family,
          address: publicKey,
          verified: false,
        },
      });
      await t.linkedWallet.create({
        data: {
          userId: live.userId,
          walletAddress: publicKey,
          isVerified: true,
          ...fields,
        },
      });
      await evaluateAndAward(t, live.userId, "MULTI_WALLET", count >= 1);
      return true;
    }
    const old = linked?.user;
    if (linked && !linked.loginEnabled)
      throw new Fault(
        "Sign in with the original wallet, then confirm this link in Profile",
        409,
      );
    if (linked && !linked.isVerified) return false;
    if (linked)
      await t.linkedWallet.update({
        where: { id: linked.id },
        data: { lastUsedAt: new Date(), ...fields },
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
            primarySolanaWallet: sol ? publicKey : null,
            linkedWallets: {
              create: {
                walletAddress: publicKey,
                isPrimary: true,
                isVerified: true,
                ...fields,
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
      data: {
        kind: "LOGIN",
        userId: user.id,
        detail: sol ? "SIWS · Ed25519" : family + " · " + network,
      },
    });
    return true;
  });
  if (!result) throw new Fault("Account restricted", 403);
  if (link) return json({ ok: true });
  return sessionCookie(json({ ok: true, address: publicKey }), session);
}
