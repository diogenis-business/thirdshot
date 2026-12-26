"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { ACTIVE_CLUB_COOKIE } from "@/lib/club-context";
import { CLUB_PLANS, PLAN_ORDER, type PlanKey } from "@/lib/constants";
import { parseDateTime, slugify } from "@/lib/format";
import { createPendingPayment } from "@/lib/payments";
import { AppError, assertClubArea, getManagedClubs } from "@/lib/rbac";
import { geocodeAddress } from "@/lib/geocode";
import { AVATAR_NOT_CONFIGURED_MESSAGE, clubPhotoUploadsAvailable, deleteClubPhoto, saveClubPhoto } from "@/lib/storage";
import { fail, ok, zodErrors, type ActionState } from "@/lib/action-state";

function isRedirectError(error: unknown) {
  const digest = (error as { digest?: string } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

async function uniqueClubSlug(name: string) {
  const base = slugify(name);
  let slug = base;
  let n = 1;
  while (await prisma.club.findUnique({ where: { slug }, select: { id: true } })) {
    n += 1;
    slug = `${base}-${n}`;
  }
  return slug;
}

async function uniqueEventSlug(title: string, ignoreId?: string) {
  const base = slugify(title);
  let slug = base;
  let n = 1;
  while (true) {
    const found = await prisma.clubEvent.findUnique({ where: { slug }, select: { id: true } });
    if (!found || found.id === ignoreId) return slug;
    n += 1;
    slug = `${base}-${n}`;
  }
}

const clubSchema = z.object({
  name: z.string().trim().min(3, "Club name must be at least 3 characters").max(80),
  description: z.string().trim().min(10, "Add a short description (at least 10 characters)").max(400),
  about: z.string().trim().max(3000).optional(),
  email: z.email("Enter a valid club email"),
  phone: z.string().trim().max(30).optional(),
  website: z.string().trim().max(160).optional(),
  address: z.string().trim().min(4, "Street address is required").max(160),
  city: z.string().trim().min(2, "City is required").max(60),
  state: z.string().trim().min(2, "State is required").max(30),
  zip: z.string().trim().min(3, "ZIP or postal code is required").max(12),
  hours: z.string().trim().max(600).optional(),
  parkingInfo: z.string().trim().max(600).optional(),
  directionsInfo: z.string().trim().max(1000).optional(),
  foundedYear: z.string().optional(),
});

export async function createClubAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const parsed = clubSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const d = parsed.data;
  let foundedYear: number | null = null;
  if (d.foundedYear && /^\d{4}$/.test(d.foundedYear)) {
    const y = Number(d.foundedYear);
    if (y >= 1900 && y <= new Date().getFullYear()) foundedYear = y;
  }
  const website = d.website ? (/^https?:\/\//i.test(d.website) ? d.website : `https://${d.website}`) : null;

  let newSlug = "";
  try {
    newSlug = await uniqueClubSlug(d.name);
    // Map coordinates for the "near me" search. If the lookup fails, the club is still created.
    const coords = await geocodeAddress({ address: d.address, city: d.city, state: d.state.toUpperCase(), zip: d.zip });
    const club = await prisma.club.create({
      data: {
        slug: newSlug,
        name: d.name,
        description: d.description,
        about: d.about || null,
        email: d.email.toLowerCase(),
        phone: d.phone || null,
        website,
        address: d.address,
        city: d.city,
        state: d.state.toUpperCase(),
        zip: d.zip,
        hours: d.hours || null,
        parkingInfo: d.parkingInfo || null,
        directionsInfo: d.directionsInfo || null,
        latitude: coords?.lat ?? null,
        longitude: coords?.lng ?? null,
        foundedYear,
        isPublished: true,
        ownerId: user.id,
        memberships: { create: { userId: user.id, role: "OWNER", status: "ACTIVE", title: "Club owner" } },
        subscriptions: { create: { plan: "STARTER", status: "ACTIVE", billingInterval: "MONTHLY", amountCents: 0 } },
      },
    });
    const store = await cookies();
    store.set(ACTIVE_CLUB_COOKIE, club.slug, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
    await prisma.notification.create({
      data: {
        userId: user.id,
        type: "CLUB",
        title: `${club.name} is live`,
        body: "Your club workspace is ready. Add courts, invite members, and create your first tournament or league.",
        link: "/manage/club",
      },
    });
    revalidatePath("/clubs");
    revalidatePath("/manage", "layout");
  } catch (error) {
    console.error("createClubAction", error);
    return fail("We could not create the club. Please try again.");
  }
  redirect("/manage/club?notice=" + encodeURIComponent("Club created. You are the owner — add courts and staff next."));
}

export async function setActiveClubAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const slug = String(formData.get("slug") || "");
  const managed = await getManagedClubs(user);
  const match = managed.find((m) => m.club.slug === slug || m.club.id === slug);
  if (!match) redirect("/manage?error=" + encodeURIComponent("You do not have access to that club."));
  const store = await cookies();
  store.set(ACTIVE_CLUB_COOKIE, match.club.slug, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  const next = String(formData.get("next") || "/manage/club");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/manage/club");
}

export async function updateClubAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  try {
    await assertClubArea(user, clubId, "club");
    const parsed = clubSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return zodErrors(parsed.error);
    const d = parsed.data;
    let foundedYear: number | null = null;
    if (d.foundedYear && /^\d{4}$/.test(d.foundedYear)) {
      const y = Number(d.foundedYear);
      if (y >= 1900 && y <= new Date().getFullYear()) foundedYear = y;
    }
    const website = d.website ? (/^https?:\/\//i.test(d.website) ? d.website : `https://${d.website}`) : null;
    // Refresh the map coordinates. If the lookup fails, the old coordinates stay.
    const coords = await geocodeAddress({ address: d.address, city: d.city, state: d.state.toUpperCase(), zip: d.zip });
    const club = await prisma.club.update({
      where: { id: clubId },
      data: {
        name: d.name,
        description: d.description,
        about: d.about || null,
        email: d.email.toLowerCase(),
        phone: d.phone || null,
        website,
        address: d.address,
        city: d.city,
        state: d.state.toUpperCase(),
        zip: d.zip,
        hours: d.hours || null,
        parkingInfo: d.parkingInfo || null,
        directionsInfo: d.directionsInfo || null,
        ...(coords ? { latitude: coords.lat, longitude: coords.lng } : {}),
        foundedYear,
      },
    });
    revalidatePath("/manage/club");
    revalidatePath("/manage/club/settings");
    revalidatePath("/clubs");
    revalidatePath(`/clubs/${club.slug}`);
    return ok("Club profile saved.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("updateClubAction", error);
    return fail("Could not save the club profile.");
  }
}

/* ------------------------------ Club photos ------------------------------ */

const CLUB_PHOTO_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const CLUB_PHOTO_LIMIT = 8;

export async function uploadClubPhotoAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  try {
    await assertClubArea(user, clubId, "club");
    if (!clubPhotoUploadsAvailable()) return fail(AVATAR_NOT_CONFIGURED_MESSAGE);
    const file = formData.get("photo");
    if (!(file instanceof File) || file.size === 0) return fail("Choose an image file to upload.");
    const ext = CLUB_PHOTO_TYPES[file.type];
    if (!ext) return fail("Use a JPG, PNG or WebP image.");
    if (file.size > 4 * 1024 * 1024) return fail("That image is larger than 4 MB. Choose a smaller file.");
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true, slug: true, photos: true } });
    if (!club) return fail("Club not found.");
    if (club.photos.length >= CLUB_PHOTO_LIMIT) return fail(`A club can have up to ${CLUB_PHOTO_LIMIT} photos. Remove one before you add another.`);
    const url = await saveClubPhoto({
      clubId,
      ext,
      contentType: file.type,
      data: Buffer.from(await file.arrayBuffer()),
    });
    await prisma.club.update({ where: { id: clubId }, data: { photos: { push: url } } });
    revalidatePath("/manage/club/settings");
    revalidatePath(`/clubs/${club.slug}`);
    revalidatePath("/clubs");
    return ok("Club photo added.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("uploadClubPhotoAction", error);
    return fail("Could not upload that photo. Please try again.");
  }
}

export async function removeClubPhotoAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  const url = String(formData.get("url") || "");
  try {
    await assertClubArea(user, clubId, "club");
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true, slug: true, photos: true } });
    if (!club) return fail("Club not found.");
    if (!club.photos.includes(url)) return fail("That photo is not in this club's gallery.");
    await prisma.club.update({ where: { id: clubId }, data: { photos: club.photos.filter((p) => p !== url) } });
    await deleteClubPhoto(url);
    revalidatePath("/manage/club/settings");
    revalidatePath(`/clubs/${club.slug}`);
    revalidatePath("/clubs");
    return ok("Club photo removed.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("removeClubPhotoAction", error);
    return fail("Could not remove that photo. Please try again.");
  }
}

