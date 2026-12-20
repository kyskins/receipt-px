import test from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { ethereumSigner } from "../lib/ethereum-provider";
import { bitcoinAddress } from "../lib/bitcoin";
import {
  publicTotal,
  summarize,
  usdCents,
  type PortfolioRow,
} from "../lib/portfolio";
import { compare } from "../lib/live";
test("watch-only rows stay private and never change a verified match", () => {
  const verified: PortfolioRow = {
    chain: "ETH",
    verified: true,
    address: "private",
    usd: 12.49,
    incomplete: false,
    assets: [],
  };
  const rows = [verified, { ...verified, verified: false, usd: 500000 }];
  const p = {
    rows,
    usd: summarize(rows, true),
    watchUsd: summarize(rows, false),
    time: "now",
  };
  assert.deepEqual(publicTotal(p), { usd: 12.49, time: "now" });
  assert.equal(p.watchUsd, 500000);
  assert.equal(usdCents(p), "1249");
  assert.equal(compare({ time: "now", cents: ["1249", "1250"] }).winner, 1);
  assert.equal(compare({ time: "now", cents: ["1249", "1250"] }).gap, "0.01");
  rows[0].incomplete = true;
  assert.equal(summarize(rows, true), null);
  assert.throws(() => usdCents({ ...p, usd: null }));
});
test("provider account changes retain all allowed accounts without mixing extensions", async () => {
  const a = Wallet.createRandom().address,
    b = Wallet.createRandom().address;
  let change: ((a?: unknown) => void) | undefined;
  const methods: string[] = [];
  const meta = ethereumSigner("MetaMask", {
    on: (_, fn) => {
      change = fn;
    },
    request: async ({ method }) => {
      methods.push(method);
      return [a, b];
    },
  });
  const phantom = ethereumSigner("Phantom", { request: async () => [b] });
  meta.subscribe(() => {});
  await phantom.connect();
  assert.deepEqual(await meta.connect(true), [a, b]);
  assert.deepEqual(methods, ["wallet_requestPermissions", "eth_accounts"]);
  change?.([b, a, a]);
  assert.deepEqual(meta.accounts(), [b, a]);
  change?.([]);
  assert.deepEqual(meta.accounts(), []);
  assert.deepEqual(phantom.accounts(), [b]);
});
test("watch addresses accept Bitcoin mainnet and reject wrong networks or typos", () => {
  assert(
    bitcoinAddress.safeParse("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa").success,
  );
  assert(
    !bitcoinAddress.safeParse("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb").success,
  );
  assert(
    !bitcoinAddress.safeParse("mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn").success,
  );
});
