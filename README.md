# RECEIPT.PX

Compare two Solana wallets in a live Band4Band room, print a receipt, or draft a squad for a five-lane match. The default interface is English. Russian is available in the header. Some administration, draft controls and diagnostics remain in English.

[Stakes](http://localhost:3110/stakes) starts in Sandbox. [Band4Band TV](http://localhost:3110/watch) lists live shows and replays. See [arena operations and contract tests](ARENA.md) for the limits of this release.

## Run the local release

Use Node.js 24 and Docker Compose v2. In an extracted release, run the following from the directory containing package.json.

```sh
npm run setup
docker compose up -d --build --wait --wait-timeout 180
docker compose ps -a
curl --fail http://localhost:3110/api/health
```

Setup uses only Node's standard library. It creates a private .env once and refuses to overwrite it. Skip setup if you already have a configured .env. Preserve the database passwords and encryption key during upgrades. Docker supplies its own internal database connection strings. The app listens on loopback. PostgreSQL stays on the private Compose network.

Open [RECEIPT.PX](http://localhost:3110) in a browser with a supported Solana wallet. Both app and db should be healthy. The migrate and permissions jobs should exit with code 0. Use `docker compose down` to stop the stack while retaining the volume. The production seed installs settings, 7 rank tiers, 12 arena reactions, reserved names, 11 achievements and 3 weekly contract templates. It creates no players, receipts or matches.

### Upgrading a V1 installation

1. Back up the existing database and preserve the original .env outside the source archive. Check the dump with pg_restore before starting the upgrade. Retain the same Compose project and volume.
2. Compare the existing configuration with [.env.example](.env.example). Generate independent secrets with `openssl rand -hex 32` for any missing SESSION_SECRET, CRON_SECRET and WEBHOOK_ENCRYPTION_KEY. Keep the encryption key stable.
3. Start the stack with the command above. The migration adds LinkedWallet, synchronizes the two primary address fields and archives old simulated records in place. Legacy demo identities cannot sign in. Check the old and new record counts. Confirm that every account has exactly one primary link.
4. Check /api/health and /api/market. Before reopening traffic, complete the [security checklist](SECURITY.md). If a rollback is needed, restore the backup into a separate database and point the matching older build at it.

## Credentials and data sources

| Capability | Server setting | What to obtain |
| --- | --- | --- |
| Phantom or another Wallet Standard wallet | None | [Phantom](https://phantom.com/download) or a wallet supporting signIn or signMessage. Only a message signature is requested. |
| Live native SOL and balance receipts | Optional SOLANA_RPC_URL or HELIUS_API_KEY | An HTTPS mainnet endpoint or a project key from [Helius](https://dashboard.helius.dev/). The default [public RPC](https://solana.com/developers/docs/references/clusters) is rate limited. Use a dedicated endpoint for public traffic. |
| USD conversion and balance rank | Optional JUPITER_API_KEY | [Jupiter Price V3](https://developers.jup.ag/docs/price) provides the SOL quote. Obtain higher limits through [Jupiter Developers](https://developers.jup.ag/). |
| Historical P&L, weekly Hall entries, timed challenges and ranked squad wars | SOLANA_TRACKER_API_KEY or BIRDEYE_API_KEY | Enable wallet P&L and the required history scopes at [Solana Tracker](https://www.solanatracker.io/account/data-api) or [Birdeye](https://birdeye.so/data-api). Tracker takes precedence when both are present. |
| Optional history and common funding checks | HELIUS_API_KEY | Enable the relevant enhanced wallet endpoints in your Helius plan. |
| Admin bootstrap | ADMIN_WALLETS | Comma-separated public Solana addresses controlled by trusted operators. Sign in with a configured address to bootstrap SUPER_ADMIN. |
| Squad integrations | WEBHOOK_ENCRYPTION_KEY | Generated locally. A squad leader enters a Discord webhook or a Telegram bot token and numeric chat ID under Integrations. |
| Scheduled jobs | CRON_SECRET | Generated locally. Send only in the Authorization bearer header. |

Place server values in .env or a secret manager. Never add them to a public browser environment variable. Do not enter a recovery phrase or a private key into the app. Recreate the app service after changing runtime values with `docker compose up -d --force-recreate --no-deps app`.

Without a P&L key, balance receipts and Band4Band remain available. Missing or invalid provider responses never generate synthetic profits or winners. Some providers cannot supply every period, breakdown or filter. Missing fields are displayed as unavailable or the request fails explicitly.

## Wallet connections

- Use Profile → Link another wallet. Choose Solana for Phantom, MetaMask, Backpack, Solflare and other compatible extensions. Check the full account before signing. If you see only your current account, grant the site access to another account inside the extension and choose Switch account · Reconnect. The app never merges profiles.
- For a MetaMask address starting with 0x, select Ethereum · 0x and use Ethereum Mainnet. This verifies ownership of a personal account via a one-time message. Ethereum addresses count toward the wallet limit and are private. Choose **Allow more accounts** to grant access to multiple addresses. Select each address and sign once. Linked Ethereum accounts contribute to USD totals and cannot sign in or affect SOL receipts. Contracts and smart accounts requiring EIP-1271 are unsupported.
- For Ledger, use Chrome or Edge on localhost or HTTPS with a USB data cable. Unlock the device, close Ledger Live and open the updated Solana app. Choose Ledger · USB, match the account index and path, then choose the device. Verify the address and readable off-chain message on its screen. Reject an unexpected transaction or blind-signing prompt. A device without Solana off-chain v0 signing cannot complete the direct flow.
- No additional API keys are required. Wallet discovery depends on installed extensions and their site permissions. No recovery phrase should ever be entered. Run migrations through 0008_arena with the usual Docker Compose migration and permissions jobs before starting this version.

## Multi-chain portfolio

Sign in via Solana. Link additional Solana and Ethereum addresses under Profile → Portfolio. Select Back to wallets after signing to choose another extension. Each unique address counts once. Standard limits are 20, 25 and 30 verified addresses for USER, PRO and VIP.

- Use Verify Bitcoin ownership with a wallet that can sign BIP-322 Simple or BIP-137 messages. Copy the exact challenge and paste its Base64 signature. Bitcoin and Ethereum proofs expire after five minutes.
- To monitor Exodus, a hardware wallet or another public address, use Watch address, select the network and paste the receive address. Add each Bitcoin address separately. Watching an address grants no permissions. Up to 30 watched addresses stay outside shared balances and USD matches.
- USD requires HELIUS_API_KEY with Wallet API access and JUPITER_API_KEY for verified Solana token quotes. Supported balances include native SOL, Jupiter verified SPL tokens with prices, confirmed mainnet BTC and mainnet ETH, USDT, USDC, WETH, WBTC, DAI, LINK, UNI, AAVE, LDO, SHIB and PEPE. No NFT, DeFi position or staking discovery. Check the portfolio panel for excluded assets.
- Public endpoints used by the server are Ethereum PublicNode, mempool.space and Coinbase exchange rates. Their availability and quotas affect refreshes. Balances are estimates. Queries disclose public addresses to the applicable chain service.
- In an isolated Docker stack on localhost:3197, run `PX_DISPOSABLE_TEST=1 PX_LIVE_PRICES=1 PX_TEST_CAP=1 node --import tsx tests/wallet-http.ts` to test disposable signatures, address limits, privacy and a USD round. The deployed app needs the provider keys. The test writes temporary accounts.

## Try the product

- [Connect](http://localhost:3110/connect) with a wallet extension. Verify the host, account and text, then sign the SIWS message. Claim a handle or skip it. In [Profile](http://localhost:3110/profile), link another wallet by signing with that new wallet. Every verified linked Solana wallet can enter the same account. When the selected address is already linked, open Phantom, switch accounts, return to the site and select Reconnect if needed. Review the full new address and sign the linking message.
- Search for @username with Ctrl+K or Cmd+K. Public profiles show unlocked achievement receipts, pins first. Only the verified USD total and its check time are returned by the public balance endpoint. It refreshes every 30 seconds. Turn it off in Profile → Showcase. Watch addresses and unsupported assets are excluded. Hiding the balance also redacts verified receipt amounts. Public Solana address search is a separate opt-in. SFX is disabled for new profiles, respects saved preferences and supports Replay with sound after browser autoplay restrictions.
- [Band4Band](http://localhost:3110/band4band) offers SOL and USD. SOL compares the two primary addresses. Create a room and send the invite to a different signed-in profile. Both players press Ready. A five-second countdown starts a 30-second round. Each SOL reading compares exact lamports from a single confirmed slot. The first successful reading after time expires settles the result. Each participant can print their own final SOL balance. USD rounds compare supported assets across all verified addresses. Both players see totals only. An incomplete final read is retried and the room expires without a winner if the sources remain unavailable.
- [Receipts](http://localhost:3110/receipt) supports single addresses and combined verified wallets. Public address lookups have no rewards. Hide amounts removes the address, raw native balance, dollar amounts, chart and rank from public output. Verified addresses stay hidden on receipts. P&L Hall submission is opt-in and valid for the current UTC week.
- [Squads](http://localhost:3110/squads) has an emblem editor, invitations, weekly contracts and the draft. Ranked games require six eligible members per side by default, a P&L provider and a 24-hour or seven-day window. Practice games award no points. [Hall](http://localhost:3110/hall) shows eligible published entries.
- [Admin](http://localhost:3110/admin) requires an authorized wallet session. Use the user detail page for linked addresses, status, sessions, read-only preview, role, achievements, ledger and account actions. Reasons and changes persist in the audit trail.

Localhost invitations work only on the host machine. For other devices use a public HTTPS reverse proxy, set APP_ORIGIN to the exact browser origin without a trailing slash, and clear DOCKER_ORIGIN or set it to the same origin. Choose TRUST_PROXY=nginx, cloudflare or vercel only if the ingress overwrites the corresponding header and direct access is blocked. Leave none for local use. The default fallback shares a rate bucket and guest identity across requests without a trusted IP.

## Development and tests

Create an isolated local PostgreSQL database named receipt_px. Use a dedicated development .env with DATABASE_URL pointing to that database on localhost or 127.0.0.1, APP_ORIGIN set to http://localhost:3111 and independent secrets. DOCKER_ORIGIN may be set to http://localhost:3110 when both local servers run. Use separate secrets and databases for real deployments.

```sh
npm ci
npm run db:deploy
npm run db:seed
npm run dev
```

In a second terminal, run the following from the same project folder.

```sh
npm run check
npm test
npx prisma validate
npm audit
npm run build
npm run check:bundle
TEST_LOCAL=1 npm run verify:http
npm run verify:upgrade
npm run seed:practice
```

The HTTP and upgrade suites write test accounts, sign disposable challenges and need outbound mainnet access. They do not operate a wallet extension. The upgrade test exercises a practice war, including expired server turns and accelerated transitions. The practice seed prints a fresh lobby URL and creates two squads of ten players, linked addresses, Hall submissions and [BROKE](http://localhost:3111/r/practice-MINT_PX01) and [GOAT](http://localhost:3111/r/practice-MINT_PX06) receipts. These data are for the isolated development database only. Never promote it to production. The production image does not run these commands.

See [Architecture](ARCHITECTURE.md) for settlement and jobs, and [Security](SECURITY.md) for the real-wallet release check.
