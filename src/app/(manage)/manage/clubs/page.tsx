import Link from "next/link";
import { Building2, Check, ExternalLink, MapPin, Plus, Settings } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getActiveManagedClub } from "@/lib/club-context";
import { prisma } from "@/lib/db";
import { fmtDate } from "@/lib/format";
import { Badge, ClubMark, Flash, PageHead, firstParam } from "@/components/ui";
import { ClubSwitcher } from "@/components/client/ClubSwitcher";
import { setActiveClubAction } from "@/app/actions/manage-club";

export const metadata = { title: "My clubs" };

export default async function ManageClubsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/clubs");
  const { managed, active } = await getActiveManagedClub(user);
  const clubs = await prisma.club.findMany({
    where: { id: { in: managed.map((m) => m.club.id) } },
    include: {
      _count: { select: { memberships: true, courts: true, tournaments: true, leagues: true, events: true } },
      subscriptions: { orderBy: { createdAt: "desc" }, take: 1 },
    },
    orderBy: { name: "asc" },
  });

  return (
    <>
      <PageHead
        eyebrow="Organizer workspace"
        title="My clubs"
        description="Every club you own, administer or help run. Pick the club you want to work in."
        actions={
          <Link href="/manage/clubs/new" className="btn btn-primary btn-sm">
            <Plus size={15} /> New club
          </Link>
        }
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      {clubs.length > 0 && managed.length > 1 && active ? (
        <div className="mb-3">
          <ClubSwitcher clubs={managed} activeSlug={active.club.slug} next="/manage/club" />
        </div>
      ) : null}

      {clubs.length === 0 ? (
        <div className="card card-pad-lg">
          <div className="empty">
            <div className="empty-icon">
              <Building2 size={22} />
            </div>
            <h2>No clubs yet</h2>
            <p>Create a club to unlock the organizer workspace. It is free on the Starter plan and you become the owner right away.</p>
            <Link href="/manage/clubs/new" className="btn btn-primary">
              <Plus size={16} /> Create a club
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-2">
          {clubs.map((club) => {
            const meta = managed.find((m) => m.club.id === club.id);
            const isActive = active?.club.id === club.id;
            const sub = club.subscriptions[0];
            return (
              <div className="card card-pad" key={club.id} style={isActive ? { borderColor: "var(--forest)", boxShadow: "0 0 0 2px rgba(16,61,45,0.07)" } : undefined}>
                <div className="row" style={{ alignItems: "flex-start" }}>
                  <ClubMark club={club} size="lg" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <h3 style={{ fontSize: 21 }}>{club.name}</h3>
                      {isActive ? <Badge tone="lime"><Check size={12} /> Active</Badge> : null}
                      {!club.isPublished ? <Badge tone="amber">Hidden from directory</Badge> : null}
                    </div>
                    <div className="small muted" style={{ marginTop: 3 }}>
                      <MapPin size={12} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
                      {club.city}, {club.state} · {meta?.membership ? `${meta.membership.role.toLowerCase()}${meta.membership.title ? ` · ${meta.membership.title}` : ""}` : "Platform admin"}
                    </div>
                  </div>
                </div>
                <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>{club.description}</p>
                <div className="rating-grid mt-3">
                  <div className="rating-box">
                    <span>Members</span>
                    <strong>{club._count.memberships}</strong>
                  </div>
                  <div className="rating-box">
                    <span>Tournaments</span>
                    <strong>{club._count.tournaments}</strong>
                  </div>
                  <div className="rating-box">
                    <span>Leagues</span>
                    <strong>{club._count.leagues}</strong>
                  </div>
                </div>
                <div className="row-wrap mt-3" style={{ gap: 14 }}>
                  <span className="small muted">{club._count.courts} court{club._count.courts === 1 ? "" : "s"} · {club._count.events} event{club._count.events === 1 ? "" : "s"}</span>
                  {sub ? <span className="small muted">Plan: {sub.plan === "STARTER" ? "Club Starter" : sub.plan === "PRO" ? "Club Pro" : "Association"} ({sub.status.toLowerCase()})</span> : null}
                  <span className="tiny muted">Since {fmtDate(club.createdAt, "month")}</span>
                </div>
                <div className="divider" />
                <div className="action-row">
                  {isActive ? (
                    <Link href="/manage/club" className="btn btn-primary btn-sm">
                      <Settings size={14} /> Manage club
                    </Link>
                  ) : (
                    <form action={setActiveClubAction}>
                      <input type="hidden" name="slug" value={club.slug} />
                      <input type="hidden" name="next" value="/manage/club" />
                      <button type="submit" className="btn btn-primary btn-sm">
                        <Check size={14} /> Work in this club
                      </button>
                    </form>
                  )}
                  <Link href={`/clubs/${club.slug}`} className="btn btn-outline btn-sm">
                    <ExternalLink size={14} /> Public page
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
