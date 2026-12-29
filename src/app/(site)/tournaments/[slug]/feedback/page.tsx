import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageSquareHeart } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fmtDate, fmtDateRange } from "@/lib/format";
import { EmptyState, Stars } from "@/components/ui";
import { FeedbackForm } from "@/components/client/FeedbackForm";
import { submitTournamentFeedbackAction } from "@/app/actions/feedback";

export const metadata = { title: "Tournament feedback" };

const PLACE_STATUSES = ["CONFIRMED", "PENDING_PAYMENT"];

export default async function TournamentFeedbackPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser(`/tournaments/${slug}/feedback`);

  const tournament = await prisma.tournament.findUnique({
    where: { slug },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      startDate: true,
      endDate: true,
      venueName: true,
      city: true,
      state: true,
      club: { select: { name: true } },
    },
  });
  if (!tournament || tournament.status === "DRAFT") notFound();

  const completed = tournament.status === "COMPLETED";
  // The entry captain or any partner on the team can leave feedback.
  const registration = await prisma.tournamentRegistration.findFirst({
    where: {
      tournamentId: tournament.id,
      status: { in: PLACE_STATUSES },
      OR: [{ userId: user.id }, { team: { members: { some: { userId: user.id } } } }],
    },
    select: { id: true },
  });
  const existing =
    completed && registration
      ? await prisma.eventFeedback.findUnique({
          where: { tournamentId_userId: { tournamentId: tournament.id, userId: user.id } },
          select: { rating: true, comment: true, updatedAt: true },
        })
      : null;

  const ineligible = !completed
    ? "This tournament has not finished yet. Feedback opens after the organizer completes the event."
    : !registration
      ? "Only players who entered this tournament can leave feedback."
      : null;

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <div className="breadcrumb breadcrumb-light">
            <Link href="/tournaments">Tournaments</Link>
            <span>/</span>
            <Link href={`/tournaments/${tournament.slug}`}>{tournament.name}</Link>
            <span>/</span>
            <span className="current">Feedback</span>
          </div>
          <span className="eyebrow eyebrow-lime">Player feedback</span>
          <h1>How was {tournament.name}?</h1>
          <p>
            {fmtDateRange(tournament.startDate, tournament.endDate)} · {tournament.venueName || tournament.club.name}, {tournament.city}, {tournament.state}
          </p>
        </div>
      </section>

      <div className="wrap overlap-top">
        {ineligible ? (
          <div className="card card-pad-lg">
            <EmptyState
              icon={<MessageSquareHeart />}
              title="Feedback is not open for you"
              action={
                <div className="row-wrap" style={{ justifyContent: "center" }}>
                  <Link href={`/tournaments/${tournament.slug}`} className="btn btn-primary btn-sm">
                    Back to event
                  </Link>
                  <Link href="/my-tournaments" className="btn btn-outline btn-sm">
                    My tournaments
                  </Link>
                </div>
              }
            >
              {ineligible}
            </EmptyState>
          </div>
        ) : (
          <div className="detail-grid">
            <div className="detail-main">
              <div className="card card-pad-lg">
                <div className="row-between mb-3" style={{ flexWrap: "wrap" }}>
                  <div>
                    <span className="eyebrow">Your feedback</span>
                    <h2 style={{ fontSize: 25, marginTop: 3 }}>Rate your experience</h2>
                    <p className="small muted mt-1">
                      Signed in as <strong>{user.firstName} {user.lastName}</strong>. Your rating and comment go to the organizer of {tournament.name}.
                    </p>
                  </div>
                  <Link href={`/tournaments/${tournament.slug}`} className="btn btn-outline btn-sm">
                    <ArrowLeft size={14} /> Event page
                  </Link>
                </div>
                <FeedbackForm
                  action={submitTournamentFeedbackAction}
                  tournamentId={tournament.id}
                  eventName={tournament.name}
                  existing={existing}
                />
              </div>
            </div>
            <aside className="detail-side">
              <div className="side-box">
                <span className="eyebrow">Your answer</span>
                {existing ? (
                  <>
                    <h3 style={{ marginTop: 5 }}>You rated this event {existing.rating} / 5</h3>
                    <div className="mt-1">
                      <Stars rating={existing.rating} size={18} />
                    </div>
                    <p className="tiny muted mt-2">Last changed {fmtDate(existing.updatedAt, "short")}. You can update your answer at any time.</p>
                  </>
                ) : (
                  <>
                    <h3 style={{ marginTop: 5 }}>No answer yet</h3>
                    <p className="small muted mt-1">Pick a star rating and add a comment if you like. You can change your answer later.</p>
                  </>
                )}
              </div>
              <div className="side-box">
                <span className="eyebrow">Good to know</span>
                <div className="stack-sm mt-2 small muted">
                  <span>The organizer sees your name with your rating and comment.</span>
                  <span>One answer per player per tournament. Your latest answer replaces the old one.</span>
                  <span>Your past entries are listed on the My tournaments page.</span>
                </div>
              </div>
            </aside>
          </div>
        )}
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
