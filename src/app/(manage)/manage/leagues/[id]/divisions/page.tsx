import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ListChecks, Plus, Trash2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { requireLeagueManager } from "@/lib/manage";
import { Flash, PageHead, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { ConfirmSubmit } from "@/components/client/ConfirmSubmit";
import { LeagueTabs } from "@/components/app/ManageNav";
import { deleteLeagueDivisionAction, saveLeagueDivisionAction } from "@/app/actions/manage-leagues";
import { LEAGUE_FORMATS } from "@/lib/constants";
import { LEAGUE_FINALS_OPTIONS, finalsSettingLabel } from "@/lib/league-finals";
import { CUSTOM_TIE_GAME_OPTIONS, TIE_FORMATS, tieFormatLabel } from "@/lib/team-ties";
import { ratingRangeLabel, ratingSubject } from "@/lib/ratings";
import { ratingSourceMode } from "@/lib/dupr";

export const metadata = { title: "League divisions" };

type DivisionValues = { id: string; name: string; description: string | null; teamSize: number; maxTeams: number; finalsTeams: number; bronzeMatch: boolean; tieFormat: string; tieGames: number; ratingMin: number | null; ratingMax: number | null };

function DivisionFields({ leagueId, leagueFormat, division, submitLabel }: { leagueId: string; leagueFormat: string; division?: DivisionValues; submitLabel: string }) {
  const key = division?.id || "new";
  const defaultSize = leagueFormat === "SINGLES" ? 1 : division?.teamSize ?? 2;
  // Live formats set the team size: singles is always 1, fixed-team and inter-club are 2 to 4. Older leagues can still pick 1 to 4.
  const sizeOptions = LEAGUE_FORMATS.some((f) => f.value === leagueFormat)
    ? leagueFormat === "SINGLES"
      ? [1]
      : [2, 3, 4]
    : [1, 2, 3, 4];
  const sizeLabels: Record<number, string> = { 1: "1 · Singles", 2: "2 · Doubles", 3: "3 · Triples", 4: "4 · Team of four" };
  return (
    <ActionForm action={saveLeagueDivisionAction} submitLabel={submitLabel} pendingText="Saving division…" submitClassName="btn btn-primary">
      <input type="hidden" name="leagueId" value={leagueId} />
      {division ? <input type="hidden" name="divisionId" value={division.id} /> : null}
      <div className="form-grid">
        <div className="field">
          <label className="label" htmlFor={`ld-name-${key}`}>Division name</label>
          <input className="input" id={`ld-name-${key}`} name="name" required minLength={2} maxLength={80} defaultValue={division?.name || ""} placeholder="e.g. Wednesday Open Doubles" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`ld-size-${key}`}>Team size</label>
          {sizeOptions.length === 1 ? (
            <>
              <input type="hidden" name="teamSize" value="1" />
              <input className="input" id={`ld-size-${key}`} value="1 · Singles" disabled readOnly />
            </>
          ) : (
            <select className="select" id={`ld-size-${key}`} name="teamSize" defaultValue={String(defaultSize)}>
              {sizeOptions.map((size) => (
                <option key={size} value={size}>{sizeLabels[size]}</option>
              ))}
            </select>
          )}
          <span className="hint">{leagueFormat === "SINGLES" ? "A singles league uses 1-player teams." : leagueFormat === "FIXED_DOUBLES" ? "Fixed-team leagues use 2 to 4 players per team." : leagueFormat === "INTER_CLUB" ? "Inter-club leagues use 2 to 4 players per team. Substitutes do not count toward team size." : "All players on a roster count toward the team size before scheduling."}</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`ld-finals-${key}`}>Finals after the round robin</label>
          <select className="select" id={`ld-finals-${key}`} name="finalsTeams" defaultValue={String(division?.finalsTeams ?? 0)}>
            {LEAGUE_FINALS_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <span className="hint">Seeds come from the final round-robin table. Playoff matches are created from the schedule page once every round-robin match has a final score.</span>
        </div>
        <label className="check span-2">
          <input type="checkbox" name="bronzeMatch" defaultChecked={division?.bronzeMatch ?? false} />
          <span>
            <strong>Play a bronze match.</strong> For top 4 finals only: the two semifinal losers meet in a bronze match. Ignored for other finals settings.
          </span>
        </label>
        <div className="field">
          <label className="label" htmlFor={`ld-max-${key}`}>Max teams</label>
          <input className="input" id={`ld-max-${key}`} name="maxTeams" type="number" required min={2} max={64} step={1} defaultValue={division?.maxTeams ?? 12} />
          <span className="hint">Entries over this limit join the waitlist.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`ld-tieformat-${key}`}>Match format</label>
          <select className="select" id={`ld-tieformat-${key}`} name="tieFormat" defaultValue={division?.tieFormat ?? "STANDARD"}>
            {TIE_FORMATS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <span className="hint">Standard: one match is a single game or best-of series. Custom team tie: several doubles games per team match. MiLP v4: 4-player teams (two men, two women) play women&apos;s doubles, men&apos;s doubles, two mixed doubles games, then a DreamBreaker at 2–2.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`ld-tiegames-${key}`}>Games per tie (custom team tie)</label>
          <select className="select" id={`ld-tiegames-${key}`} name="tieGames" defaultValue={String(division?.tieGames || 3)}>
            {CUSTOM_TIE_GAME_OPTIONS.map((n) => (
              <option key={n} value={n}>{n} game{n === 1 ? "" : "s"}</option>
            ))}
          </select>
          <span className="hint">Used only for custom team ties. Each game is a doubles game between two players from each team. Custom ties use an odd number of games so one team wins more games.</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`ld-rmin-${key}`}>
            <span>Minimum rating</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`ld-rmin-${key}`} name="ratingMin" type="number" min="1.5" max="8" step="0.01" defaultValue={division?.ratingMin ?? ""} placeholder="e.g. 3.25" />
        </div>
        <div className="field">
          <label className="label" htmlFor={`ld-rmax-${key}`}>
            <span>Maximum rating</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`ld-rmax-${key}`} name="ratingMax" type="number" min="1.5" max="8" step="0.01" defaultValue={division?.ratingMax ?? ""} placeholder="e.g. 4.00" />
        </div>
        <div className="field span-2">
          <span className="hint">
            {ratingSourceMode() === "dupr"
              ? "Rating range: checks the average of the full roster's official DUPR ratings from connected DUPR accounts (the player's own rating for singles). Fixed-team leagues use the doubles rating; singles leagues use the singles rating. Leave both blank for an open division. A change is blocked when a full team falls outside the new range."
              : ratingSourceMode() === "demo"
                ? "Rating range: checks the average of the roster's demo club ratings (the player's own rating for singles). The demo site uses demo club ratings, because it does not call DUPR. Fixed-team leagues use the doubles rating; singles leagues use the singles rating. Leave both blank for an open division. A change is blocked when a full team falls outside the new range."
                : "Rating range: DUPR is off, so official DUPR ratings are hidden and a change with a range is blocked until DUPR is turned on. Leave both blank for an open division."}
          </span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`ld-desc-${key}`}>
            <span>Description</span>
            <span className="opt">Optional</span>
          </label>
          <input className="input" id={`ld-desc-${key}`} name="description" maxLength={400} defaultValue={division?.description || ""} placeholder="Skill guidance, night of play, notes for captains" />
        </div>
      </div>
    </ActionForm>
  );
}

