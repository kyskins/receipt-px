import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  linkStep,
  csvCell,
  localDestination,
  target,
  redact,
} from "../lib/guards";
import { cronStatus, getClientIp } from "../lib/access";
import { playRank, soundPrefs, wake } from "../lib/sfx";
test("Webhook validation rejects non-provider URLs and invalid Telegram destinations offline", () => {
  const suffix = "/api/webhooks/123456789012345678/" + "a".repeat(48);
  const discord = (url: string) =>
    target.safeParse({ provider: "DISCORD", url }).success;
  for (const host of [
    "http://127.0.0.1",
    "http://169.254.169.254",
    "https://evil.com",
    "https://discord.com:8443",
    "https://name@discord.com",
    "https://discord.com.invalid",
  ])
    assert(!discord(host + suffix));
  for (const extra of ["?redirect=1", "#test", "/extra", "@everyone"])
    assert(!discord("https://discord.com" + suffix + extra));
  assert(discord("https://discord.com" + suffix));
  const botToken = "123456789:" + "a".repeat(35);
  for (const chatId of ["@everyone", "1", "-x12345", "https://example.invalid"])
    assert(
      !target.safeParse({ provider: "TELEGRAM", botToken, chatId }).success,
    );
  assert(
    target.safeParse({ provider: "TELEGRAM", botToken, chatId: "-12345678" })
      .success,
  );
  const source = readFileSync("lib/webhooks/sender.ts", "utf8");
  assert.match(source, /redirect:\s*"error"/);
  assert.match(source, /allowed_mentions:\s*\{\s*parse:\s*\[\]/);
});
test("Only explicit proxy modes consume a single canonical IP", () => {
  const headers = new Headers({
    "x-forwarded-for": "192.0.2.1",
    "x-real-ip": "192.0.2.2",
    "cf-connecting-ip": "2001:db8::1",
    "x-vercel-forwarded-for": "192.0.2.3, 192.0.2.4",
  });
  assert.equal(getClientIp({ headers }, "none"), "unknown");
  assert.equal(getClientIp({ headers }, "nginx"), "192.0.2.2");
  assert.equal(getClientIp({ headers }, "cloudflare"), "2001:db8::1");
  assert.equal(getClientIp({ headers }, "vercel"), "unknown");
});
test("Cron fails closed and credentials are removed from log objects", () => {
  assert.equal(cronStatus(undefined, "Bearer "), 403);
  assert.equal(cronStatus("a", null), 401);
  assert.equal(cronStatus("a", "Bearer b"), 401);
  assert.equal(cronStatus("a", "Bearer a"), 200);
  for (const key of [
    "cookie",
    "authorization",
    "token",
    "secret",
    "webhook",
    "signature",
    "apiKey",
    "targetEncrypted",
  ])
    assert(
      !JSON.stringify(redact({ nested: [{ [key]: "forbidden" }] })).includes(
        "forbidden",
      ),
    );
});
test("CSV formula and local redirect policy", () => {
  for (const cell of [
    "=cmd|' /C calc'!A0",
    " -1",
    "+1",
    "@any",
    "\tplain",
    "\rplain",
  ])
    assert(csvCell(cell).startsWith("\"'"));
  assert.equal(csvCell('a"b'), '"a""b"');
  for (const path of [
    "//evil.com",
    "https://example.invalid",
    "/admin/../x",
    "/profile%2Ffoo",
    "/admin\\host",
  ])
    assert.equal(localDestination(path), "/profile");
  assert.equal(localDestination("/band4band/abc"), "/band4band/abc");
});
test("All seven rank sounds are distinct and explicit replay preserves mute", () => {
  const notes: number[] = [];
  class AudioStub {
    state = "running";
    currentTime = 1;
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
    createOscillator() {
      return {
        frequency: { value: 0 },
        connect() {},
        start() {
          notes.push(this.frequency.value);
        },
        stop() {},
      };
    }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  Object.defineProperty(globalThis, "AudioContext", {
    value: AudioStub,
    configurable: true,
  });
  try {
    soundPrefs(true, 0.3);
    wake();
    const chords = new Set<string>();
    for (const key of [
      "DUST",
      "BROKE",
      "DECENT",
      "COOKING",
      "SHARK",
      "WHALE",
      "GOAT",
    ]) {
      playRank(key);
      chords.add(notes.splice(0).join(","));
    }
    assert.equal(chords.size, 7);
    soundPrefs(false, 0.3);
    playRank("GOAT");
    assert.equal(notes.length, 0);
    playRank("GOAT", true);
    assert.equal(notes.length, 7);
    playRank("WHALE");
    assert.equal(notes.length, 7);
  } finally {
    if (previous) Object.defineProperty(globalThis, "AudioContext", previous);
    else Reflect.deleteProperty(globalThis, "AudioContext");
  }
});

test("Linking requires review of a new address and never signs a stale selection", () => {
  const owned = ["first", "second"];
  assert.equal(linkStep("first", owned), "switch");
  assert.equal(linkStep("second", owned, "second"), "switch");
  assert.equal(linkStep("third", owned), "confirm");
  assert.equal(linkStep("fourth", owned, "third"), "confirm");
  assert.equal(linkStep("third", owned, "third"), "sign");
});

test("isolated ngrok gateway uses the appended address only", () => {
  const h = {
    headers: new Headers({
      "x-px-ingress": "192.0.2.10, 198.51.100.7",
      "x-forwarded-for": "192.0.2.10",
    }),
  };
  assert.equal(getClientIp(h, "ngrok-caddy"), "198.51.100.7");
  assert.equal(getClientIp(h, "none"), "unknown");
  h.headers.delete("x-px-ingress");
  assert.equal(getClientIp(h, "ngrok-caddy"), "unknown");
});
