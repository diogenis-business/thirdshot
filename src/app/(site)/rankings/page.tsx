import Link from "next/link";
import { Award, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { fmtDate, fullName } from "@/lib/format";
import { disciplineRating, disciplineReliability, type RatingDiscipline } from "@/lib/ratings";
import { ratingSourceMode } from "@/lib/dupr";
import { Avatar, Badge, EmptyState, Tabs, firstParam } from "@/components/ui";
import { FilterBar } from "@/components/FilterBar";

export const metadata = {
  title: "Player rankings",
  description: "Pickleball doubles and singles player rankings by rating and match record.",
};

export default async function RankingsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const category = firstParam(sp.category) === "singles" ? "singles" : "doubles";
  const clubSlug = firstParam(sp.club) || "";

  const discipline: RatingDiscipline = category === "singles" ? "SINGLES" : "DOUBLES";
  const ratingSource = ratingSourceMode();
  const ratingHint =
    ratingSource === "dupr"
      ? "Ratings are the official DUPR doubles and singles ratings from connected DUPR accounts."
      : ratingSource === "demo"
        ? "Ratings are demo club ratings. The demo site does not call DUPR."
        : "DUPR is off, so official DUPR ratings are hidden. Club ratings stay on player profiles.";
  const rankingBasis =
    ratingSource === "dupr" ? "Official DUPR rating, then wins" : ratingSource === "demo" ? "Demo club rating, then wins" : "DUPR is off";
  const [clubs, matches, users] = await Promise.all([
    prisma.club.findMany({ where: { isPublished: true }, orderBy: { name: "asc" }, select: { slug: true, name: true, state: true } }),
    prisma.match.findMany({
      where: { status: "COMPLETED", winnerTeamId: { not: null } },
      select: {
        winnerTeamId: true,
        teamAId: true,
        teamBId: true,
        completedAt: true,
        teamA: { select: { members: { select: { userId: true } } } },
        teamB: { select: { members: { select: { userId: true } } } },
      },
    }),
    prisma.user.findMany({
      where: {
        isActive: true,
        ...(clubSlug ? { clubMemberships: { some: { status: "ACTIVE", club: { slug: clubSlug } } } } : {}),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        username: true,
        profile: { select: { avatarUrl: true, city: true, state: true, duprDoubles: true, duprSingles: true, duprReliability: true } },
        duprConnection: { select: { doublesRating: true, singlesRating: true, doublesReliability: true, singlesReliability: true } },
        clubMemberships: { where: { status: "ACTIVE" }, include: { club: { select: { name: true, slug: true } } }, take: 1 },
      },
    }),
  ]);

  const records = new Map<string, { wins: number; losses: number; lastPlayed: Date | null }>();
  for (const match of matches) {
    const aUsers = match.teamA?.members.map((m) => m.userId) || [];
    const bUsers = match.teamB?.members.map((m) => m.userId) || [];
    for (const userId of aUsers) {
      const rec = records.get(userId) || { wins: 0, losses: 0, lastPlayed: null };
      if (match.winnerTeamId === match.teamAId) rec.wins += 1;
      else rec.losses += 1;
      if (!rec.lastPlayed || (match.completedAt && match.completedAt > rec.lastPlayed)) rec.lastPlayed = match.completedAt;
      records.set(userId, rec);
    }
    for (const userId of bUsers) {
      const rec = records.get(userId) || { wins: 0, losses: 0, lastPlayed: null };
      if (match.winnerTeamId === match.teamBId) rec.wins += 1;
      else rec.losses += 1;
      if (!rec.lastPlayed || (match.completedAt && match.completedAt > rec.lastPlayed)) rec.lastPlayed = match.completedAt;
      records.set(userId, rec);
    }
  }

  const rows = users
    .flatMap((u) => {
      const source = { dupr: u.duprConnection, profile: u.profile };
      const rating = disciplineRating(source, discipline);
      if (rating == null) return [];
      const rec = records.get(u.id) || { wins: 0, losses: 0, lastPlayed: null };
      return [
        {
          user: u,
          rating,
          reliability: disciplineReliability(source, discipline),
          city: u.profile?.city ?? null,
          state: u.profile?.state ?? null,
          wins: rec.wins,
          losses: rec.losses,
          played: rec.wins + rec.losses,
          winPct: rec.wins + rec.losses > 0 ? rec.wins / (rec.wins + rec.losses) : 0,
          lastPlayed: rec.lastPlayed,
        },
      ];
    })
    .sort((a, b) => b.rating - a.rating || b.wins - a.wins || b.winPct - a.winPct || fullName(a.user).localeCompare(fullName(b.user)));

  const topThree = rows.slice(0, 3);
  const buildHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged = { category: category !== "doubles" ? category : undefined, club: clubSlug || undefined, ...overrides };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    const query = params.toString();
    return `/rankings${query ? `?${query}` : ""}`;
  };

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <span className="eyebrow">Player rankings</span>
          <h1>The ladder, live.</h1>
          <p>Ratings, wins and match records from across ThirdShot. Filter by discipline or drill into one club.</p>
          <div className="page-hero-stats">
            <div>
              <strong>{rows.length}</strong>
              <span>Rated {category} players</span>
            </div>
            <div>
              <strong>{matches.length}</strong>
              <span>Completed matches counted</span>
            </div>
            <div>
              <strong>{clubs.length}</strong>
              <span>Clubs to filter</span>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap overlap-top">
        <FilterBar
          action="/rankings"
          submitLabel="Apply"
          active={!!(clubSlug || category !== "doubles")}
          clearHref="/rankings"
          count={{ shown: rows.length, one: "rated player", many: "rated players" }}
          fields={[
            {
              type: "select",
              id: "rk-club",
              name: "club",
              label: "Club",
              defaultValue: clubSlug,
              options: [{ value: "", label: "All clubs" }, ...clubs.map((club) => ({ value: club.slug, label: `${club.name} · ${club.state}` }))],
            },
            {
              type: "select",
              id: "rk-category",
              name: "category",
              label: "Discipline",
              defaultValue: category,
              options: [
                { value: "doubles", label: "Doubles" },
                { value: "singles", label: "Singles" },
              ],
            },
            { type: "static", label: "Ranking basis", text: rankingBasis },
          ]}
        />

        <div className="row-between mb-3" style={{ flexWrap: "wrap" }}>
          <Tabs
            tabs={[
              { href: buildHref({ category: undefined }), label: "Doubles rankings", active: category === "doubles" },
              { href: buildHref({ category: "singles" }), label: "Singles rankings", active: category === "singles" },
            ]}
          />
        </div>

        {topThree.length > 0 ? (
          <div className="grid grid-3 mb-4">
            {topThree.map((row, index) => (
              <Link key={row.user.id} href={`/players/${row.user.username}`} className="card card-pad" style={{ display: "flex", gap: 14, alignItems: "center" }}>
                <div style={{ position: "relative" }}>
                  <Avatar person={row.user} size="lg" />
                  <span style={{ position: "absolute", right: -5, bottom: -5, width: 24, height: 24, borderRadius: 8, background: index === 0 ? "var(--lime)" : "var(--forest)", color: index === 0 ? "var(--lime-ink)" : "#fff", display: "grid", placeItems: "center", fontFamily: "var(--font-display)", fontSize: 12, fontWeight: 700, border: "2px solid #fff" }}>
                    {index + 1}
                  </span>
                </div>
                <div className="grow">
                  <div className="row" style={{ gap: 6 }}>
                    <strong style={{ fontFamily: "var(--font-display)", fontSize: 18, letterSpacing: "-0.02em" }}>{fullName(row.user)}</strong>
                    {index === 0 ? <Award size={15} style={{ color: "var(--clay)" }} /> : null}
                  </div>
                  <div className="small muted">
                    {row.city || "—"}{row.state ? `, ${row.state}` : ""} · @{row.user.username}
                  </div>
                  <div className="row-wrap mt-1" style={{ gap: 6 }}>
                    <Badge tone={index === 0 ? "lime" : "green"}>{row.rating.toFixed(2)} rating</Badge>
                    <Badge tone="neutral">{row.wins}–{row.losses}</Badge>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        ) : null}

        {rows.length > 0 ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 56 }}>Rank</th>
                  <th>Player</th>
                  <th>Club</th>
                  <th className="num">{category === "doubles" ? "Doubles" : "Singles"} rating</th>
                  <th className="num">Played</th>
                  <th className="num">Wins</th>
                  <th className="num">Losses</th>
                  <th className="num">Win %</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.user.id}>
                    <td>
                      <span className={`rank-num${index < 3 ? " top" : ""}`}>{index + 1}</span>
                    </td>
                    <td>
                      <Link href={`/players/${row.user.username}`} className="table-person">
                        <Avatar person={row.user} size="sm" />
                        <span>
                          <strong>{fullName(row.user)}</strong>
                          <span>
                            @{row.user.username}
                            {row.city ? ` · ${row.city}, ${row.state || ""}` : ""}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="small muted">{row.user.clubMemberships[0]?.club.name || "—"}</td>
                    <td className="num">
                      <strong>{row.rating.toFixed(2)}</strong>
                      {row.reliability ? <div className="tiny muted">Rel. {Math.round(row.reliability * 100)}%</div> : null}
                    </td>
                    <td className="num">{row.played}</td>
                    <td className="num">{row.wins}</td>
                    <td className="num">{row.losses}</td>
                    <td className="num">{row.played ? `${Math.round(row.winPct * 100)}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={<Trophy />} title="No rated players in this view" action={<Link href="/rankings" className="btn btn-primary btn-sm">Remove filters</Link>}>
            {ratingSource === "dupr"
              ? "Try another club or discipline. Ratings appear here when players connect their DUPR account."
              : ratingSource === "demo"
                ? "Try another club or discipline. Demo club ratings appear here for players with a rating."
                : "Try another club or discipline. DUPR is off, so no official ratings show."}
          </EmptyState>
        )}

        <p className="small muted mt-3">
          {ratingHint} Win and loss totals come from completed matches on ThirdShot. Last completed match in this dataset: {matches[0]?.completedAt ? fmtDate(matches[0].completedAt, "long") : "—"}.
        </p>
        <div style={{ height: 24 }} />
      </div>
    </>
  );
}
