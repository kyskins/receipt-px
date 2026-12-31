import { Address } from "@ton/core";
import { TronWeb } from "tronweb";
import { PublicKey } from "@solana/web3.js";
import { bitcoinAddress } from "../bitcoin";
import { ethAddress } from "../ethereum";
import { families, type ChainAddressNormalizer, type Family } from "./types";
const invalid = (): never => {
  throw Error("Invalid mainnet address");
};
export const normalizers: Record<Family, ChainAddressNormalizer> = {
  SOLANA(value) {
    const a = new PublicKey(value).toBase58();
    if (a !== value) invalid();
    return { chainFamily: "SOLANA", addressCanonical: a, displayAddress: a };
  },
  EVM(value) {
    const a = ethAddress(value);
    return {
      chainFamily: "EVM",
      addressCanonical: a.toLowerCase(),
      displayAddress: a,
    };
  },
  TON(value) {
    const raw = /^0:[a-fA-F0-9]{64}$/.test(value);
    if (
      !raw &&
      (!/^[\w+/\-]{48}$/.test(value) || Address.parseFriendly(value).isTestOnly)
    )
      invalid();
    const a = Address.parse(value);
    if (a.workChain !== 0) invalid();
    return {
      chainFamily: "TON",
      addressCanonical: a.toRawString(),
      displayAddress: a.toString({ bounceable: false }),
    };
  },
  TRON(value) {
    if (
      !/^(?:41[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33})$/.test(value) ||
      !TronWeb.isAddress(value)
    )
      invalid();
    const a = value.startsWith("41") ? TronWeb.address.fromHex(value) : value;
    return { chainFamily: "TRON", addressCanonical: a, displayAddress: a };
  },
  BITCOIN(value) {
    const a = bitcoinAddress.parse(value);
    if (
      !/^(?:[13]|bc1q|bc1p)/.test(a) ||
      (a.startsWith("bc1p") && a.length !== 62)
    )
      invalid();
    return { chainFamily: "BITCOIN", addressCanonical: a, displayAddress: a };
  },
};
export function normalizeAddress(family: Family, value: string) {
  if (!value || value.length > 100) invalid();
  return normalizers[family](value.trim());
}
export function detectChainFromAddress(value: string) {
  return families.filter((f) => {
    try {
      return !!normalizeAddress(f, value);
    } catch {
      return false;
    }
  });
}
