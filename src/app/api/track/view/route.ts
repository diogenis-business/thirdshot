import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { trackingDay, visitorKey } from "@/lib/tracking";

export const dynamic = "force-dynamic";

/**
 * Count one public view of a tournament or league page. Called by the ViewBeacon on the
 * public event pages. One view per visitor per event page per UTC day; no cookies, no raw IP.
 */
export async function POST(request: Request) {
  let body: { type?: unknown; id?: unknown };
  try {
    body = (await request.json()) as { type?: unknown; id?: unknown };
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const type = body.type === "TOURNAMENT" || body.type === "LEAGUE" ? body.type : null;
  const id = typeof body.id === "string" ? body.id : "";
  if (!type || !id) return NextResponse.json({ ok: false }, { status: 400 });

  const event =
    type === "TOURNAMENT"
      ? await prisma.tournament.findUnique({ where: { id }, select: { clubId: true, status: true } })
      : await prisma.league.findUnique({ where: { id }, select: { clubId: true, status: true } });
  if (!event || event.status === "DRAFT") return NextResponse.json({ ok: false }, { status: 404 });

  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0]?.trim() : request.headers.get("x-real-ip") || "";
  const day = trackingDay(new Date());
  try {
    await prisma.eventView.create({
      data: {
        targetType: type,
        targetId: id,
        clubId: event.clubId,
        visitorKey: visitorKey(ip, request.headers.get("user-agent"), day),
        day,
      },
    });
  } catch (error) {
    // The same visitor already counted today (unique key): that is fine, not an error.
    if ((error as { code?: string }).code !== "P2002") console.error("track view", error);
  }
  return NextResponse.json({ ok: true });
}
