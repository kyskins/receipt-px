import "server-only";

import { randomBytes } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import type { NextRequest } from "next/server";
import type { StakedMatch, User, Prisma } from "@prisma/client";
import bs58 from "bs58";
import { z } from "zod";
import { db, atomic, Fault, asJson, type Tx } from "../db";
import { env } from "../env";
import { requireAuth, json, limit } from "../security";
import { verifiedWallets, assertEditable } from "../wallets";
import { valuations, cashflows } from "../valuation/engine";
import {
  SandboxStakeAdapter as credits,
  SolanaEscrowAdapter,
  pdas,
  matchCodeToIdBytes,
  expectedOwner,
} from "./adapter";
import { verifyAndConfirmDeposit, recordEvent } from "./verify";
import { computeModifiedDietzRoi, verdict, payout, type Outcome } from "./roi";
import {
  rulesSchema,
  amounts,
  modes,
  actions,
  type Rules,
  type Action,
} from "./settings";
import { createShow, rules, sideFor } from "../b4b/show";
import { policy, allowed } from "../service";
import { requireDevnetFunds } from "./devnet-funds";
import { faucet, faucetEnabled } from "./faucet";
const cmd = z
  .object({
    mode: z.enum(modes),
    stake: z.int().refine((n) => amounts.includes(n)),
    min: z.number().nonnegative().max(1e12).optional(),
    max: z.number().positive().max(1e12).optional(),
    confirm: z.literal(true),
    invite: z
      .string()
      .regex(/^[a-zA-Z0-9_]{3,20}$/)
      .optional(),
  })
  .strict();
const snapshot = z.object({
  addresses: z.array(z.string()),
  totalUsd: z.number(),
  totalVerifiedUsdt: z.number(),
  at: z.string(),
  recent: z.string(),
});
type Snap = z.infer<typeof snapshot>;
export function gate(r: Rules, req: NextRequest) {
  const e = env();
  if (r.paused) throw new Fault("New matches paused", 403);
  if (r.network === "MAINNET") throw new Fault("Mainnet release locked", 403);
  if (
    r.network === "DEVNET" &&
    (!r.mintEnabled ||
      !e.DEVNET_USDC_MINT ||
      !e.STAKES_PROGRAM_ID ||
      !e.TREASURY_WALLET ||
      !e.RESOLVER_PUBKEY ||
      !e.RESOLVER_SECRET_KEY)
  )
    throw new Fault("Devnet not configured", 503);
  if (r.network === "DEVNET") {
    try {
      const signer = Keypair.fromSecretKey(bs58.decode(e.RESOLVER_SECRET_KEY!));
      if (signer.publicKey.toBase58() !== e.RESOLVER_PUBKEY) throw new Error();
    } catch {
      throw new Fault("Devnet resolver misconfigured", 503);
    }
  }
  if (r.blockedRegions.length) {
    const region =
      e.TRUST_PROXY === "cloudflare"
        ? req.headers.get("cf-ipcountry")
        : e.TRUST_PROXY === "vercel"
          ? req.headers.get("x-vercel-ip-country")
          : null;
    if (
      !region ||
      !/^[A-Z]{2}$/.test(region) ||
      ["XX", "ZZ"].includes(region) ||
      r.blockedRegions.includes(region)
    )
      throw new Fault("Region verification required", 403);
  }
}
function inRange(n: number, min?: number | null, max?: number | null) {
  if (n < (min ?? 0) || n > (max ?? Infinity))
    throw new Fault("Outside balance bracket", 409);
}
async function player(t: Tx, u: User, expected?: string[]) {
  if (!["ACTIVE", "VIP"].includes(u.status) || u.isDemo)
    throw new Fault("Ineligible profile", 403);
  const keys = (await verifiedWallets(t, u.id))
    .map((a) => a.walletAddress)
    .sort();
  if (
    !keys.includes(u.walletAddress) ||
    (expected && keys.join() !== expected.join())
  )
    throw new Fault("Wallet set changed", 409);
  return keys;
}
async function lock(ids: string[], r: Rules) {
  const start = Date.now();
  const values = await valuations(
    ids,
    r.minPoolLiquidityUsd,
    true,
    true,
    r.network !== "SANDBOX",
  );
  return Promise.all(
    values.map(async (v) => {
      const flows = await cashflows(
        v.solanaAddresses,
        start - 7200000,
        start,
        r.minPoolLiquidityUsd,
      ).catch(() => null);
      return {
        addresses: v.addresses,
        totalUsd: v.totalUsd,
        totalVerifiedUsdt: v.totalVerifiedUsdt,
        at: v.at,
        recent: !flows
          ? "UNVERIFIED"
          : flows.reduce((n, x) => n + Math.max(0, x.usdDelta), 0) >
              Math.max(50, v.totalUsd * 0.5)
            ? "RECENT_INFLOW"
            : "OK",
      };
    }),
  );
}
const date = (s: number) =>
  new Date((Math.floor(Date.now() / 1000) + s) * 1000);