export async function changePlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  const plan = String(formData.get("plan") || "");
  const interval = formData.get("billingInterval") === "YEARLY" ? "YEARLY" : "MONTHLY";
  if (!PLAN_ORDER.includes(plan as PlanKey)) return fail("Choose a valid plan.");
  let target = "/manage/club/settings";
  try {
    const club = await prisma.club.findUnique({ where: { id: clubId } });
    if (!club) return fail("Club not found.");
    const perms = await assertClubArea(user, clubId, "club");
    const config = CLUB_PLANS[plan as PlanKey];
    const priceCents = interval === "YEARLY" ? config.yearlyCents : config.priceCents;
    const existing = await prisma.subscription.findFirst({ where: { clubId }, orderBy: { createdAt: "desc" } });

    if (priceCents === 0) {
      if (existing) {
        await prisma.subscription.update({
          where: { id: existing.id },
          data: { plan, billingInterval: interval, amountCents: 0, status: "ACTIVE", currentPeriodEnd: null },
        });
      } else {
        await prisma.subscription.create({ data: { clubId, plan, billingInterval: interval, amountCents: 0, status: "ACTIVE" } });
      }
      if (perms.membershipId) {
        await prisma.notification.create({
          data: { userId: user.id, type: "BILLING", title: `${config.name} selected`, body: `${club.name} is now on the ${config.name} plan.`, link: "/manage/club/settings" },
        });
      }
      revalidatePath("/manage/club/settings");
      revalidatePath("/manage", "layout");
      target = "/manage/club/settings?notice=" + encodeURIComponent(`Plan updated to ${config.name}.`);
    } else {
      // Keep the subscription record on its current paid plan until checkout completes.
      const sub =
        existing && existing.status !== "CANCELLED"
          ? existing
          : await prisma.subscription.create({ data: { clubId, plan: "STARTER", billingInterval: interval, amountCents: 0, status: "ACTIVE" } });
      const payment = await createPendingPayment({
        userId: user.id,
        purpose: "SUBSCRIPTION",
        description: `${club.name} · ${config.name} (${interval === "YEARLY" ? "yearly" : "monthly"})`,
        amountCents: priceCents,
        subscriptionId: sub.id,
        metadata: JSON.stringify({ plan, billingInterval: interval, clubId }),
      });
      target = `/checkout/${payment.id}`;
    }
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("changePlanAction", error);
    return fail("Could not change the plan right now.");
  }
  redirect(target);
}

