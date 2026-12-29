"use client";

import { Fragment } from "react";
import { Star } from "lucide-react";
import type { ActionState } from "@/lib/action-state";
import { FEEDBACK_COMMENT_MAX } from "@/lib/dashboards";
import { ActionForm } from "./ActionForm";

export function FeedbackForm({
  action,
  tournamentId,
  eventName,
  existing,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  tournamentId: string;
  eventName: string;
  existing?: { rating: number; comment: string } | null;
}) {
  return (
    <ActionForm action={action} submitLabel={existing ? "Update feedback" : "Send feedback"} pendingText="Sending…">
      <input type="hidden" name="tournamentId" value={tournamentId} />
      <fieldset className="star-field">
        <legend className="label">Your rating</legend>
        <div className="star-picker">
          {[5, 4, 3, 2, 1].map((n) => (
            <Fragment key={n}>
              <input
                type="radio"
                id={`feedback-star-${n}`}
                name="rating"
                value={n}
                defaultChecked={(existing?.rating ?? 0) === n}
                required
              />
              <label htmlFor={`feedback-star-${n}`} title={`${n} star${n === 1 ? "" : "s"}`}>
                <Star size={30} aria-hidden="true" />
                <span className="sr-only">{n} star{n === 1 ? "" : "s"}</span>
              </label>
            </Fragment>
          ))}
        </div>
        <span className="hint" style={{ display: "block", marginTop: 4 }}>
          1 star = poor, 5 stars = excellent.
        </span>
      </fieldset>
      <div className="field mt-3">
        <label className="label" htmlFor="feedback-comment">
          <span>Comment</span>
          <span className="opt">Optional</span>
        </label>
        <textarea
          className="textarea"
          id="feedback-comment"
          name="comment"
          rows={5}
          maxLength={FEEDBACK_COMMENT_MAX}
          defaultValue={existing?.comment || ""}
          placeholder={`What worked well at ${eventName}? What could be better?`}
        />
        <span className="hint">Up to {FEEDBACK_COMMENT_MAX.toLocaleString("en-US")} characters.</span>
      </div>
    </ActionForm>
  );
}
