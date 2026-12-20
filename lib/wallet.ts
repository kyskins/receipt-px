import { signingBytes, type SignatureFormat } from "./offchain";
import { ed25519 } from "@noble/curves/ed25519.js";
import bs58 from "bs58";
import { address } from "./model";
export const walletAddress = address.refine((value) => {
  try {
    const p = ed25519.Point.fromBytes(bs58.decode(value), false);
    return !p.isSmallOrder() && p.isTorsionFree();
  } catch {
    return false;
  }
});
export function verifySignature(
  message: string,
  publicKey: string,
  signature: Uint8Array,
  format: SignatureFormat = "siws",
) {
  return (
    signature.length === 64 &&
    ed25519.verify(
      signature,
      signingBytes(message, publicKey, format),
      bs58.decode(publicKey),
      { zip215: false },
    )
  );
}
