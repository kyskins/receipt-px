import "dotenv/config";
import assert from "node:assert/strict";
import { db, atomic, post } from "../lib/db";
import { isolated, practice } from "../prisma/practice";
import { createSignInMessage } from "@solana/wallet-standard-util";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { preset } from "../lib/game-config";
import type { WarInfo } from "../lib/wars/engine";
const base = "http://localhost:3111/api/";
async function call(path: string, cookie = "", body?: unknown, status = 200) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Origin: base.slice(0, -5),
      Cookie: cookie,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json();
  assert.equal(
    r.status,
    status,
    path + " " + r.status + " " + String(json?.error ?? ""),
  );
  return {
    data: json,
    cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "",
  };
}
async function siws(pair = nacl.sign.keyPair(), cookie = "", expect = 200) {
  const path = cookie ? "wallets/link/" : "auth/",
    publicKey = bs58.encode(pair.publicKey);
  const {
    data: { input, nonce },
  } = await call(path + "nonce", cookie, { publicKey });
  const body = {
    nonce,
    publicKey,
    signature: bs58.encode(
      nacl.sign.detached(createSignInMessage(input), pair.secretKey),
    ),
  };
  if (cookie) await call("auth/verify", "", body, 401);
  const r = await call(path + "verify", cookie, body, expect);
  if (expect === 200) await call(path + "verify", cookie, body, 401);
  return r.cookie;
}
async function main() {
  isolated();
  const a = await siws(),
    b = await siws(),
    key = nacl.sign.keyPair(),
    admin = await siws();
  const me = async (cookie: string) => (await call("auth/me", cookie)).data;
  const u = await me(a),
    staff = await me(admin),
    other = await me(b);
  await db.user.update({
    where: { id: staff.id },
    data: { role: "SUPER_ADMIN" },
  });
  const debit = () =>
    atomic((t) =>
      post(t, u.id, "SCAN_CREDIT", -10, "Isolated balance test", "TEST"),
    );
  const concurrent = await Promise.allSettled([debit(), debit()]);
  assert.equal(concurrent.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: u.id } })).scanCredits,
    0,
  );
  await call("admin/game/person?id=" + u.id, "", undefined, 401);
  await call("admin/game/person?id=" + u.id, a, undefined, 403);
  const cause = "Release verification",
    edit = async (section: string, id: string, payload: unknown, code = 200) =>
      call(
        "admin/game/" + section,
        admin,
        { id, reason: cause, payload },
        code,
      );
  const exp = nacl.sign.keyPair(),
    publicKey = bs58.encode(exp.publicKey);
  const {
    data: { input, nonce },
  } = await call("auth/nonce", "", { publicKey });
  const sign = (data: typeof input) =>
    bs58.encode(nacl.sign.detached(createSignInMessage(data), exp.secretKey));
  await call(
    "auth/verify",
    "",
    {
      nonce,
      publicKey,
      signature: sign({ ...input, domain: "example.invalid" }),
    },
    401,
  );
  await db.walletNonce.update({
    where: { nonce },
    data: {
      expiresAt: new Date(Date.now() - 1000),
      createdAt: new Date(Date.now() - 301000),
    },
  });
  await call(
    "auth/verify",
    "",
    { nonce, publicKey, signature: sign(input) },
    401,
  );
  await siws(key, a);
  await siws(key, b, 409);
  assert.equal((await call("wallets", a)).data.keys.length, 2);
  const extra = await siws(key);
  assert.equal((await me(extra)).id, u.id);
  const walletAddress = bs58.encode(key.publicKey);
  await call("wallets", a, { op: "primary", walletAddress });
  assert.equal((await me(a)).walletAddress, walletAddress);
  const print = (
    await call("receipts/sol", a, { wallet: walletAddress, all: true })
  ).data;
  assert(print.decor.multi && print.decor.verified);
  await call("wallets", a, { op: "unlink", walletAddress });
  assert.equal(await me(extra), null);
  await call(
    "wallets",
    a,
    { op: "unlink", walletAddress: u.walletAddress },
    409,
  );
  console.log(
    "Link / cross-purpose / conflict / second login / primary / aggregate / revoke / last wallet passed",
  );
  const handle = "User" + crypto.randomUUID().slice(0, 8);
  await call("username", a, { username: "admin" }, 409);
  await call("username", a, { username: handle });
  await call("username", b, { username: handle.toUpperCase() }, 409);
  await call("username", a, { username: handle + "Z" }, 409);
  await edit("person", u.id, {
    op: "identity",
    username: handle + "Y",
    tier: "PRO",
    bio: "OK",
    displayName: "Test",
    countryCode: "KG",
    quarantine: true,
  });
  assert.equal(
    (await call("username/check?value=" + handle)).data.available,
    false,
  );
  const card = (await call("users/" + handle + "Y")).data;
  assert(
    !("wallets" in card) && !JSON.stringify(card).includes(u.walletAddress),
  );
  assert(
    card.achievements.some((x: { key: string }) => x.key === "MULTI_WALLET"),
  );
  const total = (await call("users/" + handle + "Y/balance")).data;
  assert.deepEqual(Object.keys(total).sort(), ["time", "usd"]);
  assert(!JSON.stringify(print).includes(walletAddress));
  assert(
    !/tokenHash|keyHash|targetEncrypted|banReason|userAgent/.test(
      JSON.stringify([card, total, print]),
    ),
  );
  await call("preferences", a, {
    bio: "",
    pinnedAchievements: [],
    equippedFrameKey: null,
    showBalancePublic: false,
  });
  await call("users/" + handle + "Y/balance", "", undefined, 404);
  const react = "receipts/" + print.slug + "/react";
  await call(react, b, { type: "F", userId: u.id }, 400);
  assert.deepEqual(
    (await call(react, b, { type: "F" })).data.counts,
    [1, 0, 0, 0],
  );
  assert.deepEqual(
    (await call(react, b, { type: "GG" })).data.counts,
    [0, 1, 0, 0],
  );
  assert.deepEqual(
    (await call(react, b, { type: "GG" })).data.counts,
    [0, 0, 0, 0],
  );
  await call("hall/submit", a, { slug: print.slug }, 403);
  await call("admin/view/enter", admin, {
    id: u.id,
    payload: {},
    reason: cause,
  });
  assert.equal((await call("profile", admin)).data.id, u.id);
  await call(
    "wallets",
    admin,
    { op: "unlink", walletAddress: u.walletAddress },
    403,
  );
  await call("admin/action", admin, { op: "cache", reason: cause }, 403);
  for (const method of ["PUT", "PATCH", "DELETE"]) {
    const denied = await fetch(base + "profile", {
      method,
      headers: { Cookie: admin, Origin: base.slice(0, -5) },
    });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error, "READ_ONLY_IMPERSONATION");
  }
  await call("admin/view/exit", admin, {});
  await call("cron/weekly-reset", "", {}, 401);
  console.log(
    "Username cooldown, quarantine, reactions, hall gate, read-only view and cron guard passed",
  );
  const name = "Clan" + crypto.randomUUID().slice(0, 7),
    tag = name.slice(-6).toUpperCase();
  await call("squads", a, {
    op: "create",
    form: {
      handle: name,
      name,
      tag,
      emblemJson: preset(2),
      countryCode: "KG",
      joinPolicy: "APPROVAL",
    },
  });
  const squad = await call("squads/" + name, a),
    id = squad.data.id;
  assert.equal(squad.data.contracts.length, 3);
  await call("username", b, { username: handle + "B" });
  await call("squads", b, { op: "join", id });
  const request = (await call("squads/" + name, a)).data.requests[0];
  await call("squads", a, { op: "approve", id, target: request.id });
  await call("squads", a, { op: "promote", id, target: other.id });
  assert.equal((await call("squads/" + name, b)).data.role, "OFFICER");
  await call("squads", a, { op: "kick", id, target: other.id });
  await call(
    "squads",
    a,
    {
      op: "hook",
      id,
      events: ["WAR_WIN"],
      label: "QA",
      destination: { provider: "DISCORD", url: "https://example.org/" },
    },
    400,
  );
  const token = "t".repeat(48);
  await call("squads", a, {
    op: "hook",
    id,
    events: ["WAR_WIN"],
    label: "QA",
    destination: {
      provider: "DISCORD",
      url: "https://discord.com/api/webhooks/123456789012345678/" + token,
    },
  });
  const secret = await db.squadWebhook.findFirstOrThrow({
    where: { squadId: id },
  });
  assert(!secret.targetEncrypted.includes(token));
  const data = (await call("squads/" + name, a)).data;
  assert(
    !JSON.stringify(data).includes(token) &&
      !JSON.stringify(data).includes(secret.targetEncrypted),
  );
  await call("squads", a, { op: "removeHook", id, target: secret.id });
  await edit("squads", id, { op: "xp", delta: 250 });
  assert.equal((await call("squads/" + name)).data.totalXp, 250);
  console.log(
    "Squad create, request, approve, promote, kick, encrypted masked webhook, SSRF and ledger passed",
  );
  for (let i = 0; i < 2; i++)
    await call("receipts/sol", a, { wallet: u.walletAddress });
  assert.equal((await call("squads/" + name)).data.totalXp, 270);
  const progress = await db.squadContract.findFirstOrThrow({
    where: { squadId: id, template: { metric: "VERIFIED_RECEIPTS" } },
  });
  assert.equal(progress.currentCount, 1);
  await edit("person", other.id, { op: "shadow" });
  await call("users/" + handle + "B", "", undefined, 404);
  const own = await call("profile", b);
  assert(!JSON.stringify(own.data).includes("SHADOWBANNED"));
  await edit("person", other.id, { op: "restore" });
  await call("users/" + handle + "B");
  const waiting = (await call("rooms", b, { op: "create" })).data;
  await edit("person", other.id, {
    op: "block",
    walletAddress: other.walletAddress,
  });
  assert.equal(
    (await db.liveRoom.findUniqueOrThrow({ where: { code: waiting.code } }))
      .state,
    "CANCELLED",
  );
  assert.equal(await me(b), null);
  await call("auth/nonce", "", { publicKey: other.walletAddress }, 403);
  await call("receipts/sol", a, { wallet: other.walletAddress }, 403);
  assert.deepEqual(
    (await call("admin/game/person?id=" + other.id, admin)).data.blocked,
    [other.walletAddress],
  );
  await edit("person", other.id, {
    op: "unblock",
    walletAddress: other.walletAddress,
  });
  const getRank = async () =>
    (await call("admin/game/ranks", admin)).data.find(
      (r: { key: string }) => r.key === "BROKE",
    );
  const rank = await getRank();
  const { minUsd, maxUsd, colorHex, label, tagline, isBossBanner } = rank;
  const original = { minUsd, maxUsd, colorHex, label, tagline, isBossBanner };
  try {
    await edit("ranks", rank.id, {
      ...original,
      tagline: "Temporary QA tagline",
    });
    assert.equal((await getRank()).tagline, "Temporary QA tagline");
  } finally {
    await edit("ranks", rank.id, original);
  }
  assert.equal((await getRank()).tagline, tagline);
  console.log(
    "Print cooldown, contract progress, shadowban, block, session revocation, round cancellation and rank editor passed",
  );
  const w = await practice(),
    slug = w.slug;
  const war = async () => (await call("wars/" + slug)).data as WarInfo;
  const step = () => edit("wars", w.id, { op: "step", slug });
  await step();
  await step();
  assert.equal((await war()).status, "BAN_PHASE");
  await call("wars", a, { op: "step", slug }, 403);
  const expireTurn = async (predicate: (v: WarInfo) => boolean) => {
    await db.squadWar.update({
      where: { id: w.id },
      data: { turnExpiresAt: new Date(Date.now() - 1_000) },
    });
    const deadline = Date.now() + 18_000;
    do {
      await new Promise((r) => setTimeout(r, 500));
      if (predicate(await war())) return;
    } while (Date.now() < deadline);
    assert.fail("Draft worker did not advance an expired turn");
  };
  await expireTurn((v) => !!v.banPlayerAId);
  await step();
  await expireTurn((v) => v.slots.length === 1 && v.slots[0].lane === "MID");
  console.log("Server worker automatic ban and first open lane pick passed");
  for (let i = 0; i < 9; i++) await step();
  let view = await war();
  assert.equal(view.slots.length, 10);
  assert.equal(new Set(view.slots.map((x) => x.userId)).size, 10);
  assert(
    view.slots.every(
      (x) => x.userId !== view.banPlayerAId && x.userId !== view.banPlayerBId,
    ),
  );
  const until = Date.now() + 15000;
  while (view.status === "LOCKED" && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 500));
    view = await war();
  }
  assert.equal(view.status, "LIVE");
  await edit("wars", w.id, { op: "finish", slug });
  const end = Date.now() + 15000;
  while (view.status !== "FINISHED" && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 500));
    view = await war();
  }
  assert.equal(view.status, "FINISHED");
  const poster = await fetch(base + "og/war/" + slug);
  assert.equal(poster.status, 200);
  assert.equal(poster.headers.get("content-type"), "image/png");
  assert.equal(poster.headers.get("cache-control"), "private, no-store");
  const image = Buffer.from(await poster.arrayBuffer());
  assert.deepEqual(
    [image.readUInt32BE(16), image.readUInt32BE(20)],
    [1200, 630],
  );
  assert.equal(await db.ledgerEntry.count({ where: { referenceId: w.id } }), 0);
  assert((await db.auditLog.count({ where: { actorId: staff.id } })) >= 19);
  console.log(
    "Practice BAN x2, snake PICK x10, LOCKED, LIVE, FINISHED, score and audit passed",
    slug,
    view.scoreA,
    view.scoreB,
  );
}
main().finally(() => db.$disconnect());
