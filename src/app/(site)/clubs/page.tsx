import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { ArrowRight, Building2, MapPin, Plus } from "lucide-react";
import { prisma } from "@/lib/db";
import { EmptyState, Pager, firstParam } from "@/components/ui";
import { ClubMark } from "@/components/ui";
import { FilterBar } from "@/components/FilterBar";

export const metadata = {
  title: "Pickleball clubs",
  description: "Find pickleball clubs by name, city, state, court count and membership.",
};

const PAGE_SIZE = 9;

export default async function ClubsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const q = (firstParam(sp.q) || "").trim();
  const state = (firstParam(sp.state) || "").trim();
  const sort = firstParam(sp.sort) || "members";
  const page = Math.max(1, Number(firstParam(sp.page) || "1") || 1);

  const where: Prisma.ClubWhereInput = { isPublished: true };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { city: { contains: q, mode: "insensitive" } },
      { state: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }
  if (state) where.state = state;

  const orderBy: Prisma.ClubOrderByWithRelationInput[] =
    sort === "name"
      ? [{ name: "asc" }]
      : sort === "newest"
        ? [{ createdAt: "desc" }]
        : [{ memberships: { _count: "desc" } }, { name: "asc" }];

  const [total, clubs, stateRows, totals] = await Promise.all([
    prisma.club.count({ where }),
    prisma.club.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { _count: { select: { courts: true, memberships: { where: { status: "ACTIVE" } } } } },
    }),
    prisma.club.groupBy({ by: ["state"], where: { isPublished: true }, _count: { _all: true }, orderBy: { state: "asc" } }),
    prisma.club.findMany({ where: { isPublished: true }, select: { _count: { select: { courts: true, memberships: { where: { status: "ACTIVE" } } } } } }),
  ]);

  const totalCourts = totals.reduce((sum, c) => sum + c._count.courts, 0);
  const totalMembers = totals.reduce((sum, c) => sum + c._count.memberships, 0);
  const totalClubs = totals.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const buildHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      q: q || undefined,
      state: state || undefined,
      sort: sort !== "members" ? sort : undefined,
      ...overrides,
    };
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    const query = params.toString();
    return `/clubs${query ? `?${query}` : ""}`;
  };

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <span className="eyebrow">Club directory</span>
          <h1>Find your home court.</h1>
          <p>Indoor warehouses, outdoor courts and neighborhood racquet clubs. Explore facilities, members and the events they host.</p>
          <div className="page-hero-stats">
            <div>
              <strong>{totalClubs}</strong>
              <span>Partner clubs</span>
            </div>
            <div>
              <strong>{totalCourts}</strong>
              <span>Courts listed</span>
            </div>
            <div>
              <strong>{totalMembers}</strong>
              <span>Club members</span>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap overlap-top">
        <FilterBar
          action="/clubs"
          submitLabel="Search"
          active={!!(q || state || sort !== "members")}
          clearHref="/clubs"
          count={{ shown: total, one: "club", many: "clubs" }}
          fields={[
            { type: "search", id: "c-q", name: "q", label: "Search", defaultValue: q, placeholder: "Club, city or state" },
            {
              type: "select",
              id: "c-state",
              name: "state",
              label: "State",
              defaultValue: state,
              options: [{ value: "", label: "All states" }, ...stateRows.map((row) => ({ value: row.state, label: `${row.state} (${row._count._all})` }))],
            },
            {
              type: "select",
              id: "c-sort",
              name: "sort",
              label: "Sort by",
              defaultValue: sort,
              inactiveValue: "members",
              options: [
                { value: "members", label: "Most members" },
                { value: "name", label: "Name (A–Z)" },
                { value: "newest", label: "Newest first" },
              ],
            },
          ]}
        />

        <div className="row-between mb-3">
          <span className="eyebrow">Discover clubs · {total}</span>
          <div className="row-wrap">
            <Link href="/manage/clubs/new" className="btn btn-outline btn-sm">
              <Plus size={14} /> Create a club
            </Link>
          </div>
        </div>

        {clubs.length > 0 ? (
          <>
            <div className="grid grid-3">
              {clubs.map((club) => (
                <article className="club-card" key={club.id}>
                  <div className="club-card-top">
                    <ClubMark club={club} size="lg" />
                    <div>
                      <h3>
                        <Link href={`/clubs/${club.slug}`}>{club.name}</Link>
                      </h3>
                      <div className="club-card-loc">
                        <MapPin size={12} /> {club.city}, {club.state} {club.zip}
                      </div>
                    </div>
                  </div>
                  <p>{club.description}</p>
                  <div className="club-card-foot">
                    <span>
                      <strong>{club._count.courts}</strong> courts
                    </span>
                    <span>
                      <strong>{club._count.memberships}</strong> members
                    </span>
                    <Link href={`/clubs/${club.slug}`} className="link-arrow">
                      View club <ArrowRight size={14} />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
            <Pager page={page} totalPages={totalPages} buildHref={(p) => buildHref({ page: p > 1 ? String(p) : undefined })} />
          </>
        ) : (
          <EmptyState
            icon={<Building2 />}
            title="No clubs match your search"
            action={
              <div className="row-wrap" style={{ justifyContent: "center" }}>
                <Link href="/clubs" className="btn btn-primary btn-sm">
                  See all clubs
                </Link>
                <Link href="/manage/clubs/new" className="btn btn-outline btn-sm">
                  Create a club
                </Link>
              </div>
            }
          >
            Try a different city or state. If your club is not listed yet, you can add it in a couple of minutes.
          </EmptyState>
        )}
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
