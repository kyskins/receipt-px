import assert from "node:assert/strict";
import { db } from "../lib/db";
import { vectors, type Vector } from "./multi-vectors";
import { families, type Family } from "../lib/chains/types";
import { Address } from "@ton/core";
const origin = "http://localhost:3197";
const url = new URL(process.env.DATABASE_URL!);
assert(
  process.env.PX_DISPOSABLE_TEST === "1" &&
    url.hostname === "127.0.0.1" &&
    url.pathname === "/px_multichain_test",
);
async function req(
  path: string,
  body?: unknown,
  cookie = "",
  expected = 200,
  site = origin,
) {
  const r = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, origin: site, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  assert.equal(
    r.status,
    expected,
    path + " returned " + r.status + " expected " + expected,
  );
  return r;
}
async function call(path: string, body?: unknown, cookie = "", status = 200) {
  return (await req("/api/" + path, body, cookie, status)).json();
}
async function proof(chainFamily: Family, v: Vector, cookie = "") {
  const args = {
    chainFamily,
    address: v.address,
    intent: cookie ? "LINK" : "LOGIN",
  };
  const c = await call(
    "wallets/auth/nonce",
    chainFamily === "TON" ? { ...args, address: undefined } : args,
    cookie,
  );
  return { ...args, nonce: c.nonce, ...(await v.sign(c.message, origin)) };
}
async function login(f: Family, v: Vector) {
  const b = {
    ...(await proof(f, v)),
    provider:
      f === "SOLANA" ? "PHANTOM" : f === "EVM" ? "WalletConnect" : undefined,
  };
  const path = "wallets/auth/verify";
  const reply = await req("/api/" + path, b);
  const cookie = reply.headers.get("set-cookie")?.split(";")[0];
  assert(cookie);
  await call(path, b, "", 401);
  return cookie;
}
async function run() {
  const user = vectors(),
    other = vectors(),
    actor = await login("EVM", user.EVM);
  const name = "multi" + Date.now().toString().slice(-9);
  const me = await call("auth/me", undefined, actor);
  assert.equal(me.primarySolanaWallet, null);
  assert.equal(me.sol, null);
  await call("username", { username: name }, actor);
  await call(
    "wallets",
    { op: "unlink", walletAddress: me.walletAddress },
    actor,
    409,
  );
  await call("admin/chains", undefined, actor, 403);
  await req(
    "/api/wallets/auth/nonce",
    { chainFamily: "EVM", address: user.EVM.address },
    actor,
    403,
    "https://wrong.example",
  );
  const bad = await proof("EVM", other.EVM);
  await db.walletNonce.update({
    where: { nonce: bad.nonce },
    data: { expiresAt: new Date(0) },
  });
  await call("wallets/auth/verify", bad, "", 401);
  const v = await call("valuation", undefined, actor);
  assert.equal(v.networks.length, 7);
  assert.equal(v.hasPartialData, false);
  if (process.env.PX_PROVIDER_TEST === "1") {
    assert(!v.demo && v.complete);
    assert.equal(v.totalVerifiedUsdt, 7000);
    assert.equal(v.excludedAssets.length, 7);
    await call(
      "wallets/link/verify",
      await proof("TRON", user.TRON, actor),
      actor,
    );
    const partial = await call("valuation", undefined, actor);
    assert(partial.hasPartialData);
    assert.deepEqual(partial.partialErrors, ["tron"]);
    assert.equal(partial.totalVerifiedUsdt, 7000);
    const receipt = await call("receipts/multi", { all: true }, actor);
    assert.match(receipt.verdictStamp, /PARTIAL/);
    assert(!receipt.decor.verified);
    assert(!receipt.decor.rank);
    await db.user.update({ where: { id: me.id }, data: { role: "ADMIN" } });
    const a = await call("admin/chains", undefined, actor);
    assert(a.chains.length >= 11);
    const reason = "Test token moderation";
    const c = {
      op: "moderate",
      id: "base",
      address: "0x" + "a".repeat(40),
      status: "HIDDEN",
      symbol: "USDT",
      reason,
    };
    await call("admin/assets", c, actor);
    assert(
      await db.auditLog.count({
        where: { actorId: me.id, action: "CHAIN_moderate" },
      }),
    );
    const config = {
      op: "configure",
      id: "base",
      isEnabled: false,
      supportsAuth: true,
      supportsValuation: true,
      sortOrder: 3,
      minPoolLiquidityUsd: 25000,
      stakeMinLiquidityUsd: 50000,
      cacheTtlSec: 300,
      reason,
    };
    await call("admin/chains", config, actor);
    try {
      const less = await call("valuation", undefined, actor);
      assert.equal(less.totalVerifiedUsdt, 6000);
      await call(
        "wallets/auth/nonce",
        { chainFamily: "EVM", network: "base", address: user.EVM.address },
        "",
        403,
      );
    } finally {
      await call("admin/chains", { ...config, isEnabled: true }, actor);
    }
    console.log(
      "7 EVM networks, fake USDT excluded, TRON 500, partial receipts, audited moderation and network switches passed",
    );
    return;
  }
  const view = await call("u/" + name);
  assert.equal(view.addresses, undefined);
  assert.equal(view.walletGroups, undefined);
  assert(!JSON.stringify(view).includes(me.walletAddress));
  const card = await call(
    "receipts/multi",
    { all: true, hideUsd: true },
    actor,
  );
  assert.equal(card.portfolio.amount, null);
  assert.equal(card.decor.rank, null);
  assert(!JSON.stringify(card).includes("balanceRaw"));
  const lookup = await call("valuation/lookup", {
    address: other.TRON.address,
  });
  assert.equal(lookup.status, "UNVERIFIED / LOOKUP");
  assert.deepEqual(lookup.networks, ["tron"]);
  assert(
    lookup.demo &&
      !lookup.verified &&
      !JSON.stringify(lookup).includes("balanceRaw"),
  );
  await call(
    "valuation/lookup",
    { address: other.TRON.address, network: "base" },
    "",
    400,
  );
  const anon = await call("receipts/multi", { wallet: other.TRON.address });
  assert(!anon.decor.verified);
  assert.match(anon.verdictStamp, /LOOKUP/);
  for (const path of [
    "/",
    "/profile",
    "/u/" + name,
    "/receipt",
    "/r/" + card.slug,
    "/leaderboard",
    "/watch",
    "/squads",
    "/stakes",
    "/tonconnect-manifest.json",
  ]) {
    const text = await (await req(path, undefined, actor)).text();
    assert(
      !text.includes("NEXT_HTTP_ERROR_FALLBACK") &&
        !text.includes("Application error"),
      path,
    );
  }
  for (const path of [
    "/api/og/receipt/" + card.slug,
    "/api/og/profile/" + name,
  ]) {
    const png = await req(path);
    assert.equal(png.headers.get("content-type"), "image/png");
    assert((await png.arrayBuffer()).byteLength > 500);
  }
  await db.siteSetting.upsert({
    where: { key: "arena" },
    create: { key: "arena", valueJson: { network: "DEVNET" } },
    update: { valueJson: { network: "DEVNET" } },
  });
  const gate = await call(
    "stakes",
    { mode: "STACK_BRACKET", stake: 5, confirm: true },
    actor,
    409,
  );
  assert.match(gate.error, /Solana/);
  console.log(
    "EVM-only registration, privacy, read-only lookup, pages, PNG, replay, last wallet and escrow guard passed",
  );
  for (const f of families) {
    if (f === "EVM") continue;
    const cookie = await login(f, other[f]);
    assert(cookie);
    if (f === "TON")
      assert.equal(
        (await call("auth/me", undefined, cookie)).primarySolanaWallet,
        null,
      );
  }
  const conflict = await proof("TON", other.TON, actor);
  await call("wallets/link/verify", conflict, actor, 409);
  const blocked = Address.parse(vectors().TON.address);
  await db.blockedWallet.create({
    data: {
      walletAddress: blocked.toRawString(),
      chainFamily: "TON",
      reason: "test",
    },
  });
  await call(
    "wallets/auth/nonce",
    { chainFamily: "TON", address: blocked.toString({ bounceable: false }) },
    "",
    403,
  );
  await call("valuation/lookup", { address: blocked.toString() }, "", 403);
  const b = await proof("TRON", user.TRON, actor);
  await call("wallets/link/verify", b, "", 401);
  const race = await Promise.all(
    [1, 2].map(() =>
      fetch(origin + "/api/wallets/link/verify", {
        method: "POST",
        headers: { origin, cookie: actor, "content-type": "application/json" },
        body: JSON.stringify(b),
      }),
    ),
  );
  assert.equal(race.filter((r) => r.ok).length, 1);
  for (const f of ["EVM", "TON", "BITCOIN", "SOLANA"] as const)
    await call(
      "wallets/link/verify",
      await proof(f, f === "EVM" ? other.EVM : user[f], actor),
      actor,
    );
  const wallets = await call("wallets", undefined, actor);
  assert.equal(wallets.all.length, 6);
  assert.equal(
    (await call("auth/me", undefined, actor)).primarySolanaWallet,
    user.SOLANA.address,
  );
  assert.equal(
    (await call("auth/me", undefined, await login("TON", user.TON))).id,
    me.id,
  );
  assert.equal(
    (await call("auth/me", undefined, await login("SOLANA", user.SOLANA))).id,
    me.id,
  );
  const update = (data: Parameters<typeof db.user.update>[0]["data"]) =>
    db.user.update({ where: { id: me.id }, data });
  await update({
    cachedBalanceUsdt: 12,
    cachedBalanceAt: new Date(),
    cachedBreakdown: { byFamily: { EVM: 10, TON: 2 } },
    showBalancePublic: true,
    showWalletsPublic: true,
  });
  // A new user must be visible before the next scheduled ELO refresh.
  await db.leaderboardSnapshot.upsert({
    where: { key: "players-v1" },
    create: { key: "players-v1", data: [] },
    update: { data: [], updatedAt: new Date() },
  });
  const board = () => call("leaderboard?tab=balance&family=EVM&search=" + name);
  assert.equal((await board()).rows[0]?.value, 10);
  assert.equal((await call("leaderboard?tab=elo&search=" + name)).total, 1);
  for (const term of [
    user.EVM.address,
    Address.parse(user.TON.address).toString(),
    user.TRON.address,
    user.BITCOIN.address,
    user.SOLANA.address,
  ])
    assert.equal(
      (await call("users/search?q=" + encodeURIComponent(term))).length,
      1,
    );
  await update({ showBalancePublic: true, showWalletsPublic: false });
  assert.equal((await board()).total, 0);
  assert.equal(
    (await call("leaderboard?tab=balance&search=" + name)).rows[0]?.value,
    12,
  );
  const aggregate = await call("u/" + name);
  assert.equal(aggregate.usdt, 12);
  assert.equal(aggregate.breakdown, undefined);
  assert.equal(aggregate.addresses, undefined);
  await update({ showBalancePublic: false, showWalletsPublic: false });
  assert.equal((await board()).total, 0);
  assert.equal((await call("u/" + name)).usdt, null);
  assert.equal((await call("users/search?q=" + user.EVM.address)).length, 0);
  await update({ status: "SHADOWBANNED", showBalancePublic: true });
  await call("u/" + name, undefined, "", 404);
  assert.equal((await board()).total, 0);
  const pair = vectors();
  const phantom = await login("SOLANA", pair.SOLANA);
  const primary = await call("auth/me", undefined, phantom);
  await call(
    "wallets/link/verify",
    {
      ...(await proof("EVM", pair.EVM, phantom)),
      provider: "WalletConnect",
    },
    phantom,
  );
  for (const family of ["EVM", "SOLANA"] as const) {
    const cookie = await login(family, pair[family]);
    const session = await call("auth/me", undefined, cookie);
    assert.equal(session.id, primary.id);
    assert.equal(session.walletAddress, pair.SOLANA.address);
    assert.equal(session.primarySolanaWallet, pair.SOLANA.address);
    assert.equal(
      session.signedWallet,
      family === "EVM" ? pair.EVM.address.toLowerCase() : pair.SOLANA.address,
    );
    const linked = (await call("wallets", undefined, cookie)).all;
    assert.equal(linked.length, 2);
    assert.deepEqual(
      linked.map((w: { providerName: string }) => w.providerName).sort(),
      ["PHANTOM", "WalletConnect"],
    );
  }
  console.log(
    "Solana primary and WalletConnect EVM logins share the same two-wallet profile",
  );
  console.log(
    "Five proof families, concurrent nonce use, six linked wallets, cross-profile conflict, blocklist, search and leaderboard privacy passed",
  );
}
run().finally(() => db.$disconnect());
