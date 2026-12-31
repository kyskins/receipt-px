import type { AssetStandard, ChainFamily, ChainConfig } from "@prisma/client";
export type { ChainFamily };
export const families = ["SOLANA", "EVM", "TON", "TRON", "BITCOIN"] as const;
export type Family = (typeof families)[number];
export interface Identity {
  chainFamily: ChainFamily;
  addressCanonical: string;
  displayAddress: string;
}
export interface ChainAddressNormalizer {
  (value: string): Identity;
}
export interface Challenge {
  origin: string;
  nonce: string;
  address: string;
  issuedAt: Date;
  expirationTime: Date;
  linkTo?: string;
  network: string;
  chainId?: number;
}
export interface ChainAuthAdapter {
  challenge: (c: Challenge) => { message: string; input?: unknown };
  verify: (
    c: Challenge,
    signature: string,
    proof?: unknown,
  ) => Promise<boolean>;
}
export interface RawAsset {
  assetStandard: AssetStandard;
  contractOrMint: string;
  symbol: string;
  balanceRaw: string;
  decimals: number;
  priceUsd?: string;
  liquidityUsd?: number;
  volume24h?: number;
  risk?: boolean;
  trusted?: boolean;
  excludeReason?: string;
}
export interface ChainAssetProvider {
  load: (
    chain: ChainConfig,
    address: string,
    stables?: readonly Pick<
      RawAsset,
      "contractOrMint" | "symbol" | "decimals"
    >[],
  ) => Promise<RawAsset[]>;
}
export interface PriceFeedAdapter {
  quotes: () => Promise<Record<string, string>>;
}
export interface EscrowChainAdapter<T> {
  family: ChainFamily;
  prepareDeposit: (owner: string, amountRaw: bigint) => Promise<T>;
  verifyDeposit: (
    receipt: string,
    owner: string,
    amountRaw: bigint,
  ) => Promise<boolean>;
}
export interface CexReadOnly {
  assertPermissions: () => Promise<{ trade: false; withdraw: false }>;
  holdings: () => Promise<RawAsset[]>;
}
