import { expect } from "chai";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AnchorProvider } from "@coral-xyz/anchor";
import { LiteSVM, FailedTransactionMetadata } from "litesvm";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import { pdas, discriminator, instruction } from "../../../lib/stakes/adapter";
import { decodeEscrow } from "../../../lib/stakes/verify";
import type { StakedMatch } from "@prisma/client";
import type { Action } from "../../../lib/stakes/settings";
import type { Outcome } from "../../../lib/stakes/roi";

const classic = process.env.PX_CLASSIC === "1";
const lite = process.env.PX_LITESVM === "1";
if (
  !lite &&
  !/^http:\/\/(localhost|127\.0\.0\.1):8899\/?$/.test(
    process.env.ANCHOR_PROVIDER_URL ?? "",
  )
)
  throw Error("Tests require localnet");
const provider = lite ? null : AnchorProvider.env(),
  vm = lite ? new LiteSVM() : null;
const admin = provider
  ? (provider.wallet as { payer: Keypair }).payer
  : Keypair.generate();
const [creator, rival, third, resolver, treasury, mint] = Array.from(
  { length: 6 },
  () => Keypair.generate(),
);
const programId = "6CMvuQ1UEHcXTWgdWPMr3iprZ1wwjGN12eGGa8KRacaQ";
const pid = new PublicKey(programId),
  loader = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"),
  programData = PublicKey.findProgramAddressSync([pid.toBuffer()], loader)[0];
const { config, allowed } = pdas(programId, "config");
const meta = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({
  pubkey,
  isSigner,
  isWritable,
});
const adminMeta = meta(admin.publicKey, true, true),
  sys = meta(SystemProgram.programId);
const raw = (
  name: string,
  keys: ReturnType<typeof meta>[],
  data = Buffer.alloc(0),
) =>
  new TransactionInstruction({
    programId: pid,
    keys,
    data: Buffer.concat([discriminator("global:" + name), data]),
  });
// Only test-fixture setup uses these fixed SPL layouts. Deposits use the server adapter.
const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);
const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
);
const associated = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);
const ata = (k: Keypair) =>
  PublicKey.findProgramAddressSync(
    [
      k.publicKey.toBuffer(),
      TOKEN_PROGRAM_ID.toBuffer(),
      mint.publicKey.toBuffer(),
    ],
    associated,
  )[0];
const amount = (x: bigint) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(x);
  return bytes;
};
const freeze = (frozen: boolean) =>
  new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [meta(ata(creator), true), meta(mint.publicKey), adminMeta],
    data: Buffer.from([frozen ? 10 : 11]),
  });
let sequence = 0;
async function send(
  ix: TransactionInstruction | TransactionInstruction[],
  ...extra: Keypair[]
) {
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 450000 + ++sequence }),
    ...(Array.isArray(ix) ? ix : [ix]),
  );
  if (!vm)
    return provider!.sendAndConfirm(tx, extra, { commitment: "confirmed" });
  tx.recentBlockhash = vm.latestBlockhash();
  tx.feePayer = admin.publicKey;
  tx.sign(admin, ...extra);
  const result = vm.sendTransaction(tx);
  if (result instanceof FailedTransactionMetadata)
    throw Error(
      result.meta().logs().join("\n") + " " + result.err().toString(),
    );
}
async function data(k: PublicKey) {
  const info = vm
    ? vm.getAccount(k)
    : await provider!.connection.getAccountInfo(k, "confirmed");
  return info ? Buffer.from(info.data) : null;
}
async function now() {
  if (vm) return Number(vm.getClock().unixTimestamp);
  const c = provider!.connection;
  return (
    (await c.getBlockTime(await c.getSlot("confirmed"))) ??
    Math.floor(Date.now() / 1000)
  );
}
async function advance(end: Date) {
  if (vm) {
    const clock = vm.getClock();
    clock.unixTimestamp = BigInt(+end / 1000 + 1);
    vm.setClock(clock);
    return;
  }
  while ((await now()) <= +end / 1000)
    await new Promise((r) => setTimeout(r, 500));
}
async function createMint(k: Keypair, fee = false) {
  const program = fee ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const space = fee ? 278 : 82;
  const authority = admin.publicKey.toBuffer();
  const op = (data: Buffer) =>
    new TransactionInstruction({
      programId: program,
      keys: [meta(k.publicKey, true)],
      data,
    });
  const init = op(
    Buffer.concat([
      Buffer.from([20, 6]),
      authority,
      Buffer.from([1]),
      authority,
    ]),
  );
  const transferFee = op(
    Buffer.concat([
      Buffer.from([26, 0, 1]),
      authority,
      Buffer.from([1]),
      authority,
      Buffer.from([100, 0]),
      amount(10n),
    ]),
  );
  await send(
    [
      SystemProgram.createAccount({
        fromPubkey: admin.publicKey,
        newAccountPubkey: k.publicKey,
        space,
        lamports: 10000000,
        programId: program,
      }),
      ...(fee ? [transferFee] : []),
      init,
    ],
    k,
  );
}
const allow = (k: Keypair, on = true) =>
  send(
    raw(
      "set_allowed_mint",
      [
        adminMeta,
        meta(config),
        meta(k.publicKey),
        meta(allowed(k.publicKey), true),
        sys,
      ],
      Buffer.from([Number(on)]),
    ),
  );
