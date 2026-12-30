import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CalendarDays, ExternalLink, MapPin, Trash2, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fullName, fmtDate, fmtDateRange, label as pretty, money } from "@/lib/format";
import { requireTournamentManager } from "@/lib/manage";
import { Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { TournamentTabs } from "@/components/app/ManageNav";
import { TournamentForm } from "@/components/app/TournamentForm";
import { PricingManager } from "@/components/app/PricingManager";
import { PrizeEditor } from "@/components/app/PrizeEditor";
import { setTournamentStatusAction, deleteTournamentAction } from "@/app/actions/manage-tournaments";

export const metadata = { title: "Tournament overview" };

const STATUS_HELP: Record<string, string> = {
  DRAFT: "Only organizers can see it. Edit details and add divisions safely.",
  PUBLISHED: "Visible on the public site. Players can register and pay online for open divisions.",
  REGISTRATION_CLOSED: "Visible publicly, but new online entries are blocked. Divisions switch to closed.",
  IN_PROGRESS: "The draw is live. Court times, scores and brackets update in real time. New online entries are blocked.",
  COMPLETED: "Final standings and champion are public. Reopen to IN_PROGRESS to correct a result.",
  CANCELLED: "Withdrawn from the public calendar. Registered players are notified to contact the club about refunds.",
};

export default async function TournamentOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}`);
  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      club: true,
      director: { select: { id: true, firstName: true, lastName: true } },
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          _count: {
            select: {
              registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } },
              teams: { where: { status: "ACTIVE" } },
              matches: true,
            },
          },
        },
      },
      priceTiers: { orderBy: { endsAt: "asc" } },
      discountCodes: { orderBy: { createdAt: "desc" } },
      prizes: { select: { divisionId: true, place: true, description: true }, orderBy: { place: "asc" } },
      _count: { select: { registrations: true, matches: true, brackets: true } },
    },
  });
  if (!tournament) notFound();
  await requireTournamentManager(user, tournament.clubId);

  const staff = await prisma.clubMembership.findMany({
    where: { clubId: tournament.clubId, status: "ACTIVE", role: { in: ["OWNER", "ADMIN", "STAFF"] } },
    include: { user: { select: { id: true, firstName: true, lastName: true } } },
    orderBy: { joinedAt: "asc" },
  });
  const directors = staff.map((m) => ({
    id: m.userId,
    label: `${fullName(m.user)} · ${m.role.toLowerCase()}${m.title ? ` (${m.title})` : ""}${m.userId === user.id ? " — you" : ""}`,
  }));

  const totalEntries = tournament.divisions.reduce((sum, d) => sum + d._count.registrations, 0);
  const statuses = ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

  return (
    <>
      <PageHead
        eyebrow={`${tournament.club.name} · Tournament manager`}
        title={tournament.name}
        description={`${fmtDateRange(tournament.startDate, tournament.endDate)} · ${tournament.venueName || tournament.club.name}, ${tournament.city}, ${tournament.state}`}
        actions={
          <>
            {tournament.status !== "DRAFT" ? (
              <Link href={`/tournaments/${tournament.slug}`} className="btn btn-outline btn-sm" target="_blank">
                <ExternalLink size={14} /> Public page
              </Link>
            ) : null}
            <Link href={`/manage/tournaments/${tournament.id}/registrations`} className="btn btn-primary btn-sm">
              Registrations <ArrowRight size={14} />
            </Link>
          </>
        }
      />
      <TournamentTabs id={tournament.id} active="overview" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Lifecycle</span>
                <h3 style={{ marginTop: 3 }}>Status &amp; next step</h3>
              </div>
              <StatusBadge status={tournament.status} className="badge-lg" />
            </div>
            <p className="small muted" style={{ lineHeight: 1.55 }}>{STATUS_HELP[tournament.status]}</p>
            <div className="divider" />
            <ActionForm action={setTournamentStatusAction} submitLabel="Update status" pendingText="Updating…" submitClassName="btn btn-primary">
              <input type="hidden" name="tournamentId" value={tournament.id} />
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="status">Change status to</label>
                  <select className="select" id="status" name="status" defaultValue={tournament.status}>
                    {statuses.map((s) => (
                      <option key={s} value={s}>{pretty(s)}</option>
                    ))}
                  </select>
                  <span className="hint">Publishing notifies no one automatically; starting, completing or cancelling notifies registered players.</span>
                </div>
                <div className="field">
                  <span className="label">Checklist before changing status</span>
                  <ul className="tick-list small">
                    <li>Publish needs at least one division.</li>
                    <li>In progress needs a generated draw.</li>
                    <li>Completed needs every bracket match finished.</li>
                  </ul>
                </div>
              </div>
            </ActionForm>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Draw setup</span>
                <h3 style={{ marginTop: 3 }}>Divisions at a glance</h3>
              </div>
              <Link href={`/manage/tournaments/${tournament.id}/divisions`} className="link-arrow">
                Manage divisions <ArrowRight size={14} />
              </Link>
            </div>
            {tournament.divisions.length === 0 ? (
              <div className="empty" style={{ padding: "22px 12px" }}>
                <h3 style={{ fontSize: 17 }}>No divisions yet</h3>
                <p style={{ marginBottom: 12 }}>Add at least one division before publishing the tournament.</p>
                <Link href={`/manage/tournaments/${tournament.id}/divisions`} className="btn btn-primary btn-sm">
                  Add a division
                </Link>
              </div>
            ) : (
              <div className="mini-list">
                {tournament.divisions.map((d) => (
                  <div className="mini-item" key={d.id}>
                    <div className="mini-item-icon">
                      <Trophy size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>{d.name}</strong>
                      <span>
                        {pretty(d.format)} · {pretty(d.category)} · {d.teamSize === 1 ? "Singles" : `${d.teamSize}-player teams`} · {d._count.registrations} / {d.maxTeams} entries · {d._count.matches} matches
                      </span>
                    </div>
                    <div className="mini-item-side" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <StatusBadge status={d.status} />
                      <Link href={`/manage/tournaments/${tournament.id}/brackets?division=${d.id}`} className="btn btn-outline btn-sm">
                        Draw
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card card-pad-lg">
            <div className="card-head">
              <div>
                <span className="eyebrow">Details</span>
                <h3 style={{ marginTop: 3 }}>Edit tournament</h3>
                <p className="small muted mt-1">Changes apply immediately to the public page and registration checkout.</p>
              </div>
            </div>
            <TournamentForm club={tournament.club} directors={directors} isAdmin={user.role === "PLATFORM_ADMIN"} tournament={tournament} />
          </div>

          <PrizeEditor
            tournamentId={tournament.id}
            divisions={tournament.divisions.map((d) => ({ id: d.id, name: d.name }))}
            prizes={tournament.prizes}
          />

          <PricingManager
            kind="tournament"
            eventId={tournament.id}
            tiers={tournament.priceTiers}
            codes={tournament.discountCodes}
            baseFeeCents={tournament.registrationFeeCents}
            feeName="tournament registration fee"
          />
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Quick stats</span>
            <h3 style={{ marginTop: 4 }}>{tournament.name}</h3>
            <div className="rating-grid mt-2">
              <div className="rating-box">
                <span>Divisions</span>
                <strong>{tournament.divisions.length}</strong>
              </div>
              <div className="rating-box">
                <span>Entries</span>
                <strong>{totalEntries}</strong>
              </div>
              <div className="rating-box">
                <span>Matches</span>
                <strong>{tournament._count.matches}</strong>
              </div>
            </div>
            <div className="divider" />
            <div className="stack-sm small">
              <div className="row-between"><span className="muted">Dates</span><strong>{fmtDateRange(tournament.startDate, tournament.endDate)}</strong></div>
              <div className="row-between"><span className="muted">Base fee</span><strong>{money(tournament.registrationFeeCents)}</strong></div>
              <div className="row-between"><span className="muted">Prize pool</span><strong>{tournament.prizePoolCents ? money(tournament.prizePoolCents) : "—"}</strong></div>
              <div className="row-between"><span className="muted">Director</span><strong>{tournament.director ? fullName(tournament.director) : "Unassigned"}</strong></div>
              <div className="row-between"><span className="muted">Registration closes</span><strong>{tournament.regClosesAt ? fmtDate(tournament.regClosesAt, "long") : "Not set"}</strong></div>
            </div>
            <div className="stack-sm mt-3 small muted">
              <span><MapPin size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />{tournament.venueName || tournament.club.name}, {tournament.city}, {tournament.state}</span>
              <span><CalendarDays size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />Created {fmtDate(tournament.createdAt, "short")}</span>
            </div>
          </div>

          <div className="side-box">
            <span className="eyebrow">Run the event</span>
            <Link href={`/manage/tournaments/${tournament.id}/prep`} className="btn btn-primary btn-block btn-sm" style={{ marginTop: 10 }}>
              Open Event Planner <ArrowRight size={14} />
            </Link>
            <p className="small muted" style={{ margin: "8px 0 12px" }}>Check teams, balances, ratings, ages and field size.</p>
            <div className="stack-sm">
              <Link href={`/manage/tournaments/${tournament.id}/registrations`} className="side-step">1. Registrations &amp; payments <ArrowRight size={13} /></Link>
              <Link href={`/manage/tournaments/${tournament.id}/teams`} className="side-step">2. Teams, seeds &amp; partners <ArrowRight size={13} /></Link>
              <Link href={`/manage/tournaments/${tournament.id}/brackets`} className="side-step">3. Generate the draw <ArrowRight size={13} /></Link>
              <Link href={`/manage/tournaments/${tournament.id}/schedule`} className="side-step">4. Assign courts &amp; times <ArrowRight size={13} /></Link>
              <Link href={`/manage/tournaments/${tournament.id}/console`} className="side-step">5. Run match day <ArrowRight size={13} /></Link>
              <Link href={`/manage/tournaments/${tournament.id}/results`} className="side-step">6. Review &amp; publish results <ArrowRight size={13} /></Link>
            </div>
          </div>

          {["DRAFT", "CANCELLED"].includes(tournament.status) ? (
            <div className="side-box">
              <span className="eyebrow">Danger zone</span>
              <h3 style={{ marginTop: 4, fontSize: 18 }}>Delete tournament</h3>
              <p className="small muted mt-1" style={{ lineHeight: 1.5 }}>Only draft or cancelled tournaments without match history can be deleted. This cannot be undone.</p>
              <form action={deleteTournamentAction} className="mt-2">
                <input type="hidden" name="tournamentId" value={tournament.id} />
                <ConfirmSubmit
                  confirmTitle={`Delete ${tournament.name}?`}
                  confirmMessage="The tournament, its divisions, entries and brackets will be permanently removed. This cannot be undone."
                  confirmLabel="Delete tournament"
                  className="btn btn-danger btn-sm"
                >
                  <Trash2 size={14} /> Delete tournament
                </ConfirmSubmit>
              </form>
            </div>
          ) : null}
        </aside>
      </div>
    </>
  );
}
