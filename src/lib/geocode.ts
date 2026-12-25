import type { Coordinates } from "@/lib/location-search";

export type PlaceSuggestion = { label: string; latitude: number; longitude: number };

type NominatimRow = {
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    hamlet?: string;
    municipality?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country_code?: string;
  };
};

// OpenStreetMap's public place search allows about one request per second.
// Requests go out one at a time, and repeated searches come from a short cache.
const MIN_INTERVAL_MS = 1100;
const CACHE_MS = 10 * 60 * 1000;
let lastRequestAt = 0;
const placeCache = new Map<string, { at: number; places: PlaceSuggestion[] }>();

async function nominatim(params: Record<string, string>): Promise<NominatimRow[] | null> {
  const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRequestAt = Date.now();
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const response = await fetch(url, {
      headers: {
        // OpenStreetMap asks every app to name itself in the request.
        "User-Agent": "ThirdShot/1.0 (https://thirdshot.app)",
        "Accept-Language": "en-US",
      },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const rows = (await response.json()) as unknown;
    return Array.isArray(rows) ? (rows as NominatimRow[]) : null;
  } catch {
    return null;
  }
}

function readCoords(row: NominatimRow): Coordinates | null {
  const lat = Number(row.lat);
  const lng = Number(row.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Short place name like "Denver, Colorado" or "Denver, Iowa, 50622". */
function placeLabel(row: NominatimRow): string {
  const addr = row.address ?? {};
  const primary =
    row.name || addr.city || addr.town || addr.village || addr.hamlet || addr.municipality || addr.county || "";
  const parts = [primary, addr.state, addr.postcode].map((part) => (part ?? "").trim()).filter(Boolean);
  if (parts.length >= 2) return parts.join(", ");
  return (row.display_name ?? primary).split(",").slice(0, 3).join(", ") || primary;
}

/**
 * Look up a typed place (city, town or landmark) in the United States.
 * Returns an empty list when nothing matches or the lookup fails.
 */
export async function searchPlaces(query: string, limit = 5): Promise<PlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const key = `${q.toLowerCase()}|${limit}`;
  const cached = placeCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.places;
  const rows = await nominatim({
    q,
    format: "jsonv2",
    addressdetails: "1",
    limit: String(limit),
    countrycodes: "us",
  });
  const places: PlaceSuggestion[] = [];
  const seen = new Set<string>();
  for (const row of rows ?? []) {
    const coords = readCoords(row);
    const label = placeLabel(row);
    if (!coords || !label) continue;
    const dedupe = label.toLowerCase();
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    places.push({ label, latitude: coords.lat, longitude: coords.lng });
  }
  if (placeCache.size > 300) placeCache.clear();
  placeCache.set(key, { at: Date.now(), places });
  return places;
}

/**
 * Turn a club address into map coordinates using OpenStreetMap's place search (Nominatim).
 * Tries the full address first, then the city and state, so a club still gets an
 * approximate point when the street part is not found. Returns null when nothing matches.
 */
export async function geocodeAddress(parts: {
  address: string;
  city: string;
  state: string;
  zip: string;
}): Promise<Coordinates | null> {
  const clean = [parts.address, parts.city, parts.state, parts.zip].map((part) => part.trim());
  const [address, city, state, zip] = clean;
  const queries: string[] = [];
  const full = clean.filter(Boolean).join(", ");
  if (full) queries.push(full);
  const cityOnly = [city, state].filter(Boolean).join(", ");
  if (cityOnly && cityOnly !== full) queries.push(cityOnly);
  for (const query of queries) {
    if (query.length < 4) continue;
    const rows = await nominatim({ q: query, format: "jsonv2", limit: "1", countrycodes: "us" });
    const first = rows?.[0];
    if (!first) continue;
    const coords = readCoords(first);
    if (coords) return coords;
  }
  return null;
}
