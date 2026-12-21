import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { fullName } from "@/lib/format";
import { PageHead } from "@/components/ui";
import { TournamentForm } from "@/components/app/TournamentForm";

export const metadata = { title: "New tournament" };

export default async function NewTournamentPage() {
  const user = await requireUser("/manage/tournaments/new");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");
  if (!perms.canManageTournaments) {
    redirect("/manage?error=" + encodeURIComponent("You do not have permission to create tournaments for this club."));
  }

  const staff = await prisma.clubMembership.findMany({
    where: { clubId: active.club.id, status: "ACTIVE", role: { in: ["OWNER", "ADMIN", "STAFF"] } },
    include: { user: { select: { id: true, firstName: true, lastName: true, role: true } } },
    orderBy: { joinedAt: "asc" },
  });
  const directors = staff.map((m) => ({
    id: m.userId,
    label: `${fullName(m.user)} · ${m.role.toLowerCase()}${m.title ? ` (${m.title})` : ""}${m.userId === user.id ? " — you" : ""}`,
  }));

  return (
    <>
      <PageHead
        eyebrow={`${active.club.name} · New tournament`}
        title="Create a tournament."
        description="Players will not see it until you publish. You can save details now and add divisions next."
        actions={
          <Link href="/manage/tournaments" className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> All tournaments
          </Link>
        }
      />
      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad-lg">
            <TournamentForm club={active.club} directors={directors} isAdmin={user.role === "PLATFORM_ADMIN"} />
          </div>
        </div>
        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">After you create it</span>
            <h3 style={{ marginTop: 4 }}>From draft to final</h3>
            <ul className="tick-list mt-2">
              <li>Add one or more divisions with format, team size, fees and scoring rules.</li>
              <li>Publish the tournament so players can register and pay online.</li>
              <li>Generate the draw, then set court times and enter scores.</li>
              <li>Mark it completed to publish final standings and notify players.</li>
            </ul>
          </div>
          <div className="side-box">
            <span className="eyebrow">Good to know</span>
            <div className="alert mt-2" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
              <Info size={16} />
              <span>
                The base registration fee applies to every entry. Each division can also have its own entry fee. Both are shown to players before they pay.
              </span>
            </div>
            <p className="small muted mt-2">Host club: <strong>{active.club.name}</strong> · {active.club.city}, {active.club.state}</p>
          </div>
        </aside>
      </div>
    </>
  );
}
