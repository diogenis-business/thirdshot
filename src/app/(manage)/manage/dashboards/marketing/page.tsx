import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Eye, Lightbulb, Ticket, TrendingUp } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { fmtDate } from "@/lib/format";
import { Badge, EmptyState, PageHead, StatCard, StatusBadge } from "@/components/ui";
import { DashboardTabs } from "@/components/app/ManageNav";
import { loadMarketing } from "@/lib/dashboard-data";
import { MIN_VIEWS_FOR_CONVERSION, pushIdeas, type MarketingRow } from "@/lib/dashboards";

export const metadata = { title: "Marketing dashboard" };

function eventHref(row: MarketingRow) {
  return row.kind === "TOURNAMENT" ? `/tournaments/${row.slug}` : `/leagues/${row.slug}`;
}

function StartNote({ row }: { row: MarketingRow }) {
  if (row.status === "COMPLETED") return <span>Ended {fmtDate(row.startDate, "short")}</span>;
  if (row.daysToStart > 0) return <span>Starts {fmtDate(row.startDate, "short")}</span>;
  if (row.daysToStart === 0) return <span>Starts today</span>;
  return <span>Started {fmtDate(row.startDate, "short")}</span>;
}

export default async function DashboardMarketingPage() {
  const user = await requireUser("/manage/dashboards/marketing");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");
  if (!perms.canManageClub) {
    redirect("/manage/club?error=" + encodeURIComponent("Only club owners and admins can open the organizer dashboards."));
  }

  const now = new Date();
  const { rows, totals, since } = await loadMarketing(active.club.id, now);
  const ideas = pushIdeas(rows, now).slice(0, 6);
  const activeRows = rows.filter((r) => r.status === "PUBLISHED" || r.status === "REGISTRATION_CLOSED" || r.status === "IN_PROGRESS");

  return (
    <>
      <PageHead
        eyebrow="Organizer dashboards"
        title="Marketing dashboard."
        description={`Public page views, new sign-ups and what to push next for ${active.club.name}.`}
      />
      <DashboardTabs active="marketing" />

      <div className="stat-grid mb-3">
        <StatCard
          label="Page views (30 days)"
          value={totals.views}
          hint={`Public event pages since ${fmtDate(since, "short")}`}
          icon={<Eye />}
          tone="lime"
        />
        <StatCard
          label="New sign-ups (30 days)"
          value={totals.signups}
          hint="Entries created in the last 30 days"
          icon={<Ticket />}
        />
        <StatCard
          label="Views to sign-ups"
          value={totals.conversionPercent == null ? "—" : `${totals.conversionPercent}%`}
          hint={
            totals.conversionPercent == null
              ? `Needs at least ${MIN_VIEWS_FOR_CONVERSION} views (${totals.views} so far)`
              : `${totals.signups} sign-ups from ${totals.views} views`
          }
          icon={<TrendingUp />}
        />
        <StatCard
          label="Open events"
          value={totals.openEvents}
          hint="Published and taking entries"
          icon={<Lightbulb />}
        />
      </div>

      <div className="detail-grid mb-3">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">What to push next</span>
                <h3 style={{ marginTop: 3 }}>Ideas from your event data</h3>
                <p className="small muted mt-1">Built from fill rates, waitlists, page views and player feedback. Newest data shows on your next visit.</p>
              </div>
              <Lightbulb size={18} className="muted" />
            </div>
            {ideas.length === 0 ? (
              <p className="small muted">
                Nothing needs a push right now. Events with open spots close to the start date, waitlists, quiet event pages and missing feedback show here.
              </p>
            ) : (
              <div className="stack-sm">
                {ideas.map((idea) => (
                  <div className="push-item" key={idea.key}>
                    <div className="grow" style={{ minWidth: 220 }}>
                      <div className="row-wrap" style={{ gap: 8, alignItems: "center" }}>
                        <Badge tone={idea.tone}>{idea.priority === 1 ? "Act now" : idea.priority === 2 ? "Worth doing" : "Follow up"}</Badge>
                        <strong>{idea.title}</strong>
                      </div>
                      <p className="small muted" style={{ marginTop: 4 }}>{idea.body}</p>
                    </div>
                    <Link href={idea.href} className="btn btn-outline btn-sm">
                      {idea.cta} <ArrowRight size={14} />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Events</span>
                <h3 style={{ marginTop: 3 }}>Views, sign-ups and fill rate</h3>
                <p className="small muted mt-1">Open and running events of the club. Views and sign-ups cover the last 30 days; filled counts every place taken now.</p>
              </div>
            </div>
            {activeRows.length === 0 ? (
              <EmptyState icon={<Eye />} title="No open events yet">
                Publish a tournament or league, and its public page views and sign-ups show here.
              </EmptyState>
            ) : (
              <div className="table-wrap" style={{ boxShadow: "none" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Status</th>
                      <th className="num">Views</th>
                      <th className="num">Sign-ups</th>
                      <th className="num">Conversion</th>
                      <th>Filled</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeRows.map((row) => (
                      <tr key={`${row.kind}-${row.id}`}>
                        <td className="small">
                          <Link href={eventHref(row)} className="link">
                            {row.name}
                          </Link>
                          <span className="tiny muted" style={{ display: "block" }}>
                            {row.kind === "TOURNAMENT" ? "Tournament" : "League"} · <StartNote row={row} />
                          </span>
                        </td>
                        <td>
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="num">{row.views}</td>
                        <td className="num">{row.signups}</td>
                        <td className="num">{row.conversionPercent == null ? "—" : `${row.conversionPercent}%`}</td>
                        <td>
                          <div className="small" style={{ marginBottom: 4 }}>
                            {row.registered} / {row.maxTeams}
                            {row.waitlisted > 0 ? <span className="muted"> · {row.waitlisted} waiting</span> : null}
                          </div>
                          <div className="fill-meter" aria-hidden="true">
                            <span style={{ width: `${row.fillPercent}%` }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">How views are counted</span>
            <h3 style={{ marginTop: 4 }}>One view per visitor per day</h3>
            <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>
              A view counts once per visitor per UTC day on a public tournament or league page. No cookies are used and the raw IP address is not stored: ThirdShot keeps a salted hash that changes every day.
            </p>
            <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>
              View counts start on 29 December 2026. Older views are not recorded.
            </p>
          </div>
          <div className="side-box">
            <span className="eyebrow">Sign-ups</span>
            <h3 style={{ marginTop: 4 }}>Entries in the last 30 days</h3>
            <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>
              Every entry created in the last 30 days counts, including entries still waiting to pay. Cancelled entries do not count. Conversion is sign-ups divided by views, and it shows once an event page has at least {MIN_VIEWS_FOR_CONVERSION} views.
            </p>
          </div>
          <div className="side-box">
            <span className="eyebrow">More</span>
            <div className="stack-sm mt-2">
              <Link href="/manage/dashboards" className="side-step">
                <TrendingUp size={14} /> Financial dashboard <ArrowRight size={13} />
              </Link>
              <Link href="/manage/dashboards/feedback" className="side-step">
                <Lightbulb size={14} /> Player feedback <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
