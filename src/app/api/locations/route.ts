import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { searchPlaces } from "@/lib/geocode";
import { distanceMiles, NEAR_RADIUS_MILES, nearbyPlaces, parseNear } from "@/lib/location-search";

export const dynamic = "force-dynamic";

export type LocationSuggestion = {
  kind: "club" | "city" | "place";
  label: string;
  sublabel: string;
  value: string;
  distanceMiles?: number;
  latitude?: number;
  longitude?: number;
};

type CityRow = {
  label: string;
  sublabel: string;
  value: string;
  count: number;
  latitude: number | null;
  longitude: number | null;
};

/**
 * Suggestions for the location picker: clubs and cities that already have a published club.
 * With `near=lat,lng`, only places within 50 miles come back, nearest first, with a distance.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = (params.get("q") || "").trim().toLowerCase();
  const origin = parseNear(params.get("near"));

  const clubs = await prisma.club.findMany({
    where: { isPublished: true },
    select: { name: true, city: true, state: true, latitude: true, longitude: true },
  });

  const cityMap = new Map<string, CityRow>();
  for (const club of clubs) {
    const state = club.state.toUpperCase();
    const key = `${club.city.toLowerCase()}|${state}`;
    const existing = cityMap.get(key);
    if (existing) {
      existing.count += 1;
      if (existing.latitude == null && club.latitude != null && club.longitude != null) {
        existing.latitude = club.latitude;
        existing.longitude = club.longitude;
      }
    } else {
      const label = `${club.city}, ${state}`;
      cityMap.set(key, {
        label,
        sublabel: "",
        value: label,
        count: 1,
        latitude: club.latitude,
        longitude: club.longitude,
      });
    }
  }

  const matchesText = (text: string) => !q || text.toLowerCase().includes(q);

  let clubItems: LocationSuggestion[];
  let cityItems: LocationSuggestion[];

  if (origin) {
    clubItems = nearbyPlaces(
      clubs,
      origin,
      (club) => club,
    )
      .filter((club) => matchesText(`${club.name} ${club.city} ${club.state}`))
      .slice(0, 8)
      .map((club) => ({
        kind: "club" as const,
        label: club.name,
        sublabel: `${club.city}, ${club.state}`,
        value: club.name,
        distanceMiles: club.distanceMiles,
      }));

    cityItems = [...cityMap.values()]
      .map((city) => {
        if (city.latitude == null || city.longitude == null) return null;
        const miles = distanceMiles(origin, { lat: city.latitude, lng: city.longitude });
        if (miles > NEAR_RADIUS_MILES || !matchesText(city.label)) return null;
        return { city, miles };
      })
      .filter((row): row is { city: CityRow; miles: number } => row !== null)
      .sort((a, b) => a.miles - b.miles)
      .slice(0, 8)
      .map(({ city, miles }) => ({
        kind: "city" as const,
        label: city.label,
        sublabel: "",
        value: city.value,
        distanceMiles: miles,
      }));
  } else {
    clubItems = clubs
      .filter((club) => matchesText(`${club.name} ${club.city} ${club.state}`))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 8)
      .map((club) => ({
        kind: "club" as const,
        label: club.name,
        sublabel: `${club.city}, ${club.state}`,
        value: club.name,
      }));

    cityItems = [...cityMap.values()]
      .filter((city) => matchesText(city.label))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 8)
      .map((city) => ({
        kind: "city" as const,
        label: city.label,
        sublabel: "",
        value: city.value,
      }));
  }

  // Typed places from OpenStreetMap: cities, towns and landmarks in the United States.
  // Places that are already listed under Cities are left out.
  let placeItems: LocationSuggestion[] = [];
  if (q.length >= 2) {
    const cityNames = new Set([...cityMap.values()].map((city) => city.label.split(",")[0].trim().toLowerCase()));
    placeItems = (await searchPlaces(q, 8))
      .filter((place) => !cityNames.has((place.label.split(",")[0] ?? "").trim().toLowerCase()))
      .slice(0, 5)
      .map((place) => ({
        kind: "place" as const,
        label: place.label,
        sublabel: "",
        value: place.label,
        latitude: place.latitude,
        longitude: place.longitude,
      }));
  }

  return NextResponse.json({ clubs: clubItems, cities: cityItems, places: placeItems });
}
