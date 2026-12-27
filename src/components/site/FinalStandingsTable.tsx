import type { FinalStandingRow } from "@/lib/final-standings";

/** Combined final standings for a pool-play division: pool, round-robin record and playoff finish. */
export function FinalStandingsTable({ rows }: { rows: FinalStandingRow[] }) {
  return (
    <div className="bracket-block">
      <div className="bracket-head">
        <div>
          <h3>Combined final standings</h3>
          <p>Every team: its pool, its round-robin record and how far it went in the playoff.</p>
        </div>
      </div>
      <div style={{ padding: "14px 18px 16px", overflowX: "auto" }}>
        <table className="standing-table" style={{ minWidth: 560 }}>
          <thead>
            <tr>
              <th>#</th>
              <th>Team</th>
              <th>Pool</th>
              <th>Round robin</th>
              <th className="num">Diff</th>
              <th>Playoff</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.teamId}>
                <td>
                  <span className={`rank-num${row.rank <= 3 ? " top" : ""}`}>{row.rank}</span>
                </td>
                <td>
                  <strong>{row.teamName}</strong>
                </td>
                <td>{row.pool}</td>
                <td>
                  {row.wins}–{row.losses}
                </td>
                <td className="num">{row.diff > 0 ? `+${row.diff}` : row.diff}</td>
                <td>{row.playoff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
