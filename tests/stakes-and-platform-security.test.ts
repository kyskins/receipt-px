import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, Transaction, PublicKey } from "@solana/web3.js";
import type { StakedMatch } from "@prisma/client";
import type { Tx } from "../lib/db";
import {
  computeModifiedDietzRoi as roi,
  payout,
  verdict,
} from "../lib/stakes/roi";
import {
  instruction,
  pdas,
  tokenProgram,
  SolanaEscrowAdapter,
} from "../lib/stakes/adapter";
import {
  recordEvent,
  verifyAndConfirmDeposit,
  validateEscrow,
  validateInstruction,
} from "../lib/stakes/verify";
import { chatText, roundAt, scoreView } from "../lib/b4b/engine";
import { eligibility, SOL } from "../lib/valuation/filter";
import { csvCell } from "../lib/guards";
import { rulesSchema } from "../lib/stakes/settings";

test("Modified Dietz neutralizes deposits and excludes the start boundary", () => {
  const flows = [
    { timestampMs: 50, usdDelta: 1000 },
    { timestampMs: 0, usdDelta: 100 },
  ];
  assert.equal(roi(100, 1100, 0, 100, flows).roiPercent, 0);
  assert.equal(
    roi(100, 1100, 0, 100, flows, 50, true).suspiciousReason,
    "LARGE_MID_MATCH_FLOW",
  );
  assert.equal(
    roi(100, 1, 0, 100, [{ timestampMs: 1, usdDelta: -99 }]).suspiciousReason,
    "EFFECTIVE_CAPITAL_DEPLETED",
  );
  assert.equal(roi(100, 100, 0, 0, []).suspiciousReason, "INVALID_WINDOW");
  assert.equal(
    roi(0, 100, 0, 100, []).suspiciousReason,
    "START_BALANCE_TOO_LOW",
  );
  assert.equal(
    roi(100, Infinity, 0, 100, []).suspiciousReason,
    "NON_FINITE_RESULT",
  );
  assert.equal(
    roi(100, 100, 0, 100, [{ timestampMs: 50, usdDelta: NaN }])
      .suspiciousReason,
    "INVALID_CASHFLOW",
  );
  assert.equal(verdict(1.03, 1), "Draw");
  assert.equal(verdict(1.05, 1), "Draw");
  assert.equal(verdict(-1.06, -1), "OpponentWins");
});
test("raw payout conserves every unit and sandbox defaults are safe", () => {
  for (const o of ["CreatorWins", "OpponentWins", "Draw"] as const) {
    const p = payout("19999999", 333, o);
    assert.equal(
      Object.values(p).reduce((s, x) => s + BigInt(x), 0n),
      39999998n,
    );
    if (o === "Draw") assert.equal(p.claimFeeRaw, "0");
  }
  assert.throws(() => payout("1", 1001, "Draw"));
  assert.throws(() => payout("18446744073709551615", 100, "CreatorWins"));
  assert.equal(rulesSchema.parse({}).network, "SANDBOX");
  assert.equal(rulesSchema.safeParse({ feeBps: 1001 }).success, false);
});
test("risky and illiquid assets never count", () => {
  const good = {
    liquidity: 50000,
    isVerified: true,
    audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true },
    stats24h: { buyVolume: 400 },
  };
  assert.equal(eligibility(SOL, undefined, 50000), null);
  assert.equal(eligibility("a", good, 50000), null);
  assert.equal(eligibility("a", good, 50001), "LOW_LIQUIDITY");
  assert.equal(
    eligibility("a", { ...good, audit: { ...good.audit, isSus: true } }, 50000),
    "RISK",
  );
  assert.equal(
    eligibility("a", { ...good, stats24h: null }, 50000),
    "NO_VOLUME",
  );
  assert.equal(eligibility("a", undefined, 50000), "RISK");
});
const key = () => Keypair.generate().publicKey.toBase58();
const programId = key(),
  p = pdas(programId, "match1"),
  owner = key(),
  opponent = key();
