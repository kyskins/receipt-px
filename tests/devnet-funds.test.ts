import assert from "node:assert/strict";
import test from "node:test";
import { Keypair, SystemProgram } from "@solana/web3.js";
import { tokenAccount, tokenProgram } from "../lib/stakes/adapter";
import {
  readDevnetFunds,
  requireDevnetFunds,
} from "../lib/stakes/devnet-funds";

const owner = Keypair.generate().publicKey;
const mint = Keypair.generate().publicKey;
const stake = 20_000_000n;
function balances(lamports: number, tokens: bigint, state = 1) {
  const data = Buffer.alloc(165);
  mint.toBuffer().copy(data);
  owner.toBuffer().copy(data, 32);
  data.writeBigUInt64LE(tokens, 64);
  data[108] = state;
  return {
    async getMultipleAccountsInfo(keys: (typeof owner)[]) {
      assert.deepEqual(keys, [owner, tokenAccount(owner, mint)]);
      const wallet = {
        executable: false,
        data: Buffer.alloc(0),
        owner: SystemProgram.programId,
        lamports,
      };
      return [
        lamports ? wallet : null,
        { ...wallet, data, owner: tokenProgram, lamports: 2039280 },
      ];
    },
  };
}
test("A faucet-funded SPL account cannot pay the opponent's SOL fee", async () => {
  const rpc = balances(0, 100_000_000n);
  assert.deepEqual(await readDevnetFunds(rpc, owner, mint), {
    lamports: 0,
    tokens: 100_000_000n,
    hasFee: false,
  });
  await assert.rejects(
    requireDevnetFunds(String(owner), String(mint), stake, rpc),
    /Insufficient Devnet SOL/,
  );
  await requireDevnetFunds(
    String(owner),
    String(mint),
    stake,
    balances(1_000_000, stake),
  );
});
test("Devnet checks raw token units, frozen accounts and withdrawals separately", async () => {
  for (const rpc of [
    balances(1_000_000, stake - 1n),
    balances(1_000_000, stake, 2),
  ]) {
    await assert.rejects(
      requireDevnetFunds(String(owner), String(mint), stake, rpc),
      /Insufficient TEST SPL/,
    );
  }
  await requireDevnetFunds(
    String(owner),
    String(mint),
    0n,
    balances(1_000_000, 0n),
  );
  await assert.rejects(
    requireDevnetFunds(String(owner), String(mint), stake, {
      async getMultipleAccountsInfo() {
        throw Error("rpc unavailable");
      },
    }),
    /balance check unavailable/,
  );
});
