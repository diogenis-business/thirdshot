-- DUPR integration: player account connections, match submissions, event switches and partner settings.

ALTER TABLE "Tournament" ADD COLUMN "duprSubmit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "duprMatchType" TEXT NOT NULL DEFAULT 'SIDEOUT';

ALTER TABLE "League" ADD COLUMN "duprSubmit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "duprMatchType" TEXT NOT NULL DEFAULT 'SIDEOUT';

CREATE TABLE "DuprConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "duprId" TEXT NOT NULL,
    "duprName" TEXT,
    "accessTokenEnc" TEXT NOT NULL,
    "refreshTokenEnc" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "doublesRating" DOUBLE PRECISION,
    "singlesRating" DOUBLE PRECISION,
    "doublesReliability" DOUBLE PRECISION,
    "singlesReliability" DOUBLE PRECISION,
    "entitlementsJson" TEXT,
    "entitlementsFetchedAt" TIMESTAMP(3),
    "webhookSubscribed" BOOLEAN NOT NULL DEFAULT false,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSyncedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DuprConnection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DuprMatchSubmission" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "matchCode" TEXT,
    "hashedMatchCode" TEXT,
    "lastError" TEXT,
    "requestJson" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DuprMatchSubmission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DuprSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DuprSetting_pkey" PRIMARY KEY ("key")
);

CREATE UNIQUE INDEX "DuprConnection_userId_key" ON "DuprConnection"("userId");
CREATE INDEX "DuprConnection_duprId_idx" ON "DuprConnection"("duprId");
CREATE UNIQUE INDEX "DuprMatchSubmission_matchId_key" ON "DuprMatchSubmission"("matchId");
CREATE UNIQUE INDEX "DuprMatchSubmission_identifier_key" ON "DuprMatchSubmission"("identifier");
CREATE INDEX "DuprMatchSubmission_status_idx" ON "DuprMatchSubmission"("status");

ALTER TABLE "DuprConnection" ADD CONSTRAINT "DuprConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DuprMatchSubmission" ADD CONSTRAINT "DuprMatchSubmission_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;
