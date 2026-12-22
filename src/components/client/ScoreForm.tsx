"use client";

import { useActionState } from "react";
import { Check, CircleAlert } from "lucide-react";
import type { ActionState } from "@/lib/action-state";
import { cn } from "@/lib/format";
import { SubmitButton } from "./SubmitButton";

type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  matchId: string;
  teamAName: string;
  teamBName: string;
  bestOf: number;
  gamesTo: number;
  winBy: number;
  pointsCap?: number | null;
  initialGames?: Array<{ teamAScore: number; teamBScore: number }>;
  submitLabel?: string;
  footnote?: string;
};

export function ScoreForm({ action, matchId, teamAName, teamBName, bestOf, gamesTo, winBy, pointsCap, initialGames = [], submitLabel = "Save final score", footnote }: Props) {
  const [state, formAction] = useActionState(action, null);
  const count = bestOf === 3 || bestOf === 5 ? bestOf : 1;
  const needed = Math.ceil(count / 2);
  const max = pointsCap && pointsCap > 0 ? pointsCap : 99;

  return (
    <form action={formAction} className="score-form">
      <input type="hidden" name="matchId" value={matchId} />
      <div className="score-teams">
        <span>{teamAName}</span>
        <span className="tiny muted" style={{ fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em" }}>Game</span>
        <span>{teamBName}</span>
      </div>
      {Array.from({ length: count }, (_, i) => {
        const g = initialGames[i];
        return (
          <div className="game-row" key={i}>
            <span className="game-label">Game {i + 1}</span>
            <input
              className="input"
              type="number"
              inputMode="numeric"
              name={`game${i + 1}A`}
              min={0}
              max={max}
              step={1}
              defaultValue={g ? g.teamAScore : ""}
              aria-label={`Game ${i + 1}, ${teamAName} score`}
              placeholder="0"
            />
            <span className="dash">–</span>
            <input
              className="input"
              type="number"
              inputMode="numeric"
              name={`game${i + 1}B`}
              min={0}
              max={max}
              step={1}
              defaultValue={g ? g.teamBScore : ""}
              aria-label={`Game ${i + 1}, ${teamBName} score`}
              placeholder="0"
            />
          </div>
        );
      })}
      <div className="score-help">
        {count === 1 ? "One game decides the match" : `Best of ${count}: first to ${needed} game win${needed > 1 ? "s" : ""} wins`} · games to {gamesTo}, win by {winBy}
        {pointsCap ? `, hard cap at ${pointsCap} (one-point margin wins at the cap)` : ""}. {count > 1 ? "Leave unused game rows blank." : ""}
      </div>
      {state?.message ? (
        <div className={cn("alert", state.ok ? "alert-success" : "alert-error")} role={state.ok ? "status" : "alert"}>
          {state.ok ? <Check size={17} /> : <CircleAlert size={17} />}
          <span>{state.message}</span>
        </div>
      ) : null}
      <SubmitButton className="btn btn-primary btn-lg btn-block" pendingText="Saving result…">
        {submitLabel}
      </SubmitButton>
      <p className="tiny muted">
        {footnote ??
          "Saving validates the score against the division or league rules, advances the winner, updates standings and notifies both teams. You can reopen the match later if a later round has not started."}
      </p>
    </form>
  );
}
