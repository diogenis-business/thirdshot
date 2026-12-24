"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { AppError, assertCanManageLeague, assertCanManageTournament } from "@/lib/rbac";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { parseDiscountInput, parseTierInput } from "@/lib/pricing";

function bust() {
  revalidatePath("/", "layout");
}

type EventRef = { kind: "tournament" | "league"; eventId: string };

function readEventRef(formData: FormData): EventRef | null {
  const kind = String(formData.get("kind") || "");
  const eventId = String(formData.get("eventId") || "");
  if (!eventId || (kind !== "tournament" && kind !== "league")) return null;
  return { kind, eventId };
}

async function assertEventManager(user: Awaited<ReturnType<typeof getCurrentUser>>, ref: EventRef) {
  if (!user) throw new AppError("Please sign in again.");
  if (ref.kind === "tournament") {
    const tournament = await prisma.tournament.findUnique({ where: { id: ref.eventId } });
    if (!tournament) throw new AppError("Tournament not found.");
    await assertCanManageTournament(user, tournament);
    return { regClosesAt: tournament.regClosesAt, name: tournament.name };
  }
  const league = await prisma.league.findUnique({ where: { id: ref.eventId } });
  if (!league) throw new AppError("League not found.");
  await assertCanManageLeague(user, league);
  return { regClosesAt: league.regClosesAt, name: league.name };
}

function revalidateEvent(ref: EventRef) {
  bust();
  revalidatePath(`/manage/${ref.kind === "tournament" ? "tournaments" : "leagues"}/${ref.eventId}`);
}

export async function savePriceTierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const ref = readEventRef(formData);
  if (!ref) return fail("Event not found.");
  try {
    const info = await assertEventManager(user, ref);
    const parsed = parseTierInput({
      label: String(formData.get("label") || ""),
      amount: String(formData.get("amount") || ""),
      endsAt: String(formData.get("endsAt") || ""),
      refund: String(formData.get("refund") ?? "100"),
      regClosesAt: info.regClosesAt,
    });
    if (!parsed.ok) return fail(parsed.message);
    const { label, amountCents, endsAt, refundPercent } = parsed.value;
    const where = ref.kind === "tournament" ? { tournamentId: ref.eventId } : { leagueId: ref.eventId };
    const tiers = await prisma.priceTier.findMany({ where });
    if (tiers.some((t) => t.endsAt.getTime() === endsAt.getTime())) {
      return fail("Another price tier already ends at that time. Use a different end time.");
    }
    await prisma.priceTier.create({
      data: {
        label,
        amountCents,
        endsAt,
        refundPercent,
        ...(ref.kind === "tournament" ? { tournamentId: ref.eventId } : { leagueId: ref.eventId }),
      },
    });
    revalidateEvent(ref);
    return ok(`Price tier “${label}” saved.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("savePriceTierAction", error);
    return fail("Could not save that price tier.");
  }
}

export async function deletePriceTierAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const tierId = String(formData.get("tierId") || "");
  try {
    const tier = await prisma.priceTier.findUnique({ where: { id: tierId } });
    if (!tier) return fail("Price tier not found.");
    const ref: EventRef | null = tier.tournamentId
      ? { kind: "tournament", eventId: tier.tournamentId }
      : tier.leagueId
        ? { kind: "league", eventId: tier.leagueId }
        : null;
    if (!ref) return fail("Price tier not found.");
    await assertEventManager(user, ref);
    await prisma.priceTier.delete({ where: { id: tier.id } });
    revalidateEvent(ref);
    return ok("Price tier removed.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("deletePriceTierAction", error);
    return fail("Could not remove that price tier.");
  }
}

export async function saveDiscountCodeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const ref = readEventRef(formData);
  if (!ref) return fail("Event not found.");
  try {
    await assertEventManager(user, ref);
    const parsed = parseDiscountInput({
      code: String(formData.get("code") || ""),
      kind: String(formData.get("codeKind") || "PERCENT"),
      value: String(formData.get("value") || ""),
      maxUses: String(formData.get("maxUses") || ""),
      expiresAt: String(formData.get("expiresAt") || ""),
    });
    if (!parsed.ok) return fail(parsed.message);
    const { code, kind, value, maxUses, expiresAt } = parsed.value;
    const existing =
      ref.kind === "tournament"
        ? await prisma.discountCode.findUnique({ where: { tournamentId_code: { tournamentId: ref.eventId, code } } })
        : await prisma.discountCode.findUnique({ where: { leagueId_code: { leagueId: ref.eventId, code } } });
    if (existing) return fail(`A code “${code}” already exists for this event.`);
    await prisma.discountCode.create({
      data: {
        code,
        kind,
        value,
        maxUses,
        expiresAt,
        ...(ref.kind === "tournament" ? { tournamentId: ref.eventId } : { leagueId: ref.eventId }),
      },
    });
    revalidateEvent(ref);
    return ok(`Discount code ${code} saved.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveDiscountCodeAction", error);
    return fail("Could not save that discount code.");
  }
}

export async function toggleDiscountCodeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const codeId = String(formData.get("codeId") || "");
  const active = formData.get("active") === "1";
  try {
    const code = await prisma.discountCode.findUnique({ where: { id: codeId } });
    if (!code) return fail("Discount code not found.");
    const ref: EventRef | null = code.tournamentId
      ? { kind: "tournament", eventId: code.tournamentId }
      : code.leagueId
        ? { kind: "league", eventId: code.leagueId }
        : null;
    if (!ref) return fail("Discount code not found.");
    await assertEventManager(user, ref);
    await prisma.discountCode.update({ where: { id: code.id }, data: { isActive: active } });
    revalidateEvent(ref);
    return ok(`Discount code ${code.code} is now ${active ? "on" : "off"}.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("toggleDiscountCodeAction", error);
    return fail("Could not change that discount code.");
  }
}

export async function deleteDiscountCodeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const codeId = String(formData.get("codeId") || "");
  try {
    const code = await prisma.discountCode.findUnique({ where: { id: codeId } });
    if (!code) return fail("Discount code not found.");
    const ref: EventRef | null = code.tournamentId
      ? { kind: "tournament", eventId: code.tournamentId }
      : code.leagueId
        ? { kind: "league", eventId: code.leagueId }
        : null;
    if (!ref) return fail("Discount code not found.");
    await assertEventManager(user, ref);
    await prisma.discountCode.delete({ where: { id: code.id } });
    revalidateEvent(ref);
    return ok(`Discount code ${code.code} removed.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("deleteDiscountCodeAction", error);
    return fail("Could not remove that discount code.");
  }
}
