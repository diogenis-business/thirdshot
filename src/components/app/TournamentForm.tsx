import { US_STATES } from "@/lib/constants";
import { duprEnabled } from "@/lib/dupr";
import { addDays, toDateInput, toDateTimeInput } from "@/lib/format";
import { dollarsInput } from "@/lib/manage";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import { saveTournamentAction } from "@/app/actions/manage-tournaments";

type DirectorOption = { id: string; label: string };

export function TournamentForm({
  club,
  directors,
  isAdmin,
  tournament,
}: {
  club: { id: string; name: string; city: string; state: string; email: string; phone?: string | null };
  directors: DirectorOption[];
  isAdmin: boolean;
  tournament?: {
    id: string;
    name: string;
    summary: string | null;
    description: string;
    prizeInfo: string | null;
    rulesInfo: string | null;
    startDate: Date;
    endDate: Date;
    regOpensAt: Date | null;
    regClosesAt: Date | null;
    venueName: string | null;
    address: string | null;
    city: string;
    state: string;
    prizePoolCents: number;
    registrationFeeCents: number;
    ball: string | null;
    contactName: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    directorId: string | null;
    isFeatured: boolean;
    waiverRequired: boolean;
    passFees: boolean;
    duprSubmit: boolean;
    duprMatchType: string;
    duprPremiumOnly: boolean;
  };
}) {
  const duprOn = duprEnabled();
  const now = new Date();
  const defaultStart = toDateInput(addDays(now, 30));
  const defaultEnd = toDateInput(addDays(now, 31));

  return (
    <ActionForm
      action={saveTournamentAction}
      submitLabel={tournament ? "Save tournament details" : "Create tournament & add divisions"}
      pendingText={tournament ? "Saving…" : "Creating…"}
      submitClassName="btn btn-primary btn-lg"
    >
      <input type="hidden" name="clubId" value={club.id} />
      {tournament ? <input type="hidden" name="tournamentId" value={tournament.id} /> : null}
      <div className="form-grid">
        <div className="field span-2">
          <label className="label" htmlFor="t-name">Tournament name</label>
          <input className="input" id="t-name" name="name" required minLength={3} maxLength={120} defaultValue={tournament?.name || ""} placeholder="e.g. Harbor Point Spring Open" />
          <span className="hint">The public URL is generated from the name, for example /tournaments/harbor-point-spring-open.</span>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="t-summary">
            <span>Short summary</span>
            <span className="opt">Shown on event cards</span>
          </label>
          <input className="input" id="t-summary" name="summary" maxLength={220} defaultValue={tournament?.summary || ""} placeholder="One line players see when browsing tournaments." />
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="t-description">
            <span>Full description</span>
            <span className="opt">Markdown not needed — plain paragraphs</span>
          </label>
          <textarea className="textarea" id="t-description" name="description" rows={4} maxLength={6000} defaultValue={tournament?.description || ""} placeholder="Format, schedule, food, parking, what players should bring…" />
        </div>

        <div className="field">
          <label className="label" htmlFor="t-start">Start date</label>
          <DateField id="t-start" name="startDate" variant="input" required defaultValue={tournament ? toDateInput(tournament.startDate) : defaultStart} />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-end">End date</label>
          <DateField id="t-end" name="endDate" variant="input" required defaultValue={tournament ? toDateInput(tournament.endDate) : defaultEnd} />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-reg-open">
            <span>Registration opens</span>
            <span className="opt">Optional</span>
          </label>
          <DateField id="t-reg-open" name="regOpensAt" variant="input" withTime defaultValue={toDateTimeInput(tournament?.regOpensAt)} />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-reg-close">
            <span>Registration closes</span>
            <span className="opt">Optional</span>
          </label>
          <DateField id="t-reg-close" name="regClosesAt" variant="input" withTime defaultValue={toDateTimeInput(tournament?.regClosesAt)} />
          <span className="hint">Online registration blocks new entries after this time.</span>
        </div>

        <div className="field span-2">
          <label className="label" htmlFor="t-venue">
            <span>Venue name</span>
            <span className="opt">Optional — defaults to the club name</span>
          </label>
          <input className="input" id="t-venue" name="venueName" maxLength={120} defaultValue={tournament?.venueName || ""} placeholder={club.name} />
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="t-address">
            <span>Street address</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id="t-address" name="address" maxLength={160} defaultValue={tournament?.address || ""} placeholder="Street address for players and maps" />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-city">City</label>
          <input className="input" id="t-city" name="city" required maxLength={60} defaultValue={tournament?.city ?? club.city} />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-state">State</label>
          <select className="select" id="t-state" name="state" required defaultValue={tournament?.state ?? club.state}>
            {US_STATES.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="label" htmlFor="t-regfee">
            <span>Tournament registration fee</span>
            <span className="opt">USD, per player entry</span>
          </label>
          <input className="input" id="t-regfee" name="registrationFee" type="number" min="0" step="0.01" defaultValue={dollarsInput(tournament?.registrationFeeCents ?? 0) || "0"} />
          <span className="hint">Added to each division&apos;s entry fee at checkout. Price tiers on the tournament page can replace it until they end. Set 0 for free events.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor="t-prize">
            <span>Prize pool</span>
            <span className="opt">USD, optional display value</span>
          </label>
          <input className="input" id="t-prize" name="prizePool" type="number" min="0" step="0.01" defaultValue={dollarsInput(tournament?.prizePoolCents ?? 0) || "0"} />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-ball">
            <span>Ball</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id="t-ball" name="ball" maxLength={60} defaultValue={tournament?.ball || ""} placeholder="e.g. Franklin X-40" />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-director">Tournament director</label>
          <select className="select" id="t-director" name="directorId" defaultValue={tournament?.directorId || ""}>
            <option value="">Not assigned</option>
            {directors.map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
          <span className="hint">Choose a club owner, admin or staff member.</span>
        </div>

        <div className="field">
          <label className="label" htmlFor="t-contact-name">
            <span>Contact name</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id="t-contact-name" name="contactName" maxLength={80} defaultValue={tournament?.contactName || ""} placeholder="Who should players ask for?" />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-contact-email">
            <span>Contact email</span>
            <span className="opt">Optional — defaults to club email</span>
          </label>
          <input className="input" id="t-contact-email" name="contactEmail" type="email" maxLength={120} defaultValue={tournament?.contactEmail || club.email} />
        </div>
        <div className="field">
          <label className="label" htmlFor="t-contact-phone">
            <span>Contact phone</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id="t-contact-phone" name="contactPhone" type="tel" maxLength={30} defaultValue={tournament?.contactPhone || club.phone || ""} />
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="t-prizeinfo">
            <span>Prize details</span>
            <span className="opt">Optional</span>
          </label>
          <textarea className="textarea" id="t-prizeinfo" name="prizeInfo" rows={2} maxLength={1200} defaultValue={tournament?.prizeInfo || ""} placeholder="Payouts by division, medals, prizes…" />
        </div>
        <div className="field span-2">
          <label className="label" htmlFor="t-rules">
            <span>Rules &amp; format notes</span>
            <span className="opt">Optional</span>
          </label>
          <textarea className="textarea" id="t-rules" name="rulesInfo" rows={3} maxLength={2000} defaultValue={tournament?.rulesInfo || ""} placeholder="Round robin games to 11, playoffs, warm-up times, refund policy…" />
        </div>
        <label className="check span-2">
          <input type="checkbox" name="waiverRequired" defaultChecked={tournament?.waiverRequired ?? false} />
          <span>
            <strong>Ask players to sign the club waiver.</strong> Uses the waiver text from the club settings. If the club waiver is off or empty, players are not asked.
          </span>
        </label>
        <label className="check span-2">
          <input type="checkbox" name="passFees" defaultChecked={tournament?.passFees ?? false} />
          <span>
            <strong>Pass the card processing fee to players.</strong> Adds 2.9% + $0.30 of the entry price after any discount to the player&apos;s total at checkout. Leave unticked and the club covers it.
          </span>
        </label>
        {duprOn ? (
          <>
            <label className="check span-2">
              <input type="checkbox" name="duprSubmit" defaultChecked={tournament?.duprSubmit ?? false} />
              <span>
                <strong>Send results to DUPR.</strong> Completed singles and doubles matches go to DUPR when a score is saved. Every
                player in the event needs a connected DUPR account with BASIC_L1 eligibility. ThirdShot checks each player when they
                register, or when an organizer adds them. Check, resend or remove results on the DUPR tab. Off by default.
              </span>
            </label>
            <div className="field">
              <label className="label" htmlFor="t-dupr-type">DUPR match type</label>
              <select className="select" id="t-dupr-type" name="duprMatchType" defaultValue={tournament?.duprMatchType === "RALLY" ? "RALLY" : "SIDEOUT"}>
                <option value="SIDEOUT">Sideout scoring</option>
                <option value="RALLY">Rally scoring</option>
              </select>
              <span className="hint">Use sideout scoring for standard pickleball. Choose rally only when a point is scored on every rally.</span>
            </div>
            <label className="check span-2">
              <input type="checkbox" name="duprPremiumOnly" defaultChecked={tournament?.duprPremiumOnly ?? false} />
              <span>
                <strong>DUPR+ members only.</strong> Only players with an active DUPR+ membership can register or be added to a team in
                this tournament. ThirdShot checks each player with DUPR when they register, or when an organizer adds them. Off by default.
              </span>
            </label>
          </>
        ) : null}
        {isAdmin ? (
          <label className="check span-2">
            <input type="checkbox" name="isFeatured" defaultChecked={tournament?.isFeatured ?? false} />
            <span>
              <strong>Feature on the home page.</strong> Platform admin only. Featured published tournaments appear in the hero and featured strip.
            </span>
          </label>
        ) : null}
      </div>
    </ActionForm>
  );
}
