import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleDollarSign, CreditCard, Download, ReceiptText, Undo2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { fmtDate, money, pct } from "@/lib/format";
import { EmptyState, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";
import { DashboardTabs } from "@/components/app/ManageNav";
import { loadFinance } from "@/lib/dashboard-data";
import {
  DASHBOARD_PERIODS,
  FINANCE_PURPOSES,
  FINANCE_PURPOSE_LABELS,
  financeMonths,
  parsePeriod,
  periodLabel,
  type FinancePurpose,
} from "@/lib/dashboards";

export const metadata = { title: "Financial dashboard" };

export default async function DashboardFinancialPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/dashboards");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");
  if (!perms.canManageClub) {
    redirect("/manage/club?error=" + encodeURIComponent("Only club owners and admins can open the organizer dashboards."));
  }

  const club = active.club;
  const period = parsePeriod(firstParam(sp.period));
  const now = new Date();
  const { from, rows, summary } = await loadFinance(club.id, period, now);
  const months = financeMonths(rows, now);
  const maxMonth = Math.max(1, ...months.map((m) => Math.max(m.collectedCents, m.netCents)));
  const shown = rows.slice(0, 60);
  const refundedCount = rows.filter((r) => r.status === "REFUNDED").length;
  const exportHref = `/api/manage/finance/export?period=${period}`;

  return (
    <>
      <PageHead
        eyebrow="Organizer dashboards"
        title="Financial dashboard."
        description={`Money collected, refunded and kept for ${club.name}. Demo and card payments are both included.`}
        actions={
          <a href={exportHref} className="btn btn-primary btn-sm" download>
            <Download size={15} /> Export spreadsheet (CSV)
          </a>
        }
      />
      <DashboardTabs active="financial" />

      <div className="dash-period">
        <span className="small muted">Period</span>
        <div className="pill-row">
          {DASHBOARD_PERIODS.map((p) => (
            <Link
              key={p.key}
              href={p.key === "30d" ? "/manage/dashboards" : `/manage/dashboards?period=${p.key}`}
              className={p.key === period ? "btn btn-primary btn-sm" : "btn btn-outline btn-sm"}
            >
              {p.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="stat-grid mb-3">
        <StatCard
          label="Net after refunds"
          value={money(summary.netCents)}
          hint={`${periodLabel(period)} · collected minus refunded`}
          icon={<CircleDollarSign />}
          tone="lime"
        />
        <StatCard
          label="Collected"
          value={money(summary.collectedCents)}
          hint={`${summary.count} payment${summary.count === 1 ? "" : "s"}, including entries refunded later`}
          icon={<ReceiptText />}
        />
        <StatCard
          label="Refunds"
          value={money(summary.refundedCents)}
          hint={
            refundedCount === 0
              ? "No refunds in this period"
              : `${refundedCount} refunded · ${summary.collectedCents > 0 ? pct((summary.refundedCents / summary.collectedCents) * 100) : "0%"} of collected`
          }
          icon={<Undo2 />}
        />
        <StatCard
          label="Card fees paid by players"
          value={money(summary.feesCents)}
          hint={`Discounts given: ${money(summary.discountsCents)}`}
          icon={<CreditCard />}
        />
      </div>

      <div className="detail-grid mb-3">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Monthly trend</span>
                <h3 style={{ marginTop: 3 }}>Collected and net, last 6 months</h3>
                <p className="small muted mt-1">Bars show net money after refunds. Each bar covers all payments of the club in that month, whatever period is selected above.</p>
              </div>
            </div>
            <div className="admin-bars" role="img" aria-label="Net money per month for the last six months">
              {months.map((m) => (
                <div className="admin-bar" key={m.key}>
                  <span className="admin-bar-value">{m.count > 0 ? money(m.netCents) : "—"}</span>
                  <div
                    className="admin-bar-fill"
                    style={{ height: `${Math.max(3, Math.round((Math.max(0, m.netCents) / maxMonth) * 120))}px` }}
                    title={`${m.label}: ${money(m.collectedCents)} collected, ${money(m.refundedCents)} refunded across ${m.count} payment${m.count === 1 ? "" : "s"}`}
                  />
                  <span className="admin-bar-label">{m.label}</span>
                </div>
              ))}
            </div>
            <div className="divider" />
            <div className="stack-sm">
              {FINANCE_PURPOSES.map((purpose) => {
                const bucket = summary.byPurpose[purpose];
                return (
                  <div className="row-between" key={purpose} style={{ gap: 10, flexWrap: "wrap" }}>
                    <span className="small">
                      <strong>{FINANCE_PURPOSE_LABELS[purpose as FinancePurpose]}</strong>{" "}
                      <span className="muted">
                        · {bucket?.count ?? 0} payment{(bucket?.count ?? 0) === 1 ? "" : "s"}
                        {bucket && bucket.refundedCents > 0 ? ` · ${money(bucket.refundedCents)} refunded` : ""}
                      </span>
                    </span>
                    <strong style={{ fontSize: 14 }}>{money(bucket?.netCents ?? 0)}</strong>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Ledger</span>
                <h3 style={{ marginTop: 3 }}>Payments in this period</h3>
                <p className="small muted mt-1">
                  {rows.length === 0
                    ? "No payments in this period."
                    : `Newest first. Showing ${shown.length} of ${rows.length} payment${rows.length === 1 ? "" : "s"}.`}
                </p>
              </div>
              <a href={exportHref} className="link-arrow" download>
                <Download size={14} /> Spreadsheet
              </a>
            </div>
            {rows.length === 0 ? (
              <EmptyState icon={<ReceiptText />} title="No payments in this period">
                Pick a longer period above, or export the spreadsheet for all time. Entry payments and club event payments appear here as soon as a player pays.
              </EmptyState>
            ) : (
              <div className="table-wrap" style={{ boxShadow: "none" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Paid</th>
                      <th>Player</th>
                      <th>Event</th>
                      <th>Status</th>
                      <th className="num">Collected</th>
                      <th className="num">Refunded</th>
                      <th className="num">Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((p) => {
                      const refunded = p.status === "REFUNDED" ? (p.refundedCents > 0 ? Math.min(p.amountCents, p.refundedCents) : p.amountCents) : 0;
                      return (
                        <tr key={p.id}>
                          <td className="small muted nowrap">{p.paidAt ? fmtDate(p.paidAt, "short") : fmtDate(p.createdAt, "short")}</td>
                          <td className="small">
                            <Link href={`/players/${p.playerId}`} className="link">
                              {p.playerName}
                            </Link>
                          </td>
                          <td className="small">
                            <span style={{ display: "block", fontWeight: 600 }}>{p.eventName}</span>
                            <span className="tiny muted">
                              {FINANCE_PURPOSE_LABELS[p.purpose as FinancePurpose] ?? p.purpose} ·{" "}
                              <Link href={`/receipts/${p.id}`} className="link">
                                Receipt {p.reference}
                              </Link>
                            </span>
                          </td>
                          <td>
                            <StatusBadge status={p.status} />
                          </td>
                          <td className="num strong">{money(p.amountCents)}</td>
                          <td className="num">{refunded > 0 ? money(refunded) : "—"}</td>
                          <td className="num strong">{money(p.amountCents - refunded)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">About these numbers</span>
            <h3 style={{ marginTop: 4 }}>How money is counted</h3>
            <div className="stack-sm mt-2 small muted">
              <span>
                <strong style={{ color: "var(--ink)" }}>Collected</strong> counts every entry payment in the period, including entries refunded later.
              </span>
              <span>
                <strong style={{ color: "var(--ink)" }}>Refunds</strong> count in the period of the original payment, not the day the refund was made.
              </span>
              <span>
                <strong style={{ color: "var(--ink)" }}>Net</strong> is collected minus refunded.
              </span>
              <span>
                <strong style={{ color: "var(--ink)" }}>Card fees</strong> are the processing fees passed on to players on paid entries. Discounts are the savings from price tiers and discount codes on paid entries.
              </span>
              <span>Club subscription payments to ThirdShot are not part of this ledger.</span>
            </div>
          </div>

          <div className="side-box">
            <span className="eyebrow">Payouts</span>
            <h3 style={{ marginTop: 4 }}>Bank payouts</h3>
            <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>
              ThirdShot does not track bank payouts. Use the spreadsheet export together with the records from your payment provider to match the money that reached your bank.
            </p>
            <a href={exportHref} className="btn btn-outline btn-sm btn-block mt-2" download>
              <Download size={14} /> Export spreadsheet (CSV)
            </a>
          </div>

          <div className="side-box">
            <span className="eyebrow">Period</span>
            <div className="stack-sm mt-2 small">
              <div className="row-between">
                <span className="muted">From</span>
                <strong>{from ? fmtDate(from, "long") : "First payment"}</strong>
              </div>
              <div className="row-between">
                <span className="muted">To</span>
                <strong>Today</strong>
              </div>
              <div className="row-between">
                <span className="muted">Payments</span>
                <strong>{summary.count}</strong>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
