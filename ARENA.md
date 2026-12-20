# Band4Band operations

## Local release

Apply migration `0008_arena` with the normal Compose migration and permissions jobs. Sandbox starts each profile with 100 test credits. A match reserves 5, 10, 20 or 50 credits. No cash redemption is available. The two players must confirm age and terms, even if they have previously played. Server rules can restrict region access using trusted Cloudflare or Vercel headers. With region restrictions enabled, missing country data blocks entry.

Use `/stakes` for open matches or invite a player from `/u/username`. Stack compares the verified Solana snapshot at funding. ROI uses Modified Dietz over the observed interval. The current test windows are 30 seconds for Stack and 60 seconds for ROI. The join window is 10 minutes and the resolution deadline is 30 minutes from creation. Independent super administrators handle disputes under `/admin/stakes`. A pending dispute can reach timeout. Cancellation and refunds create claimable balances. Each player must claim separately. If the background worker is disabled, schedule the authenticated settlement job described in the project runbook.

The Solana valuation uses Helius holdings and Jupiter metadata and prices. It excludes watch addresses, exchange accounts and other chains. Standard valuation uses a 25,000 USD liquidity threshold. Matches default to 50,000 USD. Token metadata provides an aggregate liquidity signal. Pool-by-pool reserves and exact historical prices for external transfers are not established. The ROI estimator prices eligible external transfers at the review quote, skips swaps and routes ambiguous or truncated histories to review. Keep this limitation in mind when interpreting test results.

The leaderboard refreshes its player snapshot every five minutes. Visibility restrictions apply again at read time. Balances expire after 24 hours and refresh when a signed-in user opens a valuation. Period selection applies to ROI receipts and resolved match profit. ELO, squad XP and wins are lifetime values. The current implementation ranks records in server memory before returning each page.

The public arena plays five rounds. For a private SOL or USD room, the show uses anonymous names, hides the invitation code and shares only the winner. Paid test match names and results are visible. Turning off balance sharing suppresses monetary scores. Reaction stats are flushed in batches every four seconds. Live fan-out and presence are process-local. Run one application replica for consistent presence and route SSE without proxy buffering. Chat moderation, featured show selection and opt-in demo shows live under `/admin/b4b`. Generated practice users and matches belong only in the isolated development database.

## Program verification

Use Node 24, Anchor 0.32.1 and Solana CLI 2.3.0 with the pinned Cargo lockfile. Install both JavaScript workspaces. The following commands build two separate binaries for local verification.

```sh
npm ci
npm ci --prefix programs/b4b-escrow --ignore-scripts
npm --prefix programs/b4b-escrow run check
cargo test --locked --lib
anchor build
mkdir -p target/classic
cp target/deploy/b4b_escrow.so target/classic/
PX_CLASSIC=1 npm --prefix programs/b4b-escrow run test:svm
anchor build -- --features test-mints
npm --prefix programs/b4b-escrow run test:svm
```

The last build permits test mints. Keep it on localnet or a dedicated Devnet installation. LiteSVM injects a disposable upgrade authority into the local genesis state. To test against a separate validator, use a clean ledger and an isolated local wallet with test SOL. With the test binary present, run the validator and the tests in separate shells.

```sh
solana-test-validator --bind-address 127.0.0.1 --ledger target/arena-ledger \
  --upgradeable-program 6CMvuQ1UEHcXTWgdWPMr3iprZ1wwjGN12eGGa8KRacaQ \
  target/deploy/b4b_escrow.so "$(solana-keygen pubkey "$ANCHOR_WALLET")"
```

```sh
ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 npm --prefix programs/b4b-escrow test
```

The wallet in ANCHOR_WALLET must be the same local upgrade authority in both shells. Program, deployer and resolver private keys are never committed. For a new deployment use an independently controlled program keypair and reconcile the declared ID, Anchor configuration and test fixture with it.

## Devnet gate

Deploy and initialize a dedicated Devnet instance before selecting Devnet. The upgrade authority initializes Config with a resolver, treasury and fee ceiling. Only use a six-decimal classic SPL test mint. Set the server-only variables in `.env.example` and provide the Devnet resolver key as a base58-encoded Solana keypair in a secure server environment. The resolver is trusted to choose the outcome. Wallet funds are released by the program through independent claims.

The application pause and the program pause are separate. Save the server rules, then have the program administrator synchronize pause and mint settings through Phantom on Devnet. A successful on-chain action is recorded after confirmation. If RPC confirmation fails, verify the saved transaction signature before sending another request. Test account switching, rejected signatures, timeouts and claims with real Phantom before opening traffic. Administrative review of a Devnet dispute queues a resolver decision. Only a confirmed resolution finalizes that match in the database.

Mainnet remains disabled in code even if its environment flag changes. An independent contract audit, multisig custody for administrative and treasury authorities, production-grade resolver and price controls, transaction reconciliation after interruptions, load testing and regional review remain release gates. This build is for sandbox and Devnet validation.

## HTTP checks

The wallet HTTP suite targets only a disposable stack on port 3197. The staff variant additionally checks the Docker Compose project label and tmpfs storage before creating temporary roles. Never use the development fixtures in the working database.

```sh
PX_DISPOSABLE_TEST=1 PX_STAFF_TEST=1 node --import tsx tests/wallet-http.ts
PX_DISPOSABLE_TEST=1 PX_ARENA_TEST=1 node --import tsx tests/wallet-http.ts
PX_DISPOSABLE_TEST=1 node --import tsx tests/wallet-http.ts
```
