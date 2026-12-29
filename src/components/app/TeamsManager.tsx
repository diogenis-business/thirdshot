import Link from "next/link";
import { ShieldAlert, UserPlus, Users } from "lucide-react";
import { ActionForm } from "@/components/client/ActionForm";
import { Badge, EmptyState, StatusBadge } from "@/components/ui";
import { money } from "@/lib/format";
import { refundCentsFor } from "@/lib/pricing";
import { addTeamMemberAction, addTeamSubstituteAction, removeTeamMemberAction, updateTeamAction } from "@/app/actions/manage-teams";

export type ManagedTeam = {
  id: string;
  name: string | null;
  seed: number | null;
  status: string;
  captainId: string | null;
  registration: { status: string; notes: string | null } | null;
  payment: { status: string; amountCents: number } | null;
  players: Array<{ memberId: string; userId: string; name: string; username: string; role: string }>;
  /** Home club for inter-club league teams. */
  club?: { name: string; slug: string } | null;
  /** Substitutes (inter-club leagues): not counted in team size or rating. */
  subs?: Array<{ memberId: string; userId: string; name: string; username: string; clubName: string | null }>;
  /** Average rating of a full roster (league divisions only). */
  rating?: number | null;
  /** "ok" or "out" when the division has a rating range and the roster is full. */
  ratingStatus?: "ok" | "out" | null;
};

export type ManagedDivision = {
  id: string;
  name: string;
  teamSize: number;
  maxTeams: number;
  teams: ManagedTeam[];
  /** Team rating range label when the league division has one. */
  ratingLabel?: string | null;
  /** "doubles" or "singles": which official DUPR rating the range uses. */
  ratingDiscipline?: string | null;
};

