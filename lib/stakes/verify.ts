import { PublicKey } from "@solana/web3.js";
import type { StakedMatch } from "@prisma/client";
import { Fault, type Tx } from "../db";
import {
  pdas,
  instruction,
  discriminator,
  tokenProgram,
  SolanaEscrowAdapter,
} from "./adapter";
import type { Action } from "./settings";
import { payout, type Outcome } from "./roi";
export { matchCodeToIdBytes } from "./adapter";
function check(ok: unknown, error = "INVALID_ESCROW"): asserts ok {
  if (!ok) throw new Fault(error, 409);
}
export function decodeEscrow(buf: Buffer) {
  let offset = 0;
  const bytes = (n: number) => {
    const s = buf.subarray(offset, (offset += n));
    check(s.length === n);
    return s;
  };
  const pub = () => new PublicKey(bytes(32)).toBase58(),
    u64 = () => bytes(8).readBigUInt64LE();
  check(bytes(8).equals(discriminator("account:MatchEscrow")));
  const seedHex = bytes(32).toString("hex"),
    creator = pub(),
    opponent = pub(),
    has = bytes(1)[0];
  check(has <= 1);
  return {
    seedHex,
    creator,
    opponent,
    expected: has ? pub() : null,
    mint: pub(),
    token: pub(),
    treasury: pub(),
    resolver: pub(),
    stake: u64(),
    fee: bytes(2).readUInt16LE(),
    state: bytes(1)[0],
    claims: [u64(), u64(), u64()],
    join: u64(),
    resolve: u64(),
  };
}
export function validateEscrow(
  m: StakedMatch,
  op: Action,
  e: ReturnType<typeof decodeEscrow>,
  vault: bigint,
) {
  const p = pdas(m.programId!, m.matchCode);
  check(
    p.id.toString("hex") === m.seedHex &&
      p.escrow.toBase58() === m.escrowPda &&
      p.vault.toBase58() === m.vaultPda,
  );
  check(
    e.seedHex === m.seedHex &&
      e.creator === m.creatorWallet &&
      e.expected === m.expectedOpponent &&
      e.token === tokenProgram.toBase58() &&
      e.mint === m.mint &&
      e.treasury === m.treasury &&
      e.resolver === m.resolverAuthority &&
      e.stake === BigInt(m.stakeAmountRaw) &&
      e.fee === m.feeBps &&
      m.mintDecimals === 6,
  );
  check(
    e.join === BigInt(Math.floor(+m.joinDeadline / 1000)) &&
      e.resolve === BigInt(Math.floor(+m.resolveDeadline / 1000)),
  );
  if (e.state !== 0 && e.state !== 3) check(e.opponent === m.opponentWallet);
  if (op === "CREATOR") check(e.state === 0 && vault >= e.stake);
  if (op === "OPPONENT") check(e.state === 1 && vault === e.stake * 2n);
  if (op === "RESOLVE") check(e.state === 2);
  if (op === "CANCEL") check(e.state === 3);
  if (op === "TIMEOUT_REFUND")
    check(e.state === (m.status === "OPEN" || m.status === "JOINING" ? 3 : 4));
  if (op.startsWith("CLAIM_"))
    check(
      [2, 3, 4].includes(e.state) &&
        e.claims[
          op === "CLAIM_CREATOR" ? 0 : op === "CLAIM_OPPONENT" ? 1 : 2
        ] === 0n,
    );
  check(e.claims.reduce((n, v) => n + v, 0n) <= vault);
}
export function validateInstruction(
  m: StakedMatch,
  op: Action,
  actor: string,
  keys: string[],
  signers: string[],
  calls: {
    programIdIndex: number;
    accountKeyIndexes: number[];
    data: Uint8Array;
  }[],
  outcome?: Outcome,
) {
  const { ix } = instruction(m, op, actor, outcome);
  check(
    signers.includes(actor) && keys.includes(ix.programId.toBase58()),
    "WRONG_SIGNER_OR_PROGRAM",
  );
  check(
    calls.some(
      (c) =>
        keys[c.programIdIndex] === ix.programId.toBase58() &&
        Buffer.from(c.data).equals(ix.data) &&
        c.accountKeyIndexes.length === ix.keys.length &&
        ix.keys.every(
          (a, i) => a.pubkey.toBase58() === keys[c.accountKeyIndexes[i]],
        ),
    ),
    "WRONG_INSTRUCTION",
  );
}
export async function verifyAndConfirmDeposit(
  m: StakedMatch,
  op: Action,
  actor: string,
  signature: string,
  outcome?: Outcome,
  adapter = new SolanaEscrowAdapter(m.network),
) {
  const { rpc, commitment } = adapter;
  const tx = await rpc.getTransaction(signature, {
    commitment,
    maxSupportedTransactionVersion: 0,
  });
  check(
    tx?.meta &&
      tx.meta.err === null &&
      tx.transaction.signatures[0] === signature,
    "TX_NOT_CONFIRMED",
  );
  const msg = tx.transaction.message,
    keys = msg.getAccountKeys({
      accountKeysFromLookups: tx.meta.loadedAddresses,
    });
  const names = Array.from({ length: keys.length }, (_, i) =>
    keys.get(i)!.toBase58(),
  );
  validateInstruction(
    m,
    op,
    actor,
    names,
    names.filter((_, i) => msg.isAccountSigner(i)),
    msg.compiledInstructions,
    outcome,
  );
  const p = pdas(m.programId!, m.matchCode);
  const [[escrow, vault], balance] = await Promise.all([
    rpc.getMultipleAccountsInfo([p.escrow, p.vault], {
      commitment,
      minContextSlot: tx.slot,
    }),
    rpc.getTokenAccountBalance(p.vault, commitment),
  ]);
  check(escrow && vault);
  check(
    escrow.owner.equals(p.pid) &&
      vault?.owner.equals(tokenProgram) &&
      vault.data.length === 165 &&
      vault.data.subarray(0, 32).equals(new PublicKey(m.mint).toBuffer()) &&
      vault.data.subarray(32, 64).equals(p.escrow.toBuffer()),
  );
  check(
    balance.context.slot >= tx.slot &&
      balance.value.decimals === 6 &&
      vault.data.readBigUInt64LE(64) === BigInt(balance.value.amount),
  );
  const decoded = decodeEscrow(escrow.data);
  validateEscrow(m, op, decoded, BigInt(balance.value.amount));
  if (op === "RESOLVE") {
    check(outcome, "MISSING_OUTCOME");
    const v = payout(m.stakeAmountRaw, m.feeBps, outcome);
    check(
      decoded.claims.every(
        (x, i) =>
          x ===
          BigInt([v.claimCreatorRaw, v.claimOpponentRaw, v.claimFeeRaw][i]),
      ),
      "INVALID_ALLOCATION",
    );
  }
  return decoded;
}
export async function recordEvent(
  t: Tx,
  m: StakedMatch,
  action: string,
  signature: string,
  patch: import("@prisma/client").Prisma.StakedMatchUncheckedUpdateManyInput,
) {
  const created = await t.escrowEvent.createMany({
    data: [{ matchId: m.id, action, txSignature: signature }],
    skipDuplicates: true,
  });
  check(created.count === 1, "DUPLICATE_SIGNATURE");
  const result = await t.stakedMatch.updateMany({
    where: { id: m.id, revision: m.revision, status: m.status },
    data: { ...patch, revision: { increment: 1 } },
  });
  check(result.count === 1, "STATE_RACE_CONFLICT");
}
