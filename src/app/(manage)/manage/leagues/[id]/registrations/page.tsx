import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CreditCard, UserPlus, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateTime, fmtTime, fullName, money, teamName } from "@/lib/format";
import { requireLeagueManager } from "@/lib/manage";
import { activeWaiverForClub, signedUserIds } from "@/lib/waivers";
import { Avatar, Badge, EmptyState, Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { FilterBar } from "@/components/FilterBar";
import { LeagueTabs } from "@/components/app/ManageNav";
import { PaymentBreakdownLine } from "@/components/app/PaymentBreakdown";
import { refundCentsFor, refundRuleAt } from "@/lib/pricing";
import {
  addLeagueEntryAction,
  approveLeagueApplicationAction,
  cancelLeagueNightSignupAction,
  cancelLeagueRegAction,
  confirmLeagueRegAction,
  declineLeagueApplicationAction,
  promoteLeagueWaitlistAction,
  refundCancelledLeagueNightSignupAction,
  refundCancelledLeagueRegAction,
} from "@/app/actions/manage-registrations";
import { nightSignupRefundPercent, nightStartDate } from "@/lib/night-signup";
import { rosterPlayers, substituteMembers } from "@/lib/roster";

export const metadata = { title: "League registrations" };

export default async function LeagueRegistrationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/leagues/${id}/registrations`);
  const [league, rawRegs, rawNightSignups] = await Promise.all([
    prisma.league.findUnique({
      where: { id },
      include: {
        priceTiers: { orderBy: { endsAt: "asc" } },
        divisions: {
          orderBy: { sortOrder: "asc" },
          include: { _count: { select: { registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } } } } },
        },
      },
    }),
    prisma.leagueRegistration.findMany({
      where: { leagueId: id },
      orderBy: { createdAt: "desc" },
      include: {
        division: true,
        user: { select: { id: true, firstName: true, lastName: true, username: true, email: true, profile: { select: { avatarUrl: true } } } },
        team: { include: { club: { select: { name: true, slug: true } }, members: { include: { user: { select: { firstName: true, lastName: true, username: true } } } } } },
        payment: true,
      },
    }),
    prisma.leagueNightSignup.findMany({
      where: { leagueId: id },
      orderBy: { createdAt: "desc" },
      include: {
        division: { select: { name: true } },
        user: { select: { id: true, firstName: true, lastName: true, username: true, profile: { select: { avatarUrl: true } } } },
        picks: { orderBy: { session: { sessionNumber: "asc" } }, include: { session: { select: { name: true, date: true, startTime: true, sessionNumber: true } } } },
        payments: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
  ]);
  if (!league) notFound();
  await requireLeagueManager(user, league.clubId);
  const ruleNow = new Date();
  const waiver = league.waiverRequired ? await activeWaiverForClub(league.clubId) : null;
  const waiverSignedIds = waiver ? await signedUserIds(waiver.id, waiver.version, "LEAGUE", id) : null;

  const statusFilter = firstParam(sp.status) || "";
  const divisionFilter = firstParam(sp.division) || "";
  const regs = rawRegs.filter((r) => (!statusFilter || r.status === statusFilter) && (!divisionFilter || r.divisionId === divisionFilter));
  const interClub = league.format === "INTER_CLUB";
  const confirmed = rawRegs.filter((r) => r.status === "CONFIRMED").length;
  const pending = rawRegs.filter((r) => r.status === "PENDING_PAYMENT").length;
  const waitlisted = rawRegs.filter((r) => r.status === "WAITLISTED");
  const applied = rawRegs.filter((r) => r.status === "APPLIED");
  const declined = rawRegs.filter((r) => r.status === "DECLINED").length;
  const cancelled = rawRegs.filter((r) => r.status === "CANCELLED").length;
  const paidCents = rawRegs.reduce((sum, r) => sum + (r.payment?.status === "PAID" ? r.payment.amountCents : 0), 0);
  const refundedCount = rawRegs.filter((r) => r.payment?.status === "REFUNDED").length;
  const nightSignups = rawNightSignups.filter((s) => (!divisionFilter || s.divisionId === divisionFilter) && (!statusFilter || s.status === statusFilter));
  const nightDropInCents = rawNightSignups.reduce((sum, s) => {
    const latest = s.payments[0];
    return sum + (latest?.status === "PAID" ? latest.amountCents : 0);
  }, 0);
  const nightConfirmed = rawNightSignups.filter((s) => s.status === "CONFIRMED").length;

  return (
    <>
      <PageHead
        eyebrow={`${league.name} · Entries`}
        title="Team registrations & payments"
        description="Confirm unpaid or waitlisted teams, mark offline payments, cancel with refunds, and add manual team entries."
        actions={
          <>
            <Link href={`/manage/leagues/${league.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/leagues/${league.id}/teams`} className="btn btn-primary btn-sm">
              Teams &amp; rosters
            </Link>
          </>
        }
      />
      <LeagueTabs id={league.id} active="registrations" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stat-grid mb-3">
        <StatCard label="Confirmed" value={confirmed} hint={`${cancelled} cancelled entries`} icon={<Users />} tone="accent" />
        <StatCard label="Pending payment" value={pending} hint="Team spots held but unpaid" icon={<CreditCard />} tone="lime" />
        <StatCard label="Waitlisted" value={waitlisted.length} hint="No payment due until promoted" icon={<Users />} />
        {interClub ? <StatCard label="Applications" value={applied.length} hint={declined ? `${declined} declined` : "Waiting for review"} icon={<Users />} tone="lime" /> : null}
        <StatCard label="Payments recorded" value={money(paidCents)} hint={`${refundedCount} refunded payment${refundedCount === 1 ? "" : "s"}`} icon={<CreditCard />} />
      </div>

      {interClub && applied.length > 0 ? (
        <div className="card card-pad mb-3">
          <div className="card-head">
            <div>
              <span className="eyebrow">Commissioner review</span>
              <h3 style={{ marginTop: 3 }}>Team applications</h3>
            </div>
            <Users size={18} className="muted" />
          </div>
          <p className="small muted mb-2" style={{ lineHeight: 1.5 }}>
            Teams apply with their home club. Approve a team to confirm its place (the captain gets a checkout link if the league has a team fee), or decline it and tell the captain.
          </p>
          <div className="stack">
            {applied.map((reg) => {
              const players = rosterPlayers(reg.team.members);
              return (
                <div className="mini-item" key={reg.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                  <div className="mini-item-main">
                    <strong>
                      {teamName(reg.team)}
                      {reg.team.club ? ` · ${reg.team.club.name}` : ""}
                    </strong>
                    <span>
                      {reg.division.name} · Captain {fullName(reg.user)} · {players.map((m) => `${fullName(m.user)} (${m.role.toLowerCase()})`).join(" · ")}
                      {players.length < reg.division.teamSize ? ` · ${reg.division.teamSize - players.length} roster spot${reg.division.teamSize - players.length === 1 ? "" : "s"} open` : ""} · Applied {fmtDateTime(reg.createdAt)}
                    </span>
                  </div>
                  <div className="action-row" style={{ gap: 8, alignItems: "center" }}>
                    <ActionForm
                      action={approveLeagueApplicationAction}
                      submitLabel="Approve application"
                      submitClassName="btn btn-primary btn-sm"
                      pendingText="Approving…"
                      actionsClassName=""
                    >
                      <input type="hidden" name="regId" value={reg.id} />
                    </ActionForm>
                    <ActionForm
                      action={declineLeagueApplicationAction}
                      submitLabel="Decline"
                      submitClassName="btn btn-danger btn-sm"
                      pendingText="Declining…"
                      actionsClassName=""
                      confirmTitle={`Decline the application from ${teamName(reg.team)}?`}
                      confirmMessage={`The team's application for ${reg.division.name} is declined and the captain is told. No payment is involved.`}
                      confirmLabel="Decline application"
                    >
                      <input type="hidden" name="regId" value={reg.id} />
                    </ActionForm>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="grid grid-2 mb-3">
        <div className="card card-pad">
          <div className="card-head">
            <div>
              <span className="eyebrow">Add offline</span>
              <h3 style={{ marginTop: 3 }}>Manual / comped team</h3>
            </div>
            <span className="stat-icon">
              <UserPlus size={16} />
            </span>
          </div>
          <p className="small muted mb-2" style={{ lineHeight: 1.5 }}>
            For teams that paid cash or were invited. The entry is confirmed immediately with no payment due. For 2-player divisions, add the partner here or
            complete the roster on the Teams page. Larger rosters are completed on the Teams page.
          </p>
          <ActionForm action={addLeagueEntryAction} submitLabel="Add team entry" pendingText="Adding…" submitClassName="btn btn-primary btn-sm">
            <input type="hidden" name="leagueId" value={league.id} />
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="le-division">Division</label>
                <select className="select" id="le-division" name="divisionId" required defaultValue={divisionFilter || league.divisions[0]?.id || ""}>
                  {league.divisions.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d._count.registrations}/{d.maxTeams})</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="le-team">Team name</label>
                <input className="input" id="le-team" name="teamName" required maxLength={60} placeholder="e.g. Riverside Rallies" />
              </div>
              <div className="field">
                <label className="label" htmlFor="le-player">Captain username or email</label>
                <input className="input" id="le-player" name="player" required placeholder="@username or email" />
              </div>
              <div className="field">
                <label className="label" htmlFor="le-partner">
                  <span>Partner username or email</span>
                  <span className="opt">Optional for 2-player divisions</span>
                </label>
                <input className="input" id="le-partner" name="partner" placeholder="@partner or email" />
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
          {league.divisions.length === 0 ? (
            <p className="small muted">Add divisions before managing capacity.</p>
          ) : (
            <div className="mini-list">
              {league.divisions.map((d) => {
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
                        action={promoteLeagueWaitlistAction}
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
          <p className="tiny muted mt-2">Offering a spot moves the first waitlisted team to pending payment and sends the captain a checkout link. Free leagues confirm immediately.</p>
        </div>
      </div>

      {league.nightSignupEnabled || rawNightSignups.length > 0 ? (
        <div className="card card-pad mb-3">
          <div className="card-head">
            <div>
              <span className="eyebrow">Season vs. night sign-up</span>
              <h3 style={{ marginTop: 3 }}>Single-night sign-ups</h3>
            </div>
            <Badge tone="outline">{nightConfirmed} confirmed · {money(nightDropInCents)} paid</Badge>
          </div>
          <p className="small muted mb-2" style={{ lineHeight: 1.5 }}>
            Players who pay {league.dropInFeeCents === 0 ? "nothing (free drop-in)" : `${money(league.dropInFeeCents)} per night`} for the nights they can play. They are not on a team roster. Set a substitute on the Sessions page for a team that needs one.
          </p>
          {rawNightSignups.length === 0 ? (
            <p className="small muted">No single-night sign-ups yet.</p>
          ) : nightSignups.length === 0 ? (
            <p className="small muted">No single-night sign-ups match the filters.</p>
          ) : (
            <div className="stack-sm">
              {nightSignups.map((s) => {
                const pay = s.payments[0];
                const first = [...s.picks].sort((a, b) => a.session.date.getTime() - b.session.date.getTime())[0];
                const firstStart = first ? nightStartDate(first.session.date, first.session.startTime) : null;
                const rulePercent = firstStart ? nightSignupRefundPercent(firstStart, ruleNow) : 0;
                const cancelledPaid = s.status === "CANCELLED" && pay?.status === "PAID";
                const retryPercent = pay?.refundPercent ?? rulePercent;
                const retryCents = cancelledPaid && pay ? refundCentsFor(pay.amountCents, retryPercent) : 0;
                const canRetryRefund = cancelledPaid && retryCents > 0;
                const refundCentsNow = s.status !== "CANCELLED" && pay?.status === "PAID" ? refundCentsFor(pay.amountCents, rulePercent) : 0;
                const nightList = s.picks.map((p) => `${p.session.name} (${fmtDate(p.session.date, "monthDay")})`).join(", ");
                return (
                  <div key={s.id} className="mini-item" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                    <Avatar person={s.user} size="sm" />
                    <div className="mini-item-main">
                      <strong>
                        {fullName(s.user)} <span className="muted" style={{ fontWeight: 400 }}>@{s.user.username}</span>
                      </strong>
                      <span>
                        {s.division.name} · {nightList} · {s.totalCents === 0 ? "Free" : money(s.totalCents)}
                      </span>
                      <span>
                        Signed up {fmtDateTime(s.createdAt)}
                        {pay ? ` · Ref ${pay.reference} · ${pay.status === "PAID" ? "Paid" : pay.status === "PENDING" ? "Awaiting checkout" : pay.status.toLowerCase()}` : ""}
                      </span>
                    </div>
                    <div className="row-wrap" style={{ alignItems: "center", gap: 7 }}>
                      <StatusBadge status={s.status} />
                      {pay ? (
                        <>
                          <Link href={`/receipts/${pay.id}`} className="btn btn-ghost btn-sm">Receipt</Link>
                          {pay.status === "PENDING" && s.status !== "CANCELLED" ? (
                            <Link href={`/checkout/${pay.id}`} className="btn btn-outline btn-sm">Open checkout</Link>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                    <div style={{ flexBasis: "100%" }}>
                      {s.status === "CANCELLED" ? (
                        <p className="tiny muted" style={{ margin: canRetryRefund ? "4px 0 10px" : "4px 0 0" }}>
                          Sign-up cancelled.{" "}
                          {pay?.status === "REFUNDED"
                            ? pay.refundedCents > 0 && pay.refundedCents < pay.amountCents
                              ? `${money(pay.refundedCents)} refunded (part refund, ${pay.refundPercent != null ? `${pay.refundPercent}% rule` : "manual"}).`
                              : "Payment refunded."
                            : pay?.status === "PAID"
                              ? pay.refundPercent != null
                                ? "The refund did not go through."
                                : "Payment was kept (not refunded)."
                              : pay?.status === "PENDING"
                                ? "No payment was taken."
                                : pay
                                  ? ""
                                  : "No payment was made."}
                        </p>
                      ) : null}
                      {/* Keep both forms mounted so their result messages stay visible after the action. */}
                      <div className="action-row" style={{ alignItems: "flex-end", gap: 12, ...(s.status === "CANCELLED" ? { display: "block" } : {}) }}>
                        <ActionForm
                          action={cancelLeagueNightSignupAction}
                          submitLabel={s.status !== "CANCELLED" ? "Cancel sign-up" : undefined}
                          submitClassName="btn btn-danger btn-sm"
                          pendingText="Cancelling…"
                          actionsClassName=""
                          confirmTitle={`Cancel ${fullName(s.user)}'s night sign-up?`}
                          confirmMessage={`This cancels ${fullName(s.user)}'s single-night sign-up for ${s.division.name} (${nightList})${
                            pay?.status === "PAID"
                              ? refundCentsNow > 0
                                ? ". The refund below follows the single-night rule."
                                : ". The first picked night has started, so the payment is kept."
                              : pay?.status === "PENDING"
                                ? " and cancels the unpaid checkout."
                                : "."
                          } The player is told.`}
                          confirmExtra={
                            refundCentsNow > 0 ? (
                              <div>
                                <label className="check">
                                  <input type="checkbox" name="refund" defaultChecked />
                                  <span>Refund {money(refundCentsNow)} to the payer (full refund)</span>
                                </label>
                                <p className="tiny muted">
                                  Full refund while the first picked night has not started. Untick the box to keep the payment.
                                </p>
                              </div>
                            ) : undefined
                          }
                          confirmLabel="Cancel sign-up"
                        >
                          <input type="hidden" name="signupId" value={s.id} />
                        </ActionForm>
                        <ActionForm
                          action={refundCancelledLeagueNightSignupAction}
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
                          confirmTitle={`Refund ${money(retryCents)} to the payer?`}
                          confirmMessage={`This sends ${money(retryCents)} to the payer (${
                            pay?.refundPercent != null ? `${retryPercent}% refund chosen when the sign-up was cancelled` : "full refund before the first night starts"
                          }).${pay?.method === "CARD" ? " Stripe refunds the card payment" : " The payment record is marked refunded"}. The sign-up stays cancelled.`}
                          confirmLabel="Refund"
                        >
                          <input type="hidden" name="signupId" value={s.id} />
                        </ActionForm>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      <FilterBar
        action={`/manage/leagues/${league.id}/registrations`}
        fields={[
          {
            type: "select",
            id: "lreg-status",
            name: "status",
            label: "Entry status",
            defaultValue: statusFilter,
            options: [
              { value: "", label: `All entries (${rawRegs.length})` },
              { value: "CONFIRMED", label: `Confirmed (${confirmed})` },
              { value: "PENDING_PAYMENT", label: `Pending payment (${pending})` },
              { value: "WAITLISTED", label: `Waitlisted (${waitlisted.length})` },
              ...(interClub ? [{ value: "APPLIED", label: `Applied (${applied.length})` }, { value: "DECLINED", label: `Declined (${declined})` }] : []),
              { value: "CANCELLED", label: `Cancelled (${cancelled})` },
            ],
          },
          {
            type: "select",
            id: "lreg-division",
            name: "division",
            label: "Division",
            defaultValue: divisionFilter,
            options: [{ value: "", label: "All divisions" }, ...league.divisions.map((d) => ({ value: d.id, label: d.name }))],
          },
        ]}
        count={{ shown: regs.length, total: rawRegs.length, one: "entry", many: "entries" }}
      />

      {regs.length === 0 ? (
        <div className="card card-pad-lg">
          <EmptyState
            icon={<Users />}
            title={rawRegs.length === 0 ? "No team registrations yet" : "No entries match those filters"}
            action={
              rawRegs.length === 0 ? (
                <Link href={`/leagues/${league.slug}`} className="btn btn-outline btn-sm">View public page</Link>
              ) : (
                <Link href={`/manage/leagues/${league.id}/registrations`} className="btn btn-outline btn-sm">Remove filters</Link>
              )
            }
          >
            {rawRegs.length === 0
              ? "Publish the league and open divisions so captains can register. You can also add a manual team above."
              : "Try another status or division."}
          </EmptyState>
        </div>
      ) : (
        <div className="stack">
          {regs.map((reg) => {
            const pay = reg.payment;
            // A cancelled entry whose refund failed is back to paid: offer the refund again.
            const cancelledPaid = reg.status === "CANCELLED" && pay?.status === "PAID";
            const refundRule = refundRuleAt(league.priceTiers, ruleNow);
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
                      <strong style={{ fontSize: 15 }}>{teamName(reg.team)}</strong>
                      {reg.team.club ? <Badge tone="outline">{reg.team.club.name}</Badge> : null}
                      <span className="small muted">Captain {fullName(reg.user)} · @{reg.user.username}</span>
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
                    {(() => {
                      const players = rosterPlayers(reg.team.members);
                      const subs = substituteMembers(reg.team.members);
                      return (
                        <div className="small muted mt-1">
                          {players.length > 0 ? players.map((m) => `${fullName(m.user)} (${m.role.toLowerCase()})`).join(" · ") : "No players on roster yet"}
                          {players.length < reg.division.teamSize ? ` · ${reg.division.teamSize - players.length} roster spot${reg.division.teamSize - players.length === 1 ? "" : "s"} open` : ""}
                          {subs.length > 0 ? ` · Subs: ${subs.map((m) => fullName(m.user)).join(", ")}` : ""}
                        </div>
                      );
                    })()}
                    <div className="tiny muted mt-1">
                      Entered {fmtDateTime(reg.createdAt)}
                      {reg.notes ? ` · Note: ${reg.notes}` : ""}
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
                ) : reg.status === "APPLIED" ? (
                  <p className="tiny muted mt-2">No payment is due until the commissioner approves this application.</p>
                ) : reg.status === "DECLINED" ? (
                  <p className="tiny muted mt-2">Application declined. No payment was involved.</p>
                ) : reg.status !== "CANCELLED" ? (
                  <p className="tiny muted mt-2">
                    {reg.status === "WAITLISTED" ? "No payment is due while on the waitlist." : "No payment record — free league or comped entry."}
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
                      action={confirmLeagueRegAction}
                      submitLabel={reg.status === "WAITLISTED" ? "Confirm team (comp)" : reg.status === "PENDING_PAYMENT" ? "Mark paid & confirm" : undefined}
                      submitClassName="btn btn-primary btn-sm"
                      pendingText="Confirming…"
                      actionsClassName=""
                    >
                      <input type="hidden" name="regId" value={reg.id} />
                    </ActionForm>
                    <ActionForm
                      action={cancelLeagueRegAction}
                      submitLabel={!["CANCELLED", "APPLIED", "DECLINED"].includes(reg.status) ? "Cancel entry" : undefined}
                      submitClassName="btn btn-danger btn-sm"
                      pendingText="Cancelling…"
                      actionsClassName=""
                      confirmTitle={`Cancel ${teamName(reg.team)}'s entry?`}
                      confirmMessage={
                        reg.status === "WAITLISTED"
                          ? `This removes ${teamName(reg.team)} from the waitlist for ${reg.division.name}.`
                          : `This withdraws ${teamName(reg.team)} from ${reg.division.name}${pay?.status === "PAID" ? ". The refund below follows the current price tier rule." : pay?.status === "PENDING" ? " and cancels the unpaid checkout." : "."} The first waitlisted team is offered the spot automatically. Unplayed matches are removed or the schedule is rebuilt without the team. Teams with started or finished matches cannot be cancelled.`
                      }
                      confirmExtra={
                        reg.status !== "CANCELLED" && pay?.status === "PAID" ? (() => {
                          const rule = refundRuleAt(league.priceTiers, ruleNow);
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
                      action={refundCancelledLeagueRegAction}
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
                      confirmTitle={`Refund ${money(retryCents)} to the payer?`}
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
