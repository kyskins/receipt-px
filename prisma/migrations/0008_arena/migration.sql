-- CreateEnum
CREATE TYPE "StakeState" AS ENUM ('PENDING', 'OPEN', 'JOINING', 'FUNDED', 'DISPUTED', 'RESOLVED', 'CANCELLED', 'TIMEOUT_REFUNDED');

-- AlterEnum
ALTER TYPE "Asset" ADD VALUE 'SANDBOX';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "acceptChallenges" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "ageConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "cachedBalanceAt" TIMESTAMP(3),
ADD COLUMN     "cachedBalanceUsdt" DECIMAL(24,6),
ADD COLUMN     "excludeFromLeaderboard" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sandboxCredits" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "stakeLosses" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stakeNetProfitUsd" DECIMAL(24,6) NOT NULL DEFAULT 0,
ADD COLUMN     "stakeWins" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "sfxEnabled" SET DEFAULT false;

-- AlterTable
ALTER TABLE "LinkedWallet" ADD COLUMN     "chain" TEXT NOT NULL DEFAULT 'SOLANA';

-- CreateTable
CREATE TABLE "StakedMatch" (
    "id" TEXT NOT NULL,
    "matchCode" TEXT NOT NULL,
    "seedHex" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" "StakeState" NOT NULL DEFAULT 'PENDING',
    "creatorId" TEXT NOT NULL,
    "opponentId" TEXT,
    "expectedOpponent" TEXT,
    "creatorWallet" TEXT NOT NULL,
    "opponentWallet" TEXT,
    "stakeAmountRaw" TEXT NOT NULL,
    "mintDecimals" INTEGER NOT NULL DEFAULT 6,
    "mint" TEXT NOT NULL,
    "programId" TEXT,
    "escrowPda" TEXT,
    "vaultPda" TEXT,
    "treasury" TEXT,
    "resolverAuthority" TEXT,
    "feeBps" INTEGER NOT NULL,
    "bracketMinUsdt" DOUBLE PRECISION,
    "bracketMaxUsdt" DOUBLE PRECISION,
    "rulesJson" JSONB NOT NULL,
    "lockedValuationJson" JSONB,
    "finalJson" JSONB,
    "outcome" TEXT,
    "reason" TEXT,
    "creatorDepositTx" TEXT,
    "opponentDepositTx" TEXT,
    "claimCreatorTx" TEXT,
    "claimOpponentTx" TEXT,
    "claimFeeTx" TEXT,
    "timeoutRefundTx" TEXT,
    "claimCreatorRaw" TEXT NOT NULL DEFAULT '0',
    "claimOpponentRaw" TEXT NOT NULL DEFAULT '0',
    "claimFeeRaw" TEXT NOT NULL DEFAULT '0',
    "joinDeadline" TIMESTAMP(3) NOT NULL,
    "resolveDeadline" TIMESTAMP(3) NOT NULL,
    "fundedAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StakedMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EscrowEvent" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "txSignature" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EscrowEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BandBattle" (
    "slug" TEXT NOT NULL,
    "stakeId" TEXT,
    "roomCode" TEXT,
    "labelA" TEXT NOT NULL,
    "labelB" TEXT NOT NULL,
    "metrics" JSONB NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "result" TEXT,
    "hideUsd" BOOLEAN NOT NULL DEFAULT true,
    "demo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "BandBattle_pkey" PRIMARY KEY ("slug")
);

-- CreateTable
CREATE TABLE "BandEmote" (
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "BandEmote_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "BandReactionStat" (
    "slug" TEXT NOT NULL,
    "second" INTEGER NOT NULL,
    "side" TEXT NOT NULL,
    "emote" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "BandReactionStat_pkey" PRIMARY KEY ("slug","second","side","emote")
);

-- CreateTable
CREATE TABLE "BandChatMessage" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BandChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BandChatMute" (
    "userId" TEXT NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BandChatMute_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "BandPrediction" (
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "side" TEXT NOT NULL,

    CONSTRAINT "BandPrediction_pkey" PRIMARY KEY ("userId","slug")
);

-- CreateTable
CREATE TABLE "WalletValuationCache" (
    "walletAddress" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletValuationCache_pkey" PRIMARY KEY ("walletAddress")
);

