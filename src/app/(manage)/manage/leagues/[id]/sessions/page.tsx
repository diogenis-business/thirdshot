import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Plus, Trash2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fullName, toDateInput } from "@/lib/format";
import { requireLeagueManager } from "@/lib/manage";
import { Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import TimeField from "@/components/client/TimeField";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { SubmitButton } from "@/components/client/SubmitButton";
import { LeagueTabs } from "@/components/app/ManageNav";
import { addSessionSubAction, deleteSessionAction, removeSessionSubAction, saveSessionAction } from "@/app/actions/manage-leagues";

export const metadata = { title: "League sessions" };

type SessionValues = {
  id: string;
  name: string;
  sessionNumber: number;
  date: Date;
  startTime: string | null;
  endTime: string | null;
  venue: string | null;
  notes: string | null;
  status: string;
};

function SessionFields({ leagueId, session, defaultNumber, defaultVenue, submitLabel }: { leagueId: string; session?: SessionValues; defaultNumber?: number; defaultVenue?: string | null; submitLabel: string }) {
  const key = session?.id || "new";
  return (
    <ActionForm action={saveSessionAction} submitLabel={submitLabel} pendingText="Saving session…" submitClassName="btn btn-primary">
      <input type="hidden" name="leagueId" value={leagueId} />
      {session ? <input type="hidden" name="sessionId" value={session.id} /> : null}
      <div className="form-grid-3">
        <div className="field">
          <label className="label" htmlFor={`s-name-${key}`}>Session name</label>
          <input className="input" id={`s-name-${key}`} name="name" required minLength={2} maxLength={80} defaultValue={session?.name || ""} placeholder="e.g. Week 1" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`s-num-${key}`}>Session number</label>
          <input className="input" id={`s-num-${key}`} name="sessionNumber" type="number" required min={1} max={200} step={1} defaultValue={session?.sessionNumber ?? defaultNumber ?? 1} />
          <span className="hint">Match rounds map to sessions in number order.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`s-date-${key}`}>Date</label>
          <DateField id={`s-date-${key}`} name="date" variant="input" required defaultValue={session ? toDateInput(session.date) : ""} />
        </div>
        <div className="field">
          <label className="label" htmlFor={`s-start-${key}`}>
            <span>Start time</span>
            <span className="opt">Optional</span>
          </label>
          <TimeField id={`s-start-${key}`} name="startTime" defaultValue={session?.startTime || ""} />
        </div>
        <div className="field">
          <label className="label" htmlFor={`s-end-${key}`}>
            <span>End time</span>
            <span className="opt">Optional</span>
          </label>
          <TimeField id={`s-end-${key}`} name="endTime" defaultValue={session?.endTime || ""} />
        </div>
        <div className="field">
          <label className="label" htmlFor={`s-status-${key}`}>Status</label>
          <select className="select" id={`s-status-${key}`} name="status" defaultValue={session?.status || "SCHEDULED"}>
            <option value="SCHEDULED">Scheduled</option>
            <option value="IN_PROGRESS">In progress</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor={`s-venue-${key}`}>
            <span>Venue</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`s-venue-${key}`} name="venue" maxLength={120} defaultValue={session?.venue || defaultVenue || ""} placeholder="Where this session is played" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`s-notes-${key}`}>
            <span>Notes</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`s-notes-${key}`} name="notes" maxLength={400} defaultValue={session?.notes || ""} placeholder="Parking, warm-up time, theme night…" />
        </div>
      </div>
    </ActionForm>
  );
}

