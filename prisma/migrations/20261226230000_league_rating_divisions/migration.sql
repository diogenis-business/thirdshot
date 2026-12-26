-- Optional team average rating range for league divisions.
ALTER TABLE "LeagueDivision" ADD COLUMN "ratingMin" DOUBLE PRECISION,
ADD COLUMN "ratingMax" DOUBLE PRECISION;
