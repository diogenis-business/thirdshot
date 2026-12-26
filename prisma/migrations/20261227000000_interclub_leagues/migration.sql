-- Inter-club leagues: home club on teams, substitutes from other clubs, and a league commissioner.
ALTER TABLE "Team" ADD COLUMN "clubId" TEXT;
ALTER TABLE "TeamMember" ADD COLUMN "clubId" TEXT;
ALTER TABLE "League" ADD COLUMN "commissionerId" TEXT;

CREATE INDEX "Team_clubId_idx" ON "Team"("clubId");
CREATE INDEX "TeamMember_clubId_idx" ON "TeamMember"("clubId");
CREATE INDEX "League_commissionerId_idx" ON "League"("commissionerId");

ALTER TABLE "Team" ADD CONSTRAINT "Team_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "League" ADD CONSTRAINT "League_commissionerId_fkey" FOREIGN KEY ("commissionerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
