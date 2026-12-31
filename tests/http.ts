import "dotenv/config";
import assert from "node:assert/strict";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { createSignInMessage } from "@solana/wallet-standard-util";
import type { SignInput } from "../lib/siws";
import { db } from "../lib/db";
import { defaults } from "../lib/model";
import { marketMint, type BalanceSlip, type Room } from "../lib/live";
import { mock, sampleB, sampleA } from "./fixtures";
import type { Profile } from "../lib/profile";
const base = process.env.SMOKE_ORIGIN || process.env.APP_ORIGIN!;
const isolated = process.env.TEST_LOCAL === "1";
assert(
  /^http:\/\/localhost:\d+$/.test(base),
  "Only local HTTP test servers allowed",
);
if (isolated) {
  const url = new URL(process.env.DATABASE_URL!);
  assert(
    base === process.env.APP_ORIGIN &&
      base.endsWith(":3111") &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.pathname === "/receipt_px",
    "Use the isolated receipt_px development DB on localhost:3111",
  );
}
async function req(
  path: string,
  status = 200,
  body?: unknown,
  cookie = "",
  origin = base,
  extra: Record<string, string> = {},
) {
  const r = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Origin: origin,
      Cookie: cookie,
      "Content-Type": "application/json",
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  if (r.status !== status) {
    const msg = (await r.text()).slice(0, 90);
    assert.fail(path + " expected " + status + " got " + r.status + " " + msg);
  }
  return r;
}
async function login() {
  const kp = nacl.sign.keyPair(),
    publicKey = bs58.encode(kp.publicKey);
  const { input, nonce } = (await (
    await req("/api/auth/nonce", 200, { publicKey })
  ).json()) as { input: SignInput; nonce: string };
  assert.equal(input.uri, base);
  assert.equal(input.domain, new URL(base).host);
  assert.equal(nonce.length, 64);
  const signature = bs58.encode(
    nacl.sign.detached(createSignInMessage(input), kp.secretKey),
  );
  await req("/api/auth/verify", 401, {
    publicKey,
    nonce,
    signature: bs58.encode(new Uint8Array(64).fill(9)),
  });
  const msg = { publicKey, nonce, signature },
    res = await req("/api/auth/verify", 200, msg);
  await req("/api/auth/verify", 401, msg);
  const raw = res.headers.get("set-cookie")!;
  assert.match(raw, /httponly/i);
  assert.match(raw, /SameSite=lax/i);
  if (base.endsWith(":3110")) assert.match(raw, /; Secure/i);
  const cookie = raw.split(";")[0];
  const u = (await (
    await req("/api/profile", 200, undefined, cookie)
  ).json()) as Profile;
  assert.equal(u.walletAddress, publicKey);
  assert.equal(u.role, "USER");
  assert(!JSON.stringify(u).includes("tokenHash"));
  return { cookie, id: u.id, publicKey };
}
async function png(path: string, w = 1200, h = 630) {
  const r = await req("/api/og/" + path);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  const b = Buffer.from(await r.arrayBuffer());
  assert.equal(b.toString("ascii", 1, 4), "PNG");
  assert.equal(b.readUInt32BE(16), w);
  assert.equal(b.readUInt32BE(20), h);
}
async function main() {
  await req("/api/health");
  await req("/api/jobs/settle", 405);
  await req("/api/jobs/settle", 401, {});
  const connected = (await (await req("/api/policy")).json()).pnl;
  assert.equal(typeof connected, "boolean");
  assert(!(await (await req("/")).text()).includes("DEMO DATA"));
  assert((await (await req("/api/market")).json()).usd > 0);
  await req("/api/rooms", 401, { op: "create" });
  if (!connected)
    await req("/api/receipts", 503, { wallet: sampleA, timeframe: "7d" });
  assert.match(await (await req("/")).text(), /<html lang="en"/);
  assert.match(
    await (await req("/", 200, undefined, "px-lang=ru")).text(),
    /<html lang="ru"/,
  );
  for (const path of [
    "/band4band",
    "/receipt",
    "/battles",
    "/leaderboard",
    "/lab",
    "/docs",
    "/design-system",
    "/connect",
  ])
    await req(path);
  for (const path of ["/profile", "/admin", "/admin/settings"])
    await req(path, 307);
  for (const path of [
    "/api/profile",
    "/api/admin/overview",
    "/api/admin/users",
    "/api/admin/system",
  ])
    await req(path, 401);
  await req("/api/admin/action", 401, { op: "cache", reason: "invalid" });
  await req("/api/auth/nonce", 400, { publicKey: "1".repeat(32) });
  await req("/api/receipts", 403, {}, "", "https://example.invalid");
  await req("/api/receipts", 400, { wallet: "bad", timeframe: "7d" });
  const r = (await (
    await req("/api/receipts/sol", 200, { wallet: marketMint, hideUsd: true })
  ).json()) as BalanceSlip;
  const slip = (await (
    await req("/api/receipts/" + r.slug)
  ).json()) as BalanceSlip;
  assert.deepEqual(r, slip);
  assert.equal(r.metricsJson.market, null);
  assert(
    r.metricsJson.slot > 0 &&
      r.metricsJson.lamports === null &&
      !r.metricsJson.wallet &&
      r.metricsJson.verified === false,
  );
  console.log(
    "getMultipleAccounts and Jupiter V3 responses passed, slot",
    r.metricsJson.slot,
  );
  const html = await (await req("/r/" + r.slug)).text();
  assert(html.includes("/api/og/receipt/" + r.slug));
  assert(
    !html.includes(marketMint) &&
      !/tokenHash|targetEncrypted|keyHash/.test(html),
  );
  await png("receipt/" + r.slug + "?format=x");
  await png("receipt/" + r.slug + "?format=story", 1080, 1350);
  await req("/api/og/receipt/" + r.slug + "?format=unknown", 400);
  await req("/api/battles", 400, {
    walletA: sampleA,
    walletB: sampleA,
    timeframe: "7d",
  });
  console.log(
    "EN/RU, guest gates, hidden USD, PNG sizes and origin checks passed",
  );
  const first = await login(),
    cookie = first.cookie;
  if (isolated) {
    const slug = "qa" + Date.now(),
      at = new Date();
    const snapshot = JSON.parse(JSON.stringify(mock(sampleA, "7d")));
    await db.battle.create({
      data: {
        slug,
        type: "CHALLENGE",
        status: "FINISHED",
        walletA: sampleA,
        walletB: sampleB,
        creatorUserId: first.id,
        timeframe: "7d",
        startsAt: at,
        endsAt: at,
        weights: [],
        scoreA: 2,
        scoreB: 1,
        startSnapshotA: snapshot,
        startSnapshotB: snapshot,
        endSnapshotA: snapshot,
        endSnapshotB: snapshot,
      },
    });
    try {
      const record = await (await req("/api/battles/" + slug)).json();
      assert.equal(record.endSnapshotA.total, null);
      assert.equal(record.startSnapshotB.coins[0]?.pnl, undefined);
      await png("battle/" + slug);
      await png("battle/" + slug + "?format=story", 1080, 1350);
    } finally {
      await db.battle.delete({ where: { slug, creatorUserId: first.id } });
    }
  }
  await req("/api/admin/overview", 403, undefined, cookie);
  await req(
    "/api/admin/action",
    403,
    { op: "cache", reason: "must fail" },
    cookie,
  );
  const act = (body: unknown) => req("/api/profile", 200, body, cookie);
  await act({
    op: "profile",
    displayName: isolated ? "=SecurityTest" : "Local QA",
    countryCode: "KG",
    telegram: "",
    xHandle: "",
  });
  const { key } = (await (
    await act({ op: "key", name: "Local test" })
  ).json()) as { key: string };
  const auth = { Authorization: "Bearer " + key };
  await req("/api/v1/receipts/" + r.slug, 200, undefined, "", base, auth);
  const profile = (await (
    await req("/api/profile", 200, undefined, cookie)
  ).json()) as Profile;
  assert(!JSON.stringify(profile).includes(key));
  await act({ op: "revoke", id: profile.keys[0].id });
  await req("/api/v1/receipts/" + r.slug, 401, undefined, "", base, auth);
  console.log(
    "SIWS Ed25519, wrong signature, replay, cookie, API key lifecycle and USER role passed",
  );
  const second = await login();
  const create = async () =>
    (await (
      await req("/api/rooms", 200, { op: "create" }, cookie)
    ).json()) as Room;
  const room = await create(),
    code = room.code;
  assert.equal(room.state, "WAITING");
  assert.equal(room.sample, null);
  const op = (op: string, who: string, status = 200) =>
    req("/api/rooms", status, { op, code }, who);
  const read = async (who: string) =>
    (await (
      await req("/api/rooms/" + code, 200, undefined, who)
    ).json()) as Room;
  assert.equal((await read(second.cookie)).players[0], null);
  await op("join", cookie, 409);
  await op("join", second.cookie);
  await op("ready", cookie);
  assert.equal((await read(second.cookie)).sample, null);
  const both = (await (await op("ready", second.cookie)).json()) as Room;
  assert.equal(both.state, "COUNTDOWN");
  assert.equal(both.sample, null);
  await op("cancel", cookie, 409);
  await op("print", cookie, 403);
  await req("/api/rooms/" + code, 401);
  const third = await login();
  await req("/api/rooms/" + code, 403, undefined, third.cookie);
  const logout = await req(
    "/api/profile",
    200,
    { op: "logout-all" },
    third.cookie,
  );
  assert.match(logout.headers.get("set-cookie") ?? "", /Max-Age=0/i);
  await req("/api/profile", 401, undefined, third.cookie);
  const slots = new Set<number>();
  let current = both;
  while (current.state !== "FINISHED" && Date.now() < both.endsAt! + 14000) {
    await new Promise((resolve) => setTimeout(resolve, 1700));
    current = await read(cookie);
    if (current.sample && "slot" in current.sample)
      slots.add(current.sample.slot);
  }
  assert.equal(current.state, "FINISHED");
  assert(slots.size > 2);
  const end = await read(second.cookie);
  assert.deepEqual(end.sample, current.sample);
  const printed = (await (await op("print", cookie)).json()) as BalanceSlip;
  assert(end.sample && "slot" in end.sample);
  assert.equal(printed.metricsJson.slot, end.sample.slot);
  assert.equal(printed.metricsJson.lamports, null);
  assert.equal(printed.metricsJson.wallet, "");
  assert(
    printed.metricsJson.verified &&
      !JSON.stringify(printed).includes(second.publicKey),
  );
  await png("receipt/" + printed.slug);
  console.log(
    "Band4Band two verified sessions, privacy, countdown, live updates, matching final slot and receipt passed",
    slots.size,
    "distinct confirmed slots",
  );
  if (isolated) {
    const role = async (
      role: "USER" | "SUPPORT" | "MODERATOR" | "ADMIN" | "SUPER_ADMIN",
    ) => db.user.update({ where: { id: first.id }, data: { role } });
    const write = (body: unknown, status = 200) =>
      req("/api/admin/action", status, body, cookie);
    try {
      await role("SUPPORT");
      await req("/api/admin/overview", 200, undefined, cookie);
      await write({ op: "note", id: second.id, reason: "Support note" });
      await req("/api/admin/settings", 403, undefined, cookie);
      const entry = {
        op: "ledger",
        id: second.id,
        asset: "XP",
        amount: 3,
        reason: "Local test",
      };
      await write(entry, 403);
      await role("MODERATOR");
      await write(entry, 403);
      const saved = await db.receipt.findUniqueOrThrow({
        where: { slug: r.slug },
      });
      await write({
        op: "receipt",
        id: saved.id,
        hidden: true,
        reason: "Review",
      });
      await req("/r/" + r.slug, 404);
      await req("/api/og/receipt/" + r.slug, 404);
      await write({
        op: "receipt",
        id: saved.id,
        hidden: false,
        reason: "Reviewed",
      });
      await role("ADMIN");
      await write(entry);
      await req("/api/admin/audit", 403, undefined, cookie);
      await write(
        { op: "role", id: second.id, role: "SUPPORT", reason: "Unauthorized" },
        403,
      );
      const csv = await (
        await req("/api/admin/csv", 200, undefined, cookie)
      ).text();
      assert(csv.includes("'=SecurityTest"));
      await role("SUPER_ADMIN");
      await write(
        { op: "users", action: "ban", ids: [first.id], reason: "Self-ban" },
        403,
      );
      await write(
        { op: "role", id: first.id, role: "USER", reason: "Self-demotion" },
        403,
      );
      await write(
        {
          op: "settings",
          config: { ...defaults, weights: [20, 20, 20, 20] },
          reason: "Bad math",
        },
        400,
      );
      await write({
        op: "users",
        action: "suspend",
        ids: [second.id],
        reason: "Test suspension",
      });
      await req("/api/profile", 401, undefined, second.cookie);
      await write({
        op: "users",
        action: "unban",
        ids: [second.id],
        reason: "Restore test user",
      });
      for (const path of [
        "overview",
        "users",
        "person?id=" + second.id,
        "receipts",
        "battles",
        "tokens",
        "settings",
        "audit",
        "system",
        "support",
      ])
        await req("/api/admin/" + path, 200, undefined, cookie);
      for (const path of [
        "",
        "/users",
        "/users/" + second.id,
        ...[
          "squads",
          "wars",
          "b4b",
          "stakes",
          "chains",
          "assets",
          "ranks",
          "hall",
          "contracts",
          "achievements",
          "webhooks",
          "usernames",
          "leaderboard",
        ].map((section) => "/" + section),
        "/settings",
        "/system",
        "/audit",
      ])
        await req("/admin" + path, 200, undefined, cookie);
      assert((await db.auditLog.count({ where: { actorId: first.id } })) >= 5);
      const l = await db.ledgerEntry.findFirstOrThrow({
        where: { userId: first.id },
      });
      await assert.rejects(
        db.ledgerEntry.update({
          where: { id: l.id },
          data: { reason: "Illegal edit" },
        }),
        /append only/,
      );
      console.log(
        "All RBAC levels, CSV escaping, moderation, revoked sessions, audit and immutable ledger passed",
      );
    } finally {
      await role("USER");
    }
  }
  await act({ op: "logout-all" });
  await req("/api/profile", 401, undefined, cookie);
  console.log("HTTP suite passed", base);
}
main().finally(() => db.$disconnect());
