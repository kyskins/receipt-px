import { Signer } from "bip322-js";
import { payments } from "bitcoinjs-lib";
import { ECPairFactory } from "ecpair";
import * as ecc from "@bitcoinerlab/secp256k1";
import type { Portfolio } from "../lib/portfolio";
// Use only with a disposable local test project. No real keys are needed.
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { createSignInMessageText } from "@solana/wallet-standard-util";
import { signingBytes, type SignatureFormat } from "../lib/offchain";
import { ethereumMessage } from "../lib/ethereum";
const base = "http://localhost:3197";
async function request(
  path: string,
  body?: unknown,
  cookie = "",
  status = 200,
) {
  const r = await fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: base,
      Cookie: cookie,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(
    r.status,
    status,
    path + " returned " + r.status + " instead of " + status,
  );
  return r;
}
async function solana(format: SignatureFormat, cookie = "") {
  const pair = nacl.sign.keyPair(),
    publicKey = bs58.encode(pair.publicKey);
  const prefix = cookie ? "wallets/link/" : "auth/";
  const { input, nonce } = await (
    await request(prefix + "nonce", { publicKey }, cookie)
  ).json();
  assert.equal(input.uri, base);
  const bytes = signingBytes(createSignInMessageText(input), publicKey, format);
  const signature = bs58.encode(nacl.sign.detached(bytes, pair.secretKey));
  const result = await request(
    prefix + "verify",
    {
      publicKey,
      nonce,
      signature,
      format,
      provider: format === "ocms-v0" ? "LEDGER" : "METAMASK",
    },
    cookie,
  );
  return {
    publicKey,
    cookie: result.headers.get("set-cookie")?.split(";")[0] ?? cookie,
  };
}
async function run() {
  assert.equal(
    process.env.PX_DISPOSABLE_TEST,
    "1",
    "Requires disposable test server on localhost:3197",
  );
  const { cookie, publicKey } = await solana("siws");
  const second = await solana("ocms-v0", cookie);
  await solana("ocms-v1", cookie);
  const wallet = Wallet.createRandom(),
    address = wallet.address;
  const prefix = "wallets/ethereum/";
  await request(prefix + "nonce", { address }, "", 401);
  const proof = await (
    await request(prefix + "nonce", { address }, cookie)
  ).json();
  const signature = await wallet.signMessage(
    ethereumMessage(base, address, publicKey, proof),
  );
  const body = { address, nonce: proof.nonce, signature };
  const other = await solana("siws");
  await request(prefix + "verify", body, other.cookie, 401);
  await request(prefix + "verify", body, cookie);
  await request(prefix + "verify", body, cookie, 401);
  const result = await (await request("wallets", undefined, cookie)).json();
  assert.equal(result.keys.length, 3);
  assert(
    result.keys.some(
      (k: { walletAddress: string }) => k.walletAddress === second.publicKey,
    ),
  );
  assert.deepEqual(result.ethereum, [{ address: address.toLowerCase() }]);
  assert.deepEqual(
    (await (await request("wallets", undefined, other.cookie)).json()).ethereum,
    [],
  );
  const more = Wallet.createRandom(),
    etc = { address: more.address };
  const challenge = await (await request(prefix + "nonce", etc, cookie)).json();
  await request(
    prefix + "verify",
    {
      ...etc,
      nonce: challenge.nonce,
      signature: await more.signMessage(
        ethereumMessage(base, more.address, publicKey, challenge),
      ),
    },
    cookie,
  );
  const key = ECPairFactory(ecc).makeRandom(),
    btc = payments.p2wpkh({ pubkey: key.publicKey }).address!;
  const b = { address: btc };
  await request("wallets/watch/add", { chain: "BTC", ...b }, cookie);
  const proofB = await (
    await request("wallets/bitcoin/nonce", b, cookie)
  ).json();
  const response = {
    ...b,
    nonce: proofB.nonce,
    signature: Signer.sign(key.toWIF(), btc, proofB.message),
  };
  await request("wallets/bitcoin/verify", response, other.cookie, 401);
  await request("wallets/bitcoin/verify", response, cookie);
  await request("wallets/bitcoin/verify", response, cookie, 401);
  await request("wallets/watch/add", { chain: "ETH", address }, cookie, 409);
  const watch = { chain: "BTC", address: "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" };
  await request("wallets/watch/add", watch, cookie);
  await request("wallets/watch/unlink", watch, other.cookie, 404);
  const list = await (await request("wallets", undefined, cookie)).json();
  assert.equal(list.ethereum.length, 2);
  assert.equal(list.extra.length, 2);
  assert.equal(list.max, 20);
  await request("wallets/portfolio", undefined, "", 401);
  console.log("Linked 3 SOL, 2 ETH, 1 BTC, plus one private watch address");
  if (process.env.PX_LIVE_PRICES === "1") {
    const user = "px" + Date.now().toString().slice(-9);
    await request("username", { username: user }, cookie);
    const program = {
      chain: "SOL",
      address: "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
    };
    await request("wallets/watch/add", program, cookie);
    const p: Portfolio = await (
      await request("wallets/portfolio", undefined, cookie)
    ).json();
    console.log(
      "Coverage",
      p.rows.map((r) => [r.chain, r.incomplete, r.assets.length]),
    );
    assert.equal(p.rows.length, 8);
    const jup = p.rows.find((r) => r.address === program.address);
    assert(jup && !jup.verified && jup.assets.length > 1);
    console.log(
      "Priced assets on public program",
      jup.assets
        .filter((a) => a.usd !== null)
        .map((a) => a.symbol)
        .slice(0, 10),
    );
    assert.equal(p.usd, 0);
    assert(p.watchUsd && p.watchUsd > 0);
    const total = await (await request("users/" + user + "/balance")).json();
    assert.deepEqual(Object.keys(total).sort(), ["time", "usd"]);
    assert.equal(total.usd, 0);
    await request(
      "preferences",
      {
        bio: "",
        pinnedAchievements: [],
        equippedFrameKey: null,
        showBalancePublic: false,
      },
      cookie,
    );
    await request("users/" + user + "/balance", undefined, "", 404);
    const room = await (
      await request("rooms", { op: "create", currency: "USD" }, cookie)
    ).json();
    const old = await (await request("rooms", { op: "create" }, cookie)).json();
    assert.notEqual(old.code, room.code);
    assert.equal(old.currency, "SOL");
    assert.equal(room.players[0].wallet, "");
    const code = room.code;
    await request("rooms", { code, op: "join" }, other.cookie);
    await request("rooms", { code, op: "ready" }, cookie);
    const both = await (
      await request("rooms", { code, op: "ready" }, other.cookie)
    ).json();
    assert.equal(both.players[1].wallet, "");
    await request(prefix + "unlink", { address }, cookie, 409);
    let last = both;
    while (last.state !== "FINISHED" && Date.now() < both.endsAt + 40000) {
      await new Promise((r) => setTimeout(r, 2500));
      last = await (await request("rooms/" + code, undefined, cookie)).json();
      assert(!JSON.stringify(last).includes(publicKey));
    }
    assert.equal(last.state, "FINISHED");
    assert.deepEqual(last.sample.cents, ["0", "0"]);
    assert.deepEqual(
      (await (await request("rooms/" + code, undefined, other.cookie)).json())
        .sample,
      last.sample,
    );
    await request("rooms", { op: "print", code }, cookie, 403);
    console.log(
      "Live USD duel finished, private address excluded, snapshots match",
    );
  }
  if (process.env.PX_TEST_CAP === "1") {
    const extras: string[] = [];
    for (let i = 6; i <= 20; i++) {
      const w = Wallet.createRandom(),
        entry = { address: w.address };
      const grant = await (
        await request(prefix + "nonce", entry, cookie)
      ).json();
      const sig = await w.signMessage(
        ethereumMessage(base, w.address, publicKey, grant),
      );
      await request(
        prefix + "verify",
        { ...entry, nonce: grant.nonce, signature: sig },
        cookie,
        i === 20 ? 409 : 200,
      );
      if (i < 20) extras.push(w.address);
    }
    const atLimit = await (await request("wallets", undefined, cookie)).json();
    assert.equal(atLimit.ethereum.length, 16);
    for (const address of extras)
      await request(prefix + "unlink", { address }, cookie);
    console.log("20 linked addresses accepted, 21st rejected");
  }
  await request("wallets/bitcoin/unlink", b, cookie);
  await request("wallets/watch/unlink", watch, cookie);
  await request(prefix + "unlink", etc, cookie);
  await request(prefix + "unlink", { address }, other.cookie, 404);
  await request(prefix + "unlink", { address }, cookie);
  assert.deepEqual(
    (await (await request("wallets", undefined, cookie)).json()).ethereum,
    [],
  );
  console.log(
    "Isolated wallet login, links, session binding, replay rejection, private list and unlink passed",
  );
}
void run();
