import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ExternalLink, Plus, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { EVENT_TYPES } from "@/lib/constants";
import { dollarsInput } from "@/lib/manage";
import { addDays, fmtDateTime, fullName, money, toDateTimeInput } from "@/lib/format";
import { EmptyState, Flash, InfoNote, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import DateField from "@/components/client/DateField";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { ClubTabs } from "@/components/app/ManageNav";
import { deleteClubEventAction, saveClubEventAction } from "@/app/actions/manage-club";

export const metadata = { title: "Club events" };

type EventValues = {
  id: string;
  title: string;
  description: string;
  type: string;
  startsAt: Date;
  endsAt: Date;
  venue: string | null;
  capacity: number | null;
  feeCents: number;
  registrationOpen: boolean;
  published: boolean;
  waiverRequired: boolean;
};

function EventFields({ clubId, clubName, event, submitLabel }: { clubId: string; clubName: string; event?: EventValues; submitLabel: string }) {
  const key = event?.id || "new";
  const now = new Date();
  const defaultStart = new Date(addDays(now, 7));
  defaultStart.setUTCHours(18, 0, 0, 0);
  const defaultEnd = new Date(defaultStart.getTime() + 3 * 60 * 60 * 1000);
  return (
    <ActionForm action={saveClubEventAction} submitLabel={submitLabel} pendingText="Saving event…" submitClassName="btn btn-primary">
      <input type="hidden" name="clubId" value={clubId} />
      {event ? <input type="hidden" name="eventId" value={event.id} /> : null}
      <div className="form-grid">
        <div className="field span-2">
          <label className="label" htmlFor={`e-title-${key}`}>Event title</label>
          <input className="input" id={`e-title-${key}`} name="title" required minLength={3} maxLength={100} defaultValue={event?.title || ""} placeholder="e.g. Friday Night Open Play" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`e-type-${key}`}>Event type</label>
          <select className="select" id={`e-type-${key}`} name="type" defaultValue={event?.type || "OPEN_PLAY"}>
            {EVENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor={`e-venue-${key}`}>
            <span>Venue</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`e-venue-${key}`} name="venue" maxLength={120} defaultValue={event?.venue || ""} placeholder={clubName} />
        </div>
        <div className="field span-2">
          <label className="label" htmlFor={`e-desc-${key}`}>Description</label>
          <textarea className="textarea" id={`e-desc-${key}`} name="description" rows={3} required minLength={10} maxLength={3000} defaultValue={event?.description || ""} placeholder="Who is it for, what to bring, how teams are formed, food and drinks…" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`e-start-${key}`}>Starts</label>
          <DateField id={`e-start-${key}`} name="startsAt" variant="input" withTime required defaultValue={event ? toDateTimeInput(event.startsAt) : toDateTimeInput(defaultStart)} />
        </div>
        <div className="field">
          <label className="label" htmlFor={`e-end-${key}`}>Ends</label>
          <DateField id={`e-end-${key}`} name="endsAt" variant="input" withTime required defaultValue={event ? toDateTimeInput(event.endsAt) : toDateTimeInput(defaultEnd)} />
        </div>
        <div className="field">
          <label className="label" htmlFor={`e-cap-${key}`}>
            <span>Capacity</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`e-cap-${key}`} name="capacity" type="number" min={1} max={500} step={1} defaultValue={event?.capacity ?? ""} placeholder="Unlimited" />
          <span className="hint">Registrations stop when capacity is reached.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`e-fee-${key}`}>Price per player (USD)</label>
          <input className="input" id={`e-fee-${key}`} name="fee" type="number" min="0" step="0.01" defaultValue={dollarsInput(event?.feeCents ?? 0) || "0"} />
          <span className="hint">Set 0 for free events. Paid events go through checkout.</span>
        </div>
        <label className="check">
          <input type="checkbox" name="registrationOpen" defaultChecked={event?.registrationOpen ?? true} />
          <span>Registration open</span>
        </label>
        <label className="check">
          <input type="checkbox" name="published" defaultChecked={event?.published ?? true} />
          <span>Published on public site</span>
        </label>
        <label className="check span-2">
          <input type="checkbox" name="waiverRequired" defaultChecked={event?.waiverRequired ?? false} />
          <span>Ask players to sign the club waiver when they register for this event</span>
        </label>
      </div>
    </ActionForm>
  );
}

