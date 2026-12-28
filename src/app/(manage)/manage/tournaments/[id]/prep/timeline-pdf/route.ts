import { getCurrentUser } from "@/lib/auth";
import { getClubPermissions } from "@/lib/rbac";
import { loadPrepDaySetup } from "@/lib/prep-data";
import { renderPrepTimelinePdf } from "@/lib/prep-timeline-pdf";

export const runtime = "nodejs";

function textResponse(message: string, status: number) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

/** Query text for a Request: repeated keys (courts) stay a list. */
function requestParams(request: Request): Record<string, string | string[]> {
  const url = new URL(request.url);
  const sp: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const values = url.searchParams.getAll(key);
    sp[key] = values.length > 1 ? values : (values[0] ?? "");
  }
  return sp;
}

/** Download the Prep Wizard timeline PDF for one day, with the simulator choices from the link. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return textResponse("Please sign in to export the timeline.", 401);

  const setup = await loadPrepDaySetup(id, requestParams(request));
  if (!setup) return textResponse("Tournament not found.", 404);
  const perms = await getClubPermissions(user, setup.data.tournament.clubId);
  if (!perms?.canManageTournaments) {
    return textResponse("You do not have permission to manage tournaments for that club.", 403);
  }

  const registered: Record<string, number> = {};
  for (const d of setup.data.divisions) registered[d.id] = d.teams.length;

  const pdf = await renderPrepTimelinePdf({
    tournamentName: setup.data.tournament.name,
    clubName: setup.data.tournament.clubName,
    day: setup.day,
    sim: setup.sim,
    registered,
  });
  const clean = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "");
  const filename = `thirdshot-prep-timeline-${clean(setup.data.tournament.slug)}-${clean(setup.day)}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
