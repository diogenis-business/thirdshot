import { prisma } from "@/lib/db";

/** Inter-club leagues: applications waiting for commissioner review (status APPLIED), per division. */
export async function appliedCountsByDivision(leagueId: string): Promise<Map<string, number>> {
  const rows = await prisma.leagueRegistration.groupBy({
    by: ["divisionId"],
    where: { leagueId, status: "APPLIED" },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.divisionId, row._count._all] as const));
}
