import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CalendarDays, Clock, MapPin, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fmtDate, fmtTime, label as pretty, money } from "@/lib/format";
import { Badge, ClubMark } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { cancelEventRegistrationAction, registerEventAction } from "@/app/actions/events";
import { UnpaidBalance } from "@/components/app/UnpaidBalance";
import { eventWaiverState, isMinorUser, waiverSignHref } from "@/lib/waivers";
import { ShareButton } from "@/components/client/ShareButton";

export const metadata = { title: "Club event" };

export default async function EventDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice : "";
  const error = typeof sp.error === "string" ? sp.error : "";

  const event = await prisma.clubEvent.findUnique({
    where: { id },
    include: {
      club: true,
      _count: { select: { registrations: { where: { status: { not: "CANCELLED" } } } } },
    },
  });
  if (!event || !event.published) notFound();

  const user = await getCurrentUser();
  const myReg = user
    ? await prisma.clubEventRegistration.findUnique({
        where: { eventId_userId: { eventId: event.id, userId: user.id } },
        include: { payment: true },
      })
    : null;
  const activeReg = myReg && myReg.status !== "CANCELLED" ? myReg : null;
  const waiverState = await eventWaiverState({
    clubId: event.clubId,
    required: event.waiverRequired,
    eventType: "CLUB_EVENT",
    eventId: event.id,
    userId: user?.id,
  });
  const waiverPending = !!waiverState.waiver && !waiverState.signed;
  const minor = waiverPending && user ? await isMinorUser(user.id) : false;
  const full = event.capacity != null && event._count.registrations >= event.capacity;
  const ended = event.endsAt < new Date();
  const closed = !event.registrationOpen || ended;
  const spotsLeft = event.capacity != null ? Math.max(0, event.capacity - event._count.registrations) : null;

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="hero-top">
            <div className="breadcrumb breadcrumb-light">
              <Link href="/clubs">Clubs</Link>
              <span>/</span>
              <Link href={`/clubs/${event.club.slug}?tab=events`}>{event.club.name}</Link>
              <span>/</span>
              <span className="current">{event.title}</span>
            </div>
            <ShareButton title={event.title} />
          </div>
          <div className="pill-row mb-2">
            <Badge tone="lime">{pretty(event.type)}</Badge>
            <Badge tone="outline">{closed ? (ended ? "Event ended" : "Registration closed") : full ? "Event full" : "Registration open"}</Badge>
          </div>
          <h1>{event.title}</h1>
          <p>{event.description.split(/\n/)[0]}</p>
          <div className="page-hero-stats">
            <div>
              <strong>{fmtDate(event.startsAt, "day")}</strong>
              <span>{fmtTime(event.startsAt)}{event.endsAt ? ` – ${fmtTime(event.endsAt)}` : ""}</span>
            </div>
            <div>
              <strong>{event._count.registrations}{event.capacity ? ` / ${event.capacity}` : ""}</strong>
              <span>Players registered</span>
            </div>
            <div>
              <strong>{event.feeCents === 0 ? "Free" : money(event.feeCents)}</strong>
              <span>Entry fee</span>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap overlap-top">
        {notice === "registered" ? <div className="alert alert-success mb-3">You are registered for this event. We saved a confirmation in your notifications.</div> : null}
        {notice === "cancelled" ? <div className="alert alert-info mb-3">Your registration was cancelled{myReg?.payment?.status === "REFUNDED" || (myReg === null && false) ? " and your payment was refunded" : ""}.</div> : null}
        {error ? <div className="alert alert-error mb-3">{error}</div> : null}

        <div className="detail-grid">
          <div className="detail-main">
            <div className="card card-pad-lg">
              <span className="eyebrow">About this event</span>
              <h2 style={{ fontSize: 26, margin: "5px 0 13px" }}>{event.title}</h2>
              <div className="prose">
                {event.description.split(/\n{2,}/).filter(Boolean).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            </div>

            <div className="fact-bar">
              <div className="fact">
                <div className="fact-label">Date</div>
                <div className="fact-value">{fmtDate(event.startsAt, "long")}</div>
                <div className="fact-sub">Ends {fmtDate(event.endsAt, "day")} · {fmtTime(event.endsAt)}</div>
              </div>
              <div className="fact">
                <div className="fact-label">Time</div>
                <div className="fact-value">{fmtTime(event.startsAt)} – {fmtTime(event.endsAt)}</div>
                <div className="fact-sub">Arrive 10 minutes early to check in.</div>
              </div>
              <div className="fact">
                <div className="fact-label">Where</div>
                <div className="fact-value">{event.venue || event.club.name}</div>
                <div className="fact-sub">{event.club.address}, {event.club.city}, {event.club.state}</div>
              </div>
              <div className="fact">
                <div className="fact-label">Capacity</div>
                <div className="fact-value">{event.capacity ? `${event._count.registrations} of ${event.capacity} spots` : "Open turnout"}</div>
                <div className="fact-sub">{spotsLeft != null ? (spotsLeft > 0 ? `${spotsLeft} spots left` : "Event is full") : "No cap listed"}</div>
              </div>
            </div>

            <div className="card card-pad">
              <div className="card-head">
                <div>
                  <span className="eyebrow">Host club</span>
                  <h3 style={{ marginTop: 3 }}>{event.club.name}</h3>
                </div>
                <ClubMark club={event.club} />
              </div>
              <p className="small muted" style={{ lineHeight: 1.6 }}>{event.club.description}</p>
              <div className="row-wrap mt-2 small">
                <span className="row" style={{ gap: 5 }}>
                  <MapPin size={14} className="muted" /> {event.club.address}, {event.club.city}, {event.club.state} {event.club.zip}
                </span>
                <span className="row" style={{ gap: 5 }}>
                  <CalendarDays size={14} className="muted" /> Founded {event.club.foundedYear || "—"}
                </span>
              </div>
              <Link href={`/clubs/${event.club.slug}`} className="btn btn-outline btn-sm mt-2">
                Visit club page <ArrowRight size={14} />
              </Link>
            </div>
          </div>

          <aside className="detail-side">
            <div className="side-box reg-box">
              <span className="eyebrow eyebrow-lime">Event entry</span>
              <h3 style={{ marginTop: 5 }}>{event.feeCents === 0 ? "Free to join." : `${money(event.feeCents)} per player.`}</h3>
              <p className="side-sub">
                {closed
                  ? ended
                    ? "This event has ended."
                    : "Registration is closed for this event."
                  : full
                    ? "Every spot is currently taken."
                    : spotsLeft != null
                      ? `${spotsLeft} of ${event.capacity} spots remain.`
                      : "No capacity limit is listed, but the club asks players to register so they can plan courts."}
              </p>
              <div className="price-row">
                <span>Entry fee</span>
                <strong>{event.feeCents === 0 ? "Free" : money(event.feeCents)}</strong>
              </div>
              <div className="price-row total">
                <span>Total</span>
                <strong>{event.feeCents === 0 ? "Free" : money(event.feeCents)}</strong>
              </div>

              {!user ? (
                <>
                  <Link href={`/login?next=${encodeURIComponent(`/events/${event.id}`)}`} className="btn btn-lime btn-block btn-lg mt-2">
                    Sign in to register <ArrowRight size={16} />
                  </Link>
                  <p className="tiny center mt-2" style={{ color: "#b9d0c0" }}>
                    New here? <Link href={`/signup?next=${encodeURIComponent(`/events/${event.id}`)}`} style={{ color: "var(--lime)", textDecoration: "underline" }}>Create a free account</Link>.
                  </p>
                </>
              ) : activeReg ? (
                <div className="mt-2">
                  <div className="alert" style={{ background: "rgba(216,243,91,0.12)", borderColor: "rgba(216,243,91,0.3)", color: "#e9f5d0", fontSize: 13.5 }}>
                    <Users size={16} /> You&apos;re registered{activeReg.status === "PENDING_PAYMENT" ? " — payment pending" : ""}.
                  </div>
                  {waiverPending && waiverState.waiver ? (
                    <div className="alert alert-warning mt-2" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                      <span>Waiver pending: sign the {waiverState.waiver.title} for this event.</span>
                      <Link href={waiverSignHref("CLUB_EVENT", event.id, `/events/${event.id}`)} className="btn btn-primary btn-sm">
                        Sign waiver
                      </Link>
                    </div>
                  ) : null}
                  {activeReg.status === "PENDING_PAYMENT" && activeReg.payment ? (
                    <UnpaidBalance
                      payment={activeReg.payment}
                      note={`Reference ${activeReg.payment.reference}. Your place is held until payment is complete.`}
                    />
                  ) : null}
                  <form action={cancelEventRegistrationAction} className="mt-2">
                    <input type="hidden" name="eventId" value={event.id} />
                    <ConfirmSubmit
                      confirmTitle="Cancel this registration?"
                      confirmMessage={event.feeCents > 0 ? "Your spot will be released. If you already paid, the demo payment will be refunded." : "Your spot will be released for another player."}
                      confirmLabel="Cancel registration"
                      className="btn btn-ghost-light btn-block"
                    >
                      Cancel registration
                    </ConfirmSubmit>
                  </form>
                </div>
              ) : !closed && !full ? (
                <div className="mt-2">
                  <ActionForm
                    action={registerEventAction}
                    submitLabel={event.feeCents === 0 ? "Confirm my spot" : `Continue to payment · ${money(event.feeCents)}`}
                    submitClassName="btn btn-lime btn-block btn-lg"
                    pendingText="Saving your spot…"
                    actionsClassName="mt-2"
                  >
                    <input type="hidden" name="eventId" value={event.id} />
                    {waiverPending && waiverState.waiver ? (
                      <div className="stack mt-2" style={{ textAlign: "left" }}>
                        <div className="waiver-box">
                          <strong className="waiver-title">{waiverState.waiver.title}</strong>
                          <div className="waiver-text">{waiverState.waiver.body}</div>
                        </div>
                        <div className="field">
                          <label className="label" htmlFor="event-waiver-name" style={{ color: "#e9f5d0" }}>Type your full name to sign</label>
                          <input className="input" id="event-waiver-name" name="waiverName" required minLength={2} maxLength={120} autoComplete="name" placeholder="Your full name" />
                        </div>
                        {minor ? (
                          <div className="form-grid">
                            <div className="field">
                              <label className="label" htmlFor="event-guardian-name" style={{ color: "#e9f5d0" }}>Parent or guardian name</label>
                              <input className="input" id="event-guardian-name" name="guardianName" required maxLength={120} />
                            </div>
                            <div className="field">
                              <label className="label" htmlFor="event-guardian-email" style={{ color: "#e9f5d0" }}>Parent or guardian email</label>
                              <input className="input" id="event-guardian-email" name="guardianEmail" type="email" required maxLength={160} />
                            </div>
                          </div>
                        ) : null}
                        <label className="check" style={{ color: "#dbe9df" }}>
                          <input type="checkbox" name="waiverAgree" required />
                          <span>I have read the {waiverState.waiver.title} and I agree to it.</span>
                        </label>
                      </div>
                    ) : null}
                  </ActionForm>
                </div>
              ) : (
                <span className="btn btn-ghost-light btn-block mt-2" aria-disabled="true" style={{ opacity: 0.65 }}>
                  {ended ? "Event ended" : full ? "Event full" : "Registration closed"}
                </span>
              )}
            </div>

            <div className="side-box">
              <h3 style={{ fontSize: 18 }}>Good to know</h3>
              <div className="stack-sm mt-2 small muted">
                <div className="row"><Clock size={15} /> Bring water and court shoes. Paddles are available on request.</div>
                <div className="row"><Users size={15} /> Registering holds your spot until the club closes check-in.</div>
                <div className="row"><CalendarDays size={15} /> Cancel at any time before the event starts for a refund of any paid entry.</div>
              </div>
            </div>
          </aside>
        </div>
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
