![RECEIPT.PX — One profile. Many wallets.](docs/cover.svg)

<p align="center">
  <a href="#print-a-receipt">Print a receipt</a> &nbsp;·&nbsp;
  <a href="#how-band4band-works">Band4Band</a> &nbsp;·&nbsp;
  <a href="#band4band-tv">Band4Band TV</a> &nbsp;·&nbsp;
  <a href="#run-the-local-release">Quick start</a> &nbsp;·&nbsp;
  <a href="MULTICHAIN.md">Wallets &amp; networks</a> &nbsp;·&nbsp;
  <a href="ARENA.md">Devnet</a> &nbsp;·&nbsp;
  <a href="README.ru.md">На русском</a>
</p>

**RECEIPT.PX** turns wallet balances into shareable pixel receipts. Link your wallets to one profile, print a snapshot of your portfolio or invite a friend to **Band4Band**, a live, 30-second balance comparison.

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/home.png"><img src="docs/home.png" alt="Dark home page with the pixel receipt printer" width="100%"></a><br><strong>Home</strong></td>
    <td width="50%" align="center"><a href="docs/achievements.png"><img src="docs/achievements.png" alt="Light profile showing five unlocked achievement receipts" width="100%"></a><br><strong>Achievements</strong></td>
  </tr>
</table>

*Screenshots and recordings use test wallets and simulated balances on a local build.*

## Print a receipt

The printer feeds out a 30-day trading summary and stamps it **GOAT**. The rank reflects portfolio size, so a player can earn it even after a losing month.

![The printer feeds out a receipt, stamps it and reveals the GOAT rank](docs/printing.gif)

## How Band4Band works

**Choose a mode → Share an invite → Both press Ready → Compare the final balances.**

| Mode | What counts | Who can play |
| --- | --- | --- |
| **SOL** | Native SOL in each player’s primary Solana wallet, read at the same confirmed slot | Two profiles with linked Solana wallets |
| **USDT** | Eligible assets across each player’s verified wallets, priced in USDT | Two profiles with complete live valuations |

For example, if you link Phantom and an Ethereum wallet through WalletConnect, the SOL round uses your primary Solana wallet. Switch to USDT to include supported assets from both wallets. Each player sees the totals. If a complete final reading stays unavailable, the room expires without a winner.

**A round in fast-forward.** Both balances appear together after the countdown. AshByte leads at first, then MintRush pulls ahead and wins by 42.55 SOL.

![Band4Band countdown, simultaneous balance reveal and a change of lead before the final result](docs/band4band.gif)

> **Closed beta** · A regular Band4Band round requires no deposit. The separate **Stakes** mode uses sandbox credits or test tokens on Solana Devnet. Mainnet staking is disabled.

## Band4Band TV

Watch MintRush and AshByte trade the lead across five rounds, from Stack Check to the final knockout. This demo replay runs at 2× speed. Crowd reactions are for show and do not affect the result.

![Band4Band TV replay with rising stacks, accuracy shots, crowd reactions and a GOAT KO for MintRush](docs/band4band-tv.gif)

## What you can share

- **Receipts** — Print a balance or a profit and loss snapshot. Use **Hide amounts** before sharing a public receipt link.
- **Profiles** — Sign in with any linked wallet that has login enabled. Show your combined USD balance and pinned achievements while keeping wallet addresses private. Watched addresses never count.
- **Matches** — Follow live shows and replays in **Band4Band TV** or join a squad for a five-lane match.

<table>
  <tr>
    <td width="50%" align="center"><a href="docs/leaderboard.png"><img src="docs/leaderboard.png" alt="Players ranked by their portfolio totals in USDT" width="100%"></a><br><strong>Leaderboard</strong></td>
    <td width="50%" align="center"><a href="docs/arena.png"><img src="docs/arena.png" alt="A match replay showing the final round" width="100%"></a><br><strong>Band4Band TV</strong></td>
  </tr>
</table>

The interface supports English and Russian. The app uses Next.js, TypeScript, PostgreSQL and Prisma. The Devnet escrow program is written in Rust with Anchor.

## Run the local release

Install **Node.js 24** and **Docker Compose v2**. From the repository root, run these commands on a fresh checkout. Skip `npm run setup` if you already have a configured `.env`.

```sh
npm run setup
docker compose up -d --build --wait --wait-timeout 180
docker compose ps -a
curl --fail http://localhost:3110/api/health
```

