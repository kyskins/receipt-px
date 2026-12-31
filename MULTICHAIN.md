# RECEIPT.PX multi-chain operations

## Upgrade

Back up PostgreSQL and verify the restore before upgrading a shared installation. Keep the existing origins, secrets and volume. Use Node 24 and the lockfile (`npm ci`). Run `npm run db:deploy` followed by `npm run db:seed` with the database owner, then refresh runtime grants. Compose performs those steps via the migration and permissions services. Apply the release as a unit. An older server does not understand a non-Solana primary account.

Migration `0010_multichain` keeps Solana links and backfills canonical addresses. Verified Ethereum and Bitcoin portfolio proofs retain ownership-only access. Sign in with the original account, then choose **Profile → Link another wallet** and sign once per legacy address to grant it login access. Watch addresses remain private. Existing portfolio totals are invalidated. The seed inserts 11 networks and 13 stablecoin records without overwriting existing policies. Confirm these totals on a fresh install. Run the seed even if the database already has users.

Use the exact browser origin in `APP_ORIGIN`, including the port on localhost. For Compose check the origin override in [.env.example](.env.example). Keep `RATE_STORE=postgres` on shared servers. Leave `STAKES_MAINNET_ENABLED=false` and `ENABLE_CEX_READONLY=false`. The exchange integration is an interface only. There is no exchange credential intake.

## Connection and valuation

Provider secrets belong on the server. Only the Reown project ID is public. Use new credentials for any keys previously shared in chat. A wallet extension never needs an API key entered by the player. Only approve the expected message, account and site.

