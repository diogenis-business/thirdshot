-- Match-day console: when a match went live, for the court timer.
ALTER TABLE "Match" ADD COLUMN "startedAt" TIMESTAMP(3);

-- Live matches from before this change start their timer from their last update.
UPDATE "Match" SET "startedAt" = "updatedAt" WHERE "status" = 'IN_PROGRESS';
