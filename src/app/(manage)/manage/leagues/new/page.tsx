import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { PageHead } from "@/components/ui";
import { LeagueForm } from "@/components/app/LeagueForm";

export const metadata = { title: "New league" };

export default async function NewLeaguePage() {
  const user = await requireUser("/manage/leagues/new");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");
  if (!perms.canManageLeagues) {
    redirect("/manage?error=" + encodeURIComponent("You do not have permission to create leagues for this club."));
  }

  return (
    <>
      <PageHead
        eyebrow={`${active.club.name} · New league`}
        title="Create a league season."
        description="Players will not see it until you publish. Add divisions and sessions next."
        actions={
          <Link href="/manage/leagues" className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> All leagues
          </Link>
        }
      />
      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad-lg">
            <LeagueForm club={active.club} isAdmin={user.role === "PLATFORM_ADMIN"} />
          </div>
        </div>
        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">After you create it</span>
            <h3 style={{ marginTop: 4 }}>From registration to final standings</h3>
            <ul className="tick-list mt-2">
              <li>Add divisions with team size and maximum teams.</li>
              <li>Create weekly sessions (dates, start times, venue) or let schedule generation create them.</li>
              <li>Publish so captains can register and pay the team fee.</li>
              <li>Generate the round-robin schedule, assign courts, and post scores each week.</li>
              <li>Standings and player stats update automatically. Complete the season when every match is final.</li>
            </ul>
          </div>
          <div className="side-box">
            <span className="eyebrow">Good to know</span>
            <div className="alert mt-2" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
              <Info size={16} />
              <span>Round-robin scheduling pairs every team with every other team once. With an odd number of teams, one team sits out each round.</span>
            </div>
            <p className="small muted mt-2">Host club: <strong>{active.club.name}</strong> · {active.club.city}, {active.club.state}</p>
          </div>
        </aside>
      </div>
    </>
  );
}
