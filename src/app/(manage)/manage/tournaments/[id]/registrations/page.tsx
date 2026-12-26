import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CreditCard, Search, UserPlus, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateTime, fmtTime, fullName, money, teamName } from "@/lib/format";
import { requireTournamentManager } from "@/lib/manage";
import { activeWaiverForClub, signedUserIds } from "@/lib/waivers";
import { Avatar, Badge, EmptyState, Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { TournamentTabs } from "@/components/app/ManageNav";
import { PaymentBreakdownLine } from "@/components/app/PaymentBreakdown";
import { refundCentsFor, refundRuleAt } from "@/lib/pricing";
import {
  addTournamentEntryAction,
  cancelTournamentRegAction,
  confirmTournamentRegAction,
  promoteTournamentWaitlistAction,
  refundCancelledTournamentRegAction,
} from "@/app/actions/manage-registrations";

export const metadata = { title: "Tournament registrations" };

export default async function TournamentRegistrationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/registrations`);
  const [tournament, rawRegs] = await Promise.all([
    prisma.tournament.findUnique({
      where: { id },
      include: {
        priceTiers: { orderBy: { endsAt: "asc" } },
        divisions: {
          orderBy: { sortOrder: "asc" },
          include: { _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } } } } },
        },
      },
    }),
    prisma.tournamentRegistration.findMany({
      where: { tournamentId: id },
      orderBy: { createdAt: "desc" },
      include: {
        division: true,
        user: { select: { id: true, firstName: true, lastName: true, username: true, email: true, profile: { select: { avatarUrl: true } } } },
        team: { include: { members: { include: { user: { select: { firstName: true, lastName: true, username: true } } } } } },
        payment: true,
      },
    }),
  ]);
  if (!tournament) notFound();
  await requireTournamentManager(user, tournament.clubId);
  const ruleNow = new Date();
  const waiver = tournament.waiverRequired ? await activeWaiverForClub(tournament.clubId) : null;
  const waiverSignedIds = waiver ? await signedUserIds(waiver.id, waiver.version, "TOURNAMENT", id) : null;

  const statusFilter = firstParam(sp.status) || "";
  const divisionFilter = firstParam(sp.division) || "";
  const regs = rawRegs.filter((r) => (!statusFilter || r.status === statusFilter) && (!divisionFilter || r.divisionId === divisionFilter));
  const confirmed = rawRegs.filter((r) => r.status === "CONFIRMED").length;
  const pending = rawRegs.filter((r) => r.status === "PENDING_PAYMENT").length;
  const waitlisted = rawRegs.filter((r) => r.status === "WAITLISTED");
  const cancelled = rawRegs.filter((r) => r.status === "CANCELLED").length;
  const paidCents = rawRegs.reduce((sum, r) => sum + (r.payment?.status === "PAID" ? r.payment.amountCents : 0), 0);
  const refundedCount = rawRegs.filter((r) => r.payment?.status === "REFUNDED").length;

  return (
    <>
      <PageHead
        eyebrow={`${tournament.name} · Entries`}
        title="Registrations & payments"
        description="Confirm unpaid or waitlisted teams, record offline payments, cancel with refunds, and add manual entries."
        actions={
          <>
            <Link href={`/manage/tournaments/${tournament.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/tournaments/${tournament.id}/teams`} className="btn btn-primary btn-sm">
              Teams &amp; seeds
            </Link>
          </>
        }
      />
      <TournamentTabs id={tournament.id} active="registrations" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stat-grid mb-3">
        <StatCard label="Confirmed" value={confirmed} hint={`${cancelled} cancelled entries`} icon={<Users />} tone="accent" />
        <StatCard label="Pending payment" value={pending} hint="Spots are held but unpaid" icon={<CreditCard />} tone="lime" />
        <StatCard label="Waitlisted" value={waitlisted.length} hint="No payment due until promoted" icon={<Users />} />
        <StatCard label="Payments recorded" value={money(paidCents)} hint={`${refundedCount} refunded payment${refundedCount === 1 ? "" : "s"}`} icon={<CreditCard />} />
      </div>

      <div className="grid grid-2 mb-3">
        <div className="card card-pad">
          <div className="card-head">
            <div>
              <span className="eyebrow">Add offline</span>
              <h3 style={{ marginTop: 3 }}>Manual / comped entry</h3>
            </div>
            <span className="stat-icon">
              <UserPlus size={16} />
            </span>
          </div>
          <p className="small muted mb-2" style={{ lineHeight: 1.5 }}>
            For players who paid cash or were invited. The entry is confirmed immediately with no payment due. For a doubles division you may add the partner now
            or later from the Teams page.
          </p>
          <ActionForm action={addTournamentEntryAction} submitLabel="Add entry" pendingText="Adding…" submitClassName="btn btn-primary btn-sm">
            <input type="hidden" name="tournamentId" value={tournament.id} />
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="me-division">Division</label>
                <select className="select" id="me-division" name="divisionId" required defaultValue={divisionFilter || tournament.divisions[0]?.id || ""}>
                  {tournament.divisions.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d._count.registrations}/{d.maxTeams})</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="me-player">Player username or email</label>
                <input className="input" id="me-player" name="player" required placeholder="@username or email" />
              </div>
              <div className="field">
                <label className="label" htmlFor="me-partner">
                  <span>Partner username or email</span>
                  <span className="opt">Optional for doubles</span>
                </label>
                <input className="input" id="me-partner" name="partner" placeholder="@partner or email" />
              </div>
              <div className="field">
                <label className="label" htmlFor="me-team">
                  <span>Team name</span>
                  <span className="opt">Optional</span>
                </label>
                <input className="input" id="me-team" name="teamName" maxLength={60} placeholder="e.g. Court Kings" />
              </div>
            </div>
          </ActionForm>
        </div>

        <div className="card card-pad">
          <div className="card-head">
            <div>
              <span className="eyebrow">Capacity</span>
              <h3 style={{ marginTop: 3 }}>Waitlist manager</h3>
            </div>
            <span className="stat-icon">
              <Users size={16} />
            </span>
          </div>
          {tournament.divisions.length === 0 ? (
            <p className="small muted">Add divisions before managing capacity.</p>
          ) : (
            <div className="mini-list">
              {tournament.divisions.map((d) => {
                const waiting = waitlisted.filter((r) => r.divisionId === d.id).length;
                const active = d._count.registrations;
                const full = active >= d.maxTeams;
                return (
                  <div className="mini-item" key={d.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                    <div className="mini-item-main">
                      <strong>{d.name}</strong>
                      <span>
                        {active} / {d.maxTeams} active {full ? "· Full" : "· Space available"} · {waiting} waitlisted
                      </span>
                    </div>
                    <div className="mini-item-side">
                      {waiting === 0 ? (
                        <span className="badge badge-neutral">No waitlist</span>
                      ) : full ? (
                        <span className="tiny muted" style={{ display: "inline-block", maxWidth: 220 }}>Raise max teams or cancel an entry first to offer the spot.</span>
                      ) : null}
                      {/* Keep the form mounted so its success message stays visible when the button hides. */}
                      <ActionForm
                        action={promoteTournamentWaitlistAction}
                        submitLabel={waiting > 0 && !full ? "Offer spot to next team" : undefined}
                        submitClassName="btn btn-outline btn-sm"
                        pendingText="Offering…"
                        actionsClassName=""
                      >
                        <input type="hidden" name="divisionId" value={d.id} />
                      </ActionForm>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <p className="tiny muted mt-2">Offering a spot moves the first waitlisted team to pending payment and sends them a checkout link. Free divisions confirm immediately.</p>
        </div>
      </div>

      <div className="filter-panel">
        <form method="get" action={`/manage/tournaments/${tournament.id}/registrations`} className="search-bar">
          <div className="search-cell">
            <label htmlFor="reg-status">Entry status</label>
            <select id="reg-status" name="status" defaultValue={statusFilter}>
              <option value="">All entries ({rawRegs.length})</option>
              <option value="CONFIRMED">Confirmed ({confirmed})</option>
              <option value="PENDING_PAYMENT">Pending payment ({pending})</option>
              <option value="WAITLISTED">Waitlisted ({waitlisted.length})</option>
              <option value="CANCELLED">Cancelled ({cancelled})</option>
            </select>
          </div>
          <div className="search-cell">
            <label htmlFor="reg-division">Division</label>
            <select id="reg-division" name="division" defaultValue={divisionFilter}>
              <option value="">All divisions</option>
              {tournament.divisions.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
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

      {regs.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<Users />}
            title={rawRegs.length === 0 ? "No registrations yet" : "No entries match those filters"}
            action={
              rawRegs.length === 0 ? (
                <Link href={`/tournaments/${tournament.slug}`} className="btn btn-outline btn-sm">View public page</Link>
              ) : (
                <Link href={`/manage/tournaments/${tournament.id}/registrations`} className="btn btn-outline btn-sm">Clear filters</Link>
              )
            }
          >
            {rawRegs.length === 0
              ? "Publish the tournament and open divisions so players can register. You can also add a manual entry above."
              : "Try another status or division."}
          </EmptyState>
        </div>
      ) : (
        <div className="stack">
          {regs.map((reg) => {
            const pay = reg.payment;
            // A cancelled entry whose refund failed is back to paid: offer the refund again.
            const cancelledPaid = reg.status === "CANCELLED" && pay?.status === "PAID";
            const refundRule = refundRuleAt(tournament.priceTiers, ruleNow);
            const retryPercent = pay?.refundPercent ?? refundRule.percent;
            const retryCents = cancelledPaid && pay ? refundCentsFor(pay.amountCents, retryPercent) : 0;
            const canRetryRefund = cancelledPaid && retryCents > 0;
            const refundNote =
              pay?.refundPercent != null
                ? `${retryPercent}% refund chosen when the entry was cancelled`
                : refundRule.percent === 100
                  ? "full refund"
                  : refundRule.tierLabel
                    ? `${retryPercent}% under the ${refundRule.tierLabel} tier rule`
                    : `${retryPercent}% refund`;
            const pendingSigners = waiver && waiverSignedIds ? reg.team.members.filter((m) => !waiverSignedIds.has(m.userId)).map((m) => fullName(m.user)) : [];
            return (
              <div className="card card-pad" key={reg.id}>
                <div className="row" style={{ alignItems: "flex-start", gap: 12 }}>
                  <Avatar person={reg.user} size="md" />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 7 }}>
                      <strong style={{ fontSize: 15 }}>{fullName(reg.user)}</strong>
                      <span className="small muted">@{reg.user.username} · {reg.user.email}</span>
                      <StatusBadge status={reg.status} />
                      <Badge tone="outline">{reg.division.name}</Badge>
                      {waiver ? (
                        pendingSigners.length === 0 ? (
                          <Badge tone="green">Waiver signed</Badge>
                        ) : (
                          <Badge tone="amber">Waiver pending: {pendingSigners.join(", ")}</Badge>
                        )
                      ) : null}
                    </div>
                    <div className="small muted mt-1">
                      <strong style={{ color: "var(--ink-2)" }}>{teamName(reg.team)}</strong> ·{" "}
                      {reg.team.members.length > 0 ? reg.team.members.map((m) => `${fullName(m.user)} (${m.role.toLowerCase()})`).join(" & ") : "No players on roster yet"}
                      {reg.team.members.length < reg.division.teamSize ? ` · ${reg.division.teamSize - reg.team.members.length} spot${reg.division.teamSize - reg.team.members.length === 1 ? "" : "s"} open` : ""}
                    </div>
                    <div className="tiny muted mt-1">
                      Entered {fmtDateTime(reg.createdAt)}
                      {reg.notes ? ` · Note: ${reg.notes}` : ""}
                      {reg.checkedIn ? " · Checked in" : ""}
                    </div>

                    {pay ? (
                  <div className="alert pay-alert mt-2" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
                    <CreditCard size={15} />
                    <span className="pay-lines">
                      <span className="pay-main">
                        <strong>{money(pay.amountCents)}</strong> · <span className="nowrap">Ref {pay.reference}</span>
                        {pay.status === "PAID" ? (
                          <> · <StatusBadge status={pay.status} /></>
                        ) : (
                          <span className="pay-dot"> ·</span>
                        )}
                      </span>{" "}
                      <span className="pay-row">
                        {pay.status === "PAID" ? (
                          <span className="nowrap">
                            {pay.method === "DEMO" ? "Demo card" : pay.method === "MANUAL" ? "Paid offline" : pay.method === "CARD" ? "Card" : "Payment"}
                            {pay.paidAt ? (
                              <>
                                {" · "}{fmtDate(pay.paidAt, "monthDay")}
                                <span className="pay-time"> · {fmtTime(pay.paidAt)}</span>
                              </>
                            ) : null}
                          </span>
                        ) : (
                          <>
                            <StatusBadge status={pay.status} />
                            {pay.status === "PENDING" && reg.status !== "CANCELLED" ? (
                              <> <span className="nowrap pay-sub">Awaiting checkout</span></>
                            ) : null}
                          </>
                        )}
                        {/* Phone only: keeps Receipt at the right of the second line, not on a row of its own. */}
                        <Link href={`/receipts/${pay.id}`} className="pay-receipt-link">
                          Receipt
                        </Link>
                      </span>
                      <br />
                      <PaymentBreakdownLine payment={pay} />
                    </span>
                    <span className="pay-actions">
                      <Link href={`/receipts/${pay.id}`} className="btn btn-ghost btn-sm pay-receipt-btn">
                        Receipt
                      </Link>
                      {pay.status === "PENDING" && reg.status !== "CANCELLED" ? (
                        <Link href={`/checkout/${pay.id}`} className="btn btn-outline btn-sm">
                          Open checkout
                        </Link>
                      ) : null}
                    </span>
                  </div>
                ) : reg.status !== "CANCELLED" ? (
                  <p className="tiny muted mt-2">
                    {reg.status === "WAITLISTED" ? "No payment is due while on the waitlist." : "No payment record — free division or comped entry."}
                  </p>
                ) : null}

                <div className="action-row mt-2" style={{ alignItems: "flex-end", gap: 12, ...(reg.status === "CANCELLED" ? { display: "block" } : {}) }}>
                  {/* Shown outside the forms: the row hides forms that have no button, and this text must stay visible. */}
                  {reg.status === "CANCELLED" ? (
                    <p className="tiny muted" style={{ margin: canRetryRefund ? "0 0 10px" : 0 }}>
                      Entry cancelled. {pay?.status === "REFUNDED" ? (pay.refundedCents > 0 && pay.refundedCents < pay.amountCents ? `${money(pay.refundedCents)} refunded (part refund, ${pay.refundPercent != null ? `${pay.refundPercent}% rule` : "manual"}).` : "Payment refunded.") : pay?.status === "PAID" ? (pay.refundPercent != null ? "The refund did not go through." : "Payment was kept (not refunded).") : pay?.status === "PENDING" ? "No payment was taken." : pay ? "" : "No payment was made."}
                    </p>
                  ) : null}
                  {/* Keep both forms mounted so their result messages stay visible after the status changes. */}
                    <ActionForm
                      action={confirmTournamentRegAction}
                      submitLabel={reg.status === "WAITLISTED" ? "Confirm entry (comp)" : reg.status === "PENDING_PAYMENT" ? "Mark paid & confirm" : undefined}
                      submitClassName="btn btn-primary btn-sm"
                      pendingText="Confirming…"
                      actionsClassName=""
                    >
                      <input type="hidden" name="regId" value={reg.id} />
                    </ActionForm>
                    <ActionForm
                      action={cancelTournamentRegAction}
                      submitLabel={reg.status !== "CANCELLED" ? "Cancel entry" : undefined}
                      submitClassName="btn btn-danger btn-sm"
                      pendingText="Cancelling…"
                      actionsClassName=""
                      confirmTitle={`Cancel ${fullName(reg.user)}'s entry?`}
                      confirmMessage={
                        reg.status === "WAITLISTED"
                          ? `This removes ${fullName(reg.user)} from the waitlist for ${reg.division.name}.`
                          : `This withdraws ${teamName(reg.team)} from ${reg.division.name}${pay?.status === "PAID" ? ". The refund below follows the current price tier rule." : pay?.status === "PENDING" ? " and cancels the unpaid checkout." : "."} The first waitlisted team is offered the spot automatically. If the team is in an unplayed draw, the draw is rebuilt without it. Teams with started or finished matches cannot be cancelled.`
                      }
                      confirmExtra={
                        reg.status !== "CANCELLED" && pay?.status === "PAID" ? (() => {
                          const rule = refundRuleAt(tournament.priceTiers, ruleNow);
                          const refundCents = refundCentsFor(pay.amountCents, rule.percent);
                          return refundCents > 0 ? (
                            <div>
                              <label className="check">
                                <input type="checkbox" name="refund" defaultChecked />
                                <span>
                                  Refund {money(refundCents)} to the payer
                                  {rule.percent === 100 ? " (full refund)" : rule.tierLabel ? ` (${rule.percent}% under the ${rule.tierLabel} tier rule)` : ""}
                                </span>
                              </label>
                              <p className="tiny muted">
                                Cancel now: {rule.percent}% back
                                {rule.tierLabel ? ` (${rule.tierLabel}${rule.running ? "" : " — last tier, the rule continues"})` : ""}. Untick the box to keep the payment.
                              </p>
                            </div>
                          ) : (
                            <p className="tiny muted" style={{ margin: 0 }}>
                              No refund is due: the {rule.tierLabel ?? "current"} tier rule gives 0% back for a cancel now. The payment is kept.
                            </p>
                          );
                        })() : undefined
                      }
                      confirmLabel="Cancel entry"
                    >
                      <input type="hidden" name="regId" value={reg.id} />
                    </ActionForm>
                    {/* Keep mounted so its result message stays visible after the refund. */}
                    <ActionForm
                      action={refundCancelledTournamentRegAction}
                      submitLabel={
                        !canRetryRefund
                          ? undefined
                          : pay?.refundPercent != null
                            ? `Retry refund · ${money(retryCents)}`
                            : `Refund ${money(retryCents)} to the payer`
                      }
                      submitClassName="btn btn-outline btn-sm"
                      pendingText="Refunding…"
                      actionsClassName=""
                      confirmTitle={`Refund ${money(retryCents)} to ${fullName(reg.user)}?`}
                      confirmMessage={`This sends ${money(retryCents)} to the payer (${refundNote}).${
                        pay?.method === "CARD" ? " Stripe refunds the card payment" : " The payment record is marked refunded"
                      }. The entry stays cancelled.`}
                      confirmLabel="Refund"
                    >
                      <input type="hidden" name="regId" value={reg.id} />
                    </ActionForm>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
