ALTER TABLE "LiveRoom" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'SOL' CHECK ("currency" IN ('SOL','USD'));

CREATE TABLE "PortfolioAddress" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "chain" TEXT NOT NULL CHECK ("chain" IN ('BTC','SOL','ETH')),
  "address" TEXT NOT NULL,
  "verified" BOOLEAN NOT NULL DEFAULT false CHECK (NOT "verified" OR "chain" = 'BTC'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "PortfolioAddress_userId_chain_address_key" ON "PortfolioAddress"("userId","chain","address");
CREATE UNIQUE INDEX "PortfolioAddress_verified_owner" ON "PortfolioAddress"("chain","address") WHERE "verified";