export function TeamsManager({
  divisions,
  emptyManageHref,
  kind,
  refundRate,
  interClub = false,
  allClubs = [],
  clubDashboardBase = null,
}: {
  divisions: ManagedDivision[];
  emptyManageHref: string;
  kind: "tournament" | "league";
  /** Refund rule from the current price tier, used as the default when a paid team is withdrawn. */
  refundRate: { percent: number; tierLabel: string | null };
  /** Inter-club league: show home clubs, club dashboards and substitutes. */
  interClub?: boolean;
  allClubs?: Array<{ id: string; name: string }>;
  /** Base path for club dashboards in this league, e.g. "/leagues/slug/clubs". */
  clubDashboardBase?: string | null;
}) {
  if (divisions.length === 0) {
    return (
      <div className="card card-pad-lg">
        <EmptyState icon={<Users />} title="No divisions yet" action={<Link href={emptyManageHref} className="btn btn-primary btn-sm">Add a division</Link>}>
          Teams are grouped by division. Create a division first, then entries and manual adds will show up here.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="stack-lg">
      {divisions.map((division) => {
        const active = division.teams.filter((t) => t.status === "ACTIVE");
        const complete = active.filter((t) => t.players.length >= division.teamSize);
        const needsRoster = active.length - complete.length;
        const waitlisted = division.teams.filter((t) => t.status === "WAITLISTED").length;
        return (
          <section key={division.id} id={`division-${division.id}`}>
            <div className="row-between mb-2" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
              <div>
                <span className="eyebrow">Division</span>
                <h2 style={{ fontSize: 24, marginTop: 3 }}>{division.name}</h2>
                <p className="small muted mt-1">
                  {division.teamSize === 1 ? "Singles entry" : `${division.teamSize}-player team`} · {active.length} active / {division.maxTeams} max · {complete.length} roster{complete.length === 1 ? "" : "s"} ready for the draw
                  {division.ratingLabel ? ` · ${division.ratingLabel}${division.ratingDiscipline ? ` (${division.ratingDiscipline} rating${division.teamSize === 1 ? "" : " average"})` : ""}` : ""}
                  {needsRoster > 0 ? ` · ${needsRoster} still need${needsRoster === 1 ? "s" : ""} player${needsRoster === 1 ? "" : "s"}` : ""}
                  {waitlisted > 0 ? ` · ${waitlisted} waitlisted` : ""}
                </p>
              </div>
              {needsRoster > 0 ? (
                <span className="badge badge-amber">
                  <ShieldAlert size={12} /> {needsRoster} incomplete
                </span>
              ) : active.length >= 2 ? (
                <span className="badge badge-green">Draw ready</span>
              ) : null}
            </div>

            {division.teams.length === 0 ? (
              <div className="card card-pad">
                <div className="empty" style={{ padding: "18px 10px" }}>
                  <h3 style={{ fontSize: 17 }}>No teams in {division.name}</h3>
                  <p style={{ marginBottom: 12 }}>
                    {kind === "tournament"
                      ? "Teams appear here when players register or when you add a manual entry."
                      : interClub
                        ? "Teams appear here when clubs apply or when you add a manual entry."
                        : "Teams appear here when captains register or when you add a manual entry."}
                  </p>
                  <Link href={kind === "tournament" ? emptyManageHref.replace(/\/divisions$/, "/registrations") : emptyManageHref.replace(/\/divisions$/, "/registrations")} className="btn btn-outline btn-sm">
                    Go to registrations
                  </Link>
                </div>
              </div>
            ) : (
              <div className="stack">
                {division.teams.map((team) => {
                  const playersFull = team.players.length >= division.teamSize;
                  const onWaitlist = team.status === "WAITLISTED";
                  const onApplication = team.status === "APPLIED";
                  const rosterEditable = team.status === "ACTIVE" || onWaitlist || onApplication;
                  const subs = team.subs ?? [];
                  const subEditable = interClub && rosterEditable;
                  return (
                    <div className="card card-pad" key={team.id} style={{ opacity: rosterEditable ? 1 : 0.72 }}>
                      <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                        <div>
                          <div className="row-wrap" style={{ gap: 7 }}>
                            <h3 style={{ fontSize: 19 }}>{team.name || "Unnamed team"}</h3>
                            {team.club && clubDashboardBase ? (
                              <Link href={`${clubDashboardBase}/${team.club.slug}`} className="badge badge-outline">
                                {team.club.name}
                              </Link>
                            ) : interClub && !team.club ? (
                              <Badge tone="amber">No home club</Badge>
                            ) : null}
                            {team.seed != null ? <Badge tone="lime">Seed {team.seed}</Badge> : <Badge tone="neutral">No seed</Badge>}
                            {team.status !== "ACTIVE" && team.status !== team.registration?.status ? <StatusBadge status={team.status} /> : null}
                            {team.registration ? <StatusBadge status={team.registration.status} /> : null}
                            {onWaitlist ? <Badge tone="amber">{kind === "tournament" ? "Not in draw yet — activates when promoted" : "Not in schedule yet — activates when promoted"}</Badge> : null}
                            {onApplication ? <Badge tone="blue">Not in the schedule until approved</Badge> : null}
                            {rosterEditable && playersFull ? <Badge tone="green">Roster full</Badge> : rosterEditable ? <Badge tone="amber">{division.teamSize - team.players.length} player{division.teamSize - team.players.length === 1 ? "" : "s"} needed</Badge> : null}
                            {playersFull && team.rating != null ? (
                              <Badge tone={team.ratingStatus === "out" ? "red" : team.ratingStatus === "ok" ? "green" : "neutral"}>
                                {division.teamSize === 1 ? "Rating" : "Team avg"} {team.rating.toFixed(2)}{team.ratingStatus === "out" ? " · outside range" : ""}
                              </Badge>
                            ) : playersFull && team.rating == null && division.ratingLabel ? (
                              <Badge tone="amber">Rating pending</Badge>
                            ) : null}
                          </div>
                          {team.registration?.notes ? <p className="small muted mt-1">Note: {team.registration.notes}</p> : null}
                        </div>
                        <span className="small muted">{team.players.length} / {division.teamSize} players</span>
                      </div>

                      <div className="divider" />

                      {team.players.length === 0 ? (
                        <p className="small muted">No players on this roster yet. Add the first player below.</p>
                      ) : (
                        <div className="stack-sm">
                          {team.players.map((p) => (
                            <div className="row-between" key={p.memberId} style={{ gap: 10, flexWrap: "wrap", padding: "4px 0" }}>
                              <span className="small">
                                <strong>{p.name}</strong> <span className="muted">@{p.username} · {p.role.toLowerCase()}{team.captainId === p.userId ? " · team captain" : ""}</span>
                              </span>
                              {team.players.length > 1 && rosterEditable ? (
                                <ActionForm
                                  action={removeTeamMemberAction}
                                  submitLabel="Remove"
                                  submitClassName="btn btn-ghost btn-sm"
                                  pendingText="Removing…"
                                  actionsClassName=""
                                  confirmTitle={`Remove ${p.name} from ${team.name || "this team"}?`}
                                  confirmMessage="The player is removed from the roster and notified. If this team is already in a draw or schedule, reset it before changing the roster."
                                  confirmLabel="Remove player"
                                >
                                  <input type="hidden" name="teamId" value={team.id} />
                                  <input type="hidden" name="memberId" value={p.memberId} />
                                </ActionForm>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}

                      {rosterEditable && !playersFull ? (
                        <>
                          <div className="divider" />
                          <ActionForm action={addTeamMemberAction} submitLabel="Add player to roster" pendingText="Adding…" submitClassName="btn btn-primary btn-sm">
                            <input type="hidden" name="teamId" value={team.id} />
                            <div className="form-grid-3">
                              <div className="field">
                                <label className="label" htmlFor={`add-member-${team.id}`}>Player username or email</label>
                                <input className="input" id={`add-member-${team.id}`} name="member" required placeholder="@username or email" />
                                <span className="hint">
                                  They need a free ThirdShot account. A player can only be on one team per division.
                                  {division.ratingLabel ? ` ${division.ratingLabel}: the player needs a ${division.ratingDiscipline ?? "doubles"} rating, and the team average is checked when the roster is full.` : ""}
                                </span>
                              </div>
                              <div className="field">
                                <label className="label" htmlFor={`add-role-${team.id}`}>Roster role</label>
                                <select className="select" id={`add-role-${team.id}`} name="role" defaultValue={team.players.length === 0 ? "CAPTAIN" : "PARTNER"}>
                                  <option value="PARTNER">Partner</option>
                                  <option value="PLAYER">Player</option>
                                  <option value="CAPTAIN">Captain</option>
                                </select>
                              </div>
                            </div>
                          </ActionForm>
                        </>
                      ) : null}

                      {interClub && (subs.length > 0 || subEditable) ? (
                        <>
                          <div className="divider" />
                          {subs.length > 0 ? (
                            <div className="stack-sm">
                              <span className="eyebrow">Substitutes</span>
                              {subs.map((sub) => (
                                <div className="row-between" key={sub.memberId} style={{ gap: 10, flexWrap: "wrap", padding: "4px 0" }}>
                                  <span className="small">
                                    <strong>{sub.name}</strong>{" "}
                                    <span className="muted">
                                      @{sub.username} · substitute · {sub.clubName ? `from ${sub.clubName}` : "no club"}
                                    </span>
                                  </span>
                                  {subEditable ? (
                                    <ActionForm
                                      action={removeTeamMemberAction}
                                      submitLabel="Remove"
                                      submitClassName="btn btn-ghost btn-sm"
                                      pendingText="Removing…"
                                      actionsClassName=""
                                      confirmTitle={`Remove substitute ${sub.name}?`}
                                      confirmMessage="The substitute is removed from this team and notified. The roster and team rating do not change."
                                      confirmLabel="Remove substitute"
                                    >
                                      <input type="hidden" name="teamId" value={team.id} />
                                      <input type="hidden" name="memberId" value={sub.memberId} />
                                    </ActionForm>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : null}
                          {subEditable ? (
                            <div className={subs.length > 0 ? "mt-3" : ""}>
                              <ActionForm action={addTeamSubstituteAction} submitLabel="Add substitute" pendingText="Adding…" submitClassName="btn btn-outline btn-sm">
                                <input type="hidden" name="teamId" value={team.id} />
                                <div className="form-grid-3">
                                  <div className="field">
                                    <label className="label" htmlFor={`add-sub-${team.id}`}>Substitute username or email</label>
                                    <input className="input" id={`add-sub-${team.id}`} name="member" required placeholder="@username or email" />
                                    <span className="hint">Substitutes do not count toward team size or the team average rating. They can come from any club, including another team in this division.</span>
                                  </div>
                                  <div className="field">
                                    <label className="label" htmlFor={`add-sub-club-${team.id}`}>Substitute&apos;s club <span className="opt">Optional</span></label>
                                    <select className="select" id={`add-sub-club-${team.id}`} name="clubId" defaultValue="">
                                      <option value="">No club</option>
                                      {allClubs.map((c) => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              </ActionForm>
                            </div>
                          ) : null}
                        </>
                      ) : null}

                      <details className="faq-item mt-3" style={{ background: "var(--surface-2)" }}>
                        <summary style={{ fontSize: 14 }}>Edit team name, seed &amp; status</summary>
                        <div style={{ marginTop: 14 }}>
                          <ActionForm action={updateTeamAction} submitLabel="Save team" pendingText="Saving…" submitClassName="btn btn-primary btn-sm">
                            <input type="hidden" name="teamId" value={team.id} />
                            <div className="form-grid-3">
                              <div className="field">
                                <label className="label" htmlFor={`team-name-${team.id}`}>Team name</label>
                                <input className="input" id={`team-name-${team.id}`} name="name" maxLength={60} defaultValue={team.name || ""} placeholder="Leave blank to use player surnames" />
                              </div>
                              <div className="field">
                                <label className="label" htmlFor={`team-seed-${team.id}`}>Seed</label>
                                <input className="input" id={`team-seed-${team.id}`} name="seed" type="number" min={1} max={256} step={1} defaultValue={team.seed ?? ""} placeholder="No seed" />
                                <span className="hint">Seed 1 is the top seed. Lower seeds sort first in draws.</span>
                              </div>
                              <div className="field">
                                <label className="label" htmlFor={`team-status-${team.id}`}>Status</label>
                                {onApplication ? (
                                  <>
                                    <input type="hidden" name="status" value="APPLIED" />
                                    <span className="hint">This application is waiting for the commissioner. Approve or decline it on the Registrations page.</span>
                                  </>
                                ) : onWaitlist ? (
                                  <>
                                    <input type="hidden" name="status" value="WAITLISTED" />
                                    <span className="hint">This team is on the waitlist. Offer the spot or confirm the entry to activate it{kind === "tournament" ? " for the draw" : " for the schedule"}.</span>
                                  </>
                                ) : (
                                  <>
                                    <select className="select" id={`team-status-${team.id}`} name="status" defaultValue={team.status}>
                                      <option value="ACTIVE">Active</option>
                                      <option value="WITHDRAWN">Withdrawn</option>
                                      <option value="DISQUALIFIED">Disqualified</option>
                                    </select>
                                    <span className="hint">Withdrawing or disqualifying cancels the linked entry and rebuilds an unplayed {kind === "tournament" ? "draw" : "schedule"} without the team. A paid entry is refunded when the refund box is ticked. Teams with started or finished matches cannot be withdrawn or disqualified.</span>
                                  </>
                                )}
                              </div>
                            </div>
                            {!onWaitlist && team.payment?.status === "PAID" ? (() => {
                              const refundCents = refundCentsFor(team.payment.amountCents, refundRate.percent);
                              return refundCents > 0 ? (
                                <label className="check" style={{ marginTop: 12 }}>
                                  <input type="checkbox" name="refund" defaultChecked />
                                  <span>
                                    Refund {money(refundCents)} if the team is withdrawn or disqualified
                                    {refundRate.percent === 100
                                      ? " (full refund)"
                                      : refundRate.tierLabel
                                        ? ` (${refundRate.percent}% under the ${refundRate.tierLabel} tier rule)`
                                        : ""}
                                  </span>
                                </label>
                              ) : (
                                <p className="tiny muted" style={{ marginTop: 10, marginBottom: 0 }}>
                                  No refund is due under the {refundRate.tierLabel ?? "current"} tier rule (0% back for a cancel now). The payment is kept.
                                </p>
                              );
                            })() : null}
                          </ActionForm>
                        </div>
                      </details>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-2">
              <Link href={emptyManageHref.replace(/\/divisions$/, "/brackets")} className="link-arrow" style={{ fontSize: 12.5, display: "inline-flex" }}>
                <Users size={14} /> {kind === "tournament" ? "Generate draw for this division" : "Generate league schedule"}
              </Link>
            </div>
          </section>
        );
      })}
    </div>
  );
}