export default async function LeagueSessionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/leagues/${id}/sessions`);
  const league = await prisma.league.findUnique({
    where: { id },
    include: {
      club: { select: { name: true } },
      sessions: {
        orderBy: { sessionNumber: "asc" },
        include: {
          _count: { select: { matches: true } },
          matches: { select: { status: true } },
          subs: {
            orderBy: { createdAt: "asc" },
            include: {
              team: { select: { id: true, name: true, leagueDivision: { select: { name: true } }, members: { where: { role: { not: "SUB" } }, include: { user: { select: { firstName: true, lastName: true } } } } } },
              user: { select: { firstName: true, lastName: true, username: true } },
            },
          },
          nightPicks: {
            orderBy: { createdAt: "asc" },
            include: { signup: { select: { status: true, user: { select: { firstName: true, lastName: true, username: true } } } } },
          },
        },
      },
      divisions: {
        orderBy: { sortOrder: "asc" },
        select: {
          name: true,
          teams: {
            where: { status: "ACTIVE" },
            orderBy: { name: "asc" },
            select: { id: true, name: true, members: { where: { role: { not: "SUB" } }, include: { user: { select: { firstName: true, lastName: true } } } } },
          },
        },
      },
      _count: { select: { divisions: true } },
    },
  });
  if (!league) notFound();
  await requireLeagueManager(user, league.clubId);
  // Every active team in this league, for the substitute picker.
  const teamOptions = league.divisions.flatMap((d) =>
    d.teams.map((t) => {
      const players = t.members.map((m) => `${m.user.firstName} ${m.user.lastName}`).join(" / ");
      return { id: t.id, label: `${t.name || players || "Team"} · ${d.name}` };
    }),
  );

  const nextNumber = (league.sessions.reduce((max, s) => Math.max(max, s.sessionNumber), 0) || 0) + 1;
  // A session's stored status can lag behind its matches; show what the matches say.
  const sessionStatus = (s: (typeof league.sessions)[number]) => {
    const scheduled = s.matches.filter((m) => m.status !== "CANCELLED");
    if (s.status === "COMPLETED" || scheduled.length === 0) return s.status;
    if (scheduled.every((m) => m.status === "COMPLETED")) return "COMPLETED";
    if (scheduled.some((m) => m.status === "IN_PROGRESS" || m.status === "COMPLETED")) return "IN_PROGRESS";
    return s.status;
  };

  return (
    <>
      <PageHead
        eyebrow={`${league.name} · Sessions`}
        title="Weekly sessions"
        description="Set the dates, times and venues for league nights. Schedule rounds are assigned to sessions in number order."
        actions={
          <>
            <Link href={`/manage/leagues/${league.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/leagues/${league.id}/schedule`} className="btn btn-primary btn-sm">
              Schedule &amp; courts
            </Link>
          </>
        }
      />
      <LeagueTabs id={league.id} active="sessions" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="alert mb-3" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
        <CalendarDays size={16} />
        <span>
          You do not need to create sessions before generating the schedule: if none exist, schedule generation creates {league.format === "FIXED_DOUBLES" || league.format === "ROUND_ROBIN" || league.format === "INTER_CLUB" ? "one weekly session per round" : "weekly sessions"} starting on the season start date at 6:30 PM.
        </span>
      </div>

      <div className="detail-grid">
        <div className="detail-main">
          {league.sessions.length === 0 ? (
            <div className="card card-pad-lg mb-3">
              <div className="empty" style={{ padding: "18px 10px" }}>
                <div className="empty-icon">
                  <CalendarDays size={20} />
                </div>
                <h3 style={{ fontSize: 19 }}>No sessions scheduled yet</h3>
                <p>Add your first league night on the right, or generate the schedule and let ThirdShot create weekly sessions for you.</p>
              </div>
            </div>
          ) : (
            <div className="stack">
              {league.sessions.map((s) => (
                <div className="card card-pad" key={s.id}>
                  <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                    <div>
                      <div className="row-wrap" style={{ gap: 7 }}>
                        <h3 style={{ fontSize: 20 }}>{s.name}</h3>
                        <span className="badge badge-neutral">Session {s.sessionNumber}</span>
                        <StatusBadge status={sessionStatus(s)} />
                      </div>
                      <div className="small muted mt-1">
                        {fmtDate(s.date, "long")}
                        {s.startTime ? ` · ${s.startTime}${s.endTime ? `–${s.endTime}` : ""}` : ""}
                        {s.venue ? ` · ${s.venue}` : ""} · {s._count.matches} match{s._count.matches === 1 ? "" : "es"} assigned
                      </div>
                      {s.notes ? <p className="small muted mt-1">{s.notes}</p> : null}
                    </div>
                    {s._count.matches === 0 ? (
                      <form action={deleteSessionAction}>
                        <input type="hidden" name="sessionId" value={s.id} />
                        <input type="hidden" name="leagueId" value={league.id} />
                        <ConfirmSubmit
                          confirmTitle={`Delete ${s.name}?`}
                          confirmMessage="This session has no matches assigned, so it can be removed safely."
                          confirmLabel="Delete session"
                          className="btn btn-ghost btn-sm"
                        >
                          <Trash2 size={14} /> Delete
                        </ConfirmSubmit>
                      </form>
                    ) : (
                      <span className="tiny muted">Has {s._count.matches} match{s._count.matches === 1 ? "" : "es"} — move or delete them before removing the session.</span>
                    )}
                  </div>
                  {(() => {
                    const dropIns = s.nightPicks.filter((p) => p.signup.status !== "CANCELLED");
                    return (
                      <div className="mt-3" style={{ background: "var(--surface-2)", borderRadius: 12, padding: "12px 14px" }}>
                        <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
                          <strong style={{ fontSize: 14 }}>Drop-ins &amp; substitutes</strong>
                          <span className="tiny muted">
                            {dropIns.length} single-night sign-up{dropIns.length === 1 ? "" : "s"} · {s.subs.length} substitute{s.subs.length === 1 ? "" : "s"} set
                          </span>
                        </div>
                        <p className="small muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
                          {dropIns.length === 0
                            ? league.nightSignupEnabled
                              ? "No single-night sign-ups for this night yet."
                              : "Single-night sign-ups are off for this league. Turn them on in the league details to let players pick nights."
                            : `Signed up for this night: ${dropIns.map((p) => `${fullName(p.signup.user)} (@${p.signup.user.username})`).join(", ")}.`}
                        </p>
                        {s.subs.length > 0 ? (
                          <div className="stack-sm mt-2">
                            {s.subs.map((sub) => {
                              const players = sub.team.members.map((m) => fullName(m.user)).join(" / ");
                              return (
                                <div key={sub.id} className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
                                  <span className="small">
                                    <strong>{sub.team.name || players || "Team"}</strong>
                                    {sub.team.leagueDivision ? ` (${sub.team.leagueDivision.name})` : ""} — sub: {fullName(sub.user)} (@{sub.user.username})
                                  </span>
                                  <form action={removeSessionSubAction}>
                                    <input type="hidden" name="subId" value={sub.id} />
                                    <input type="hidden" name="leagueId" value={league.id} />
                                    <SubmitButton className="btn btn-ghost btn-sm" pendingText="Removing…">
                                      <Trash2 size={13} /> Remove
                                    </SubmitButton>
                                  </form>
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                        {teamOptions.length === 0 ? (
                          <p className="tiny muted mt-2">Add team entries before setting substitutes.</p>
                        ) : (
                          <div className="mt-2">
                            <ActionForm action={addSessionSubAction} submitLabel="Set substitute" submitClassName="btn btn-outline btn-sm" pendingText="Saving…">
                              <input type="hidden" name="leagueId" value={league.id} />
                              <input type="hidden" name="sessionId" value={s.id} />
                              <div className="form-grid">
                                <div className="field">
                                  <label className="label" htmlFor={`sub-team-${s.id}`}>Team</label>
                                  <select className="select" id={`sub-team-${s.id}`} name="teamId" required defaultValue="">
                                    <option value="" disabled>Choose a team</option>
                                    {teamOptions.map((t) => (
                                      <option key={t.id} value={t.id}>{t.label}</option>
                                    ))}
                                  </select>
                                </div>
                                <div className="field">
                                  <label className="label" htmlFor={`sub-player-${s.id}`}>Substitute username or email</label>
                                  <input className="input" id={`sub-player-${s.id}`} name="player" required maxLength={120} placeholder="@username or email" autoComplete="off" />
                                </div>
                              </div>
                              <p className="tiny muted" style={{ marginTop: 6 }}>One substitute per team per night. Setting a new substitute replaces the old one. The substitute must have a free account and gets a notice.</p>
                            </ActionForm>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  <details className="faq-item mt-3" style={{ background: "var(--surface-2)" }}>
                    <summary style={{ fontSize: 14 }}>Edit session</summary>
                    <div style={{ marginTop: 14 }}>
                      <SessionFields leagueId={league.id} session={s} defaultVenue={league.venueName || league.club.name} submitLabel="Save session changes" />
                    </div>
                  </details>
                </div>
              ))}
            </div>
          )}
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <div className="row" style={{ alignItems: "center", gap: 8, marginBottom: 8 }}>
              <span className="stat-icon">
                <Plus size={16} />
              </span>
              <div>
                <span className="eyebrow">Add a session</span>
                <h3 style={{ marginTop: 2, fontSize: 20 }}>New league night</h3>
              </div>
            </div>
            {league._count.divisions === 0 ? (
              <p className="small muted mb-2">You can plan sessions now — you will need at least one division before scheduling matches.</p>
            ) : null}
            <SessionFields leagueId={league.id} defaultNumber={nextNumber} defaultVenue={league.venueName || league.club.name} submitLabel="Add session" />
          </div>
        </aside>
      </div>
    </>
  );
}
