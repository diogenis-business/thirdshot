-- Match-day console: TV display key for the public read-only court board.
ALTER TABLE "Tournament" ADD COLUMN "tvKey" TEXT;
CREATE UNIQUE INDEX "Tournament_tvKey_key" ON "Tournament"("tvKey");
