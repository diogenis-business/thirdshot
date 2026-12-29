-- DUPR+ members only events: organizers can require PREMIUM_L1 for registration and team entry.
ALTER TABLE "Tournament" ADD COLUMN "duprPremiumOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "League" ADD COLUMN "duprPremiumOnly" BOOLEAN NOT NULL DEFAULT false;