const m = {
  id: "id",
  matchCode: "match1",
  network: "DEVNET",
  status: "JOINING",
  revision: 1,
  programId,
  escrowPda: p.escrow.toBase58(),
  vaultPda: p.vault.toBase58(),
  seedHex: p.id.toString("hex"),
  creatorWallet: owner,
  opponentWallet: opponent,
  expectedOpponent: null,
  mint: key(),
  mintDecimals: 6,
  treasury: key(),
  resolverAuthority: key(),
  feeBps: 333,
  stakeAmountRaw: "19999999",
  joinDeadline: new Date(3000),
  resolveDeadline: new Date(4000),
} as StakedMatch;
test("foreign successful signature, absent canonical accounts and missing signer are rejected", async () => {
  const actor = opponent,
    ix = instruction(m, "OPPONENT", actor).ix;
  const keys = [programId, ...ix.keys.map((k) => k.pubkey.toBase58())];
  const calls = [
    {
      programIdIndex: 0,
      accountKeyIndexes: ix.keys.map((_, i) => i + 1),
      data: ix.data,
    },
  ];
  validateInstruction(m, "OPPONENT", actor, keys, [actor], calls);
  assert.throws(() =>
    validateInstruction(m, "OPPONENT", actor, keys, [owner], calls),
  );
  for (const wrong of [programId, m.escrowPda, m.vaultPda]) {
    assert.throws(() =>
      validateInstruction(
        m,
        "OPPONENT",
        actor,
        keys.map((v) => (v === wrong ? key() : v)),
        [actor],
        calls,
      ),
    );
    const stray = instruction(m, "OPPONENT", actor).ix;
    if (wrong === programId) stray.programId = new PublicKey(key());
    else stray.keys = stray.keys.filter((k) => k.pubkey.toBase58() !== wrong);
    const msg = new Transaction({
      feePayer: new PublicKey(actor),
      recentBlockhash: key(),
    })
      .add(stray)
      .compileMessage();
    const fake = {
      commitment: "confirmed",
      rpc: {
        getTransaction: async () => ({
          meta: { err: null },
          transaction: { signatures: ["signature"], message: msg },
        }),
      },
    } as unknown as SolanaEscrowAdapter;
    await assert.rejects(
      verifyAndConfirmDeposit(
        m,
        "OPPONENT",
        actor,
        "signature",
        undefined,
        fake,
      ),
      /WRONG_/,
    );
  }
});
test("canonical escrow snapshot, exact stake, fee, mint and treasury bind the deposit", () => {
  const e = {
    seedHex: m.seedHex,
    creator: owner,
    opponent,
    expected: null,
    token: tokenProgram.toBase58(),
    mint: m.mint,
    treasury: m.treasury!,
    resolver: m.resolverAuthority!,
    stake: 19999999n,
    fee: 333,
    state: 1,
    claims: [0n, 0n, 0n],
    join: 3n,
    resolve: 4n,
  };
  validateEscrow(m, "OPPONENT", e, 39999998n);
  for (const patch of [
    { stake: 20000000n },
    { fee: 1 },
    { treasury: key() },
    { mint: key() },
    { token: key() },
    { opponent: key() },
    { state: 0 },
    { resolver: key() },
  ])
    assert.throws(() =>
      validateEscrow(m, "OPPONENT", { ...e, ...patch }, 39999998n),
    );
  assert.throws(() => validateEscrow(m, "OPPONENT", e, 39999997n));
});
test("duplicate event or concurrent join cannot advance a second time", async () => {
  let changed = 0;
  const fake = {
    escrowEvent: { createMany: async () => ({ count: 1 }) },
    stakedMatch: { updateMany: async () => ({ count: changed++ ? 0 : 1 }) },
  } as unknown as Tx;
  const settled = await Promise.allSettled(
    ["sig1", "sig2"].map((k) => recordEvent(fake, m, "OPPONENT", k, {})),
  );
  assert.equal(settled.filter((s) => s.status === "fulfilled").length, 1);
  const bad = {
    escrowEvent: { createMany: async () => ({ count: 0 }) },
  } as unknown as Tx;
  await assert.rejects(
    recordEvent(bad, m, "OPPONENT", "sig1", {}),
    /DUPLICATE_SIGNATURE/,
  );
});
test("arena privacy, replay clock and hostile chat or CSV", () => {
  const x = { stack: 32, top: 17, exSol: 10, accuracy: 50, trades: 8 };
  assert.deepEqual(scoreView([x], true), [
    { ...x, stack: null, top: null, exSol: null },
  ]);
  assert.deepEqual(
    [0, 4500, 8000, 11500, 15000, 25000].map(roundAt),
    [0, 1, 2, 3, 4, 4],
  );
  for (const s of [
    "seed phrase",
    "t.me/test",
    "https://x",
    "x\u202E",
    "p\u200Bq",
    "a ".repeat(12),
    "user . com",
    "x".repeat(200),
  ])
    assert.equal(chatText(s), null);
  assert.equal(chatText("GOAT"), "GOAT");
  for (const text of ["=1", "-1", " +1", "@a", "\r=1"])
    assert.ok(csvCell(text).startsWith("\"'"));
});
