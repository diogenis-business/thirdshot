import { describe, expect, it } from "vitest";
import { distanceMiles, formatDistance, NEAR_RADIUS_MILES, nearbyPlaces, parseNear } from "@/lib/location-search";

const denver = { lat: 39.7392, lng: -104.9903 };
const boulder = { lat: 40.015, lng: -105.2705 };
const brooklyn = { lat: 40.6782, lng: -73.9442 };

describe("parseNear", () => {
  it("reads a lat,lng pair from the URL", () => {
    expect(parseNear("39.74,-104.99")).toEqual({ lat: 39.74, lng: -104.99 });
    expect(parseNear("  40.68 , -73.94 ")).toEqual({ lat: 40.68, lng: -73.94 });
  });

  it("returns null for missing or bad values", () => {
    expect(parseNear("")).toBeNull();
    expect(parseNear(null)).toBeNull();
    expect(parseNear(undefined)).toBeNull();
    expect(parseNear("Denver")).toBeNull();
    expect(parseNear("39.74")).toBeNull();
    expect(parseNear("91,10")).toBeNull();
    expect(parseNear("10,181")).toBeNull();
    expect(parseNear("abc,def")).toBeNull();
  });
});

describe("distanceMiles", () => {
  it("is zero for the same point", () => {
    expect(distanceMiles(denver, denver)).toBe(0);
  });

  it("measures a short Colorado hop and a cross-country hop", () => {
    const toBoulder = distanceMiles(denver, boulder);
    expect(toBoulder).toBeGreaterThan(20);
    expect(toBoulder).toBeLessThan(30);

    const toBrooklyn = distanceMiles(denver, brooklyn);
    expect(toBrooklyn).toBeGreaterThan(1600);
    expect(toBrooklyn).toBeLessThan(1700);
  });

  it("gives the same distance in both directions", () => {
    expect(distanceMiles(denver, brooklyn)).toBeCloseTo(distanceMiles(brooklyn, denver), 6);
  });
});

describe("nearbyPlaces", () => {
  const events = [
    { id: "brooklyn", club: { latitude: brooklyn.lat, longitude: brooklyn.lng } },
    { id: "boulder", club: { latitude: boulder.lat, longitude: boulder.lng } },
    { id: "denver", club: { latitude: denver.lat, longitude: denver.lng } },
    { id: "unknown", club: { latitude: null, longitude: null } },
    { id: "no-club", club: null },
  ];

  it("keeps places within the radius and sorts them nearest first", () => {
    const found = nearbyPlaces(events, denver, (event) => event.club);
    expect(found.map((event) => event.id)).toEqual(["denver", "boulder"]);
    expect(found[0].distanceMiles).toBe(0);
    expect(found[1].distanceMiles).toBeGreaterThan(20);
    expect(found.every((event) => event.distanceMiles <= NEAR_RADIUS_MILES)).toBe(true);
  });

  it("leaves out places with no coordinates", () => {
    const found = nearbyPlaces(events, denver, (event) => event.club);
    expect(found.map((event) => event.id)).not.toContain("unknown");
    expect(found.map((event) => event.id)).not.toContain("no-club");
  });

  it("uses a 50 mile radius by default and accepts another radius", () => {
    expect(NEAR_RADIUS_MILES).toBe(50);
    expect(nearbyPlaces(events, denver, (event) => event.club)).toHaveLength(2);
    expect(nearbyPlaces(events, denver, (event) => event.club, 5).map((event) => event.id)).toEqual(["denver"]);
  });

  it("returns nothing when no place is close enough", () => {
    expect(nearbyPlaces(events, brooklyn, (event) => event.club, 10).map((event) => event.id)).toEqual(["brooklyn"]);
    expect(nearbyPlaces([events[1]], brooklyn, (event) => event.club)).toEqual([]);
  });

  it("does not change the input items", () => {
    const copy = [...events];
    nearbyPlaces(events, denver, (event) => event.club);
    expect(events).toEqual(copy);
    expect(events[0]).not.toHaveProperty("distanceMiles");
  });
});

describe("formatDistance", () => {
  it("shows short distances with one decimal and longer ones as whole miles", () => {
    expect(formatDistance(0)).toBe("Under 0.1 mi");
    expect(formatDistance(0.04)).toBe("Under 0.1 mi");
    expect(formatDistance(4.24)).toBe("4.2 mi");
    expect(formatDistance(9.96)).toBe("10.0 mi");
    expect(formatDistance(10)).toBe("10 mi");
    expect(formatDistance(42.6)).toBe("43 mi");
  });
});
