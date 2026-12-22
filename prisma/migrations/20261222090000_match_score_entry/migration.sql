-- Track who entered a final score: a player from their phone or an organizer.
ALTER TABLE "Match" ADD COLUMN "scoreSource" TEXT;
ALTER TABLE "Match" ADD COLUMN "scoreEnteredById" TEXT;
