import { z } from "zod";
import bs58 from "bs58";
import { createHash } from "node:crypto";
import { Address, Cell, loadStateInit, contractAddress } from "@ton/core";

import { utils } from "tronweb";
import { ed25519 } from "@noble/curves/ed25519.js";
import { createSiweMessage } from "viem/siwe";
import {
  getAddress,
  verifyMessage,
  hashMessage,
  encodeFunctionData,
  parseAbi,
  isHex,
} from "viem";
import { createSignInMessageText } from "@solana/wallet-standard-util";
import { inputFor } from "../siws";
import { verifySignature, walletAddress } from "../wallet";
import { verifyBitcoin } from "../bitcoin";
import type { Challenge, ChainAuthAdapter, Family } from "./types";
import { rpc, rpcUrl, readApi } from "./providers/http";
const sha = (b: Buffer) => createHash("sha256").update(b).digest();
const ton = z.object({
  stateInit: z.string().min(12).max(16000),
  domain: z.object({ value: z.string(), lengthBytes: z.int() }),
  timestamp: z.coerce.number().int().positive(),
  payload: z.string(),
  chain: z.literal("-239"),
});
export function tonDigest(
  address: string,
  domain: string,
  seconds: number,
  payload: string,
) {
  const a = Address.parse(address),
    wc = Buffer.alloc(4),
    length = Buffer.alloc(4),
    ts = Buffer.alloc(8);
  wc.writeInt32BE(a.workChain);
  length.writeUInt32LE(Buffer.byteLength(domain));
  ts.writeBigUInt64LE(BigInt(seconds));
  const msg = Buffer.concat([
    Buffer.from("ton-proof-item-v2/"),
    wc,
    a.hash,
    length,
    Buffer.from(domain),
    ts,
    Buffer.from(payload),
  ]);
  return sha(
    Buffer.concat([
      Buffer.from([255, 255]),
      Buffer.from("ton-connect"),
      sha(msg),
    ]),
  );
}
async function tonKey(address: string, state: string) {
  const a = Address.parse(address),
    init = loadStateInit(Cell.fromBase64(state).beginParse());
  if (!init.code || !init.data || !contractAddress(0, init).equals(a))
    throw Error("Wrong state");
  if (
    init.code.hash().toString("hex") ===
    "9149ae51c1e4689710cebf7830297b16acfbadb363a920a537893e7ffeeca768"
  ) {
    const base = "https://tonapi.io/v2/blockchain/accounts/" + a.toRawString(),
      headers: Record<string, string> = process.env.TONAPI_KEY
        ? { Authorization: "Bearer " + process.env.TONAPI_KEY }
        : {};
    const account = z
      .object({ code: z.string(), status: z.literal("active") })
      .parse(await readApi(base, headers));
    if (!Cell.fromBoc(Buffer.from(account.code, "hex"))[0].equals(init.code))
      throw Error("Unknown active code");
    const key = z
      .object({
        success: z.literal(true),
        stack: z.tuple([
          z.object({ num: z.string().regex(/^0x[\da-f]{1,64}$/i) }),
        ]),
      })
      .parse(await readApi(base + "/methods/get_public_key", headers));
    return Buffer.from(key.stack[0].num.slice(2).padStart(64, "0"), "hex");
  }
  // Code hashes and data layouts of standard fixed-key wallets, @ton/ton 16.3.
  const layouts = new Map([
    ["b61041a58a7980b946e8fb9e198e3c904d24799ffa36574ea4251c41a566f581", 3],
    ["84dafa449f98a6987789ba232358072bc0f76dc4524002a5d0918b9a75d2d599", 3],
    ["feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0", 4],
    ["20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f", 5],
  ]);
  const version = layouts.get(init.code.hash().toString("hex"));
  if (
    !version ||
    init.splitDepth != null ||
    init.special ||
    init.libraries?.size
  )
    throw Error("Unsupported TON contract");
  const s = init.data.beginParse();
  if (version === 5 && !s.loadBit()) throw Error("Signature disabled");
  if (
    s.loadUint(32) !== 0 ||
    s.loadUint(32) !== (version === 5 ? 2147483409 : 698983191)
  )
    throw Error("Unsupported wallet ID");
  const key = s.loadBuffer(32);
  if (version >= 4 && s.loadBit()) throw Error("Wallet extensions unsupported");
  s.endParse();
  return key;
}
const statement = (c: Challenge) =>
  c.linkTo
    ? "Link this wallet to RECEIPT.PX profile " +
      c.linkTo +
      ". This wallet will be able to sign in."
    : "Sign in to RECEIPT.PX. No transfers or spending permission.";
