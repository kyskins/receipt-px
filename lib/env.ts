import "server-only";
import { z } from "zod";
import { walletAddress } from "./wallet";
const optional = z
  .string()
  .optional()
  .transform((v) => v || undefined);
const schema = z
  .object({
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//),
    APP_ORIGIN: z
      .url()
      .refine(
        (v) =>
          new URL(v).origin === v &&
          (v.startsWith("https:") ||
            process.env.NODE_ENV !== "production" ||
            ["localhost", "127.0.0.1"].includes(new URL(v).hostname)),
      ),
    SESSION_SECRET: z.string().refine((v) => Buffer.byteLength(v.trim()) >= 32),
    ADMIN_WALLETS: z
      .string()
      .default("")
      .transform((s) =>
        s
          .split(",")
          .map((w) => w.trim())
          .filter(Boolean),
      )
      .pipe(z.array(walletAddress)),

    WEBHOOK_ENCRYPTION_KEY: optional.pipe(
      z
        .string()
        .regex(/^[a-f0-9]{64}$/i)
        .optional(),
    ),
    CRON_SECRET: optional.pipe(z.string().min(32).optional()),
    SOLANA_RPC_URL: optional.pipe(z.url({ protocol: /^https$/ }).optional()),
    ENABLE_CEX_READONLY: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    EVM_INDEXER_API_KEY: optional,
    TONAPI_KEY: optional,
    TRONGRID_API_KEY: optional,
    COINGECKO_API_KEY: optional,
    EVM_RPC_URLS_JSON: optional.pipe(
      z
        .string()
        .refine((raw) => {
          try {
            const map = JSON.parse(raw);
            return (
              !!map &&
              typeof map === "object" &&
              !Array.isArray(map) &&
              Object.entries(map).every(
                ([id, url]) =>
                  /^[a-z0-9_-]+$/i.test(id) &&
                  typeof url === "string" &&
                  new URL(url).protocol === "https:",
              )
            );
          } catch {
            return false;
          }
        })
        .optional(),
    ),
    BTC_ESPLORA_URL: optional.pipe(
      z
        .string()
        .refine((s) =>
          [
            "https://mempool.space/api",
            "https://blockstream.info/api",
          ].includes(s.replace(/\/$/, "")),
        )
        .optional(),
    ),
    JUPITER_API_KEY: optional,
    BIRDEYE_API_KEY: optional,
    HELIUS_API_KEY: optional,
    STAKES_PROGRAM_ID: optional.pipe(walletAddress.optional()),
    SIWS_CHAIN_ID: z
      .enum(["solana:mainnet", "solana:devnet"])
      .default("solana:mainnet"),
    STAKES_MAINNET_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((s) => s === "true"),
    TREASURY_WALLET: optional.pipe(walletAddress.optional()),
    RESOLVER_PUBKEY: optional.pipe(walletAddress.optional()),
    RESOLVER_SECRET_KEY: optional,
    DEVNET_USDC_MINT: optional.pipe(walletAddress.optional()),
    DEVNET_FAUCET_SECRET_KEY: optional,
    SOLANA_TRACKER_API_KEY: optional,
    TRUST_PROXY: z
      .enum(["none", "cloudflare", "vercel", "nginx", "ngrok-caddy"])
      .default("none"),
    RATE_STORE: z.enum(["postgres", "memory"]).default("postgres"),
    REDIS_URL: optional.pipe(
      z
        .string()
        .regex(/^https:\/\/[a-z0-9-]+\.upstash\.io$/)
        .optional(),
    ),
    REDIS_TOKEN: optional,
  })
  .refine((v) => !!v.REDIS_URL === !!v.REDIS_TOKEN, { path: ["REDIS_URL"] });
export function env() {
  const result = schema.safeParse(process.env);
  if (!result.success)
    throw Error(
      "Invalid server configuration: " +
        result.error.issues.map((i) => i.path[0]).join(", "),
    );
  return result.data;
}
