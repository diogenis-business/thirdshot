-- Prep Wizard Phase 2: nullable day start time, division start time and minutes per match.
ALTER TABLE "Tournament" ADD COLUMN "dayStart" TEXT;
ALTER TABLE "Division" ADD COLUMN "startTime" TEXT;
ALTER TABLE "Division" ADD COLUMN "matchMinutes" INTEGER;
