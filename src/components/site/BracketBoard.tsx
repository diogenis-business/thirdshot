import Link from "next/link";
import { Trophy } from "lucide-react";
import { fmtDateTime, label as pretty, roundTitle, teamDisplayName } from "@/lib/format";
import { computeEliminationResult, computeStandings } from "@/lib/standings";

type TeamLite = {
  id: string;
  name: string | null;
  seed?: number | null;
  members: Array<{ user: { firstName: string; lastName: string } }>;
};

type MatchLite = {
  id: string;
  bracketType: string;
  round: number;
  matchNumber: number;
  status: string;
  teamAId: string | null;
  teamBId: string | null;
  winnerTeamId: string | null;
  nextMatchId?: string | null;
  teamA: TeamLite | null;
  teamB: TeamLite | null;
  games: Array<{ teamAScore: number; teamBScore: number }>;
  scheduledAt?: Date | string | null;
  court?: { name: string } | null;
  poolName?: string | null;
};

export type BracketLite = {
  id: string;
  name: string;
  format: string;
  stage: string;
  poolName: string | null;
  sortOrder: number;
  matches: MatchLite[];
};

function seriesWins(match: MatchLite, side: "A" | "B") {
  return match.games.filter((g) => (side === "A" ? g.teamAScore > g.teamBScore : g.teamBScore > g.teamAScore)).length;
}

/** Score shown beside each team: game points for a one-game match, games won for a multi-game match. */
function teamScores(match: MatchLite) {
  if (match.games.length === 1) return { a: match.games[0].teamAScore, b: match.games[0].teamBScore };
  return { a: seriesWins(match, "A"), b: seriesWins(match, "B") };
}

