import { address as bitcoin } from "bitcoinjs-lib";
import { Verifier } from "bip322-js";
import { z } from "zod";
import type { EthereumProof } from "./ethereum";

export const bitcoinAddress = z
  .string()
  .trim()
  .min(14)
  .max(90)
  .refine((value) => {
    try {
      bitcoin.toOutputScript(value);
      return true;
    } catch {
      return false;
    }
  })
  .transform((value) =>
    value.startsWith("BC1") ? value.toLowerCase() : value,
  );

export function bitcoinMessage(
  origin: string,
  address: string,
  profile: string,
  proof: EthereumProof,
) {
  return [
    "RECEIPT.PX Bitcoin address verification",
    "Site: " + origin,
    "Address: " + address,
    "Profile: " + profile,
    "Verify ownership only. No transfers or login access.",
    "Nonce: " + proof.nonce,
    "Issued: " + proof.issuedAt,
    "Expires: " + proof.expirationTime,
  ].join("\n");
}
export function verifyBitcoin(
  message: string,
  address: string,
  signature: string,
) {
  try {
    return Verifier.verifySignature(address, message, signature, true);
  } catch {
    return false;
  }
}
