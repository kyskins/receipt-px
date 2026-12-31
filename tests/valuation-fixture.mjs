// Preload only in an isolated local integration server. Refuse all unexpected traffic.
if (
  process.env.PX_DISPOSABLE_TEST !== "1" ||
  new URL(process.env.DATABASE_URL).hostname !== "127.0.0.1" ||
  process.env.HOSTNAME !== "127.0.0.1" ||
  ![
    "http://localhost:3197/px_multichain_test",
    "http://127.0.0.1:3197/px_multichain_test",
    "http://localhost:3111/receipt_px",
  ].includes(
    process.env.APP_ORIGIN + new URL(process.env.DATABASE_URL).pathname,
  )
)
  throw Error("Test server required");
const local = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (["localhost", "127.0.0.1"].includes(url.hostname))
    return local(input, init);
  if (url.hostname === "api.jup.ag" && url.pathname === "/price/v3")
    return Response.json(
      Object.fromEntries(
        url.searchParams
          .get("ids")
          .split(",")
          .map((m) => [m, { usdPrice: 100, blockId: 100 }]),
      ),
    );
  if (url.hostname === "api.jup.ag" && url.pathname.startsWith("/tokens/"))
    return Response.json([]);
  if (url.hostname === "api.coinbase.com")
    return Response.json({
      data: {
        rates: {
          ETH: "0.001",
          BNB: "0.001",
          POL: "0.001",
          AVAX: "0.001",
          USDT: "1",
          BTC: "0.00001",
          TRX: "4",
          TON: "0.5",
          SOL: "0.01",
        },
      },
    });
  if (
    url.hostname === "deep-index.moralis.io" &&
    process.env.PX_LOAD_FIXTURE === "1"
  ) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(".px-provider-calls", "evm\n");
    await new Promise((done) => setTimeout(done, 150));
  }
  if (url.hostname === "deep-index.moralis.io")
    return Response.json({
      result: [
        {
          native_token: true,
          decimals: 18,
          balance: "1000000000000000000",
          symbol: "ETH",
        },
        {
          native_token: false,
          token_address: "0x" + "a".repeat(40),
          symbol: "USDT",
          balance: "9007199254740993000",
          decimals: 6,
          usd_price: 1,
          possible_spam: false,
          verified_contract: false,
        },
      ],
    });
  if (url.hostname === "api.trongrid.io")
    return new Response(null, { status: 500 });
  if (url.hostname === "api.mainnet-beta.solana.com") {
    const { method, params } = JSON.parse(init.body);
    return Response.json({
      result: {
        context: { slot: Date.now() },
        value:
          method === "getMultipleAccounts"
            ? params[0].map(() => ({ lamports: 0 }))
            : method === "getBalance"
              ? 0
              : [],
      },
    });
  }
  throw Error("Unexpected external request in fixture");
};
