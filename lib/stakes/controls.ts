import "server-only";
import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { z } from "zod";
import type { NextRequest } from "next/server";
import { requireAuth, json, metadata } from "../security";
import { env } from "../env";
import { atomic, asJson, Fault, db } from "../db";
import { rules } from "../b4b/show";
import {
  discriminator,
  pdas,
  SolanaEscrowAdapter,
  tokenProgram,
} from "./adapter";
const request = z
  .object({
    reason: z.string().trim().min(3).max(240),
    control: z.enum(["paused", "mintEnabled"]),
    enabled: z.boolean(),
    signature: z
      .string()
      .regex(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/)
      .optional(),
  })
  .strict();
export async function devnetControls(req: NextRequest, body: unknown) {
  const u = await requireAuth(req, "SUPER_ADMIN");
  if (req.method !== "POST") throw new Fault("POST required", 405);
  const { reason, control, enabled, signature } = request.parse(body);
  const e = env();
  if (!e.STAKES_PROGRAM_ID || !e.DEVNET_USDC_MINT)
    throw new Fault("Devnet not configured", 503);
  const { rpc } = new SolanaEscrowAdapter("DEVNET"),
    p = pdas(e.STAKES_PROGRAM_ID, "config"),
    admin = new PublicKey(u.walletAddress),
    mint = new PublicKey(e.DEVNET_USDC_MINT);
  const isPause = control === "paused",
    allowed = p.allowed(mint);
  const key = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({
    pubkey,
    isWritable,
    isSigner,
  });
  const ix = new TransactionInstruction({
    programId: p.pid,
    keys: [
      key(admin, true, true),
      key(p.config, isPause),
      ...(isPause
        ? []
        : [key(mint), key(allowed, true), key(SystemProgram.programId)]),
    ],
    data: Buffer.concat([
      discriminator("global:" + (isPause ? "set_paused" : "set_allowed_mint")),
      Buffer.from([Number(enabled)]),
    ]),
  });
  let slot = 0;
  if (signature) {
    const tx = await rpc.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (
      !tx?.meta ||
      tx.meta.err !== null ||
      tx.transaction.signatures[0] !== signature
    )
      throw new Fault("TX_NOT_CONFIRMED", 409);
    const msg = tx.transaction.message,
      keys = msg.getAccountKeys({
        accountKeysFromLookups: tx.meta.loadedAddresses,
      });
    if (
      !msg.compiledInstructions.some(
        (x) =>
          keys.get(x.programIdIndex)?.equals(p.pid) &&
          Buffer.from(x.data).equals(ix.data) &&
          msg.isAccountSigner(x.accountKeyIndexes[0]) &&
          x.accountKeyIndexes.length === ix.keys.length &&
          ix.keys.every((k, i) =>
            keys.get(x.accountKeyIndexes[i])?.equals(k.pubkey),
          ),
      )
    )
      throw new Fault("Wrong control transaction", 409);
    slot = tx.slot;
  }
  const [cfg, entry, token] = await rpc.getMultipleAccountsInfo(
    [p.config, allowed, mint],
    { commitment: "confirmed", minContextSlot: slot },
  );
  if (
    !cfg?.owner.equals(p.pid) ||
    !cfg.data.subarray(0, 8).equals(discriminator("account:Config")) ||
    !cfg.data.subarray(8, 40).equals(admin.toBuffer())
  )
    throw new Fault("Program administrator signature required", 403);
  if (
    !isPause &&
    (!token?.owner.equals(tokenProgram) ||
      token.data[44] !== 6 ||
      (entry &&
        (!entry.owner.equals(p.pid) ||
          !entry.data
            .subarray(0, 8)
            .equals(discriminator("account:AllowedMint")) ||
          !entry.data.subarray(8, 40).equals(mint.toBuffer()))))
  )
    throw new Fault("Invalid classic mint", 409);
  const value = isPause ? cfg.data[106] === 1 : entry?.data[40] === 1;
  if (!signature) {
    if ((await rules(db))[control] !== enabled)
      throw new Fault("Save server rules first", 409);
    if (value === enabled) throw new Fault("Already synchronized", 409);
    const tx = new Transaction({
      feePayer: admin,
      ...(await rpc.getLatestBlockhash("confirmed")),
    }).add(ix);
    return json({
      wallet: u.walletAddress,
      transaction: tx
        .serialize({ requireAllSignatures: false })
        .toString("base64"),
    });
  }
  if (value !== enabled) throw new Fault("Program setting mismatch", 409);
  await atomic(async (t) => {
    const actor = await requireAuth(req, "SUPER_ADMIN", t);
    if (actor.id !== u.id || actor.walletAddress !== u.walletAddress)
      throw new Fault("Session changed", 403);
    const targetId = signature;
    if (
      await t.auditLog.findFirst({
        where: { targetId, action: "DEVNET_CONTROL" },
      })
    )
      throw new Fault("Already confirmed", 409);
    await t.auditLog.create({
      data: {
        ...metadata(req),
        actorId: actor.id,
        action: "DEVNET_CONTROL",
        targetId,
        targetType: control,
        reason,
        beforeJson: asJson({ source: "Devnet", program: e.STAKES_PROGRAM_ID }),
        afterJson: asJson({
          slot,
          enabled,
          mint: isPause ? null : e.DEVNET_USDC_MINT,
        }),
      },
    });
  });
  return json({ ok: true });
}
