import type { ChainConfig } from "@prisma/client";
import { createHash } from "node:crypto";
import type { ChainAssetProvider, RawAsset } from "../types";
export class MockMultiChainProvider implements ChainAssetProvider {
  async load(c: ChainConfig, address: string): Promise<RawAsset[]> {
    const units =
      createHash("sha256")
        .update(c.id + ":" + address)
        .digest()
        .readUInt32BE() % 100000;
    return [
      {
        contractOrMint: "NATIVE",
        assetStandard: "NATIVE" as const,
        symbol: c.nativeSymbol,
        balanceRaw: String(units),
        decimals: 3,
        priceUsd: "1",
      },
    ];
  }
}
