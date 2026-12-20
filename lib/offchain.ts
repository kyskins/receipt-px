import { address } from "@solana/addresses";
import {
  getOffchainMessageV0Encoder,
  getOffchainMessageV1Encoder,
  offchainMessageApplicationDomain,
  offchainMessageContentRestrictedAsciiOf1232BytesMax,
} from "@solana/offchain-messages";
import bs58 from "bs58";
export type SignatureFormat = "siws" | "ocms-v0" | "ocms-v1";

// Rebuild the bytes from the server challenge and its single required signer.
// Ledger v0 clear signing accepts printable ASCII, so encode line breaks visibly.
export function signingBytes(
  message: string,
  key: string,
  format: SignatureFormat,
) {
  if (format === "siws") return new TextEncoder().encode(message);
  const requiredSignatories = [{ address: address(key) }];
  if (format === "ocms-v1")
    return Uint8Array.from(
      getOffchainMessageV1Encoder().encode({
        version: 1,
        requiredSignatories,
        content: message,
      }),
    );
  const domain = new Uint8Array(32);
  domain.set(new TextEncoder().encode("RECEIPT.PX"));
  return Uint8Array.from(
    getOffchainMessageV0Encoder().encode({
      version: 0,
      requiredSignatories,
      applicationDomain: offchainMessageApplicationDomain(bs58.encode(domain)),
      content: offchainMessageContentRestrictedAsciiOf1232BytesMax(
        message.replaceAll("\n", " | "),
      ),
    }),
  );
}
