import assert from "node:assert/strict";
import test from "node:test";
import { Wallet as EthereumWallet, getBytes } from "ethers";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { createSignInMessageText } from "@solana/wallet-standard-util";
import { checkInput, inputFor } from "../lib/siws";
import { standardSigner } from "../lib/solana-signer";
import { ethereumSigner } from "../lib/ethereum-provider";
import { ethereumMessage, verifyEthereum } from "../lib/ethereum";
import { signingBytes } from "../lib/offchain";
import { verifySignature } from "../lib/wallet";

const origin = "http://localhost:3197";
Object.defineProperty(globalThis, "location", { value: { origin } });
const a = nacl.sign.keyPair(),
  b = nacl.sign.keyPair();
const first = bs58.encode(a.publicKey),
  second = bs58.encode(b.publicKey);
const now = new Date(),
  end = new Date(+now + 300000);
const proof = {
  nonce: "d".repeat(64),
  issuedAt: now.toISOString(),
  expirationTime: end.toISOString(),
};
const input = inputFor(origin, second, proof.nonce, now, end, first);

test("Solana signMessage-only extension is selectable before connect and signs from the chosen account", async () => {
  let accounts: WalletAccount[] = [];
  const wallet = {
    name: "MetaMask",
    chains: ["solana:mainnet"],
    get accounts() {
      return accounts;
    },
    features: {
      "standard:connect": {
        connect: async () => {
          accounts = [a, b].map(({ publicKey }) => ({
            address: bs58.encode(publicKey),
            publicKey,
            chains: ["solana:mainnet"],
            features: ["solana:signMessage"],
          }));
          return { accounts };
        },
      },
      "solana:signMessage": {
        signMessage: async ({
          account,
          message,
        }: {
          account: WalletAccount;
          message: Uint8Array;
        }) => {
          assert.equal(account.address, second);
          return [
            {
              signature: nacl.sign.detached(message, b.secretKey),
              signedMessage: message,
            },
          ];
        },
      },
    },
  } as unknown as Wallet;
  const signer = standardSigner(wallet)!;
  assert.deepEqual(signer.accounts(), []);
  assert.deepEqual(await signer.connect(), [first, second]);
  const result = await signer.sign(second, input, first);
  assert(
    verifySignature(
      createSignInMessageText(input),
      second,
      result.signature,
      result.format,
    ),
  );
  accounts = accounts.slice(0, 1);
  await assert.rejects(signer.sign(second, input, first), /Wallet changed/);
});
test("SIWS preserves the configured cluster and rejects unknown chains", () => {
  const main = inputFor(origin, first, proof.nonce, now, end);
  assert.equal(main.chainId, "solana:mainnet");
  const dev = { ...main, chainId: "solana:devnet" as const };
  const message = createSignInMessageText(checkInput(dev, first));
  const signature = nacl.sign.detached(
    new TextEncoder().encode(message),
    a.secretKey,
  );
  assert(verifySignature(message, first, signature));
  assert(!verifySignature(createSignInMessageText(main), first, signature));
  assert.throws(() =>
    checkInput({ ...dev, chainId: "invalid" as never }, first),
  );
});
test("Phantom signs exact SIWS bytes with the selected account and never retries a rejection", async () => {
  const login = inputFor(
    origin,
    first,
    proof.nonce,
    now,
    end,
    undefined,
    "solana:devnet",
  );
  const text = createSignInMessageText(login);
  const account = {
    address: first,
    publicKey: a.publicKey,
    chains: ["solana:mainnet", "solana:devnet"],
    features: ["solana:signMessage"],
  };
  let mode = "ok";
  let calls = 0;
  const signer = standardSigner({
    name: "Phantom",
    chains: account.chains,
    accounts: [account],
    features: {
      "standard:connect": { connect: async () => ({ accounts: [account] }) },
      "solana:signIn": {
        signIn: () => assert.fail("Unexpected second prompt"),
      },
      "solana:signMessage": {
        signMessage: async (request: {
          account: WalletAccount;
          message: Uint8Array;
        }) => {
          calls++;
          assert.equal(request.account, account);
          assert.deepEqual(request.message, new TextEncoder().encode(text));
          if (mode === "cancel") throw Error("Request rejected");
          if (mode === "alter") request.message[0] ^= 1;
          return [
            {
              signedMessage: request.message,
              signature: nacl.sign.detached(request.message, a.secretKey),
            },
          ];
        },
      },
    },
  } as unknown as Wallet)!;
  const result = await signer.sign(first, login);
  assert(verifySignature(text, first, result.signature, result.format));
  mode = "alter";
  await assert.rejects(signer.sign(first, login), /Signed message mismatch/);
  mode = "cancel";
  await assert.rejects(signer.sign(first, login), /Request rejected/);
  assert.equal(calls, 3);
});
test("Ethereum account selection binds personal_sign to the reviewed account, origin and profile", async () => {
  const one = EthereumWallet.createRandom(),
    two = EthereumWallet.createRandom();
  let accounts = [one.address, two.address],
    chain = "0x1";
  const signer = ethereumSigner("MetaMask", {
    async request({ method, params }) {
      if (method === "eth_chainId") return chain;
      if (method === "eth_accounts" || method === "eth_requestAccounts")
        return accounts;
      assert.equal(method, "personal_sign");
      assert.equal(params?.[1], two.address);
      return two.signMessage(getBytes(String(params?.[0])));
    },
  });
  assert.deepEqual(await signer.connect(), accounts);
  const signature = await signer.signEthereum(two.address, proof, first);
  const message = ethereumMessage(origin, two.address, first, proof);
  assert(verifyEthereum(message, two.address, signature));
  assert(!verifyEthereum(message, one.address, signature));
  assert(
    !verifyEthereum(
      ethereumMessage(origin, two.address, second, proof),
      two.address,
      signature,
    ),
  );
  assert(
    !verifyEthereum(
      ethereumMessage(origin + "1", two.address, first, proof),
      two.address,
      signature,
    ),
  );
  chain = "0x89";
  await assert.rejects(
    signer.signEthereum(two.address, proof, first),
    /Mainnet/,
  );
  accounts = [one.address];
  await assert.rejects(
    signer.signEthereum(two.address, proof, first),
    /Wallet changed/,
  );
});
test("Ledger v0 and Wallet Standard v1 accept only the matching off-chain challenge", () => {
  const message = createSignInMessageText(input);
  for (const format of ["ocms-v0", "ocms-v1"] as const) {
    const bytes = signingBytes(message, second, format);
    assert.equal(bytes[0], 255);
    assert.equal(bytes[16], format === "ocms-v0" ? 0 : 1);
    const sig = nacl.sign.detached(bytes, b.secretKey);
    assert(verifySignature(message, second, sig, format));
    assert(!verifySignature(message, second, sig));
    assert(!verifySignature(message + "!", second, sig, format));
    assert(!verifySignature(message, first, sig, format));
  }
});
