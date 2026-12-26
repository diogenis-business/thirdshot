import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CalendarDays, ExternalLink, ListChecks, MapPin, Trash2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateRange, fullName, label as pretty, leagueFormatLabel, money } from "@/lib/format";
import { requireLeagueManager } from "@/lib/manage";
import { Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { LeagueTabs } from "@/components/app/ManageNav";
import { LeagueForm } from "@/components/app/LeagueForm";
import { PricingManager } from "@/components/app/PricingManager";
import { deleteLeagueAction, setLeagueStatusAction } from "@/app/actions/manage-leagues";

export const metadata = { title: "League overview" };

const STATUS_HELP: Record<string, string> = {
  DRAFT: "Only organizers can see it. Edit details and add divisions safely.",
  PUBLISHED: "Visible on the public site. Captains can register teams and pay the team fee online.",
  REGISTRATION_CLOSED: "Visible publicly, but new team entries are blocked while you prepare the schedule.",
  IN_PROGRESS: "The season is live. Weekly schedules, scores and standings update as matches finish.",
  COMPLETED: "Final standings and results are public. Reopen to IN_PROGRESS to correct a result.",
  CANCELLED: "Withdrawn from the public calendar. Registered captains are notified to contact the club about refunds.",
};

export default async function LeagueOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/leagues/${id}`);
  const league = await prisma.league.findUnique({
    where: { id },
    include: {
      club: true,
      commissioner: { select: { firstName: true, lastName: true, username: true } },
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
      sessions: { orderBy: { sessionNumber: "asc" }, select: { id: true, name: true, status: true } },
      priceTiers: { orderBy: { endsAt: "asc" } },
      discountCodes: { orderBy: { createdAt: "desc" } },
      _count: { select: { registrations: true, matches: true, sessions: true } },
    },
  });
  if (!league) notFound();
  await requireLeagueManager(user, league.clubId);

  const statuses = ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];
  const totalEntries = league.divisions.reduce((sum, d) => sum + d._count.registrations, 0);
  const formatLabel = leagueFormatLabel(league.format, league.divisions[0]?.teamSize);

  return (
    <>
      <PageHead
        eyebrow={`${league.club.name} · League manager`}
        title={league.name}
        description={`${fmtDateRange(league.startDate, league.endDate)} · ${league.venueName || league.club.name}, ${league.city}, ${league.state}`}
        actions={
          <>
            {league.status !== "DRAFT" ? (
              <Link href={`/leagues/${league.slug}`} className="btn btn-outline btn-sm" target="_blank">
                <ExternalLink size={14} /> Public page
              </Link>
            ) : null}
            <Link href={`/manage/leagues/${league.id}/registrations`} className="btn btn-primary btn-sm">
              Registrations <ArrowRight size={14} />
            </Link>
          </>
        }
      />
      <LeagueTabs id={league.id} active="overview" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Lifecycle</span>
                <h3 style={{ marginTop: 3 }}>Status &amp; next step</h3>
              </div>
              <StatusBadge status={league.status} className="badge-lg" />
            </div>
            <p className="small muted" style={{ lineHeight: 1.55 }}>{STATUS_HELP[league.status]}</p>
            <div className="divider" />
            <ActionForm action={setLeagueStatusAction} submitLabel="Update status" pendingText="Updating…" submitClassName="btn btn-primary">
              <input type="hidden" name="leagueId" value={league.id} />
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="status">Change status to</label>
                  <select className="select" id="status" name="status" defaultValue={league.status}>
                    {statuses.map((s) => (
                      <option key={s} value={s}>{pretty(s)}</option>
                    ))}
                  </select>
                  <span className="hint">Starting, completing or cancelling notifies registered captains and players.</span>
                </div>
                <div className="field">
                  <span className="label">Checklist before changing status</span>
                  <ul className="tick-list small">
                    <li>Publish needs at least one division.</li>
                    <li>In progress needs a generated schedule.</li>
                    <li>Completed needs every scheduled match finished or cancelled.</li>
                  </ul>
                </div>
              </div>
            </ActionForm>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Season setup</span>
                <h3 style={{ marginTop: 3 }}>Divisions at a glance</h3>
              </div>
              <Link href={`/manage/leagues/${league.id}/divisions`} className="link-arrow">
                Manage divisions <ArrowRight size={14} />
              </Link>
            </div>
            {league.divisions.length === 0 ? (
              <div className="empty" style={{ padding: "22px 12px" }}>
                <h3 style={{ fontSize: 17 }}>No divisions yet</h3>
                <p style={{ marginBottom: 12 }}>Add at least one division before publishing the league.</p>
                <Link href={`/manage/leagues/${league.id}/divisions`} className="btn btn-primary btn-sm">
                  Add a division
                </Link>
              </div>
            ) : (
              <div className="mini-list">
                {league.divisions.map((d) => (
                  <div className="mini-item" key={d.id}>
                    <div className="mini-item-icon">
                      <ListChecks size={15} />
                    </div>
                    <div className="mini-item-main">
                      <strong>{d.name}</strong>
                      <span>
                        {d.teamSize === 1 ? "Singles" : `${d.teamSize}-player teams`} · {d._count.registrations} / {d.maxTeams} entries · {d._count.teams} active teams · {d._count.matches} matches
                      </span>
                    </div>
                    <div className="mini-item-side">
                      <Link href={`/manage/leagues/${league.id}/schedule?division=${d.id}`} className="btn btn-outline btn-sm">
                        Schedule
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
                <h3 style={{ marginTop: 3 }}>Edit league</h3>
                <p className="small muted mt-1">Changes apply immediately to the public page and team registration checkout.</p>
              </div>
            </div>
            <LeagueForm club={league.club} isAdmin={user.role === "PLATFORM_ADMIN"} league={league} />
          </div>

          <PricingManager
            kind="league"
            eventId={league.id}
            tiers={league.priceTiers}
            codes={league.discountCodes}
            baseFeeCents={league.feeCents}
            feeName="league team fee"
          />
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Quick stats</span>
            <h3 style={{ marginTop: 4 }}>{league.name}</h3>
            <div className="rating-grid mt-2">
              <div className="rating-box">
                <span>Teams</span>
                <strong>{totalEntries}</strong>
              </div>
              <div className="rating-box">
                <span>Sessions</span>
                <strong>{league._count.sessions}</strong>
              </div>
              <div className="rating-box">
                <span>Matches</span>
                <strong>{league._count.matches}</strong>
              </div>
            </div>
            <div className="divider" />
            <div className="stack-sm small">
              <div className="row-between"><span className="muted">Season</span><strong>{fmtDateRange(league.startDate, league.endDate)}</strong></div>
              <div className="row-between"><span className="muted">Format</span><strong>{formatLabel}</strong></div>
              {league.format === "INTER_CLUB" ? (
                <div className="row-between">
                  <span className="muted">Commissioner</span>
                  <strong>{league.commissioner ? fullName(league.commissioner) : league.club.name}</strong>
                </div>
              ) : null}
              <div className="row-between"><span className="muted">{formatLabel === "Singles league" ? "Player fee" : "Team fee"}</span><strong>{league.feeCents ? money(league.feeCents) : "Free"}</strong></div>
              <div className="row-between"><span className="muted">Match rules</span><strong>To {league.gamesTo}, win by {league.winBy}{league.pointsCap ? `, cap ${league.pointsCap}` : ""}</strong></div>
              <div className="row-between"><span className="muted">Registration closes</span><strong>{league.regClosesAt ? fmtDate(league.regClosesAt, "long") : "Not set"}</strong></div>
            </div>
            <div className="stack-sm mt-3 small muted">
              <span><MapPin size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />{league.venueName || league.club.name}, {league.city}, {league.state}</span>
              <span><CalendarDays size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />Created {fmtDate(league.createdAt, "short")}</span>
            </div>
          </div>

          <div className="side-box">
            <span className="eyebrow">Run the season</span>
            <div className="stack-sm mt-2">
              <Link href={`/manage/leagues/${league.id}/registrations`} className="side-step">1. Registrations &amp; payments <ArrowRight size={13} /></Link>
              <Link href={`/manage/leagues/${league.id}/teams`} className="side-step">2. Teams &amp; rosters <ArrowRight size={13} /></Link>
              <Link href={`/manage/leagues/${league.id}/sessions`} className="side-step">3. Weekly sessions <ArrowRight size={13} /></Link>
              <Link href={`/manage/leagues/${league.id}/schedule`} className="side-step">4. Generate schedule &amp; courts <ArrowRight size={13} /></Link>
              <Link href={`/manage/leagues/${league.id}/standings`} className="side-step">5. Standings &amp; player stats <ArrowRight size={13} /></Link>
            </div>
          </div>

          {["DRAFT", "CANCELLED"].includes(league.status) ? (
            <div className="side-box">
              <span className="eyebrow">Danger zone</span>
              <h3 style={{ marginTop: 4, fontSize: 18 }}>Delete league</h3>
              <p className="small muted mt-1" style={{ lineHeight: 1.5 }}>Only draft or cancelled leagues without match history can be deleted. This cannot be undone.</p>
              <form action={deleteLeagueAction} className="mt-2">
                <input type="hidden" name="leagueId" value={league.id} />
                <ConfirmSubmit
                  confirmTitle={`Delete ${league.name}?`}
                  confirmMessage="The league, its divisions, sessions, entries and schedule will be permanently removed. This cannot be undone."
                  confirmLabel="Delete league"
                  className="btn btn-danger btn-sm"
                >
                  <Trash2 size={14} /> Delete league
                </ConfirmSubmit>
              </form>
            </div>
          ) : null}
        </aside>
      </div>
    </>
  );
}
