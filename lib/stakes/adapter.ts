import {
  PublicKey,
  TransactionInstruction,
  Transaction,
  SystemProgram,
  Connection,
} from "@solana/web3.js";
import { createHash } from "node:crypto";
import type { StakedMatch } from "@prisma/client";
import { Fault, post, type Tx } from "../db";
import type { Action } from "./settings";
import type { Outcome } from "./roi";
export const tokenProgram = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);
const ataProgram = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);
export const sha = (s: string) => createHash("sha256").update(s).digest();
export const matchCodeToIdBytes = (code: string) => sha("b4b:" + code);
export const discriminator = (s: string) => sha(s).subarray(0, 8);
export function pdas(program: string, code: string) {
  const id = matchCodeToIdBytes(code),
    pid = new PublicKey(program);
  const pda = (name: string, ...seeds: Buffer[]) =>
    PublicKey.findProgramAddressSync([Buffer.from(name), ...seeds], pid)[0];
  return {
    id,
    pid,
    escrow: pda("match", id),
    vault: pda("vault", id),
    used: pda("used", id),
    config: pda("config"),
    allowed: (mint: PublicKey) => pda("mint", mint.toBuffer()),
  };
}
const key = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({
  pubkey,
  isWritable,
  isSigner,
});
export function tokenAccount(owner: PublicKey, mint: PublicKey) {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), tokenProgram.toBuffer(), mint.toBuffer()],
    ataProgram,
  )[0];
}
export function ensureTokenAccount(
  payer: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
) {
  return new TransactionInstruction({
    programId: ataProgram,
    keys: [
      key(payer, true, true),
      key(tokenAccount(owner, mint), true),
      key(owner),
      key(mint),
      key(SystemProgram.programId),
      key(tokenProgram),
    ],
    data: Buffer.from([1]),
  });
}
function num(n: bigint, size = 8) {
  const b = Buffer.alloc(size);
  if (size === 8) b.writeBigUInt64LE(n);
  else b.writeUInt16LE(Number(n));
  return b;
}
export function expectedOwner(m: StakedMatch, op: Action) {
  if (op === "OPPONENT" || op === "CLAIM_OPPONENT") return m.opponentWallet;
  if (op === "CLAIM_TREASURY") return m.treasury;
  if (op === "RESOLVE") return m.resolverAuthority;
  return m.creatorWallet;
}
export class SandboxStakeAdapter {
  static async transfer(
    t: Tx,
    userId: string,
    m: StakedMatch,
    raw: string,
    direction: 1 | -1,
    ref: string,
  ) {
    const n = BigInt(raw);
    if (n % 1000000n || m.network !== "SANDBOX" || m.feeBps !== 0)
      throw new Fault("Invalid credit amount");
    if (n)
      await post(
        t,
        userId,
        "SANDBOX",
        direction * Number(n / 1000000n),
        ref,
        "SANDBOX",
        undefined,
        m.id + ":" + ref,
      );
  }
}
export function instruction(
  m: StakedMatch,
  op: Action,
  actor: string,
  outcome?: Outcome,
) {
  if (!m.programId || !m.treasury || !m.resolverAuthority)
    throw new Fault("Missing program snapshot");
  if (op !== "TIMEOUT_REFUND" && actor !== expectedOwner(m, op))
    throw new Fault("Wrong signer", 403);
  const p = pdas(m.programId, m.matchCode),
    mint = new PublicKey(m.mint),
    owner = new PublicKey(actor);
  const ata = tokenAccount(owner, mint);
  const names = {
    CREATOR: "create_and_deposit",
    OPPONENT: "join_and_deposit",
    CANCEL: "cancel_open",
    TIMEOUT_REFUND: "trigger_timeout_refund",
    RESOLVE: "resolve_match",
    CLAIM_CREATOR: "claim",
    CLAIM_OPPONENT: "claim",
    CLAIM_TREASURY: "claim",
  };
  const data: Buffer[] = [discriminator("global:" + names[op])];
  let keys = [key(owner, op === "CREATOR", true), key(p.escrow, true)];
  const tokens = [
    key(mint),
    key(p.vault, true),
    key(ata, true),
    key(tokenProgram),
  ];
  if (op === "CREATOR") {
    keys = [
      key(owner, true, true),
      key(p.config),
      key(mint),
      key(p.allowed(mint)),
      key(p.used, true),
      key(p.escrow, true),
      ...tokens.slice(1),
      key(SystemProgram.programId),
    ];
    data.push(
      p.id,
      num(BigInt(m.stakeAmountRaw)),
      num(BigInt(m.feeBps), 2),
      num(BigInt(Math.floor(+m.joinDeadline / 1000))),
      num(BigInt(Math.floor(+m.resolveDeadline / 1000))),
      Buffer.from([m.expectedOpponent ? 1 : 0]),
    );
    if (m.expectedOpponent)
      data.push(new PublicKey(m.expectedOpponent).toBuffer());
  } else if (op === "RESOLVE") {
    if (!outcome) throw new Fault("Missing outcome");
    data.push(
      Buffer.from([{ CreatorWins: 0, OpponentWins: 1, Draw: 2 }[outcome]]),
    );
  } else if (op === "OPPONENT" || op.startsWith("CLAIM_")) {
    keys.push(...tokens);
    // Append readonly PDAs so old Devnet deployments can still parse the prefix.
    if (op === "OPPONENT") keys.push(key(p.config), key(p.allowed(mint)));
    else
      data.push(
        Buffer.from([
          op === "CLAIM_CREATOR" ? 0 : op === "CLAIM_OPPONENT" ? 1 : 2,
        ]),
      );
  }
  const ix = new TransactionInstruction({
    programId: p.pid,
    keys,
    data: Buffer.concat(data),
  });
  return { ix, ensureAta: ensureTokenAccount(owner, owner, mint) };
}
export class SolanaEscrowAdapter {
  readonly rpc: Connection;
  readonly commitment: "confirmed" | "finalized";
  constructor(readonly network: string) {
    if (network !== "DEVNET" && network !== "MAINNET")
      throw new Fault("Not a chain match", 409);
    this.commitment = network === "MAINNET" ? "finalized" : "confirmed";
    this.rpc = new Connection(
      network === "MAINNET"
        ? "https://api.mainnet-beta.solana.com"
        : "https://api.devnet.solana.com",
      {
        commitment: this.commitment,
        disableRetryOnRateLimit: true,
        fetch: (url, opts) =>
          fetch(url, {
            ...opts,
            signal: AbortSignal.timeout(8000),
            redirect: "error",
            cache: "no-store",
          }),
      },
    );
  }
  async build(m: StakedMatch, op: Action, actor: string, outcome?: Outcome) {
    if (m.network !== "DEVNET" || this.network !== "DEVNET")
      throw new Fault("Mainnet locked", 403);
    const { ix, ensureAta } = instruction(m, op, actor, outcome);
    if (op === "CREATOR" || op === "OPPONENT") {
      const p = pdas(m.programId!, m.matchCode),
        mint = new PublicKey(m.mint);
      const [cfg, allow, token] = await this.rpc.getMultipleAccountsInfo(
        [p.config, p.allowed(mint), mint],
        this.commitment,
      );
      if (
        !cfg?.owner.equals(p.pid) ||
        !cfg.data.subarray(0, 8).equals(discriminator("account:Config")) ||
        !cfg.data
          .subarray(40, 72)
          .equals(new PublicKey(m.resolverAuthority!).toBuffer()) ||
        !cfg.data
          .subarray(72, 104)
          .equals(new PublicKey(m.treasury!).toBuffer()) ||
        cfg.data.readUInt16LE(104) < m.feeBps ||
        cfg.data[106] !== 0 ||
        !allow?.owner.equals(p.pid) ||
        !allow.data
          .subarray(0, 8)
          .equals(discriminator("account:AllowedMint")) ||
        !allow.data.subarray(8, 40).equals(mint.toBuffer()) ||
        allow.data[40] !== 1 ||
        !token?.owner.equals(tokenProgram) ||
        token.data[44] !== 6
      )
        throw new Fault("Devnet configuration mismatch", 409);
    }
    const tx = new Transaction({
      feePayer: new PublicKey(actor),
      ...(await this.rpc.getLatestBlockhash(this.commitment)),
    });
    if (op.startsWith("CLAIM_")) tx.add(ensureAta);
    return tx.add(ix);
  }
}
