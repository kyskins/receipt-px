import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import "dotenv/config";
const secrets = [
  "REDIS_TOKEN",
  "REDIS_URL",
  "WEBHOOK_ENCRYPTION_KEY",
  "SESSION_SECRET",
  "RESOLVER_SECRET_KEY",
  "DEVNET_FAUCET_SECRET_KEY",
  "CRON_SECRET",
  "APP_DB_PASSWORD",
  "POSTGRES_PASSWORD",
  "DATABASE_URL",
  "ADMIN_WALLETS",
  "SOLANA_TRACKER_API_KEY",
  "BIRDEYE_API_KEY",
  "HELIUS_API_KEY",
  "SOLANA_RPC_URL",
  "JUPITER_API_KEY",
  "EVM_RPC_URLS_JSON",
  "EVM_INDEXER_API_KEY",
  "TONAPI_KEY",
  "TRONGRID_API_KEY",
  "COINGECKO_API_KEY",
];
const root = ".next/static/";
const files = readdirSync(root, { recursive: true }).filter((n) =>
  n.endsWith(".js"),
);
assert(files.length > 0);
for (const file of files) {
  const source = readFileSync(root + file, "utf8");
  for (const name of secrets) {
    const value = process.env[name];
    assert(
      !source.includes(name) && (!value || !source.includes(value)),
      name + " in " + file,
    );
  }
}
console.log("No server secrets found in " + files.length + " client chunks");
