CREATE TABLE "DevnetGrant" (
    "signature" TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "mint" TEXT NOT NULL,
    "lastValidBlockHeight" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'pending'
        CHECK ("status" IN ('pending', 'confirmed', 'failed'))
);
CREATE INDEX "DevnetGrant_mint_userId_createdAt_idx" ON "DevnetGrant" ("mint", "userId", "createdAt");
CREATE INDEX "DevnetGrant_mint_wallet_createdAt_idx" ON "DevnetGrant" ("mint", "wallet", "createdAt");
