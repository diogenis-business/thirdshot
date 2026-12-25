import { describe, expect, it } from "vitest";
import {
  findLeaguesByLocation,
  findTournamentsByLocation,
  leagueLocationAll,
  leagueLocationAny,
  locationTerms,
  stateCodeForName,
  tournamentLocationAll,
  tournamentLocationAny,
} from "@/lib/location-search";

type Row = { city: string; state: string; venueName?: string | null; club?: { name: string } | null };

/** Small stand-in for Prisma that checks the clauses the helper builds. */
function matches(where: any, row: Row): boolean {
  if (where.AND) return where.AND.every((clause: any) => matches(clause, row));
  if (where.OR) return where.OR.some((clause: any) => matches(clause, row));
  if (where.state) {
    const value = (row.state ?? "").toLowerCase();
    return where.state.equals !== undefined
      ? value === where.state.equals.toLowerCase()
      : value.includes(where.state.contains.toLowerCase());
  }
  if (where.city) return (row.city ?? "").toLowerCase().includes(where.city.contains.toLowerCase());
  if (where.venueName) return (row.venueName ?? "").toLowerCase().includes(where.venueName.contains.toLowerCase());
  if (where.club) return (row.club?.name ?? "").toLowerCase().includes(where.club.name.contains.toLowerCase());
  return true;
}

describe("stateCodeForName", () => {
  it("finds the code for a full state name, in any capital letters", () => {
    expect(stateCodeForName("Colorado")).toBe("CO");
    expect(stateCodeForName("colorado")).toBe("CO");
    expect(stateCodeForName("  COLORADO  ")).toBe("CO");
  });

  it("handles two-word state names", () => {
    expect(stateCodeForName("New York")).toBe("NY");
    expect(stateCodeForName("new   york")).toBe("NY");
    expect(stateCodeForName("North Carolina")).toBe("NC");
  });

  it("returns null for text that is not a state name", () => {
    expect(stateCodeForName("CO")).toBeNull();
    expect(stateCodeForName("Denver")).toBeNull();
    expect(stateCodeForName("")).toBeNull();
  });
});

describe("locationTerms", () => {
  it("splits comma input into terms, like 'Denver, CO'", () => {
    expect(locationTerms("Denver, CO")).toEqual(["Denver", "CO"]);
    expect(locationTerms("Denver,CO")).toEqual(["Denver", "CO"]);
    expect(locationTerms("Denver CO")).toEqual(["Denver", "CO"]);
  });

  it("keeps extra words like 'Denver, CO, USA' or 'near Denver'", () => {
    expect(locationTerms("Denver, CO, USA")).toEqual(["Denver", "CO", "USA"]);
    expect(locationTerms("near Denver")).toEqual(["near", "Denver"]);
    expect(locationTerms("Summit Dink Club, Denver")).toEqual(["Summit", "Dink", "Club", "Denver"]);
  });

  it("turns full state names into their codes, including two-word names", () => {
    expect(locationTerms("Colorado")).toEqual(["CO"]);
    expect(locationTerms("colorado")).toEqual(["CO"]);
    expect(locationTerms("Denver, Colorado")).toEqual(["Denver", "CO"]);
    expect(locationTerms("New York")).toEqual(["NY"]);
    expect(locationTerms("Brooklyn, New York")).toEqual(["Brooklyn", "NY"]);
  });

  it("keeps short state codes as they are", () => {
    expect(locationTerms("CO")).toEqual(["CO"]);
    expect(locationTerms("NY")).toEqual(["NY"]);
    expect(locationTerms("Brooklyn, NY")).toEqual(["Brooklyn", "NY"]);
  });

  it("drops duplicates, empty parts and extra spaces", () => {
    expect(locationTerms("Denver,  denver , , CO")).toEqual(["Denver", "denver", "CO"]);
    expect(locationTerms("Denver, Colorado, CO")).toEqual(["Denver", "CO"]);
    expect(locationTerms("   ")).toEqual([]);
    expect(locationTerms("")).toEqual([]);
  });
});

