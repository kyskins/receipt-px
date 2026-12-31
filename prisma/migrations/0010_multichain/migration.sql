BEGIN;
-- CreateEnum
CREATE TYPE "ChainFamily" AS ENUM ('SOLANA', 'EVM', 'TON', 'TRON', 'BITCOIN', 'SUI');

-- CreateEnum
CREATE TYPE "AssetStandard" AS ENUM ('NATIVE', 'SPL', 'TOKEN_2022', 'ERC20', 'JETTON', 'TRC20', 'BTC_UTXO', 'DEFI_POSITION');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "cachedBreakdown" JSONB,
ADD COLUMN     "primarySolanaWallet" TEXT;

-- AlterTable
ALTER TABLE "WalletNonce" ADD COLUMN     "addressCanonical" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "chainFamily" "ChainFamily" NOT NULL DEFAULT 'SOLANA',
ADD COLUMN     "intent" TEXT NOT NULL DEFAULT 'LOGIN',
ADD COLUMN     "network" TEXT;

-- AlterTable
ALTER TABLE "TokenModeration" ADD COLUMN     "chainId" TEXT NOT NULL DEFAULT 'solana',
ADD COLUMN     "contractOrMint" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "LinkedWallet" ADD COLUMN     "addressCanonical" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "chainFamily" "ChainFamily" NOT NULL DEFAULT 'SOLANA',
ADD COLUMN     "displayAddress" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "enabledNetworks" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "loginEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "providerName" TEXT;

-- AlterTable
ALTER TABLE "BlockedWallet" ADD COLUMN     "addressCanonical" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "chainFamily" "ChainFamily" NOT NULL DEFAULT 'SOLANA';

-- AlterTable
ALTER TABLE "WalletValuationCache" ADD COLUMN     "hasPartialData" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "partialErrorsJson" JSONB,
ADD COLUMN     "verifiedByChainJson" JSONB;

-- CreateTable
CREATE TABLE "ChainConfig" (
    "stakeMinLiquidityUsd" DECIMAL(18,2) NOT NULL DEFAULT 50000,
    "id" TEXT NOT NULL,
    "chainFamily" "ChainFamily" NOT NULL,
    "name" TEXT NOT NULL,
    "nativeSymbol" TEXT NOT NULL,
    "chainIdNumeric" INTEGER,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "isTestnet" BOOLEAN NOT NULL DEFAULT false,
    "supportsAuth" BOOLEAN NOT NULL DEFAULT true,
    "supportsValuation" BOOLEAN NOT NULL DEFAULT true,
    "supportsEscrow" BOOLEAN NOT NULL DEFAULT false,
    "minPoolLiquidityUsd" DECIMAL(18,2) NOT NULL DEFAULT 25000,
    "cacheTtlSec" INTEGER NOT NULL DEFAULT 300,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChainConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CanonicalStablecoin" (
    "id" TEXT NOT NULL,
    "chainId" TEXT NOT NULL,
    "contractOrMint" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL,
    "isVerified" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CanonicalStablecoin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletAssetSnapshot" (
    "id" TEXT NOT NULL,
    "valuationCacheId" TEXT NOT NULL,
    "chainId" TEXT NOT NULL,
    "assetStandard" "AssetStandard" NOT NULL,
    "contractOrMint" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL,
    "balanceRaw" TEXT NOT NULL,
    "priceUsd" DECIMAL(24,10) NOT NULL,
    "usdtValue" DECIMAL(18,2) NOT NULL,
    "liquidityUsd" DECIMAL(18,2),
    "isVerifiedCounted" BOOLEAN NOT NULL DEFAULT false,
    "excludeReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletAssetSnapshot_pkey" PRIMARY KEY ("id")
);

