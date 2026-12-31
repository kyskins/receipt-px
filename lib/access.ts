import { isIP } from "node:net";
import { timingSafeEqual } from "node:crypto";
export type ProxyMode =
  "ngrok-caddy" | "vercel" | "cloudflare" | "nginx" | "none";
export function getClientIp(req: { headers: Headers }, mode: ProxyMode) {
  if (mode === "none") return "unknown";
  const raw = req.headers
    .get(
      {
        "ngrok-caddy": "x-px-ingress",
        vercel: "x-vercel-forwarded-for",
        cloudflare: "cf-connecting-ip",
        nginx: "x-real-ip",
      }[mode],
    )
    ?.trim();
  // The private gateway overwrites this header with ngrok's forwarded chain.
  const value = mode === "ngrok-caddy" ? raw?.split(",").at(-1)?.trim() : raw;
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
