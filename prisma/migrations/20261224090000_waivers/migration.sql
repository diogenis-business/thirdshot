-- Club liability waivers: versioned text, player signatures, and a per-event switch.
ALTER TABLE "ClubEvent" ADD COLUMN "waiverRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tournament" ADD COLUMN "waiverRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "League" ADD COLUMN "waiverRequired" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "Waiver" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "currentVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Waiver_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Waiver_clubId_key" ON "Waiver"("clubId");
ALTER TABLE "Waiver" ADD CONSTRAINT "Waiver_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "WaiverVersion" (
    "id" TEXT NOT NULL,
    "waiverId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WaiverVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WaiverVersion_waiverId_version_key" ON "WaiverVersion"("waiverId", "version");
ALTER TABLE "WaiverVersion" ADD CONSTRAINT "WaiverVersion_waiverId_fkey" FOREIGN KEY ("waiverId") REFERENCES "Waiver"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "WaiverSignature" (
    "id" TEXT NOT NULL,
    "waiverId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "typedName" TEXT NOT NULL,
    "guardianName" TEXT,
    "guardianEmail" TEXT,
    "ipAddress" TEXT,
    "eventType" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WaiverSignature_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WaiverSignature_waiverId_version_userId_eventType_eventId_key" ON "WaiverSignature"("waiverId", "version", "userId", "eventType", "eventId");
CREATE INDEX "WaiverSignature_userId_eventType_eventId_idx" ON "WaiverSignature"("userId", "eventType", "eventId");
CREATE INDEX "WaiverSignature_eventType_eventId_idx" ON "WaiverSignature"("eventType", "eventId");
ALTER TABLE "WaiverSignature" ADD CONSTRAINT "WaiverSignature_waiverId_fkey" FOREIGN KEY ("waiverId") REFERENCES "Waiver"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WaiverSignature" ADD CONSTRAINT "WaiverSignature_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
