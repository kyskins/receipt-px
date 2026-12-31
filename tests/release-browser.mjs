// Use a clean browser context. No browsing beyond the disposable local server.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = "http://127.0.0.1:3197";
assert(
  process.env.APP_ORIGIN === origin && process.env.PX_DISPOSABLE_TEST === "1",
);
const browser = await chromium.launch({
  executablePath: process.env.PX_CHROME,
  headless: true,
  args: [
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--no-first-run",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ],
});
let failed = 0;
try {
  for (const w of [375, 768, 1280, 1440])
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width: w, height: 900 },
        serviceWorkers: "block",
      });
      await context.route("**/*", (route) =>
        new URL(route.request().url()).origin === origin
          ? route.continue()
          : route.abort(),
      );
      await context.addCookies([
        { url: origin, name: "px-theme", value: theme },
        {
          url: origin,
          name: "px-lang",
          value: theme === "light" ? "ru" : "en",
        },
      ]);
      await context.addInitScript(() => {
        window.qaCLS = 0;
        window.qaShifts = [];
        new PerformanceObserver((list) => {
          for (const e of list.getEntries())
            if (!e.hadRecentInput) {
              window.qaCLS += e.value;
              if (e.value > 0.035)
                window.qaShifts.push(
                  e.sources.map(
                    (s) => s.node?.nodeName + "." + s.node?.className,
                  ),
                );
            }
        }).observe({ type: "layout-shift", buffered: true });
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", () => errors.push("uncaught"));
      page.on("console", (m) => {
        if (m.type() === "error")
          errors.push(
            /hydration|hydrating|#418/i.test(m.text())
              ? "hydration"
              : "console",
          );
      });
      page.on("response", (r) => {
        if (r.status() >= 400)
          errors.push(r.status() + " " + new URL(r.url()).pathname);
      });
      let max = 0;
      for (const path of [
        "/",
        "/receipt",
        "/band4band",
        "/leaderboard",
        "/watch",
        "/squads",
        "/hall",
        "/connect",
      ]) {
        errors.length = 0;
        const response = await page.goto(origin + path);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(380);
        const v = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - innerWidth,
          theme: document.documentElement.dataset.theme,
          cls: window.qaCLS,
          shifts: window.qaShifts,
          body: !!document.body.innerText.trim(),
          tiny: [
            ...new Set(
              [...document.querySelectorAll("h1,h2,h3,button,span,b")]
                .filter(
                  (e) =>
                    e.clientWidth &&
                    getComputedStyle(e).fontFamily.startsWith("Tiny"),
                )
                .map((e) => parseFloat(getComputedStyle(e).fontSize))
                .filter((n) => n % 8),
            ),
          ],
        }));
        max = Math.max(max, v.cls);
        if (
          !response.ok() ||
          v.overflow > 0 ||
          !v.body ||
          v.theme !== theme ||
          v.cls > 0.1 ||
          errors.length ||
          v.tiny.length
        ) {
          console.log(w, theme, path, JSON.stringify(v), errors.slice(0, 4));
          failed++;
        }
      }
      console.log("viewport", w, theme, "max CLS", max.toFixed(4));
      await context.close();
    }
} finally {
  await browser.close();
}
assert.equal(failed, 0);
