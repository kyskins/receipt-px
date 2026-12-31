import { settings } from "./username";
import { Fault, type Tx } from "./db";
import { env } from "./env";
export async function walletChange(
  t: Tx,
  userId: string,
  walletAddress: string,
  op: "primary" | "unlink" | "block",
  actor?: string,
  reason?: string,
) {
  if (op === "unlink" || op === "primary") await assertEditable(t, userId);
  if (op === "block")
    await t.liveRoom.updateMany({
      where: {
        currency: "USD",
        state: { in: ["COUNTDOWN", "LIVE"] },
        OR: [{ hostId: userId }, { rivalId: userId }],
      },
      data: { state: "CANCELLED", revision: { increment: 1 } },
    });
  const where = { userId, walletAddress },
    current = await t.linkedWallet.findFirst({ where });
  if (!current) throw new Fault("Unknown wallet", 404);
  if (env().ADMIN_WALLETS.includes(walletAddress) && op !== "primary")
    throw new Fault("Remove bootstrap access in server settings first", 403);
  if (op === "block") {
    if (!actor || !reason) throw new Fault("Administrator required", 403);
    await t.blockedWallet.upsert({
      where: { walletAddress },
      create: {
        walletAddress,
        chainFamily: current.chainFamily,
        addressCanonical: current.addressCanonical,
        blockedById: actor,
        reason,
      },
      update: { reason, blockedById: actor },
    });
    await t.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  const blocked = (
    await t.blockedWallet.findMany({
      where: {
        walletAddress: {
          in: (await t.linkedWallet.findMany({ where: { userId } })).map(
            (x) => x.walletAddress,
          ),
        },
      },
    })
  ).map((x) => x.walletAddress);
  if (
    op === "primary" &&
    (!current.loginEnabled ||
      !current.isVerified ||
      blocked.includes(walletAddress))
  )
    throw new Fault("Wallet unavailable", 403);
  const next =
    op === "primary"
      ? current
      : await t.linkedWallet.findFirst({
          where: {
            userId,
            walletAddress: { notIn: [...blocked, walletAddress] },
            isVerified: true,
            loginEnabled: true,
          },
          orderBy: { addedAt: "asc" },
        });
  if (!next && op === "unlink")
    throw new Fault("Keep one verified wallet", 409);
  if (op === "primary" || current.isPrimary) {
    const rooms = {
      OR: [{ hostId: userId }, { rivalId: userId }],
      state: {
        in: [
          "WAITING",
          "READY",
          "COUNTDOWN",
          "LIVE",
        ] as import("@prisma/client").RoomState[],
      },
      expiresAt: { gt: new Date() },
    };
    const battles = {
      OR: [{ creatorUserId: userId }, { opponentUserId: userId }],
      simulated: false,
    };
    if (op === "block") {
      await t.liveRoom.updateMany({
        where: rooms,
        data: { state: "CANCELLED", revision: { increment: 1 } },
      });
      await t.battle.updateMany({
        where: { ...battles, status: { in: ["PENDING", "ACTIVE"] } },
        data: { status: "CANCELLED" },
      });
    } else if (op !== "primary" || !current.isPrimary) {
      if (
        (await t.liveRoom.count({ where: rooms })) ||
        (await t.battle.count({ where: { ...battles, status: "ACTIVE" } }))
      )
        throw new Fault("Finish the current round first", 409);
      // An invitation may outlive the address that created it.
      await t.battle.updateMany({
        where: { creatorUserId: userId, status: "PENDING", simulated: false },
        data: { status: "CANCELLED" },
      });
    }
    if (next) {
      await t.linkedWallet.updateMany({
        where: { userId, isPrimary: true },
        data: { isPrimary: false },
      });
      await t.linkedWallet.update({
        where: { id: next.id },
        data: { isPrimary: true },
      });
      await t.user.update({
        where: { id: userId },
        data: {
          primaryWalletAddress: next.walletAddress,
          walletAddress: next.walletAddress,
        },
      });
    }
  }
  const sol = await t.linkedWallet.findFirst({
    where: {
      userId,
      chainFamily: "SOLANA",
      isVerified: true,
      walletAddress: {
        notIn: [...blocked, ...(op === "unlink" ? [walletAddress] : [])],
      },
    },
    orderBy: [{ isPrimary: "desc" }, { addedAt: "asc" }],
  });
  await t.user.update({
    where: { id: userId },
    data: {
      primarySolanaWallet: sol?.walletAddress ?? null,
      cachedBalanceAt: null,
      cachedBalanceUsdt: null,
    },
  });
  if (op === "unlink") {
    await t.linkedWallet.delete({ where: { id: current.id } });
    if (current.chainFamily === "EVM")
      await t.ethereumWallet.deleteMany({
        where: { userId, address: walletAddress },
      });
    if (current.chainFamily === "BITCOIN")
      await t.portfolioAddress.deleteMany({
        where: { userId, address: walletAddress, chain: "BTC", verified: true },
      });
    await t.session.updateMany({
      where: { userId, signedWallet: walletAddress, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
export async function verifiedWallets(t: Tx, userId: string) {
  const rows = await t.linkedWallet.findMany({
    where: { userId, isVerified: true },
    orderBy: { isPrimary: "desc" },
  });
  const blocked = new Set(
    (
      await t.blockedWallet.findMany({
        where: { walletAddress: { in: rows.map((x) => x.walletAddress) } },
      })
    ).map((x) => x.walletAddress),
  );
  return rows.filter((x) => !blocked.has(x.walletAddress));
}

export async function assertAllowedWallets(t: Tx, addresses: string[]) {
  if (
    await t.blockedWallet.findFirst({
      where: { walletAddress: { in: addresses } },
      select: { walletAddress: true },
    })
  )
    throw new Fault("Wallet unavailable", 403);
}

export async function assertEditable(t: Tx, userId: string) {
  if (
    await t.stakedMatch.count({
      where: {
        status: { in: ["PENDING", "OPEN", "JOINING", "FUNDED", "DISPUTED"] },
        resolveDeadline: { gt: new Date() },
        OR: [{ creatorId: userId }, { opponentId: userId }],
      },
    })
  )
    throw new Fault("Finish the current stake first", 409);
  if (
    await t.liveRoom.count({
      where: {
        state: { in: ["LIVE", "COUNTDOWN", "READY", "WAITING"] },
        expiresAt: { gt: new Date() },
        OR: [{ hostId: userId }, { rivalId: userId }],
      },
    })
  )
    throw new Fault("Finish the current round first", 409);
}
export async function ensureCapacity(
  t: Tx,
  userId: string,
  tier: import("@prisma/client").UserTier,
) {
  await assertEditable(t, userId);
  const count = await t.linkedWallet.count({
    where: { userId, isVerified: true },
  });
  if (count >= (await settings(t))[tier])
    throw new Fault("Wallet limit reached", 409);
  return count;
}
