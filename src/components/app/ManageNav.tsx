import { Tabs } from "@/components/ui";
import { duprEnabled } from "@/lib/dupr";

export function TournamentTabs({ id, active }: { id: string; active: string }) {
  const base = `/manage/tournaments/${id}`;
  return (
    <Tabs
      tabs={[
        { href: base, label: "Overview", active: active === "overview" },
        { href: `${base}/divisions`, label: "Divisions", active: active === "divisions" },
        { href: `${base}/registrations`, label: "Registrations", active: active === "registrations" },
        { href: `${base}/teams`, label: "Teams", active: active === "teams" },
        { href: `${base}/schedule`, label: "Schedule", active: active === "schedule" },
        { href: `${base}/console`, label: "Match day", active: active === "console" },
        { href: `${base}/brackets`, label: "Brackets", active: active === "brackets" },
        { href: `${base}/results`, label: "Results", active: active === "results" },
        ...(duprEnabled() ? [{ href: `${base}/dupr`, label: "DUPR", active: active === "dupr" }] : []),
      ]}
    />
  );
}

export function LeagueTabs({ id, active }: { id: string; active: string }) {
  const base = `/manage/leagues/${id}`;
  return (
    <Tabs
      tabs={[
        { href: base, label: "Overview", active: active === "overview" },
        { href: `${base}/divisions`, label: "Divisions", active: active === "divisions" },
        { href: `${base}/registrations`, label: "Registrations", active: active === "registrations" },
        { href: `${base}/teams`, label: "Teams", active: active === "teams" },
        { href: `${base}/sessions`, label: "Sessions", active: active === "sessions" },
        { href: `${base}/schedule`, label: "Schedule", active: active === "schedule" },
        { href: `${base}/standings`, label: "Standings", active: active === "standings" },
        ...(duprEnabled() ? [{ href: `${base}/dupr`, label: "DUPR", active: active === "dupr" }] : []),
      ]}
    />
  );
}

export function DashboardTabs({ active }: { active: "financial" | "marketing" | "feedback" }) {
  return (
    <Tabs
      tabs={[
        { href: "/manage/dashboards", label: "Financial", active: active === "financial" },
        { href: "/manage/dashboards/marketing", label: "Marketing", active: active === "marketing" },
        { href: "/manage/dashboards/feedback", label: "Player feedback", active: active === "feedback" },
      ]}
    />
  );
}

export function ClubTabs({ active }: { active: string }) {
  return (
    <Tabs
      tabs={[
        { href: "/manage/club", label: "Overview", active: active === "overview" },
        { href: "/manage/club/events", label: "Events", active: active === "events" },
        { href: "/manage/club/members", label: "Members & staff", active: active === "members" },
        { href: "/manage/club/courts", label: "Courts", active: active === "courts" },
        { href: "/manage/club/settings", label: "Settings & plan", active: active === "settings" },
      ]}
    />
  );
}
