/* eslint-disable no-console */
// Fills map coordinates for clubs that do not have them yet, using OpenStreetMap place search.
// Safe to run again: clubs that already have coordinates are skipped.
// Usage: npm run db:geocode-clubs
import { prisma } from "../src/lib/db";
import { geocodeAddress } from "../src/lib/geocode";

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const clubs = await prisma.club.findMany({
    where: { OR: [{ latitude: null }, { longitude: null }] },
    select: { id: true, name: true, address: true, city: true, state: true, zip: true },
    orderBy: { createdAt: "asc" },
  });
  if (clubs.length === 0) {
    console.log("Every club already has map coordinates.");
    return;
  }
  console.log(`Looking up ${clubs.length} club address(es)...`);
  let done = 0;
  let failed = 0;
  for (const club of clubs) {
    const coords = await geocodeAddress({ address: club.address, city: club.city, state: club.state, zip: club.zip });
    if (coords) {
      await prisma.club.update({ where: { id: club.id }, data: { latitude: coords.lat, longitude: coords.lng } });
      done += 1;
      console.log(`Saved: ${club.name} (${club.city}, ${club.state})`);
    } else {
      failed += 1;
      console.log(`No match: ${club.name} (${club.city}, ${club.state})`);
    }
    // OpenStreetMap's public place search allows about one request per second.
    await wait(1100);
  }
  console.log(`Done. Saved ${done}, no match ${failed}.`);
}

main()
  .catch((error) => {
    console.error("Could not fill club coordinates.");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
