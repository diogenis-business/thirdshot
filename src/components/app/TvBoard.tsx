import Link from "next/link";
import { X } from "lucide-react";
import type { TournamentConsole } from "@/lib/match-console-data";
import { elapsedMinutes, liveMatchOnCourt, matchStage, nextUp, queueEntries } from "@/lib/match-console";
import { ElapsedTimer } from "./ConsoleTimer";
import { TvFullscreenButton, TvRefresh } from "./TvClient";

/** How many queue matches the TV board shows. */
export const TV_NEXT_LIMIT = 5;

// Brand tones for text on the forest-green header and cards.
const ON_FOREST = "#ffffff";
const ON_FOREST_MUTED = "#b9cbc1";

/**
 * Read-only court board for a TV: live courts with their timers and the next few queue
 * matches. It reads the board again every 5 seconds. No buttons that change anything.
 * Uses the app's theme colours and fonts (so palette changes apply too).
 * Used by the keyed public page (`/live/<key>`) and by the console TV mode.
 */
export function TvBoard({ data, now, exitHref }: { data: TournamentConsole; now: Date; exitHref?: string }) {
  const activeCourts = data.courts.filter((c) => c.status === "ACTIVE");
  const queue = nextUp(queueEntries(data.matches, data.courts), TV_NEXT_LIMIT);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        overflowY: "auto",
        background: "var(--paper)",
        color: "var(--ink)",
        padding: "clamp(16px, 2.6vw, 36px)",
        fontFamily: "var(--font-body)",
      }}
    >
      <TvRefresh />
      <div style={{ maxWidth: 1600, margin: "0 auto" }}>
        <header
          style={{
            background: "var(--forest)",
            color: ON_FOREST,
            borderRadius: 22,
            padding: "clamp(18px, 2.4vw, 30px)",
            marginBottom: "clamp(18px, 2.6vw, 30px)",
            boxShadow: "var(--shadow-md)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span
                style={{
                  background: "var(--lime)",
                  color: "var(--lime-ink)",
                  fontWeight: 800,
                  fontSize: 13,
                  letterSpacing: 1.2,
                  padding: "4px 11px",
                  borderRadius: 999,
                }}
              >
                LIVE COURTS
              </span>
              <span style={{ color: ON_FOREST_MUTED, fontSize: 14 }}>Updates by itself every 5 seconds</span>
            </div>
            <h1
              style={{
                fontFamily: "var(--font-display)",
                color: ON_FOREST,
                fontSize: "clamp(28px, 4.2vw, 52px)",
                lineHeight: 1.05,
                fontWeight: 800,
                margin: "10px 0 0",
                letterSpacing: "-0.03em",
              }}
            >
              {data.tournament.name}
            </h1>
          </div>
          {exitHref ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <TvFullscreenButton />
              <Link href={exitHref} className="tv-hbtn">
                <X size={15} /> Exit TV mode
              </Link>
            </div>
          ) : null}
        </header>

        <section style={{ marginBottom: "clamp(22px, 3vw, 40px)" }}>
          <h2 className="eyebrow" style={{ fontSize: 14, margin: "0 0 12px" }}>
            On court now
          </h2>
          {activeCourts.length === 0 ? (
            <p style={{ color: "var(--muted)", fontSize: 18, margin: 0 }}>No court is marked active for this club.</p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "clamp(12px, 1.6vw, 20px)" }}>
              {activeCourts.map((court) => {
                const live = liveMatchOnCourt(data.matches, court.id);
                if (!live) {
                  return (
                    <div
                      key={court.id}
                      style={{
                        background: "var(--surface)",
                        border: "1.5px dashed var(--line-strong)",
                        borderRadius: 18,
                        padding: "clamp(16px, 2vw, 24px)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                        <div style={{ fontFamily: "var(--font-display)", fontSize: "clamp(22px, 2.4vw, 32px)", fontWeight: 800, lineHeight: 1.1, letterSpacing: "-0.02em", color: "var(--ink)" }}>
                          {court.name}
                        </div>
                        <span
                          style={{
                            border: "1px solid var(--line-strong)",
                            background: "var(--surface-2)",
                            color: "var(--muted)",
                            fontSize: 13,
                            fontWeight: 700,
                            letterSpacing: 1,
                            padding: "3px 10px",
                            borderRadius: 999,
                          }}
                        >
                          OPEN
                        </span>
                      </div>
                      <p style={{ color: "var(--muted)", fontSize: 16, margin: "14px 0 0" }}>Court is free. The next match will be called here.</p>
                    </div>
                  );
                }
                const started = live.startedAt;
                const initial = elapsedMinutes(started, now) ?? 0;
                return (
                  <div
                    key={court.id}
                    style={{
                      background: "var(--forest)",
                      color: ON_FOREST,
                      borderRadius: 18,
                      padding: "clamp(16px, 2vw, 24px)",
                      boxShadow: "var(--shadow-md)",
                      borderTop: "4px solid var(--lime)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <div style={{ fontFamily: "var(--font-display)", fontSize: "clamp(22px, 2.4vw, 32px)", fontWeight: 800, lineHeight: 1.1, letterSpacing: "-0.02em", color: ON_FOREST }}>
                        {court.name}
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ background: "var(--lime)", color: "var(--lime-ink)", fontSize: 13, fontWeight: 800, letterSpacing: 1, padding: "3px 10px", borderRadius: 999 }}>LIVE</span>
                        <span
                          style={{
                            background: "var(--forest-2)",
                            border: "1px solid rgba(255,255,255,0.14)",
                            color: "var(--lime)",
                            fontFamily: "var(--font-display)",
                            fontSize: 17,
                            fontWeight: 700,
                            fontVariantNumeric: "tabular-nums",
                            padding: "2px 12px",
                            borderRadius: 999,
                          }}
                        >
                          {started ? <ElapsedTimer startedAt={started.toISOString()} initialMinutes={initial} /> : "No timer"}
                        </span>
                      </div>
                    </div>
                    <p style={{ color: ON_FOREST_MUTED, fontSize: 14, margin: "6px 0 14px" }}>
                      {live.divisionName} · {matchStage(live)} · Match #{live.matchNumber}
                    </p>
                    {[live.teamA, live.teamB].map((team, i) => (
                      <div key={i}>
                        {i === 1 ? (
                          <div style={{ color: "var(--lime)", fontSize: 12, fontWeight: 800, letterSpacing: 1.6, margin: "8px 0" }}>VS</div>
                        ) : null}
                        <div style={{ fontFamily: "var(--font-display)", fontSize: "clamp(19px, 2vw, 26px)", fontWeight: 800, lineHeight: 1.15, letterSpacing: "-0.02em", color: ON_FOREST }}>
                          {team?.name ?? "TBD"}
                        </div>
                        <div style={{ color: ON_FOREST_MUTED, fontSize: 14, marginTop: 3 }}>{team?.players.map((p) => p.name).join(" & ") || "Roster not set"}</div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <h2 className="eyebrow" style={{ fontSize: 14, margin: "0 0 12px" }}>
            Next up
          </h2>
          {queue.length === 0 ? (
            <p style={{ color: "var(--muted)", fontSize: 18, margin: 0 }}>No match is in the queue right now.</p>
          ) : (
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
              {queue.map(({ match, waitingOn }, i) => {
                const waitingCourts = [...new Set(waitingOn.map((w) => w.courtName))];
                const first = i === 0;
                return (
                  <li
                    key={match.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "clamp(10px, 1.6vw, 18px)",
                      background: "var(--surface)",
                      border: first ? "1.5px solid var(--forest)" : "1px solid var(--line)",
                      borderRadius: 14,
                      padding: "clamp(11px, 1.4vw, 16px) clamp(13px, 1.6vw, 20px)",
                      boxShadow: "var(--shadow-sm)",
                    }}
                  >
                    <span
                      style={{
                        flex: "0 0 auto",
                        width: 36,
                        height: 36,
                        borderRadius: 999,
                        background: first ? "var(--lime)" : "var(--paper-2)",
                        color: first ? "var(--lime-ink)" : "var(--ink-2)",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontFamily: "var(--font-display)",
                        fontWeight: 800,
                        fontSize: 17,
                      }}
                    >
                      {i + 1}
                    </span>
                    <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                      <div style={{ fontFamily: "var(--font-display)", fontSize: "clamp(17px, 1.9vw, 24px)", fontWeight: 800, lineHeight: 1.15, letterSpacing: "-0.02em", color: "var(--ink)" }}>
                        {match.teamA?.name ?? "TBD"} <span style={{ color: "var(--muted)", fontWeight: 600, fontSize: "0.8em" }}>vs</span> {match.teamB?.name ?? "TBD"}
                      </div>
                      <div style={{ color: "var(--muted)", fontSize: 14, marginTop: 3 }}>
                        {match.divisionName} · {matchStage(match)} · Match #{match.matchNumber}
                      </div>
                    </div>
                    <span
                      style={{
                        flex: "0 0 auto",
                        fontSize: 13,
                        fontWeight: 700,
                        letterSpacing: 0.3,
                        color: waitingCourts.length > 0 ? "#7a5a12" : "var(--green)",
                        background: waitingCourts.length > 0 ? "rgba(244, 183, 64, 0.2)" : "rgba(42, 122, 87, 0.1)",
                        border: `1px solid ${waitingCourts.length > 0 ? "rgba(244, 183, 64, 0.6)" : "rgba(42, 122, 87, 0.3)"}`,
                        padding: "4px 10px",
                        borderRadius: 999,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {waitingCourts.length > 0 ? `Waiting for ${waitingCourts.join(", ")}` : "Ready"}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <p style={{ color: "var(--muted)", fontSize: 13, marginTop: "clamp(18px, 2.5vw, 30px)" }}>
          <strong style={{ fontFamily: "var(--font-display)", color: "var(--forest)" }}>ThirdShot</strong> · Read-only court board. It updates by itself.{" "}
          {exitHref ? "Close this tab to leave TV mode." : "Ask the organiser for a new link if this one stops working."}
        </p>
      </div>
    </div>
  );
}