Open **[localhost:3110](http://localhost:3110)** and choose **Connect**. To add a second wallet to the same account, use **Profile → Link another wallet** while signed in. Signing in separately with a new address creates another profile.

| Next step | Guide |
| --- | --- |
| Configure WalletConnect, live prices and token coverage | [Multi-chain setup](MULTICHAIN.md) |
| Run a test match or verify the escrow program | [Arena operations](ARENA.md) |
| Understand settlement, data flow and scheduled jobs | [Architecture](ARCHITECTURE.md) |
| Prepare a shared deployment | [Release checklist](LAUNCH_ROLLOUT.md) · [Security](SECURITY.md) |

<details>
<summary><strong>Local services and data</strong></summary>

Setup creates a private `.env` once and refuses to overwrite it. Docker supplies its own connection strings. The app listens on loopback and PostgreSQL stays on the private Compose network. Both `app` and `db` should be healthy. The `migrate` and `permissions` jobs should exit with code 0. Use `docker compose down` to stop the stack while retaining the volume.

The production seed installs settings, 7 rank tiers, 12 arena reactions, reserved names, 11 achievements and 3 weekly contract templates. It creates no players, receipts or matches. Without valuation sources the portfolio displays **DEMO DATA**. Partial coverage is marked separately. Neither qualifies for a competitive portfolio result.

</details>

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

- **WalletConnect** pairs a mobile Ethereum wallet by QR code. Set the public Reown project ID and allow the site origin as described in [Multi-chain setup](MULTICHAIN.md). Confirm the selected account on your phone and sign the message.
- Use Profile → Link another wallet. Choose Solana for Phantom, MetaMask, Backpack, Solflare and other compatible extensions. Check the full account before signing. If you see only your current account, grant the site access to another account inside the extension and choose Switch account · Reconnect. Profiles are never merged automatically.
- For a MetaMask address starting with 0x, choose EVM. Grant access to the accounts you intend to link and sign once per address. A single externally owned address covers all active EVM networks. The smart account path requires EIP-1271 on the selected network and a configured RPC.
- For Ledger, use Chrome or Edge on localhost or HTTPS with a USB data cable. Unlock the device, close Ledger Live and open the updated Solana app. Choose Ledger · USB, match the account index and path, then choose the device. Verify the address and readable off-chain message on its screen. Reject an unexpected transaction or blind-signing prompt. A device without Solana off-chain v0 signing cannot complete the direct flow.
- Discovery depends on site permissions. Never enter a recovery phrase. Complete migrations through 0010_multichain and run the seed before starting the app.

## Multi-chain portfolio

Sign in via Solana, EVM, TON, TRON or Bitcoin. Link more wallets under Profile → Portfolio. Standard limits are 20, 25 and 30 verified addresses for USER, PRO and VIP.

- Use Verify Bitcoin ownership with a wallet that can sign BIP-322 Simple or BIP-137 messages. Copy the exact challenge and paste its Base64 signature. Bitcoin and Ethereum proofs expire after five minutes.
- To monitor Exodus, a hardware wallet or another public address, use Watch address, select the network and paste the receive address. Add each Bitcoin address separately. Watching an address grants no permissions. Up to 30 watched addresses stay outside shared balances and USDT matches.
- See [Multi-chain operations](MULTICHAIN.md) for network support, provider keys and scoring rules. Queries disclose public addresses to the applicable chain service. With no valuation sources configured, multi-chain amounts are explicitly marked DEMO DATA and excluded from competitions.
- In an isolated Docker stack on localhost:3197, run `PX_DISPOSABLE_TEST=1 PX_LIVE_PRICES=1 PX_TEST_CAP=1 node --import tsx tests/wallet-http.ts` to test disposable signatures, address limits, privacy and a USD round. The deployed app needs the provider keys. The test writes temporary accounts.

## Try the product

- [Connect](http://localhost:3110/connect) with a wallet extension. Verify the host, account and text, then sign the network-specific message. Claim a handle or skip it. In [Profile](http://localhost:3110/profile), link another wallet by signing with that new wallet. Any linked wallet with login enabled can enter the same account. When the selected address is already linked, open Phantom, switch accounts, return to the site and select Reconnect if needed. Review the full new address and sign the linking message.
- Search for @username with Ctrl+K or Cmd+K. Public profiles show unlocked achievement receipts, pins first. The profile checks the USD balance every 30 seconds. Limited token coverage is labeled **Partial balance** and is excluded from competitive portfolio comparisons. Turn it off in Profile → Showcase. Watch addresses and unsupported assets are excluded. Hiding the balance also redacts verified receipt amounts. Public address search across supported networks is a separate opt-in. SFX is disabled for new profiles, respects saved preferences and supports Replay with sound after browser autoplay restrictions.
- [Band4Band](http://localhost:3110/band4band) offers SOL and USDT. SOL compares the two primary Solana addresses. Create a room and send the invite to a different signed-in profile. Both players press Ready. A five-second countdown starts a 30-second round. Each SOL reading compares exact lamports from a single confirmed slot. The first successful reading after time expires settles the result. Each participant can print their own final SOL balance. USDT rounds compare supported assets across all verified addresses. Both players see totals only. An incomplete final read is retried and the room expires without a winner if the sources remain unavailable.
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
