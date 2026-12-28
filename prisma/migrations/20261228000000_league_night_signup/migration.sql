-- Season vs. night sign-up: single-night drop-in sign-ups, full-season savings and per-night substitutes.
ALTER TABLE "League" ADD COLUMN "nightSignupEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "League" ADD COLUMN "dropInFeeCents" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Payment" ADD COLUMN "leagueNightSignupId" TEXT;

CREATE TABLE "LeagueNightSignup" (
    "id" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "divisionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeagueNightSignup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeagueNightPick" (
    "id" TEXT NOT NULL,
    "signupId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeagueNightPick_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeagueSessionSub" (
    "id" TEXT NOT NULL,
    "leagueId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeagueSessionSub_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LeagueNightSignup_divisionId_userId_key" ON "LeagueNightSignup"("divisionId", "userId");
CREATE INDEX "LeagueNightSignup_leagueId_idx" ON "LeagueNightSignup"("leagueId");
CREATE INDEX "LeagueNightSignup_userId_idx" ON "LeagueNightSignup"("userId");

CREATE UNIQUE INDEX "LeagueNightPick_signupId_sessionId_key" ON "LeagueNightPick"("signupId", "sessionId");
CREATE INDEX "LeagueNightPick_sessionId_idx" ON "LeagueNightPick"("sessionId");

CREATE UNIQUE INDEX "LeagueSessionSub_sessionId_teamId_key" ON "LeagueSessionSub"("sessionId", "teamId");
CREATE INDEX "LeagueSessionSub_leagueId_idx" ON "LeagueSessionSub"("leagueId");
CREATE INDEX "LeagueSessionSub_userId_idx" ON "LeagueSessionSub"("userId");

CREATE UNIQUE INDEX "Payment_leagueNightSignupId_key" ON "Payment"("leagueNightSignupId");

ALTER TABLE "LeagueNightSignup" ADD CONSTRAINT "LeagueNightSignup_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeagueNightSignup" ADD CONSTRAINT "LeagueNightSignup_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "LeagueDivision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeagueNightSignup" ADD CONSTRAINT "LeagueNightSignup_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeagueNightPick" ADD CONSTRAINT "LeagueNightPick_signupId_fkey" FOREIGN KEY ("signupId") REFERENCES "LeagueNightSignup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeagueNightPick" ADD CONSTRAINT "LeagueNightPick_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "LeagueSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeagueSessionSub" ADD CONSTRAINT "LeagueSessionSub_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeagueSessionSub" ADD CONSTRAINT "LeagueSessionSub_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "LeagueSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeagueSessionSub" ADD CONSTRAINT "LeagueSessionSub_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeagueSessionSub" ADD CONSTRAINT "LeagueSessionSub_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_leagueNightSignupId_fkey" FOREIGN KEY ("leagueNightSignupId") REFERENCES "LeagueNightSignup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
