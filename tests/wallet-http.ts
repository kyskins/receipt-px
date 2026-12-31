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
  if (process.env.PX_STAFF_TEST === "1") return staffTest();
  if (process.env.PX_ARENA_TEST === "1") return arenaTest();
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

async function arenaTest() {
  const a = await solana("siws"),
    b = await solana("siws");
  const name = "px" + String(Date.now()).slice(-10);
  const read = async (path: string, cookie = "") =>
    (await request(path, undefined, cookie)).json();
  await request("username", { username: name }, a.cookie);
  for (const section of ["stakes", "b4b", "leaderboard"]) {
    await request("admin/" + section, undefined, "", 401);
    await request("admin/" + section, undefined, a.cookie, 403);
    await request(
      "admin/" + section,
      { op: "purge", reason: "test" },
      a.cookie,
      403,
    );
  }
  await request("stakes", undefined, "", 401);
  await request(
    "stakes",
    { stake: 20, mode: "STACK_BRACKET", confirm: false },
    a.cookie,
    400,
  );
  await request("u/" + name + "/follow", { follow: true }, b.cookie);
  const profile = await read("u/" + name, b.cookie);
  assert.equal(profile.followed, true);
  assert(!JSON.stringify(profile).includes(a.publicKey));
  assert.equal((await read("users/search?q=" + a.publicKey)).length, 0);
  assert.equal((await read("users/search?q=" + name))[0].href, "/u/" + name);
  const prefs = {
    bio: "",
    equippedFrameKey: null,
    pinnedAchievements: [],
    showBalancePublic: false,
    showWalletsPublic: true,
    acceptChallenges: true,
  };
  await request("preferences", prefs, a.cookie);
  assert.deepEqual((await read("u/" + name)).addresses, [a.publicKey]);
  assert.equal((await read("users/search?q=" + a.publicKey)).length, 1);
  await request(
    "preferences",
    { ...prefs, showWalletsPublic: false },
    a.cookie,
  );
  await request("users/" + name + "/balance", undefined, "", 404);
  assert.equal((await read("u/" + name)).profit, undefined);
  console.log("RBAC, privacy, follow and opt-in wallet search passed");
  const val = await read("valuation", a.cookie);
  assert.equal(val.totalVerifiedUsdt, 0);
  await request("valuation/refresh", {}, a.cookie, 429);
  const match = { stake: 20, mode: "STACK_BRACKET", confirm: true };
  const { id } = await (await request("stakes", match, a.cookie)).json();
  const path = "stakes/" + id + "/";
  await request(path + "join", { confirm: true }, a.cookie, 409);
  await request(path + "join", { confirm: true }, b.cookie);
  await request(path + "join", { confirm: true }, b.cookie, 409);
  const after = await read("stakes", a.cookie);
  assert.equal(after.credits, 80);
  const row = after.matches.find((m: { id: string }) => m.id === id);
  assert.equal(row.status, "FUNDED");
  const watch = "b4b/" + row.slug;
  const feed = await read(watch + "/events");
  assert.equal(feed.info.hidden, true);
  assert.equal(feed.info.stats[0].stack, null);
  assert(!JSON.stringify(feed).includes(a.publicKey));
  assert.equal(feed.emotes.length, 12);
  const beforeCall = (await read("auth/me", a.cookie)).xp;
  await request(watch, { op: "predict", side: "A" }, a.cookie);
  await request(watch, { op: "predict", side: "B" }, a.cookie, 409);
  assert.equal((await read("auth/me", a.cookie)).xp, beforeCall + 1);
  await request(watch, { op: "chat", body: "t.me/test" }, a.cookie, 400);
  await request(watch, { op: "chat", body: "GOAT" }, a.cookie);
  await request(watch, { op: "chat", body: "GOAT" }, a.cookie, 429);
  await request(
    watch,
    { op: "react", emote: feed.emotes[0].key, side: "A" },
    b.cookie,
  );
  for (const p of ["og/profile/" + name, "og/" + watch]) {
    for (const format of ["x", "story"]) {
      const png = await request(p + "?format=" + format);
      assert.equal(png.headers.get("cache-control"), "private, no-store");
      assert.equal(png.headers.get("content-type"), "image/png");
      const image = Buffer.from(await png.arrayBuffer());
      assert.deepEqual(
        [image.readUInt32BE(16), image.readUInt32BE(20)],
        format === "story" ? [1080, 1350] : [1200, 630],
      );
    }
  }
  console.log(
    "Deposit, self-match rejection, filtered chat, predictions and PNG passed",
  );
  for (const tab of ["balance", "elo", "roi", "countries", "squads", "stakes"])
    await read("leaderboard?tab=" + tab);
  await new Promise((r) =>
    setTimeout(r, Math.max(0, +new Date(row.endsAt) - Date.now() + 6500)),
  );
  const result = await read(watch + "/events");
  assert.equal(result.info.result, "Draw");
  assert.equal(result.stats[0].count, 1);
  for (const [cookie, action] of [
    [a.cookie, "CLAIM_CREATOR"],
    [b.cookie, "CLAIM_OPPONENT"],
  ]) {
    await request(path + "claim", { action }, cookie);
    await request(path + "claim", { action }, cookie, 409);
    assert.equal((await read("stakes", cookie)).credits, 100);
  }
  if (process.env.PX_ROI_FIXTURE === "1") {
    const url = new URL(process.env.DATABASE_URL!);
    assert(
      process.env.PX_DISPOSABLE_TEST === "1" &&
        url.hostname === "127.0.0.1" &&
        url.pathname === "/px_multichain_test" &&
        !url.search &&
        process.env.APP_ORIGIN === base,
    );
    const { db } = await import("../lib/db");
    try {
      // Race two predictions for the last XP slot on a disposable database.
      const original = await db.bandBattle.findUniqueOrThrow({
        where: { slug: row.slug },
      });
      const initialXp = (await read("auth/me", b.cookie)).xp;
      const calls = Array.from({ length: 7 }, (_, i) => ({
        slug: name + "xp" + i,
        startsAt: new Date(Date.now() + 60000),
        demo: i === 0,
        labelA: "A",
        labelB: "B",
        metrics: JSON.parse(JSON.stringify(original.metrics)),
      }));
      await db.bandBattle.createMany({ data: calls });
      const predict = (i: number) =>
        request("b4b/" + calls[i].slug, { op: "predict", side: "A" }, b.cookie);
      await predict(0);
      assert.equal((await read("auth/me", b.cookie)).xp, initialXp);
      for (let i = 1; i <= 4; i++) await predict(i);
      assert.equal((await read("auth/me", b.cookie)).xp, initialXp + 4);
      await Promise.all([predict(5), predict(6)]);
      assert.equal((await read("auth/me", b.cookie)).xp, initialXp + 5);
      console.log("Practice exclusion and concurrent daily XP cap passed");
      const roi = await (
        await request("stakes", { ...match, mode: "ROI_DUEL" }, a.cookie)
      ).json();
      const route = "stakes/" + roi.id + "/";
      await request(route + "join", { confirm: true }, b.cookie);
      const where = { id: roi.id as string, network: "SANDBOX" as const };
      const expired = () => new Date(Date.now() - 1000);
      const expectState = async (status: string) => {
        for (let i = 0; i < 30; i++) {
          const m = await db.stakedMatch.findUniqueOrThrow({ where });
          if (m.status === status) return m;
          await new Promise((done) => setTimeout(done, 500));
        }
        assert.fail("Worker did not reach " + status);
      };
      await db.stakedMatch.update({ where, data: { endsAt: expired() } });
      const disputed = await expectState("DISPUTED");
      assert(disputed.reason);
      assert.equal(disputed.claimCreatorRaw, "0");
      await db.stakedMatch.update({
        where,
        data: {
          joinDeadline: new Date(Date.now() - 3000),
          resolveDeadline: expired(),
        },
      });
      const refund = await expectState("TIMEOUT_REFUNDED");
      assert.equal(refund.claimCreatorRaw, refund.stakeAmountRaw);
      assert.equal(refund.claimOpponentRaw, refund.stakeAmountRaw);
      for (const [cookie, action] of [
        [a.cookie, "CLAIM_CREATOR"],
        [b.cookie, "CLAIM_OPPONENT"],
      ]) {
        await request(route + "claim", { action }, cookie);
        assert.equal((await read("stakes", cookie)).credits, 100);
      }
      console.log(
        "ROI dispute, timeout and both refunds passed",
        disputed.reason,
      );
    } finally {
      await db.$disconnect();
    }
  }
  const cancel = await (await request("stakes", match, a.cookie)).json();
  await request("stakes/" + cancel.id + "/cancel", {}, a.cookie);
  await request(
    "stakes/" + cancel.id + "/claim",
    { action: "CLAIM_CREATOR" },
    a.cookie,
  );
  assert.equal((await read("stakes", a.cookie)).credits, 100);
  console.log(
    "All six rankings, reaction flush, draw, double-claim rejection, cancellation and credit conservation passed",
  );
}

