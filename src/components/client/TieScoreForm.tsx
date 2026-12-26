"use client";

import { useActionState } from "react";
import { Check, CircleAlert } from "lucide-react";
import type { ActionState } from "@/lib/action-state";
import { cn } from "@/lib/format";
import { SubmitButton } from "./SubmitButton";

export type TieRosterOption = { id: string; name: string; gender: string | null };

export type TieGameRow = {
  id: string;
  gameNumber: number;
  label: string;
  kind: string;
  teamAPlayer1Id: string | null;
  teamAPlayer2Id: string | null;
  teamBPlayer1Id: string | null;
  teamBPlayer2Id: string | null;
  teamAScore: number | null;
  teamBScore: number | null;
  status: string;
};

type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  matchId: string;
  teamAName: string;
  teamBName: string;
  rosterA: TieRosterOption[];
  rosterB: TieRosterOption[];
  games: TieGameRow[];
  tieFormat: string;
  gamesTo: number;
  winBy: number;
  pointsCap?: number | null;
};

function PlayerSelect({
  name,
  label,
  roster,
  defaultValue,
}: {
  name: string;
  label: string;
  roster: TieRosterOption[];
  defaultValue: string | null;
}) {
  return (
    <select className="select" name={name} aria-label={label} defaultValue={defaultValue || ""}>
      <option value="">Choose player…</option>
      {roster.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {p.gender === "MALE" ? " (M)" : p.gender === "FEMALE" ? " (F)" : ""}
        </option>
      ))}
    </select>
  );
}

export function TieScoreForm({ action, matchId, teamAName, teamBName, rosterA, rosterB, games, tieFormat, gamesTo, winBy, pointsCap }: Props) {
  const [state, formAction] = useActionState(action, null);
  const isMilp = tieFormat === "MILP_V4";
  const max = isMilp ? 99 : pointsCap && pointsCap > 0 ? pointsCap : 99;
  const rulesText = isMilp
    ? "Each doubles game is to 11, win by 2. If the four doubles games split 2–2, enter the DreamBreaker score (to 21, win by 2, rally scoring). Otherwise leave the DreamBreaker blank."
    : `Each game is to ${gamesTo}, win by ${winBy}${pointsCap ? `, cap ${pointsCap}` : ""}. The team that wins more games wins the tie.`;

  return (
    <form action={formAction} className="score-form">
      <input type="hidden" name="matchId" value={matchId} />
      <div className="score-help" style={{ marginBottom: 10 }}>{rulesText}</div>
      {games.map((g) => {
        const n = g.gameNumber;
        const isDream = g.kind === "DREAMBREAKER";
        return (
          <div key={g.id} style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px", background: "var(--surface-2)" }}>
            <div className="row-between" style={{ gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
              <strong style={{ fontSize: 14 }}>{g.label}</strong>
              {isDream ? <span className="tiny muted">Only played if the doubles games split 2–2 · to 21, win by 2</span> : null}
              {g.status === "SKIPPED" ? <span className="tiny muted">Not needed last time</span> : null}
            </div>
            {isDream ? null : (
              <div className="form-grid" style={{ marginBottom: 8 }}>
                <div className="field">
                  <span className="label" style={{ fontSize: 11 }}>{teamAName} players</span>
                  <PlayerSelect name={`g${n}_a1`} label={`${g.label}: ${teamAName} player 1`} roster={rosterA} defaultValue={g.teamAPlayer1Id} />
                  <PlayerSelect name={`g${n}_a2`} label={`${g.label}: ${teamAName} player 2`} roster={rosterA} defaultValue={g.teamAPlayer2Id} />
                </div>
                <div className="field">
                  <span className="label" style={{ fontSize: 11 }}>{teamBName} players</span>
                  <PlayerSelect name={`g${n}_b1`} label={`${g.label}: ${teamBName} player 1`} roster={rosterB} defaultValue={g.teamBPlayer1Id} />
                  <PlayerSelect name={`g${n}_b2`} label={`${g.label}: ${teamBName} player 2`} roster={rosterB} defaultValue={g.teamBPlayer2Id} />
                </div>
              </div>
            )}
            <div className="row" style={{ gap: 8, alignItems: "end" }}>
              <div className="field" style={{ flex: 1 }}>
                <label className="label" htmlFor={`g${n}_A`} style={{ fontSize: 11 }}>{teamAName} score</label>
                <input className="input" id={`g${n}_A`} type="number" inputMode="numeric" name={`g${n}_A`} min={0} max={max} step={1} defaultValue={g.teamAScore ?? ""} placeholder="0" />
              </div>
              <span className="dash" style={{ paddingBottom: 12 }}>–</span>
              <div className="field" style={{ flex: 1 }}>
                <label className="label" htmlFor={`g${n}_B`} style={{ fontSize: 11 }}>{teamBName} score</label>
                <input className="input" id={`g${n}_B`} type="number" inputMode="numeric" name={`g${n}_B`} min={0} max={max} step={1} defaultValue={g.teamBScore ?? ""} placeholder="0" />
              </div>
            </div>
          </div>
        );
      })}
      {state?.message ? (
        <div className={cn("alert", state.ok ? "alert-success" : "alert-error")} role={state.ok ? "status" : "alert"}>
          {state.ok ? <Check size={17} /> : <CircleAlert size={17} />}
          <span>{state.message}</span>
        </div>
      ) : null}
      <SubmitButton className="btn btn-primary btn-lg btn-block" pendingText="Saving tie…">
        Save lineups or tie result
      </SubmitButton>
      <p className="tiny muted">
        Leave every score blank to save only the lineups. Enter every game score to finish the tie: the winner is set, playoff advancement is applied and the table updates. You can reopen the tie later to change a score.
      </p>
    </form>
  );
}
