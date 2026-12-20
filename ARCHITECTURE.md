# RECEIPT.PX architecture

## Runtime and storage

Next.js App Router renders the public pages, wallet UI and gated staff pages. Route handlers live under app/api. The main dispatcher applies request limits and delegates to lib/auth.ts, lib/game-api.ts, lib/admin.ts and lib/game-admin.ts. Client-side controls use the same APIs as the integration suites. The UI polls the draft every 2.7 seconds until it closes.

Prisma connects to PostgreSQL. Migration 0002_live archives previous simulated data and adds private rooms. Migration 0003_upgrade_full backfills legacy addresses, adds the primary-link constraint and creates league, moderation, webhook and progression records. The production seed is idempotent and preserves administrator edits. Local practice data live in a separately guarded script.

## Ownership and receipts

Login and linking use different one-time challenges. A link challenge is bound to the original session and account. A verified address belongs to at most one profile. Primary changes update User.walletAddress and User.primaryWalletAddress in one transaction. Unlinking revokes sessions signed by that address.

Solana Wallet Standard extensions expose accounts through standard:connect. The app compares signing bytes and supports SIWS and Solana off-chain messages. USB Ledger uses an explicit WebHID gesture and the Solana Signer Kit with a printable v0 payload. Ethereum providers are discovered via EIP-6963 with a legacy browser fallback. EthereumWallet stores ownership separately and shares the profile wallet quota. Only LinkedWallet addresses are used for Solana operations.

lib/providers/chain.ts reads native SOL via [getMultipleAccounts](https://solana.com/developers/docs/rpc/http/getmultipleaccounts). Slot, timestamp and exact integer lamports are kept with each result. Separate stake accounts, wrapped SOL and SPL token positions do not enter SOL mode. lib/providers/index.ts integrates Jupiter, Helius, Solana Tracker and Birdeye. The snapshot source is recorded. A paid P&L source is required for ranked matches.

lib/ranks.ts verifies ownership at write time. Aggregate native balances sum distinct verified addresses from a single RPC request. Aggregate P&L uses combined inferred cost basis and trade-weighted win rates. Insufficient basis causes a validation error. USD rank is based on native SOL times the quote at print time. Rank, display name, streak, frame and quote are snapshots. A later threshold edit preserves previous receipts. The squad total uses each distinct wallet’s latest eligible public individual snapshot, excluding combined receipts to avoid double counting.

The public page, JSON and PNG generators apply visibility rules. ImageResponse uses local Tiny5 and Geist Mono fonts. Social exports use 1200 × 630 for receipts, wars and duels, and 1080 × 1350 for story receipts.

## Live match rules

A private room progresses through WAITING, READY, COUNTDOWN, LIVE and FINISHED. Pending rooms expire after ten minutes. The first data read waits for both participants. The server obtains a revision lease before each RPC read and requires a strictly newer confirmed slot for the next reading. It retries short outages and expires an unresolved match. Ties remain ties. Private balance comparisons do not change the ranked streak.

Ranked P&L battles use server snapshots on entry and exit. Scores use rolling ROI change and the final window’s other metrics. A small sample, a change in provider or an unavailable cost basis affects comparability. Finalization can occur later than the nominal deadline. These statistics are analytical estimates.

lib/wars/engine.ts freezes eligible rosters at the ready check. Each captain bans one opponent when both teams have at least six players. The pick order is A, B, B, A, A, B, B, A, A, B. The worker uses consistency and the first available lane for expired picks. It locks the draft, captures opening snapshots and fixes the scoring weights. End snapshots must match the provider and verified addresses. Missing data defer settlement. Lane wins decide the result, followed by summed scores. A winning BROKE player receives a 15% score bonus against WHALE or GOAT. A practice round uses the most recent verified P&L prints and skips ranked rewards.

## Progression and operations

Serializable transactions coordinate ledger balances, rewards, contract contributions, moderation and audit history. A verified print can earn squad print credit once per account per six hours. Streaks suppress repeated opponent pairs within 24 hours. Common funder checks depend on upstream coverage. Weekly contracts use ISO weeks starting Monday at 00:00 UTC and are created lazily or by the weekly job.

The standalone Node server starts a five-second worker through instrumentation.ts. It advances rooms and drafts, processes notification jobs and settles due challenges. For scheduled execution use POST /api/jobs/settle with Authorization bearer CRON_SECRET. Weekly generation accepts POST /api/cron/weekly-reset with the same bearer credential. Use a continuously running Node process for live rooms and short draft turns. A minute-resolution scheduler alone cannot meet those timings.

Webhook events are queued in PostgreSQL. A worker claims an entry, records an attempt and sends one bounded request. A worker crash after claiming a task can leave a pending log. Review pending and failed deliveries in /admin/webhooks. Delivery is best effort. The Test control sends a real message to the configured destination.

## Portfolio comparisons

lib/providers/portfolio.ts resolves verified Solana, Ethereum and Bitcoin addresses. The private profile may also request separate watch rows. The same quote maps are used for both players. A USD sample includes only integer cents for each side and a time. Solana native amounts use a shared RPC read. Ethereum balances use a common block for each USD comparison. SPL token holdings and confirmed Bitcoin address balances come from independent providers. A cross-chain round cannot guarantee a single point in time. Treat results as estimates, never as settlement or proof of funds.

Wallet additions and removals are checked in serializable transactions while USD rooms are counting down or live. Failed mandatory reads invalidate the total, excluding a winner on incomplete data. Assets without a supported mint or listing are outside the comparison. Up to five pages of 100 Solana token balances are queried per address. Truncated results are unavailable. Credentials stay on the server.