async function open(req: NextRequest, body: unknown, u: User) {
  const c = cmd.parse(body),
    r = await rules();
  if (r.network === "DEVNET") u = await escrowUser(u);
  gate(r, req);
  if (c.stake < r.minStake || c.stake > r.maxStake)
    throw new Fault("Stake outside limits");
  if ((c.min ?? 0) > (c.max ?? Infinity)) throw new Fault("Invalid bracket");
  if (r.network === "DEVNET")
    await requireDevnetFunds(
      u.walletAddress,
      env().DEVNET_USDC_MINT!,
      BigInt(c.stake) * 1_000_000n,
    );
  const [snap] = await lock([u.id], r);
  if (c.mode === "STACK_BRACKET") inRange(snap.totalVerifiedUsdt, c.min, c.max);
  const code = randomBytes(16).toString("hex"),
    e = env(),
    sandbox = r.network === "SANDBOX",
    p = sandbox ? null : pdas(e.STAKES_PROGRAM_ID!, code);
  return atomic(async (t) => {
    const authUser = await requireAuth(req, "USER", t),
      user = sandbox ? authUser : await escrowUser(authUser, t);
    if (
      user.id !== u.id ||
      JSON.stringify(await rules(t)) !== JSON.stringify(r)
    )
      throw new Fault("Settings changed", 409);
    await player(t, user, snap.addresses);
    await assertEditable(t, u.id);
    const invited = c.invite
      ? await t.user.findFirst({
          where: {
            usernameNormalized: c.invite.toLowerCase(),
            acceptChallenges: true,
            status: { in: ["ACTIVE", "VIP"] },
            isDemo: false,
          },
        })
      : null;
    if (c.invite && (!invited || invited.id === u.id))
      throw new Fault("Challenge unavailable", 409);
    await t.user.update({
      where: { id: u.id },
      data: { ageConfirmedAt: new Date() },
    });
    const m = await t.stakedMatch.create({
      data: {
        matchCode: code,
        seedHex: matchCodeToIdBytes(code).toString("hex"),
        mode: c.mode,
        creatorId: user.id,
        creatorWallet: user.walletAddress,
        expectedOpponent: invited
          ? sandbox
            ? invited.walletAddress
            : (await escrowUser(invited, t)).walletAddress
          : null,
        stakeAmountRaw: String(BigInt(c.stake) * 1000000n),
        network: r.network,
        feeBps: sandbox ? 0 : r.feeBps,
        mint: sandbox ? "TEST_CREDIT" : e.DEVNET_USDC_MINT!,
        programId: p?.pid.toBase58(),
        escrowPda: p?.escrow.toBase58(),
        vaultPda: p?.vault.toBase58(),
        treasury: sandbox ? null : e.TREASURY_WALLET,
        resolverAuthority: sandbox ? null : e.RESOLVER_PUBKEY,
        joinDeadline: date(600),
        resolveDeadline: date(1800),
        rulesJson: asJson(r),
        lockedValuationJson: asJson([snap]),
        bracketMinUsdt: c.min,
        bracketMaxUsdt: c.max,
        status: sandbox ? "OPEN" : "PENDING",
      },
    });
    if (sandbox) {
      await credits.transfer(
        t,
        u.id,
        m,
        m.stakeAmountRaw,
        -1,
        "Creator deposit",
      );
      await recordEvent(t, m, "CREATOR", "sandbox:" + code + ":creator", {});
    }
    return { id: m.id };
  });
}
async function fund(
  t: Tx,
  m: StakedMatch,
  snaps: Snap[],
  opponentId: string,
  opponentWallet: string,
  signature: string,
) {
  const now = new Date();
  await recordEvent(t, m, "OPPONENT", signature, {
    status: "FUNDED",
    opponentId,
    opponentWallet,
    opponentDepositTx: m.network === "SANDBOX" ? null : signature,
    lockedValuationJson: asJson(snaps),
    fundedAt: now,
    endsAt: new Date(+now + (m.mode === "ROI_DUEL" ? 60000 : 30000)),
  });
  await createShow(
    t,
    [m.creatorId, opponentId],
    snaps.map((s) => s.totalVerifiedUsdt),
    {
      slug: m.matchCode,
      stakeId: m.id,
      startsAt: new Date(+now + (m.mode === "ROI_DUEL" ? 40500 : 10500)),
    },
  );
}
async function join(req: NextRequest, m: StakedMatch, u: User, body: unknown) {
  z.object({ confirm: z.literal(true) })
    .strict()
    .parse(body);
  const r = rulesSchema.parse(m.rulesJson);
  gate({ ...r, paused: false }, req);
  if (m.network !== "SANDBOX") u = await escrowUser(u);
  if (
    m.status !== "OPEN" ||
    m.creatorId === u.id ||
    m.creatorWallet === u.walletAddress ||
    (m.expectedOpponent && m.expectedOpponent !== u.walletAddress) ||
    m.joinDeadline <= new Date()
  )
    throw new Fault("Cannot join this match", 409);
  // Never reserve the opponent slot for a wallet that cannot pay the entry.
  if (m.network === "DEVNET")
    await requireDevnetFunds(u.walletAddress, m.mint, BigInt(m.stakeAmountRaw));
  const snaps = await lock([m.creatorId, u.id], r);
  return atomic(async (t) => {
    const ub = await requireAuth(req, "USER", t),
      ua = await t.user.findUniqueOrThrow({ where: { id: m.creatorId } }),
      b = m.network === "SANDBOX" ? ub : await escrowUser(ub, t),
      a = m.network === "SANDBOX" ? ua : await escrowUser(ua, t);
    if (
      b.id !== u.id ||
      a.walletAddress !== m.creatorWallet ||
      b.walletAddress !== u.walletAddress ||
      m.joinDeadline <= new Date()
    )
      throw new Fault("Join expired", 409);
    await assertEditable(t, b.id);
    const keys = await player(t, a, snaps[0].addresses),
      other = await player(t, b, snaps[1].addresses);
    if (other.some((k) => keys.includes(k)))
      throw new Fault("Shared wallet", 409);
    if (m.mode === "STACK_BRACKET")
      snaps.forEach((v) =>
        inRange(v.totalVerifiedUsdt, m.bracketMinUsdt, m.bracketMaxUsdt),
      );
    await t.user.update({
      where: { id: b.id },
      data: { ageConfirmedAt: new Date() },
    });
    if (m.network === "SANDBOX") {
      await credits.transfer(
        t,
        b.id,
        m,
        m.stakeAmountRaw,
        -1,
        "Opponent deposit",
      );
      await fund(
        t,
        m,
        snaps,
        b.id,
        b.walletAddress,
        "sandbox:" + m.matchCode + ":opponent",
      );
    } else
      await t.stakedMatch.update({
        where: { id: m.id, status: "OPEN", revision: m.revision },
        data: {
          opponentId: b.id,
          opponentWallet: b.walletAddress,
          lockedValuationJson: asJson(snaps),
          status: "JOINING",
          revision: { increment: 1 },
        },
      });
    return { id: m.id };
  });
}
export async function finishMatch(
  t: Tx,
  m: StakedMatch,
  outcome: Outcome,
  final: unknown,
  signature: string,
) {
  if (!m.opponentId || !["FUNDED", "DISPUTED"].includes(m.status))
    throw new Fault("Not funded", 409);
  const shares = payout(m.stakeAmountRaw, m.feeBps, outcome);
  await recordEvent(t, m, "RESOLVE", signature, {
    ...shares,
    status: "RESOLVED",
    outcome,
    finalJson: asJson(final),
  });
  await t.bandBattle.updateMany({
    where: { stakeId: m.id },
    data: { result: sideFor(outcome) },
  });
  if (outcome !== "Draw" && m.network === "SANDBOX") {
    const stake = Number(BigInt(m.stakeAmountRaw) / 1000000n);
    for (const [id, won] of [
      [m.creatorId, outcome === "CreatorWins"],
      [m.opponentId, outcome === "OpponentWins"],
    ] as const)
      await t.user.update({
        where: { id },
        data: {
          stakeWins: { increment: won ? 1 : 0 },
          stakeLosses: { increment: won ? 0 : 1 },
          stakeNetProfitUsd: { increment: won ? stake : -stake },
        },
      });
  }
}
async function settle(m: StakedMatch) {
  if (
    m.status !== "FUNDED" ||
    !m.endsAt ||
    !m.fundedAt ||
    !m.opponentId ||
    m.endsAt > new Date() ||
    m.resolveDeadline < new Date()
  )
    throw new Fault("Not ready", 409);
  const r = rulesSchema.parse(m.rulesJson),
    snaps = snapshot.array().length(2).parse(m.lockedValuationJson);
  const ids = [m.creatorId, m.opponentId];
  let reason: string | null = null,
    final: unknown = snaps,
    scores = snaps.map((v) => v.totalVerifiedUsdt);
  try {
    for (let i = 0; i < 2; i++) {
      const p = await db.user.findUniqueOrThrow({ where: { id: ids[i] } });
      await player(db, p, snaps[i].addresses);
    }
    if (m.network === "DEVNET" && snaps.some((s) => s.recent === "UNVERIFIED"))
      reason = "INCOMPLETE_HISTORY";
    if (snaps.some((s) => s.recent === "RECENT_INFLOW"))
      reason = "RECENT_INFLOW";
    if (m.mode === "ROI_DUEL") {
      const end = await valuations(
        ids,
        r.minPoolLiquidityUsd,
        true,
        true,
        r.network !== "SANDBOX",
      );
      const result = await Promise.all(
        end.map(async (v, i) => {
          const multi =
            m.network === "SANDBOX" &&
            v.solanaAddresses.length !== v.addresses.length;
          if (multi) {
            const start = snaps[i].totalVerifiedUsdt;
            return {
              method: "SANDBOX_BALANCE_CHANGE",
              roiPercent:
                start >= r.minEffectiveCapitalUsd
                  ? (v.totalVerifiedUsdt / start - 1) * 100
                  : null,
              suspiciousReason:
                start >= r.minEffectiveCapitalUsd
                  ? null
                  : "START_BALANCE_TOO_LOW",
              end: v.totalVerifiedUsdt,
            };
          }
          const flow = await cashflows(
            v.solanaAddresses,
            +m.fundedAt!,
            +new Date(v.at),
            r.minPoolLiquidityUsd,
          );
          const roi = computeModifiedDietzRoi(
            snaps[i].totalUsd,
            v.totalUsd,
            +m.fundedAt!,
            +new Date(v.at),
            flow,
            r.minEffectiveCapitalUsd,
            r.disputeOnLargeMidMatchFlow,
          );
          return { ...roi, flow, end: v.totalUsd };
        }),
      );
      final = result;
      reason =
        reason ??
        result.find((x) => x.suspiciousReason)?.suspiciousReason ??
        null;
      scores = result.map((s) => s.roiPercent ?? 0);
    }
  } catch {
    reason = "INCOMPLETE_HISTORY_OR_WALLET_CHANGE";
  }
  if (reason)
    return db.stakedMatch.update({
      where: { id: m.id, status: "FUNDED", revision: m.revision },
      data: {
        status: "DISPUTED",
        reason,
        finalJson: asJson(final),
        revision: { increment: 1 },
      },
    });
  const outcome = verdict(
    scores[0],
    scores[1],
    m.mode === "ROI_DUEL" ? r.drawBandPct : 0.000001,
  );
  if (m.network === "SANDBOX")
    return atomic((t) =>
      finishMatch(t, m, outcome, final, "sandbox:" + m.matchCode + ":resolve"),
    );
  await resolveDevnet(m, outcome, final);
}
export async function resolveDevnet(
  m: StakedMatch,
  outcome: Outcome,
  final: unknown,
) {
  if (m.network !== "DEVNET" || !env().RESOLVER_SECRET_KEY)
    throw new Fault("Devnet resolver offline", 503);
  const signer = Keypair.fromSecretKey(bs58.decode(env().RESOLVER_SECRET_KEY!));
  const adapter = new SolanaEscrowAdapter(m.network);
  const tx = await adapter.build(
    m,
    "RESOLVE",
    signer.publicKey.toBase58(),
    outcome,
  );
  tx.sign(signer);
  const signature = await adapter.rpc.sendRawTransaction(tx.serialize());
  await adapter.rpc.confirmTransaction(
    {
      signature,
      blockhash: tx.recentBlockhash!,
      lastValidBlockHeight: tx.lastValidBlockHeight!,
    },
    "confirmed",
  );
  await verifyAndConfirmDeposit(
    m,
    "RESOLVE",
    signer.publicKey.toBase58(),
    signature,
    outcome,
  );
  await atomic((t) => finishMatch(t, m, outcome, final, signature));
}
export async function tickStakes() {
  const now = new Date();
  const reviewed = await db.stakedMatch.findMany({
    where: {
      network: "DEVNET",
      status: "DISPUTED",
      outcome: { not: null },
      resolveDeadline: { gt: now },
    },
    take: 5,
  });
  await Promise.allSettled(
    reviewed.map(async (m) =>
      resolveDevnet(
        m,
        z.enum(["CreatorWins", "OpponentWins", "Draw"]).parse(m.outcome),
        m.finalJson,
      ),
    ),
  );
  const due = await db.stakedMatch.findMany({
    where: {
      OR: [
        {
          status: "FUNDED",
          endsAt: { lte: now },
          resolveDeadline: { gt: now },
        },
        { network: "SANDBOX", status: "OPEN", joinDeadline: { lt: now } },
        {
          network: "SANDBOX",
          status: { in: ["DISPUTED", "FUNDED"] },
          resolveDeadline: { lt: now },
        },
      ],
    },
    take: 8,
    orderBy: { endsAt: "asc" },
  });
  await Promise.allSettled(
    due.map((m) =>
      m.status === "FUNDED" && m.resolveDeadline > now
        ? settle(m)
        : transition(
            m,
            m.status === "OPEN" ? "CANCEL" : "TIMEOUT_REFUND",
            m.creatorWallet,
          ),
    ),
  );
  await db.stakedMatch.updateMany({
    where: { status: "PENDING", resolveDeadline: { lt: now } },
    data: { status: "CANCELLED", revision: { increment: 1 } },
  });
}
function allowedAction(
  m: StakedMatch,
  op: Action,
  actor: string,
  verify = false,
) {
  if (op === "RESOLVE") throw new Fault("Resolver only", 403);
  if (op !== "TIMEOUT_REFUND" && expectedOwner(m, op) !== actor)
    throw new Fault("Wrong account", 403);
  const terminal = ["RESOLVED", "CANCELLED", "TIMEOUT_REFUNDED"].includes(
    m.status,
  );
  const raw =
    op === "CLAIM_CREATOR"
      ? m.claimCreatorRaw
      : op === "CLAIM_OPPONENT"
        ? m.claimOpponentRaw
        : m.claimFeeRaw;
  if (
    (op === "CREATOR" && m.status === "PENDING") ||
    (op === "OPPONENT" && m.status === "JOINING") ||
    (op === "CANCEL" &&
      ["OPEN", "JOINING"].includes(m.status) &&
      (m.joinDeadline < new Date() || m.network === "SANDBOX" || verify)) ||
    (op === "TIMEOUT_REFUND" &&
      ["OPEN", "JOINING", "FUNDED", "DISPUTED"].includes(m.status) &&
      m.resolveDeadline < new Date()) ||
    (op.startsWith("CLAIM_") && terminal && BigInt(raw) > 0)
  )
    return;
  throw new Fault("Action unavailable", 409);
}
async function transition(
  m: StakedMatch,
  op: Action,
  actor: string,
  tx?: string,
) {
  allowedAction(m, op, actor, true);
  const sandbox = m.network === "SANDBOX";
  if (!sandbox && !tx) throw new Fault("Transaction required", 409);
  if (!sandbox) await verifyAndConfirmDeposit(m, op, actor, tx!);
  const refreshed =
    op === "OPPONENT"
      ? await lock([m.creatorId, m.opponentId!], rulesSchema.parse(m.rulesJson))
      : null;
  const sig = sandbox ? "sandbox:" + m.matchCode + ":" + op : tx!;
  return atomic(async (t) => {
    let patch: Prisma.StakedMatchUncheckedUpdateManyInput = {};
    if (op === "CREATOR") patch = { status: "OPEN", creatorDepositTx: sig };
    else if (op === "OPPONENT") {
      const snaps = snapshot.array().length(2).parse(m.lockedValuationJson);
      const values = refreshed ?? snaps;
      await fund(t, m, values, m.opponentId!, actor, sig);
      if (
        values.some(
          (v, i) =>
            v.addresses.join() !== snaps[i].addresses.join() ||
            (m.mode === "STACK_BRACKET" &&
              (v.totalVerifiedUsdt < Number(m.bracketMinUsdt ?? 0) ||
                v.totalVerifiedUsdt > Number(m.bracketMaxUsdt ?? Infinity))),
        )
      )
        await t.stakedMatch.update({
          where: { id: m.id },
          data: { status: "DISPUTED", reason: "LOCK_CHANGED" },
        });
      return;
    } else if (op === "CANCEL" || op === "TIMEOUT_REFUND") {
      const both = m.status === "FUNDED" || m.status === "DISPUTED";
      patch = {
        status: both ? "TIMEOUT_REFUNDED" : "CANCELLED",
        claimCreatorRaw: m.stakeAmountRaw,
        claimOpponentRaw: both ? m.stakeAmountRaw : "0",
        timeoutRefundTx: op === "TIMEOUT_REFUND" ? sig : null,
      };
      if (both)
        await t.bandBattle.updateMany({
          where: { stakeId: m.id },
          data: { result: "Refund" },
        });
    } else {
      const creator = op === "CLAIM_CREATOR";
      if (sandbox)
        await credits.transfer(
          t,
          creator ? m.creatorId : m.opponentId!,
          m,
          creator ? m.claimCreatorRaw : m.claimOpponentRaw,
          1,
          "Claim",
        );
      patch = creator
        ? { claimCreatorRaw: "0", claimCreatorTx: sig }
        : op === "CLAIM_OPPONENT"
          ? { claimOpponentRaw: "0", claimOpponentTx: sig }
          : { claimFeeRaw: "0", claimFeeTx: sig };
    }
    await recordEvent(t, m, op, sig, patch);
  });
}
async function escrowUser(user: User, t: Tx = db) {
  if (
    !user.primarySolanaWallet ||
    !(await t.chainConfig.count({
      where: { id: "solana", isEnabled: true, supportsEscrow: true },
    })) ||
    !(await verifiedWallets(t, user.id)).some(
      (w) =>
        w.chainFamily === "SOLANA" &&
        w.walletAddress === user.primarySolanaWallet,
    )
  )
    throw new Fault("Solana escrow requires a linked Solana wallet", 409);
  return { ...user, walletAddress: user.primarySolanaWallet };
}
export async function stakeApi(
  req: NextRequest,
  parts: string[],
  body: unknown,
) {
  const user = await requireAuth(req),
    [, id, op] = parts;
  await limit("stake:" + user.id, req.method === "GET" ? 100 : 40);
  if (id === "faucet" && parts.length === 2) {
    const current = await rules();
    if (!faucetEnabled(current.network))
      throw new Fault("Devnet faucet disabled", 403);
    allowed(await policy(), "battles");
    gate(current, req);
    return faucet(req, await escrowUser(user), body);
  }
  if (req.method === "GET" && !id) {
    const rows = await db.stakedMatch.findMany({
      where: {
        NOT: { matchCode: { startsWith: "practice-" } },
        OR: [
          { creatorId: user.id },
          { opponentId: user.id },
          {
            status: "OPEN",
            creator: { isDemo: false, status: { in: ["ACTIVE", "VIP"] } },
            OR: [
              { expectedOpponent: null },
              {
                expectedOpponent: {
                  in: [
                    user.walletAddress,
                    ...(user.primarySolanaWallet
                      ? [user.primarySolanaWallet]
                      : []),
                  ],
                },
              },
            ],
          },
          { treasury: user.walletAddress },
          {
            status: { in: ["DISPUTED", "FUNDED"] },
            resolveDeadline: { lt: new Date() },
          },
        ],
      },
      include: {
        creator: { select: { username: true, status: true } },
        opponent: { select: { username: true, status: true } },
      },
      take: 80,
      orderBy: { createdAt: "desc" },
    });
    const r = await rules();
    return json({
      network: r.network,
      faucetEnabled: !r.paused && r.mintEnabled && faucetEnabled(r.network),
      feeBps: r.network === "SANDBOX" ? 0 : r.feeBps,
      paused: r.paused,
      credits: user.sandboxCredits,
      devnetMint:
        r.network === "DEVNET" ? (env().DEVNET_USDC_MINT ?? null) : null,
      minStake: r.minStake,
      maxStake: r.maxStake,
      matches: rows.map((m) => {
        const available = actions.filter((a) => {
          try {
            allowedAction(
              m,
              a,
              m.network === "SANDBOX"
                ? user.walletAddress
                : (user.primarySolanaWallet ?? ""),
            );
            return true;
          } catch {
            return false;
          }
        });
        const mine = m.creatorId === user.id || m.opponentId === user.id;
        const snapshots = snapshot.array().safeParse(m.lockedValuationJson);
        return {
          id: m.id,
          slug: m.matchCode,
          creator: ["ACTIVE", "VIP"].includes(m.creator.status)
            ? m.creator.username
            : null,
          opponent:
            m.opponent && ["ACTIVE", "VIP"].includes(m.opponent.status)
              ? m.opponent.username
              : null,
          mode: m.mode,
          network: m.network,
          status: m.status,
          amount: String(BigInt(m.stakeAmountRaw) / 1000000n),
          fee: m.feeBps,
          outcome: m.outcome,
          reason: m.reason,
          min: m.bracketMinUsdt,
          max: m.bracketMaxUsdt,
          entryExpired: m.joinDeadline <= new Date(),
          joinDeadline: m.joinDeadline,
          resolveDeadline: m.resolveDeadline,
          endsAt: m.endsAt,
          actions: available,
          join: !mine && m.status === "OPEN" && m.joinDeadline > new Date(),
          recent:
            mine && snapshots.success
              ? snapshots.data.map((v) => v.recent)
              : [],
        };
      }),
    });
  }
  if (req.method !== "POST" || parts.length > 3)
    throw new Fault("Not found", 404);
  if (!id || op === "join") allowed(await policy(), "battles");
  if (!id) return json(await open(req, body, user));
  const m = await db.stakedMatch.findUniqueOrThrow({ where: { id } });
  if (op === "join") return json(await join(req, m, user, body));
  if (op === "settle") {
    if (![m.creatorId, m.opponentId].includes(user.id))
      throw new Fault("Members only", 403);
    await settle(m);
    return json({ ok: true });
  }
  const a =
    op === "cancel"
      ? "CANCEL"
      : z.object({ action: z.enum(actions) }).parse(body).action;
  const signer =
    m.network === "SANDBOX"
      ? user.walletAddress
      : (await escrowUser(user)).walletAddress;
  if (op === "prepare") {
    if (a === "CREATOR" || a === "OPPONENT") {
      const current = await rules();
      if (current.network !== "DEVNET")
        throw new Fault("Devnet entries disabled", 403);
      gate(current, req);
    }
    if (["CREATOR", "OPPONENT"].includes(a) && m.joinDeadline <= new Date())
      throw new Fault("Entry expired", 409);
    if (m.network !== "DEVNET") throw new Fault("Devnet only", 403);
    allowedAction(m, a, signer);
    const deposit = a === "CREATOR" || a === "OPPONENT";
    await requireDevnetFunds(
      signer,
      m.mint,
      deposit ? BigInt(m.stakeAmountRaw) : 0n,
    );
    const tx = await new SolanaEscrowAdapter(m.network).build(m, a, signer);
    return json({
      wallet: signer,
      transaction: tx
        .serialize({ requireAllSignatures: false })
        .toString("base64"),
    });
  }
  if (!["claim", "cancel", "verify-tx", "timeout"].includes(op))
    throw new Fault("Not found", 404);
  const sig =
    m.network === "SANDBOX"
      ? undefined
      : z
          .object({
            txSignature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/),
          })
          .parse(body).txSignature;
  await transition(m, a, signer, sig);
  return json({ ok: true });
}
