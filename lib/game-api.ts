import { loadPortfolio } from "./providers/portfolio";
import type { NextRequest } from "next/server";
import { cronStatus } from "./access";
import { z } from "zod";
import { db, atomic, Fault } from "./db";
import { env } from "./env";
import {
  json,
  limit,
  metadata,
  requireAuth,
  validateSession,
  sessionName,
} from "./security";
import { portfolioLink } from "./portfolio-links";
import { auth } from "./auth";
import { settings, available, rename } from "./username";
import { verifiedWallets, walletChange } from "./wallets";
import { readSol } from "./providers/chain";

import {
  social,
  submit,
  hall,
  profileBalance,
  profileCard,
  updatePrefs,
} from "./social";
import { weekly } from "./contracts";
import { warAction, warInfo, advanceWar } from "./wars/engine";
import { squadWrite, squadInfo, directory } from "./squads";
import { allowed, policy } from "./service";
import { gameAdmin } from "./game-admin";
export async function game(req: NextRequest, parts: string[], body: unknown) {
  const [kind, id, sub] = parts,
    path = parts.join("/"),
    post = req.method === "POST",
    ip = metadata(req).ip;
  if (post && path === "cron/weekly-reset") {
    const status = cronStatus(
      env().CRON_SECRET,
      req.headers.get("authorization"),
    );
    if (status !== 200) throw new Fault("Unauthorized", status);
    return json(await weekly());
  }
  if (
    kind === "admin" &&
    [
      "game",
      "view",
      "squads",
      "wars",
      "usernames",
      "ranks",
      "hall",
      "contracts",
      "achievements",
      "webhooks",
    ].includes(id)
  ) {
    await limit("game-staff:" + ip, 200);
    return gameAdmin(req, parts, body);
  }
  if (
    ![
      "wallets",
      "username",
      "squads",
      "wars",
      "hall",
      "users",
      "preferences",
      "sfx",
    ].includes(kind) &&
    !(kind === "receipts" && sub === "react")
  )
    return;
  if (post && ["wallets/auth/nonce", "wallets/auth/verify"].includes(path))
    return auth(req, "POST " + path, body);
  if (
    post &&
    [
      "wallets/watch/add",
      "wallets/watch/unlink",
      "wallets/bitcoin/nonce",
      "wallets/bitcoin/verify",
      "wallets/bitcoin/unlink",
      "wallets/ethereum/nonce",
      "wallets/ethereum/verify",
      "wallets/ethereum/unlink",
    ].includes(path)
  ) {
    await limit("portfolio-link-ip:" + ip, 120);
    return portfolioLink(req, id, sub, body);
  }
  if (
    post &&
    !["wallets/link/nonce", "wallets/link/verify", "hall/submit"].includes(
      path,
    ) &&
    kind !== "receipts" &&
    parts.length !== 1
  )
    throw new Fault("Not found", 404);
  if (kind === "receipts" && parts.length !== 3)
    throw new Fault("Not found", 404);
  if (!post && kind === "username") await limit("username:" + ip, 60);
  await limit("social:" + ip, post ? 100 : 360);
  const session = await validateSession(req.cookies.get(sessionName)?.value),
    u = session?.user;
  const q = req.nextUrl.searchParams;
  if (post && ["wallets/link/nonce", "wallets/link/verify"].includes(path))
    return auth(req, "POST " + path, body);
  if (kind === "receipts") {
    if (post) await limit("react:" + ip, 20);
    return json(await social(id, u, ip, post ? body : undefined));
  }
  if (!post) {
    if (path === "username/check")
      return json({
        available: await available(q.get("value") || "", "USER", u?.id),
      });
    if (kind === "users" && id && sub === "balance" && parts.length === 3) {
      await limit("public-total:" + ip, 24);
      return json(await profileBalance(id));
    }
    if (kind === "users" && id && parts.length === 2)
      return json(await profileCard(id, u));
    if (kind === "hall") return json(await hall(q.get("week") === "last"));
    if (kind === "squads")
      return json(id ? await squadInfo(id, u) : await directory());
    if (kind === "wars" && id) return json(await warInfo(id, u));
    if (kind === "wallets") {
      const actor = await requireAuth(req),
        keys = await verifiedWallets(db, actor.id);
      if (path === "wallets/portfolio") {
        await limit("portfolio-ip:" + ip, 60);
        await limit("portfolio:" + actor.id, 15);
        return json(await loadPortfolio(actor.id, true));
      }
      if (id === "balances") {
        await limit("balance:" + actor.id, 20);
        const sol = keys.filter((x) => x.chainFamily === "SOLANA");
        if (!sol.length)
          return json({ addresses: [], lamports: [], total: null });
        const r = await readSol(sol.map((k) => k.walletAddress));
        return json({
          ...r,
          addresses: sol.map((x) => x.walletAddress),
          total: r.lamports.reduce((s, v) => s + BigInt(v), 0n).toString(),
        });
      }
      const ethereum = await db.ethereumWallet.findMany({
        where: { userId: actor.id },
        select: { address: true },
        orderBy: { verifiedAt: "asc" },
      });
      const extra = await db.portfolioAddress.findMany({
        where: { userId: actor.id },
        select: { chain: true, address: true, verified: true },
        orderBy: { createdAt: "asc" },
      });
      return json({
        keys: keys.filter((k) => k.chainFamily === "SOLANA"),
        all: keys,
        ethereum,
        extra,
        max: (await settings())[actor.tier],
      });
    }
  } else {
    const actor = await requireAuth(req);
    await limit("social:" + actor.id + ":" + kind, kind === "wars" ? 60 : 25);
    if (kind === "username") {
      const c = z
        .object({ username: z.string().max(20) })
        .strict()
        .parse(body);
      await atomic((t) => rename(t, "USER", actor.id, c.username));
      return json({ ok: true });
    }
    if (kind === "wallets") {
      if (z.object({ op: z.literal("rename") }).safeParse(body).success) {
        const { walletAddress, label } = z
          .object({
            op: z.literal("rename"),
            walletAddress: z.string().max(100),
            label: z.string().trim().max(32),
          })
          .strict()
          .parse(body);
        if (
          !(
            await db.linkedWallet.updateMany({
              where: { userId: actor.id, walletAddress },
              data: { label: label || null },
            })
          ).count
        )
          throw new Fault("Wallet not found", 404);
        return json({ ok: true });
      }
      const c = z
        .object({
          walletAddress: z.string().min(1).max(100),
          op: z.enum(["primary", "unlink"]),
        })
        .strict()
        .parse(body);
      await atomic((t) => walletChange(t, actor.id, c.walletAddress, c.op));
      return json({ ok: true });
    }
    if (kind === "preferences") return json(await updatePrefs(actor, body));
    if (kind === "sfx") {
      const data = z
        .object({
          sfxEnabled: z.boolean(),
          sfxVolume: z.number().min(0).max(1),
        })
        .strict()
        .parse(body);
      await db.user.update({ where: { id: actor.id }, data });
      return json({ ok: true });
    }
    if (kind === "squads") return json(await squadWrite(actor, body));
    if (kind === "wars") {
      allowed(await policy(), "battles");
      const w = await atomic((t) => warAction(t, actor, body));
      if (w.status === "LOCKED") void advanceWar(w.slug).catch(() => {});
      return json({ slug: w.slug, status: w.status });
    }
    if (path === "hall/submit")
      return json(
        await submit(
          actor,
          z
            .object({ slug: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/) })
            .strict()
            .parse(body).slug,
        ),
      );
  }
  throw new Fault("Not found", 404);
}
