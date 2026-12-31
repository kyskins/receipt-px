import { db, asJson } from "../lib/db";
import { MockMultiChainProvider } from "../lib/chains/providers/mock";
import { Address } from "@ton/core";
import { getAddress } from "ethers";
import { PublicKey } from "@solana/web3.js";
import { TronWeb } from "tronweb";
import { payments } from "bitcoinjs-lib";
import { createHash } from "node:crypto";
// Explicit development fixtures. No signing keys and no sign-in, XP or ranking.
export async function demoProfiles() {
  const url = new URL(process.env.DATABASE_URL!);
  if (
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    !url.pathname.endsWith("_test") ||
    process.env.NODE_ENV === "production"
  )
    throw Error("Local test database required");
  const chains = await db.chainConfig.findMany({ where: { isEnabled: true } });
  const mock = new MockMultiChainProvider();
  for (const i of [1, 2, 3]) {
    const username = "px_demo_" + i;
    const digest = createHash("sha256").update(username).digest();
    const identity = {
      SOLANA: new PublicKey(digest).toBase58(),
      EVM: "0x" + digest.subarray(0, 20).toString("hex"),
      TON: "0:" + digest.toString("hex"),
      TRON: TronWeb.address.fromHex(
        "41" + digest.subarray(0, 20).toString("hex"),
      ),
      BITCOIN: payments.p2wpkh({ hash: digest.subarray(0, 20) }).address!,
    };
    const byChain: Record<string, number> = {};
    for (const c of chains) {
      if (c.chainFamily === "SUI") continue;
      const [v] = await mock.load(c, identity[c.chainFamily]);
      byChain[c.id] = Number(v.balanceRaw) / 10 ** v.decimals;
    }
    await db.user.upsert({
      where: { usernameNormalized: username },
      update: {},
      create: {
        usernameNormalized: username,
        username,
        isDemo: true,
        excludeFromLeaderboard: true,
        walletAddress: identity.SOLANA,
        primaryWalletAddress: identity.SOLANA,
        primarySolanaWallet: identity.SOLANA,
        cachedBreakdown: asJson({ byChain, source: "DEMO DATA" }),
        cachedBalanceUsdt: Object.values(byChain).reduce((a, b) => a + b, 0),
        cachedBalanceAt: new Date(),
        tags: [],
        badges: [],
        linkedWallets: {
          create: Object.entries(identity).map(([key, walletAddress]) => {
            const chainFamily = key as keyof typeof identity;
            return {
              chainFamily,
              chain: key,
              enabledNetworks: chains
                .filter((c) => c.chainFamily === key)
                .map((c) => c.id),
              walletAddress,
              addressCanonical: walletAddress,
              displayAddress:
                key === "EVM"
                  ? getAddress(walletAddress)
                  : key === "TON"
                    ? Address.parse(walletAddress).toString()
                    : walletAddress,
              loginEnabled: false,
              isPrimary: key === "SOLANA",
              isVerified: false,
              walletProvider: "OTHER" as const,
            };
          }),
        },
      },
    });
  }
}
