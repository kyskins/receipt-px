import test from "node:test";
import assert from "node:assert/strict";
import { balanceBatch } from "../lib/chains/providers/evm-balance";
import { publicTotal, usdCents } from "../lib/portfolio";
import { score, summarize } from "../lib/valuation/scoring";

const chain = { chainIdNumeric: 1, nativeSymbol: "ETH" };
const address = "0x" + "11".repeat(20);
const stable = {
  contractOrMint: "0x" + "22".repeat(20),
  symbol: "USDC",
  decimals: 6,
};
const results = [
  {
    jsonrpc: "2.0",
    id: 2,
    result: "0x" + (2_500_000).toString(16).padStart(64, "0"),
  },
  { jsonrpc: "2.0", id: 0, result: "0x1" },
  { jsonrpc: "2.0", id: 1, result: "0x" + (10n ** 18n).toString(16) },
];
test("RPC portfolio reads native coins and allowlisted ERC-20s by response ID, retaining partial status", async () => {
  const assets = await balanceBatch(
    "https://example.org",
    chain,
    address,
    [stable],
    async (_, __, body) => {
      assert.deepEqual((body as { params: unknown }[])[2].params, [
        {
          to: stable.contractOrMint,
          data: "0x70a08231" + "0".repeat(24) + address.slice(2),
        },
        "latest",
      ]);
      return results;
    },
  );
  const policy = {
    chainId: "ethereum",
    family: "EVM",
    min: 0,
    stables: new Map([[stable.contractOrMint, stable]]),
    moderation: new Map(),
  };
  const items = assets.map((a) =>
    score(a, policy, { ETH: "3000", USDC: "1", USDT: "1" }),
  );
  const partial = items.some((a) => a.excludeReason === "INDEXER_OFFLINE");
  const total = summarize(
    [
      {
        family: "EVM",
        chainId: "ethereum",
        address,
        items,
        partial,
        at: "now",
      },
    ],
    [],
  );
  assert.equal(total.totalUsd, 3002.5);
  assert.equal(total.hasPartialData, true);
  const portfolio = {
    rows: [],
    usd: null,
    limitedUsd: total.totalUsd,
    watchUsd: 9000,
    time: "now",
  };
  assert.deepEqual(publicTotal(portfolio), {
    usd: 3002.5,
    time: "now",
    limited: true,
  });
  assert.throws(() => usdCents(portfolio));
  assert.deepEqual(publicTotal({ ...portfolio, limitedUsd: undefined }), {
    usd: null,
    time: "now",
  });
});
test("wrong chain, incomplete, duplicate or malformed replies are not treated as zero", async () => {
  for (const rows of [
    results.slice(1),
    [results[0], results[0], results[2]],
    [results[0], { ...results[1], result: "0x89" }, results[2]],
    [{ ...results[0], result: "0x0" }, ...results.slice(1)],
    [{ ...results[0], error: {} }, ...results.slice(1)],
  ])
    await assert.rejects(
      balanceBatch(
        "https://example.org",
        chain,
        address,
        [stable],
        async () => rows,
      ),
    );
});
