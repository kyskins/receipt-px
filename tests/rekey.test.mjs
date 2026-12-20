import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, randomBytes } from "node:crypto";
import { rekey } from "../scripts/rotate-hooks.mjs";
test("Offline webhook rotation validates the old key and the squad, including a round trip", () => {
  const a = randomBytes(32),
    b = randomBytes(32),
    iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", a, iv);
  cipher.setAAD(Buffer.from("test"));
  const encrypted = Buffer.concat([
    cipher.update("local fixture"),
    cipher.final(),
  ]);
  const row = {
    squadId: "test",
    targetEncrypted: [iv, cipher.getAuthTag(), encrypted]
      .map((x) => x.toString("base64url"))
      .join("."),
  };
  const next = rekey(row, a, b);
  assert.notEqual(next, row.targetEncrypted);
  assert.doesNotThrow(() => rekey({ ...row, targetEncrypted: next }, b, a));
  assert.throws(() => rekey({ ...row, squadId: "another" }, a, b));
  assert.throws(() => rekey(row, b, a));
});
