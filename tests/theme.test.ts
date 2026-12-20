import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { themeBootstrap, themeKey, type Theme } from "../lib/theme";

function firstPaint(
  server: Theme,
  stored: string | null,
  blockCookies = false,
) {
  const dataset = { theme: server };
  let cookie = "";
  runInNewContext(themeBootstrap, {
    document: {
      documentElement: { dataset },
      set cookie(value: string) {
        if (blockCookies) throw Error("Cookies blocked");
        cookie = value;
      },
    },
    localStorage: {
      getItem(key: string) {
        if (stored === "blocked") throw Error("Storage blocked");
        return key === themeKey ? stored : null;
      },
      removeItem() {
        stored = null;
      },
    },
  });
  return { theme: dataset.theme, cookie, stored };
}

test("restore a legacy light preference and sync the server before paint", () => {
  const result = firstPaint("dark", "light");
  assert.equal(result.theme, "light");
  assert.match(result.cookie, /^px-theme=light; Path=\//);
  assert.equal(firstPaint("light", "light").cookie, "");
  assert.equal(firstPaint("light", "dark").theme, "dark");
});

test("keep the server theme without storage and the local theme without cookies", () => {
  assert.equal(firstPaint("light", null).theme, "light");
  assert.equal(firstPaint("light", "blocked").theme, "light");
  assert.equal(firstPaint("dark", "light", true).theme, "light");
  assert.equal(firstPaint("dark", null).theme, "dark");
});

test("discard obsolete stored values before next-themes mounts", () => {
  assert.deepEqual(firstPaint("light", "system"), {
    theme: "light",
    cookie: "",
    stored: null,
  });
});
