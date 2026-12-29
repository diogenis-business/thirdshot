-- Organizer dashboards: player feedback on completed tournaments and public event page views.

CREATE TABLE "EventFeedback" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventFeedback_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EventView" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "visitorKey" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventView_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EventFeedback_tournamentId_userId_key" ON "EventFeedback"("tournamentId", "userId");
CREATE INDEX "EventFeedback_userId_idx" ON "EventFeedback"("userId");
CREATE UNIQUE INDEX "EventView_targetType_targetId_visitorKey_day_key" ON "EventView"("targetType", "targetId", "visitorKey", "day");
CREATE INDEX "EventView_clubId_day_idx" ON "EventView"("clubId", "day");
CREATE INDEX "EventView_targetType_targetId_day_idx" ON "EventView"("targetType", "targetId", "day");

ALTER TABLE "EventFeedback" ADD CONSTRAINT "EventFeedback_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventFeedback" ADD CONSTRAINT "EventFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
