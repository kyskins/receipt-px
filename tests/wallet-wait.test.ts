import assert from "node:assert/strict";
import test from "node:test";
import { walletWait } from "../lib/wallet-wait";

test("a cancelled wallet request cannot submit a late signature", async () => {
  const controller = new AbortController();
  let respond!: (s: string) => void;
  const phone = new Promise<string>((done) => {
    respond = done;
  });
  let sends = 0;
  const first = walletWait(phone, controller.signal, 90000, "expired").then(
    () => sends++,
  );
  controller.abort();
  await assert.rejects(first, /cancelled/);
  respond("late");
  const retry = new AbortController();
  const signature = await walletWait(
    Promise.resolve("fresh"),
    retry.signal,
    90000,
    "expired",
  );
  assert.equal(signature, "fresh");
  assert.equal(sends, 0);
});

test("a stalled mobile prompt releases the screen and ignores a late rejection", async () => {
  let reject!: (e: Error) => void;
  const phone = new Promise<string>((_, fail) => {
    reject = fail;
  });
  await assert.rejects(
    walletWait(
      phone,
      new AbortController().signal,
      5,
      "Wallet response timeout",
    ),
    /Wallet response timeout/,
  );
  reject(Error("Rejected from phone"));
});
