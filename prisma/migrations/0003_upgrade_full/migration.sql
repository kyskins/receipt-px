BEGIN;
-- CreateEnum
CREATE TYPE "UserTier" AS ENUM ('USER', 'PRO', 'VIP');

-- CreateEnum
CREATE TYPE "WalletProviderType" AS ENUM ('PHANTOM', 'SOLFLARE', 'BACKPACK', 'OTHER');

-- CreateEnum
CREATE TYPE "HandleEntityType" AS ENUM ('USER', 'SQUAD');

-- CreateEnum
CREATE TYPE "SquadJoinPolicy" AS ENUM ('OPEN', 'APPROVAL', 'INVITE_ONLY');

-- CreateEnum
CREATE TYPE "SquadMemberRole" AS ENUM ('LEADER', 'OFFICER', 'MEMBER');

-- CreateEnum
CREATE TYPE "JoinRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ContractMetric" AS ENUM ('VERIFIED_RECEIPTS', 'BATTLES_WON', 'RANK_5K_PULLS', 'GOAT_PULLS', 'WARS_WON');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "HallBoard" AS ENUM ('FAME', 'SHAME');

-- CreateEnum
CREATE TYPE "ReactionType" AS ENUM ('F', 'GG', 'HIM', 'COPING');

-- CreateEnum
CREATE TYPE "AchievementRarity" AS ENUM ('COMMON', 'RARE', 'EPIC', 'LEGENDARY');

