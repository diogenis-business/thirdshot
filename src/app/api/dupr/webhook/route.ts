import { applyDuprRatingWebhook } from "@/lib/dupr-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * DUPR webhook for RATING and RATING_SEED events.
 * DUPR also calls this URL during webhook registration; that handshake only needs a 200 OK.
 * The handler answers 200 quickly and updates the player's rating when the body is a rating event.
 */
export async function GET() {
  return Response.json({ ok: true });
}

export async function POST(request: Request) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // The registration handshake may not send JSON. It still gets a 200.
  }
  try {
    await applyDuprRatingWebhook(body);
  } catch (error) {
    console.error("DUPR webhook handling failed", error);
  }
  return Response.json({ ok: true });
}