const text = (c: Challenge) => ({
  message: [
    new URL(c.origin).host,
    statement(c),
    "Address: " + c.address,
    "Network: " + c.network,
    "URI: " + c.origin,
    "Nonce: " + c.nonce,
    "Issued At: " + c.issuedAt.toISOString(),
    "Expiration Time: " + c.expirationTime.toISOString(),
  ].join("\n"),
});
export const adapters: Record<Family, ChainAuthAdapter> = {
  SOLANA: {
    challenge(c) {
      const input = inputFor(
        c.origin,
        c.address,
        c.nonce,
        c.issuedAt,
        c.expirationTime,
        c.linkTo,
        z.enum(["solana:mainnet", "solana:devnet"]).parse(c.network),
      );
      return { input, message: createSignInMessageText(input) };
    },
    async verify(c, sig, format) {
      return (
        walletAddress.safeParse(c.address).success &&
        verifySignature(
          this.challenge(c).message,
          c.address,
          bs58.decode(sig),
          z.enum(["siws", "ocms-v0", "ocms-v1"]).default("siws").parse(format),
        )
      );
    },
  },
  EVM: {
    challenge(c) {
      return {
        message: createSiweMessage({
          domain: new URL(c.origin).host,
          address: getAddress(c.address),
          statement: statement(c),
          uri: c.origin,
          version: "1",
          chainId: c.chainId!,
          nonce: c.nonce,
          issuedAt: c.issuedAt,
          expirationTime: c.expirationTime,
        }),
      };
    },
    async verify(c, signature) {
      if (!isHex(signature)) return false;
      const address = getAddress(c.address),
        message = this.challenge(c).message;
      if (
        await verifyMessage({ address, message, signature }).catch(() => false)
      )
        return true;
      const url = rpcUrl(c.network);
      if (
        !url ||
        BigInt(String(await rpc(url, "eth_chainId", []))) !== BigInt(c.chainId!)
      )
        return false;
      const data = encodeFunctionData({
        abi: parseAbi([
          "function isValidSignature(bytes32,bytes) view returns (bytes4)",
        ]),
        functionName: "isValidSignature",
        args: [hashMessage(message), signature],
      });
      return (
        (await rpc(url, "eth_call", [{ to: address, data }, "latest"])) ===
        "0x1626ba7e" + "0".repeat(56)
      );
    },
  },
  TON: {
    challenge(c) {
      return { message: c.nonce };
    },
    async verify(c, signature, proof) {
      const p = ton.parse(proof),
        domain = new URL(c.origin).host;
      if (
        p.domain.value !== domain ||
        p.domain.lengthBytes !== Buffer.byteLength(domain) ||
        p.payload !== c.nonce ||
        p.timestamp * 1000 < +c.issuedAt - 30000 ||
        p.timestamp * 1000 > Date.now() + 30000 ||
        p.timestamp * 1000 >= +c.expirationTime
      )
        return false;
      const key = await tonKey(c.address, p.stateInit);
      const point = ed25519.Point.fromBytes(key);
      return (
        !point.isSmallOrder() &&
        point.isTorsionFree() &&
        ed25519.verify(
          Buffer.from(signature, "base64"),
          tonDigest(c.address, domain, p.timestamp, p.payload),
          key,
          { zip215: false },
        )
      );
    },
  },
  TRON: {
    challenge: text,
    async verify(c, sig) {
      return utils.message.verifyMessage(text(c).message, sig) === c.address;
    },
  },
  BITCOIN: {
    challenge: text,
    async verify(c, sig) {
      return (
        sig.length <= 512 && verifyBitcoin(text(c).message, c.address, sig)
      );
    },
  },
};
export function freshChallenge(
  row: { usedAt: Date | null; createdAt: Date; expiresAt: Date },
  now = Date.now(),
) {
  return (
    !row.usedAt &&
    +row.expiresAt - +row.createdAt === 300000 &&
    +row.createdAt <= now + 30000 &&
    now < +row.expiresAt
  );
}
