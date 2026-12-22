import Link from "next/link";
import { ArrowRight, CalendarDays, Swords, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateTime, teamName } from "@/lib/format";
import { eventLink, matchPerspective, playerMatchInclude, playerMatchWhere, type PlayerMatch } from "@/lib/player";
import { Badge, EmptyState, Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";

export const metadata = { title: "My matches" };

function MatchRow({ match, userId }: { match: PlayerMatch; userId: string }) {
  const p = matchPerspective(match, userId);
  const completed = match.status === "COMPLETED";
  const eventStatus = match.tournament?.status ?? match.league?.status ?? "";
  const canEnterScore =
    !completed &&
    match.status !== "CANCELLED" &&
    !!match.teamAId &&
    !!match.teamBId &&
    ["PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS"].includes(eventStatus);
  const games = match.games;
  return (
    <div className="card card-pad" style={{ padding: "15px 17px" }}>
      <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          {completed ? (
            <Badge tone={p.won ? "green" : "red"}>{p.won ? "Win" : "Loss"}</Badge>
          ) : (
            <StatusBadge status={match.status} />
          )}
          <div>
            <strong style={{ display: "block", fontSize: 15 }}>
              {teamName(p.myTeam)} <span className="muted" style={{ fontWeight: 500 }}>vs</span> {teamName(p.oppTeam)}
            </strong>
            <div className="small muted" style={{ marginTop: 2 }}>
              {match.tournament ? match.tournament.name : match.league ? match.league.name : "Match"}
              {match.roundName ? ` · ${match.roundName}` : match.poolName ? ` · ${match.poolName}` : ""}
              {match.division?.name || match.leagueDivision?.name ? ` · ${match.division?.name || match.leagueDivision?.name}` : ""}
              {match.bracket ? ` · ${match.bracket.name}` : ""}
            </div>
            <div className="small muted" style={{ marginTop: 2 }}>
              {match.scheduledAt ? fmtDateTime(match.scheduledAt) : "Time to be announced"}
              {match.court ? ` · ${match.court.name}` : ""}
              {match.session ? ` · ${match.session.name}` : ""}
              {completed && match.completedAt ? ` · Completed ${fmtDate(match.completedAt, "short")}` : ""}
            </div>
          </div>
        </div>
        <div className="row-wrap" style={{ alignItems: "center" }}>
          {games.length > 0 ? (
            <div className="row" style={{ gap: 5 }}>
              {games.map((g) => {
                const myScore = p.inA ? g.teamAScore : g.teamBScore;
                const oppScore = p.inA ? g.teamBScore : g.teamAScore;
                return (
                  <span key={g.id} className="code-chip" style={{ background: myScore > oppScore ? "#e9f5ef" : "#f4f1ee" }}>
                    {myScore}–{oppScore}
                  </span>
                );
              })}
            </div>
          ) : null}
          {canEnterScore ? (
            <Link href={`/my-matches/${match.id}/score`} className="btn btn-primary btn-sm">
              Enter score <ArrowRight size={13} />
            </Link>
          ) : null}
          <Link href={eventLink(match)} className="btn btn-outline btn-sm">
            {match.tournament ? "Bracket" : "Schedule"} <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}

export default async function MyMatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/my-matches");
  const where = playerMatchWhere(user.id);
  const [upcoming, completed] = await Promise.all([
    prisma.match.findMany({
      where: { AND: [where, { status: { in: ["SCHEDULED", "IN_PROGRESS"] }, teamAId: { not: null }, teamBId: { not: null } }] },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
      include: playerMatchInclude,
    }),
    prisma.match.findMany({
      where: { AND: [where, { status: "COMPLETED" }] },
      orderBy: [{ completedAt: "desc" }, { matchNumber: "desc" }],
      include: playerMatchInclude,
    }),
  ]);

  const wins = completed.filter((m) => matchPerspective(m, user.id).won).length;
  const losses = completed.length - wins;

  return (
    <>
      <PageHead
        eyebrow="My matches"
        title="Match schedule & results"
        description="Tournament and league matches for every team you play on."
        actions={
          <Link href="/tournaments" className="btn btn-primary btn-sm">
            Find an event
          </Link>
        }
      />

      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stat-grid mb-3" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        <StatCard label="Upcoming" value={upcoming.length} hint="Scheduled and live matches" icon={<CalendarDays />} tone="accent" />
        <StatCard label="Record" value={`${wins}–${losses}`} hint="Wins–losses across all completed matches" icon={<Trophy />} />
        <StatCard label="Win rate" value={completed.length ? `${Math.round((wins / completed.length) * 100)}%` : "—"} hint={`${completed.length} completed match${completed.length === 1 ? "" : "es"}`} icon={<Swords />} tone="lime" />
      </div>

      <div className="stack-lg">
        <section>
          <div className="section-head" style={{ marginBottom: 12 }}>
            <h2 style={{ fontSize: 22 }}>Upcoming &amp; live <span className="badge badge-neutral">{upcoming.length}</span></h2>
            <p>Matches with both teams assigned. When your match is ready, tap Enter score to send the result from your phone. Only the organizer can change a final score.</p>
          </div>
          {upcoming.length === 0 ? (
            <div className="card card-pad-lg">
              <EmptyState icon={<CalendarDays />} title="No upcoming matches" action={<Link href="/tournaments" className="btn btn-primary btn-sm">Browse tournaments</Link>}>
                Once you are entered in a draw or league schedule, your matches appear here with their court and time.
              </EmptyState>
            </div>
          ) : (
            <div className="stack">
              {upcoming.map((m) => (
                <MatchRow key={m.id} match={m} userId={user.id} />
              ))}
            </div>
          )}
        </section>

        <section>
          <div className="section-head" style={{ marginBottom: 12 }}>
            <h2 style={{ fontSize: 22 }}>Completed <span className="badge badge-neutral">{completed.length}</span></h2>
            <p>Final scores entered by players or the organizer. Game scores read from your team&apos;s side first.</p>
          </div>
          {completed.length === 0 ? (
            <div className="card card-pad-lg">
              <EmptyState icon={<Trophy />} title="No completed matches yet">
                When your first match is scored, the result and game scores will show up here.
              </EmptyState>
            </div>
          ) : (
            <div className="stack">
              {completed.map((m) => (
                <MatchRow key={m.id} match={m} userId={user.id} />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
