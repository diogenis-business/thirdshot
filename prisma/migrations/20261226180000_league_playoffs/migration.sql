-- League playoffs: a bracket can now belong to a league division instead of a tournament.
ALTER TABLE "Bracket" ALTER COLUMN "tournamentId" DROP NOT NULL;
ALTER TABLE "Bracket" ALTER COLUMN "divisionId" DROP NOT NULL;
ALTER TABLE "Bracket" ADD COLUMN "leagueId" TEXT;
ALTER TABLE "Bracket" ADD COLUMN "leagueDivisionId" TEXT;

-- Finals settings per league division.
ALTER TABLE "LeagueDivision" ADD COLUMN "finalsTeams" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "LeagueDivision" ADD COLUMN "bronzeMatch" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Bracket_leagueId_idx" ON "Bracket"("leagueId");
CREATE INDEX "Bracket_leagueDivisionId_idx" ON "Bracket"("leagueDivisionId");

ALTER TABLE "Bracket" ADD CONSTRAINT "Bracket_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Bracket" ADD CONSTRAINT "Bracket_leagueDivisionId_fkey" FOREIGN KEY ("leagueDivisionId") REFERENCES "LeagueDivision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
