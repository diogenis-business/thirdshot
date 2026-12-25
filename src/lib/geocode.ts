import type { Coordinates } from "@/lib/location-search";

async function lookup(query: string): Promise<Coordinates | null> {
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", query);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");
    url.searchParams.set("countrycodes", "us");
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
    const rows = (await response.json()) as Array<{ lat?: string; lon?: string }>;
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const lat = Number(rows[0].lat);
    const lng = Number(rows[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  } catch {
    return null;
  }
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
    const coords = await lookup(query);
    if (coords) return coords;
  }
  return null;
}
