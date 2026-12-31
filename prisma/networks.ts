import type { ChainFamily } from "@prisma/client";
import { db } from "../lib/db";
import { getAddress } from "ethers";
const chains: [string, ChainFamily, string, string, number?][] = [
  ["solana", "SOLANA", "Solana", "SOL"],
  ["ethereum", "EVM", "Ethereum", "ETH", 1],
  ["arbitrum", "EVM", "Arbitrum", "ETH", 42161],
  ["base", "EVM", "Base", "ETH", 8453],
  ["optimism", "EVM", "Optimism", "ETH", 10],
  ["polygon", "EVM", "Polygon", "POL", 137],
  ["bsc", "EVM", "BNB Chain", "BNB", 56],
  ["avalanche", "EVM", "Avalanche", "AVAX", 43114],
  ["ton", "TON", "TON", "TON"],
  ["tron", "TRON", "TRON", "TRX"],
  ["bitcoin", "BITCOIN", "Bitcoin", "BTC"],
];
const stables: [string, string, string, number?][] = [
  ["solana", "USDT", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"],
  ["solana", "USDC", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"],
  ["ethereum", "USDT", "0xdac17f958d2ee523a2206206994597c13d831ec7"],
  ["ethereum", "USDC", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"],
  ["ethereum", "DAI", "0x6b175474e89094c44da98b954eedeac495271d0f", 18],
  ["arbitrum", "USDC", "0xaf88d065e77c8cc2239327c5edb3a432268e5831"],
  ["arbitrum", "USDT", "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9"],
  ["base", "USDC", "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"],
  ["optimism", "USDC", "0x0b2c639c533813f4aa9d7837caf62653d097ff85"],
  ["polygon", "USDC", "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359"],
  ["avalanche", "USDC", "0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e"],
  [
    "ton",
    "USDT",
    "0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe",
  ],
  ["tron", "USDT", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"],
];
export async function seedChains() {
  await db.chainConfig.createMany({
    data: chains.map(
      ([id, chainFamily, name, nativeSymbol, chainIdNumeric], sortOrder) => ({
        id,
        chainFamily,
        name,
        nativeSymbol,
        chainIdNumeric,
        sortOrder,
        supportsEscrow: id === "solana",
      }),
    ),
    skipDuplicates: true,
  });
  await db.canonicalStablecoin.createMany({
    data: stables.map(([chainId, symbol, contractOrMint, decimals = 6]) => ({
      chainId,
      symbol,
      contractOrMint,
      decimals,
    })),
    skipDuplicates: true,
  });
  for (const w of await db.linkedWallet.findMany({
    where: { chainFamily: "EVM", loginEnabled: false },
  })) {
    const displayAddress = getAddress(w.addressCanonical);
    if (w.displayAddress !== displayAddress)
      await db.linkedWallet.update({
        where: { id: w.id },
        data: { displayAddress },
      });
  }
}
