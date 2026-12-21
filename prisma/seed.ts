/* eslint-disable no-console */
import { prisma } from "../src/lib/db";
import bcrypt from "bcryptjs";
import { generateLeagueSchedule, generateTournamentDraw } from "../src/lib/draws";
import { completeMatch } from "../src/lib/matches";
import { fulfillPayment } from "../src/lib/payments";
import { addDays, addMonths } from "../src/lib/format";
import { buildRoundRobinNodes } from "../src/lib/bracket-plans";

const d = (value: string) => new Date(value);
const round2 = (n: number) => Math.round(n * 100) / 100;

let paymentSeq = 1000;
const nextRef = (prefix: string) => `${prefix}-SEED-${++paymentSeq}`;

type SeedPlayer = {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string;
  doubles: number;
  singles: number;
  gender: "MALE" | "FEMALE";
  clubId: string;
  duprId: string;
};

async function main() {
  console.log("Clearing existing data…");
  await prisma.contactMessage.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.matchGame.deleteMany();
  await prisma.match.deleteMany();
  await prisma.bracket.deleteMany();
  await prisma.tournamentRegistration.deleteMany();
  await prisma.leagueRegistration.deleteMany();
  await prisma.clubEventRegistration.deleteMany();
  await prisma.teamMember.deleteMany();
  await prisma.team.deleteMany();
  await prisma.division.deleteMany();
  await prisma.tournament.deleteMany();
  await prisma.leagueSession.deleteMany();
  await prisma.match.deleteMany();
  await prisma.leagueDivision.deleteMany();
  await prisma.league.deleteMany();
  await prisma.clubEvent.deleteMany();
  await prisma.court.deleteMany();
  await prisma.subscription.deleteMany();
  await prisma.clubMembership.deleteMany();
  await prisma.playerProfile.deleteMany();
  await prisma.session.deleteMany();
  await prisma.club.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash("demo1234", 10);

  // ---------------------------------------------------------------------------
  // Users and profiles
  // ---------------------------------------------------------------------------
  async function createUser(input: {
    email: string;
    username: string;
    firstName: string;
    lastName: string;
    role?: string;
    city: string;
    state: string;
    doubles: number;
    singles: number;
    gender?: string;
    headline?: string;
    reliability?: number;
    duprId?: string;
    lookingForPartner?: boolean;
  }) {
    return prisma.user.create({
      data: {
        email: input.email,
        username: input.username,
        firstName: input.firstName,
        lastName: input.lastName,
        passwordHash,
        role: input.role ?? "USER",
        phone: "(555) 010-0142",
        profile: {
          create: {
            city: input.city,
            state: input.state,
            duprDoubles: input.doubles,
            duprSingles: input.singles,
            duprReliability: input.reliability ?? 0.82,
            duprId: input.duprId ?? `DUPR-${input.username.toUpperCase().slice(0, 8)}`,
            skillLevel: (Math.floor(input.doubles * 2) / 2).toFixed(1),
            gender: input.gender ?? null,
            handedness: "Right",
            yearsPlaying: 3 + (input.username.length % 6),
            preferredFormats: "Doubles",
            headline: input.headline ?? "Always up for one more game.",
            bio: input.headline ?? "Local league regular who loves a fast kitchen battle.",
            lookingForPartner: input.lookingForPartner ?? false,
          },
        },
      },
      include: { profile: true },
    });
  }

  const admin = await createUser({
    email: "admin@thirdshot.app", username: "admin", firstName: "Jordan", lastName: "Blake",
    role: "PLATFORM_ADMIN", city: "Brooklyn", state: "NY", doubles: 4.55, singles: 4.4,
    headline: "ThirdShot platform operations.", reliability: 0.95,
  });
  const mara = await createUser({
    email: "mara@thirdshot.app", username: "marachen", firstName: "Mara", lastName: "Chen",
    city: "Brooklyn", state: "NY", doubles: 4.85, singles: 4.6, gender: "FEMALE",
    headline: "Baseline Athletic Club founder. Former college tennis player.",
    reliability: 0.94, duprId: "DUPR-10412",
  });
  const theo = await createUser({
    email: "staff@thirdshot.app", username: "theobrooks", firstName: "Theo", lastName: "Brooks",
    city: "Brooklyn", state: "NY", doubles: 4.4, singles: 4.25, gender: "MALE",
    headline: "Tournament director at Baseline Athletic Club.", reliability: 0.9,
  });
  const alex = await createUser({
    email: "alex@thirdshot.app", username: "alexrivera", firstName: "Alex", lastName: "Rivera",
    city: "Jersey City", state: "NJ", doubles: 4.12, singles: 3.95, gender: "MALE",
    headline: "Weeknight league player working on my third-shot drop.",
    reliability: 0.81, duprId: "DUPR-11829", lookingForPartner: true,
  });
  const dani = await createUser({
    email: "dani@thirdshot.app", username: "daniokafor", firstName: "Dani", lastName: "Okafor",
    city: "Denver", state: "CO", doubles: 4.7, singles: 4.5, gender: "FEMALE",
    headline: "Owner of Summit Dink Club. Coach, host, and unabashed dinker.",
    reliability: 0.93,
  });
  const sofia = await createUser({
    email: "sofia@thirdshot.app", username: "sofiamarino", firstName: "Sofia", lastName: "Marino",
    city: "St. Petersburg", state: "FL", doubles: 4.6, singles: 4.4, gender: "FEMALE",
    headline: "Palm Coast Pickleball club director.",
    reliability: 0.91,
  });
  const marcus = await createUser({
    email: "marcus@thirdshot.app", username: "marcusbell", firstName: "Marcus", lastName: "Bell",
    city: "Austin", state: "TX", doubles: 4.35, singles: 4.2, gender: "MALE",
    headline: "Cedar Park Racquet Club manager and weekend tournament player.",
    reliability: 0.88,
  });

  const maleFirst = [
    "Liam", "Noah", "Ethan", "Mason", "Lucas", "Mateo", "Owen", "Caleb", "Isaiah", "Julian", "Andre",
    "Dev", "Diego", "Henry", "Jonah", "Miles", "Nico", "Raj", "Sam", "Zach", "Emmett", "Tariq",
  ];
  const femaleFirst = [
    "Maya", "Nina", "Priya", "Elena", "Grace", "Chloe", "Ava", "Zoe", "Leila", "Hana", "Ruby",
    "Nora", "Tessa", "Amara", "Bianca", "Camille", "Dana", "Erin", "Jade", "Kira", "Lena", "Imani",
  ];
  const lastNames = [
    "Carter", "Patel", "Nguyen", "Silva", "Kim", "Okafor", "Ramos", "Bennett", "Cho", "Diaz", "Foster",
    "Gupta", "Hayes", "Iverson", "James", "Kowalski", "Lopez", "Mensah", "Novak", "Owens", "Parker", "Quinn",
  ];

  // ---------------------------------------------------------------------------
  // Clubs, courts, memberships, subscriptions
  // ---------------------------------------------------------------------------
  const baseline = await prisma.club.create({
    data: {
      slug: "baseline-athletic", name: "Baseline Athletic Club", ownerId: mara.id,
      description: "A converted Brooklyn warehouse with eight indoor courts, a full pro shop and a members' lounge.",
      about: "Baseline opened in 2022 with one goal: give Brooklyn a home court for every level of player. Our eight cushioned courts are climate controlled year-round, and our staff run leagues, open play and tournaments six nights a week. Drop in for a social session or sign up for a season — there is always a game waiting.",
      email: "play@baselineathletic.com", phone: "(718) 555-0134", website: "https://baselineathletic.example.com",
      address: "88 Water Street", city: "Brooklyn", state: "NY", zip: "11201", foundedYear: 2022,
    },
  });
  const summit = await prisma.club.create({
    data: {
      slug: "summit-dink", name: "Summit Dink Club", ownerId: dani.id,
      description: "Denver's friendliest indoor pickleball room. Six courts, small-group clinics and a packed league calendar.",
      about: "Summit Dink Club is a six-court indoor facility in the Highland neighborhood. We keep our programs small so every player gets real court time. Our Wednesday league sells out every season, and our coaches love turning 3.0 players into confident 3.5 competitors.",
      email: "hello@summitdink.com", phone: "(303) 555-0188",
      address: "2140 West 32nd Avenue", city: "Denver", state: "CO", zip: "80211", foundedYear: 2021,
    },
  });
  const palm = await prisma.club.create({
    data: {
      slug: "palm-coast", name: "Palm Coast Pickleball", ownerId: sofia.id,
      description: "Ten shaded outdoor courts minutes from the waterfront, with singles ladders, socials and charity events.",
      about: "Palm Coast Pickleball operates ten public-access courts in St. Petersburg. Our covered championship court hosts the season finals, and our sunset sessions are a local tradition. All levels are welcome; we reserve two courts each night for newer players.",
      email: "court@palmcoastpickleball.com", phone: "(727) 555-0119",
      address: "450 Bayshore Drive Northeast", city: "St. Petersburg", state: "FL", zip: "33701", foundedYear: 2019,
    },
  });
  const cedar = await prisma.club.create({
    data: {
      slug: "cedar-park", name: "Cedar Park Racquet Club", ownerId: marcus.id,
      description: "A neighborhood racquet club in north Austin with eight courts, junior programs and an inter-club league.",
      about: "Cedar Park Racquet Club has served north Austin since 2016. We added pickleball lines to four tennis courts in 2020 and now run eight dedicated courts. Our inter-club teams are a point of pride, and our junior clinic is the fastest-growing program at the club.",
      email: "frontdesk@cedarparkracquet.com", phone: "(512) 555-0157",
      address: "1100 Cypress Creek Road", city: "Austin", state: "TX", zip: "78613", foundedYear: 2016,
    },
  });

  const clubs = [baseline, summit, palm, cedar];
  const surfaces = ["Cushioned hard court", "Acrylic hard court", "Cushioned hard court"];

  for (const club of clubs) {
    const count = club.slug === "palm-coast" ? 10 : 8;
    for (let i = 1; i <= count; i++) {
      await prisma.court.create({
        data: {
          clubId: club.id,
          name: `Court ${i}`,
          surface: surfaces[i % surfaces.length],
          indoor: club.slug !== "palm-coast",
          status: club.slug === "palm-coast" && i === 10 ? "MAINTENANCE" : "ACTIVE",
          notes: club.slug === "palm-coast" && i === 10 ? "Net posts on order; back in service next week." : null,
        },
      });
    }
  }

  await prisma.clubMembership.createMany({
    data: [
      { clubId: baseline.id, userId: mara.id, role: "OWNER", title: "Founder", canManageCourts: true, canManageMembers: true, canManageEvents: true, canManageTournaments: true, canManageLeagues: true, joinedAt: d("2022-02-01") },
      { clubId: summit.id, userId: dani.id, role: "OWNER", title: "Owner", canManageCourts: true, canManageMembers: true, canManageEvents: true, canManageTournaments: true, canManageLeagues: true, joinedAt: d("2021-06-15") },
      { clubId: palm.id, userId: sofia.id, role: "OWNER", title: "Director", canManageCourts: true, canManageMembers: true, canManageEvents: true, canManageTournaments: true, canManageLeagues: true, joinedAt: d("2019-03-10") },
      { clubId: cedar.id, userId: marcus.id, role: "OWNER", title: "General manager", canManageCourts: true, canManageMembers: true, canManageEvents: true, canManageTournaments: true, canManageLeagues: true, joinedAt: d("2016-04-01") },
      { clubId: baseline.id, userId: theo.id, role: "STAFF", title: "Tournament director", canManageCourts: false, canManageMembers: false, canManageEvents: true, canManageTournaments: true, canManageLeagues: true, joinedAt: d("2023-01-12") },
      { clubId: baseline.id, userId: alex.id, role: "MEMBER", joinedAt: d("2024-09-04") },
    ],
  });

  await prisma.clubMembership.createMany({
    data: [{ clubId: baseline.id, userId: admin.id, role: "MEMBER", title: "Platform admin", joinedAt: d("2026-01-01") }],
  });

  // Subscriptions
  const now = d("2026-12-18T12:00:00.000Z");
  const subs = [
    { club: baseline, plan: "PRO", interval: "MONTHLY", amount: 4900 },
    { club: summit, plan: "PRO", interval: "MONTHLY", amount: 4900 },
    { club: palm, plan: "ASSOCIATION", interval: "YEARLY", amount: 149000 },
    { club: cedar, plan: "STARTER", interval: "MONTHLY", amount: 0 },
  ];
  for (const s of subs) {
    const sub = await prisma.subscription.create({
      data: {
        clubId: s.club.id, plan: s.plan, status: "ACTIVE", billingInterval: s.interval,
        amountCents: s.amount, currentPeriodEnd: addMonths(now, s.interval === "YEARLY" ? 12 : 1),
        createdAt: d("2026-01-05"),
      },
    });
    if (s.amount > 0) {
      await prisma.payment.create({
        data: {
          reference: nextRef("SUB"), userId: s.club.ownerId, purpose: "SUBSCRIPTION",
          description: `${s.plan === "PRO" ? "Club Pro" : "Association"} plan · ${s.interval.toLowerCase()}`,
          amountCents: s.amount, status: "PAID", method: "DEMO", provider: "DEMO", subscriptionId: sub.id,
          paidAt: d("2026-12-05"), createdAt: d("2026-12-05"),
        },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Generated player pool
  // ---------------------------------------------------------------------------
  const players: SeedPlayer[] = [];
  const highRatings = [4.55, 4.68, 4.72, 4.8, 4.86, 4.92, 5.02, 5.1];
  const clubForIndex = (i: number) => (i < 14 ? baseline : i < 26 ? summit : i < 36 ? palm : cedar);

  for (let i = 0; i < 44; i++) {
    const gender: "MALE" | "FEMALE" = i % 2 === 0 ? "MALE" : "FEMALE";
    const gIdx = Math.floor(i / 2);
    const firstName = gender === "MALE" ? maleFirst[gIdx] : femaleFirst[gIdx];
    const lastName = lastNames[gIdx % lastNames.length];
    const username = `${firstName}.${lastName}`.toLowerCase();
    const club = clubForIndex(i);
    const isHigh = i < 16;
    const doubles = isHigh
      ? round2(highRatings[gIdx] + (gender === "FEMALE" ? 0.03 : 0))
      : round2(3.25 + ((i - 16) % 8) * 0.1);
    const singles = round2(doubles - 0.2 + (((i * 3) % 4) * 0.05));
    const user = await createUser({
      email: `${username}@example.com`,
      username,
      firstName,
      lastName,
      city: club.city,
      state: club.state,
      doubles,
      singles,
      gender,
      reliability: round2(0.66 + ((i * 3) % 7) * 0.05),
      duprId: `DUPR-${12000 + i}`,
      lookingForPartner: i % 5 === 0,
      headline: i % 3 === 0 ? "League regular chasing a podium finish." : i % 3 === 1 ? "Learning the soft game, one dink at a time." : "Doubles first. Always bring extra balls.",
    });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, role: "MEMBER", joinedAt: addDays(d("2025-01-10"), i * 9) } });
    players.push({
      id: user.id, firstName, lastName, username, email: user.email, doubles, singles, gender,
      clubId: club.id, duprId: `DUPR-${12000 + i}`,
    });
  }

  const alexPlayer: SeedPlayer = {
    id: alex.id, firstName: alex.firstName, lastName: alex.lastName, username: alex.username,
    email: alex.email, doubles: 4.12, singles: 3.95, gender: "MALE", clubId: baseline.id, duprId: "DUPR-11829",
  };
  const pool = [...players];

  // ---------------------------------------------------------------------------
  // Team-picking helper
  // ---------------------------------------------------------------------------
  type PickOptions = {
    count: number;
    kind: "MENS" | "WOMENS" | "MIXED" | "ANY" | "SINGLES";
    maxAvg?: number | null;
    minAvg?: number | null;
    sort?: "asc" | "desc";
    firstTeam?: SeedPlayer[];
    exclude?: Set<string>;
  };

  function pickTeams(opts: PickOptions): SeedPlayer[][] {
    const used = new Set(opts.exclude || []);
    const teams: SeedPlayer[][] = [];
    const fits = (avg: number) =>
      (opts.maxAvg == null || avg <= opts.maxAvg + 0.0001) && (opts.minAvg == null || avg >= opts.minAvg - 0.0001);

    if (opts.firstTeam && opts.firstTeam.length > 0) {
      teams.push(opts.firstTeam);
      opts.firstTeam.forEach((p) => used.add(p.id));
    }

    if (opts.kind === "SINGLES") {
      const list = [...pool].filter((p) => !used.has(p.id)).sort((a, b) => (opts.sort === "desc" ? b.singles - a.singles : a.singles - b.singles));
      for (const p of list) {
        if (teams.length >= opts.count) break;
        const avg = p.singles;
        if (!fits(avg)) continue;
        if (opts.minAvg == null && opts.maxAvg != null && avg > opts.maxAvg) continue;
        teams.push([p]);
        used.add(p.id);
      }
    } else {
      const men = pool.filter((p) => p.gender === "MALE" && !used.has(p.id));
      const women = pool.filter((p) => p.gender === "FEMALE" && !used.has(p.id));
      const all = pool.filter((p) => !used.has(p.id));
      const sorter = (a: SeedPlayer, b: SeedPlayer) => (opts.sort === "desc" ? b.doubles - a.doubles : a.doubles - b.doubles);
      const first = opts.kind === "WOMENS" ? women : opts.kind === "MENS" || opts.kind === "MIXED" ? men : all;
      const second = opts.kind === "MENS" ? men : opts.kind === "WOMENS" ? women : opts.kind === "MIXED" ? women : all;

      while (teams.length < opts.count) {
        let picked: SeedPlayer[] | null = null;
        const aList = [...first].filter((p) => !used.has(p.id)).sort(sorter);
        outer: for (const a of aList) {
          if (used.has(a.id)) continue;
          const bList = [...second].filter((p) => !used.has(p.id) && p.id !== a.id).sort(sorter);
          for (const b of bList) {
            if (used.has(b.id) || a.id === b.id) continue;
            const avg = (a.doubles + b.doubles) / 2;
            if (fits(avg)) {
              picked = [a, b];
              break outer;
            }
          }
        }
        if (!picked) break;
        teams.push(picked);
        picked.forEach((p) => used.add(p.id));
      }
    }

    if (teams.length < opts.count) {
      throw new Error(`Could only build ${teams.length} of ${opts.count} teams for ${opts.kind} (maxAvg=${opts.maxAvg ?? "any"}, minAvg=${opts.minAvg ?? "any"}).`);
    }
    return teams;
  }

  // ---------------------------------------------------------------------------
  // Tournament / league / event helpers
  // ---------------------------------------------------------------------------
  async function addTournamentEntry(input: {
    tournamentId: string; tournamentName: string; divisionId: string; divisionName: string;
    primary: SeedPlayer; partner?: SeedPlayer | null; teamName?: string | null; seed?: number;
    status: "CONFIRMED" | "PENDING_PAYMENT" | "WAITLISTED"; feeCents: number;
  }) {
    const members = input.partner ? [input.primary, input.partner] : [input.primary];
    const team = await prisma.team.create({
      data: {
        name: input.teamName || null,
        seed: input.seed ?? null,
        captainId: input.primary.id,
        tournamentDivisionId: input.divisionId,
        members: {
          create: members.map((p, i) => ({ userId: p.id, role: i === 0 ? "CAPTAIN" : "PARTNER" })),
        },
      },
    });
    const reg = await prisma.tournamentRegistration.create({
      data: {
        tournamentId: input.tournamentId, divisionId: input.divisionId, userId: input.primary.id,
        teamId: team.id, status: input.status, checkedIn: false,
      },
    });
    if (input.status !== "WAITLISTED" && input.feeCents > 0) {
      const paid = input.status === "CONFIRMED";
      await prisma.payment.create({
        data: {
          reference: nextRef("TRN"), userId: input.primary.id, purpose: "TOURNAMENT_REGISTRATION",
          description: `${input.tournamentName} · ${input.divisionName}`,
          amountCents: input.feeCents, status: paid ? "PAID" : "PENDING",
          method: paid ? "DEMO" : null, provider: "DEMO", paidAt: paid ? new Date("2026-12-10T15:20:00.000Z") : null,
          tournamentRegistrationId: reg.id,
        },
      });
    }
    return { team, reg };
  }

  async function addLeagueEntry(input: {
    leagueId: string; leagueName: string; divisionId: string; divisionName: string;
    teamName?: string | null; members: SeedPlayer[]; seed?: number; status?: "CONFIRMED" | "PENDING_PAYMENT" | "WAITLISTED"; feeCents: number;
  }) {
    const team = await prisma.team.create({
      data: {
        name: input.teamName || null,
        seed: input.seed ?? null,
        captainId: input.members[0].id,
        leagueDivisionId: input.divisionId,
        members: { create: input.members.map((p, i) => ({ userId: p.id, role: i === 0 ? "CAPTAIN" : "PARTNER" })) },
      },
    });
    const status = input.status || "CONFIRMED";
    const reg = await prisma.leagueRegistration.create({
      data: {
        leagueId: input.leagueId, divisionId: input.divisionId, userId: input.members[0].id,
        teamId: team.id, status,
      },
    });
    if (input.feeCents > 0 && status === "CONFIRMED") {
      await prisma.payment.create({
        data: {
          reference: nextRef("LGE"), userId: input.members[0].id, purpose: "LEAGUE_REGISTRATION",
          description: `${input.leagueName} · ${input.divisionName}`,
          amountCents: input.feeCents, status: "PAID", method: "DEMO", provider: "DEMO",
          paidAt: new Date("2026-11-08T14:05:00.000Z"), leagueRegistrationId: reg.id,
        },
      });
    }
    return { team, reg };
  }

  async function assignTournamentCourts(tournamentId: string, clubId: string, start: string) {
    const courts = await prisma.court.findMany({ where: { clubId, status: "ACTIVE" }, orderBy: { name: "asc" } });
    const matches = await prisma.match.findMany({
      where: { tournamentId, status: "SCHEDULED", teamAId: { not: null }, teamBId: { not: null } },
      orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
    });
    const base = new Date(start);
    for (let i = 0; i < matches.length; i++) {
      const slot = i % (courts.length * 2);
      const court = courts[slot % courts.length];
      const hourOffset = Math.floor(slot / courts.length) * 2 + Math.floor(i / (courts.length * 2)) * 4;
      await prisma.match.update({
        where: { id: matches[i].id },
        data: { courtId: court.id, scheduledAt: new Date(base.getTime() + hourOffset * 60 * 60 * 1000) },
      });
    }
  }

  async function playOutDivision(divisionId: string, opts: { leaveScheduled?: number } = {}) {
    let played = 0;
    for (let guard = 0; guard < 80; guard++) {
      if (opts.leaveScheduled != null && played >= 999 - opts.leaveScheduled) break;
      const next = await prisma.match.findFirst({
        where: {
          divisionId, status: "SCHEDULED", bracketId: { not: null },
          teamAId: { not: null }, teamBId: { not: null },
        },
        orderBy: [{ round: "asc" }, { matchNumber: "asc" }],
      });
      if (!next) break;
      let games: Array<{ teamAScore: number; teamBScore: number }>;
      if (next.bracketType === "GRAND_FINAL") {
        // Force the losers-side finalist to win so seed data demonstrates a bracket reset.
        games = [{ teamAScore: 9, teamBScore: 11 }];
      } else if (next.bracketType === "GRAND_FINAL_RESET") {
        games = [{ teamAScore: 11, teamBScore: 7 }];
      } else {
        games = [{ teamAScore: 11, teamBScore: 4 + ((next.round * 2 + next.matchNumber) % 5) }];
      }
      await completeMatch(next.id, games, { notify: false });
      played += 1;
    }
    return played;
  }

  // ---------------------------------------------------------------------------
  // Club events
  // ---------------------------------------------------------------------------
  const fridayOpen = await prisma.clubEvent.create({
    data: {
      clubId: baseline.id, title: "Friday Night Open Play", slug: "baseline-friday-night-open-play",
      description: "Four rounds of mixed doubles, sorted by rating so every game stays close. Winners rotate up a court. Paddles and balls provided; bring a water bottle and a sense of humor.",
      type: "OPEN_PLAY", startsAt: d("2026-12-18T18:00:00.000Z"), endsAt: d("2026-12-18T21:00:00.000Z"),
      venue: "Baseline Athletic Club — Courts 1–6", capacity: 24, feeCents: 1500,
    },
  });
  await prisma.clubEvent.create({
    data: {
      clubId: baseline.id, title: "Holiday Social & Round Robin", slug: "baseline-holiday-social",
      description: "Our annual holiday mixer: a three-round round robin, a potluck table and a white-elephant paddle swap. Ugly sweaters encouraged.",
      type: "SOCIAL", startsAt: d("2026-12-23T18:30:00.000Z"), endsAt: d("2026-12-23T21:30:00.000Z"),
      venue: "Baseline Athletic Club — Members' Lounge", capacity: 32, feeCents: 2500,
    },
  });
  await prisma.clubEvent.create({
    data: {
      clubId: baseline.id, title: "New Year Clinic: Third-Shot Drops", slug: "baseline-new-year-drop-clinic",
      description: "A 90-minute small-group clinic on the soft game, followed by 30 minutes of guided king-of-the-court play. Maximum 16 players, four coaches.",
      type: "CLINIC", startsAt: d("2027-01-09T10:00:00.000Z"), endsAt: d("2027-01-09T12:00:00.000Z"),
      venue: "Baseline Athletic Club — Courts 7–8", capacity: 16, feeCents: 4000,
    },
  });
  await prisma.clubEvent.create({
    data: {
      clubId: summit.id, title: "Sunday Morning Open Play", slug: "summit-sunday-open-play",
      description: "A relaxed Sunday session with four courts of mixed play. All levels welcome; first-time players get a five-minute rules primer at 9:45.",
      type: "OPEN_PLAY", startsAt: d("2026-12-20T09:00:00.000Z"), endsAt: d("2026-12-20T11:30:00.000Z"),
      venue: "Summit Dink Club — Courts 1–4", capacity: 20, feeCents: 1200,
    },
  });
  await prisma.clubEvent.create({
    data: {
      clubId: summit.id, title: "Junior Dinkers Clinic", slug: "summit-junior-dinkers",
      description: "A fun-first clinic for ages 9–14. Paddles supplied, soft balls used, and games every session. Parents are welcome to stay and watch.",
      type: "CLINIC", startsAt: d("2027-01-10T10:00:00.000Z"), endsAt: d("2027-01-10T11:30:00.000Z"),
      venue: "Summit Dink Club — Courts 5–6", capacity: 12, feeCents: 3000,
    },
  });
  await prisma.clubEvent.create({
    data: {
      clubId: palm.id, title: "Sunset Open Play", slug: "palm-sunset-open-play",
      description: "Casual mixed doubles as the sun goes down over the bay. Four courts, rotating partners, and a playlist chosen by whoever brings the best speaker.",
      type: "OPEN_PLAY", startsAt: d("2026-12-18T22:30:00.000Z"), endsAt: d("2026-12-19T01:00:00.000Z"),
      venue: "Palm Coast Pickleball — Courts 1–4", capacity: 24, feeCents: 1000,
    },
  });
  await prisma.clubEvent.create({
    data: {
      clubId: palm.id, title: "Coastal Charity Classic", slug: "palm-coastal-charity-classic",
      description: "A doubles round robin fundraising for the local youth sports fund. Every entry goes to court refurbishment and scholarships.",
      type: "FUNDRAISER", startsAt: d("2027-01-17T14:00:00.000Z"), endsAt: d("2027-01-17T19:00:00.000Z"),
      venue: "Palm Coast Pickleball — Championship Court", capacity: 32, feeCents: 3500,
    },
  });
  await prisma.clubEvent.create({
    data: {
      clubId: cedar.id, title: "Weekend Round Robin", slug: "cedar-weekend-round-robin",
      description: "A Saturday afternoon mixer with three guaranteed games and a cookout after play. Bring a side to share if you can.",
      type: "SOCIAL", startsAt: d("2026-12-26T14:00:00.000Z"), endsAt: d("2026-12-26T17:00:00.000Z"),
      venue: "Cedar Park Racquet Club — Courts 1–6", capacity: 16, feeCents: 2000,
    },
  });

  // Alex pays for Friday open play through the demo fulfilment path.
  const fridayReg = await prisma.clubEventRegistration.create({
    data: { eventId: fridayOpen.id, userId: alex.id, status: "PENDING_PAYMENT" },
  });
  const fridayPayment = await prisma.payment.create({
    data: {
      reference: nextRef("EVT"), userId: alex.id, purpose: "CLUB_EVENT", description: fridayOpen.title,
      amountCents: fridayOpen.feeCents, status: "PENDING", provider: "DEMO", clubEventRegistrationId: fridayReg.id,
    },
  });
  await fulfillPayment(fridayPayment.id, { provider: "DEMO", method: "DEMO" });
  // A couple of other attendees, added without separate payment records for brevity.
  for (const idx of [2, 5, 7]) {
    await prisma.clubEventRegistration.create({ data: { eventId: fridayOpen.id, userId: players[idx].id, status: "CONFIRMED" } });
  }
  for (const idx of [1, 4]) {
    await prisma.clubEventRegistration.create({ data: { eventId: (await prisma.clubEvent.findUniqueOrThrow({ where: { slug: "summit-sunday-open-play" } })).id, userId: players[idx].id, status: "CONFIRMED" } });
  }

  // ---------------------------------------------------------------------------
  // Tournaments
  // ---------------------------------------------------------------------------
  const winter = await prisma.tournament.create({
    data: {
      clubId: baseline.id, slug: "brooklyn-winter-open", name: "Brooklyn Winter Open",
      summary: "Three days of doubles in the heart of Brooklyn. Skill-bracketed draws, a real kitchen and the best spectators in the borough.",
      description: "The Brooklyn Winter Open returns for its fourth year with three skill-bracketed doubles divisions. Every team gets a minimum of three games, and all round-robin and pool matches feed public standings that update as scores are posted.\n\nPlayers can register with a partner or as a solo entrant and we will help match you before the draw is made. Registration includes a tournament tee and a welcome coffee on Saturday morning.",
      prizeInfo: "Champions in each division receive a $150 pro shop credit and an engraved paddle plaque. Finalists receive $75 credit.",
      rulesInfo: "All matches are first to 11, win by 2, with a 15-point cap. Round-robin and pool standings use wins first, then point differential. The tournament director may re-seed a team only before its first match.",
      startDate: d("2027-01-16T00:00:00.000Z"), endDate: d("2027-01-18T00:00:00.000Z"),
      regOpensAt: d("2026-11-15T00:00:00.000Z"), regClosesAt: d("2027-01-10T23:59:00.000Z"),
      status: "PUBLISHED", venueName: "Baseline Athletic Club", address: "88 Water Street", city: "Brooklyn", state: "NY",
      prizePoolCents: 90000, ball: "Franklin X-40", contactName: "Mara Chen", contactEmail: "events@baselineathletic.com",
      contactPhone: "(718) 555-0134", registrationFeeCents: 2000, directorId: mara.id, isFeatured: true,
    },
  });

  const men40 = await prisma.division.create({
    data: {
      tournamentId: winter.id, name: "Men's Doubles 4.0 & Under", category: "DOUBLES", format: "ROUND_ROBIN",
      gender: "MENS", skillMin: 3.0, skillMax: 4.0, teamSize: 2, maxTeams: 8, entryFeeCents: 3500,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 1,
    },
  });
  const women40 = await prisma.division.create({
    data: {
      tournamentId: winter.id, name: "Women's Doubles 4.0 & Under", category: "DOUBLES", format: "SINGLE_ELIMINATION",
      gender: "WOMENS", skillMin: 3.0, skillMax: 4.0, teamSize: 2, maxTeams: 8, entryFeeCents: 3500,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 2,
    },
  });
  const mixed40 = await prisma.division.create({
    data: {
      tournamentId: winter.id, name: "Mixed Doubles 4.0 & Under", category: "MIXED", format: "POOL_PLAY",
      gender: "MIXED", skillMin: 3.0, skillMax: 4.0, teamSize: 2, maxTeams: 8, entryFeeCents: 3500,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 3,
    },
  });

  const lowMen = pool.filter((p) => p.gender === "MALE" && p.doubles <= 4.0);
  const lowWomen = pool.filter((p) => p.gender === "FEMALE" && p.doubles <= 4.0);
  const winterMenTeams = pickTeams({ count: 7, kind: "MENS", maxAvg: 4.0, exclude: new Set() });
  const winterWomenTeams = pickTeams({ count: 6, kind: "WOMENS", maxAvg: 4.0, sort: "desc" });
  const winterMixedTeams = pickTeams({ count: 9, kind: "MIXED", maxAvg: 4.0, firstTeam: [alexPlayer, lowWomen.find((p) => p.doubles === 3.75) || lowWomen[0]] });

  // Sanity: low-rated pools exist for the generated structure.
  if (lowMen.length < 14 || lowWomen.length < 12) throw new Error("Seed rating pool is smaller than expected.");

  const winterFee = winter.registrationFeeCents + men40.entryFeeCents;
  const menTeamNames = [null, "Kings County Kitchen", null, "Prospect Park Paddle Co.", null, null, null];
  for (let i = 0; i < winterMenTeams.length; i++) {
    const [a, b] = winterMenTeams[i];
    await addTournamentEntry({
      tournamentId: winter.id, tournamentName: winter.name, divisionId: men40.id, divisionName: men40.name,
      primary: a, partner: b, seed: i + 1, feeCents: winter.registrationFeeCents + men40.entryFeeCents,
      status: i === 6 ? "PENDING_PAYMENT" : "CONFIRMED", teamName: menTeamNames[i],
    });
  }
  for (let i = 0; i < winterWomenTeams.length; i++) {
    const [a, b] = winterWomenTeams[i];
    await addTournamentEntry({
      tournamentId: winter.id, tournamentName: winter.name, divisionId: women40.id, divisionName: women40.name,
      primary: a, partner: b, seed: i + 1, feeCents: winter.registrationFeeCents + women40.entryFeeCents,
      status: "CONFIRMED", teamName: i === 0 ? "Brooklyn Bookworms" : null,
    });
  }
  for (let i = 0; i < winterMixedTeams.length; i++) {
    const [a, b] = winterMixedTeams[i];
    const names = [null, "Third Shot Society", null, null, "Dink Tank", null, null, null, null];
    await addTournamentEntry({
      tournamentId: winter.id, tournamentName: winter.name, divisionId: mixed40.id, divisionName: mixed40.name,
      primary: a, partner: b, seed: i + 1, feeCents: winter.registrationFeeCents + mixed40.entryFeeCents,
      status: i === 8 ? "WAITLISTED" : "CONFIRMED", teamName: names[i], // first team is Alex + partner
    });
  }
  void winterFee;

  // Harvest Classic — completed single elimination, double elimination and round robin.
  const harvest = await prisma.tournament.create({
    data: {
      clubId: baseline.id, slug: "harvest-classic-2026", name: "Harvest Classic 2026",
      summary: "Our fall signature event. Full draws, packed courts and a Sunday finish under the lights.",
      description: "The 2026 Harvest Classic brought 30 teams to Baseline for a full weekend of bracket play. Men's Open ran a double-elimination draw with a dramatic grand-final reset, while the mixed and women's divisions ran pool and round-robin formats.",
      prizeInfo: "Men's Open champions: $500 team prize and a spot on the Baseline wall of champions.",
      rulesInfo: "First to 11, win by 2, 15-point cap. Double elimination: grand final reset if the losers-bracket finalist wins the first final.",
      startDate: d("2026-11-14T00:00:00.000Z"), endDate: d("2026-11-15T00:00:00.000Z"),
      regClosesAt: d("2026-11-08T23:59:00.000Z"), status: "COMPLETED", venueName: "Baseline Athletic Club",
      address: "88 Water Street", city: "Brooklyn", state: "NY", prizePoolCents: 120000, ball: "Franklin X-40",
      contactName: "Theo Brooks", contactEmail: "tournaments@baselineathletic.com", contactPhone: "(718) 555-0134",
      registrationFeeCents: 1500, directorId: theo.id, isFeatured: false,
    },
  });
  const harvestMixed = await prisma.division.create({
    data: {
      tournamentId: harvest.id, name: "Mixed Doubles 4.0 & Under", category: "MIXED", format: "SINGLE_ELIMINATION",
      gender: "MIXED", skillMin: 3.0, skillMax: 4.0, teamSize: 2, maxTeams: 8, entryFeeCents: 3000,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 1, status: "OPEN",
    },
  });
  const harvestMens = await prisma.division.create({
    data: {
      tournamentId: harvest.id, name: "Men's Open Doubles", category: "DOUBLES", format: "DOUBLE_ELIMINATION",
      gender: "MENS", teamSize: 2, maxTeams: 8, entryFeeCents: 4000,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 2, status: "OPEN",
    },
  });
  const harvestWomen = await prisma.division.create({
    data: {
      tournamentId: harvest.id, name: "Women's Doubles 4.0 & Under", category: "DOUBLES", format: "ROUND_ROBIN",
      gender: "WOMENS", skillMin: 3.0, skillMax: 4.0, teamSize: 2, maxTeams: 8, entryFeeCents: 3000,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 3, status: "OPEN",
    },
  });

  const harvestMixedTeams = pickTeams({ count: 8, kind: "MIXED", maxAvg: 4.0, sort: "desc" });
  const harvestMensTeams = pickTeams({ count: 8, kind: "MENS", sort: "desc" });
  const harvestWomenTeams = pickTeams({ count: 6, kind: "WOMENS", maxAvg: 4.0, sort: "desc" });

  for (let i = 0; i < harvestMixedTeams.length; i++) {
    const [a, b] = harvestMixedTeams[i];
    await addTournamentEntry({
      tournamentId: harvest.id, tournamentName: harvest.name, divisionId: harvestMixed.id, divisionName: harvestMixed.name,
      primary: a, partner: b, seed: i + 1, feeCents: harvest.registrationFeeCents + harvestMixed.entryFeeCents, status: "CONFIRMED",
    });
  }
  for (let i = 0; i < harvestMensTeams.length; i++) {
    const [a, b] = harvestMensTeams[i];
    await addTournamentEntry({
      tournamentId: harvest.id, tournamentName: harvest.name, divisionId: harvestMens.id, divisionName: harvestMens.name,
      primary: a, partner: b, seed: i + 1, feeCents: harvest.registrationFeeCents + harvestMens.entryFeeCents, status: "CONFIRMED",
      teamName: i === 0 ? "Harvest Hammers" : i === 1 ? "Park Slope Smash" : null,
    });
  }
  for (let i = 0; i < harvestWomenTeams.length; i++) {
    const [a, b] = harvestWomenTeams[i];
    await addTournamentEntry({
      tournamentId: harvest.id, tournamentName: harvest.name, divisionId: harvestWomen.id, divisionName: harvestWomen.name,
      primary: a, partner: b, seed: i + 1, feeCents: harvest.registrationFeeCents + harvestWomen.entryFeeCents, status: "CONFIRMED",
    });
  }

  await prisma.tournament.update({ where: { id: harvest.id }, data: { status: "IN_PROGRESS" } });
  const h1 = await generateTournamentDraw(harvestMixed.id);
  const h2 = await generateTournamentDraw(harvestMens.id);
  const h3 = await generateTournamentDraw(harvestWomen.id);
  await playOutDivision(harvestMixed.id);
  await playOutDivision(harvestMens.id);
  await playOutDivision(harvestWomen.id);
  await assignTournamentCourts(harvest.id, baseline.id, "2026-11-14T14:00:00.000Z");
  await prisma.tournament.update({ where: { id: harvest.id }, data: { status: "COMPLETED" } });
  console.log(`Harvest draws generated: ${h1.matches + h2.matches + h3.matches} matches`);

  // River City Round Robin — live with completed and upcoming matches.
  const river = await prisma.tournament.create({
    data: {
      clubId: baseline.id, slug: "river-city-round-robin", name: "River City Round Robin",
      summary: "A fast two-day round robin for open doubles teams. Every team plays five matches; top two on points take the podium.",
      description: "The River City Round Robin is built for teams that want games, not eliminations. Six open doubles teams meet once in a full round robin across Friday and Saturday. Follow the live standings and court assignments all weekend.",
      prizeInfo: "First place: $300 team prize. Second place: $150 pro shop credit.",
      rulesInfo: "One game to 11, win by 2, cap 15. Standings: match wins, then point differential, then points for.",
      startDate: d("2026-12-18T00:00:00.000Z"), endDate: d("2026-12-19T00:00:00.000Z"),
      regClosesAt: d("2026-12-15T23:59:00.000Z"), status: "IN_PROGRESS", venueName: "Baseline Athletic Club",
      address: "88 Water Street", city: "Brooklyn", state: "NY", prizePoolCents: 45000, ball: "Selkirk Pro S1",
      contactName: "Theo Brooks", contactEmail: "tournaments@baselineathletic.com", contactPhone: "(718) 555-0134",
      registrationFeeCents: 1000, directorId: theo.id,
    },
  });
  const riverOpen = await prisma.division.create({
    data: {
      tournamentId: river.id, name: "Open Doubles Round Robin", category: "DOUBLES", format: "ROUND_ROBIN",
      gender: "ANY", teamSize: 2, maxTeams: 8, entryFeeCents: 2500,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 1,
    },
  });
  const riverPartner = players.find((p) => p.gender === "MALE" && p.doubles >= 3.9) || players[0];
  const riverFirst = [alexPlayer, riverPartner];
  const riverTeams = pickTeams({ count: 6, kind: "ANY", firstTeam: riverFirst });
  const riverNames = ["Riverside Rallies", "Court Vision", "The Dink Dynasty", "Two Blind Mice", "Kitchen Nightmares", "Soft Hands Club"];
  for (let i = 0; i < riverTeams.length; i++) {
    const [a, b] = riverTeams[i];
    await addTournamentEntry({
      tournamentId: river.id, tournamentName: river.name, divisionId: riverOpen.id, divisionName: riverOpen.name,
      primary: a, partner: b, seed: i + 1, feeCents: river.registrationFeeCents + riverOpen.entryFeeCents,
      status: "CONFIRMED", teamName: riverNames[i],
    });
  }
  await generateTournamentDraw(riverOpen.id);
  const riverPlayed = await playOutDivision(riverOpen.id, { leaveScheduled: 999 - 7 });
  await assignTournamentCourts(river.id, baseline.id, "2026-12-18T23:30:00.000Z");
  // Put the remaining live matches on today's evening card.
  {
    const courts = await prisma.court.findMany({ where: { clubId: baseline.id, status: "ACTIVE" }, orderBy: { name: "asc" } });
    const remaining = await prisma.match.findMany({ where: { tournamentId: river.id, status: "SCHEDULED" }, orderBy: [{ round: "asc" }, { matchNumber: "asc" }] });
    for (let i = 0; i < remaining.length; i++) {
      await prisma.match.update({
        where: { id: remaining[i].id },
        data: {
          courtId: courts[i % 4].id,
          scheduledAt: new Date(d("2026-12-18T23:00:00.000Z").getTime() + Math.floor(i / 4) * 60 * 60 * 1000),
        },
      });
    }
  }
  console.log(`River City: played ${riverPlayed} of 15 matches`);

  // Summit Showdown — live pool play, 2 pools of 3, first three pool matches completed.
  const showdown = await prisma.tournament.create({
    data: {
      clubId: summit.id, slug: "summit-showdown", name: "Summit Showdown",
      summary: "Two pools, one playoff. Six open doubles teams battle for four semifinal places in Denver's last event of the year.",
      description: "The Summit Showdown uses a pool-play format: two pools of three teams play a round robin, then the top two from each pool move into a four-team playoff. Pool matches are live now — follow standings and see who clinches a semifinal spot.",
      prizeInfo: "Champions: $400 team prize and Summit season passes.",
      rulesInfo: "Pool and playoff matches are one game to 11, win by 2, cap 15. Pool ties break on point differential.",
      startDate: d("2026-12-27T00:00:00.000Z"), endDate: d("2026-12-28T00:00:00.000Z"),
      regClosesAt: d("2026-12-20T23:59:00.000Z"), status: "IN_PROGRESS", venueName: "Summit Dink Club",
      address: "2140 West 32nd Avenue", city: "Denver", state: "CO", prizePoolCents: 60000, ball: "Franklin X-40",
      contactName: "Dani Okafor", contactEmail: "events@summitdink.com", contactPhone: "(303) 555-0188",
      registrationFeeCents: 1500, directorId: dani.id,
    },
  });
  const showdownOpen = await prisma.division.create({
    data: {
      tournamentId: showdown.id, name: "Open Doubles — Pool Play", category: "DOUBLES", format: "POOL_PLAY",
      gender: "ANY", teamSize: 2, maxTeams: 8, entryFeeCents: 3000,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 1,
    },
  });
  const showdownTeams = pickTeams({ count: 6, kind: "ANY", sort: "desc" });
  const showdownNames = ["Mile High Dinkers", "LoDo Lobbers", "Pearl Street Paddlers", "RiNo Rallies", "Highland Heat", "Cherry Creek Aces"];
  for (let i = 0; i < showdownTeams.length; i++) {
    const [a, b] = showdownTeams[i];
    await addTournamentEntry({
      tournamentId: showdown.id, tournamentName: showdown.name, divisionId: showdownOpen.id, divisionName: showdownOpen.name,
      primary: a, partner: b, seed: i + 1, feeCents: showdown.registrationFeeCents + showdownOpen.entryFeeCents,
      status: "CONFIRMED", teamName: showdownNames[i],
    });
  }
  await generateTournamentDraw(showdownOpen.id, { poolCount: 2 });
  const showdownPlayed = await playOutDivision(showdownOpen.id, { leaveScheduled: 999 - 3 });
  {
    const courts = await prisma.court.findMany({ where: { clubId: summit.id, status: "ACTIVE" }, orderBy: { name: "asc" } });
    const remaining = await prisma.match.findMany({ where: { divisionId: showdownOpen.id, status: "SCHEDULED" }, orderBy: [{ round: "asc" }, { matchNumber: "asc" }] });
    for (let i = 0; i < remaining.length; i++) {
      await prisma.match.update({
        where: { id: remaining[i].id },
        data: { courtId: courts[i % 3].id, scheduledAt: new Date(d("2026-12-27T17:00:00.000Z").getTime() + Math.floor(i / 3) * 60 * 60 * 1000) },
      });
    }
  }
  console.log(`Summit Showdown: played ${showdownPlayed} pool matches`);

  // Palm Coast Open — upcoming tournament with open registration, no draw yet.
  const palmOpen = await prisma.tournament.create({
    data: {
      clubId: palm.id, slug: "palm-coast-open-2027", name: "Palm Coast Open 2027",
      summary: "Sunshine, sea breeze and four divisions of doubles on ten outdoor courts. Early-bird pricing ends January 15.",
      description: "The Palm Coast Open is our signature winter tournament. Mixed and women's doubles run on Saturday, with men's and open mixed on Sunday. Every team gets at least three games, and the championship court will host the finals under the lights.",
      prizeInfo: "Champions in each division receive a custom paddle cover and $200 in club credit.",
      rulesInfo: "Round robin: one game to 11, win by 2, cap 15. Top two teams in each division advance to a single-game final.",
      startDate: d("2027-02-20T00:00:00.000Z"), endDate: d("2027-02-21T00:00:00.000Z"),
      regOpensAt: d("2026-12-01T00:00:00.000Z"), regClosesAt: d("2027-02-12T23:59:00.000Z"),
      status: "PUBLISHED", venueName: "Palm Coast Pickleball", address: "450 Bayshore Drive Northeast",
      city: "St. Petersburg", state: "FL", prizePoolCents: 50000, ball: "Franklin X-40",
      contactName: "Sofia Marino", contactEmail: "events@palmcoastpickleball.com", contactPhone: "(727) 555-0119",
      registrationFeeCents: 1500, directorId: sofia.id,
    },
  });
  const palmMixed = await prisma.division.create({
    data: {
      tournamentId: palmOpen.id, name: "Mixed Doubles 4.0 & Under", category: "MIXED", format: "ROUND_ROBIN",
      gender: "MIXED", skillMin: 3.0, skillMax: 4.0, teamSize: 2, maxTeams: 8, entryFeeCents: 3000,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 1,
    },
  });
  const palmWomen = await prisma.division.create({
    data: {
      tournamentId: palmOpen.id, name: "Women's Doubles 4.0 & Under", category: "DOUBLES", format: "ROUND_ROBIN",
      gender: "WOMENS", skillMin: 3.0, skillMax: 4.0, teamSize: 2, maxTeams: 8, entryFeeCents: 3000,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, sortOrder: 2,
    },
  });
  const palmMixedTeams = pickTeams({ count: 4, kind: "MIXED", maxAvg: 4.0 });
  const palmWomenTeams = pickTeams({ count: 4, kind: "WOMENS", maxAvg: 4.0, sort: "desc" });
  for (let i = 0; i < palmMixedTeams.length; i++) {
    const [a, b] = palmMixedTeams[i];
    await addTournamentEntry({
      tournamentId: palmOpen.id, tournamentName: palmOpen.name, divisionId: palmMixed.id, divisionName: palmMixed.name,
      primary: a, partner: b, seed: i + 1, feeCents: palmOpen.registrationFeeCents + palmMixed.entryFeeCents, status: "CONFIRMED",
      teamName: i === 0 ? "Sunset Serves" : null,
    });
  }
  for (let i = 0; i < palmWomenTeams.length; i++) {
    const [a, b] = palmWomenTeams[i];
    await addTournamentEntry({
      tournamentId: palmOpen.id, tournamentName: palmOpen.name, divisionId: palmWomen.id, divisionName: palmWomen.name,
      primary: a, partner: b, seed: i + 1, feeCents: palmOpen.registrationFeeCents + palmWomen.entryFeeCents,
      status: i === 3 ? "PENDING_PAYMENT" : "CONFIRMED",
    });
  }

  // ---------------------------------------------------------------------------
  // Leagues
  // ---------------------------------------------------------------------------
  // 1. Brooklyn Doubles League — live season.
  const brooklynLeague = await prisma.league.create({
    data: {
      clubId: baseline.id, slug: "brooklyn-doubles-winter-2026", name: "Brooklyn Doubles League — Winter 2026",
      summary: "A five-week fixed-partner doubles season with promotion points and a live table.",
      description: "Six teams, five weeks, one table. Every Wednesday night teams meet once in a full round robin. Matches are one game to 11 with a 15-point cap, and the top team at the end of week five lifts the Baseline League Shield.",
      format: "FIXED_DOUBLES", gender: "ANY", skillLevel: "3.5–4.5", startDate: d("2026-11-18T00:00:00.000Z"),
      endDate: d("2026-12-23T00:00:00.000Z"), regClosesAt: d("2026-11-12T23:59:00.000Z"), feeCents: 9000,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, status: "IN_PROGRESS", venueName: "Baseline Athletic Club — Courts 1–3",
      city: "Brooklyn", state: "NY", isFeatured: true,
    },
  });
  const brooklynDiv = await prisma.leagueDivision.create({
    data: { leagueId: brooklynLeague.id, name: "Open Doubles", description: "Fixed-partner doubles, all genders.", teamSize: 2, maxTeams: 8, sortOrder: 1 },
  });
  const leaguePartner = players.find((p) => p.gender === "MALE" && p.doubles >= 4.0) || players[0];
  const brooklynTeams = pickTeams({ count: 6, kind: "ANY", firstTeam: [alexPlayer, leaguePartner] });
  const leagueTeamNames = ["Riverside Rallies", "Dink Responsibly", "Net Gains", "The Kitchen Sink", "Third Shot Club", "Volley Llamas"];
  for (let i = 0; i < brooklynTeams.length; i++) {
    const [a, b] = brooklynTeams[i];
    await addLeagueEntry({
      leagueId: brooklynLeague.id, leagueName: brooklynLeague.name, divisionId: brooklynDiv.id,
      divisionName: brooklynDiv.name, members: [a, b], seed: i + 1, teamName: leagueTeamNames[i], feeCents: brooklynLeague.feeCents,
    });
  }
  await generateLeagueSchedule(brooklynLeague.id, brooklynDiv.id);
  {
    const courts = await prisma.court.findMany({ where: { clubId: baseline.id, status: "ACTIVE" }, orderBy: { name: "asc" } });
    const matches = await prisma.match.findMany({ where: { leagueId: brooklynLeague.id, status: "SCHEDULED" }, orderBy: [{ round: "asc" }, { matchNumber: "asc" }] });
    for (let i = 0; i < Math.min(7, matches.length); i++) {
      await completeMatch(matches[i].id, [{ teamAScore: 11, teamBScore: 5 + ((i * 2) % 5) }], { notify: false });
    }
    const remaining = await prisma.match.findMany({ where: { leagueId: brooklynLeague.id, status: "SCHEDULED" }, orderBy: [{ round: "asc" }, { matchNumber: "asc" }] });
    for (let i = 0; i < remaining.length; i++) {
      const session = await prisma.leagueSession.findUnique({ where: { id: remaining[i].leagueSessionId! } });
      await prisma.match.update({
        where: { id: remaining[i].id },
        data: { courtId: courts[i % 3].id, scheduledAt: new Date(`${session!.date.toISOString().slice(0, 10)}T23:00:00.000Z`) },
      });
    }
  }

  // 2. Summit Wednesday Night League — schedule published, play starts in January.
  const summitLeague = await prisma.league.create({
    data: {
      clubId: summit.id, slug: "summit-wednesday-league", name: "Summit Wednesday Night League",
      summary: "Six teams, five Wednesday nights, one round-robin table. The club's most popular season.",
      description: "Wednesday nights at Summit belong to the league. Six fixed-partner teams meet once each week for five weeks. Scores are entered live by court staff; standings update the moment a match ends.",
      format: "ROUND_ROBIN", gender: "ANY", skillLevel: "3.5–4.5", startDate: d("2027-01-06T00:00:00.000Z"),
      endDate: d("2027-02-10T00:00:00.000Z"), regClosesAt: d("2026-12-30T23:59:00.000Z"), feeCents: 7500,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, status: "PUBLISHED", venueName: "Summit Dink Club — Courts 1–3",
      city: "Denver", state: "CO",
    },
  });
  const summitLeagueDiv = await prisma.leagueDivision.create({
    data: { leagueId: summitLeague.id, name: "Open Doubles", description: "Round-robin doubles for fixed teams.", teamSize: 2, maxTeams: 8, sortOrder: 1 },
  });
  const summitLeagueTeams = pickTeams({ count: 6, kind: "ANY", sort: "desc" });
  const summitLeagueNames = ["Dink Floyd", "Soft Game Social", "Highland Hitters", "The Drop Zone", "Denver Dinks", "Kitchen Confidential"];
  for (let i = 0; i < summitLeagueTeams.length; i++) {
    const [a, b] = summitLeagueTeams[i];
    await addLeagueEntry({
      leagueId: summitLeague.id, leagueName: summitLeague.name, divisionId: summitLeagueDiv.id,
      divisionName: summitLeagueDiv.name, members: [a, b], seed: i + 1, teamName: summitLeagueNames[i], feeCents: summitLeague.feeCents,
    });
  }
  await generateLeagueSchedule(summitLeague.id, summitLeagueDiv.id);
  {
    const courts = await prisma.court.findMany({ where: { clubId: summit.id, status: "ACTIVE" }, orderBy: { name: "asc" } });
    const matches = await prisma.match.findMany({ where: { leagueId: summitLeague.id }, orderBy: [{ round: "asc" }, { matchNumber: "asc" }] });
    for (let i = 0; i < matches.length; i++) {
      await prisma.match.update({ where: { id: matches[i].id }, data: { courtId: courts[i % 3].id } });
    }
  }

  // 3. Coastal Singles League — completed history with full standings.
  const coastalLeague = await prisma.league.create({
    data: {
      clubId: palm.id, slug: "coastal-singles-league-2026", name: "Coastal Singles League 2026",
      summary: "A completed fall singles season. Six players, five rounds and a down-to-the-last-game title race.",
      description: "The 2026 Coastal Singles League ran for five Thursday evenings. Every player met every other player once. The final table is archived here as part of Palm Coast Pickleball's league history.",
      format: "ROUND_ROBIN", gender: "ANY", skillLevel: "3.0–4.0", startDate: d("2026-09-10T00:00:00.000Z"),
      endDate: d("2026-10-15T00:00:00.000Z"), regClosesAt: d("2026-09-05T23:59:00.000Z"), feeCents: 5000,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, status: "COMPLETED", venueName: "Palm Coast Pickleball — Courts 7–8",
      city: "St. Petersburg", state: "FL",
    },
  });
  const coastalDiv = await prisma.leagueDivision.create({
    data: { leagueId: coastalLeague.id, name: "Open Singles", description: "Individual round robin.", teamSize: 1, maxTeams: 8, sortOrder: 1 },
  });
  const coastalSingles = pickTeams({ count: 6, kind: "SINGLES", sort: "desc" });
  {
    const sessions = [d("2026-09-10"), d("2026-09-17"), d("2026-09-24"), d("2026-10-01"), d("2026-10-08")];
    for (let i = 0; i < sessions.length; i++) {
      await prisma.leagueSession.create({
        data: { leagueId: coastalLeague.id, name: `Week ${i + 1}`, sessionNumber: i + 1, date: sessions[i], startTime: "18:30", endTime: "20:30", venue: "Palm Coast Pickleball — Courts 7–8", status: "COMPLETED" },
      });
    }
  }
  await prisma.league.update({ where: { id: coastalLeague.id }, data: { status: "IN_PROGRESS" } });
  for (let i = 0; i < coastalSingles.length; i++) {
    const p = coastalSingles[i][0];
    await addLeagueEntry({
      leagueId: coastalLeague.id, leagueName: coastalLeague.name, divisionId: coastalDiv.id,
      divisionName: coastalDiv.name, members: [p], seed: i + 1, feeCents: coastalLeague.feeCents,
    });
  }
  await generateLeagueSchedule(coastalLeague.id, coastalDiv.id);
  {
    let idx = 0;
    for (let guard = 0; guard < 30; guard++) {
      const next = await prisma.match.findFirst({ where: { leagueId: coastalLeague.id, status: "SCHEDULED" }, orderBy: [{ round: "asc" }, { matchNumber: "asc" }] });
      if (!next) break;
      await completeMatch(next.id, [{ teamAScore: 11, teamBScore: 5 + (idx % 5) }], { notify: false });
      idx += 1;
    }
    await prisma.leagueSession.updateMany({ where: { leagueId: coastalLeague.id }, data: { status: "COMPLETED" } });
    await prisma.league.update({ where: { id: coastalLeague.id }, data: { status: "COMPLETED" } });
  }

  // 4. Cedar Inter-Club League — teams of four with published schedule.
  const cedarLeague = await prisma.league.create({
    data: {
      clubId: cedar.id, slug: "cedar-inter-club-2027", name: "Cedar Inter-Club League 2027",
      summary: "Four clubs, four-player teams, one round-robin season. Home and away bragging rights on the line.",
      description: "The Cedar Inter-Club League brings together four area clubs for a Sunday afternoon round robin. Each roster carries four players and fields two doubles pairs per tie. The season runs for three match days in January and February.",
      format: "INTER_CLUB", gender: "ANY", skillLevel: "Open", startDate: d("2027-01-10T00:00:00.000Z"),
      endDate: d("2027-02-14T00:00:00.000Z"), regClosesAt: d("2026-12-31T23:59:00.000Z"), feeCents: 0,
      bestOf: 1, gamesTo: 11, winBy: 2, pointsCap: 15, status: "PUBLISHED", venueName: "Cedar Park Racquet Club — Courts 1–4",
      city: "Austin", state: "TX",
    },
  });
  const cedarDiv = await prisma.leagueDivision.create({
    data: { leagueId: cedarLeague.id, name: "Open Teams", description: "Four-player club rosters.", teamSize: 4, maxTeams: 6, sortOrder: 1 },
  });
  const cedarTeamNames = ["Cedar Smash", "Hill Country Dinks", "Lone Star Lobbers", "Austin Angles"];
  for (let i = 0; i < 4; i++) {
    const members = [pool[i * 4], pool[i * 4 + 1], pool[i * 4 + 2], pool[i * 4 + 3]];
    await addLeagueEntry({
      leagueId: cedarLeague.id, leagueName: cedarLeague.name, divisionId: cedarDiv.id, divisionName: cedarDiv.name,
      members, seed: i + 1, teamName: cedarTeamNames[i], feeCents: 0,
    });
  }
  await generateLeagueSchedule(cedarLeague.id, cedarDiv.id);
  {
    const courts = await prisma.court.findMany({ where: { clubId: cedar.id, status: "ACTIVE" }, orderBy: { name: "asc" } });
    const matches = await prisma.match.findMany({ where: { leagueId: cedarLeague.id }, orderBy: [{ round: "asc" }, { matchNumber: "asc" }] });
    for (let i = 0; i < matches.length; i++) {
      await prisma.match.update({ where: { id: matches[i].id }, data: { courtId: courts[i % 4].id } });
    }
  }

  // ---------------------------------------------------------------------------
  // Notifications for the demo player
  // ---------------------------------------------------------------------------
  await prisma.notification.createMany({
    data: [
      { userId: alex.id, type: "REGISTRATION", title: "You're in!", body: "Your place in River City Round Robin · Open Doubles Round Robin is confirmed.", link: "/my-tournaments", isRead: true, readAt: d("2026-12-11T16:00:00.000Z"), createdAt: d("2026-12-11T15:30:00.000Z") },
      { userId: alex.id, type: "MATCH", title: "Court assignment posted", body: "Riverside Rallies play at 6:00 PM on Court 1. Check in 15 minutes before your match.", link: "/my-matches", createdAt: d("2026-12-18T13:00:00.000Z") },
      { userId: alex.id, type: "EVENT", title: "Friday Night Open Play is tonight", body: "Your spot is confirmed. First serve at 6:00 PM on Courts 1–6 at Baseline Athletic Club.", link: `/events/${fridayOpen.id}`, createdAt: d("2026-12-18T09:00:00.000Z") },
      { userId: alex.id, type: "REGISTRATION", title: "You're on the Winter Open list", body: "Brooklyn Winter Open · Mixed Doubles 4.0 & Under. Your partner is confirmed.", link: "/my-tournaments", createdAt: d("2026-12-12T10:15:00.000Z") },
      { userId: mara.id, type: "SYSTEM", title: "New registration needs a partner", body: "A team in Brooklyn Winter Open is registered and waiting for a partner.", link: "/manage/tournaments", createdAt: d("2026-12-18T11:45:00.000Z") },
    ],
  });

  // ---------------------------------------------------------------------------
  // Contact messages
  // ---------------------------------------------------------------------------
  await prisma.contactMessage.createMany({
    data: [
      { name: "Priya Shah", email: "priya@riversidepickleball.org", subject: "Hosting a charity scramble", message: "We are planning a 32-team charity event in April and would love a walkthrough of the tournament tools, especially pool play and waitlists.", status: "NEW", createdAt: d("2026-12-17T16:20:00.000Z") },
      { name: "Tom Becker", email: "tom.becker@example.com", subject: "Moving our league online", message: "Our current league uses a spreadsheet for scores. Can ThirdShot handle six teams over eight weeks with court assignments?", status: "READ", createdAt: d("2026-12-15T13:05:00.000Z") },
    ],
  });

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  const [users, clubCount, tourneyCount, leagueCount, matchCount, paymentTotal] = await Promise.all([
    prisma.user.count(), prisma.club.count(), prisma.tournament.count(), prisma.league.count(), prisma.match.count(),
    prisma.payment.aggregate({ where: { status: "PAID" }, _sum: { amountCents: true } }),
  ]);
  console.log(`Seed complete: ${users} users, ${clubCount} clubs, ${tourneyCount} tournaments, ${leagueCount} leagues, ${matchCount} matches.`);
  console.log(`Paid revenue recorded: $${((paymentTotal._sum.amountCents || 0) / 100).toFixed(2)}`);
  console.log("Demo logins (password demo1234): admin@thirdshot.app, mara@thirdshot.app, staff@thirdshot.app, alex@thirdshot.app");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
