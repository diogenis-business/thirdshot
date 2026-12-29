import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, MessageSquareHeart, Star } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { fmtDate, fullName } from "@/lib/format";
import { Avatar, EmptyState, PageHead, StatCard, Stars } from "@/components/ui";
import { DashboardTabs } from "@/components/app/ManageNav";
import { loadFeedback } from "@/lib/dashboard-data";

export const metadata = { title: "Player feedback" };

export default async function DashboardFeedbackPage() {
  const user = await requireUser("/manage/dashboards/feedback");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");
  if (!perms.canManageClub) {
    redirect("/manage/club?error=" + encodeURIComponent("Only club owners and admins can open the organizer dashboards."));
  }

  const { responses, awaiting, summary } = await loadFeedback(active.club.id);
  const maxBar = Math.max(1, ...summary.distribution);

  return (
    <>
      <PageHead
        eyebrow="Organizer dashboards"
        title="Player feedback."
        description={`Ratings and comments from players after ${active.club.name} tournaments.`}
      />
      <DashboardTabs active="feedback" />

      <div className="stat-grid mb-3">
        <StatCard
          label="Average rating"
          value={summary.average == null ? "—" : `${summary.average.toFixed(1)} / 5`}
          hint={summary.count === 0 ? "No responses yet" : `From ${summary.count} player${summary.count === 1 ? "" : "s"}`}
          icon={<Star />}
          tone="lime"
        />
        <StatCard
          label="4 and 5 star ratings"
          value={summary.positivePercent == null ? "—" : `${summary.positivePercent}%`}
          hint="Share of all responses"
          icon={<MessageSquareHeart />}
        />
        <StatCard
          label="Responses"
          value={summary.count}
          hint="One per player per tournament"
          icon={<MessageSquareHeart />}
        />
        <StatCard
          label="Completed events with no feedback"
          value={awaiting.length}
          hint={awaiting.length > 0 ? "Players can rate them from My tournaments" : "Every completed event has feedback"}
          icon={<Star />}
        />
      </div>

      <div className="detail-grid mb-3">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Responses</span>
                <h3 style={{ marginTop: 3 }}>What players said</h3>
                <p className="small muted mt-1">Newest first. Players can change their answer at any time, so the latest answer shows here.</p>
              </div>
            </div>
            {responses.length === 0 ? (
              <EmptyState icon={<MessageSquareHeart />} title="No feedback yet">
                After you complete a tournament, players see a “Leave feedback” button on their past entry in My tournaments. Their ratings and comments show here.
              </EmptyState>
            ) : (
              <div className="stack">
                {responses.map((r) => (
                  <div key={r.id} style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "14px 16px", background: "var(--surface-2)" }}>
                    <div className="row-between" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
                      <div className="row" style={{ gap: 10 }}>
                        <Avatar person={r.user} size="sm" />
                        <div>
                          <Link href={`/players/${r.user.username}`} className="link" style={{ fontWeight: 700 }}>
                            {fullName(r.user)}
                          </Link>
                          <span className="tiny muted" style={{ display: "block" }}>
                            @{r.user.username} ·{" "}
                            <Link href={`/tournaments/${r.tournament.slug}`} className="link" style={{ fontWeight: 600 }}>
                              {r.tournament.name}
                            </Link>{" "}
                            · {fmtDate(r.tournament.startDate, "short")}
                          </span>
                        </div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <Stars rating={r.rating} size={16} />
                        <span className="tiny muted" style={{ display: "block", marginTop: 2 }}>
                          {fmtDate(r.updatedAt, "short")}
                        </span>
                      </div>
                    </div>
                    {r.comment ? (
                      <p className="small" style={{ marginTop: 10, whiteSpace: "pre-wrap", lineHeight: 1.55 }}>{r.comment}</p>
                    ) : (
                      <p className="tiny muted" style={{ marginTop: 10 }}>No comment.</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Rating split</span>
            <h3 style={{ marginTop: 4 }}>Stars from 5 down to 1</h3>
            <div className="stack-sm mt-2">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = summary.distribution[star - 1];
                return (
                  <div className="row" key={star} style={{ gap: 10 }}>
                    <span className="small" style={{ width: 54, flexShrink: 0 }}>{star} star{star === 1 ? "" : "s"}</span>
                    <div className="fill-meter grow" aria-hidden="true">
                      <span style={{ width: `${Math.round((count / maxBar) * 100)}%` }} />
                    </div>
                    <strong className="small" style={{ width: 22, textAlign: "right", flexShrink: 0 }}>{count}</strong>
                  </div>
                );
              })}
            </div>
          </div>

          {awaiting.length > 0 ? (
            <div className="side-box">
              <span className="eyebrow">Awaiting feedback</span>
              <h3 style={{ marginTop: 4 }}>Completed events without responses</h3>
              <div className="mini-list mt-1">
                {awaiting.map((t) => (
                  <Link href={`/tournaments/${t.slug}`} key={t.id} className="mini-item" style={{ padding: "8px 0" }}>
                    <div className="mini-item-main">
                      <strong style={{ whiteSpace: "normal" }}>{t.name}</strong>
                      <span>Ended {fmtDate(t.startDate, "short")}</span>
                    </div>
                    <div className="mini-item-side">
                      <ArrowRight size={14} />
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <div className="side-box">
            <span className="eyebrow">How it works</span>
            <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>
              Players who entered a tournament can leave a rating from 1 to 5 stars and an optional comment once the tournament is marked completed. Their name is shown with their feedback.
            </p>
            <Link href="/manage/dashboards/marketing" className="btn btn-outline btn-sm btn-block mt-2">
              Marketing dashboard <ArrowRight size={14} />
            </Link>
          </div>
        </aside>
      </div>
    </>
  );
}