export default async function ClubEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/club/events");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");
  if (!perms.canManageEvents) redirect("/manage/club?error=" + encodeURIComponent("You do not have permission to manage club events."));

  const events = await prisma.clubEvent.findMany({
    where: { clubId: active.club.id },
    orderBy: { startsAt: "desc" },
    include: {
      _count: { select: { registrations: true } },
      registrations: {
        orderBy: { createdAt: "desc" },
        take: 60,
        include: {
          user: { select: { firstName: true, lastName: true, username: true } },
          payment: { select: { status: true, amountCents: true, method: true, reference: true } },
        },
      },
    },
  });
  const now = new Date();
  const upcoming = events.filter((e) => e.startsAt >= now);
  const past = events.filter((e) => e.startsAt < now);
  const confirmedTotal = events.reduce((sum, e) => sum + e._count.registrations, 0);

  return (
    <>
      <PageHead
        eyebrow={`${active.club.name} · Events`}
        title="Club events"
        description={`Open play, socials, clinics and fundraisers. ${upcoming.length} upcoming · ${past.length} past · ${confirmedTotal} total registrations. Free events confirm instantly; paid events collect through checkout.`}
      />
      <ClubTabs active="events" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="detail-grid">
        <div className="detail-main">
          {events.length === 0 ? (
            <div className="card card-pad-lg">
              <EmptyState icon={<CalendarDays />} title="No club events yet">Create your first open play, social or clinic with the form on the right. Published events appear on the public calendar, your club page and `/events`.</EmptyState>
            </div>
          ) : (
            <div className="stack">
              {events.map((e) => {
                const when = e.startsAt >= now ? "Upcoming" : "Past";
                return (
                  <div className="card card-pad" key={e.id}>
                    <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                      <div>
                        <div className="row-wrap" style={{ gap: 7 }}>
                          <h3 style={{ fontSize: 20 }}>{e.title}</h3>
                          <span className="badge badge-outline">{EVENT_TYPES.find((t) => t.value === e.type)?.label || e.type}</span>
                          <span className={`badge ${when === "Upcoming" ? "badge-green" : "badge-neutral"}`}>{when}</span>
                          {!e.published ? <span className="badge badge-amber">Hidden from public</span> : null}
                          {!e.registrationOpen ? <span className="badge badge-neutral">Registration closed</span> : null}
                        </div>
                        <div className="small muted mt-1">
                          {fmtDateTime(e.startsAt)} – {fmtDateTime(e.endsAt)} · {e.venue || active.club.name} · {e.feeCents ? `${money(e.feeCents)} per player` : "Free"}
                          {e.capacity ? ` · capacity ${e.capacity}` : ""}
                        </div>
                        <p className="small muted mt-1" style={{ lineHeight: 1.5 }}>{e.description}</p>
                      </div>
                      <div className="action-row">
                        {e.published ? (
                          <Link href={`/events/${e.id}`} className="btn btn-outline btn-sm" target="_blank">
                            <ExternalLink size={14} /> Public page
                          </Link>
                        ) : null}
                      </div>
                    </div>

                    <div className="divider" />

                    <div className="row-wrap mb-2" style={{ gap: 10, alignItems: "center" }}>
                      <span className="badge badge-neutral">
                        <Users size={12} /> {e._count.registrations} registration{e._count.registrations === 1 ? "" : "s"}
                        {e.capacity ? ` / ${e.capacity}` : ""}
                      </span>
                      {e.feeCents > 0 ? <span className="tiny muted">{e.registrations.filter((r) => r.status === "CONFIRMED").length} confirmed · {e.registrations.filter((r) => r.status === "PENDING_PAYMENT").length} pending payment</span> : null}
                    </div>

                    {e.registrations.length === 0 ? (
                      <p className="small muted">No registrations yet. Share the public event page once it is published.</p>
                    ) : (
                      <details className="faq-item" style={{ background: "var(--surface-2)" }}>
                        <summary style={{ fontSize: 14 }}>View registrants ({e._count.registrations})</summary>
                        <div style={{ marginTop: 12 }}>
                          {e.registrations.length < e._count.registrations ? <p className="tiny muted mb-1">Showing the {e.registrations.length} most recent registrations.</p> : null}
                          <div className="mini-list">
                            {e.registrations.map((r) => (
                              <div className="mini-item" key={r.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                                <div className="mini-item-main">
                                  <strong>{fullName(r.user)} <span className="muted" style={{ fontWeight: 500 }}>@{r.user.username}</span></strong>
                                  <span>Registered {fmtDateTime(r.createdAt)}{r.payment ? ` · ${r.payment.status === "PAID" ? `${money(r.payment.amountCents)} paid (${r.payment.method === "DEMO" ? "demo card" : r.payment.method === "MANUAL" ? "offline" : r.payment.method || "payment"})` : `${money(r.payment.amountCents)} ${r.payment.status.toLowerCase()}`}` : ""}</span>
                                </div>
                                <div className="mini-item-side">
                                  <StatusBadge status={r.status} />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </details>
                    )}

                    <details className="faq-item mt-2" style={{ background: "var(--surface-2)" }}>
                      <summary style={{ fontSize: 14 }}>Edit event</summary>
                      <div style={{ marginTop: 14 }}>
                        <EventFields clubId={active.club.id} clubName={active.club.name} event={e} submitLabel="Save event changes" />
                      </div>
                    </details>

                    <div className="row-wrap mt-2" style={{ alignItems: "center" }}>
                      <form action={deleteClubEventAction}>
                        <input type="hidden" name="eventId" value={e.id} />
                        <ConfirmSubmit
                          confirmTitle={`Delete ${e.title}?`}
                          confirmMessage={e._count.registrations > 0 ? "This event already has registrations, so deletion will be blocked. Unpublish it or close registration to keep the records." : "The event will be removed from the public calendar permanently."}
                          confirmLabel="Delete event"
                          className="btn btn-ghost btn-sm"
                        >
                          Delete event
                        </ConfirmSubmit>
                      </form>
                      {e._count.registrations > 0 ? <span className="tiny muted">Events with registrations cannot be deleted — unpublish or close registration instead.</span> : null}
                    </div>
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
                <Plus size={16} />
              </span>
              <div>
                <span className="eyebrow">Add an event</span>
                <h3 style={{ marginTop: 2, fontSize: 20 }}>New club event</h3>
              </div>
            </div>
            <EventFields clubId={active.club.id} clubName={active.club.name} submitLabel="Create event" />
          </div>
          <div className="side-box">
            <span className="eyebrow">Good to know</span>
            <InfoNote>
              Paid club events create a pending payment at checkout. Free events confirm a spot immediately. Public event pages show the confirmed count and close
              registration when capacity is reached.
            </InfoNote>
          </div>
        </aside>
      </div>
    </>
  );
}