/* -------------------------------- Waivers -------------------------------- */

export async function saveWaiverAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  const title = String(formData.get("title") || "").trim().slice(0, 120);
  const body = String(formData.get("body") || "").trim().slice(0, 20000);
  const isActive = formData.get("isActive") === "on";
  if (title.length < 3) return fail("Give the waiver a title of at least 3 characters.");
  if (isActive && body.length < 20) return fail("Add the waiver text (at least 20 characters) before turning it on.");
  try {
    await assertClubArea(user, clubId, "club");
    let waiver = await prisma.waiver.findUnique({ where: { clubId }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
    if (!waiver) {
      waiver = await prisma.waiver.create({ data: { clubId, isActive: false, currentVersion: 0 }, include: { versions: true } });
    }
    const latest = waiver.versions[0];
    let version = waiver.currentVersion;
    const changed = !latest || latest.title !== title || latest.body !== body;
    if (changed && body.length >= 20) {
      const nextVersion = (latest?.version ?? 0) + 1;
      await prisma.$transaction([
        prisma.waiverVersion.create({ data: { waiverId: waiver.id, version: nextVersion, title, body } }),
        prisma.waiver.update({ where: { id: waiver.id }, data: { isActive, currentVersion: nextVersion } }),
      ]);
      version = nextVersion;
    } else {
      await prisma.waiver.update({ where: { id: waiver.id }, data: { isActive } });
    }
    revalidatePath("/manage/club/settings");
    revalidatePath("/", "layout");
    if (changed && version > 0) return ok(`Waiver saved. Players now sign version ${version}.`);
    return ok(isActive ? "Waiver settings saved. The text is unchanged." : "Waiver saved. It is off, so players are not asked to sign it.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveWaiverAction", error);
    return fail("Could not save the waiver.");
  }
}

/* ----------------------------- Members & staff ---------------------------- */

export async function saveMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  const query = String(formData.get("member") || "").trim().toLowerCase().replace(/^@/, "");
  const role = ["ADMIN", "STAFF", "MEMBER"].includes(String(formData.get("role"))) ? String(formData.get("role")) : null;
  const title = String(formData.get("title") || "").trim().slice(0, 60) || null;
  const status = formData.get("status") === "INACTIVE" ? "INACTIVE" : "ACTIVE";
  if (!query) return fail("Enter the player's username or email.");
  if (!role) return fail("Choose a role for the member.");
  try {
    await assertClubArea(user, clubId, "members");
    const club = await prisma.club.findUnique({ where: { id: clubId } });
    if (!club) return fail("Club not found.");
    const target = await prisma.user.findFirst({
      where: { OR: [{ username: query }, { email: query }] },
      select: { id: true, firstName: true, lastName: true, username: true },
    });
    if (!target) return fail("No ThirdShot account matches that username or email. Ask them to create a free account first.");
    if (target.id === club.ownerId) return fail("That player is the club owner.");
    const existing = await prisma.clubMembership.findUnique({ where: { clubId_userId: { clubId, userId: target.id } } });
    const flags = {
      canManageCourts: formData.get("canManageCourts") === "on",
      canManageMembers: formData.get("canManageMembers") === "on",
      canManageEvents: formData.get("canManageEvents") === "on",
      canManageTournaments: formData.get("canManageTournaments") === "on",
      canManageLeagues: formData.get("canManageLeagues") === "on",
    };
    await prisma.clubMembership.upsert({
      where: { clubId_userId: { clubId, userId: target.id } },
      update: { role, title, status, ...flags },
      create: { clubId, userId: target.id, role, title, status, ...flags },
    });
    await prisma.notification.create({
      data: {
        userId: target.id,
        type: "CLUB",
        title: existing ? "Club role updated" : `You were added to ${club.name}`,
        body: existing ? `Your role at ${club.name} is now ${role.toLowerCase()}.` : `You are now a ${role.toLowerCase()} at ${club.name}.`,
        link: `/clubs/${club.slug}`,
      },
    });
    revalidatePath("/manage/club/members");
    revalidatePath("/manage/club/staff");
    revalidatePath("/manage", "layout");
    return ok(existing ? "Member updated." : `${target.firstName} ${target.lastName} added to the club.`);
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveMemberAction", error);
    return fail("Could not save that member.");
  }
}

