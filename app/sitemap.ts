import { env } from "@/lib/env";
import type { MetadataRoute } from "next";
export const dynamic = "force-dynamic";
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = env().APP_ORIGIN;
  return [
    "/",
    "/receipt",
    "/watch",
    "/squads",
    "/leaderboard",
    "/hall",
    "/band4band",
    "/docs",
    "/security",
    "/terms",
    "/privacy",
  ].map((path) => ({ url: origin + path }));
}
