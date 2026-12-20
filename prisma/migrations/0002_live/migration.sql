ALTER TABLE "Receipt" ADD COLUMN "simulated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Battle" ADD COLUMN "simulated" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Receipt" SET "simulated"=true WHERE "metricsJson"->>'source'='DEMO DATA';
UPDATE "Battle" SET "simulated"=true WHERE "startSnapshotA"->>'source'='DEMO DATA' OR "endSnapshotA"->>'source'='DEMO DATA' OR "creatorUserId" IN (SELECT id FROM "User" WHERE "isDemo");
UPDATE "Battle" SET "isFeatured"=false WHERE "simulated" AND "isFeatured";
CREATE TYPE "RoomState" AS ENUM ('WAITING','READY','COUNTDOWN','LIVE','FINISHED','CANCELLED','EXPIRED');
CREATE TABLE "LiveRoom" (
 "code" TEXT PRIMARY KEY, "state" "RoomState" NOT NULL DEFAULT 'WAITING',
 "hostId" TEXT NOT NULL REFERENCES "User"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
 "rivalId" TEXT REFERENCES "User"("id") ON UPDATE CASCADE ON DELETE SET NULL,
 "hostReady" BOOLEAN NOT NULL DEFAULT false, "rivalReady" BOOLEAN NOT NULL DEFAULT false,
 "startsAt" TIMESTAMP(3), "endsAt" TIMESTAMP(3), "expiresAt" TIMESTAMP(3) NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "nextRead" TIMESTAMP(3),
 "sample" JSONB, "revision" INTEGER NOT NULL DEFAULT 0,
 CONSTRAINT "distinct_participants" CHECK ("hostId"<>"rivalId")
);
CREATE INDEX "LiveRoom_hostId_createdAt_idx" ON "LiveRoom"("hostId","createdAt");
CREATE INDEX "LiveRoom_rivalId_createdAt_idx" ON "LiveRoom"("rivalId","createdAt");
CREATE INDEX "LiveRoom_state_nextRead_idx" ON "LiveRoom"("state","nextRead");
CREATE INDEX "LiveRoom_expiresAt_idx" ON "LiveRoom"("expiresAt");
