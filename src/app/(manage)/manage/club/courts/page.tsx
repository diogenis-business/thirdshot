import { redirect } from "next/navigation";
import { MapPin, Plus } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { fmtDate } from "@/lib/format";
import { EmptyState, Flash, PageHead, StatCard, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ClubTabs } from "@/components/app/ManageNav";
import { deleteCourtAction, saveCourtAction } from "@/app/actions/manage-club";

export const metadata = { title: "Club courts" };

type CourtValues = { id: string; name: string; surface: string; indoor: boolean; status: string; notes: string | null };

function CourtFields({ clubId, court, submitLabel }: { clubId: string; court?: CourtValues; submitLabel: string }) {
  const key = court?.id || "new";
  return (
    <ActionForm action={saveCourtAction} submitLabel={submitLabel} pendingText="Saving court…" submitClassName="btn btn-primary">
      <input type="hidden" name="clubId" value={clubId} />
      {court ? <input type="hidden" name="courtId" value={court.id} /> : null}
      <div className="form-grid">
        <div className="field">
          <label className="label" htmlFor={`c-name-${key}`}>Court name or number</label>
          <input className="input" id={`c-name-${key}`} name="name" required maxLength={60} defaultValue={court?.name || ""} placeholder="e.g. Court 1 or Championship Court" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`c-surface-${key}`}>Surface</label>
          <input className="input" id={`c-surface-${key}`} name="surface" maxLength={60} defaultValue={court?.surface || "Cushioned hard court"} placeholder="Cushioned hard court" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`c-status-${key}`}>Status</label>
          <select className="select" id={`c-status-${key}`} name="status" defaultValue={court?.status || "ACTIVE"}>
            <option value="ACTIVE">Active — bookable for matches</option>
            <option value="MAINTENANCE">Maintenance — not bookable</option>
            <option value="CLOSED">Closed — not bookable</option>
          </select>
          <span className="hint">Match scheduling only accepts active courts.</span>
        </div>
        <div className="field" style={{ justifyContent: "flex-end" }}>
          <label className="check" style={{ padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 9, background: "#fff" }}>
            <input type="checkbox" name="indoor" defaultChecked={court?.indoor ?? true} />
            <span>Indoor court</span>
          </label>
        </div>
        <div className="field span-2">
          <label className="label" htmlFor={`c-notes-${key}`}>
            <span>Notes</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`c-notes-${key}`} name="notes" maxLength={300} defaultValue={court?.notes || ""} placeholder="Lighting, nets, access instructions, upcoming resurfacing…" />
        </div>
      </div>
    </ActionForm>
  );
}

export default async function ClubCourtsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/club/courts");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");
  if (!perms.canManageCourts) redirect("/manage/club?error=" + encodeURIComponent("You do not have permission to manage courts for this club."));

  const courts = await prisma.court.findMany({
    where: { clubId: active.club.id },
    orderBy: { name: "asc" },
    include: { _count: { select: { matches: true } } },
  });
  const activeCount = courts.filter((c) => c.status === "ACTIVE").length;
  const outCount = courts.length - activeCount;
  const assigned = courts.reduce((sum, c) => sum + c._count.matches, 0);

  return (
    <>
      <PageHead
        eyebrow={`${active.club.name} · Courts`}
        title="Courts & facilities"
        description="Courts listed here can be assigned to tournament and league matches. Keep closed or resurfacing courts out of the bookable list."
      />
      <ClubTabs active="courts" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stat-grid mb-3" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        <StatCard label="Active courts" value={activeCount} hint={`${outCount} closed or in maintenance`} icon={<MapPin />} tone="accent" />
        <StatCard label="Total courts" value={courts.length} hint={`${courts.filter((c) => c.indoor).length} indoor · ${courts.filter((c) => !c.indoor).length} outdoor`} icon={<MapPin />} />
        <StatCard label="Matches assigned" value={assigned} hint="Across tournaments and leagues" icon={<MapPin />} tone="lime" />
      </div>

      <div className="detail-grid">
        <div className="detail-main">
          {courts.length === 0 ? (
            <div className="card card-pad-lg">
              <EmptyState icon={<MapPin />} title="No courts yet">Add your first court with the form on the right. You can schedule matches without courts, but assigning courts makes player schedules much clearer.</EmptyState>
            </div>
          ) : (
            <div className="stack">
              {courts.map((c) => (
                <div className="card card-pad" key={c.id} style={{ opacity: c.status === "ACTIVE" ? 1 : 0.8 }}>
                  <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                    <div>
                      <div className="row-wrap" style={{ gap: 7 }}>
                        <h3 style={{ fontSize: 20 }}>{c.name}</h3>
                        <StatusBadge status={c.status} />
                        <span className="badge badge-outline">{c.indoor ? "Indoor" : "Outdoor"}</span>
                        <span className="badge badge-neutral">{c.surface}</span>
                      </div>
                      <div className="small muted mt-1">
                        {c._count.matches} match{c._count.matches === 1 ? "" : "es"} assigned · added {fmtDate(c.createdAt, "short")}
                        {c.notes ? ` · ${c.notes}` : ""}
                      </div>
                    </div>
                    {c._count.matches === 0 ? (
                      <ActionForm
                        action={deleteCourtAction}
                        submitLabel="Delete court"
                        submitClassName="btn btn-ghost btn-sm"
                        pendingText="Deleting…"
                        actionsClassName=""
                        confirmTitle={`Delete ${c.name}?`}
                        confirmMessage="This court has never been assigned to a match, so it can be removed permanently."
                        confirmLabel="Delete court"
                      >
                        <input type="hidden" name="clubId" value={active.club.id} />
                        <input type="hidden" name="courtId" value={c.id} />
                      </ActionForm>
                    ) : (
                      <span className="tiny muted">Used by matches — set to Closed or Maintenance instead of deleting.</span>
                    )}
                  </div>
                  <details className="faq-item mt-3" style={{ background: "var(--surface-2)" }}>
                    <summary style={{ fontSize: 14 }}>Edit court</summary>
                    <div style={{ marginTop: 14 }}>
                      <CourtFields clubId={active.club.id} court={c} submitLabel="Save court changes" />
                    </div>
                  </details>
                </div>
              ))}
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
                <span className="eyebrow">Add a court</span>
                <h3 style={{ marginTop: 2, fontSize: 20 }}>New court</h3>
              </div>
            </div>
            <CourtFields clubId={active.club.id} submitLabel="Add court" />
          </div>
          <div className="side-box">
            <span className="eyebrow">How courts are used</span>
            <ul className="tick-list mt-2">
              <li>Active courts appear in schedule forms for tournaments, leagues and individual matches.</li>
              <li>Each match can have one court and a start time, shown to players in My matches.</li>
              <li>Courts with match history cannot be deleted; mark them Maintenance or Closed instead.</li>
              <li>Court assignments never change scores or brackets.</li>
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
