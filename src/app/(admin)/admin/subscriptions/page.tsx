import Link from "next/link";
import { CreditCard, ExternalLink, Search } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/auth";
import { CLUB_PLANS, type PlanKey } from "@/lib/constants";
import { fmtDate, money } from "@/lib/format";
import { EmptyState, Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { setSubscriptionStatusAction } from "@/app/actions/admin";

export const metadata = { title: "Admin · Subscriptions" };

const STATUSES = ["ACTIVE", "PAST_DUE", "CANCELLED"];

export default async function AdminSubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  await requirePlatformAdmin();
  const status = firstParam(sp.status) || "";
  const plan = firstParam(sp.plan) || "";

  const where: Prisma.SubscriptionWhereInput = {};
  if (STATUSES.includes(status)) where.status = status;
  if (["STARTER", "PRO", "ASSOCIATION"].includes(plan)) where.plan = plan;

  const [subscriptions, allSubs, clubCount] = await Promise.all([
    prisma.subscription.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        club: { select: { name: true, slug: true } },
        _count: { select: { payments: true } },
      },
    }),
    prisma.subscription.findMany({
      orderBy: { createdAt: "desc" },
      select: { plan: true, status: true, billingInterval: true, amountCents: true, clubId: true },
    }),
    prisma.club.count(),
  ]);

  // Latest subscription per club drives the live metrics.
  const latestByClub = new Map<string, (typeof allSubs)[number]>();
  for (const s of allSubs) if (!latestByClub.has(s.clubId)) latestByClub.set(s.clubId, s);
  let mrrCents = 0;
  let activeSubs = 0;
  let pastDueSubs = 0;
  let cancelledSubs = 0;
  let payingClubs = 0;
  for (const s of latestByClub.values()) {
    if (s.status === "ACTIVE") {
      activeSubs += 1;
      if (s.plan !== "STARTER" && s.amountCents > 0) {
        payingClubs += 1;
        mrrCents += s.billingInterval === "YEARLY" ? Math.round(s.amountCents / 12) : s.amountCents;
      }
    } else if (s.status === "PAST_DUE") {
      pastDueSubs += 1;
    } else if (s.status === "CANCELLED") {
      cancelledSubs += 1;
    }
  }
  const hasFilters = !!(status || plan);

  return (
    <>
      <PageHead
        eyebrow="Platform admin · Subscriptions"
        title="Club subscriptions"
        description="Review every club plan, estimated recurring revenue, and billing status. Status changes take effect immediately for the club workspace and are recorded in the subscription history."
      />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stat-grid mb-3">
        <StatCard label="Estimated MRR" value={money(mrrCents)} hint={`${money(mrrCents * 12)} annualized from ${payingClubs} paying club${payingClubs === 1 ? "" : "s"}`} icon={<CreditCard />} tone="lime" />
        <StatCard label="Active subscriptions" value={activeSubs} hint={`${clubCount} club${clubCount === 1 ? "" : "s"} on the platform`} icon={<CreditCard />} tone="accent" />
        <StatCard label="Past due" value={pastDueSubs} hint="Needs billing follow-up" icon={<CreditCard />} />
        <StatCard label="Cancelled" value={cancelledSubs} hint="Latest subscription per club" icon={<CreditCard />} />
      </div>

      <div className="filter-panel">
        <form method="get" action="/admin/subscriptions" className="search-bar" role="search">
          <div className="search-cell">
            <label htmlFor="as-status">Status</label>
            <select id="as-status" name="status" defaultValue={status}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{s.replace("_", " ").toLowerCase()}</option>
              ))}
            </select>
          </div>
          <div className="search-cell">
            <label htmlFor="as-plan">Plan</label>
            <select id="as-plan" name="plan" defaultValue={plan}>
              <option value="">All plans</option>
              {(["STARTER", "PRO", "ASSOCIATION"] as PlanKey[]).map((p) => (
                <option key={p} value={p}>{CLUB_PLANS[p].name}</option>
              ))}
            </select>
          </div>
          <div className="search-submit">
            <button type="submit" className="btn btn-primary" aria-label="Filter" title="Filter">
              <Search size={18} aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>

      {subscriptions.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<CreditCard />}
            title={hasFilters ? "No subscriptions match those filters" : "No subscriptions yet"}
            action={hasFilters ? <Link href="/admin/subscriptions" className="btn btn-outline btn-sm">Clear filters</Link> : undefined}
          >
            {hasFilters ? "Try a different status or plan." : "Subscriptions are created when an organizer registers a club."}
          </EmptyState>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Club</th>
                <th>Plan</th>
                <th>Billing</th>
                <th>Status</th>
                <th>Current period ends</th>
                <th>Created</th>
                <th>Payments</th>
                <th>Change status</th>
              </tr>
            </thead>
            <tbody>
              {subscriptions.map((s) => {
                const planDef = CLUB_PLANS[s.plan as PlanKey];
                return (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/clubs/${s.club.slug}`} className="strong" target="_blank">{s.club.name}</Link>
                      <div className="row-wrap mt-1" style={{ gap: 6 }}>
                        <Link href={`/manage/clubs`} className="btn btn-ghost btn-sm">Workspace</Link>
                        <Link href={`/clubs/${s.club.slug}`} className="btn btn-ghost btn-sm" target="_blank"><ExternalLink size={12} /> Public</Link>
                      </div>
                    </td>
                    <td>
                      <strong style={{ fontSize: 13.5 }}>{planDef?.name || s.plan}</strong>
                      <div className="tiny muted">Started as {s.plan === "STARTER" ? "free" : "paid"}</div>
                    </td>
                    <td className="small">
                      {money(s.amountCents)}
                      <span className="muted"> / {s.billingInterval === "YEARLY" ? "yr" : "mo"}</span>
                      <div className="tiny muted">{s.billingInterval === "YEARLY" ? "Yearly" : "Monthly"}</div>
                    </td>
                    <td><StatusBadge status={s.status} /></td>
                    <td className="small muted nowrap">{s.currentPeriodEnd ? fmtDate(s.currentPeriodEnd, "short") : "—"}</td>
                    <td className="small muted nowrap">{fmtDate(s.createdAt, "short")}</td>
                    <td className="num small">{s._count.payments}</td>
                    <td>
                      <div className="inline-action">
                        <ActionForm
                          action={setSubscriptionStatusAction}
                          submitLabel="Save"
                          pendingText="Saving…"
                          submitClassName="btn btn-outline btn-sm"
                          actionsClassName=""
                        >
                          <input type="hidden" name="subscriptionId" value={s.id} />
                          <select className="select" name="status" defaultValue={s.status} aria-label={`Status for ${s.club.name}`} style={{ width: 124, padding: "7px 9px", fontSize: 12.5 }}>
                            {STATUSES.map((st) => (
                              <option key={st} value={st}>{st.replace("_", " ")}</option>
                            ))}
                          </select>
                        </ActionForm>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="tiny muted mt-2">
        MRR treats yearly plans as one twelfth of the yearly amount. This is an estimate for reporting; the payment ledger under Analytics records actual collected revenue.
      </p>
    </>
  );
}
