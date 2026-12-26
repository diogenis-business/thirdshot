-- Club About page: opening hours, parking notes, directions and a photo gallery.
-- All columns are optional, so existing clubs keep working with empty values.

ALTER TABLE "Club" ADD COLUMN "hours" TEXT;
ALTER TABLE "Club" ADD COLUMN "parkingInfo" TEXT;
ALTER TABLE "Club" ADD COLUMN "directionsInfo" TEXT;
ALTER TABLE "Club" ADD COLUMN "photos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
