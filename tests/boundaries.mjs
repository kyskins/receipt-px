import { readFileSync as read, readdirSync as list } from "node:fs";
import assert from "node:assert/strict";
const files = ["app", "lib", "components"].flatMap((d) =>
  list(d, { recursive: true })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => d + "/" + f),
);
for (const f of files) {
  const src = read(f, "utf8");
  assert(
    !/NEXT_PUBLIC_.*(?:KEY|SECRET|RPC|ADMIN)|dangerouslySetInnerHTML/.test(src),
    f,
  );
  if (/^['"]use client/.test(src))
    assert(
      !/process\.env|@prisma\/client['"]|@\/lib\/(db|server|env)/.test(src),
      f,
    );
  if (f.endsWith("/route.ts"))
    assert(/endpoint\(|dispatch\(/.test(src), "Missing route policy " + f);
}
console.log(
  "Checked client boundaries and route wrappers:",
  files.length,
  "files",
);
