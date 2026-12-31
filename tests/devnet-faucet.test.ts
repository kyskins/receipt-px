import test from "node:test";
import assert from "node:assert/strict";
import {
  Keypair,
  SystemInstruction,
  Transaction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  grantInstructions,
  grantState,
  GRANT_INTERVAL,
  GRANT_SOL,
  GRANT_TOKENS,
} from "../lib/stakes/faucet-transfer";
import { tokenAccount, tokenProgram } from "../lib/stakes/adapter";

test("One distributor signature grants 100 TEST SPL and 0.01 Devnet SOL to the same wallet", () => {
  const source = Keypair.generate(),
    target = Keypair.generate().publicKey,
    mint = Keypair.generate().publicKey;
  const instructions = grantInstructions(source.publicKey, target, mint);
  assert.equal(instructions.length, 3);
  const [create, transfer, sol] = instructions;
  const native = SystemInstruction.decodeTransfer(sol);
  assert(native.fromPubkey.equals(source.publicKey));
  assert(native.toPubkey.equals(target));
  assert.equal(native.lamports, 10_000_000n);
  assert.equal(GRANT_SOL, Number(native.lamports) / LAMPORTS_PER_SOL);
  const destination = tokenAccount(target, mint);
  assert.equal(
    create.programId.toString(),
    "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  );
  assert.equal(create.data[0], 1);
  assert(create.keys[1].pubkey.equals(destination));
  assert(create.keys[2].pubkey.equals(target));
  assert(transfer.programId.equals(tokenProgram));
  assert.equal(transfer.data[0], 12);
  assert.equal(transfer.data.readBigUInt64LE(1), 100_000_000n);
  assert.equal(transfer.data[9], 6);
  assert.equal(GRANT_TOKENS, 100);
  assert.equal(GRANT_INTERVAL, 86_400_000);
  assert.deepEqual(
    transfer.keys.map((k) => k.pubkey.toString()),
    [
      tokenAccount(source.publicKey, mint),
      mint,
      destination,
      source.publicKey,
    ].map(String),
  );
  const tx = new Transaction({
    feePayer: source.publicKey,
    recentBlockhash: Keypair.generate().publicKey.toBase58(),
  }).add(...instructions);
  tx.sign(source);
  assert(tx.verifySignatures());
  assert.equal(tx.signatures.length, 1);
  assert(tx.signatures[0].publicKey.equals(source.publicKey));
  assert.equal(Transaction.from(tx.serialize()).instructions.length, 3);
});

test("Devnet grant keeps an ambiguous delivery pending while the blockhash is valid", () => {
  assert.equal(grantState(null, false), "pending");
  assert.equal(
    grantState({ err: null, confirmationStatus: "processed" }, false),
    "pending",
  );
  assert.equal(
    grantState({ err: null, confirmationStatus: "confirmed" }, false),
    "confirmed",
  );
  assert.equal(
    grantState({ err: null, confirmationStatus: "finalized" }, true),
    "confirmed",
  );
  assert.equal(
    grantState(
      { err: "InsufficientFunds", confirmationStatus: "finalized" },
      false,
    ),
    "failed",
  );
  assert.equal(grantState(null, true), "failed");
});
