/* eslint-disable no-console */
// Adds extra demo tournaments that cover every draw kind. Safe to run again:
// a tournament whose slug already exists is skipped.
//
//   npx tsx scripts/seed-demo-tournaments.ts            uses DATABASE_URL
//   npx tsx scripts/seed-demo-tournaments.ts --demo     uses DEMO_DATABASE_URL from .env.local
//
// Adds five events on the Baseline Athletic Club (Brooklyn):
//   1. Harbor Point Team Championship (completed): 20 teams, 4 pools of 5, top 4
//      from each pool, 16-team Round of 16, bronze match, combined final standings.
//   2. Prospect Park Open 2027 (live): Open division pool play + playoff (final and
//      bronze match scheduled) and Mixed division single elimination with bronze
//      (quarterfinals done, semifinals scheduled).
//   3. Kings County Classic 2026 (completed): single elimination with bronze, one
//      8-team draw and one 6-team draw with byes.
//   4. Greenpoint Invitational 2026 (completed): like Harbor Point, 20 teams, 4
//      pools of 5, top 4 from each pool, 16-team Round of 16, bronze match.
//   5. Bushwick Back-Draw Classic 2026 (completed): 8-team double elimination
//      with a bronze match.
import fs from "fs";

function demoDatabaseUrl() {
  if (!fs.existsSync(".env.local")) return null;
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = /^DEMO_DATABASE_URL=(.*)$/.exec(line);
    if (match) return match[1].replace(/^["']|["']$/g, "").trim();
  }
  return null;
}

let paymentSeq = 0;
function paymentRef() {
  paymentSeq += 1;
  return `TRN-EX-${Date.now().toString(36).toUpperCase()}-${paymentSeq}`;
}

const d = (value: string) => new Date(value);

async function main() {
  if (process.argv.includes("--demo")) {
    const url = demoDatabaseUrl();
    if (!url) throw new Error("DEMO_DATABASE_URL is not set in .env.local");
    process.env.DATABASE_URL = url;
  }
  const { prisma } = await import("../src/lib/db");
  const draws = await import("../src/lib/draws");
  const matches = await import("../src/lib/matches");

  const club = await prisma.club.findUniqueOrThrow({ where: { slug: "baseline-athletic" } });
  const director = await prisma.user.findUniqueOrThrow({ where: { email: "mara@thirdshot.app" } });
  const players = await prisma.user.findMany({
    where: { profile: { isNot: null }, role: { not: "PLATFORM_ADMIN" } },
    select: { id: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  if (players.length < 40) throw new Error(`Need at least 40 demo players, found ${players.length}. Run the main seed first.`);
  const courts = await prisma.court.findMany({ where: { clubId: club.id, status: "ACTIVE" }, orderBy: { name: "asc" } });
  if (courts.length === 0) throw new Error("The Baseline Athletic Club has no active courts.");

  /** Two players per team, taken in order from the demo players list. */
  function pairs(offset: number, count: number) {
    const list: Array<[{ id: string }, { id: string }]> = [];
    for (let i = 0; i < count; i++) {
      list.push([players[(offset + i * 2) % players.length], players[(offset + i * 2 + 1) % players.length]]);
    }
    return list;
  }

  async function addTeam(input: {
    tournamentId: string;
    tournamentName: string;
    divisionId: string;
    divisionName: string;
    seed: number;
    name: string | null;
    pair: [{ id: string }, { id: string }];
    feeCents: number;
    paidAt: string;
  }) {
    const [a, b] = input.pair;
    const team = await prisma.team.create({
      data: {
        name: input.name,
        seed: input.seed,
        captainId: a.id,
        tournamentDivisionId: input.divisionId,
        members: { create: [{ userId: a.id, role: "CAPTAIN" }, { userId: b.id, role: "PARTNER" }] },
      },
    });
    const reg = await prisma.tournamentRegistration.create({
      data: { tournamentId: input.tournamentId, divisionId: input.divisionId, userId: a.id, teamId: team.id, status: "CONFIRMED" },
    });
    if (input.feeCents > 0) {
      await prisma.payment.create({
        data: {
          reference: paymentRef(),
          userId: a.id,
          purpose: "TOURNAMENT_REGISTRATION",
          description: `${input.tournamentName} · ${input.divisionName}`,
          amountCents: input.feeCents,
          status: "PAID",
          method: "DEMO",
          provider: "DEMO",
          paidAt: new Date(input.paidAt),
          tournamentRegistrationId: reg.id,
        },
      });
    }
  }

  /** Play scheduled matches in draw order. Results vary by match so standings look natural. */
  async function play(divisionId: string, limit?: number) {
    let played = 0;
    for (let guard = 0; guard < 300; guard++) {
      if (limit != null && played >= limit) break;
      const next = await prisma.match.findFirst({
        where: { divisionId, status: "SCHEDULED", bracketId: { not: null }, teamAId: { not: null }, teamBId: { not: null } },
        orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
      });
      if (!next) break;
      let hash = 0;
      for (const ch of `${next.id}:${next.round}:${next.matchNumber}`) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
      // Winner takes it 11 to 4..9, so the two-point margin always holds.
      const loser = 4 + ((hash >>> 8) % 6);
      const games = hash % 100 < 55 ? [{ teamAScore: 11, teamBScore: loser }] : [{ teamAScore: loser, teamBScore: 11 }];
      await matches.completeMatch(next.id, games, { notify: false });
      played += 1;
    }
    return played;
  }

  /** Put matches on Baseline courts in two-hour blocks from `start`. */
  async function scheduleDivision(divisionId: string, start: string, onlyScheduled: boolean) {
    const list = await prisma.match.findMany({
      where: { divisionId, ...(onlyScheduled ? { status: "SCHEDULED" } : {}) },
      orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
    });
    const base = new Date(start);
    for (let i = 0; i < list.length; i++) {
      const slot = Math.floor(i / courts.length);
      await prisma.match.update({
        where: { id: list[i].id },
        data: { courtId: courts[i % courts.length].id, scheduledAt: new Date(base.getTime() + slot * 2 * 60 * 60 * 1000) },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 1. Harbor Point Team Championship — 4 pools of 5, top 4 → 16-team playoff + bronze
  // ---------------------------------------------------------------------------
  if (!(await prisma.tournament.findUnique({ where: { slug: "harbor-point-team-championship" } }))) {
    console.log("Adding Harbor Point Team Championship (4 pools of 5, top 4 advance, 16-team playoff + bronze)…");
    const tournament = await prisma.tournament.create({
      data: {
        clubId: club.id,
        slug: "harbor-point-team-championship",
        name: "Harbor Point Team Championship",
        summary: "Twenty teams, four pools of five, then the top four from each pool in a 16-team Round of 16 with a bronze match.",
        description:
          "The Harbor Point Team Championship is our big pool-play event. Twenty teams play four pools of five, and the top four from every pool move into a 16-team knockout playoff. The two semifinal losers meet in the bronze match, and one combined final standings table shows every team with its pool, round-robin record and playoff finish.\n\nUse this event to review a full four-pool playoff: pool tables, the Round of 16 bracket, the bronze match and the combined final standings on both the public and Manage pages.",
        prizeInfo: "Champions: $1,000 team prize. Finalists: $500. Third place: $250 team credit.",
        rulesInfo: "One game to 11, win by 2, 15-point cap. Pool standings by match wins, then point differential, then points for. The top four from each pool advance. Quarterfinal, semifinal and final ties are single games.",
        startDate: d("2026-12-05T00:00:00.000Z"),
        endDate: d("2026-12-06T00:00:00.000Z"),
        regClosesAt: d("2026-11-28T23:59:00.000Z"),
        status: "IN_PROGRESS",
        venueName: "Baseline Athletic Club",
        address: "88 Water Street",
        city: "Brooklyn",
        state: "NY",
        prizePoolCents: 150000,
        ball: "Franklin X-40",
        contactName: "Mara Chen",
        contactEmail: "tournaments@baselineathletic.com",
        contactPhone: "(718) 555-0134",
        registrationFeeCents: 2000,
        directorId: director.id,
      },
    });
    const division = await prisma.division.create({
      data: {
        tournamentId: tournament.id,
        name: "Open Doubles — 4 Pools + Playoff",
        category: "DOUBLES",
        format: "POOL_PLAY",
        gender: "ANY",
        teamSize: 2,
        maxTeams: 20,
        entryFeeCents: 4000,
        bestOf: 1,
        gamesTo: 11,
        winBy: 2,
        pointsCap: 15,
        sortOrder: 1,
      },
    });
    const names = [
      "Harbor Point Hitters", "Dock Street Dinks", null, "Pier Pressure", "Tidewater Twos",
      "Seagull Serves", null, "Anchor Aces", "Lighthouse Lobbers", "Schooner Smash",
      "Compass Crushers", null, "Boardwalk Bashers", "Tugboat Titans", "Captain's Kitchen",
      "Regatta Ralliers", null, "Marina Mavericks", "Knotty Picklers", "Driftwood Drives",
    ];
    const teamPairs = pairs(0, 20);
    for (let i = 0; i < names.length; i++) {
      await addTeam({
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        divisionId: division.id,
        divisionName: division.name,
        seed: i + 1,
        name: names[i],
        pair: teamPairs[i],
        feeCents: tournament.registrationFeeCents + division.entryFeeCents,
        paidAt: "2026-11-24T15:00:00.000Z",
      });
    }
    await draws.generateTournamentDraw(division.id, { poolCount: 4 });
    const poolPlayed = await play(division.id);
    const playoff = await draws.generatePoolPlayoffs(division.id, { advance: 4, bronze: true });
    const playoffPlayed = await play(division.id);
    await scheduleDivision(division.id, "2026-12-05T14:00:00.000Z", false);
    await prisma.tournament.update({ where: { id: tournament.id }, data: { status: "COMPLETED" } });
    console.log(`  pool matches played: ${poolPlayed}; playoff matches: ${playoff.matches} (played ${playoffPlayed})`);
  } else {
    console.log("Skipping Harbor Point Team Championship (already exists).");
  }

  // ---------------------------------------------------------------------------
  // 2. Prospect Park Open 2027 — live pool playoff and live single elimination, both with bronze
  // ---------------------------------------------------------------------------
  if (!(await prisma.tournament.findUnique({ where: { slug: "prospect-park-open-2027" } }))) {
    console.log("Adding Prospect Park Open 2027 (live pool playoff and live single elimination with bronze)…");
    const tournament = await prisma.tournament.create({
      data: {
        clubId: club.id,
        slug: "prospect-park-open-2027",
        name: "Prospect Park Open 2027",
        summary: "A live two-division event: pool play with a playoff in the Open division and a single-elimination draw with a bronze match in Mixed.",
        description:
          "The Prospect Park Open is live now. In the Open division, eight teams played two pools of four and the top two from each pool made the playoff; both semifinals are done, so the final and the bronze match are on court next. In the Mixed division, the quarterfinals are done and the semifinals are scheduled.\n\nUse this event to review live playoff states: scheduled final and bronze match, teams still playing in the combined final standings, and a bracket where later rounds have no teams yet.",
        prizeInfo: "Champions: $500 team prize in each division.",
        rulesInfo: "One game to 11, win by 2, 15-point cap. Pool ties break on point differential. Playoff and bronze matches are single games.",
        startDate: d("2026-12-26T00:00:00.000Z"),
        endDate: d("2026-12-27T00:00:00.000Z"),
        regClosesAt: d("2026-12-20T23:59:00.000Z"),
        status: "IN_PROGRESS",
        venueName: "Baseline Athletic Club",
        address: "88 Water Street",
        city: "Brooklyn",
        state: "NY",
        prizePoolCents: 80000,
        ball: "Franklin X-40",
        contactName: "Mara Chen",
        contactEmail: "tournaments@baselineathletic.com",
        contactPhone: "(718) 555-0134",
        registrationFeeCents: 1500,
        directorId: director.id,
      },
    });

    // 2a. Open division: 2 pools of 4, top 2 advance; semifinals done, final and bronze scheduled.
    const open = await prisma.division.create({
      data: {
        tournamentId: tournament.id,
        name: "Open Doubles — Pool Play + Playoff",
        category: "DOUBLES",
        format: "POOL_PLAY",
        gender: "ANY",
        teamSize: 2,
        maxTeams: 8,
        entryFeeCents: 3500,
        bestOf: 1,
        gamesTo: 11,
        winBy: 2,
        pointsCap: 15,
        sortOrder: 1,
      },
    });
    const openNames = [
      "Prospect Park Smashers", "Park Side Spinners", "Flatbush Flurry", null,
      "Grand Army Grit", "Seventh Avenue Serves", null, "Bartel-Pritchard Bombers",
    ];
    const openPairs = pairs(0, 8);
    for (let i = 0; i < openNames.length; i++) {
      await addTeam({
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        divisionId: open.id,
        divisionName: open.name,
        seed: i + 1,
        name: openNames[i],
        pair: openPairs[i],
        feeCents: tournament.registrationFeeCents + open.entryFeeCents,
        paidAt: "2026-12-15T15:00:00.000Z",
      });
    }
    await draws.generateTournamentDraw(open.id, { poolCount: 2 });
    const openPoolPlayed = await play(open.id);
    await draws.generatePoolPlayoffs(open.id, { advance: 2, bronze: true });
    const openSemisPlayed = await play(open.id, 2);
    await scheduleDivision(open.id, "2026-12-27T16:00:00.000Z", true);

    // 2b. Mixed division: single elimination with bronze; quarterfinals done, semifinals scheduled.
    const mixed = await prisma.division.create({
      data: {
        tournamentId: tournament.id,
        name: "Mixed Doubles — Single Elimination",
        category: "MIXED",
        format: "SINGLE_ELIMINATION",
        gender: "MIXED",
        teamSize: 2,
        maxTeams: 8,
        entryFeeCents: 3000,
        bestOf: 1,
        gamesTo: 11,
        winBy: 2,
        pointsCap: 15,
        sortOrder: 2,
      },
    });
    const mixedNames = [
      "Park Slope Partners", "Brownstone Bandits", "The Dink Express", null,
      "Maple Street Mob", "Lakeside Lobs", null, "Underhill Upshots",
    ];
    const mixedPairs = pairs(16, 8);
    for (let i = 0; i < mixedNames.length; i++) {
      await addTeam({
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        divisionId: mixed.id,
        divisionName: mixed.name,
        seed: i + 1,
        name: mixedNames[i],
        pair: mixedPairs[i],
        feeCents: tournament.registrationFeeCents + mixed.entryFeeCents,
        paidAt: "2026-12-15T15:00:00.000Z",
      });
    }
    await draws.generateTournamentDraw(mixed.id, { bronze: true });
    const mixedQfPlayed = await play(mixed.id, 4);
    await scheduleDivision(mixed.id, "2026-12-27T16:00:00.000Z", true);
    console.log(
      `  Open: pool matches played ${openPoolPlayed}, semifinals played ${openSemisPlayed}; Mixed: quarterfinals played ${mixedQfPlayed}`,
    );
  } else {
    console.log("Skipping Prospect Park Open 2027 (already exists).");
  }

  // ---------------------------------------------------------------------------
  // 3. Kings County Classic 2026 — completed single elimination with bronze (8 teams and 6 teams)
  // ---------------------------------------------------------------------------
  if (!(await prisma.tournament.findUnique({ where: { slug: "kings-county-classic-2026" } }))) {
    console.log("Adding Kings County Classic 2026 (single elimination with bronze, completed)…");
    const tournament = await prisma.tournament.create({
      data: {
        clubId: club.id,
        slug: "kings-county-classic-2026",
        name: "Kings County Classic 2026",
        summary: "Single-elimination draws with a bronze match in both divisions: an eight-team Open draw and a six-team Mixed draw with byes.",
        description:
          "The Kings County Classic runs straight single-elimination draws, and both divisions play a bronze match for third place. The Open division seeds eight teams into the quarterfinals. The Mixed division seeds six teams, so the top two seeds get byes into the semifinals while the other four meet in the first round.\n\nUse this event to review finished main draws with a bronze match: the third-place card under the bracket, the champion banner with the bronze winner, and the bronze badge on the results page.",
        prizeInfo: "Champions: $600 team prize in each division. Third place: $150 team credit.",
        rulesInfo: "One game to 11, win by 2, 15-point cap. Standard seeding; byes go to the top seeds.",
        startDate: d("2026-12-12T00:00:00.000Z"),
        endDate: d("2026-12-13T00:00:00.000Z"),
        regClosesAt: d("2026-12-06T23:59:00.000Z"),
        status: "IN_PROGRESS",
        venueName: "Baseline Athletic Club",
        address: "88 Water Street",
        city: "Brooklyn",
        state: "NY",
        prizePoolCents: 60000,
        ball: "Franklin X-40",
        contactName: "Mara Chen",
        contactEmail: "tournaments@baselineathletic.com",
        contactPhone: "(718) 555-0134",
        registrationFeeCents: 2000,
        directorId: director.id,
      },
    });

    // 3a. Open: 8 teams, single elimination + bronze.
    const open = await prisma.division.create({
      data: {
        tournamentId: tournament.id,
        name: "Open Doubles — Single Elimination",
        category: "DOUBLES",
        format: "SINGLE_ELIMINATION",
        gender: "ANY",
        teamSize: 2,
        maxTeams: 8,
        entryFeeCents: 4000,
        bestOf: 1,
        gamesTo: 11,
        winBy: 2,
        pointsCap: 15,
        sortOrder: 1,
      },
    });
    const openNames = [
      "Kings County Crushers", "Borough Hall Bangers", "Carroll Gardens Cutters", null,
      "Red Hook Rippers", "Bed-Stuy Blockers", null, "Cobble Hill Crushers",
    ];
    const openPairs = pairs(32, 8);
    for (let i = 0; i < openNames.length; i++) {
      await addTeam({
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        divisionId: open.id,
        divisionName: open.name,
        seed: i + 1,
        name: openNames[i],
        pair: openPairs[i],
        feeCents: tournament.registrationFeeCents + open.entryFeeCents,
        paidAt: "2026-12-01T15:00:00.000Z",
      });
    }
    await draws.generateTournamentDraw(open.id, { bronze: true });
    const openPlayed = await play(open.id);
    await scheduleDivision(open.id, "2026-12-12T15:00:00.000Z", false);

    // 3b. Mixed: 6 teams, single elimination + bronze (top two seeds get byes).
    const mixed = await prisma.division.create({
      data: {
        tournamentId: tournament.id,
        name: "Mixed Doubles — Single Elimination",
        category: "MIXED",
        format: "SINGLE_ELIMINATION",
        gender: "MIXED",
        teamSize: 2,
        maxTeams: 8,
        entryFeeCents: 3000,
        bestOf: 1,
        gamesTo: 11,
        winBy: 2,
        pointsCap: 15,
        sortOrder: 2,
      },
    });
    const mixedNames = ["Sixth Avenue Smashers", null, "Clinton Hill Clan", "Fort Greene Force", null, "Bergen Street Ballers"];
    const mixedPairs = pairs(0, 6);
    for (let i = 0; i < mixedNames.length; i++) {
      await addTeam({
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        divisionId: mixed.id,
        divisionName: mixed.name,
        seed: i + 1,
        name: mixedNames[i],
        pair: mixedPairs[i],
        feeCents: tournament.registrationFeeCents + mixed.entryFeeCents,
        paidAt: "2026-12-01T15:00:00.000Z",
      });
    }
    await draws.generateTournamentDraw(mixed.id, { bronze: true });
    const mixedPlayed = await play(mixed.id);
    await scheduleDivision(mixed.id, "2026-12-13T15:00:00.000Z", false);

    await prisma.tournament.update({ where: { id: tournament.id }, data: { status: "COMPLETED" } });
    console.log(`  Open matches played: ${openPlayed}; Mixed matches played: ${mixedPlayed}`);
  } else {
    console.log("Skipping Kings County Classic 2026 (already exists).");
  }

  // ---------------------------------------------------------------------------
  // 4. Greenpoint Invitational 2026 — 20 teams, 4 pools of 5, top 4 → 16-team playoff + bronze
  // ---------------------------------------------------------------------------
  if (!(await prisma.tournament.findUnique({ where: { slug: "greenpoint-invitational-2026" } }))) {
    console.log("Adding Greenpoint Invitational 2026 (4 pools of 5, top 4 advance, 16-team playoff + bronze)…");
    const tournament = await prisma.tournament.create({
      data: {
        clubId: club.id,
        slug: "greenpoint-invitational-2026",
        name: "Greenpoint Invitational 2026",
        summary: "Twenty teams in four pools of five. The top four from every pool move into a 16-team Round of 16 with a bronze match.",
        description:
          "The Greenpoint Invitational is a full one-day pool-play event: twenty teams, four pools of five, and the top four from each pool in a 16-team knockout playoff. The semifinal losers meet in the bronze match, and the combined final standings list all twenty teams with their pool, round-robin record, points and playoff finish.\n\nUse this event to review a complete 20-team pool-play draw: four pool tables, the Round of 16 bracket, the bronze match and the combined final standings.",
        prizeInfo: "Champions: $1,000 team prize. Finalists: $500. Third place: $250 team credit.",
        rulesInfo: "One game to 11, win by 2, 15-point cap. Pool standings by match wins, then point differential, then points for. The top four from each pool advance. Quarterfinal, semifinal and final ties are single games.",
        startDate: d("2026-11-21T00:00:00.000Z"),
        endDate: d("2026-11-22T00:00:00.000Z"),
        regClosesAt: d("2026-11-14T23:59:00.000Z"),
        status: "IN_PROGRESS",
        venueName: "Baseline Athletic Club",
        address: "88 Water Street",
        city: "Brooklyn",
        state: "NY",
        prizePoolCents: 150000,
        ball: "Franklin X-40",
        contactName: "Mara Chen",
        contactEmail: "tournaments@baselineathletic.com",
        contactPhone: "(718) 555-0134",
        registrationFeeCents: 2000,
        directorId: director.id,
      },
    });
    const division = await prisma.division.create({
      data: {
        tournamentId: tournament.id,
        name: "Open Doubles — 4 Pools + Playoff",
        category: "DOUBLES",
        format: "POOL_PLAY",
        gender: "ANY",
        teamSize: 2,
        maxTeams: 20,
        entryFeeCents: 4000,
        bestOf: 1,
        gamesTo: 11,
        winBy: 2,
        pointsCap: 15,
        sortOrder: 1,
      },
    });
    const names = [
      "Greenpoint Grit", "Franklin Street Fours", "McCarren Maulers", null, "Manhattan Ave Miners",
      "Polish Club Picklers", "Nassau Nighthawks", "Java Street Jolt", null, "Calyer Court Kings",
      "India Street Impact", "Dupont Dynamos", "Eagle Street Eagles", null, "Huron Hustlers",
      "Commercial Street Crew", "Box Street Bangers", "Clay Street Closers", null, "West Street Winners",
    ];
    const teamPairs = pairs(10, 20);
    for (let i = 0; i < names.length; i++) {
      await addTeam({
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        divisionId: division.id,
        divisionName: division.name,
        seed: i + 1,
        name: names[i],
        pair: teamPairs[i],
        feeCents: tournament.registrationFeeCents + division.entryFeeCents,
        paidAt: "2026-11-10T15:00:00.000Z",
      });
    }
    await draws.generateTournamentDraw(division.id, { poolCount: 4 });
    const poolPlayed = await play(division.id);
    const playoff = await draws.generatePoolPlayoffs(division.id, { advance: 4, bronze: true });
    const playoffPlayed = await play(division.id);
    await scheduleDivision(division.id, "2026-11-21T14:00:00.000Z", false);
    await prisma.tournament.update({ where: { id: tournament.id }, data: { status: "COMPLETED" } });
    console.log(`  pool matches played: ${poolPlayed}; playoff matches: ${playoff.matches} (played ${playoffPlayed})`);
  } else {
    console.log("Skipping Greenpoint Invitational 2026 (already exists).");
  }

  // ---------------------------------------------------------------------------
  // 5. Bushwick Back-Draw Classic 2026 — 8-team double elimination with bronze
  // ---------------------------------------------------------------------------
  if (!(await prisma.tournament.findUnique({ where: { slug: "bushwick-back-draw-classic-2026" } }))) {
    console.log("Adding Bushwick Back-Draw Classic 2026 (double elimination with bronze)…");
    const tournament = await prisma.tournament.create({
      data: {
        clubId: club.id,
        slug: "bushwick-back-draw-classic-2026",
        name: "Bushwick Back-Draw Classic 2026",
        summary: "An eight-team double-elimination draw. Lose once and drop to the losers bracket; lose twice and you are out. The last two teams out of the losers bracket meet in the bronze match.",
        description:
          "The Bushwick Back-Draw Classic is a straight double-elimination event with one division. Every team starts in the winners bracket. A first loss drops a team into the losers bracket, and a second loss ends its run. The losers-bracket winner meets the winners-bracket winner in the grand final; if the losers-side team wins that game, a reset match decides first place.\n\nThis draw also plays a bronze match: the loser of the last losers round before the losers final and the loser of the losers final meet for third place. Use this event to review a finished double-elimination bracket with the winners, losers, grand final, bronze match and champion banner.",
        prizeInfo: "Champions: $600 team prize. Finalists: $300. Third place: $150 team credit.",
        rulesInfo: "One game to 11, win by 2, 15-point cap. Standard seeding. The grand final is a single game, with a reset match if the losers-bracket team wins it.",
        startDate: d("2026-11-28T00:00:00.000Z"),
        endDate: d("2026-11-29T00:00:00.000Z"),
        regClosesAt: d("2026-11-22T23:59:00.000Z"),
        status: "IN_PROGRESS",
        venueName: "Baseline Athletic Club",
        address: "88 Water Street",
        city: "Brooklyn",
        state: "NY",
        prizePoolCents: 60000,
        ball: "Franklin X-40",
        contactName: "Mara Chen",
        contactEmail: "tournaments@baselineathletic.com",
        contactPhone: "(718) 555-0134",
        registrationFeeCents: 2000,
        directorId: director.id,
      },
    });
    const division = await prisma.division.create({
      data: {
        tournamentId: tournament.id,
        name: "Open Doubles — Double Elimination",
        category: "DOUBLES",
        format: "DOUBLE_ELIMINATION",
        gender: "ANY",
        teamSize: 2,
        maxTeams: 8,
        entryFeeCents: 4000,
        bestOf: 1,
        gamesTo: 11,
        winBy: 2,
        pointsCap: 15,
        sortOrder: 1,
      },
    });
    const names = ["Bushwick Backhands", "Knickerbocker Knocks", "Maria Hernandez Mob", null, "Wyckoff Warriors", "Evergreen Erne", null, "Jefferson Street Jammers"];
    const teamPairs = pairs(24, 8);
    for (let i = 0; i < names.length; i++) {
      await addTeam({
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        divisionId: division.id,
        divisionName: division.name,
        seed: i + 1,
        name: names[i],
        pair: teamPairs[i],
        feeCents: tournament.registrationFeeCents + division.entryFeeCents,
        paidAt: "2026-11-18T15:00:00.000Z",
      });
    }
    await draws.generateTournamentDraw(division.id, { bronze: true });
    const played = await play(division.id);
    await scheduleDivision(division.id, "2026-11-28T15:00:00.000Z", false);
    await prisma.tournament.update({ where: { id: tournament.id }, data: { status: "COMPLETED" } });
    const bronzeMatch = await prisma.match.findFirst({ where: { divisionId: division.id, bracketType: "BRONZE" }, select: { status: true } });
    console.log(`  matches played: ${played}; bronze match: ${bronzeMatch?.status ?? "missing"}`);
  } else {
    console.log("Skipping Bushwick Back-Draw Classic 2026 (already exists).");
  }

  console.log("Demo tournaments now:");
  for (const t of await prisma.tournament.findMany({ orderBy: { startDate: "asc" }, select: { name: true, status: true } })) {
    console.log(`  - ${t.name} (${t.status})`);
  }
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
