import { redirect } from "next/navigation";
import { ShieldCheck, Trash2, UserPlus, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { CLUB_STAFF_ROLES } from "@/lib/constants";
import { fmtDate, fullName, label as pretty, toneForStatus } from "@/lib/format";
import { Avatar, Badge, EmptyState, Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { ClubTabs } from "@/components/app/ManageNav";
import { removeMemberAction, saveMemberAction, updateMemberAction } from "@/app/actions/manage-club";

export const metadata = { title: "Club members & staff" };

const PERMISSIONS = [
  { name: "canManageMembers", label: "Members & staff" },
  { name: "canManageCourts", label: "Courts" },
  { name: "canManageEvents", label: "Club events" },
  { name: "canManageTournaments", label: "Tournaments" },
  { name: "canManageLeagues", label: "Leagues" },
] as const;

const ROLE_RANK: Record<string, number> = { OWNER: 0, ADMIN: 1, STAFF: 2, MEMBER: 3 };

export default async function ClubMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/club/members");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");

  if (!perms.canManageMembers) {
    return (
      <>
        <PageHead eyebrow={`${active.club.name} · Members`} title="Members & staff" />
        <ClubTabs active="members" />
        <div className="card card-pad-lg">
          <EmptyState icon={<Users />} title="You cannot manage members" action={<a href="/manage/club" className="btn btn-primary btn-sm">Back to club</a>}>
            Your access at {active.club.name} does not include member management. Ask a club owner or admin for the Members permission.
          </EmptyState>
        </div>
      </>
    );
  }

  const memberships = await prisma.clubMembership.findMany({
    where: { clubId: active.club.id },
    include: { user: { select: { id: true, firstName: true, lastName: true, username: true, email: true, isActive: true, profile: { select: { avatarUrl: true } } } } },
    orderBy: { joinedAt: "asc" },
  });
  memberships.sort((a, b) => (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) || a.joinedAt.getTime() - b.joinedAt.getTime());
  const activeCount = memberships.filter((m) => m.status === "ACTIVE").length;
  const staffCount = memberships.filter((m) => ["OWNER", "ADMIN", "STAFF"].includes(m.role) && m.status === "ACTIVE").length;
  const club = active.club;

  return (
    <>
      <PageHead
        eyebrow={`${club.name} · Members & staff`}
        title="Members, staff & permissions"
        description={`${activeCount} active member${activeCount === 1 ? "" : "s"} · ${staffCount} organizer${staffCount === 1 ? "" : "s"}. Add any ThirdShot player by username or email, then choose exactly what they can manage.`}
      />
      <ClubTabs active="members" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="detail-grid">
        <div className="detail-main">
          {memberships.length === 0 ? (
            <div className="card card-pad-lg">
              <EmptyState icon={<Users />} title="No members yet">Add your first member with the form on the right.</EmptyState>
            </div>
          ) : (
            <div className="stack">
              {memberships.map((m) => {
                const isOwner = m.role === "OWNER" || m.userId === club.ownerId;
                const isSelf = m.userId === user.id;
                return (
                  <div className="card card-pad" key={m.id} style={{ opacity: m.status === "ACTIVE" ? 1 : 0.72 }}>
                    <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
                      <Avatar person={m.user} size="md" />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="row-wrap" style={{ gap: 7 }}>
                          <strong style={{ fontSize: 15 }}>{fullName(m.user)}</strong>
                          <Badge tone={isOwner ? "dark" : m.role === "ADMIN" ? "lime" : m.role === "STAFF" ? "blue" : "neutral"}>{isOwner ? "Owner" : pretty(m.role)}</Badge>
                          <StatusBadge status={m.status} />
                          {isSelf ? <Badge tone="outline">You</Badge> : null}
                          {!m.user.isActive ? <Badge tone="red">Account deactivated</Badge> : null}
                        </div>
                        <div className="small muted mt-1">
                          @{m.user.username} · {m.user.email}{m.title ? ` · ${m.title}` : ""} · joined {fmtDate(m.joinedAt, "short")}
                        </div>
                        {isOwner ? (
                          <p className="small muted mt-1">Club owner — always has full access to every club area.</p>
                        ) : m.role === "MEMBER" && !m.canManageCourts && !m.canManageMembers && !m.canManageEvents && !m.canManageTournaments && !m.canManageLeagues ? (
                          <p className="small muted mt-1">Player member — no organizer permissions. Shows on the public member list only when active.</p>
                        ) : (
                          <div className="pill-row mt-1">
                            {PERMISSIONS.filter((p) => m[p.name]).map((p) => (
                              <span className="badge badge-neutral" key={p.name}>{p.label}</span>
                            ))}
                            {!PERMISSIONS.some((p) => m[p.name]) ? <span className="tiny muted">No extra organizer permissions</span> : null}
                          </div>
                        )}
                      </div>
                    </div>

                    {!isOwner ? (
                      <>
                        <details className="faq-item mt-3" style={{ background: "var(--surface-2)" }}>
                          <summary style={{ fontSize: 14 }}>Edit role, permissions &amp; status</summary>
                          <div style={{ marginTop: 14 }}>
                            <ActionForm action={updateMemberAction} submitLabel="Save member access" pendingText="Saving…" submitClassName="btn btn-primary btn-sm">
                              <input type="hidden" name="membershipId" value={m.id} />
                              <div className="form-grid-3">
                                <div className="field">
                                  <label className="label" htmlFor={`m-role-${m.id}`}>Role</label>
                                  <select className="select" id={`m-role-${m.id}`} name="role" defaultValue={m.role}>
                                    {CLUB_STAFF_ROLES.map((r) => (
                                      <option key={r.value} value={r.value}>{r.label}</option>
                                    ))}
                                  </select>
                                  <span className="hint">Admin and Owner always have full access. Staff use the toggles below.</span>
                                </div>
                                <div className="field">
                                  <label className="label" htmlFor={`m-title-${m.id}`}>
                                    <span>Title</span>
                                    <span className="opt">Optional</span>
                                  </label>
                                  <input className="input" id={`m-title-${m.id}`} name="title" maxLength={60} defaultValue={m.title || ""} placeholder="e.g. Tournament director" />
                                </div>
                                <div className="field">
                                  <label className="label" htmlFor={`m-status-${m.id}`}>Status</label>
                                  <select className="select" id={`m-status-${m.id}`} name="status" defaultValue={m.status}>
                                    <option value="ACTIVE">Active — can use granted access</option>
                                    <option value="INACTIVE">Inactive — access suspended</option>
                                  </select>
                                </div>
                                <div className="field span-2">
                                  <span className="label">Organizer permissions (for Staff role)</span>
                                  <div className="row-wrap" style={{ gap: 10 }}>
                                    {PERMISSIONS.map((p) => (
                                      <label className="check" key={p.name} style={{ padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 9, background: "#fff", flex: "1 1 160px" }}>
                                        <input type="checkbox" name={p.name} defaultChecked={m[p.name]} />
                                        <span>{p.label}</span>
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </ActionForm>
                          </div>
                        </details>
                        <div className="row-wrap mt-2">
                          <form action={removeMemberAction}>
                            <input type="hidden" name="membershipId" value={m.id} />
                            <ConfirmSubmit
                              confirmTitle={`Remove ${fullName(m.user)} from ${club.name}?`}
                              confirmMessage={isSelf ? "You will lose your own access to this club workspace. This cannot be undone from here." : "The member loses all access to this club workspace immediately and is notified. Their player account and entry history are kept."}
                              confirmLabel="Remove from club"
                              className="btn btn-ghost btn-sm"
                            >
                              <Trash2 size={14} /> Remove from club
                            </ConfirmSubmit>
                          </form>
                        </div>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <div className="row" style={{ alignItems: "center", gap: 8, marginBottom: 8 }}>
              <span className="stat-icon">
                <UserPlus size={16} />
              </span>
              <div>
                <span className="eyebrow">Add or update</span>
                <h3 style={{ marginTop: 2, fontSize: 20 }}>Member &amp; staff access</h3>
              </div>
            </div>
            <ActionForm action={saveMemberAction} submitLabel="Add / update member" pendingText="Saving…" submitClassName="btn btn-primary">
              <input type="hidden" name="clubId" value={club.id} />
              <div className="stack-sm">
                <div className="field">
                  <label className="label" htmlFor="add-member">Player username or email</label>
                  <input className="input" id="add-member" name="member" required placeholder="@username or email" />
                  <span className="hint">They need an existing free ThirdShot account. If they are already a member, this updates their access.</span>
                </div>
                <div className="field">
                  <label className="label" htmlFor="add-role">Role</label>
                  <select className="select" id="add-role" name="role" defaultValue="MEMBER">
                    {CLUB_STAFF_ROLES.map((r) => (
                      <option key={r.value} value={r.value}>{r.label}</option>
                    ))}
                  </select>
                  <span className="hint">Choose Staff for tournament directors and event helpers, then tick only what they need.</span>
                </div>
                <div className="field">
                  <label className="label" htmlFor="add-title">
                    <span>Title</span>
                    <span className="opt">Optional</span>
                  </label>
                  <input className="input" id="add-title" name="title" maxLength={60} placeholder="e.g. League coordinator" />
                </div>
                <div className="field">
                  <span className="label">Organizer permissions</span>
                  <div className="stack-sm" style={{ gap: 6 }}>
                    {PERMISSIONS.map((p) => (
                      <label className="check" key={p.name} style={{ padding: "7px 10px", border: "1px solid var(--line)", borderRadius: 9, background: "#fff" }}>
                        <input type="checkbox" name={p.name} />
                        <span>{p.label}</span>
                      </label>
                    ))}
                  </div>
                  <span className="hint">Ignored for Admin (full access) and Member unless ticked; Staff only get what is ticked.</span>
                </div>
              </div>
            </ActionForm>
          </div>
          <div className="side-box">
            <span className="eyebrow">Role guide</span>
            <ul className="tick-list mt-2">
              <li><strong>Owner</strong> — full access and billing. One owner per club.</li>
              <li><strong>Admin</strong> — full access to every club area, including members and settings.</li>
              <li><strong>Staff</strong> — only the organizer permissions ticked for them.</li>
              <li><strong>Member</strong> — player account, can be listed publicly, no organizer access.</li>
            </ul>
            <p className="tiny muted mt-2"><ShieldCheck size={12} style={{ display: "inline", verticalAlign: "-1px" }} /> Deactivating or removing a member takes effect on their next request.</p>
          </div>
        </aside>
      </div>
    </>
  );
}
