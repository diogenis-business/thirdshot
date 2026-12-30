import { DIVISION_CATEGORIES, GENDERS, TOURNAMENT_FORMATS } from "@/lib/constants";
import { dollarsInput } from "@/lib/manage";
import { ActionForm } from "@/components/client/ActionForm";
import { saveDivisionAction } from "@/app/actions/manage-tournaments";
import { ratingSourceMode } from "@/lib/dupr";

export type DivisionFormValues = {
  id: string;
  name: string;
  category: string;
  format: string;
  gender: string;
  skillMin: number | null;
  skillMax: number | null;
  ageMin: number | null;
  ageMax: number | null;
  teamSize: number;
  maxTeams: number;
  entryFeeCents: number;
  bestOf: number;
  gamesTo: number;
  winBy: number;
  pointsCap: number | null;
};

export function DivisionForm({ tournamentId, division, submitLabel }: { tournamentId: string; division?: DivisionFormValues; submitLabel: string }) {
  const p = division;
  const ratingSource = ratingSourceMode();
  const ratingRangeHint =
    ratingSource === "dupr"
      ? "Team average rating from connected DUPR accounts must sit inside the range."
      : ratingSource === "demo"
        ? "Team average rating from demo club ratings must sit inside the range. The demo site does not call DUPR."
        : "DUPR is off, so rating checks have no ratings until DUPR is turned on.";
  return (
    <ActionForm action={saveDivisionAction} submitLabel={submitLabel} pendingText="Saving division…" submitClassName="btn btn-primary">
      <input type="hidden" name="tournamentId" value={tournamentId} />
      {p ? <input type="hidden" name="divisionId" value={p.id} /> : null}
      <div className="form-grid-3">
        <div className="field span-2">
          <label className="label" htmlFor={`d-name-${p?.id || "new"}`}>Division name</label>
          <input className="input" id={`d-name-${p?.id || "new"}`} name="name" required minLength={2} maxLength={80} defaultValue={p?.name || ""} placeholder="e.g. Mixed Doubles 3.5" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-cat-${p?.id || "new"}`}>Category</label>
          <select className="select" id={`d-cat-${p?.id || "new"}`} name="category" defaultValue={p?.category || "DOUBLES"}>
            {DIVISION_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-fmt-${p?.id || "new"}`}>Format</label>
          <select className="select" id={`d-fmt-${p?.id || "new"}`} name="format" defaultValue={p?.format || "ROUND_ROBIN"}>
            {TOURNAMENT_FORMATS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-gender-${p?.id || "new"}`}>Eligibility</label>
          <select className="select" id={`d-gender-${p?.id || "new"}`} name="gender" defaultValue={p?.gender || "ANY"}>
            {GENDERS.map((g) => (
              <option key={g.value} value={g.value}>{g.label}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-size-${p?.id || "new"}`}>Team size</label>
          <select className="select" id={`d-size-${p?.id || "new"}`} name="teamSize" defaultValue={String(p?.teamSize ?? 2)}>
            <option value="1">1 · Singles entry</option>
            <option value="2">2 · Doubles team</option>
            <option value="4">4 · Team of four</option>
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-max-${p?.id || "new"}`}>Max teams</label>
          <input className="input" id={`d-max-${p?.id || "new"}`} name="maxTeams" type="number" required min={2} max={128} step={1} defaultValue={p?.maxTeams ?? 16} />
          <span className="hint">Entries over this limit join the waitlist.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-fee-${p?.id || "new"}`}>Division entry fee (USD)</label>
          <input className="input" id={`d-fee-${p?.id || "new"}`} name="entryFee" type="number" min="0" step="0.01" defaultValue={dollarsInput(p?.entryFeeCents ?? 0) || "0"} />
          <span className="hint">Added to the tournament base fee.</span>
        </div>

        <div className="field">
          <label className="label" htmlFor={`d-best-${p?.id || "new"}`}>Match length</label>
          <select className="select" id={`d-best-${p?.id || "new"}`} name="bestOf" defaultValue={String(p?.bestOf ?? 1)}>
            <option value="1">Single game</option>
            <option value="3">Best of 3 games</option>
            <option value="5">Best of 5 games</option>
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-games-${p?.id || "new"}`}>Games to</label>
          <input className="input" id={`d-games-${p?.id || "new"}`} name="gamesTo" type="number" required min={5} max={21} step={1} defaultValue={p?.gamesTo ?? 11} />
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-winby-${p?.id || "new"}`}>Win by</label>
          <input className="input" id={`d-winby-${p?.id || "new"}`} name="winBy" type="number" required min={1} max={5} step={1} defaultValue={p?.winBy ?? 2} />
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-cap-${p?.id || "new"}`}>
            <span>Points cap</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`d-cap-${p?.id || "new"}`} name="pointsCap" type="number" min={5} max={40} step={1} defaultValue={p?.pointsCap ?? ""} placeholder="No cap" />
          <span className="hint">At the cap, a one-point margin wins.</span>
        </div>

        <div className="field">
          <label className="label" htmlFor={`d-smin-${p?.id || "new"}`}>
            <span>Minimum rating</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`d-smin-${p?.id || "new"}`} name="skillMin" type="number" min="1.5" max="8" step="0.01" defaultValue={p?.skillMin ?? ""} placeholder="e.g. 3.00" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-smax-${p?.id || "new"}`}>
            <span>Maximum rating</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`d-smax-${p?.id || "new"}`} name="skillMax" type="number" min="1.5" max="8" step="0.01" defaultValue={p?.skillMax ?? ""} placeholder="e.g. 4.00" />
          <span className="hint">{ratingRangeHint}</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-amin-${p?.id || "new"}`}>
            <span>Minimum age</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`d-amin-${p?.id || "new"}`} name="ageMin" type="number" min={5} max={110} step={1} defaultValue={p?.ageMin ?? ""} placeholder="Any" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`d-amax-${p?.id || "new"}`}>
            <span>Maximum age</span>
            <span className="opt">Optional display</span>
          </label>
          <input className="input" id={`d-amax-${p?.id || "new"}`} name="ageMax" type="number" min={5} max={110} step={1} defaultValue={p?.ageMax ?? ""} placeholder="Any" />
        </div>
      </div>
    </ActionForm>
  );
}
