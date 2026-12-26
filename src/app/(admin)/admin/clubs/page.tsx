import Link from "next/link";
import { Building2, ExternalLink, MapPin, Search } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/auth";
import { CLUB_PLANS, type PlanKey } from "@/lib/constants";
import { fmtDate, fullName } from "@/lib/format";
import { Badge, ClubMark, EmptyState, Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { setClubPublishedAction } from "@/app/actions/admin";

export const metadata = { title: "Admin · Clubs" };

export default async function AdminClubsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  await requirePlatformAdmin();
  const q = (firstParam(sp.q) || "").trim();
  const visibility = firstParam(sp.visibility) || "";

  const where: Prisma.ClubWhereInput = {};
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { city: { contains: q, mode: "insensitive" } },
      { state: { contains: q, mode: "insensitive" } },
      { slug: { contains: q, mode: "insensitive" } },
    ];
  }
  if (visibility === "published") where.isPublished = true;
  if (visibility === "hidden") where.isPublished = false;

  const [clubs, totalCount, publishedCount] = await Promise.all([
    prisma.club.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        owner: { select: { firstName: true, lastName: true, username: true } },
        _count: { select: { memberships: true, courts: true, tournaments: true, leagues: true, events: true } },
        subscriptions: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
    prisma.club.count(),
    prisma.club.count({ where: { isPublished: true } }),
  ]);
  const hasFilters = !!(q || visibility);

  return (
    <>
      <PageHead
        eyebrow="Platform admin · Clubs"
        title="Clubs & visibility"
        description={`${totalCount} club${totalCount === 1 ? "" : "s"} on ThirdShot · ${publishedCount} visible in the public directory. Hiding a club removes it from public listings without deleting its data or breaking existing links.`}
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="filter-panel">
        <form method="get" action="/admin/clubs" className="search-bar two" role="search">
          <div className="search-cell">
            <label htmlFor="ac-q">Search clubs</label>
            <input id="ac-q" name="q" type="search" defaultValue={q} placeholder="Name, city, state or slug…" />
          </div>
          <div className="search-cell">
            <label htmlFor="ac-vis">Directory visibility</label>
            <select id="ac-vis" name="visibility" defaultValue={visibility}>
              <option value="">All clubs ({totalCount})</option>
              <option value="published">Published ({publishedCount})</option>
              <option value="hidden">Hidden ({totalCount - publishedCount})</option>
            </select>
          </div>
          <div className="search-submit">
            <button type="submit" className="btn btn-primary">
              <Search size={16} /> Filter
            </button>
          </div>
        </form>
      </div>

      {clubs.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<Building2 />}
            title={hasFilters ? "No clubs match those filters" : "No clubs yet"}
            action={hasFilters ? <Link href="/admin/clubs" className="btn btn-outline btn-sm">Clear filters</Link> : undefined}
          >
            {hasFilters ? "Try a different search or visibility filter." : "Clubs appear here as soon as organizers create them."}
          </EmptyState>
        </div>
      ) : (
        <div className="grid grid-2">
          {clubs.map((club) => {
            const sub = club.subscriptions[0];
            const planName = sub ? CLUB_PLANS[sub.plan as PlanKey]?.name || sub.plan : "No subscription";
            return (
              <div className="card card-pad admin-club-card" key={club.id} style={{ opacity: club.isPublished ? 1 : 0.82 }}>
                <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
                  <ClubMark club={club} size="md" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 7 }}>
                      <h3 style={{ fontSize: 19 }}>{club.name}</h3>
                      <Badge tone={club.isPublished ? "green" : "amber"}>{club.isPublished ? "Published" : "Hidden"}</Badge>
                    </div>
                    <div className="small muted mt-1">
                      <MapPin size={12} style={{ display: "inline", verticalAlign: "-1px", marginRight: 3 }} />
                      {club.city}, {club.state} · /clubs/{club.slug} · since {fmtDate(club.createdAt, "month")}
                    </div>
                    <div className="small muted mt-1">
                      Owner: {club.owner ? <Link href={`/players/${club.owner.username}`} className="link">{fullName(club.owner)}</Link> : "—"} · {club.email}
                    </div>
                  </div>
                </div>

                <p className="small muted mt-2" style={{ lineHeight: 1.5 }}>{club.description}</p>

                <div className="rating-grid mt-3">
                  <div className="rating-box">
                    <span>Members</span>
                    <strong>{club._count.memberships}</strong>
                  </div>
                  <div className="rating-box">
                    <span>Courts</span>
                    <strong>{club._count.courts}</strong>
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

                <div className="row-wrap mt-2" style={{ gap: 6 }}>
                  <span className="badge badge-neutral">{planName}{sub ? ` · ${sub.billingInterval.toLowerCase()}` : ""}</span>
                  {sub ? <StatusBadge status={sub.status} /> : null}
                  <span className="badge badge-neutral">{club._count.events} club event{club._count.events === 1 ? "" : "s"}</span>
                </div>

                <div className="divider" />

                <ActionForm
                  action={setClubPublishedAction}
                  submitLabel="Save visibility"
                  pendingText="Saving…"
                  submitClassName="btn btn-outline btn-sm"
                  actionsClassName=""
                >
                  <input type="hidden" name="clubId" value={club.id} />
                  <div className="row-wrap" style={{ gap: 10, alignItems: "center" }}>
                    <label className="check" style={{ padding: "8px 11px", border: "1px solid var(--line)", borderRadius: 9, background: "var(--surface-2)" }}>
                      <input type="checkbox" name="isPublished" defaultChecked={club.isPublished} />
                      <span>Published in the public club directory</span>
                    </label>
                    <Link href={`/clubs/${club.slug}`} className="btn btn-ghost btn-sm" target="_blank">
                      <ExternalLink size={14} /> Public page
                    </Link>
                  </div>
                </ActionForm>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
