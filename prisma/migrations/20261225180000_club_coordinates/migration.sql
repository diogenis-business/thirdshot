-- Map coordinates for clubs, filled from the club address through OpenStreetMap.
-- Used by the "near me" search.

ALTER TABLE "Club" ADD COLUMN "latitude" DOUBLE PRECISION;
ALTER TABLE "Club" ADD COLUMN "longitude" DOUBLE PRECISION;
