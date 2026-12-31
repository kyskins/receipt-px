import { platform } from "@/lib/platform";
import { game } from "@/lib/game-api";
import { NextRequest } from "next/server";
import { z } from "zod";
import { db, Fault } from "@/lib/db";
import { address, frames, modes } from "@/lib/model";
import {
  endpoint,
  active,
  hash,
  sessionName,
  metadata,
  requireAuth,
  json,
  limit,
  validateSession,
} from "@/lib/security";
import { auth } from "@/lib/auth";
import { profile, act, history } from "@/lib/profile";
import { admin } from "@/lib/admin";
import { env } from "@/lib/env";
import { finishDue } from "@/lib/jobs";
import { cronStatus } from "@/lib/access";
import { assertAllowedWallets } from "@/lib/wallets";
import { sessionCookie } from "@/lib/security";
import { getRoom, manageRoom } from "@/lib/rooms";
import { prices, market } from "@/lib/providers";
import {
  policy,
  receipt,
  instant,
  printReceipt,
  printSol,
  printPortfolio,
  allowed,
  home,
  battle,
  publicBattle,
  slug,
  join,
  leaders,
} from "@/lib/service";
async function dispatch(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  return endpoint(req, async (body) => {
    const parts = (await params).path,
      path = parts.join("/"),
      action = req.method + " " + path,
      ip = metadata(req).ip,
      q = req.nextUrl.searchParams;
    if (parts.length > 5 || parts.some((p) => !/^[a-zA-Z0-9_-]{1,80}$/.test(p)))
      throw new Fault("Invalid route", 400);
    // Keep sign-in, administration and exits available during a maintenance freeze.
    if (
      req.method === "POST" &&
      !["auth", "admin", "jobs", "cron"].includes(parts[0]) &&
      !["wallets/auth/nonce", "wallets/auth/verify"].includes(path) &&
      !(
        parts[0] === "stakes" &&
        parts.length === 3 &&
        ["cancel", "timeout", "claim", "verify-tx"].includes(parts[2])
      ) &&
      !(
        path === "profile" &&
        (body as { op?: string } | null)?.op === "logout-all"
      ) &&
      (await db.featureFlag.findUnique({ where: { key: "maintenance" } }))
        ?.enabled
    )
      return json({ error: "Maintenance" }, 503);
    const res =
      (await platform(req, parts, body)) ?? (await game(req, parts, body));
    if (res) return res;
    if (action === "GET health") {
      try {
        await db.$queryRaw`SELECT 1`;
        const { REDIS_URL, REDIS_TOKEN } = env();
        if (REDIS_URL) {
          const ping = await fetch(REDIS_URL + "/ping", {
            headers: { authorization: "Bearer " + REDIS_TOKEN },
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(1400),
          });
          if (!ping.ok || (await ping.json()).result !== "PONG") throw Error();
        }
      } catch {
        return json({ ok: false }, 503);
      }
      return json({ ok: true });
    }
    if (path === "jobs/settle" && req.method !== "POST")
      throw new Fault("POST required", 405);
    if (action === "POST jobs/settle") {
      const status = cronStatus(
        env().CRON_SECRET,
        req.headers.get("authorization"),
      );
      if (status !== 200) throw new Fault("Unauthorized", status);
      await finishDue();
      return json({ ok: true });
    }
    if (parts[0] === "auth") {
      await limit("auth:" + ip, 240);
      return auth(req, action, body);
    }
    if (parts[0] === "admin") {
      await limit("admin:" + ip, 240);
      return admin(req, parts.slice(1).join("/"), body);
    }
    if (action === "GET profile") {
      const viewer = await validateSession(req.cookies.get(sessionName)?.value);
      if (viewer?.viewAsId)
        return json(
          await profile(
            await db.user.findUniqueOrThrow({ where: { id: viewer.viewAsId } }),
          ),
        );
      return json(await profile(await requireAuth(req), true));
    }
    if (action === "POST profile") {
      const u = await requireAuth(req);
      await limit("profile:" + u.id, 30);
      const result = await act(u, body, req);
      return "logout" in result && result.logout
        ? sessionCookie(json(result), "")
        : json(result);
    }
    if (action === "GET history") {
      const u = await requireAuth(req);
      await limit("history:" + u.id, 5);
      return json(await history(u));
    }
    const p = await policy();
    if (action === "GET policy") return json(p);
    if (action === "GET home") return json(await home());
    if (action === "GET leaderboard") {
      await limit("board:" + ip, 100);
      return json(await leaders(z.enum(frames).parse(q.get("frame") ?? "7d")));
    }
    if (parts[0] === "rooms") {
      const u = await requireAuth(req);
      await limit("rooms:" + ip, 480);
      await limit(
        "room:" + u.id + req.method,
        req.method === "POST" ? 30 : 110,
      );
      if (action === "POST rooms") return json(await manageRoom(body, req, p));
      if (req.method === "GET" && parts.length === 2)
        return json(await getRoom(parts[1], u, p));
      throw new Fault("Unknown room route", 404);
    }
    if (action === "GET market") {
      await limit("quotes:" + ip, 120);
      return json(await market());
    }
    if (action === "GET price") {
      await limit("price:" + ip, 60);
      const mint = address.parse(q.get("mint"));
      return json((await prices.prices([mint], p.config))[mint] ?? null);
    }
    if (req.method === "GET" && parts[0] === "v1" && parts[1] === "receipts") {
      await limit("bearer:" + ip, 240);
      if (
        parts.length !== 3 ||
        !/^Bearer px_[0-9a-f]{64}$/.test(req.headers.get("authorization") ?? "")
      )
        throw new Fault("Invalid API key", 401);
      const key = await db.apiKey.findUnique({
        where: {
          keyHash: hash(
            (req.headers.get("authorization") ?? "").replace(/^Bearer /, ""),
          ),
        },
        include: { user: true },
      });
      if (!key || key.revokedAt || !active(key.user))
        throw new Fault("Invalid API key", 401);
      await limit("api:" + key.id, 60);
      return json(await receipt(parts[2] || ""));
    }
    const u = (await validateSession(req.cookies.get(sessionName)?.value))
      ?.user;
    if (["receipts", "battles"].includes(parts[0])) {
      await limit(
        "public:" + ip + parts[0],
        req.method === "GET" ? 180 : u ? p.config.pro : p.config.guest,
      );
      if (u)
        await limit(
          "user:" + u.id + parts[0],
          req.method === "GET"
            ? 180
            : u.tier !== "USER"
              ? p.config.pro
              : p.config.user,
        );
    }
    if (req.method === "GET" && parts.length === 2 && parts[0] === "receipts")
      return json(await receipt(parts[1]));
    if (req.method === "GET" && parts.length === 2 && parts[0] === "battles")
      return json(await battle(parts[1]));
    if (action === "POST receipts/multi")
      return json(await printPortfolio(body, p, u));
    if (action === "POST receipts/sol") {
      const x = z
        .object({
          wallet: address,
          all: z.boolean().optional(),
          hideUsd: z.boolean().default(false),
        })
        .strict()
        .parse(body);
      return json(await printSol(x.wallet, x.hideUsd, p, u, x.all));
    }
    if (action === "POST receipts") {
      const x = z
        .object({
          wallet: address,
          all: z.boolean().optional(),
          timeframe: z.enum(frames),
          hideUsd: z.boolean().default(false),
          excludeSol: z.boolean().default(false),
          hideDust: z.boolean().default(false),
        })
        .strict()
        .parse(body);
      return json(await printReceipt(x.wallet, x.timeframe, x, p, u, x.all));
    }
    if (action === "POST battles") {
      const x = z
        .object({
          walletA: address,
          walletB: address,
          timeframe: z.enum(["24h", "7d", "30d"]),
        })
        .strict()
        .parse(body);
      return json(await instant(x.walletA, x.walletB, x.timeframe, p, u));
    }
    if (action === "POST battles/create") {
      const actor = await requireAuth(req);
      allowed(p, "battles");
      allowed(p, "challenges");
      const x = z
        .object({
          walletB: address.optional(),
          mode: z.enum(modes),
          timeframe: z.enum(["24h", "7d"]),
        })
        .strict()
        .parse(body);
      if (!actor.primarySolanaWallet)
        throw new Fault("Link Solana for P&L challenges", 409);
      await assertAllowedWallets(db, [
        actor.primarySolanaWallet,
        ...(x.walletB ? [x.walletB] : []),
      ]);
      if (actor.primarySolanaWallet === x.walletB)
        throw new Fault("Choose a different wallet");
      if (!p.pnl)
        throw new Fault("Historical P&L unavailable. Use Band4Band.", 503);
      if (x.mode === "MEME_ONLY")
        throw new Fault("Meme classification unavailable for this source", 422);
      return json(
        publicBattle(
          await db.battle.create({
            data: {
              ...x,
              slug: slug(),
              type: "CHALLENGE",
              status: "PENDING",
              walletA: actor.primarySolanaWallet,
              creatorUserId: actor.id,
              weights: p.config.weights,
              startsAt: new Date(),
              endsAt: new Date(),
            },
          }),
        ),
      );
    }
    if (action === "POST battles/join")
      return json(
        await join(
          z.object({ slug: z.string().min(1).max(80) }).parse(body).slug,
          await requireAuth(req),
          p,
        ),
      );
    throw new Fault("Not found", 404);
  });
}
export {
  dispatch as GET,
  dispatch as POST,
  dispatch as PUT,
  dispatch as PATCH,
  dispatch as DELETE,
};