export default async function LeagueDivisionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/manage/leagues/${id}/divisions`);
  const league = await prisma.league.findUnique({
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
  if (!league) notFound();
  await requireLeagueManager(user, league.clubId);

  return (
    <>
      <PageHead
        eyebrow={`${league.name} · Divisions`}
        title="League divisions"
        description="Group teams by level or night. Add at least one division before publishing."
        actions={
          <>
            <Link href={`/manage/leagues/${league.id}`} className="btn btn-outline btn-sm">
              <ArrowLeft size={14} /> Overview
            </Link>
            <Link href={`/manage/leagues/${league.id}/standings`} className="btn btn-outline btn-sm">
              Standings
            </Link>
          </>
        }
      />
      <LeagueTabs id={league.id} active="divisions" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      {league.divisions.length === 0 ? (
        <div className="alert alert-warning mb-3">
          <ListChecks size={17} />
          <span>No divisions exist yet. Add one below, then publish the league from the Overview tab.</span>
        </div>
      ) : null}

      <div className="stack-lg">
        {league.divisions.map((d) => (
          <div className="card card-pad" key={d.id}>
            <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
              <div>
                <h3 style={{ fontSize: 22 }}>{d.name}</h3>
                <div className="small muted mt-1">
                  {d.teamSize === 1 ? "Singles" : `${d.teamSize}-player teams`} · max {d.maxTeams} teams · {d.ratingMin != null || d.ratingMax != null ? `${ratingRangeLabel(d.ratingMin, d.ratingMax, ratingSubject(d.teamSize))} · ` : ""}{d.tieFormat !== "STANDARD" ? `${tieFormatLabel(d)} · ` : ""}{finalsSettingLabel(d.finalsTeams, d.bronzeMatch)}{d.description ? ` · ${d.description}` : ""}
                </div>
              </div>
              <div className="row-wrap">
                <Link href={`/manage/leagues/${league.id}/teams?division=${d.id}`} className="btn btn-outline btn-sm">
                  Teams
                </Link>
                <Link href={`/manage/leagues/${league.id}/schedule?division=${d.id}`} className="btn btn-outline btn-sm">
                  Schedule
                </Link>
              </div>
            </div>
            <div className="divider" />
            <div className="rating-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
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
            </div>
            <div className="row-wrap mt-3">
              <Link href={`/manage/leagues/${league.id}/registrations?division=${d.id}`} className="btn btn-outline btn-sm">
                View entries
              </Link>
              {d._count.teams === 0 && d._count.matches === 0 ? (
                <form action={deleteLeagueDivisionAction}>
                  <input type="hidden" name="divisionId" value={d.id} />
                  <input type="hidden" name="leagueId" value={league.id} />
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
                <DivisionFields leagueId={league.id} leagueFormat={league.format} division={d} submitLabel="Save division changes" />
              </div>
            </details>
          </div>
        ))}

        <div className="card card-pad-lg">
          <div className="card-head">
            <div>
              <span className="eyebrow">Add a division</span>
              <h3 style={{ marginTop: 3 }}>New division</h3>
              <p className="small muted mt-1">It opens for entries immediately.</p>
            </div>
            <span className="stat-icon">
              <Plus size={16} />
            </span>
          </div>
          <DivisionFields leagueId={league.id} leagueFormat={league.format} submitLabel="Add division" />
        </div>
      </div>
    </>
  );
}
