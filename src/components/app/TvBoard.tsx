import Link from "next/link";
import { X } from "lucide-react";
import type { TournamentConsole } from "@/lib/match-console-data";
import { elapsedMinutes, liveMatchOnCourt, matchStage, nextUp, queueEntries } from "@/lib/match-console";
import { ElapsedTimer } from "./ConsoleTimer";
import { TvFullscreenButton, TvRefresh, tvButtonStyle } from "./TvClient";

const BG = "#0b1220";
const CARD = "#131d31";
const LINE = "#26344f";
const MUTED = "#9db0cc";
const ACCENT = "#c9f26b";
const WARN = "#f5c36b";

/** How many queue matches the TV board shows. */
export const TV_NEXT_LIMIT = 5;

/**
 * Read-only court board for a TV: live courts with their timers and the next few queue
 * matches. It reads the board again every 5 seconds. No buttons that change anything.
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
        background: `radial-gradient(1200px 600px at 15% -10%, #1a2a48 0%, ${BG} 55%)`,
        color: "#f2f6fc",
        padding: "clamp(18px, 3vw, 40px)",
        fontFamily: "var(--font-dm), system-ui, sans-serif",
      }}
    >
      <TvRefresh />
      <div style={{ maxWidth: 1600, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginBottom: "clamp(18px, 3vw, 34px)" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span
                style={{
                  background: ACCENT,
                  color: BG,
                  fontWeight: 800,
                  fontSize: 13,
                  letterSpacing: 1.2,
                  padding: "4px 11px",
                  borderRadius: 999,
                }}
              >
                LIVE COURTS
              </span>
              <span style={{ color: MUTED, fontSize: 14 }}>Updates by itself every 5 seconds</span>
            </div>
            <h1 style={{ fontSize: "clamp(28px, 4.2vw, 52px)", lineHeight: 1.05, fontWeight: 800, margin: "10px 0 0", letterSpacing: "-0.01em", color: "#f2f6fc" }}>
              {data.tournament.name}
            </h1>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {exitHref ? <TvFullscreenButton /> : null}
            {exitHref ? (
              <Link href={exitHref} style={tvButtonStyle}>
                <X size={15} /> Exit TV mode
              </Link>
            ) : null}
          </div>
        </header>

        <section style={{ marginBottom: "clamp(24px, 3.5vw, 44px)" }}>
          <h2 style={{ fontSize: 15, letterSpacing: 1.6, textTransform: "uppercase", color: MUTED, margin: "0 0 12px", fontWeight: 700 }}>On court now</h2>
          {activeCourts.length === 0 ? (
            <p style={{ color: MUTED, fontSize: 18, margin: 0 }}>No court is marked active for this club.</p>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "clamp(12px, 1.6vw, 20px)" }}>
              {activeCourts.map((court) => {
                const live = liveMatchOnCourt(data.matches, court.id);
                if (!live) {
                  return (
                    <div key={court.id} style={{ background: "rgba(19,29,49,0.55)", border: `1px dashed ${LINE}`, borderRadius: 18, padding: "clamp(16px, 2vw, 24px)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                        <div style={{ fontSize: "clamp(22px, 2.4vw, 32px)", fontWeight: 800, lineHeight: 1.1 }}>{court.name}</div>
                        <span style={{ border: `1px solid ${LINE}`, color: MUTED, fontSize: 13, fontWeight: 700, letterSpacing: 1, padding: "3px 10px", borderRadius: 999 }}>
                          OPEN
                        </span>
                      </div>
                      <p style={{ color: MUTED, fontSize: 16, margin: "14px 0 0" }}>Court is free. The next match will be called here.</p>
                    </div>
                  );
                }
                const started = live.startedAt;
                const initial = elapsedMinutes(started, now) ?? 0;
                return (
                  <div key={court.id} style={{ background: CARD, border: `1px solid ${ACCENT}`, boxShadow: "0 0 0 1px rgba(201,242,107,0.25), 0 18px 40px -20px rgba(0,0,0,0.7)", borderRadius: 18, padding: "clamp(16px, 2vw, 24px)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <div style={{ fontSize: "clamp(22px, 2.4vw, 32px)", fontWeight: 800, lineHeight: 1.1 }}>{court.name}</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ background: ACCENT, color: BG, fontSize: 13, fontWeight: 800, letterSpacing: 1, padding: "3px 10px", borderRadius: 999 }}>LIVE</span>
                        <span style={{ background: BG, border: `1px solid ${LINE}`, color: "#f2f6fc", fontSize: 16, fontWeight: 700, fontVariantNumeric: "tabular-nums", padding: "3px 11px", borderRadius: 999 }}>
                          {started ? <ElapsedTimer startedAt={started.toISOString()} initialMinutes={initial} /> : "No timer"}
                        </span>
                      </div>
                    </div>
                    <p style={{ color: MUTED, fontSize: 14, margin: "6px 0 14px" }}>
                      {live.divisionName} · {matchStage(live)} · Match #{live.matchNumber}
                    </p>
                    {[live.teamA, live.teamB].map((team, i) => (
                      <div key={i}>
                        {i === 1 ? (
                          <div style={{ color: MUTED, fontSize: 13, fontWeight: 700, letterSpacing: 1.4, textTransform: "uppercase", margin: "8px 0" }}>vs</div>
                        ) : null}
                        <div style={{ fontSize: "clamp(19px, 2vw, 26px)", fontWeight: 800, lineHeight: 1.15 }}>{team?.name ?? "TBD"}</div>
                        <div style={{ color: MUTED, fontSize: 14, marginTop: 3 }}>{team?.players.map((p) => p.name).join(" & ") || "Roster not set"}</div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <h2 style={{ fontSize: 15, letterSpacing: 1.6, textTransform: "uppercase", color: MUTED, margin: "0 0 12px", fontWeight: 700 }}>Next up</h2>
          {queue.length === 0 ? (
            <p style={{ color: MUTED, fontSize: 18, margin: 0 }}>No match is in the queue right now.</p>
          ) : (
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
              {queue.map(({ match, waitingOn }, i) => {
                const waitingCourts = [...new Set(waitingOn.map((w) => w.courtName))];
                return (
                  <li
                    key={match.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "clamp(10px, 1.6vw, 20px)",
                      background: "rgba(19,29,49,0.8)",
                      border: `1px solid ${LINE}`,
                      borderRadius: 14,
                      padding: "clamp(11px, 1.4vw, 16px) clamp(13px, 1.6vw, 20px)",
                    }}
                  >
                    <span
                      style={{
                        flex: "0 0 auto",
                        width: 34,
                        height: 34,
                        borderRadius: 999,
                        background: i === 0 ? ACCENT : BG,
                        color: i === 0 ? BG : "#f2f6fc",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 800,
                        fontSize: 16,
                      }}
                    >
                      {i + 1}
                    </span>
                    <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                      <div style={{ fontSize: "clamp(17px, 1.9vw, 24px)", fontWeight: 800, lineHeight: 1.15 }}>
                        {match.teamA?.name ?? "TBD"} <span style={{ color: MUTED, fontWeight: 600, fontSize: "0.8em" }}>vs</span> {match.teamB?.name ?? "TBD"}
                      </div>
                      <div style={{ color: MUTED, fontSize: 14, marginTop: 3 }}>
                        {match.divisionName} · {matchStage(match)} · Match #{match.matchNumber}
                      </div>
                    </div>
                    <span
                      style={{
                        flex: "0 0 auto",
                        fontSize: 13,
                        fontWeight: 700,
                        letterSpacing: 0.4,
                        color: waitingCourts.length > 0 ? WARN : ACCENT,
                        border: `1px solid ${waitingCourts.length > 0 ? "rgba(245,195,107,0.45)" : "rgba(201,242,107,0.4)"}`,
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

        <p style={{ color: MUTED, fontSize: 13, marginTop: "clamp(18px, 2.5vw, 30px)" }}>
          ThirdShot · Read-only court board. It updates by itself. {exitHref ? "Close this tab to leave TV mode." : "Ask the organiser for a new link if this one stops working."}
        </p>
      </div>
    </div>
  );
}
