-- Team ties with several games: custom team tie and MiLP v4 preset.
ALTER TABLE "LeagueDivision" ADD COLUMN "tieFormat" TEXT NOT NULL DEFAULT 'STANDARD';
ALTER TABLE "LeagueDivision" ADD COLUMN "tieGames" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "TieGame" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "gameNumber" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'DOUBLES',
    "teamAPlayer1Id" TEXT,
    "teamAPlayer2Id" TEXT,
    "teamBPlayer1Id" TEXT,
    "teamBPlayer2Id" TEXT,
    "teamAScore" INTEGER,
    "teamBScore" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TieGame_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TieGame_matchId_gameNumber_key" ON "TieGame"("matchId", "gameNumber");
CREATE INDEX "TieGame_matchId_idx" ON "TieGame"("matchId");

ALTER TABLE "TieGame" ADD CONSTRAINT "TieGame_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;
