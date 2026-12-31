import {
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import { ensureTokenAccount, tokenAccount, tokenProgram } from "./adapter";

export const GRANT_TOKENS = 100;
export const GRANT_LAMPORTS = 10_000_000;
export const GRANT_SOL = GRANT_LAMPORTS / LAMPORTS_PER_SOL;
export const GRANT_RAW = BigInt(GRANT_TOKENS) * 1_000_000n;
export const GRANT_INTERVAL = 24 * 60 * 60 * 1000;
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export function grantInstructions(
  source: PublicKey,
  recipient: PublicKey,
  mint: PublicKey,
) {
  // Classic SPL TransferChecked. Only the funded distributor signs and pays rent.
  const data = Buffer.alloc(10);
  data[0] = 12;
  data.writeBigUInt64LE(GRANT_RAW, 1);
  data[9] = 6;
  return [
    ensureTokenAccount(source, recipient, mint),
    new TransactionInstruction({
      programId: tokenProgram,
      keys: [
        {
          pubkey: tokenAccount(source, mint),
          isWritable: true,
          isSigner: false,
        },
        { pubkey: mint, isWritable: false, isSigner: false },
        {
          pubkey: tokenAccount(recipient, mint),
          isWritable: true,
          isSigner: false,
        },
        { pubkey: source, isWritable: false, isSigner: true },
      ],
      data,
    }),
    SystemProgram.transfer({
      fromPubkey: source,
      toPubkey: recipient,
      lamports: GRANT_LAMPORTS,
    }),
  ];
}

export function grantState(
  status: { err: unknown; confirmationStatus?: string } | null,
  expired: boolean,
) {
  if (!status) return expired ? "failed" : "pending";
  if (
    status.confirmationStatus !== "finalized" &&
    status.confirmationStatus !== "confirmed"
  )
    return "pending";
  return status.err ? "failed" : "confirmed";
}