-- Preserve old ownership proofs without silently granting sign-in permissions.
UPDATE "LinkedWallet" SET "addressCanonical"="walletAddress","displayAddress"="walletAddress","enabledNetworks"=ARRAY['solana'];
UPDATE "BlockedWallet" SET "addressCanonical"="walletAddress";
UPDATE "WalletNonce" SET "addressCanonical"="walletAddress","intent"="purpose";
UPDATE "TokenModeration" SET "contractOrMint"="mintAddress";
UPDATE "User" SET "primarySolanaWallet"="walletAddress","cachedBalanceAt"=NULL,"cachedBalanceUsdt"=NULL;
INSERT INTO "LinkedWallet" ("id","userId","walletAddress","addressCanonical","displayAddress","chain","chainFamily","enabledNetworks","verifiedAt","loginEnabled","walletProvider")
SELECT 'legacy-eth-'||"address","userId","address","address","address",'EVM','EVM',ARRAY['ethereum','arbitrum','base','optimism','polygon','bsc','avalanche'],"verifiedAt",false,'OTHER' FROM "EthereumWallet";
INSERT INTO "LinkedWallet" ("id","userId","walletAddress","addressCanonical","displayAddress","chain","chainFamily","enabledNetworks","verifiedAt","loginEnabled","walletProvider")
SELECT 'legacy-btc-'||"id","userId","address","address","address",'BITCOIN','BITCOIN',ARRAY['bitcoin'],"createdAt",false,'OTHER' FROM "PortfolioAddress" WHERE "verified" AND "chain"='BTC';

-- Older seeds and Solana-only writers keep working.
CREATE FUNCTION px_sync_address() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW."addressCanonical" := NEW."walletAddress";
 IF TG_TABLE_NAME='LinkedWallet' THEN
   IF NEW."displayAddress"='' THEN NEW."displayAddress":=NEW."walletAddress"; END IF;
   IF NEW."chainFamily"='SOLANA' THEN NEW."enabledNetworks":=ARRAY['solana']; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER px_link BEFORE INSERT OR UPDATE ON "LinkedWallet" FOR EACH ROW EXECUTE FUNCTION px_sync_address();
CREATE TRIGGER px_block BEFORE INSERT OR UPDATE ON "BlockedWallet" FOR EACH ROW EXECUTE FUNCTION px_sync_address();
CREATE FUNCTION px_sync_mint() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."chainId"='solana' THEN NEW."contractOrMint":=NEW."mintAddress"; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER px_mint BEFORE INSERT OR UPDATE ON "TokenModeration" FOR EACH ROW EXECUTE FUNCTION px_sync_mint();

-- CreateIndex
CREATE UNIQUE INDEX "ChainConfig_chainFamily_chainIdNumeric_key" ON "ChainConfig"("chainFamily", "chainIdNumeric");

-- CreateIndex
CREATE UNIQUE INDEX "CanonicalStablecoin_chainId_contractOrMint_key" ON "CanonicalStablecoin"("chainId", "contractOrMint");

-- CreateIndex
CREATE INDEX "WalletAssetSnapshot_valuationCacheId_isVerifiedCounted_idx" ON "WalletAssetSnapshot"("valuationCacheId", "isVerifiedCounted");

-- CreateIndex
CREATE INDEX "WalletAssetSnapshot_chainId_contractOrMint_idx" ON "WalletAssetSnapshot"("chainId", "contractOrMint");

-- CreateIndex
CREATE UNIQUE INDEX "TokenModeration_chainId_contractOrMint_key" ON "TokenModeration"("chainId", "contractOrMint");

-- CreateIndex
CREATE UNIQUE INDEX "LinkedWallet_chainFamily_addressCanonical_key" ON "LinkedWallet"("chainFamily", "addressCanonical");

-- CreateIndex
CREATE UNIQUE INDEX "BlockedWallet_chainFamily_addressCanonical_key" ON "BlockedWallet"("chainFamily", "addressCanonical");

-- AddForeignKey
ALTER TABLE "CanonicalStablecoin" ADD CONSTRAINT "CanonicalStablecoin_chainId_fkey" FOREIGN KEY ("chainId") REFERENCES "ChainConfig"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletAssetSnapshot" ADD CONSTRAINT "WalletAssetSnapshot_valuationCacheId_fkey" FOREIGN KEY ("valuationCacheId") REFERENCES "WalletValuationCache"("walletAddress") ON DELETE CASCADE ON UPDATE CASCADE;


COMMIT;
