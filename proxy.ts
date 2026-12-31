import { NextRequest, NextResponse } from "next/server";
import { sessionName, validateSession } from "./lib/security";
import { env } from "./lib/env";
import { randomBytes } from "node:crypto";

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (/^\/(admin|profile)(\/|$)/.test(pathname)) {
    const s = await validateSession(req.cookies.get(sessionName)?.value);
    if (!s) {
      const url = new URL("/connect", env().APP_ORIGIN);
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
    if (pathname.startsWith("/admin") && s.user.role === "USER")
      return NextResponse.redirect(new URL("/profile", env().APP_ORIGIN));
  }
  const nonce = randomBytes(24).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'nonce-" +
      nonce +
      "' 'strict-dynamic'" +
      (dev ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.mainnet-beta.solana.com wss://api.mainnet-beta.solana.com https://*.walletconnect.com wss://*.walletconnect.com https://*.walletconnect.org wss://*.walletconnect.org https://config.ton.org https://bridge.tonapi.io https://tonconnectbridge.mytonwallet.org https://tonbridge.telegram.org https://walletbot.me" +
      (dev ? " ws: wss:" : ""),
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'self'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "private, no-store");
  if (env().APP_ORIGIN.startsWith("https://"))
    response.headers.set("Strict-Transport-Security", "max-age=31536000");
  return response;
}
export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|fonts/|favicon.ico|icon.svg).*)",
  ],
};
