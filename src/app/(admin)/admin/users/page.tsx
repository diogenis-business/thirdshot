import Link from "next/link";
import { ShieldCheck, Users } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/auth";
import { duprEnabled } from "@/lib/dupr";
import { fmtDate, fullName } from "@/lib/format";
import { Avatar, Badge, EmptyState, Flash, PageHead, Pager, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { FilterBar } from "@/components/FilterBar";
import { setUserAccessAction } from "@/app/actions/admin";

export const metadata = { title: "Admin · Users" };

const PAGE_SIZE = 20;

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  const q = (firstParam(sp.q) || "").trim();
  const role = firstParam(sp.role) || "";
  const status = firstParam(sp.status) || "";
  const page = Math.max(1, Number.parseInt(firstParam(sp.page) || "1", 10) || 1);

  const where: Prisma.UserWhereInput = {};
  if (q) {
    where.OR = [
      { firstName: { contains: q, mode: "insensitive" } },
      { lastName: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { username: { contains: q, mode: "insensitive" } },
    ];
  }
  if (role === "USER" || role === "PLATFORM_ADMIN") where.role = role;
  if (status === "active") where.isActive = true;
  if (status === "inactive") where.isActive = false;

  const [total, users, adminCount, inactiveCount] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        username: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        profile: { select: { avatarUrl: true, city: true, state: true, duprDoubles: true, duprSingles: true } },
        duprConnection: { select: { doublesRating: true, singlesRating: true } },
        _count: { select: { clubMemberships: true, tournamentRegs: true, leagueRegs: true, directedTournaments: true } },
      },
    }),
    prisma.user.count({ where: { role: "PLATFORM_ADMIN" } }),
    prisma.user.count({ where: { isActive: false } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const buildHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { q: q || undefined, role: role || undefined, status: status || undefined, page: undefined, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const s = params.toString();
    return s ? `/admin/users?${s}` : "/admin/users";
  };
  const hasFilters = !!(q || role || status);
  const showDupr = duprEnabled();

  return (
    <>
      <PageHead
        eyebrow="Platform admin · Users"
        title="Users & access"
        description={`${adminCount} platform admin${adminCount === 1 ? "" : "s"} · ${inactiveCount} deactivated account${inactiveCount === 1 ? "" : "s"}. Grant or remove platform admin access and deactivate accounts. Organizer access is managed inside each club.`}
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <FilterBar
        action="/admin/users"
        fields={[
          { type: "search", id: "au-q", name: "q", label: "Search", defaultValue: q, placeholder: "Name, username or email…" },
          {
            type: "select",
            id: "au-role",
            name: "role",
            label: "Role",
            defaultValue: role,
            options: [
              { value: "", label: "All roles" },
              { value: "USER", label: "Player" },
              { value: "PLATFORM_ADMIN", label: "Platform admin" },
            ],
          },
          {
            type: "select",
            id: "au-status",
            name: "status",
            label: "Account status",
            defaultValue: status,
            options: [
              { value: "", label: "All accounts" },
              { value: "active", label: "Active" },
              { value: "inactive", label: "Deactivated" },
            ],
          },
        ]}
      />

      {users.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<Users />}
            title={hasFilters ? "No users match those filters" : "No users yet"}
            action={hasFilters ? <Link href="/admin/users" className="btn btn-outline btn-sm">Remove filters</Link> : undefined}
          >
            {hasFilters ? "Try a different search, role or account status." : "New signups will appear here."}
          </EmptyState>
        </div>
      ) : (
        <>
          <p className="small muted mb-2">Showing {users.length} of {total} user{total === 1 ? "" : "s"}{hasFilters ? " matching your filters" : ""}.</p>
          <div className="stack">
            {users.map((u) => {
              const isSelf = u.id === admin.id;
              // Official DUPR rating first (average of the connected singles and doubles ratings);
              // the manual values stay labelled as club ratings.
              const official = showDupr ? u.duprConnection : null;
              const officialRatings = [official?.doublesRating, official?.singlesRating].filter((v): v is number => typeof v === "number");
              const clubRatings = [u.profile?.duprDoubles, u.profile?.duprSingles].filter((v): v is number => typeof v === "number");
              const ratingBadge = officialRatings.length
                ? `DUPR ${(officialRatings.reduce((a, b) => a + b, 0) / officialRatings.length).toFixed(2)}`
                : clubRatings.length
                  ? `Club ${(clubRatings.reduce((a, b) => a + b, 0) / clubRatings.length).toFixed(2)}`
                  : null;
              return (
                <div className="card card-pad" key={u.id} style={{ opacity: u.isActive ? 1 : 0.72 }}>
                  <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
                    <Avatar person={u} size="md" />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row-wrap" style={{ gap: 7 }}>
                        <strong style={{ fontSize: 15 }}>{fullName(u)}</strong>
                        {u.role === "PLATFORM_ADMIN" ? <Badge tone="dark">Platform admin</Badge> : <Badge tone="outline">Player</Badge>}
                        {u.isActive ? <Badge tone="green">Active</Badge> : <Badge tone="red">Deactivated</Badge>}
                        {isSelf ? <Badge tone="lime">You</Badge> : null}
                      </div>
                      <div className="small muted mt-1">
                        @{u.username} · {u.email}
                        {u.profile?.city ? ` · ${u.profile.city}${u.profile.state ? `, ${u.profile.state}` : ""}` : ""} · joined {fmtDate(u.createdAt, "short")}
                      </div>
                      <div className="row-wrap mt-2" style={{ gap: 6 }}>
                        {ratingBadge ? <span className="badge badge-neutral">{ratingBadge}</span> : null}
                        <span className="badge badge-neutral">{u._count.tournamentRegs} tournament entr{u._count.tournamentRegs === 1 ? "y" : "ies"}</span>
                        <span className="badge badge-neutral">{u._count.leagueRegs} league team{u._count.leagueRegs === 1 ? "" : "s"}</span>
                        <span className="badge badge-neutral">{u._count.clubMemberships} club membership{u._count.clubMemberships === 1 ? "" : "s"}</span>
                        {u._count.directedTournaments > 0 ? <span className="badge badge-neutral">Directs {u._count.directedTournaments} tournament{u._count.directedTournaments === 1 ? "" : "s"}</span> : null}
                        <Link href={`/players/${u.username}`} className="link small" target="_blank">Public profile</Link>
                      </div>
                    </div>
                  </div>
                  <details className="faq-item mt-3" style={{ background: "var(--surface-2)" }}>
                    <summary style={{ fontSize: 14 }}>Edit platform role &amp; account access</summary>
                    <div style={{ marginTop: 14 }}>
                      {isSelf ? <p className="small muted mb-2"><ShieldCheck size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} /> You cannot remove your own platform admin access or deactivate your own account.</p> : null}
                      <ActionForm action={setUserAccessAction} submitLabel="Save access" pendingText="Saving…" submitClassName="btn btn-primary btn-sm">
                        <input type="hidden" name="userId" value={u.id} />
                        <div className="form-grid-3">
                          <div className="field">
                            <label className="label" htmlFor={`role-${u.id}`}>Platform role</label>
                            <select className="select" id={`role-${u.id}`} name="role" defaultValue={u.role}>
                              <option value="USER">Player — no platform admin access</option>
                              <option value="PLATFORM_ADMIN">Platform admin — full platform access</option>
                            </select>
                            <span className="hint">Platform admins can manage every user, club, tournament, league and subscription.</span>
                          </div>
                          <div className="field" style={{ justifyContent: "flex-end" }}>
                            <label className="check" style={{ padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 9, background: "#fff" }}>
                              <input type="checkbox" name="isActive" defaultChecked={u.isActive} />
                              <span>Account active (can sign in)</span>
                            </label>
                            <span className="hint">Deactivating signs the user out everywhere immediately. Their history is kept.</span>
                          </div>
                          <div className="field" style={{ justifyContent: "flex-end" }}>
                            <span className="tiny muted" style={{ lineHeight: 1.5 }}>Changes apply on the user&rsquo;s next request. They receive a notification when their role or status changes.</span>
                          </div>
                        </div>
                      </ActionForm>
                      {!u.isActive ? <p className="tiny muted mt-2">Status: <StatusBadge status="INACTIVE" /> — this user cannot sign in until reactivated.</p> : null}
                    </div>
                  </details>
                </div>
              );
            })}
          </div>
          <Pager page={page} totalPages={totalPages} buildHref={(p) => buildHref({ page: p > 1 ? String(p) : undefined })} />
        </>
      )}
    </>
  );
}