async function staffTest() {
  const { execFileSync } = await import("node:child_process");
  function createSql() {
    if (process.env.PX_STAFF_LOCAL === "1") {
      const url = new URL(process.env.DATABASE_URL!);
      assert(
        process.env.PX_DISPOSABLE_TEST === "1" &&
          url.hostname === "127.0.0.1" &&
          url.pathname === "/px_multichain_test" &&
          !url.search &&
          process.env.APP_ORIGIN === base,
      );
      return (statement: string) =>
        execFileSync(
          "psql",
          [
            "-h",
            "127.0.0.1",
            "-p",
            url.port || "5432",
            "-U",
            url.username,
            "-d",
            "px_multichain_test",
            "-X",
            "-qAt",
            "-v",
            "ON_ERROR_STOP=1",
          ],
          {
            input: statement,
            encoding: "utf8",
            env: {
              NODE_ENV: "test",
              PATH: process.env.PATH,
              PGPASSWORD: decodeURIComponent(url.password),
            },
          },
        ).trim();
    }
    const label = execFileSync(
      "docker",
      [
        "inspect",
        "--format",
        '{{index .Config.Labels "com.docker.compose.project"}} {{range .Mounts}}{{.Type}}{{end}}',
        "px-walletcheck-db-1",
      ],
      { encoding: "utf8" },
    ).trim();
    assert.equal(label, "px-walletcheck tmpfs");
    const sql = (statement: string) =>
      execFileSync(
        "docker",
        [
          "exec",
          "-i",
          "px-walletcheck-db-1",
          "psql",
          "-U",
          "receipt",
          "-d",
          "receipt",
          "-X",
          "-qAt",
          "-v",
          "ON_ERROR_STOP=1",
        ],
        { input: statement, encoding: "utf8" },
      ).trim();
    return sql;
  }
  const sql = createSql();
  const admin = await solana("siws"),
    member = await solana("siws");
  const name = "stafftest" + Date.now().toString().slice(-8);
  const get = async (path: string, cookie = admin.cookie) =>
    (await request(path, undefined, cookie)).json();
  await request("username", { username: name }, member.cookie);
  const id = (await get("auth/me", member.cookie)).id;
  const actor = (await get("auth/me")).id;
  assert.match(actor, /^[a-z0-9]+$/i);
  assert.match(id, /^[a-z0-9]+$/i);
  const reason = "Disposable arena verification";
  sql("UPDATE \"User\" SET role='SUPER_ADMIN' WHERE id='" + actor + "'");
  const freeze = async (enabled: boolean) =>
    request(
      "admin/action",
      { op: "flag", id: "maintenance", enabled, reason },
      admin.cookie,
    );
  await freeze(true);
  try {
    await request(
      "stakes",
      { mode: "STACK_BRACKET", stake: 20, confirm: true },
      member.cookie,
      503,
    );
    await request("health");
  } finally {
    await freeze(false);
  }
  const path = "admin/stakes",
    previous = (await get(path)).rules;
  await request(
    path,
    {
      op: "settings",
      previous,
      rules: { ...previous, network: "MAINNET" },
      reason,
    },
    admin.cookie,
    403,
  );
  await request(
    path,
    { op: "settings", previous, rules: { ...previous, feeBps: 1001 }, reason },
    admin.cookie,
    400,
  );
  const paused = { ...previous, paused: true };
  await request(
    path,
    { op: "settings", previous, rules: paused, reason },
    admin.cookie,
  );
  assert.equal((await get(path)).rules.paused, true);
  await request(
    "stakes",
    { stake: 20, mode: "STACK_BRACKET", confirm: true },
    member.cookie,
    403,
  );
  await request(
    path,
    { op: "settings", previous: paused, rules: previous, reason },
    admin.cookie,
  );
  await request("admin/view/enter", { id, reason, payload: {} }, admin.cookie);
  for (const endpoint of [
    "admin/stakes",
    "admin/b4b",
    "admin/stakes/devnet",
    "admin/leaderboard",
    "stakes",
    "valuation/refresh",
  ])
    await request(endpoint, { op: "purge", reason }, admin.cookie, 403);
  await request("admin/view/exit", {}, admin.cookie);
  sql("UPDATE \"User\" SET status='SHADOWBANNED' WHERE id='" + id + "'");
  await request("u/" + name, undefined, "", 404);
  await request("u/" + name, undefined, member.cookie);
  await request("u/" + name, undefined, admin.cookie);
  assert.equal((await get("users/search?q=" + name, "")).length, 0);
  sql(
    "UPDATE \"User\" SET status='BANNED', \"banReason\"='hidden' WHERE id='" +
      id +
      "'",
  );
  assert.deepEqual(await get("u/" + name, ""), { banned: true });
  const demo = await (
    await request("admin/b4b", { op: "demo", reason }, admin.cookie)
  ).json();
  const feed = await get("b4b/" + demo.slug + "/events", "");
  assert.equal(feed.info.demo, true);
  assert.equal(feed.info.result, null);
  const stream = await request("b4b/" + demo.slug + "/stream");
  assert.match(stream.headers.get("content-type") ?? "", /text\/event-stream/);
  const reader = stream.body!.getReader();
  assert.match(
    new TextDecoder().decode((await reader.read()).value),
    /^data: /,
  );
  await reader.cancel();
  await request("admin/leaderboard", { op: "refresh", reason }, admin.cookie);
  assert(
    Number(
      sql('SELECT count(*) FROM "AuditLog" WHERE "actorId"=\'' + actor + "'"),
    ) >= 6,
  );
  console.log(
    "Admin persistence, Mainnet lock, pause, read-only guard, ban privacy, demo, SSE and audit passed",
  );
}