export async function updateMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const membershipId = String(formData.get("membershipId") || "");
  const role = ["ADMIN", "STAFF", "MEMBER"].includes(String(formData.get("role"))) ? String(formData.get("role")) : "MEMBER";
  const status = ["ACTIVE", "INACTIVE"].includes(String(formData.get("status"))) ? String(formData.get("status")) : "ACTIVE";
  const title = String(formData.get("title") || "").trim().slice(0, 60) || null;
  try {
    const membership = await prisma.clubMembership.findUnique({ where: { id: membershipId }, include: { club: true } });
    if (!membership) return fail("Membership not found.");
    await assertClubArea(user, membership.clubId, "members");
    if (membership.role === "OWNER" || membership.userId === membership.club.ownerId) {
      return fail("The club owner's membership cannot be changed here.");
    }
    await prisma.clubMembership.update({
      where: { id: membershipId },
      data: {
        role, status, title,
        canManageCourts: formData.get("canManageCourts") === "on",
        canManageMembers: formData.get("canManageMembers") === "on",
        canManageEvents: formData.get("canManageEvents") === "on",
        canManageTournaments: formData.get("canManageTournaments") === "on",
        canManageLeagues: formData.get("canManageLeagues") === "on",
      },
    });
    revalidatePath("/manage/club/members");
    revalidatePath("/manage/club/staff");
    revalidatePath("/manage", "layout");
    return ok("Member access saved.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("updateMemberAction", error);
    return fail("Could not update that member.");
  }
}

