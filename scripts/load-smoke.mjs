// Run from the repository root with node --import tsx. See LAUNCH_ROLLOUT.md.
// Never accept a target from argv or follow redirects.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { Wallet } from "ethers";
import { createSignInMessage } from "@solana/wallet-standard-util";
import { db, atomic, post, Fault } from "../lib/db.ts";

const origin = "http://127.0.0.1:3197",
  env = process.env;
if (
  !env.DATABASE_URL ||
  env.APP_ORIGIN !== origin ||
  env.PX_DISPOSABLE_TEST !== "1" ||
  env.PX_LOAD_FIXTURE !== "1" ||
  env.EVM_INDEXER_API_KEY !== "local-fixture" ||
  env.RATE_STORE !== "postgres" ||
  env.REDIS_URL ||
  env.STAKES_MAINNET_ENABLED === "true"
)
  throw Error("Local disposable fixture required");
const url = new URL(env.DATABASE_URL);
if (
  !["postgresql:", "postgres:"].includes(url.protocol) ||
  url.hostname !== "127.0.0.1" ||
  url.pathname !== "/px_multichain_test" ||
  url.search
)
  throw Error("Wrong database");
const calls = ".next/standalone/.px-provider-calls";
function count() {
  return existsSync(calls)
    ? readFileSync(calls, "utf8").split("\n").filter(Boolean).length
    : 0;
}
async function request(path, body, cookie = "") {
  const start = performance.now();
  const res = await fetch(origin + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, origin, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  return {
    status: res.status,
    ms: performance.now() - start,
    data,
    cookie: res.headers.get("set-cookie")?.split(";")[0],
  };
}
async function ok(...args) {
  const r = await request(...args);
  assert.equal(r.status, 200, args[0].split("/")[0] + " HTTP " + r.status);
  return r;
}
async function login() {
  const kp = nacl.sign.keyPair(),
    publicKey = bs58.encode(kp.publicKey);
  const {
    data: { nonce, input },
  } = await ok("auth/nonce", { publicKey });
  assert.equal(input.uri, origin);
  const signature = bs58.encode(
    nacl.sign.detached(createSignInMessage(input), kp.secretKey),
  );
  const { cookie } = await ok("auth/verify", { publicKey, signature, nonce });
  assert(cookie);
  const {
    data: { id },
  } = await ok("profile", undefined, cookie);
  assert(id);
  return { cookie, id };
}
async function batch(name, n, fn, allowed = [200]) {
  const rows = await Promise.all(Array.from({ length: n }, fn)),
    status = {};
  rows.sort((a, b) => a.ms - b.ms);
  for (const r of rows) status[r.status] = (status[r.status] || 0) + 1;
  const ms = (p) => Math.round(rows[Math.ceil(n * p) - 1].ms);
  console.log(name, JSON.stringify({ n, status, p50: ms(0.5), p95: ms(0.95) }));
  assert(
    rows.every((r) => allowed.includes(r.status)),
    name + " unexpected response",
  );
  return rows;
}
async function once(label, fn) {
  const rows = await batch(label, 5, fn, [200, 409]);
  assert.equal(rows.filter((x) => x.status === 200).length, 1);
}
async function run() {
  const arena = await db.siteSetting.findUnique({ where: { key: "arena" } });
  assert.equal(arena?.valueJson?.network ?? "SANDBOX", "SANDBOX");
  // Avoid splitting the one-minute rate window across two buckets.
  if (Date.now() % 60000 > 42000) await wait(60100 - (Date.now() % 60000));
  await batch("leaderboard", 50, () => request("leaderboard?tab=balance"));
  const address = Wallet.createRandom().address,
    before = count();
  const lookups = await batch(
    "valuation",
    50,
    () =>
      request("valuation/lookup", {
        address,
        network: "base",
        chainFamily: "EVM",
      }),
    [200, 429],
  );
  assert.equal(
    lookups.filter((r) => r.status === 200 && r.data.amountUsdt === 1000)
      .length,
    10,
  );
  assert.equal(count() - before, 1, "Expected a single provider read");
  console.log("provider reads", count() - before);
  const a = await login(),
    b = await login();
  await once("scanCredits", async () => {
    const start = performance.now();
    let status = 200;
    try {
      await atomic((t) => post(t, a.id, "SCAN_CREDIT", -10, "QA", "LOAD"));
    } catch (e) {
      if (!(e instanceof Fault) || e.message !== "Insufficient balance")
        throw e;
      status = 409;
    }
    return { status, ms: performance.now() - start };
  });
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: a.id } })).scanCredits,
    0,
  );
  assert.equal(
    await db.ledgerEntry.count({
      where: { userId: a.id, asset: "SCAN_CREDIT", amountDelta: -10 },
    }),
    1,
  );
  const open = async () =>
    (
      await ok(
        "stakes",
        { mode: "STACK_BRACKET", stake: 20, confirm: true },
        a.cookie,
      )
    ).data.id;
  const canceled = "stakes/" + (await open()) + "/";
  await ok(canceled + "cancel", {}, a.cookie);
  await once("claim", () =>
    request(canceled + "claim", { action: "CLAIM_CREATOR" }, a.cookie),
  );
  assert.equal((await ok("stakes", undefined, a.cookie)).data.credits, 100);
  const stakeId = await open();
  await once("join", () =>
    request("stakes/" + stakeId + "/join", { confirm: true }, b.cookie),
  );
  for (const user of [a, b])
    assert.equal((await ok("stakes", undefined, user.cookie)).data.credits, 80);
  const { slug } = await db.bandBattle.findFirstOrThrow({ where: { stakeId } });
  const path = "b4b/" + slug;
  await once("predict", () =>
    request(path, { op: "predict", side: "A" }, a.cookie),
  );
  const events = async () => (await ok(path + "/events")).data;
  const emote = (await events()).emotes[0].key;
  const react = () =>
    request(path + "/react", { op: "react", emote, side: "A" }, b.cookie);
  await batch("react", 30, react);
  await batch("react-race", 5, react);
  const extra = await batch("react-limit", 86, react, [200, 429]);
  assert.equal(extra.filter((x) => x.status === 429).length, 1);
  const streams = [];
  try {
    for (let i = 0; i < 9; i++) {
      const stream = await fetch(origin + "/api/" + path + "/stream", {
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      });
      streams.push(stream);
      assert.equal(stream.status, i === 8 ? 429 : 200);
    }
    assert.equal((await events()).info.online, 8);
  } finally {
    await Promise.all(streams.map((r) => r.body?.cancel()));
  }
  await wait(5000);
  const feed = await events();
  assert.equal(feed.info.online, 0);
  const rows = await db.bandReactionStat.findMany({ where: { slug } });
  const sum = rows.reduce((n, r) => n + r.count, 0);
  console.log("SSE 8 + 429 -> 0, aggregate rows", rows.length, "events", sum);
  assert.equal(sum, 120);
  assert(rows.length < 30);
}
try {
  await run();
} finally {
  await db.$disconnect();
}
