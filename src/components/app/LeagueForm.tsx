import { GENDERS, LEAGUE_FORMATS, US_STATES } from "@/lib/constants";
import { duprEnabled } from "@/lib/dupr";
import { addDays, toDateInput, toDateTimeInput } from "@/lib/format";
import { dollarsInput } from "@/lib/manage";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import { saveLeagueAction } from "@/app/actions/manage-leagues";

export function LeagueForm({
  club,
  isAdmin,
  league,
}: {
  club: { id: string; name: string; city: string; state: string };
  isAdmin: boolean;
  league?: {
    id: string;
    name: string;
    summary: string | null;
    description: string;
    format: string;
    gender: string;
    skillLevel: string | null;
    startDate: Date;
    endDate: Date;
    regClosesAt: Date | null;
    feeCents: number;
    bestOf: number;
    gamesTo: number;
    winBy: number;
    pointsCap: number | null;
    venueName: string | null;
    city: string;
    state: string;
    isFeatured: boolean;
    waiverRequired: boolean;
    passFees: boolean;
    nightSignupEnabled: boolean;
    dropInFeeCents: number;
    duprSubmit: boolean;
    duprMatchType: string;
    duprPremiumOnly: boolean;
    divisions?: Array<{ teamSize: number }>;
  };
}) {
  const duprOn = duprEnabled();
  const now = new Date();
  // Older leagues may store ROUND_ROBIN. Show the live format that matches what they run.
  const formatDefault = league
    ? LEAGUE_FORMATS.some((f) => f.value === league.format)
      ? league.format
      : league.divisions?.[0]?.teamSize === 1
        ? "SINGLES"
        : "FIXED_DOUBLES"
    : "FIXED_DOUBLES";
  return (
    <ActionForm
      action={saveLeagueAction}
      submitLabel={league ? "Save league details" : "Create league & add divisions"}
      pendingText={league ? "Saving…" : "Creating…"}
      submitClassName="btn btn-primary btn-lg"
    >
      <input type="hidden" name="clubId" value={club.id} />
      {league ? <input type="hidden" name="leagueId" value={league.id} /> : null}
      <div className="form-grid">
        <div className="field span-2">
          <label className="label" htmlFor="l-name">League name</label>
          <input className="input" id="l-name" name="name" required minLength={3} maxLength={120} defaultValue={league?.name || ""} placeholder="e.g. Harbor Point Wednesday Doubles" />
          <span className="hint">The public URL is generated from the name.</span>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="l-summary">
            <span>Short summary</span>
            <span className="opt">Shown on league cards</span>
          </label>
          <input className="input" id="l-summary" name="summary" maxLength={220} defaultValue={league?.summary || ""} placeholder="One line players see when browsing leagues." />
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="l-description">Full description</label>
          <textarea className="textarea" id="l-description" name="description" rows={4} maxLength={6000} defaultValue={league?.description || ""} placeholder="Season format, weekly night, skill levels, what teams need to know…" />
        </div>

        <div className="field">
          <label className="label" htmlFor="l-format">League format</label>
          <select className="select" id="l-format" name="format" defaultValue={formatDefault}>
            {LEAGUE_FORMATS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <span className="hint">All formats play a round-robin season. Inter-club leagues: teams apply with their home club, the commissioner (the organizer who creates the league) approves entries, each club gets its own dashboard, and substitutes can come from other clubs. Rotating doubles, King of the Hill and custom doubles are planned for later.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor="l-gender">Eligibility</label>
          <select className="select" id="l-gender" name="gender" defaultValue={league?.gender || "ANY"}>
            {GENDERS.map((g) => (
              <option key={g.value} value={g.value}>{g.label}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="l-skill">
            <span>Skill level note</span>
            <span className="opt">Optional display text</span>
          </label>
          <input className="input" id="l-skill" name="skillLevel" maxLength={40} defaultValue={league?.skillLevel || ""} placeholder="e.g. 3.0–4.0" />
        </div>
        <div className="field">
          <label className="label" htmlFor="l-fee">Team fee (USD)</label>
          <input className="input" id="l-fee" name="fee" type="number" min="0" step="0.01" defaultValue={dollarsInput(league?.feeCents ?? 0) || "0"} />
          <span className="hint">One fee covers a whole team for the season (one player in a singles league). Price tiers on the league page can replace it until they end. Set 0 for free leagues.</span>
        </div>

        <div className="field">
          <label className="label" htmlFor="l-dropin">Drop-in fee per night (USD)</label>
          <input className="input" id="l-dropin" name="dropInFee" type="number" min="0" step="0.01" defaultValue={dollarsInput(league?.dropInFeeCents ?? 0) || "0"} />
          <span className="hint">Price for one player for one night when single-night sign-ups are on. Set 0 for free drop-in nights. The season fee above stays the whole-season price.</span>
        </div>

        <div className="field">
          <label className="label" htmlFor="l-start">Season start date</label>
          <DateField id="l-start" name="startDate" variant="input" required defaultValue={league ? toDateInput(league.startDate) : toDateInput(addDays(now, 14))} />
        </div>
        <div className="field">
          <label className="label" htmlFor="l-end">Season end date</label>
          <DateField id="l-end" name="endDate" variant="input" required defaultValue={league ? toDateInput(league.endDate) : toDateInput(addDays(now, 70))} />
        </div>
        <div className="field">
          <label className="label" htmlFor="l-regclose">
            <span>Registration closes</span>
            <span className="opt">Optional</span>
          </label>
          <DateField id="l-regclose" name="regClosesAt" variant="input" withTime defaultValue={toDateTimeInput(league?.regClosesAt)} />
          <span className="hint">Team registration blocks new entries after this time.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor="l-venue">
            <span>Venue name</span>
            <span className="opt">Optional — defaults to club name</span>
          </label>
          <input className="input" id="l-venue" name="venueName" maxLength={120} defaultValue={league?.venueName || ""} placeholder={club.name} />
        </div>
        <div className="field">
          <label className="label" htmlFor="l-city">City</label>
          <input className="input" id="l-city" name="city" required maxLength={60} defaultValue={league?.city ?? club.city} />
        </div>
        <div className="field">
          <label className="label" htmlFor="l-state">State</label>
          <select className="select" id="l-state" name="state" required defaultValue={league?.state ?? club.state}>
            {US_STATES.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="label" htmlFor="l-bestof">Match length</label>
          <select className="select" id="l-bestof" name="bestOf" defaultValue={String(league?.bestOf ?? 1)}>
            <option value="1">Single game</option>
            <option value="3">Best of 3 games</option>
            <option value="5">Best of 5 games</option>
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="l-gamesto">Games to</label>
          <input className="input" id="l-gamesto" name="gamesTo" type="number" required min={5} max={21} step={1} defaultValue={league?.gamesTo ?? 11} />
        </div>
        <div className="field">
          <label className="label" htmlFor="l-winby">Win by</label>
          <input className="input" id="l-winby" name="winBy" type="number" required min={1} max={5} step={1} defaultValue={league?.winBy ?? 2} />
        </div>
        <div className="field">
          <label className="label" htmlFor="l-cap">
            <span>Points cap</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id="l-cap" name="pointsCap" type="number" min={5} max={40} step={1} defaultValue={league?.pointsCap ?? ""} placeholder="No cap" />
          <span className="hint">At the cap, a one-point margin wins the game.</span>
        </div>
        <label className="check span-2">
          <input type="checkbox" name="nightSignupEnabled" defaultChecked={league?.nightSignupEnabled ?? false} />
          <span>
            <strong>Allow single-night sign-ups.</strong> Players can pay for the whole season or pick single nights at the drop-in fee. When the season fee costs less than every drop-in night added together, the register page shows the saving. Not available for inter-club leagues.
          </span>
        </label>
        <label className="check span-2">
          <input type="checkbox" name="waiverRequired" defaultChecked={league?.waiverRequired ?? false} />
          <span>
            <strong>Ask players to sign the club waiver.</strong> Uses the waiver text from the club settings. If the club waiver is off or empty, players are not asked.
          </span>
        </label>
        <label className="check span-2">
          <input type="checkbox" name="passFees" defaultChecked={league?.passFees ?? false} />
          <span>
            <strong>Pass the card processing fee to players.</strong> Adds 2.9% + $0.30 of the team fee after any discount to the player&apos;s total at checkout. Leave unticked and the club covers it.
          </span>
        </label>
        {duprOn ? (
          <>
            <label className="check span-2">
              <input type="checkbox" name="duprSubmit" defaultChecked={league?.duprSubmit ?? false} />
              <span>
                <strong>Send results to DUPR.</strong> Completed singles and doubles matches go to DUPR when a score is saved. Every
                player in the event needs a connected DUPR account with BASIC_L1 eligibility. ThirdShot checks each player when they
                register, or when an organizer adds them. Check, resend or remove results on the DUPR tab. Off by default.
              </span>
            </label>
            <div className="field">
              <label className="label" htmlFor="l-dupr-type">DUPR match type</label>
              <select className="select" id="l-dupr-type" name="duprMatchType" defaultValue={league?.duprMatchType === "RALLY" ? "RALLY" : "SIDEOUT"}>
                <option value="SIDEOUT">Sideout scoring</option>
                <option value="RALLY">Rally scoring</option>
              </select>
              <span className="hint">Use sideout scoring for standard pickleball. Choose rally only when a point is scored on every rally.</span>
            </div>
            <label className="check span-2">
              <input type="checkbox" name="duprPremiumOnly" defaultChecked={league?.duprPremiumOnly ?? false} />
              <span>
                <strong>DUPR+ members only.</strong> Only players with an active DUPR+ membership can register or be added to a team in
                this league. ThirdShot checks each player with DUPR when they register, or when an organizer adds them. Off by default.
              </span>
            </label>
          </>
        ) : null}
        {isAdmin ? (
          <label className="check span-2">
            <input type="checkbox" name="isFeatured" defaultChecked={league?.isFeatured ?? false} />
            <span>
              <strong>Feature on the home page.</strong> Platform admin only. Featured published leagues appear in the featured strip.
            </span>
          </label>
        ) : null}
      </div>
    </ActionForm>
  );
}