function MatchCard({ match, totalRounds, manage }: { match: MatchLite; totalRounds: number; manage?: boolean }) {
  const { a: aScore, b: bScore } = teamScores(match);
  const played = match.status === "COMPLETED" && match.games.length > 0;
  const aWinner = match.winnerTeamId && match.winnerTeamId === match.teamAId;
  const bWinner = match.winnerTeamId && match.winnerTeamId === match.teamBId;
  const timeNote = match.scheduledAt ? fmtDateTime(match.scheduledAt) : null;
  const note = [match.court?.name, timeNote].filter(Boolean).join(" · ");

  const inner = (
    <div className="bracket-match">
      <div className="bracket-match-head">
        <span>{match.matchNumber > 0 ? `Match ${match.matchNumber}` : "Match"}</span>
        <span>{match.status === "CANCELLED" ? "Bye" : match.status === "IN_PROGRESS" ? "Live" : match.status === "SCHEDULED" ? pretty(match.status) : match.games.length > 1 ? match.games.map((g) => `${g.teamAScore}–${g.teamBScore}`).join(", ") : roundTitle(match.bracketType, match.round, totalRounds)}</span>
      </div>
      <div className={`bracket-team${aWinner ? " winner" : played && match.teamA ? " lost" : ""}${!match.teamA ? " tbd" : ""}`}>
        <span className="tname">
          {match.teamA ? (
            <>
              {match.teamA.seed ? <span className="muted">#{match.teamA.seed} </span> : null}
              {teamDisplayName(match.teamA)}
            </>
          ) : (
            "To be decided"
          )}
        </span>
        <span className="tscore">{played && match.teamA ? aScore : match.status === "CANCELLED" ? "—" : ""}</span>
      </div>
      <div className={`bracket-team${bWinner ? " winner" : played && match.teamB ? " lost" : ""}${!match.teamB ? " tbd" : ""}`}>
        <span className="tname">
          {match.teamB ? (
            <>
              {match.teamB.seed ? <span className="muted">#{match.teamB.seed} </span> : null}
              {teamDisplayName(match.teamB)}
            </>
          ) : (
            "To be decided"
          )}
        </span>
        <span className="tscore">{played && match.teamB ? bScore : match.status === "CANCELLED" ? "—" : ""}</span>
      </div>
      {note && match.status !== "COMPLETED" ? <div className="bracket-note">{note}</div> : null}
    </div>
  );

  if (manage) {
    return (
      <Link href={`/manage/matches/${match.id}`} style={{ display: "block" }} aria-label={`Manage match ${match.matchNumber}`}>
        {inner}
      </Link>
    );
  }
  return inner;
}

function RoundColumns({ matches, bracketType, manage }: { matches: MatchLite[]; bracketType: string; manage?: boolean }) {
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  const totalRounds = Math.max(...rounds);
  return (
    <div className="bracket-rounds">
      {rounds.map((round) => (
        <div className="bracket-round" key={round}>
          <div className="bracket-round-title">{roundTitle(bracketType, round, totalRounds)}</div>
          {matches
            .filter((m) => m.round === round)
            .sort((a, b) => a.matchNumber - b.matchNumber)
            .map((match) => (
              <MatchCard key={match.id} match={match} totalRounds={totalRounds} manage={manage} />
            ))}
        </div>
      ))}
    </div>
  );
}

function PoolTable({ title, matches, manage }: { title: string; matches: MatchLite[]; manage?: boolean }) {
  const teamMap = new Map<string, TeamLite>();
  for (const m of matches) {
    if (m.teamA) teamMap.set(m.teamA.id, m.teamA);
    if (m.teamB) teamMap.set(m.teamB.id, m.teamB);
  }
  const teams = [...teamMap.values()];
  const standings = computeStandings(teams, matches);

  return (
    <div className="bracket-block">
      <div className="bracket-head">
        <div>
          <h3>{title}</h3>
          <p>Round robin · top two advance when playoffs are generated</p>
        </div>
      </div>
      <div style={{ padding: "14px 18px 4px", overflowX: "auto" }}>
        <table className="standing-table" style={{ minWidth: 480 }}>
          <thead>
            <tr>
              <th>#</th>
              <th>Team</th>
              <th className="num">W</th>
              <th className="num">L</th>
              <th className="num">Pts for</th>
              <th className="num">Diff</th>
            </tr>
          </thead>
          <tbody>
            {standings.map((row) => (
              <tr key={row.teamId} className={row.rank <= 2 ? "qualify" : ""}>
                <td>
                  <span className={`rank-num${row.rank <= 2 ? " top" : ""}`}>{row.rank}</span>
                </td>
                <td>
                  <strong>{row.teamName}</strong>
                </td>
                <td className="num">{row.wins}</td>
                <td className="num">{row.losses}</td>
                <td className="num">{row.pointsFor}</td>
                <td className="num">{row.diff > 0 ? `+${row.diff}` : row.diff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="bracket-scroll" style={{ paddingTop: 14 }}>
        <div className="match-list">
          {[...matches]
            .sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber)
            .map((match) => {
              const { a: aScore, b: bScore } = teamScores(match);
              const played = match.status === "COMPLETED" && match.games.length > 0;
              const card = (
                <div className="match-item compact">
                  <div className="match-teams">
                    <div className={`match-team-line${match.winnerTeamId === match.teamAId ? " winner" : played ? " lost" : ""}`}>
                      <span>{match.teamA ? teamDisplayName(match.teamA) : "TBD"}</span>
                      <span className="score">{played ? aScore : ""}</span>
                    </div>
                    <div className={`match-team-line${match.winnerTeamId === match.teamBId ? " winner" : played ? " lost" : ""}`}>
                      <span>{match.teamB ? teamDisplayName(match.teamB) : "TBD"}</span>
                      <span className="score">{played ? bScore : ""}</span>
                    </div>
                  </div>
                  <div className="match-meta">
                    <span className="badge badge-neutral">Round {match.round}</span>
                    {match.court?.name ? <span className="badge badge-neutral">{match.court.name}</span> : null}
                  </div>
                </div>
              );
              return manage ? (
                <Link key={match.id} href={`/manage/matches/${match.id}`}>
                  {card}
                </Link>
              ) : (
                <div key={match.id}>{card}</div>
              );
            })}
        </div>
      </div>
    </div>
  );
}

/**
 * Render one bracket. Round robin and pool brackets show a standings table plus
 * match list. Elimination brackets show round columns, a grand final section
 * and a champion once the final is decided.
 */
export function BracketBoard({ bracket, manage }: { bracket: BracketLite; manage?: boolean }) {
  const isTable =
    bracket.stage === "POOL" ||
    bracket.format === "ROUND_ROBIN" ||
    (bracket.matches.some((m) => m.bracketType === "POOL") && !bracket.matches.some((m) => m.bracketType === "WINNERS"));
  if (isTable) {
    return <PoolTable title={bracket.stage === "POOL" ? bracket.poolName || bracket.name : bracket.name} matches={bracket.matches} manage={manage} />;
  }

  const winners = bracket.matches.filter((m) => m.bracketType === "WINNERS");
  const losers = bracket.matches.filter((m) => m.bracketType === "LOSERS");
  const grand = bracket.matches
    .filter((m) => m.bracketType === "GRAND_FINAL" || m.bracketType === "GRAND_FINAL_RESET")
    .sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber);
  const result = computeEliminationResult(bracket.matches);

  return (
    <div className="bracket-block">
      <div className="bracket-head">
        <div>
          <h3>{bracket.name}</h3>
          <p>{bracket.format === "DOUBLE_ELIMINATION" ? "Double elimination · winners, losers and grand final" : bracket.stage === "PLAYOFF" ? "Playoff bracket" : "Single elimination"}</p>
        </div>
        {manage ? <span className="small muted">Select a match to update its score or court</span> : null}
      </div>
      {result.champion ? (
        <div className="bracket-champion">
          <Trophy />
          <span>
            Champion: <strong>{teamDisplayName(result.champion)}</strong>
            {result.runnerUp ? <span> · Runner-up: {teamDisplayName(result.runnerUp)}</span> : null}
          </span>
        </div>
      ) : null}
      <div className="bracket-scroll">
        {winners.length > 0 ? <RoundColumns matches={winners} bracketType="WINNERS" manage={manage} /> : null}
        {losers.length > 0 ? (
          <div style={{ marginTop: 22 }}>
            <div className="eyebrow mb-2">Losers bracket</div>
            <RoundColumns matches={losers} bracketType="LOSERS" manage={manage} />
          </div>
        ) : null}
        {grand.length > 0 ? (
          <div style={{ marginTop: 22 }}>
            <div className="eyebrow mb-2">Grand final{grand.length > 1 ? " & reset" : ""}</div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              {grand.map((match) => (
                <div key={match.id} style={{ width: 240 }}>
                  <RoundColumns matches={[match]} bracketType="GRAND_FINAL" manage={manage} />
                </div>
              ))}
            </div>
          </div>
        ) : null}
        {winners.length === 0 && losers.length === 0 && grand.length === 0 ? (
          <p className="small muted">No matches have been generated for this bracket yet.</p>
        ) : null}
      </div>
    </div>
  );
}
