import { PublicKey, type Connection } from "@solana/web3.js";
import { Fault } from "../db";
import { SolanaEscrowAdapter, tokenAccount, tokenProgram } from "./adapter";

// One signer for each player instruction. Account creation can cost more.
const BASE_FEE = 5_000;

export async function readDevnetFunds(
  rpc: Pick<Connection, "getMultipleAccountsInfo">,
  owner: PublicKey,
  mint: PublicKey,
) {
  const [wallet, token] = await rpc.getMultipleAccountsInfo([
    owner,
    tokenAccount(owner, mint),
  ]);
  const lamports = wallet?.lamports ?? 0;
  const tokens =
    token?.owner.equals(tokenProgram) &&
    token.data.length >= 165 &&
    token.data.subarray(0, 32).equals(mint.toBuffer()) &&
    token.data.subarray(32, 64).equals(owner.toBuffer()) &&
    token.data[108] === 1
      ? token.data.readBigUInt64LE(64)
      : 0n;
  return { lamports, tokens, hasFee: lamports >= BASE_FEE };
}

export async function requireDevnetFunds(
  address: string,
  mint: string,
  amount: bigint,
  rpc: Pick<Connection, "getMultipleAccountsInfo"> = new SolanaEscrowAdapter(
    "DEVNET",
  ).rpc,
) {
  const funds = await readDevnetFunds(
    rpc,
    new PublicKey(address),
    new PublicKey(mint),
  ).catch(() => {
    throw new Fault("Devnet balance check unavailable. Retry shortly.", 503);
  });
  if (!funds.hasFee) throw new Fault("Insufficient Devnet SOL for fees", 409);
  if (funds.tokens < amount) throw new Fault("Insufficient TEST SPL", 409);
}
