import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Plus, Trash2, Trophy } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { label as pretty, money } from "@/lib/format";
import { requireTournamentManager } from "@/lib/manage";
import { Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { TournamentTabs } from "@/components/app/ManageNav";
import { DivisionForm } from "@/components/app/DivisionForm";
import { deleteDivisionAction, setDivisionStatusAction } from "@/app/actions/manage-tournaments";

export const metadata = { title: "Tournament divisions" };

export default async function TournamentDivisionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/tournaments/${id}/divisions`);
  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      divisions: {
        orderBy: { sortOrder: "asc" },
        include: {
          _count: {
            select: {
              registrations: { where: { status: { in: ["CONFIRMED", "PENDING_PAYMENT"] } } },
              teams: { where: { status: "ACTIVE" } },
              matches: true,
            },
          },
        },
      },
    },
  });
  if (!tournament) notFound();
  await requireTournamentManager(user, tournament.clubId);

  return (
    <>
      <PageHead
        eyebrow={`${tournament.name} · Divisions`}
        title="Divisions & formats"
        description="Each division has its own format, eligibility, fees and scoring rules. Add at least one before publishing."
        actions={
          <>
            <Link href={`/manage/tournaments/${tournament.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/tournaments/${tournament.id}/brackets`} className="btn btn-outline btn-sm">
              Brackets
            </Link>
          </>
        }
      />
      <TournamentTabs id={tournament.id} active="divisions" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      {tournament.divisions.length === 0 ? (
        <div className="alert alert-warning mb-3">
          <Trophy size={17} />
          <span>No divisions exist yet. Add one below, then publish the tournament from the Overview tab.</span>
        </div>
      ) : null}

      <div className="stack-lg">
        {tournament.divisions.map((d) => {
          const full = d._count.registrations >= d.maxTeams;
          return (
            <div className="card card-pad" key={d.id}>
              <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
                <div>
                  <div className="row-wrap" style={{ gap: 7 }}>
                    <h3 style={{ fontSize: 22 }}>{d.name}</h3>
                    <StatusBadge status={d.status} />
                    {full ? <span className="badge badge-amber">Full — waitlist on</span> : null}
                  </div>
                  <div className="small muted mt-1">
                    {pretty(d.format)} · {pretty(d.category)} · {pretty(d.gender)} · {d.teamSize === 1 ? "Singles entry" : d.teamSize === 2 ? "Doubles team" : "Team of four"}
                  </div>
                  <div className="small muted" style={{ marginTop: 3 }}>
                    Games to {d.gamesTo}, win by {d.winBy}{d.pointsCap ? `, cap ${d.pointsCap}` : ""} · {d.bestOf === 1 ? "single game" : `best of ${d.bestOf}`} · entry fee {money(d.entryFeeCents)}
                    {d.skillMin != null || d.skillMax != null ? ` · team rating ${d.skillMin ?? "–"}–${d.skillMax ?? "–"}` : ""}
                    {d.ageMin != null || d.ageMax != null ? ` · age ${d.ageMin ?? "–"}–${d.ageMax ?? "–"}` : ""}
                  </div>
                </div>
                <div className="action-row">
                  <ActionForm
                    action={setDivisionStatusAction}
                    submitLabel={d.status === "OPEN" ? "Close entries" : "Reopen entries"}
                    submitClassName="btn btn-outline btn-sm"
                    pendingText="Saving…"
                    actionsClassName=""
                  >
                    <input type="hidden" name="divisionId" value={d.id} />
                    <input type="hidden" name="status" value={d.status === "OPEN" ? "CLOSED" : "OPEN"} />
                  </ActionForm>
                </div>
              </div>

              <div className="divider" />
              <div className="rating-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
                <div className="rating-box">
                  <span>Active entries</span>
                  <strong>{d._count.registrations} / {d.maxTeams}</strong>
                </div>
                <div className="rating-box">
                  <span>Active teams</span>
                  <strong>{d._count.teams}</strong>
                </div>
                <div className="rating-box">
                  <span>Matches</span>
                  <strong>{d._count.matches}</strong>
                </div>
                <div className="rating-box">
                  <span>Base + entry</span>
                  <strong>{money(tournament.registrationFeeCents + d.entryFeeCents)}</strong>
                </div>
              </div>

              <div className="row-wrap mt-3">
                <Link href={`/manage/tournaments/${tournament.id}/registrations?division=${d.id}`} className="btn btn-outline btn-sm">
                  View entries
                </Link>
                <Link href={`/manage/tournaments/${tournament.id}/teams?division=${d.id}`} className="btn btn-outline btn-sm">
                  Teams &amp; seeds
                </Link>
                <Link href={`/manage/tournaments/${tournament.id}/brackets?division=${d.id}`} className="btn btn-outline btn-sm">
                  Draw
                </Link>
                {d._count.matches === 0 && d._count.teams === 0 ? (
                  <form action={deleteDivisionAction}>
                    <input type="hidden" name="divisionId" value={d.id} />
                    <input type="hidden" name="tournamentId" value={tournament.id} />
                    <ConfirmSubmit
                      confirmTitle={`Delete ${d.name}?`}
                      confirmMessage="The division will be permanently removed. This cannot be undone."
                      confirmLabel="Delete division"
                      className="btn btn-ghost btn-sm"
                    >
                      <Trash2 size={14} /> Delete
                    </ConfirmSubmit>
                  </form>
                ) : (
                  <span className="tiny muted">Delete is disabled once teams or matches exist.</span>
                )}
              </div>

              <details className="faq-item mt-3" style={{ background: "var(--surface-2)" }}>
                <summary style={{ fontSize: 14 }}>Edit division settings</summary>
                <div style={{ marginTop: 14 }}>
                  <DivisionForm tournamentId={tournament.id} division={d} submitLabel="Save division changes" />
                </div>
              </details>
            </div>
          );
        })}

        <div className="card card-pad-lg">
          <div className="card-head">
            <div>
              <span className="eyebrow">Add a division</span>
              <h3 style={{ marginTop: 3 }}>New division</h3>
              <p className="small muted mt-1">It opens for entries immediately. Remember to publish the tournament when you are ready.</p>
            </div>
            <span className="stat-icon">
              <Plus size={16} />
            </span>
          </div>
          <DivisionForm tournamentId={tournament.id} submitLabel="Add division" />
        </div>
      </div>
    </>
  );
}