-- CreateEnum
CREATE TYPE "WarStatus" AS ENUM ('LOBBY', 'READY_CHECK', 'BAN_PHASE', 'PICK_PHASE', 'LOCKED', 'LIVE', 'FINISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WarTimeframe" AS ENUM ('24H', '7D');

-- CreateEnum
CREATE TYPE "WarLane" AS ENUM ('MID', 'WHALE', 'DEGEN', 'SNIPER', 'SURVIVOR');

-- CreateEnum
CREATE TYPE "WarAutoClass" AS ENUM ('GOAT', 'WHALE', 'SNIPER', 'DEGEN', 'BROKE');

-- CreateEnum
CREATE TYPE "WebhookProvider" AS ENUM ('TELEGRAM', 'DISCORD');

-- AlterEnum
ALTER TYPE "Status" ADD VALUE 'SHADOWBANNED';

-- AlterEnum
ALTER TYPE "Asset" ADD VALUE 'SQUAD_XP';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "activeSquadId" TEXT,
ADD COLUMN     "avatarVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "bestWinStreak" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "bio" TEXT,
ADD COLUMN     "currentWinStreak" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "equippedFrameKey" TEXT,
ADD COLUMN     "lastSquadLeftAt" TIMESTAMP(3),
ADD COLUMN     "lastSquadPrintAt" TIMESTAMP(3),
ADD COLUMN     "pinnedAchievements" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "primaryWalletAddress" TEXT,
ADD COLUMN     "sfxEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sfxVolume" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
ADD COLUMN     "showWalletsPublic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "streakLabel" TEXT,
ADD COLUMN     "username" TEXT,
ADD COLUMN     "usernameChangedAt" TIMESTAMP(3),
ADD COLUMN     "usernameNormalized" TEXT,
ALTER COLUMN "tier" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "tier" TYPE "UserTier" USING (CASE WHEN "status"='VIP' THEN 'VIP' WHEN "tier">1 THEN 'PRO' ELSE 'USER' END)::"UserTier";
ALTER TABLE "User" ALTER COLUMN "tier" SET DEFAULT 'USER';

-- AlterTable
ALTER TABLE "WalletNonce" ADD COLUMN     "linkSessionId" TEXT,
ADD COLUMN     "linkUserId" TEXT,
ADD COLUMN     "purpose" TEXT NOT NULL DEFAULT 'LOGIN';

-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "signedWallet" TEXT,
ADD COLUMN     "viewAsId" TEXT;

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN     "analyzedWalletsJson" JSONB,
ADD COLUMN     "authorName" TEXT,
ADD COLUMN     "balanceUsdSnapshot" DECIMAL(18,2),
ADD COLUMN     "frameKey" TEXT,
ADD COLUMN     "isAggregated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isVerifiedOwner" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rankJson" JSONB,
ADD COLUMN     "rankTierKey" TEXT,
ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "streakLabelSnapshot" TEXT;

-- AlterTable
ALTER TABLE "LedgerEntry" ADD COLUMN     "squadId" TEXT;

-- AlterTable
ALTER TABLE "LiveRoom" ADD COLUMN     "hostWallet" TEXT,
ADD COLUMN     "rivalWallet" TEXT;

-- CreateTable
CREATE TABLE "LinkedWallet" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "label" TEXT,
    "walletProvider" "WalletProviderType" NOT NULL DEFAULT 'PHANTOM',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isVerified" BOOLEAN NOT NULL DEFAULT true,
    "verifiedAt" TIMESTAMP(3),
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkedWallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlockedWallet" (
    "id" TEXT NOT NULL,
    "walletAddress" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "blockedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlockedWallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsernameHistory" (
    "id" TEXT NOT NULL,
    "entityType" "HandleEntityType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "oldNormalized" TEXT NOT NULL,
    "releasedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsernameHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReservedUsername" (
    "word" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReservedUsername_pkey" PRIMARY KEY ("word")
);

-- CreateTable
CREATE TABLE "ReceiptRankTier" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "tagline" TEXT NOT NULL,
    "minUsd" DECIMAL(18,2) NOT NULL,
    "maxUsd" DECIMAL(18,2),
    "colorHex" TEXT NOT NULL,
    "isBossBanner" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceiptRankTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HallSubmission" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weekKey" TEXT NOT NULL,
    "board" "HallBoard" NOT NULL,
    "roiPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pnlUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isHidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HallSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptReaction" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "userId" TEXT,
    "voterHash" TEXT NOT NULL,
    "type" "ReactionType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReceiptReaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Achievement" (
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "rarity" "AchievementRarity" NOT NULL DEFAULT 'COMMON',
    "iconKey" TEXT NOT NULL,
    "xpReward" INTEGER NOT NULL DEFAULT 50,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Achievement_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "UserAchievement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "achievementKey" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserAchievement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Squad" (
    "disbandedAt" TIMESTAMP(3),
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "handleNormalized" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "tagNormalized" TEXT NOT NULL,
    "description" TEXT,
    "motd" TEXT,
    "emblemJson" JSONB NOT NULL,
    "joinPolicy" "SquadJoinPolicy" NOT NULL DEFAULT 'OPEN',
    "inviteCode" TEXT NOT NULL,
    "maxMembers" INTEGER NOT NULL DEFAULT 50,
    "totalXp" INTEGER NOT NULL DEFAULT 0,
    "level" INTEGER NOT NULL DEFAULT 1,
    "winsCount" INTEGER NOT NULL DEFAULT 0,
    "lossesCount" INTEGER NOT NULL DEFAULT 0,
    "countryCode" TEXT,
    "unlockedFrames" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isFrozen" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Squad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadMember" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "SquadMemberRole" NOT NULL DEFAULT 'MEMBER',
    "contributedXp" INTEGER NOT NULL DEFAULT 0,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquadMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadJoinRequest" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "message" TEXT,
    "status" "JoinRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "SquadJoinRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadActivityLog" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "type" TEXT NOT NULL,
    "payloadJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquadActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadContractTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "metric" "ContractMetric" NOT NULL,
    "targetCount" INTEGER NOT NULL,
    "xpReward" INTEGER NOT NULL,
    "rewardFrameKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquadContractTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadContract" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "weekKey" TEXT NOT NULL,
    "targetCount" INTEGER NOT NULL,
    "currentCount" INTEGER NOT NULL DEFAULT 0,
    "status" "ContractStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquadContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadContractContribution" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL DEFAULT 1,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquadContractContribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadWar" (
    "practice" BOOLEAN NOT NULL DEFAULT false,
    "roster" JSONB,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "frozenWeights" JSONB,
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "squadAId" TEXT NOT NULL,
    "squadBId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "status" "WarStatus" NOT NULL DEFAULT 'LOBBY',
    "timeframe" "WarTimeframe" NOT NULL DEFAULT '24H',
    "currentTurnSquadId" TEXT,
    "currentPhaseStep" INTEGER NOT NULL DEFAULT 0,
    "turnExpiresAt" TIMESTAMP(3),
    "readyA" BOOLEAN NOT NULL DEFAULT false,
    "readyB" BOOLEAN NOT NULL DEFAULT false,
    "banPlayerAId" TEXT,
    "banPlayerBId" TEXT,
    "scoreA" INTEGER NOT NULL DEFAULT 0,
    "scoreB" INTEGER NOT NULL DEFAULT 0,
    "totalDuelScoreA" DOUBLE PRECISION,
    "totalDuelScoreB" DOUBLE PRECISION,
    "winnerSquadId" TEXT,
    "eventsLogJson" JSONB,
    "startedAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquadWar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadWarSlot" (
    "id" TEXT NOT NULL,
    "warId" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "lane" "WarLane" NOT NULL,
    "userId" TEXT NOT NULL,
    "autoClass" "WarAutoClass" NOT NULL,
    "startSnapshotJson" JSONB,
    "endSnapshotJson" JSONB,
    "duelScore" DOUBLE PRECISION,
    "isWinner" BOOLEAN,
    "giantSlayerBonus" BOOLEAN NOT NULL DEFAULT false,
    "pickedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquadWarSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SquadWebhook" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "provider" "WebhookProvider" NOT NULL,
    "label" TEXT NOT NULL,
    "targetEncrypted" TEXT NOT NULL,
    "targetMasked" TEXT NOT NULL,
    "eventsJson" JSONB NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastStatus" INTEGER,
    "lastError" TEXT,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SquadWebhook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookDeliveryLog" (
    "id" TEXT NOT NULL,
    "webhookId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "statusCode" INTEGER,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookDeliveryLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StreakPair" (
    "key" TEXT NOT NULL,
    "lastWin" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StreakPair_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "HookQueue" (
    "id" TEXT NOT NULL,
    "squadId" TEXT NOT NULL,
    "hookId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HookQueue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LinkedWallet_walletAddress_key" ON "LinkedWallet"("walletAddress");

-- CreateIndex
CREATE INDEX "LinkedWallet_userId_isPrimary_idx" ON "LinkedWallet"("userId", "isPrimary");

-- CreateIndex
CREATE UNIQUE INDEX "BlockedWallet_walletAddress_key" ON "BlockedWallet"("walletAddress");

-- CreateIndex
CREATE INDEX "UsernameHistory_entityType_oldNormalized_releasedAt_idx" ON "UsernameHistory"("entityType", "oldNormalized", "releasedAt");

-- CreateIndex
CREATE INDEX "UsernameHistory_entityType_entityId_idx" ON "UsernameHistory"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptRankTier_key_key" ON "ReceiptRankTier"("key");

-- CreateIndex
CREATE UNIQUE INDEX "HallSubmission_receiptId_key" ON "HallSubmission"("receiptId");

-- CreateIndex
CREATE INDEX "HallSubmission_weekKey_board_isHidden_idx" ON "HallSubmission"("weekKey", "board", "isHidden");

-- CreateIndex
CREATE INDEX "ReceiptReaction_receiptId_type_idx" ON "ReceiptReaction"("receiptId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "ReceiptReaction_receiptId_voterHash_key" ON "ReceiptReaction"("receiptId", "voterHash");

-- CreateIndex
CREATE INDEX "UserAchievement_userId_idx" ON "UserAchievement"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserAchievement_userId_achievementKey_key" ON "UserAchievement"("userId", "achievementKey");

-- CreateIndex
CREATE UNIQUE INDEX "Squad_handleNormalized_key" ON "Squad"("handleNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "Squad_tagNormalized_key" ON "Squad"("tagNormalized");

-- CreateIndex
CREATE UNIQUE INDEX "Squad_inviteCode_key" ON "Squad"("inviteCode");

-- CreateIndex
CREATE INDEX "Squad_totalXp_idx" ON "Squad"("totalXp");

-- CreateIndex
CREATE INDEX "Squad_countryCode_idx" ON "Squad"("countryCode");

-- CreateIndex
CREATE UNIQUE INDEX "SquadMember_userId_key" ON "SquadMember"("userId");

-- CreateIndex
CREATE INDEX "SquadMember_squadId_role_idx" ON "SquadMember"("squadId", "role");

-- CreateIndex
CREATE INDEX "SquadJoinRequest_squadId_status_idx" ON "SquadJoinRequest"("squadId", "status");

-- CreateIndex
CREATE INDEX "SquadActivityLog_squadId_createdAt_idx" ON "SquadActivityLog"("squadId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SquadContractTemplate_key_key" ON "SquadContractTemplate"("key");

-- CreateIndex
CREATE INDEX "SquadContract_squadId_weekKey_status_idx" ON "SquadContract"("squadId", "weekKey", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SquadContract_squadId_templateId_weekKey_key" ON "SquadContract"("squadId", "templateId", "weekKey");

-- CreateIndex
CREATE UNIQUE INDEX "SquadContractContribution_contractId_sourceType_sourceId_key" ON "SquadContractContribution"("contractId", "sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "SquadWar_slug_key" ON "SquadWar"("slug");

-- CreateIndex
CREATE INDEX "SquadWar_status_endsAt_idx" ON "SquadWar"("status", "endsAt");

-- CreateIndex
CREATE INDEX "SquadWar_squadAId_idx" ON "SquadWar"("squadAId");

-- CreateIndex
CREATE INDEX "SquadWar_squadBId_idx" ON "SquadWar"("squadBId");

-- CreateIndex
CREATE UNIQUE INDEX "SquadWarSlot_warId_squadId_lane_key" ON "SquadWarSlot"("warId", "squadId", "lane");

-- CreateIndex
CREATE UNIQUE INDEX "SquadWarSlot_warId_userId_key" ON "SquadWarSlot"("warId", "userId");

-- CreateIndex
CREATE INDEX "SquadWebhook_squadId_isEnabled_idx" ON "SquadWebhook"("squadId", "isEnabled");

-- CreateIndex
CREATE INDEX "WebhookDeliveryLog_webhookId_createdAt_idx" ON "WebhookDeliveryLog"("webhookId", "createdAt");

-- CreateIndex
CREATE INDEX "HookQueue_createdAt_idx" ON "HookQueue"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_primaryWalletAddress_key" ON "User"("primaryWalletAddress");

-- CreateIndex
CREATE UNIQUE INDEX "User_usernameNormalized_key" ON "User"("usernameNormalized");

-- CreateIndex
CREATE INDEX "User_activeSquadId_idx" ON "User"("activeSquadId");

-- CreateIndex
CREATE INDEX "User_currentWinStreak_idx" ON "User"("currentWinStreak");

-- CreateIndex
CREATE INDEX "LedgerEntry_squadId_createdAt_idx" ON "LedgerEntry"("squadId", "createdAt");

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkedWallet" ADD CONSTRAINT "LinkedWallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockedWallet" ADD CONSTRAINT "BlockedWallet_blockedById_fkey" FOREIGN KEY ("blockedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HallSubmission" ADD CONSTRAINT "HallSubmission_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HallSubmission" ADD CONSTRAINT "HallSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptReaction" ADD CONSTRAINT "ReceiptReaction_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReceiptReaction" ADD CONSTRAINT "ReceiptReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAchievement" ADD CONSTRAINT "UserAchievement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserAchievement" ADD CONSTRAINT "UserAchievement_achievementKey_fkey" FOREIGN KEY ("achievementKey") REFERENCES "Achievement"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Squad" ADD CONSTRAINT "Squad_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadMember" ADD CONSTRAINT "SquadMember_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadMember" ADD CONSTRAINT "SquadMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadJoinRequest" ADD CONSTRAINT "SquadJoinRequest_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadJoinRequest" ADD CONSTRAINT "SquadJoinRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadJoinRequest" ADD CONSTRAINT "SquadJoinRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadActivityLog" ADD CONSTRAINT "SquadActivityLog_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadActivityLog" ADD CONSTRAINT "SquadActivityLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadContract" ADD CONSTRAINT "SquadContract_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadContract" ADD CONSTRAINT "SquadContract_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "SquadContractTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadContractContribution" ADD CONSTRAINT "SquadContractContribution_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "SquadContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadContractContribution" ADD CONSTRAINT "SquadContractContribution_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWar" ADD CONSTRAINT "SquadWar_squadAId_fkey" FOREIGN KEY ("squadAId") REFERENCES "Squad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWar" ADD CONSTRAINT "SquadWar_squadBId_fkey" FOREIGN KEY ("squadBId") REFERENCES "Squad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWar" ADD CONSTRAINT "SquadWar_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWar" ADD CONSTRAINT "SquadWar_currentTurnSquadId_fkey" FOREIGN KEY ("currentTurnSquadId") REFERENCES "Squad"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWar" ADD CONSTRAINT "SquadWar_winnerSquadId_fkey" FOREIGN KEY ("winnerSquadId") REFERENCES "Squad"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWar" ADD CONSTRAINT "SquadWar_banPlayerAId_fkey" FOREIGN KEY ("banPlayerAId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWar" ADD CONSTRAINT "SquadWar_banPlayerBId_fkey" FOREIGN KEY ("banPlayerBId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWarSlot" ADD CONSTRAINT "SquadWarSlot_warId_fkey" FOREIGN KEY ("warId") REFERENCES "SquadWar"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWarSlot" ADD CONSTRAINT "SquadWarSlot_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWarSlot" ADD CONSTRAINT "SquadWarSlot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SquadWebhook" ADD CONSTRAINT "SquadWebhook_squadId_fkey" FOREIGN KEY ("squadId") REFERENCES "Squad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookDeliveryLog" ADD CONSTRAINT "WebhookDeliveryLog_webhookId_fkey" FOREIGN KEY ("webhookId") REFERENCES "SquadWebhook"("id") ON DELETE CASCADE ON UPDATE CASCADE;


UPDATE "User" SET "primaryWalletAddress"="walletAddress";
INSERT INTO "LinkedWallet" ("id","userId","walletAddress","isPrimary","isVerified","verifiedAt","addedAt","lastUsedAt","walletProvider")
 SELECT 'v1_'||"id","id","walletAddress",TRUE,NOT "isDemo",CASE WHEN NOT "isDemo" THEN "createdAt" END,"createdAt","lastSeenAt",'OTHER' FROM "User";
UPDATE "Session" s SET "signedWallet"=u."walletAddress" FROM "User" u WHERE u.id=s."userId";
UPDATE "Receipt" r SET "isVerifiedOwner"=true FROM "User" u WHERE r."createdByUserId"=u.id AND r."walletAddress"=u."walletAddress" AND NOT r."simulated" AND NOT u."isDemo";
UPDATE "LiveRoom" r SET "hostWallet"=u."walletAddress" FROM "User" u WHERE u.id=r."hostId";
UPDATE "LiveRoom" r SET "rivalWallet"=u."walletAddress" FROM "User" u WHERE u.id=r."rivalId";
CREATE UNIQUE INDEX one_primary ON "LinkedWallet" ("userId") WHERE "isPrimary";
CREATE UNIQUE INDEX one_pending ON "SquadJoinRequest" ("squadId","userId") WHERE "status"='PENDING';
ALTER TABLE "User" ADD CONSTRAINT synced_primary CHECK ("walletAddress"="primaryWalletAddress");
ALTER TABLE "Squad" ADD CONSTRAINT squad_nonnegative CHECK ("totalXp">=0);
COMMIT;
