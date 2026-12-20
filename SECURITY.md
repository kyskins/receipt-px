# Security and release checks

## Wallet access

The server creates a random 32-byte nonce with a five-minute lifetime. The SIWS message binds the address, domain, URI, chain, issue time and expiry. Linking also binds a purpose, user and session. The client verifies the expected message before requesting signIn or signMessage. The server reconstructs the message, verifies the signature and consumes the nonce atomically. Login and wallet linking only require message signatures. Reject any transfer during authentication. The separate Devnet stakes and program administration flows request explicit transaction approvals in Phantom. See [arena operations](ARENA.md) for the release gate.

A verified linked Solana wallet is a full login method. Treat every linked Solana address on a privileged profile as a privileged credential. Use dedicated staff accounts and review their linked wallets. Removing an address from ADMIN_WALLETS stops future bootstrap grants. Remove its existing role through another authorized administrator and revoke old sessions separately.

Ethereum proofs use a separate ETHEREUM_LINK nonce purpose, mainnet chain ID 1 and an EIP-4361 message bound to the current profile. Only externally owned accounts are supported. An Ethereum address cannot create a session, change the primary Solana address, affect roles or participate in SOL balances. Off-chain Solana signatures are checked over the exact envelope rebuilt on the server. Never enable blind signing for this flow.

Session cookies use an HMAC and a random identifier. PostgreSQL stores a token hash. Production cookies use the __Host- prefix, Secure, HttpOnly, SameSite=Lax and a seven-day expiry. Protected routes check expiry, revocation, role, account restrictions and blocked signing addresses. Browser writes require the configured Origin and a JSON body of at most 32 KiB. The weekly scheduler uses a separate bearer credential.

## Access control and privacy

- USER manages personal records, wallet links, sessions, API keys and eligible game actions.
- SUPPORT can inspect records, add internal notes and respond to tickets.
- MODERATOR can apply scoped suspensions, moderate receipts and tokens, and disqualify open duels.
- ADMIN can manage lower roles, publish audited balance adjustments, export filtered records and administer the league.
- SUPER_ADMIN controls staff roles, maintenance, diagnostics, delivery oversight and read-only previews. A preview stays bound to the staff session. Entering and exiting are audited. Application writes are blocked until exit.

The Compose runtime uses a restricted database role. PostgreSQL history triggers reject UPDATE, DELETE and TRUNCATE on audit and ledger records. Admin adjustments and their reasons are historical events. Keep sensitive material out of notes and reasons.

By default public profiles omit addresses. Enabling public wallets exposes verified Solana addresses and allows exact wallet search. The verified USD portfolio total is visible by default. The USD endpoint returns the total and check time. The profile can also show a cached Solana USDT total, rank and match profits. The balance switch controls both. Disable it under Showcase. A total for one linked wallet reveals its balance. Verified receipts hide addresses. Public lookups of unrelated addresses still show the scanned address unless amounts are hidden. Hide amounts removes raw SOL, dollar totals, balance rank and chart data from the public receipt. Copies already downloaded or cached elsewhere cannot be recalled. Participants in SOL rooms see primary addresses and balances. USD rooms show total amounts without addresses. Bitcoin proofs use strict BIP-137 or BIP-322 message verification and a session-bound one-time nonce. Only the Bitcoin verification endpoint can mark a portfolio address verified. Watch-only rows stay out of public queries and matches. The corresponding balance services see the queried public addresses. Guest votes use HMAC-SHA256 over a namespaced trusted IP. Signed-in votes use the account identity.

See SECURITY_REPORT.md for test scope and SECURITY_RUNBOOK.md for release and incident operations.

## Integrations

The webhook encryption key is 32 random bytes encoded as 64 hexadecimal characters. Each AES-256-GCM payload uses a fresh IV and the squad identifier as authenticated data. Store this key independently of database backups. Changing it without re-encrypting the stored data makes existing destinations unreadable. Re-enter destinations if the original key is lost.

Discord URLs must match the supported HTTPS webhook path on discord.com, canary.discord.com or ptb.discord.com. Telegram accepts a bot token and numeric chat ID. The server constructs the Telegram endpoint. Both destinations are validated again at delivery. Redirects are refused, requests time out after five seconds and each squad is limited to ten attempts per minute. Logs contain masked destinations, status and sanitized errors. Do not capture request bodies or provider URLs in proxy or APM logs.

## Release gate

1. Back up the database and test a restore in isolation. Preserve keys on upgrades. Confirm the runtime account cannot alter ledger or audit history. Keep development fixtures and development administrators out of the production database.
2. Use an HTTPS origin that exactly matches the address in the browser. Route all public requests through a trusted proxy. Overwrite the configured IP header and deny direct access to the origin. Review CSP, retention of personal data, provider quotas and log redaction.
3. Open /connect in a [Phantom browser](https://docs.phantom.com/solana/integrating-phantom) on the deployment domain. Cancel the first prompt and check that no session was created. Retry, check the address and host, and approve only a sign-in message. Verify /api/auth/me, reload /profile, change accounts and explicitly choose link or switch. Try a rejected link, a verified second address, unlinking and session revocation. Repeat on the target mobile browser. Never share a private key, seed phrase or signed payload.
4. Open a room in two independent browser profiles. Confirm both ready states, a common slot, one final result and no counterparty data in the personal balance receipt. Check behavior with a third unauthenticated client and a temporary RPC outage.
5. Compare paid provider snapshots against a known wallet for the required durations and permissions. Run a ranked draft with actual start and end reads before enabling rewards. Confirm the worker remains active while no browser is open. Monitor stale matches, missing quotes, unavailable snapshots and delivery failures.
6. Test outbound messaging only with authorized destinations. Confirm the configured test recipient, masked admin view, delivery result, forced disable and deletion. Check that support and moderation accounts cannot change protected settings.
7. Repeat dependency, type, build and client secret checks on the release image. Run an operating system image scan, independent security review and expected-load tests before opening a public service. The local automated suites cover neither those checks nor real browser wallet approval.
