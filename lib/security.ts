import "server-only";
import {
  createHmac,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { getClientIp } from "./access";
import { redact } from "./guards";
export { limit } from "./rate-limit";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextRequest, NextResponse } from "next/server";
import { Prisma, type User, type Role } from "@prisma/client";
import { z } from "zod";
import { roles } from "./model";
import { db, Fault, type Tx } from "./db";
import { env } from "./env";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const secret = () => randomBytes(32).toString("hex");
export const sessionName =
  process.env.NODE_ENV === "production" ? "__Host-receipt" : "receipt";
const sign = (v: string) =>
  createHmac("sha256", env().SESSION_SECRET).update(v).digest("hex");
export function newSession() {
  const raw = secret();
  return raw + "." + sign(raw);
}
export function signed(v?: string) {
  return (
    !!v &&
    /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(v) &&
    timingSafeEqual(Buffer.from(v.slice(65)), Buffer.from(sign(v.slice(0, 64))))
  );
}
export function sessionCookie(res: NextResponse, token: string) {
  res.cookies.set(sessionName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: token ? 86400 * 7 : 0,
  });
  return res;
}
export function metadata(req: NextRequest) {
  return {
    ip: getClientIp(req, env().TRUST_PROXY),
    userAgent: (req.headers.get("user-agent") ?? "").slice(0, 300),
  };
}
export function active(u: User) {
  return (
    u.status === "VIP" ||
    u.status === "SHADOWBANNED" ||
    u.status === "ACTIVE" ||
    !!(u.status === "SUSPENDED" && u.bannedUntil && u.bannedUntil <= new Date())
  );
}
export function requireRole(u: User, min: Role) {
  if (!active(u) || roles.indexOf(u.role) < roles.indexOf(min))
    throw new Fault("Forbidden", 403);
  return u;
}
export async function validateSession(value: string | undefined, t: Tx = db) {
  if (!signed(value)) return null;
  const session = await t.session.findUnique({
    where: { tokenHash: hash(value!) },
    include: { user: true },
  });
  if (
    !session ||
    session.revokedAt ||
    session.expiresAt <= new Date() ||
    !active(session.user)
  )
    return null;
  if (
    !session.signedWallet ||
    !(await t.linkedWallet.findFirst({
      where: {
        walletAddress: session.signedWallet,
        userId: session.userId,
        isVerified: true,
        loginEnabled: true,
      },
      select: { id: true },
    })) ||
    (await t.blockedWallet.findFirst({
      where: {
        walletAddress: {
          in: [session.signedWallet, session.user.walletAddress],
        },
      },
      select: { id: true },
    }))
  )
    return null;
  if (session.viewAsId && session.user.role !== "SUPER_ADMIN") return null;
  return session;
}
export async function requireAuth(
  req: NextRequest,
  min: Role = "USER",
  t: Tx = db,
) {
  const s = await validateSession(req.cookies.get(sessionName)?.value, t);
  if (!s) throw new Fault("Sign in required", 401);
  if (
    s.viewAsId &&
    req.method !== "GET" &&
    req.nextUrl.pathname !== "/api/admin/view/exit"
  )
    throw new Fault("READ_ONLY_IMPERSONATION", 403);
  return requireRole(s.user, min);
}
export async function guard(min: Role = "USER") {
  const session = await validateSession(
    (await cookies()).get(sessionName)?.value,
  );
  if (!session) redirect("/connect");
  if (roles.indexOf(session.user.role) < roles.indexOf(min))
    redirect("/profile");
  return session.user;
}
export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function endpoint(
  req: NextRequest,
  exec: (body: unknown) => Promise<NextResponse>,
) {
  try {
    let body: unknown = {};
    if (!["GET", "HEAD"].includes(req.method)) {
      const cron = ["/api/cron/weekly-reset", "/api/jobs/settle"].includes(
        req.nextUrl.pathname,
      );
      const viewer = await validateSession(req.cookies.get(sessionName)?.value);
      if (viewer?.viewAsId && req.nextUrl.pathname !== "/api/admin/view/exit")
        throw new Fault("READ_ONLY_IMPERSONATION", 403);
      if (req.method !== "POST") throw new Fault("Method not allowed", 405);
      if (!cron && req.headers.get("origin") !== env().APP_ORIGIN)
        throw new Fault("Invalid Origin", 403);
      if (cron) return await exec({});
      if (
        req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
        "application/json"
      )
        throw new Fault("JSON required", 415);
      const reader = req.body?.getReader(),
        decoder = new TextDecoder();
      let text = "",
        bytes = 0;
      if (reader)
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.length;
          if (bytes > 32768) {
            await reader.cancel();
            throw new Fault("Too large", 413);
          }
          text += decoder.decode(value, { stream: true });
        }
      try {
        body = JSON.parse(text + decoder.decode());
      } catch {
        throw new Fault("Invalid JSON");
      }
    }
    return await exec(body);
  } catch (e) {
    const error =
      e instanceof Fault
        ? e
        : e instanceof z.ZodError
          ? new Fault("Invalid input")
          : e instanceof Prisma.PrismaClientKnownRequestError &&
              ["P2002", "P2025", "P2034"].includes(e.code)
            ? new Fault("Conflict", 409)
            : new Fault("Service unavailable", 503);
    const session = await validateSession(
      req.cookies.get(sessionName)?.value,
    ).catch(() => null);
    if (error.status !== 429 && error.status !== 404)
      await db.eventLog
        .create({
          data: {
            kind: "API_ERROR",
            userId: session?.userId,
            detail:
              req.method +
              " " +
              req.nextUrl.pathname
                .split("/")
                .slice(0, 3)
                .join("/")
                .slice(0, 60) +
              " " +
              error.status,
          },
        })
        .catch(() => {});
    if (error.status === 503)
      console.error(
        "API failure",
        redact({
          code:
            e instanceof Prisma.PrismaClientKnownRequestError
              ? e.code
              : "internal",
          status: error.status,
        }),
      );
    return NextResponse.json(
      { error: error.message },
      {
        status: error.status,
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  }
}