| Capability | Packages and service configuration |
| --- | --- |
| Solana | Wallet Standard, `@solana/web3.js`, Ledger device kits. [Helius](https://dashboard.helius.dev/) → `HELIUS_API_KEY` or a dedicated mainnet `SOLANA_RPC_URL`. [Jupiter](https://portal.jup.ag/) → `JUPITER_API_KEY` for SPL metadata and quotes. [Solana Tracker](https://www.solanatracker.io/account/data-api) → `SOLANA_TRACKER_API_KEY` for optional historical P&L. |
| EVM | `viem` 2.58.15 and EIP-1193 providers. [Moralis](https://admin.moralis.com/) → `EVM_INDEXER_API_KEY` with [wallet token balances](https://docs.moralis.com/data-api/evm/wallet/token-balances). Supply `EVM_RPC_URLS_JSON` for EIP-1271, native balance fallback and adding networks. |
| EVM mobile | `@walletconnect/universal-provider` 2.26.2. [Reown](https://dashboard.reown.com/) → `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`. Allow the exact site origin. QR requests Ethereum mainnet and personal_sign. |
| TON | `@tonconnect/sdk` 5.1.2, `@ton/core` 0.63.1, `@ton/crypto` 4.0.2. [TonConsole](https://tonconsole.com/) → `TONAPI_KEY` for TonAPI and jettons. [TON proof](https://docs.ton.org/applications/ton-connect/how-to/ton-proof) requires a supported wallet contract. The wallet must be able to fetch `/tonconnect-manifest.json` and `/ton-icon.png` over public HTTPS. Tunnel password screens may block these files. If necessary, serve just these two files publicly while preserving app access controls. |
| TRON | `tronweb` 6.5.2. [TronGrid](https://www.trongrid.io/) → `TRONGRID_API_KEY`. Requires a compatible TronLink-style provider with signMessageV2. TRC-20 metadata calls are restricted to reviewed tokens. |
| Bitcoin | `bitcoinjs-lib` 7.0.5 and `bip322-js` 4.0.1. `BTC_ESPLORA_URL` accepts `https://mempool.space/api` (default) or `https://blockstream.info/api`. No key. BIP-322 and legacy signing depend on the extension and address type. Only confirmed funds count. |
| Pricing | [CoinGecko](https://www.coingecko.com/en/developers/dashboard) → Demo API key in `COINGECKO_API_KEY`. Coinbase exchange rates are a fallback. DEX Screener supplies supported pool data. `lossless-json` 4.3.4 preserves large integers. |

Set the RPC map in the server environment. Replace the sample hosts with trusted HTTPS endpoints and add one entry per network where needed.

```dotenv
EVM_RPC_URLS_JSON='{"ethereum":"https://eth.example.com","base":"https://base.example.com"}'
```

The seeded EVM IDs are `ethereum`, `arbitrum`, `base`, `optimism`, `polygon`, `bsc` and `avalanche`. One SIWE signature covers an externally owned address on active EVM networks. A contract proof applies only to its specific network. For a new EVM network configure the RPC first, restart the app, then add the ID and numeric chain ID in **Admin → Chains**. Confirm indexer and pool support before enabling the network for ranking. Direct Ledger USB is for Solana. For Bitcoin or TRON, choose **Sign in another app** to copy the exact challenge and return a BIP-322 / BIP-137 or TRON V2 signature. This also works with a hardware wallet when its companion app supports that message format. Other hardware wallets need a compatible bridge or extension. SUI is a reserved family. New families require a normalizer, proof verifier, asset provider, client signing integration and registration.

## Data and participation rules

- For read-only EVM balances, an operator may opt into [PublicNode](https://publicnode.com/) with `EVM_PUBLIC_BALANCE_RPC=true`. This sends public EVM addresses to the seven configured network endpoints for native coin and listed stablecoin reads. The default is off. Custom HTTPS RPC entries take precedence. This fallback never authorizes a login. Without an indexer, profiles label the USD sum as partial and suppress it when any network or required price is missing. Partial sums cannot settle matches or populate the verified leaderboard.
- With all valuation settings blank, the multi-chain engine uses `MockMultiChainProvider` and shows **DEMO DATA**. Authentication still verifies real signatures against PostgreSQL. `SEED_MULTICHAIN_DEMO=true` optionally creates three isolated fixture profiles only on a local development database ending in `_test`. Never use those fixtures in a shared database.
- Once any data source is configured the engine uses live adapters. Missing providers can produce **PARTIAL**. An EVM RPC alone supplies native funds with incomplete token coverage. The USDT/USD fallback of 1 is marked estimated. Demo, incomplete and estimated valuations cannot supply a verified rank, a leaderboard balance or a competitive result. Network failures are retried on a subsequent request. Raw balances are private.
- Stablecoins require exact chain, contract and decimals. Other tokens need trusted metadata, sufficient liquidity and positive daily volume. NFT, exchange, unlinked, unverified and DeFi positions are excluded. Indexers receive the public addresses queried. Configure minimum liquidity, TTL, auth and valuation flags in **Admin → Chains**. Review token exceptions in **Admin → Assets**. Provider counters and concurrent request coalescing are per server process. PostgreSQL stores shared snapshots.
- **Receipt → USDT** accepts an address or the signed-in portfolio. Public lookup has no rank or XP. A printed receipt has a public URL. Use Hide amounts for sensitive amounts. Public wallet visibility and balance visibility are separate profile settings.
- Band4Band displays SOL or USDT. Existing room records retain their internal USD enum. Sandbox STACK_BRACKET compares eligible USDT. Multi-chain sandbox ROI_DUEL measures change in the USDT balance, which includes outside transfers. Solana-only ROI uses flow adjustment. Historical P&L is still Solana-specific.
- On-chain matches require a linked Solana account. Devnet escrow uses its configured test SPL mint. Deposit and competitive valuation stay Solana-only in that mode. The other linked addresses remain in the profile. No EVM escrow is deployed.

## API and release checks

Use same-origin requests. `POST /api/wallets/auth/nonce` takes chainFamily, address, optional network and LOGIN or LINK intent. TonConnect may select its address after the challenge. Finish with `POST /api/wallets/auth/verify` or `POST /api/wallets/link/verify` using the original session for linking. Challenges expire in five minutes. Keep the original signed message intact.

`POST /api/valuation/detect` and `POST /api/valuation/lookup` accept a public address. Lookup also accepts chainFamily and network. It returns a summary without creating a receipt or exposing a private user record. `GET /api/valuation` and `POST /api/valuation/refresh` require the owner's session. `POST /api/receipts/multi` creates a receipt with wallet, family and optional network or with all set to true.

```sh
npx prisma validate
npm run check
npm test
npm run build
npm run check:bundle
npm audit
```

Run integration tests only against a disposable, migrated and seeded PostgreSQL database named `px_multichain_test` at 127.0.0.1. Use the same database for the app and test client. Set `APP_ORIGIN=http://localhost:3197`, `PORT=3197`, `HOSTNAME=127.0.0.1`, a disposable session secret, no admin bootstrap and blank provider settings. Set `PX_DISPOSABLE_TEST=1`. Start `node .next/standalone/server.js` and run `node --import tsx tests/multichain-http.ts` in another shell. For provider failure tests restart that isolated server with `PX_PROVIDER_TEST=1`, `EVM_INDEXER_API_KEY=local-fixture` and `node --import ./tests/valuation-fixture.mjs .next/standalone/server.js`. Repeat the client command with `PX_PROVIDER_TEST=1`. These tests write users, roles, settings and moderation records.

Before rollout, verify the manifest from a phone, sign in with each intended extension, link a second account, switch accounts, compare balances with an explorer and test session revocation. Test keys and fixture providers cannot establish real extension or live quota compatibility.
