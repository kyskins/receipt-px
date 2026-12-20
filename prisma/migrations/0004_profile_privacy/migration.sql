-- Never publish a list of linked wallets. Existing accounts retain their previous
-- sound preference and can disable the aggregate independently of receipts.
ALTER TABLE "User" ADD COLUMN "showBalancePublic" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ALTER COLUMN "sfxEnabled" SET DEFAULT true;
UPDATE "User" SET "showWalletsPublic" = false WHERE "showWalletsPublic";
