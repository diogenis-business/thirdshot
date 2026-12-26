import { prisma } from "@/lib/db";
import { buildIcs, type CalendarEventInput } from "@/lib/calendar";

export const dynamic = "force-dynamic";

// Same statuses that show on the public tournament and league pages.
const PUBLIC_STATUSES = ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"];

function startOfTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function short(text: string, size = 300): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > size ? `${clean.slice(0, size - 1).trimEnd()}…` : clean;
}

/** Calendar file (.ics) with a club's upcoming club events, tournaments and leagues. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const today = startOfTodayUtc();
  const club = await prisma.club.findUnique({
    where: { slug },
    include: {
      events: {
        where: { published: true, endsAt: { gte: new Date() } },
        orderBy: { startsAt: "asc" },
      },
      tournaments: {
        where: { status: { in: PUBLIC_STATUSES }, endDate: { gte: today } },
        orderBy: { startDate: "asc" },
      },
      leagues: {
        where: { status: { in: PUBLIC_STATUSES }, endDate: { gte: today } },
        orderBy: { startDate: "asc" },
      },
    },
  });

  if (!club || !club.isPublished) {
    return new Response("Club calendar not found.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const host = forwardedHost ?? "localhost:3000";
  const proto = request.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const appUrl = process.env.APP_URL?.trim();
  const base = (appUrl || `${proto}://${host}`).replace(/\/+$/, "");

  const clubPlace = `${club.name}, ${club.address}, ${club.city}, ${club.state} ${club.zip}`;
  const events: CalendarEventInput[] = [];

  for (const event of club.events) {
    events.push({
      uid: `event-${event.id}@thirdshot.app`,
      title: event.title,
      start: event.startsAt,
      end: event.endsAt,
      allDay: false,
      location: event.venue ? `${event.venue}, ${club.city}, ${club.state}` : clubPlace,
      description: short(event.description),
      url: `${base}/events/${event.id}`,
    });
  }

  for (const tournament of club.tournaments) {
    events.push({
      uid: `tournament-${tournament.id}@thirdshot.app`,
      title: tournament.name,
      start: tournament.startDate,
      end: tournament.endDate,
      allDay: true,
      location: [tournament.venueName || club.name, tournament.address, `${tournament.city}, ${tournament.state}`]
        .filter(Boolean)
        .join(", "),
      description: short(tournament.description || tournament.summary || ""),
      url: `${base}/tournaments/${tournament.slug}`,
    });
  }

  for (const league of club.leagues) {
    events.push({
      uid: `league-${league.id}@thirdshot.app`,
      title: league.name,
      start: league.startDate,
      end: league.endDate,
      allDay: true,
      location: [league.venueName || club.name, `${league.city}, ${league.state}`].filter(Boolean).join(", "),
      description: short(league.description || league.summary || ""),
      url: `${base}/leagues/${league.slug}`,
    });
  }

  events.sort((a, b) => a.start.getTime() - b.start.getTime());
  const body = buildIcs(`${club.name} · ThirdShot`, events);
  const filename = `${club.slug.replace(/[^A-Za-z0-9_-]/g, "") || "club"}-calendar.ics`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "public, max-age=0, s-maxage=300",
      "X-PUBLISHED-TTL": "PT1H",
    },
  });
}
