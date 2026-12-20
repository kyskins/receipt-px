ALTER TYPE "WalletProviderType" ADD VALUE IF NOT EXISTS 'METAMASK';
ALTER TYPE "WalletProviderType" ADD VALUE IF NOT EXISTS 'LEDGER';
CREATE TABLE "EthereumWallet" (
    "address" TEXT PRIMARY KEY CHECK ("address" ~ '^0x[0-9a-f]{40}$'),
    "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "EthereumWallet_userId_idx" ON "EthereumWallet"("userId");
