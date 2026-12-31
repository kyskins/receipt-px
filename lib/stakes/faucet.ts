import "server-only";
import {
  Keypair,
  PublicKey,
  Transaction,
  type Connection,
} from "@solana/web3.js";
import type { DevnetGrant, User } from "@prisma/client";
import type { NextRequest } from "next/server";
import bs58 from "bs58";
import { z } from "zod";
import { atomic, db, Fault, type Tx } from "../db";
import { readDevnetFunds } from "./devnet-funds";
import { env } from "../env";
import { json, limit, sessionName, validateSession } from "../security";
import {
  pdas,
  tokenProgram,
  tokenAccount,
  discriminator,
  SolanaEscrowAdapter,
} from "./adapter";
import {
  DEVNET_GENESIS,
  grantInstructions,
  grantState,
  GRANT_INTERVAL,
  GRANT_LAMPORTS,
  GRANT_SOL,
  GRANT_RAW,
  GRANT_TOKENS,
} from "./faucet-transfer";

export function faucetEnabled(network: string) {
  const e = env();
  return (
    network === "DEVNET" &&
    e.SIWS_CHAIN_ID === "solana:devnet" &&
    !e.STAKES_MAINNET_ENABLED &&
    !!e.DEVNET_FAUCET_SECRET_KEY &&
    !!e.DEVNET_USDC_MINT &&
    !!e.STAKES_PROGRAM_ID
  );
}
function recent(t: Tx, user: User, mint: string) {
  return t.devnetGrant.findFirst({
    where: {
      mint,
      OR: [{ userId: user.id }, { wallet: user.walletAddress }],
      createdAt: { gt: new Date(Date.now() - GRANT_INTERVAL) },
      status: { in: ["pending", "confirmed"] },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function reconcile(rpc: Connection, grant: DevnetGrant) {
  if (grant.status !== "pending") return grant;
  // Check expiry before looking up the signature. Never open a second payout
  // on a timeout while the first signed transaction can still land.
  const expired =
    Date.now() - grant.createdAt.getTime() > 60000 &&
    (await rpc.getBlockHeight("finalized")) > grant.lastValidBlockHeight;
  const result = await rpc.getSignatureStatuses([grant.signature], {
    searchTransactionHistory: true,
  });
  const status = grantState(result.value[0], expired);
  if (status === "pending") return grant;
  await db.devnetGrant.updateMany({
    where: { signature: grant.signature, status: "pending" },
    data: { status },
  });
  return db.devnetGrant.findUniqueOrThrow({
    where: { signature: grant.signature },
  });
}

async function distribute(
  rpc: Connection,
  user: User,
  mint: PublicKey,
  owner: PublicKey,
) {
  const e = env();
  const payer = Keypair.fromSecretKey(bs58.decode(e.DEVNET_FAUCET_SECRET_KEY!));
  const source = payer.publicKey;
  const p = pdas(e.STAKES_PROGRAM_ID!, "config");
  const [token, bank, allowed, config, distributor, destination] =
    await rpc.getMultipleAccountsInfo([
      mint,
      tokenAccount(source, mint),
      p.allowed(mint),
      p.config,
      source,
      tokenAccount(owner, mint),
    ]);
  if (
    !token?.owner.equals(tokenProgram) ||
    token.data[44] !== 6 ||
    !config?.owner.equals(p.pid) ||
    !config.data.subarray(0, 8).equals(discriminator("account:Config")) ||
    config.data[106] !== 0 ||
    !allowed?.owner.equals(p.pid) ||
    !allowed.data.subarray(0, 8).equals(discriminator("account:AllowedMint")) ||
    !allowed.data.subarray(8, 40).equals(mint.toBuffer()) ||
    allowed.data[40] !== 1 ||
    [8, 40, 72].some((offset) =>
      config.data.subarray(offset, offset + 32).equals(source.toBuffer()),
    ) ||
    token.data.subarray(4, 36).equals(source.toBuffer()) ||
    source.equals(owner)
  )
    throw new Fault("Devnet faucet configuration mismatch", 503);
  if (
    !bank?.owner.equals(tokenProgram) ||
    bank.data.readBigUInt64LE(64) < GRANT_RAW
  )
    throw new Fault("Test token supply is empty", 503);
  const block = await rpc.getLatestBlockhash();
  const tx = new Transaction({ feePayer: source, ...block }).add(
    ...grantInstructions(source, owner, mint),
  );
  // Include rent for new token accounts and keep the distributor rent-exempt.
  const [fee, reserve, rent] = await Promise.all([
    rpc.getFeeForMessage(tx.compileMessage(), "confirmed"),
    rpc.getMinimumBalanceForRentExemption(0),
    destination?.owner.equals(tokenProgram)
      ? 0
      : rpc.getMinimumBalanceForRentExemption(165),
  ]);
  if (fee.value === null)
    throw new Fault("Devnet fee unavailable. Retry shortly.", 503);
  if (
    !distributor ||
    distributor.lamports < GRANT_LAMPORTS + fee.value + reserve + rent
  )
    throw new Fault(
      "Faucet needs more Devnet SOL. Please contact the host.",
      503,
    );
  tx.sign(payer);
  const signature = bs58.encode(tx.signature!);
  const grant = await atomic(async (t) => {
    if (await recent(t, user, mint.toBase58()))
      throw new Fault("Test tokens already requested", 429);
    return t.devnetGrant.create({
      data: {
        userId: user.id,
        wallet: owner.toBase58(),
        mint: mint.toBase58(),
        signature,
        lastValidBlockHeight: block.lastValidBlockHeight,
      },
    });
  });
  try {
    await rpc.sendRawTransaction(tx.serialize(), {
      maxRetries: 3,
      preflightCommitment: "confirmed",
    });
  } catch {
    // RPC delivery is ambiguous. The browser polls the already saved signature.
  }
  return grant;
}

export async function faucet(req: NextRequest, user: User, body: unknown) {
  const session = await validateSession(req.cookies.get(sessionName)?.value);
  if (
    !session ||
    session.userId !== user.id ||
    session.viewAsId ||
    session.signedWallet !== user.walletAddress ||
    user.isDemo
  )
    throw new Fault("Sign in with the primary wallet", 403);
  const post = req.method === "POST";
  if (post) {
    z.object({}).strict().parse(body);
    await limit("devnet-grant:" + user.id, 5);
    await limit("devnet-grant:global", 30);
  } else await limit("devnet-status:" + user.id, 35);
  const e = env(),
    owner = new PublicKey(user.walletAddress),
    mint = new PublicKey(e.DEVNET_USDC_MINT!);
  const { rpc } = new SolanaEscrowAdapter("DEVNET");
  if ((await rpc.getGenesisHash()) !== DEVNET_GENESIS)
    throw new Fault("Devnet network mismatch", 503);
  const previous = await recent(db, user, mint.toBase58());
  let grant = previous ? await reconcile(rpc, previous) : null;
  if (post) {
    if (grant && grant.status !== "failed")
      throw new Fault("Test tokens already requested", 429);
    grant = await distribute(rpc, user, mint, owner);
  }
  const mine = grant?.wallet === user.walletAddress && grant.userId === user.id;
  const funds = await readDevnetFunds(rpc, owner, mint).catch(() => null);
  return json({
    amount: GRANT_TOKENS,
    solAmount: GRANT_SOL,
    balance: funds ? Number(funds.tokens) / 1e6 : null,
    devnetSol: funds ? funds.lamports / 1e9 : null,
    hasFee: funds?.hasFee ?? null,
    status: grant?.status ?? "ready",
    signature: mine && grant ? grant.signature : null,
    nextAt:
      grant && grant.status !== "failed"
        ? grant.createdAt.getTime() + GRANT_INTERVAL
        : null,
  });
}