describe("term clauses", () => {
  it("matches a 1-2 letter term against the state exactly", () => {
    const clause: any = tournamentLocationAll(["CO"]);
    expect(clause.AND[0]).toEqual({ state: { equals: "CO", mode: "insensitive" } });

    const denver: Row = { city: "Denver", state: "CO" };
    const texas: Row = { city: "Austin", state: "TX" };
    expect(matches(clause, denver)).toBe(true);
    expect(matches(clause, texas)).toBe(false);
  });

  it("does not treat part of a state code as a state match", () => {
    const clause: any = leagueLocationAll(["C"]);
    const denver: Row = { city: "Denver", state: "CO" };
    expect(matches(clause, denver)).toBe(false);
  });

  it("matches a longer term against city, state, venue or club name, in any capital letters", () => {
    const clause: any = tournamentLocationAll(["summit"]);
    expect(matches(clause, { city: "Denver", state: "CO", venueName: "Summit Dink Club" })).toBe(true);
    expect(matches(clause, { city: "Denver", state: "CO", club: { name: "Summit Dink Club" } })).toBe(true);
    expect(matches(clause, { city: "Brooklyn", state: "NY", venueName: "Pier 2" })).toBe(false);
  });
});

describe("strict and forgiving location filters", () => {
  const denver: Row = { city: "Denver", state: "CO", venueName: "Summit Dink Club", club: { name: "Summit Dink Club" } };
  const brooklyn: Row = { city: "Brooklyn", state: "NY", venueName: "Pier 2", club: { name: "Baseline Athletic Club" } };
  const scope = [denver, brooklyn];

  /** Fake database run that records each clause the real helper asks for. */
  const fakeRun = () => {
    const calls: (object | null)[] = [];
    const run = async (clause: any) => {
      calls.push(clause);
      const rows = clause ? scope.filter((row) => matches(clause, row)) : scope;
      return { total: rows.length, rows };
    };
    return { calls, run };
  };

  it("uses every term first (strict), in one pass", async () => {
    const { calls, run } = fakeRun();
    const result = await findTournamentsByLocation(locationTerms("Denver, CO"), run);
    expect(result.total).toBe(1);
    expect(result.rows).toEqual([denver]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ AND: tournamentLocationAll(["Denver", "CO"]).AND });
  });

  it("falls back to any term when no row matches every term, for 'Denver, CO, USA'", async () => {
    const { calls, run } = fakeRun();
    const terms = locationTerms("Denver, CO, USA");
    expect(terms).toEqual(["Denver", "CO", "USA"]);
    // Strict finds nothing because no row has "USA". The forgiving pass still finds Denver.
    const result = await findTournamentsByLocation(terms, run);
    expect(result.total).toBe(1);
    expect(result.rows).toEqual([denver]);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toHaveProperty("AND");
    expect(calls[1]).toHaveProperty("OR");
  });

  it("does the same for leagues, with 'near Denver' and 'Brooklyn, New York'", async () => {
    const near = fakeRun();
    const nearResult = await findLeaguesByLocation(locationTerms("near Denver"), near.run);
    expect(nearResult.rows).toEqual([denver]);
    expect(near.calls).toHaveLength(2);

    const brooklynRun = fakeRun();
    const brooklynResult = await findLeaguesByLocation(locationTerms("Brooklyn, New York"), brooklynRun.run);
    expect(brooklynResult.rows).toEqual([brooklyn]);
    expect(brooklynRun.calls).toHaveLength(1);
  });

  it("uses no location filter when there are no terms", async () => {
    const { calls, run } = fakeRun();
    const result = await findTournamentsByLocation(locationTerms("  "), run);
    expect(result.total).toBe(2);
    expect(calls).toEqual([null]);
  });

  it("does not run the forgiving pass for a single term that matches nothing", async () => {
    const { calls, run } = fakeRun();
    const result = await findLeaguesByLocation(locationTerms("Paris"), run);
    expect(result.total).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveProperty("AND");
  });

  it("builds strict as AND over all terms and forgiving as OR over all terms", () => {
    const terms = ["Denver", "CO", "USA"];
    expect(Object.keys(tournamentLocationAll(terms))).toEqual(["AND"]);
    expect(tournamentLocationAll(terms).AND).toHaveLength(3);
    expect(Object.keys(tournamentLocationAny(terms))).toEqual(["OR"]);
    expect(tournamentLocationAny(terms).OR).toHaveLength(3);
    expect(Object.keys(leagueLocationAll(terms))).toEqual(["AND"]);
    expect(Object.keys(leagueLocationAny(terms))).toEqual(["OR"]);
  });

  it("matches nothing for an unknown place, even in the forgiving pass", async () => {
    const { calls, run } = fakeRun();
    const result = await findLeaguesByLocation(locationTerms("Paris, France"), run);
    expect(result.total).toBe(0);
    expect(calls).toHaveLength(2);
  });
});
