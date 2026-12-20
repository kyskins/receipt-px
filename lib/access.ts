import { isIP } from "node:net";
import { timingSafeEqual } from "node:crypto";
export type ProxyMode = "vercel" | "cloudflare" | "nginx" | "none";
export function getClientIp(req: { headers: Headers }, mode: ProxyMode) {
  if (mode === "none") return "unknown";
  const value = req.headers
    .get(
      {
        vercel: "x-vercel-forwarded-for",
        cloudflare: "cf-connecting-ip",
        nginx: "x-real-ip",
      }[mode],
    )
    ?.trim();
  if (!value || value.includes("%") || !isIP(value)) return "unknown";
  return isIP(value) === 6
    ? new URL("http://[" + value + "]").hostname.slice(1, -1)
    : value;
}
export function cronStatus(key: string | undefined, header: string | null) {
  if (!key) return 403;
  const a = Buffer.from("Bearer " + key),
    b = Buffer.from(header ?? "");
  return a.length === b.length && timingSafeEqual(a, b) ? 200 : 401;
}
