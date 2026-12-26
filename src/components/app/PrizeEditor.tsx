import { Trophy } from "lucide-react";
import { ActionForm } from "@/components/client/ActionForm";
import { PRIZE_PLACES, placeLabel, prizeFieldName } from "@/lib/prizes";
import { savePrizesAction } from "@/app/actions/manage-tournaments";

type DivisionRow = { id: string; name: string };
type Prize = { divisionId: string; place: number; description: string };

const PLACEHOLDERS: Record<number, string> = {
  1: "e.g. $300 team prize",
  2: "e.g. $150 pro shop credit",
  3: "e.g. Bronze medal",
};

/** Organizer editor for the prize list: one row per place for each division. */
export function PrizeEditor({ tournamentId, divisions, prizes }: { tournamentId: string; divisions: DivisionRow[]; prizes: Prize[] }) {
  const existing = new Map(prizes.map((p) => [`${p.divisionId}:${p.place}`, p.description]));

  return (
    <div className="card card-pad-lg" id="prizes">
      <div className="card-head">
        <div>
          <span className="eyebrow">Prizes &amp; awards</span>
          <h3 style={{ marginTop: 3 }}>Prize list by division</h3>
          <p className="small muted mt-1">
            Add the prize for each place in every division. Leave a place empty to hide it. General notes such as medals or sponsor gifts stay in the Prize details field above.
          </p>
        </div>
        <span className="stat-icon">
          <Trophy size={16} />
        </span>
      </div>

      {divisions.length === 0 ? (
        <p className="small muted mt-2">Add at least one division to the tournament, then come back to set the prize list.</p>
      ) : (
        <ActionForm action={savePrizesAction} submitLabel="Save prize list" pendingText="Saving…" submitClassName="btn btn-primary">
          <input type="hidden" name="tournamentId" value={tournamentId} />
          <div className="prize-editor">
            {divisions.map((division) => (
              <div className="prize-editor-div" key={division.id}>
                <strong>{division.name}</strong>
                <div className="prize-editor-rows">
                  {PRIZE_PLACES.map((place) => {
                    const field = prizeFieldName(division.id, place);
                    return (
                      <div className="prize-editor-row" key={place}>
                        <label htmlFor={field}>{placeLabel(place)}</label>
                        <input
                          className="input"
                          id={field}
                          name={field}
                          maxLength={160}
                          defaultValue={existing.get(`${division.id}:${place}`) || ""}
                          placeholder={PLACEHOLDERS[place]}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </ActionForm>
      )}
    </div>
  );
}
