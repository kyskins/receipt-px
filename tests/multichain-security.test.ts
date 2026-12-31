import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { TronWeb } from "tronweb";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { Address } from "@ton/core";
import {
  normalizeAddress,
  detectChainFromAddress,
} from "../lib/chains/address";
import { adapters, freshChallenge } from "../lib/chains/proofs";
import { families, type Challenge, type RawAsset } from "../lib/chains/types";
import {
  score,
  summarize,
  SingleFlight,
  type Policy,
  type Row,
} from "../lib/valuation/scoring";
import { readApi } from "../lib/chains/providers/http";
import { vectors } from "./multi-vectors";
const origin = "https://example.org";
test("Canonical EVM, TON, TRON and case-sensitive Solana, reject non-mainnet addresses", () => {
  const w = Wallet.createRandom(),
    id = normalizeAddress("EVM", w.address);
  assert.deepEqual(id, normalizeAddress("EVM", w.address.toLowerCase()));
  assert.deepEqual(detectChainFromAddress(w.address), ["EVM"]);
  assert.throws(() =>
    normalizeAddress("EVM", "0xAb00000000000000000000000000000000000000"),
  );
  const a = Address.parse("0:" + "ab".repeat(32));
  for (const bounceable of [true, false])
    assert.equal(
      normalizeAddress("TON", a.toString({ bounceable })).addressCanonical,
      a.toRawString(),
    );
  assert.throws(() => normalizeAddress("TON", a.toString({ testOnly: true })));
  const t = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
  assert.equal(
    normalizeAddress("TRON", TronWeb.address.toHex(t)).addressCanonical,
    t,
  );
  const s = bs58.encode(nacl.sign.keyPair().publicKey);
  assert.equal(normalizeAddress("SOLANA", s).addressCanonical, s);
  assert.throws(() =>
    normalizeAddress("BITCOIN", "mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn"),
  );
  for (const family of families)
    assert.throws(() => normalizeAddress(family, "invalid"));
});
for (const family of families)
  test(
    family +
      " rejects replay, expiration, different domain, challenge and signer",
    async () => {
      const v = vectors()[family];
      const now = Date.now(),
        createdAt = new Date(now),
        expiresAt = new Date(now + 300000);
      const c: Challenge = {
        origin,
        address: v.address,
        network: family === "SOLANA" ? "solana:mainnet" : family.toLowerCase(),
        chainId: 1,
        issuedAt: createdAt,
        expirationTime: expiresAt,
        nonce: "123abcde".repeat(8),
      };
      const adapter = adapters[family];
      const { signature, proof } = await v.sign(
        adapter.challenge(c).message,
        origin,
      );
      const verify = (d: Partial<Challenge>, p = proof) =>
        adapter.verify({ ...c, ...d }, signature, p).catch(() => false);
      assert(await verify({}));
      assert(!(await verify({ origin: "https://wrong.example" })));
      assert(!(await verify({ address: vectors()[family].address })));
      assert(!(await verify({ nonce: "a".repeat(64) })));
      if (family === "SOLANA")
        assert(!(await verify({ network: "solana:devnet" })));
      if (family === "TON") {
        assert(!(await verify({}, { ...proof, timestamp: 1 })));
        assert(!(await verify({}, { ...proof, payload: "invalid" })));
      }
      const row = { createdAt, expiresAt, usedAt: null };
      assert(freshChallenge(row));
      assert(!freshChallenge({ ...row, usedAt: createdAt }));
      assert(!freshChallenge(row, +expiresAt));
    },
  );