export async function removeMemberAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const membershipId = String(formData.get("membershipId") || "");
  const membership = await prisma.clubMembership.findUnique({ where: { id: membershipId }, include: { club: true } });
  if (!membership) redirect("/manage/club/members?error=Member%20not%20found.");
  try {
    await assertClubArea(user, membership.clubId, "members");
    if (membership.role === "OWNER" || membership.userId === membership.club.ownerId) {
      redirect("/manage/club/members?error=" + encodeURIComponent("The club owner cannot be removed."));
    }
    await prisma.clubMembership.delete({ where: { id: membershipId } });
    await prisma.notification.create({
      data: { userId: membership.userId, type: "CLUB", title: "Club membership removed", body: `You were removed from ${membership.club.name}.`, link: "/dashboard" },
    });
    if (membership.userId === user.id) {
      const remaining = await getManagedClubs(user);
      if (remaining.length === 0) {
        const store = await cookies();
        store.delete(ACTIVE_CLUB_COOKIE);
        revalidatePath("/manage", "layout");
        redirect("/dashboard?notice=" + encodeURIComponent("You left the club workspace."));
      }
    }
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect("/manage/club/members?error=" + encodeURIComponent(error.message));
    console.error("removeMemberAction", error);
    redirect("/manage/club/members?error=" + encodeURIComponent("Could not remove that member."));
  }
  revalidatePath("/manage/club/members");
  revalidatePath("/manage", "layout");
  redirect("/manage/club/members?notice=" + encodeURIComponent("Member removed from the club."));
}

/* -------------------------------- Courts --------------------------------- */

export async function saveCourtAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  const courtId = String(formData.get("courtId") || "");
  const name = String(formData.get("name") || "").trim().slice(0, 60);
  const surface = String(formData.get("surface") || "").trim().slice(0, 60) || "Cushioned hard court";
  const status = ["ACTIVE", "MAINTENANCE", "CLOSED"].includes(String(formData.get("status"))) ? String(formData.get("status")) : "ACTIVE";
  const notes = String(formData.get("notes") || "").trim().slice(0, 300) || null;
  const indoor = formData.get("indoor") === "on";
  if (!name) return fail("Give the court a name or number.");
  try {
    await assertClubArea(user, clubId, "courts");
    if (courtId) {
      const existing = await prisma.court.findUnique({ where: { id: courtId } });
      if (!existing || existing.clubId !== clubId) return fail("Court not found for this club.");
      await prisma.court.update({ where: { id: courtId }, data: { name, surface, status, notes, indoor } });
    } else {
      await prisma.court.create({ data: { clubId, name, surface, status, notes, indoor } });
    }
    revalidatePath("/manage/club/courts");
    revalidatePath("/courts");
    return ok(courtId ? "Court updated." : "Court added.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveCourtAction", error);
    return fail("Could not save the court.");
  }
}

export async function deleteCourtAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  const courtId = String(formData.get("courtId") || "");
  try {
    await assertClubArea(user, clubId, "courts");
    const court = await prisma.court.findUnique({ where: { id: courtId }, include: { _count: { select: { matches: true } } } });
    if (!court || court.clubId !== clubId) return fail("Court not found for this club.");
    if (court._count.matches > 0) {
      return fail("This court is linked to matches. Set its status to Closed or Maintenance instead of deleting it.");
    }
    await prisma.court.delete({ where: { id: courtId } });
    revalidatePath("/manage/club/courts");
    return ok("Court deleted.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("deleteCourtAction", error);
    return fail("Could not delete the court.");
  }
}

