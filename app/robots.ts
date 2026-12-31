import { env } from "@/lib/env";
import type { MetadataRoute } from "next";
export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/api/og/"],
      disallow: ["/admin", "/profile", "/connect", "/band4band/", "/api/"],
    },
    sitemap: env().APP_ORIGIN + "/sitemap.xml",
  };
}