test("Contract identity, moderation, mempool and duplicate protection across networks", () => {
  const p: Policy = {
    chainId: "base",
    family: "EVM",
    min: 25000,
    stables: new Map([["correct", { symbol: "USDT", decimals: 6 }]]),
    moderation: new Map(),
  };
  const fake: RawAsset = {
    symbol: "USDT",
    balanceRaw: "9007199254740993000",
    decimals: 6,
    assetStandard: "ERC20",
    contractOrMint: "fake",
    priceUsd: "1",
    liquidityUsd: 0,
    trusted: true,
  };
  const check = (over: Partial<RawAsset>) =>
    score({ ...fake, ...over }, p, { USDT: "0.99" });
  const one = check({ contractOrMint: "correct", balanceRaw: "1000000" });
  assert.equal(one.usdt, "1");
  assert.equal(
    score(
      {
        ...fake,
        contractOrMint: "correct",
        balanceRaw: "1000000",
        priceUsd: undefined,
      },
      p,
      {},
    ).usdt,
    "1",
  );
  assert.equal(check({ symbol: "TOKEN" }).excludeReason, "LOW_LIQUIDITY");
  assert.equal(
    check({ liquidityUsd: 1e9, volume24h: 1e8 }).excludeReason,
    "UNVERIFIED_CONTRACT",
  );
  const row: Row = {
    family: "EVM",
    address: "account",
    chainId: "base",
    items: [one, one, check({})],
    at: "",
    partial: false,
  };
  const out = summarize([row, row, { ...row, chainId: "ethereum" }], []);
  assert.equal(out.totalVerifiedUsdt, 2);
  assert.equal(out.excludedAssets.length, 2);
  p.moderation.set("correct", "HIDDEN");
  assert.equal(check({ contractOrMint: "correct" }).usdt, "0");
  assert.equal(
    check({ balanceRaw: "-42", excludeReason: "UNCONFIRMED_MEMPOOL" }).usdt,
    "0",
  );
  assert.throws(() => check({ balanceRaw: "1e900" }));
});
test("50 concurrent reads share a flight and a failed TRON adapter leaves a partial portfolio", async () => {
  const f = new SingleFlight();
  let calls = 0;
  const mock = async () => {
    calls++;
    return 1;
  };
  await Promise.all(Array.from({ length: 50 }, () => f.run("wallet", mock)));
  assert.equal(calls, 1);
  const r = await Promise.allSettled([
    mock(),
    f.run("tron", async () => {
      throw Error("500");
    }),
  ]);
  const out = summarize(
    [
      {
        chainId: "base",
        family: "EVM",
        address: "a",
        items: [],
        partial: false,
        at: "",
      },
    ],
    r[1].status === "rejected" ? ["tron"] : [],
  );
  assert.deepEqual(out.networks, ["base"]);
  assert(out.hasPartialData);
  assert.deepEqual(out.partialErrors, ["tron"]);
});
test("Whole-number quotes stay usable while raw values beyond Number.MAX_SAFE_INTEGER stay exact", async () => {
  const previous = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response('{"fee":1,"large":9007199254740993,"little":0.25}');
    assert.deepEqual(await readApi("https://example.org"), {
      fee: 1,
      large: 9007199254740993n,
      little: 0.25,
    });
  } finally {
    globalThis.fetch = previous;
  }
});

function sampleChallenge(address: string, network: string): Challenge {
  return {
    origin,
    address,
    network,
    issuedAt: new Date(),
    expirationTime: new Date(Date.now() + 300000),
    nonce: "12345678".repeat(8),
  };
}
test("EIP-1271 requires matching RPC chain and the contract's exact success result", async () => {
  const saved = process.env.EVM_RPC_URLS_JSON,
    original = globalThis.fetch;
  const c = {
    ...sampleChallenge(Wallet.createRandom().address, "base"),
    chainId: 8453,
  };
  const calls: string[] = [];
  let chain = "0x2105",
    result = "0x1626ba7e" + "0".repeat(56);
  try {
    process.env.EVM_RPC_URLS_JSON = JSON.stringify({
      base: "https://rpc.example.org",
    });
    globalThis.fetch = async (url, init) => {
      assert.equal(url, "https://rpc.example.org");
      const { method, params } = JSON.parse(String(init?.body));
      calls.push(method);
      if (method === "eth_call") {
        assert.equal(params[0].to, c.address);
        assert.match(params[0].data, /^0x1626ba7e/);
      }
      return Response.json({
        result: method === "eth_chainId" ? chain : result,
      });
    };
    assert(await adapters.EVM.verify(c, "0x1234"));
    assert.deepEqual(calls, ["eth_chainId", "eth_call"]);
    result = "0xffffffff" + "0".repeat(56);
    assert(!(await adapters.EVM.verify(c, "0x1234")));
    chain = "0x1";
    assert(!(await adapters.EVM.verify(c, "0x1234")));
    assert.equal(calls.at(-1), "eth_chainId");
  } finally {
    globalThis.fetch = original;
    if (saved === undefined) delete process.env.EVM_RPC_URLS_JSON;
    else process.env.EVM_RPC_URLS_JSON = saved;
  }
});
test("Bitcoin BIP-322 verifies wrapped SegWit and Taproot messages against their own addresses", async () => {
  const { initEccLib, payments } = await import("bitcoinjs-lib");
  const ecc = await import("@bitcoinerlab/secp256k1");
  const { ECPairFactory } = await import("ecpair");
  const { Signer } = await import("bip322-js");
  initEccLib(ecc);
  const key = ECPairFactory(ecc).makeRandom();
  const wrapped = payments.p2sh({
    redeem: payments.p2wpkh({ pubkey: key.publicKey }),
  }).address!;
  const taproot = payments.p2tr({
    internalPubkey: key.publicKey.slice(1),
  }).address!;
  for (const address of [wrapped, taproot]) {
    const c = sampleChallenge(address, "bitcoin");
    const sig = Signer.sign(
      key.toWIF(),
      address,
      adapters.BITCOIN.challenge(c).message,
    );
    assert.equal(
      normalizeAddress("BITCOIN", address).addressCanonical,
      address,
    );
    assert(await adapters.BITCOIN.verify(c, sig));
    assert(
      !(await adapters.BITCOIN.verify({ ...c, nonce: "0".repeat(64) }, sig)),
    );
  }
});