/* ------------------------------ Club events ------------------------------ */

export async function saveClubEventAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const clubId = String(formData.get("clubId") || "");
  const eventId = String(formData.get("eventId") || "");
  const title = String(formData.get("title") || "").trim().slice(0, 100);
  const description = String(formData.get("description") || "").trim().slice(0, 3000);
  const type = ["OPEN_PLAY", "SOCIAL", "CLINIC", "FUNDRAISER", "OTHER"].includes(String(formData.get("type"))) ? String(formData.get("type")) : "OPEN_PLAY";
  const startsAt = parseDateTime(String(formData.get("startsAt") || ""));
  const endsAt = parseDateTime(String(formData.get("endsAt") || ""));
  const venue = String(formData.get("venue") || "").trim().slice(0, 120) || null;
  const feeRaw = Number(formData.get("fee") || 0);
  const feeCents = Number.isFinite(feeRaw) && feeRaw >= 0 ? Math.round(feeRaw * 100) : 0;
  const capRaw = Number(formData.get("capacity") || 0);
  const capacity = Number.isFinite(capRaw) && capRaw > 0 ? Math.round(capRaw) : null;
  const registrationOpen = formData.get("registrationOpen") === "on";
  const published = formData.get("published") === "on";
  const waiverRequired = formData.get("waiverRequired") === "on";
  if (title.length < 3) return fail("Event title must be at least 3 characters.");
  if (description.length < 10) return fail("Add a description of at least 10 characters.");
  if (!startsAt || !endsAt) return fail("Enter both a start and end date/time.");
  if (endsAt <= startsAt) return fail("The event must end after it starts.");

  try {
    await assertClubArea(user, clubId, "events");
    if (eventId) {
      const existing = await prisma.clubEvent.findUnique({ where: { id: eventId } });
      if (!existing || existing.clubId !== clubId) return fail("Event not found for this club.");
      await prisma.clubEvent.update({
        where: { id: eventId },
        data: { title, description, type, startsAt, endsAt, venue, feeCents, capacity, registrationOpen, published, waiverRequired },
      });
      revalidatePath("/events");
      revalidatePath(`/events/${eventId}`);
      revalidatePath("/manage/club/events");
      return ok("Event saved.");
    }
    const slug = await uniqueEventSlug(title);
    await prisma.clubEvent.create({
      data: { clubId, slug, title, description, type, startsAt, endsAt, venue, feeCents, capacity, registrationOpen, published, waiverRequired },
    });
    revalidatePath("/events");
    revalidatePath("/manage/club/events");
    revalidatePath("/clubs");
    return ok("Event created and listed on the club calendar.");
  } catch (error) {
    if (error instanceof AppError) return fail(error.message);
    console.error("saveClubEventAction", error);
    return fail("Could not save the event.");
  }
}

export async function deleteClubEventAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const eventId = String(formData.get("eventId") || "");
  try {
    const event = await prisma.clubEvent.findUnique({ where: { id: eventId }, include: { _count: { select: { registrations: true } } } });
    if (!event) redirect("/manage/club/events?error=Event%20not%20found.");
    await assertClubArea(user, event.clubId, "events");
    if (event._count.registrations > 0) {
      redirect("/manage/club/events?error=" + encodeURIComponent("This event has registrations. Unpublish or close registration instead of deleting it."));
    }
    await prisma.clubEvent.delete({ where: { id: eventId } });
    revalidatePath("/events");
    revalidatePath("/manage/club/events");
    redirect("/manage/club/events?notice=" + encodeURIComponent("Event deleted."));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof AppError) redirect("/manage/club/events?error=" + encodeURIComponent(error.message));
    console.error("deleteClubEventAction", error);
    redirect("/manage/club/events?error=" + encodeURIComponent("Could not delete the event."));
  }
}
