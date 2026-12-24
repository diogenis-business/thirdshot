-- Registration pricing: dated price tiers, discount codes, fee pass-through, payment breakdown.
ALTER TABLE "Tournament" ADD COLUMN "passFees" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "League" ADD COLUMN "passFees" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Payment" ADD COLUMN "subtotalCents" INTEGER;
ALTER TABLE "Payment" ADD COLUMN "discountCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN "discountCode" TEXT;
ALTER TABLE "Payment" ADD COLUMN "discountCodeId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "processingFeeCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN "passFees" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "PriceTier" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT,
    "leagueId" TEXT,
    "label" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PriceTier_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PriceTier_tournamentId_idx" ON "PriceTier"("tournamentId");
CREATE INDEX "PriceTier_leagueId_idx" ON "PriceTier"("leagueId");
ALTER TABLE "PriceTier" ADD CONSTRAINT "PriceTier_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PriceTier" ADD CONSTRAINT "PriceTier_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DiscountCode" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT,
    "leagueId" TEXT,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PERCENT',
    "value" INTEGER NOT NULL,
    "maxUses" INTEGER,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DiscountCode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DiscountCode_tournamentId_code_key" ON "DiscountCode"("tournamentId", "code");
CREATE UNIQUE INDEX "DiscountCode_leagueId_code_key" ON "DiscountCode"("leagueId", "code");
CREATE INDEX "DiscountCode_tournamentId_idx" ON "DiscountCode"("tournamentId");
CREATE INDEX "DiscountCode_leagueId_idx" ON "DiscountCode"("leagueId");
ALTER TABLE "DiscountCode" ADD CONSTRAINT "DiscountCode_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiscountCode" ADD CONSTRAINT "DiscountCode_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_discountCodeId_fkey" FOREIGN KEY ("discountCodeId") REFERENCES "DiscountCode"("id") ON DELETE SET NULL ON UPDATE CASCADE;
