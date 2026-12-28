-- Match-day console Phase 2: auto-assign switch per tournament and a saved queue order.
ALTER TABLE "Tournament" ADD COLUMN "autoAssign" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Match" ADD COLUMN "queueOrder" INTEGER;
