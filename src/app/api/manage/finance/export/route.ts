import { getCurrentUser } from "@/lib/auth";
import { getActiveManagedClub } from "@/lib/club-context";
import { getClubPermissions } from "@/lib/rbac";
import { loadFinance } from "@/lib/dashboard-data";
import { financeCsv, parsePeriod } from "@/lib/dashboards";

export const dynamic = "force-dynamic";

const TEXT = "text/plain; charset=utf-8";

/** Download the club's entry payments and totals for one period as a CSV spreadsheet. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Please sign in to export this spreadsheet.", { status: 401, headers: { "Content-Type": TEXT } });

  const { active } = await getActiveManagedClub(user);
  if (!active) return new Response("No club workspace found.", { status: 404, headers: { "Content-Type": TEXT } });
  const perms = await getClubPermissions(user, active.club.id);
  if (!perms?.canManageClub) {
    return new Response("Only club owners and admins can export the financial spreadsheet.", { status: 403, headers: { "Content-Type": TEXT } });
  }

  const period = parsePeriod(new URL(request.url).searchParams.get("period"));
  const { rows, summary, from } = await loadFinance(active.club.id, period);

  const header = [
    `ThirdShot financial export`,
    `Club: ${active.club.name}`,
    `Period: ${period}${from ? ` (from ${from.toISOString().slice(0, 10)})` : " (all time)"}`,
    `Generated: ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`,
  ]
    .map((line) => `# ${line.replace(/[\r\n]+/g, " ")}`)
    .join("\r\n");

  const slug = active.club.slug.replace(/[^a-z0-9-]/gi, "") || "club";
  const filename = `thirdshot-finance-${slug}-${period}.csv`;
  // The leading comment lines are each a single spreadsheet cell; the table follows.
  const csv = `${header}\r\n${financeCsv(rows, summary)}`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
