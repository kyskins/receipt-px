import { mock, sampleA, sampleB } from "./fixtures";
import { compare, formatSol } from "../lib/live";
import test from "node:test";
import assert from "node:assert/strict";
import { createSignInMessageText } from "@solana/wallet-standard-util";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { walletAddress, verifySignature } from "../lib/wallet";
import { inputFor } from "../lib/siws";
import {
  lab,
  stamp,
  defaults,
  duel,
  options,
  address,
  round,
} from "../lib/model";
const at = new Date("2026-01-06T12:00:00Z");
const a = mock(sampleA, "7d", at),
  b = mock(sampleB, "7d", at);
test("only valid public keys, no small-order signers", () => {
  assert(!address.safeParse("a").success);
  assert(!walletAddress.safeParse("1".repeat(32)).success);
  assert(address.safeParse(sampleA).success);
});
test("SIWS binds domain, address and nonce to the signature", () => {
  const kp = nacl.sign.keyPair(),
    addr = bs58.encode(kp.publicKey);
  const input = inputFor(
    "https://example.com",
    addr,
    "e".repeat(64),
    at,
    new Date(+at + 300000),
  );
  const message = createSignInMessageText(input),
    sig = nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey);
  assert(
    walletAddress.safeParse(addr).success &&
      verifySignature(message, addr, sig),
  );
  assert(
    !verifySignature(message.replaceAll("example.com", "localhost"), addr, sig),
  );
  assert(
    !verifySignature(message.replace(input.nonce, "a".repeat(64)), addr, sig),
  );
});
test("simulated filters and amounts reconcile", () => {
  const m = mock(sampleA, "7d", at, { excludeSol: true, hideDust: true });
  assert.equal(m.total, m.exSol);
  assert.equal(round(m.realized! + m.unrealized!), m.total);
  assert(!m.coins.some((c) => c.dust || c.symbol === "SOL"));
  assert(
    mock(sampleA, "7d", at, { mode: "MEME_ONLY" }).coins.every((c) => c.meme),
  );
});
test("duel is symmetric with missing data or limited samples", () => {
  const x = { ...a, trades: 2, win: null, funder: "same" },
    y = { ...b, funder: "same" };
  const r = duel(x, y),
    s = duel(y, x);
  assert.equal(r.scoreA, s.scoreB);
  assert.equal(r.winnerWallet, s.winnerWallet);
  assert(
    r.flagsJson.includes("Shared funding source") &&
      r.flagsJson.includes("Fewer than 5 trades"),
  );
  assert.equal(duel(a, a).winnerWallet, null);
});
test("stamp thresholds and scam flags", () => {
  assert.equal(
    stamp({ ...a, roi: 90, win: 75, drawdown: 10, trades: 100 }),
    "GODMODE",
  );
  assert.equal(stamp({ ...a, roi: -51, flags: [] }), "EXIT LIQUIDITY");
  assert.equal(
    stamp({ ...a, roi: -1, flags: ["Flagged position"] }),
    "RUG MAGNET",
  );
  assert(
    !options.safeParse({ ...defaults, weights: [10, 10, 10, 10] }).success,
  );
});
test("fee lab compares two cost bases and per-sale costs", () => {
  const f = lab(1, 0.2, 5, 1, true),
    w = lab(1, 0.2, 5, 1, false);
  assert.equal(f.cost, 132);
  assert.equal(w.cost, 156);
  assert.equal(f.fees, w.fees);
  assert.equal(round(f.fees), 23.8);
  assert.equal(round(f.net), 456.2);
});

test("Band4Band settles exact lamports even beyond JS safe integers", () => {
  const r = compare({
    slot: 1,
    time: "",
    lamports: ["9007199254740993", "9007199254740992"],
  });
  assert.equal(r.winner, 0);
  assert.equal(r.gap, "0.000000001");
  assert.equal(formatSol("1000000000"), "1.00");
  assert.equal(
    compare({ slot: 1, time: "", lamports: ["0", "0"] }).winner,
    null,
  );
});