-- CreateTable
CREATE TABLE "LeaderboardSnapshot" (
    "key" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaderboardSnapshot_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "UserFollow" (
    "followerId" TEXT NOT NULL,
    "followedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserFollow_pkey" PRIMARY KEY ("followerId","followedId")
);

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_matchCode_key" ON "StakedMatch"("matchCode");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_seedHex_key" ON "StakedMatch"("seedHex");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_escrowPda_key" ON "StakedMatch"("escrowPda");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_vaultPda_key" ON "StakedMatch"("vaultPda");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_creatorDepositTx_key" ON "StakedMatch"("creatorDepositTx");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_opponentDepositTx_key" ON "StakedMatch"("opponentDepositTx");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_claimCreatorTx_key" ON "StakedMatch"("claimCreatorTx");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_claimOpponentTx_key" ON "StakedMatch"("claimOpponentTx");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_claimFeeTx_key" ON "StakedMatch"("claimFeeTx");

-- CreateIndex
CREATE UNIQUE INDEX "StakedMatch_timeoutRefundTx_key" ON "StakedMatch"("timeoutRefundTx");

-- CreateIndex
CREATE INDEX "StakedMatch_status_endsAt_idx" ON "StakedMatch"("status", "endsAt");

-- CreateIndex
CREATE INDEX "StakedMatch_creatorId_idx" ON "StakedMatch"("creatorId");

-- CreateIndex
CREATE INDEX "StakedMatch_opponentId_idx" ON "StakedMatch"("opponentId");

-- CreateIndex
CREATE UNIQUE INDEX "EscrowEvent_txSignature_key" ON "EscrowEvent"("txSignature");

-- CreateIndex
CREATE UNIQUE INDEX "EscrowEvent_matchId_action_key" ON "EscrowEvent"("matchId", "action");

-- CreateIndex
CREATE UNIQUE INDEX "BandBattle_stakeId_key" ON "BandBattle"("stakeId");

-- CreateIndex
CREATE UNIQUE INDEX "BandBattle_roomCode_key" ON "BandBattle"("roomCode");

-- CreateIndex
CREATE INDEX "BandBattle_startsAt_idx" ON "BandBattle"("startsAt");

-- CreateIndex
CREATE INDEX "BandChatMessage_slug_createdAt_idx" ON "BandChatMessage"("slug", "createdAt");

-- CreateIndex
CREATE INDEX "WalletValuationCache_expiresAt_idx" ON "WalletValuationCache"("expiresAt");

-- AddForeignKey
ALTER TABLE "StakedMatch" ADD CONSTRAINT "StakedMatch_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StakedMatch" ADD CONSTRAINT "StakedMatch_opponentId_fkey" FOREIGN KEY ("opponentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscrowEvent" ADD CONSTRAINT "EscrowEvent_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "StakedMatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BandBattle" ADD CONSTRAINT "BandBattle_stakeId_fkey" FOREIGN KEY ("stakeId") REFERENCES "StakedMatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BandReactionStat" ADD CONSTRAINT "BandReactionStat_slug_fkey" FOREIGN KEY ("slug") REFERENCES "BandBattle"("slug") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BandChatMessage" ADD CONSTRAINT "BandChatMessage_slug_fkey" FOREIGN KEY ("slug") REFERENCES "BandBattle"("slug") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BandChatMessage" ADD CONSTRAINT "BandChatMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BandChatMute" ADD CONSTRAINT "BandChatMute_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BandPrediction" ADD CONSTRAINT "BandPrediction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BandPrediction" ADD CONSTRAINT "BandPrediction_slug_fkey" FOREIGN KEY ("slug") REFERENCES "BandBattle"("slug") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFollow" ADD CONSTRAINT "UserFollow_followerId_fkey" FOREIGN KEY ("followerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFollow" ADD CONSTRAINT "UserFollow_followedId_fkey" FOREIGN KEY ("followedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StakedMatch" ADD CONSTRAINT "stake_raw" CHECK ("mintDecimals"=6 AND "stakeAmountRaw" ~ '^[1-9][0-9]{0,18}$' AND "feeBps" BETWEEN 0 AND 1000 AND "creatorId" IS DISTINCT FROM "opponentId" AND "creatorWallet" IS DISTINCT FROM "opponentWallet" AND "joinDeadline"<"resolveDeadline");
ALTER TABLE "User" ADD CONSTRAINT "nonnegative_test_balance" CHECK ("sandboxCredits">=0);
ALTER TABLE "UserFollow" ADD CONSTRAINT "no_self_follow" CHECK ("followerId"<>"followedId");
