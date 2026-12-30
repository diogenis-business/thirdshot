import Link from "next/link";
import { Trophy } from "lucide-react";
import { diffPct, fmtDateTime, label as pretty, roundTitle, teamDisplayName } from "@/lib/format";
import { disciplineRating } from "@/lib/ratings";
import { ratingSourceMode } from "@/lib/dupr";
import { playoffSeedMap } from "@/lib/bracket-plans";
import { buildKnockoutTree, type KnockoutNode } from "@/lib/bracket-tree";
import { computeEliminationResult, computeStandings } from "@/lib/standings";
import { PoolMatchesToggle } from "@/components/client/PoolMatchesToggle";

type PlayerLite = {
  firstName: string;
  lastName: string;
  duprConnection?: { doublesRating?: number | null; singlesRating?: number | null } | null;
  profile?: { duprDoubles?: number | null; duprSingles?: number | null } | null;
};

type TeamLite = {
  id: string;
  name: string | null;
  seed?: number | null;
  members: Array<{ user: PlayerLite }>;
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

/** A bye card: an auto-cancelled slot, or a slot a team advanced from with no games played. */
function isBye(match: MatchLite) {
  if (match.status === "CANCELLED") return true;
  return match.status === "COMPLETED" && match.games.length === 0;
}

type TeamState = "" | "winner" | "lost" | "tbd";

function TeamRow({
  team,
  seed,
  score,
  state,
  singles,
}: {
  team: TeamLite | null;
  seed?: number | null;
  score: number | null;
  state: TeamState;
  singles?: boolean;
}) {
  const players = (team?.members ?? []).map((m, i) => ({
    key: i,
    name: `${m.user.firstName || ""} ${m.user.lastName || ""}`.trim(),
    rating: disciplineRating({ dupr: m.user.duprConnection, profile: m.user.profile }, singles ? "SINGLES" : "DOUBLES"),
  }));
  const nickname = team?.name?.trim() || null;
  const ratingTooltipLabel = ratingSourceMode() === "dupr" ? "DUPR rating" : "club rating";
  const fallback = team && !nickname && players.length === 0 ? teamDisplayName(team) : null;
  const label = seed ?? team?.seed ?? null;

  return (
    <div className={`bracket-team${state ? ` ${state}` : ""}`}>
      {team && label ? (
        <span className="bracket-seed">Seed {label}</span>
      ) : (
        <span className="bracket-seed none" aria-hidden="true" />
      )}
      <div className="bracket-players">
        {!team ? (
          <span className="bracket-player">
            <span className="pname">To be decided</span>
          </span>
        ) : (
          <>
            {nickname ? <span className="bracket-team-name">{nickname}</span> : null}
            {players.length > 0 ? (
              players.map((p) => (
                <span className="bracket-player" key={p.key}>
                  <span className="pname">{p.name || "Player"}</span>
                  {p.rating != null ? (
                    <span
                      className="bracket-rating"
                      title={`${singles ? "Singles" : "Doubles"} ${ratingTooltipLabel} ${p.rating.toFixed(2)}`}
                    >
                      {p.rating.toFixed(2)}
                    </span>
                  ) : null}
                </span>
              ))
            ) : (
              <span className="bracket-player">
                <span className="pname">{fallback || "Player"}</span>
              </span>
            )}
          </>
        )}
      </div>
      <span className="tscore">{score != null ? score : ""}</span>
    </div>
  );
}

function MatchCard({
  match,
  seeds,
  manage,
  singles,
}: {
  match: MatchLite;
  totalRounds: number;
  seeds?: Map<string, number> | null;
  manage?: boolean;
  singles?: boolean;
}) {
  const { a: aScore, b: bScore } = teamScores(match);
  const played = match.status === "COMPLETED" && match.games.length > 0;
  const aWinner = match.winnerTeamId && match.winnerTeamId === match.teamAId;
  const bWinner = match.winnerTeamId && match.winnerTeamId === match.teamBId;
  const timeNote = match.scheduledAt ? fmtDateTime(match.scheduledAt) : null;
  const statusLabel = match.status === "IN_PROGRESS" ? "Live" : match.status === "SCHEDULED" ? pretty(match.status) : null;
  const details =
    match.status === "COMPLETED"
      ? match.games.length > 1
        ? match.games.map((g) => `${g.teamAScore}–${g.teamBScore}`).join(", ")
        : null
      : [statusLabel, match.court?.name, timeNote].filter(Boolean).join(" · ") || null;

  const aState: TeamState = aWinner ? "winner" : played && match.teamA ? "lost" : !match.teamA ? "tbd" : "";
  const bState: TeamState = bWinner ? "winner" : played && match.teamB ? "lost" : !match.teamB ? "tbd" : "";

  // Pool playoff cards show the playoff seed from the pool standings; other
  // brackets keep the entry seed.
  const seedFor = (team: TeamLite | null) => (team && seeds ? seeds.get(team.id) ?? team.seed ?? null : null);
  const inner = (
    <div className="bracket-match">
      <TeamRow team={match.teamA} seed={seedFor(match.teamA)} score={played && match.teamA ? aScore : null} state={aState} singles={singles} />
      <TeamRow team={match.teamB} seed={seedFor(match.teamB)} score={played && match.teamB ? bScore : null} state={bState} singles={singles} />
      {details ? <div className="bracket-note">{details}</div> : null}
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

function RoundColumns({
  matches,
  bracketType,
  seeds,
  manage,
  singles,
}: {
  matches: MatchLite[];
  bracketType: string;
  seeds?: Map<string, number> | null;
  manage?: boolean;
  singles?: boolean;
}) {
  const allRounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  const totalRounds = allRounds.length > 0 ? Math.max(...allRounds) : 0;
  const shown = matches.filter((m) => !isBye(m));
  const rounds = allRounds.filter((round) => shown.some((m) => m.round === round));
  return (
    <div className="bracket-rounds">
      {rounds.map((round) => (
        <div className="bracket-round" key={round}>
          <div className="bracket-round-title">{roundTitle(bracketType, round, totalRounds)}</div>
          {shown
            .filter((m) => m.round === round)
            .sort((a, b) => a.matchNumber - b.matchNumber)
            .map((match) => (
              <MatchCard key={match.id} match={match} totalRounds={totalRounds} seeds={seeds} manage={manage} singles={singles} />
            ))}
        </div>
      ))}
    </div>
  );
}

/**
 * One card of a knockout tree. A branch holds the feeders on the left and the
 * card that they feed on the right, centered on the feeder group. Lines are
 * drawn with CSS (see .bracket-tree rules in globals.css).
 */
function TreeNode({
  node,
  totalRounds,
  seeds,
  manage,
  singles,
}: {
  node: KnockoutNode<MatchLite>;
  totalRounds: number;
  seeds?: Map<string, number> | null;
  manage?: boolean;
  singles?: boolean;
}) {
  const card = (
    <div className="bracket-tree-card">
      <MatchCard match={node.match} totalRounds={totalRounds} seeds={seeds} manage={manage} singles={singles} />
    </div>
  );
  if (node.feeders.length === 0) return <div className="bracket-tree-leaf">{card}</div>;
  return (
    <div className="bracket-tree-branch">
      <div className="bracket-tree-children" data-feeders={node.feeders.length}>
        {node.feeders.map((feeder) => (
          <TreeNode key={feeder.match.id} node={feeder} totalRounds={totalRounds} seeds={seeds} manage={manage} singles={singles} />
        ))}
      </div>
      {card}
    </div>
  );
}

/**
 * Knockout tree for a winners bracket or pool playoff: each next-round card is
 * centered between its two feeder cards and thin lines join the cards. Bye
 * cards are left out, so a card with one feeder gets a straight line.
 */
function TreeColumns({
  matches,
  bracketType,
  seeds,
  manage,
  singles,
}: {
  matches: MatchLite[];
  bracketType: string;
  seeds?: Map<string, number> | null;
  manage?: boolean;
  singles?: boolean;
}) {
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  const totalRounds = rounds.length > 0 ? Math.max(...rounds) : 0;
  const shown = matches.filter((m) => !isBye(m));
  const shownRounds = rounds.filter((round) => shown.some((m) => m.round === round));
  const roots = buildKnockoutTree(shown);
  if (roots.length === 0) return null;
  return (
    <div className="bracket-elim-tree">
      <div className="bracket-tree-heads">
        {shownRounds.map((round) => (
          <div className="bracket-round-title" key={round}>
            {roundTitle(bracketType, round, totalRounds)}
          </div>
        ))}
      </div>
      <div className="bracket-tree">
        {roots.map((root) => (
          <TreeNode key={root.match.id} node={root} totalRounds={totalRounds} seeds={seeds} manage={manage} singles={singles} />
        ))}
      </div>
    </div>
  );
}

function PoolTable({
  title,
  matches,
  manage,
  qualifiers = 2,
  playoffStarted = false,
}: {
  title: string;
  matches: MatchLite[];
  manage?: boolean;
  qualifiers?: number | "choice";
  playoffStarted?: boolean;
}) {
  const teamMap = new Map<string, TeamLite>();
  for (const m of matches) {
    if (m.teamA) teamMap.set(m.teamA.id, m.teamA);
    if (m.teamB) teamMap.set(m.teamB.id, m.teamB);
  }
  const teams = [...teamMap.values()];
  const standings = computeStandings(teams, matches);
  // Teams at or above this rank advance. Until the playoff is generated the
  // public page cannot know the choice between top 2 and top 4, so it marks top 2.
  const cut = qualifiers === "choice" ? 2 : qualifiers;
  const subtitle =
    qualifiers === "choice"
      ? "Round robin · top 2 or top 4 from each pool advance when playoffs are generated"
      : `Round robin · top ${qualifiers} advance${playoffStarted ? " to the playoff" : " when playoffs are generated"}`;

  const table = (
    <div style={{ padding: "14px 18px 4px", overflowX: "auto" }}>
      <table className="standing-table pool-table" style={{ minWidth: 520 }}>
        <thead>
          <tr>
            <th>#</th>
            <th>Team</th>
            <th className="num">W</th>
            <th className="num">L</th>
            <th className="num" title="Points for">PF</th>
            <th className="num" title="Points against">PA</th>
            <th className="num">Diff</th>
            <th className="num">Diff %</th>
          </tr>
        </thead>
        <tbody>
          {standings.map((row) => (
            <tr key={row.teamId} className={row.rank <= cut ? "qualify" : ""}>
              <td>
                <span className={`rank-num${row.rank <= cut ? " top" : ""}`}>{row.rank}</span>
              </td>
              <td>
                <strong>{row.teamName}</strong>
              </td>
              <td className="num">{row.wins}</td>
              <td className="num">{row.losses}</td>
              <td className="num">{row.pointsFor}</td>
              <td className="num">{row.pointsAgainst}</td>
              <td className="num">{row.diff > 0 ? `+${row.diff}` : row.diff}</td>
              <td className="num">{diffPct(row.pointsFor, row.pointsAgainst)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const matchList = [...matches]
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
    });

  return (
    <div className="bracket-block">
      <PoolMatchesToggle title={title} subtitle={subtitle} matchCount={matches.length} table={table} matches={matchList} />
    </div>
  );
}

/**
 * Render one bracket. Round robin and pool brackets show a standings table plus
 * match list. Elimination brackets show round columns, a grand final section
 * and a champion once the final is decided. Bye cards are left out.
 */
export function BracketBoard({
  bracket,
  manage,
  singles,
  qualifiers,
  playoffStarted,
}: {
  bracket: BracketLite;
  manage?: boolean;
  singles?: boolean;
  qualifiers?: number | "choice";
  playoffStarted?: boolean;
}) {
  const isTable =
    bracket.stage === "POOL" ||
    bracket.format === "ROUND_ROBIN" ||
    (bracket.matches.some((m) => m.bracketType === "POOL") && !bracket.matches.some((m) => m.bracketType === "WINNERS"));
  if (isTable) {
    return (
      <PoolTable
        title={bracket.stage === "POOL" ? bracket.poolName || bracket.name : bracket.name}
        matches={bracket.matches}
        manage={manage}
        qualifiers={qualifiers}
        playoffStarted={playoffStarted}
      />
    );
  }

  const winners = bracket.matches.filter((m) => m.bracketType === "WINNERS");
  const bronze = bracket.matches.filter((m) => m.bracketType === "BRONZE");
  const losers = bracket.matches.filter((m) => m.bracketType === "LOSERS");
  const grand = bracket.matches
    .filter((m) => m.bracketType === "GRAND_FINAL" || m.bracketType === "GRAND_FINAL_RESET")
    .sort((a, b) => a.round - b.round || a.matchNumber - b.matchNumber);
  const result = computeEliminationResult(bracket.matches);
  // Pool playoffs: seed labels come from the pool standings order, not registration.
  const seeds = bracket.stage === "PLAYOFF" ? playoffSeedMap(winners.filter((m) => m.round === 1)) : null;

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
            {result.bronze ? <span> · Bronze: {teamDisplayName(result.bronze)}</span> : null}
          </span>
        </div>
      ) : null}
      <div className="bracket-scroll">
        {winners.some((m) => !isBye(m)) ? <TreeColumns matches={winners} bracketType="WINNERS" seeds={seeds} manage={manage} singles={singles} /> : null}
        {bronze.some((m) => !isBye(m)) ? (
          <div style={{ marginTop: 22 }}>
            <RoundColumns matches={bronze} bracketType="BRONZE" seeds={seeds} manage={manage} singles={singles} />
          </div>
        ) : null}
        {losers.some((m) => !isBye(m)) ? (
          <div style={{ marginTop: 22 }}>
            <div className="eyebrow mb-2">Losers bracket</div>
            <RoundColumns matches={losers} bracketType="LOSERS" manage={manage} singles={singles} />
          </div>
        ) : null}
        {grand.some((m) => !isBye(m)) ? (
          <div style={{ marginTop: 22 }}>
            <div className="eyebrow mb-2">Grand final{grand.length > 1 ? " & reset" : ""}</div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              {grand.filter((m) => !isBye(m)).map((match) => (
                <div key={match.id} style={{ width: 256 }}>
                  <RoundColumns matches={[match]} bracketType={match.bracketType} manage={manage} singles={singles} />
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
