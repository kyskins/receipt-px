import { adapters } from "./proofs";
import { normalizers } from "./address";
import { providers } from "./providers";
import {
  families,
  type Family,
  type ChainAddressNormalizer,
  type ChainAuthAdapter,
  type ChainAssetProvider,
} from "./types";
export type ChainRegistry = Record<
  Family,
  {
    normalize: ChainAddressNormalizer;
    auth: ChainAuthAdapter;
    assets: ChainAssetProvider;
  }
>;
export const registry = Object.fromEntries(
  families.map((f) => [
    f,
    { normalize: normalizers[f], auth: adapters[f], assets: providers[f] },
  ]),
) as ChainRegistry;
