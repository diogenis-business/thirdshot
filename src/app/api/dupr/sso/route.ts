import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { duprConfig, duprErrorMessage } from "@/lib/dupr";
import { connectDuprAccount } from "@/lib/dupr-server";

export const runtime = "nodejs";

/**
 * Receives the tokens from the DUPR sign-in iframe (posted by the browser after DUPR sends its message).
 * The server checks the tokens with DUPR, saves the connection and subscribes the player to rating updates.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!duprConfig()) return Response.json({ error: "DUPR is not turned on for this site." }, { status: 400 });

  const body = (await request.json().catch(() => null)) as { userToken?: unknown; refreshToken?: unknown } | null;
  const userToken = typeof body?.userToken === "string" ? body.userToken.trim() : "";
  const refreshToken = typeof body?.refreshToken === "string" && body.refreshToken.trim() ? body.refreshToken.trim() : null;
  if (userToken.length < 20) {
    return Response.json({ error: "DUPR did not send a valid sign-in. Close the DUPR window and try again." }, { status: 400 });
  }

  try {
    const result = await connectDuprAccount(user.id, { userToken, refreshToken });
    revalidatePath("/profile");
    revalidatePath(`/players/${user.username}`);
    return Response.json({ ok: true, duprId: result.duprId, name: result.name });
  } catch (error) {
    console.error("DUPR sign-in failed", duprErrorMessage(error));
    return Response.json({ error: duprErrorMessage(error) }, { status: 400 });
  }
}