const pause = (on: boolean) =>
  send(
    raw(
      "set_paused",
      [adminMeta, meta(config, true)],
      Buffer.from([Number(on)]),
    ),
  );
async function match(short = false) {
  const n = await now();
  return {
    matchCode: randomUUID(),
    programId,
    creatorWallet: creator.publicKey.toString(),
    opponentWallet: rival.publicKey.toString(),
    expectedOpponent: rival.publicKey.toString(),
    resolverAuthority: resolver.publicKey.toString(),
    treasury: treasury.publicKey.toString(),
    mint: mint.publicKey.toString(),
    stakeAmountRaw: "19999999",
    feeBps: 333,
    joinDeadline: new Date((n + (short ? 7 : 90)) * 1000),
    resolveDeadline: new Date((n + (short ? 12 : 150)) * 1000),
  } as StakedMatch;
}
function call(
  m: StakedMatch,
  op: Action,
  k: Keypair,
  outcome?: Outcome,
  to?: PublicKey,
) {
  // Deliberately bypass client-side signer checks to exercise on-chain constraints.
  const actor = k.publicKey.toString();
  const local = {
    ...m,
    ...(op === "OPPONENT"
      ? { opponentWallet: actor }
      : op === "RESOLVE"
        ? { resolverAuthority: actor }
        : {}),
  };
  const a = instruction(local, op, actor, outcome).ix;
  const ix = new TransactionInstruction({
    programId: pid,
    keys: a.keys.map((o) => ({
      ...o,
      pubkey: new PublicKey(o.pubkey.toBytes()),
    })),
    data: a.data,
  });
  if (to) ix.keys[4].pubkey = to;
  return send(ix, k);
}
function close(m: StakedMatch) {
  const p = pdas(programId, m.matchCode);
  return send(
    raw("close_match", [
      meta(creator.publicKey, true, true),
      meta(p.escrow, true),
      meta(mint.publicKey),
      meta(p.vault, true),
      meta(ata(creator), true),
      meta(TOKEN_PROGRAM_ID),
    ]),
    creator,
  );
}
describe(lite ? "b4b-escrow SBF / LiteSVM" : "b4b-escrow / localnet", () => {
  before(async () => {
    if (vm) {
      vm.addProgramWithLoader(
        pid,
        readFileSync(
          resolve(
            __dirname,
            process.env.PX_SBF ?? (classic
              ? "../../../target/classic/b4b_escrow.so"
              : "../../../target/deploy/b4b_escrow.so"),
          ),
        ),
        loader,
      );
      // Reproduce the upgrade authority set by the local validator at genesis.
      const state = vm.getAccount(programData)!;
      state.data[12] = 1;
      state.data.set(admin.publicKey.toBytes(), 13);
      vm.setAccount(programData, state);
      vm.airdrop(admin.publicKey, 10000000000n);
    }
    await send(
      raw(
        "init_config",
        [adminMeta, meta(config, true), meta(pid), meta(programData), sys],
        Buffer.concat([
          resolver.publicKey.toBuffer(),
          treasury.publicKey.toBuffer(),
          Buffer.from([232, 3]),
        ]),
      ),
    );
    await createMint(mint);
    for (const k of [creator, rival, third, treasury])
      await send([
        SystemProgram.transfer({
          fromPubkey: admin.publicKey,
          toPubkey: k.publicKey,
          lamports: 100000000,
        }),
        new TransactionInstruction({
          programId: associated,
          keys: [
            adminMeta,
            meta(ata(k), true),
            meta(k.publicKey),
            meta(mint.publicKey),
            sys,
            meta(TOKEN_PROGRAM_ID),
          ],
          data: Buffer.from([1]),
        }),
        new TransactionInstruction({
          programId: TOKEN_PROGRAM_ID,
          keys: [meta(mint.publicKey, true), meta(ata(k), true), adminMeta],
          data: Buffer.concat([Buffer.from([7]), amount(300000000n)]),
        }),
      ]);
  });
  if (classic) {
    it("rejects an arbitrary 6-decimal SPL mint in a release build", async () => {
      await assert.rejects(allow(mint), /MintNotAllowed/);
    });
    return;
  }
  it("rejects transfer fees, disabled mint, self-match and excessive fee", async () => {
    const fee = Keypair.generate();
    await createMint(fee, true);
    await assert.rejects(allow(fee), /UnexpectedDepositAmount/);
    await allow(mint, false);
    const m = await match();
    await assert.rejects(call(m, "CREATOR", creator), /MintNotAllowed/);
    await allow(mint);
    await assert.rejects(
      call({ ...m, feeBps: 1001 }, "CREATOR", creator),
      /FeeTooHigh/,
    );
    await assert.rejects(
      call({ ...m, expectedOpponent: m.creatorWallet }, "CREATOR", creator),
      /SelfMatchNotAllowed/,
    );
  });
  it("rejects sniping, double join, false resolver, early refunds and wrong or duplicate claims", async () => {
    const m = await match(),
      p = pdas(programId, m.matchCode);
    await call(m, "CREATOR", creator);
    await assert.rejects(call(m, "CANCEL", creator), /CannotCancelYet/);
    await assert.rejects(call(m, "OPPONENT", creator), /SelfMatchNotAllowed/);
    await assert.rejects(call(m, "OPPONENT", third), /WrongOpponent/);
    await call(m, "OPPONENT", rival);
    await assert.rejects(call(m, "OPPONENT", rival), /InvalidStatus/);
    await assert.rejects(
      call(m, "RESOLVE", third, "CreatorWins"),
      /ConstraintHasOne/,
    );
    await assert.rejects(
      call(m, "TIMEOUT_REFUND", third),
      /ResolveWindowActive/,
    );
    await call(m, "RESOLVE", resolver, "CreatorWins");
    const e = decodeEscrow((await data(p.escrow))!);
    expect(e.claims).to.deep.equal([
      39999998n - (39999998n * 333n) / 10000n,
      0n,
      (39999998n * 333n) / 10000n,
    ]);
    await assert.rejects(close(m), /UnclaimedFundsRemain/);
    await assert.rejects(
      call(m, "CLAIM_CREATOR", creator, undefined, ata(rival)),
      /WrongRecipient/,
    );
    await call(m, "CLAIM_CREATOR", creator);
    await assert.rejects(call(m, "CLAIM_CREATOR", creator), /NothingToClaim/);
    await call(m, "CLAIM_TREASURY", treasury);
    expect((await data(p.vault))!.readBigUInt64LE(64)).to.equal(0n);
    await close(m);
    expect(await data(p.escrow)).to.equal(null);
    expect(await data(p.vault)).to.equal(null);
    expect(await data(p.used)).not.to.equal(null);
    await assert.rejects(
      call(m, "CREATOR", creator),
      /already in use|custom program error: 0x0/i,
    );
  });
  it("keeps exits open during pause, supports permissionless timeout, isolates frozen recipients", async () => {
    const m = await match(true),
      unmatched = await match(true);
    await call(m, "CREATOR", creator);
    await call(unmatched, "CREATOR", creator);
    await pause(true);
    await assert.rejects(
      call(await match(), "CREATOR", creator),
      /ProtocolPaused/,
    );
    await assert.rejects(call(m, "OPPONENT", rival), /ProtocolPaused/);
    await pause(false);
    await allow(mint, false);
    await assert.rejects(call(m, "OPPONENT", rival), /MintNotAllowed/);
    await allow(mint);
    await call(m, "OPPONENT", rival);
    await pause(true);
    await advance(unmatched.resolveDeadline);
    await assert.rejects(
      call(m, "RESOLVE", resolver, "Draw"),
      /ResolveWindowExpired/,
    );
    await call(unmatched, "CANCEL", creator);
    await call(unmatched, "CLAIM_CREATOR", creator);
    await close(unmatched);
    await call(m, "TIMEOUT_REFUND", third);
    await send(freeze(true));
    await assert.rejects(call(m, "CLAIM_CREATOR", creator));
    await call(m, "CLAIM_OPPONENT", rival);
    await send(freeze(false));
    await call(m, "CLAIM_CREATOR", creator);
    await close(m);
    await pause(false);
  });
});
