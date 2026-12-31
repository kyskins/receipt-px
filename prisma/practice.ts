import "dotenv/config";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { db, asJson } from "../lib/db";
import { mock } from "../tests/fixtures";
import { preset, rankDefaults, week } from "../lib/game-config";
export function isolated() {
  const url = new URL(process.env.DATABASE_URL!);
  if (
    process.env.NODE_ENV === "production" ||
    process.env.APP_ORIGIN !== "http://localhost:3111" ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.pathname !== "/receipt_px"
  )
    throw Error(
      "Practice is restricted to the isolated receipt_px development database",
    );
}
export async function practice() {
  isolated();
  const teams = [];
  for (const side of [0, 1]) {
    const tag = ["MINT", "ASH"][side],
      handle = ["MintCircuit", "AshFoundry"][side],
      users = [];
    for (let i = 0; i < 10; i++) {
      const username = tag + "_PX0" + (i + 1),
        usernameNormalized = username.toLowerCase(),
        walletAddress = bs58.encode(nacl.sign.keyPair().publicKey);
      const u = await db.user.upsert({
        where: { usernameNormalized },
        update: {},
        create: {
          username,
          usernameNormalized,
          displayName: "Local practice · " + username,
          walletAddress,
          primaryWalletAddress: walletAddress,
          primarySolanaWallet: walletAddress,
          tags: ["LOCAL_PRACTICE"],
          badges: [],
          linkedWallets: {
            create: [
              { walletAddress, isPrimary: true, verifiedAt: new Date() },
              ...(i === 0
                ? [
                    {
                      walletAddress: bs58.encode(nacl.sign.keyPair().publicKey),
                      verifiedAt: new Date(),
                    },
                  ]
                : []),
            ],
          },
        },
      });
      if (!u.tags.includes("LOCAL_PRACTICE"))
        throw Error("Reserved test name in use");
      users.push(u);
      const badges = [
        "FIRST_PRINT",
        ...(i === 0 ? ["MULTI_WALLET"] : []),
        ...(i === 5
          ? ["GOAT_UNLOCKED", "SPREE_3", "GIANT_SLAYER", "CROWD_FAVORITE"]
          : []),
      ];
      await db.userAchievement.createMany({
        data: badges.map((achievementKey) => ({
          userId: u.id,
          achievementKey,
        })),
        skipDuplicates: true,
      });
      if (i === 5)
        await db.user.update({
          where: { id: u.id },
          data: { pinnedAchievements: ["GOAT_UNLOCKED"] },
        });
      const row = rankDefaults[[1, 2, 3, 4, 5, 6, 2, 0, 4, 3][i]],
        value = row.minUsd + 10;
      await db.user.update({
        where: { id: u.id },
        data: {
          primarySolanaWallet: u.walletAddress,
          cachedBalanceUsdt: value + i * 2 + side,
          cachedBalanceAt: new Date(),
        },
      });
      const m = {
        ...mock(u.walletAddress, "30d"),
        source: "Local practice",
        roi: (i % 2 ? -1 : 1) * (10 + i * 2 + side * 4),
        total: (i % 2 ? -1 : 1) * (30 + i + side * 4),
        trades: 20 + 10 * i,
        win: i % 2 ? 68 : 32,
        consistency: 80 - i * 4 + side,
      };
      const slug = "practice-" + username;
      const r = await db.receipt.upsert({
        where: { slug },
        update: {},
        create: {
          slug,
          isVerifiedOwner: true,
          walletAddress: u.walletAddress,
          createdByUserId: u.id,
          timeframe: "30d",
          authorName: "[" + tag + "] @" + username,
          rankTierKey: row.key,
          rankJson: asJson(row),
          balanceUsdSnapshot: value,
          metricsJson: asJson(m),
          topTradesJson: [],
          verdictStamp: row.key,
        },
      });
      if (i <= 1)
        await db.hallSubmission.upsert({
          where: { receiptId: r.id },
          create: {
            receiptId: r.id,
            userId: u.id,
            weekKey: week(),
            board: i ? "SHAME" : "FAME",
            roiPercent: m.roi,
            pnlUsd: m.total,
          },
          update: { weekKey: week() },
        });
    }
    const s = await db.squad.upsert({
      where: { handleNormalized: handle.toLowerCase() },
      create: {
        name: ["Mint Circuit", "Ash Foundry"][side],
        handle,
        handleNormalized: handle.toLowerCase(),
        tag,
        tagNormalized: tag,
        createdByUserId: users[0].id,
        emblemJson: preset(side * 3),
        inviteCode: crypto.randomUUID(),
        countryCode: side ? "JP" : "KG",
        motd: "Local practice league",
      },
      update: {},
    });
    if (s.createdByUserId !== users[0].id)
      throw Error("Test squad name in use");
    for (const [i, u] of users.entries()) {
      await db.squadMember.upsert({
        where: { userId: u.id },
        update: {},
        create: { userId: u.id, squadId: s.id, role: i ? "MEMBER" : "LEADER" },
      });
      await db.user.update({
        where: { id: u.id },
        data: { activeSquadId: s.id },
      });
    }
    teams.push(s);
  }
  for (const i of [0, 1]) {
    const a = await db.user.findUniqueOrThrow({
        where: { id: teams[i].createdByUserId },
      }),
      b = await db.user.findUniqueOrThrow({
        where: { id: teams[1 - i].createdByUserId },
      });
    const matchCode = "practice-arena-" + i;
    const { createHash } = await import("node:crypto");
    await db.stakedMatch.upsert({
      where: { matchCode },
      update: {},
      create: {
        matchCode,
        seedHex: createHash("sha256")
          .update("b4b:" + matchCode)
          .digest("hex"),
        mode: i ? "ROI_DUEL" : "STACK_BRACKET",
        status: "RESOLVED",
        network: "SANDBOX",
        outcome: "Draw",
        creatorId: a.id,
        opponentId: b.id,
        creatorWallet: a.walletAddress,
        opponentWallet: b.walletAddress,
        stakeAmountRaw: "20000000",
        feeBps: 0,
        mint: "TEST_CREDIT",
        rulesJson: { practice: true },
        joinDeadline: new Date(Date.now() - 120000),
        resolveDeadline: new Date(Date.now() + 120000),
        endsAt: new Date(),
        battle: {
          create: {
            slug: matchCode,
            startsAt: new Date(Date.now() - 60000),
            labelA: a.username!,
            labelB: b.username!,
            demo: true,
            hideUsd: false,
            result: "Draw",
            metrics: [a, b].map((u) => ({
              stack: Number(u.cachedBalanceUsdt),
              top: 10,
              trades: 14,
              accuracy: 50,
              exSol: 0,
            })),
          },
        },
      },
    });
  }
  const prior = await db.squadWar.findFirst({
    where: {
      squadAId: teams[0].id,
      squadBId: teams[1].id,
      status: "LOBBY",
      practice: true,
    },
  });
  const w =
    prior ??
    (await db.squadWar.create({
      data: {
        squadAId: teams[0].id,
        squadBId: teams[1].id,
        practice: true,
        createdByUserId: teams[0].createdByUserId,
        slug: "practice-" + crypto.randomUUID(),
        eventsLogJson: ["LOCAL PRACTICE"],
      },
    }));
  return w;
}
if (process.argv[1].endsWith("/practice.ts"))
  practice()
    .then((w) => console.log("/squads/war/" + w.slug))
    .finally(() => db.$disconnect());
