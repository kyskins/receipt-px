export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    (await import("./lib/env")).env();
    if (!process.env.VERCEL) (await import("./lib/jobs")).start();
  }
}
