"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { AVATAR_NOT_CONFIGURED_MESSAGE, avatarUploadsAvailable, deleteAvatar, saveAvatar } from "@/lib/storage";
import { fail, ok, type ActionState } from "@/lib/action-state";

function optionalNumber(raw: FormDataEntryValue | null, label: string, min: number, max: number): { value: number | null; error?: string } {
  const text = String(raw ?? "").trim();
  if (!text) return { value: null };
  const num = Number(text);
  if (!Number.isFinite(num) || num < min || num > max) return { value: null, error: `${label} must be a number between ${min} and ${max}.` };
  return { value: num };
}

function optionalText(raw: FormDataEntryValue | null, max: number) {
  const text = String(raw ?? "").trim();
  return text ? text.slice(0, max) : null;
}

export async function updateProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");

  const doubles = optionalNumber(formData.get("duprDoubles"), "Doubles rating", 1.5, 8.0);
  const singles = optionalNumber(formData.get("duprSingles"), "Singles rating", 1.5, 8.0);
  const reliability = optionalNumber(formData.get("duprReliability"), "Reliability", 0, 100);
  const years = optionalNumber(formData.get("yearsPlaying"), "Years playing", 0, 70);
  for (const check of [doubles, singles, reliability, years]) {
    if (check.error) return fail(check.error);
  }

  const skillLevel = ["2.0", "2.5", "3.0", "3.5", "4.0", "4.5", "5.0", "5.5+"].includes(String(formData.get("skillLevel"))) ? String(formData.get("skillLevel")) : "3.5";
  const handedness = ["Right", "Left", "Both"].includes(String(formData.get("handedness"))) ? String(formData.get("handedness")) : null;
  const preferredFormats = ["Doubles", "Mixed doubles", "Singles", "Both"].includes(String(formData.get("preferredFormats"))) ? String(formData.get("preferredFormats")) : "Doubles";
  const state = optionalText(formData.get("state"), 30);

  await prisma.playerProfile.upsert({
    where: { userId: user.id },
    update: {
      headline: optionalText(formData.get("headline"), 110),
      bio: optionalText(formData.get("bio"), 1400),
      city: optionalText(formData.get("city"), 60),
      state,
      duprId: optionalText(formData.get("duprId"), 40),
      duprDoubles: doubles.value,
      duprSingles: singles.value,
      duprReliability: reliability.value != null ? Math.min(1, Math.max(0, reliability.value / 100)) : null,
      skillLevel,
      handedness,
      yearsPlaying: years.value != null ? Math.round(years.value) : null,
      preferredFormats,
      lookingForPartner: formData.get("lookingForPartner") === "on",
    },
    create: {
      userId: user.id,
      headline: optionalText(formData.get("headline"), 110),
      bio: optionalText(formData.get("bio"), 1400),
      city: optionalText(formData.get("city"), 60),
      state,
      duprId: optionalText(formData.get("duprId"), 40),
      duprDoubles: doubles.value,
      duprSingles: singles.value,
      duprReliability: reliability.value != null ? Math.min(1, Math.max(0, reliability.value / 100)) : null,
      skillLevel,
      handedness,
      yearsPlaying: years.value != null ? Math.round(years.value) : null,
      preferredFormats,
      lookingForPartner: formData.get("lookingForPartner") === "on",
    },
  });

  revalidatePath("/profile");
  revalidatePath("/dashboard");
  revalidatePath(`/players/${user.username}`);
  revalidatePath("/rankings");
  return ok("Profile saved. Public pages now show your latest details.");
}

const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function uploadAvatarAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const file = formData.get("avatar");
  if (!avatarUploadsAvailable()) return fail(AVATAR_NOT_CONFIGURED_MESSAGE);
  if (!(file instanceof File) || file.size === 0) return fail("Choose an image file to upload.");
  const ext = ALLOWED_TYPES[file.type];
  if (!ext) return fail("Use a JPG, PNG or WebP image.");
  if (file.size > 2 * 1024 * 1024) return fail("That image is larger than 2 MB. Choose a smaller file.");

  const url = await saveAvatar({
    userId: user.id,
    ext,
    contentType: file.type,
    data: Buffer.from(await file.arrayBuffer()),
  });

  const old = user.profile?.avatarUrl;
  await prisma.playerProfile.upsert({
    where: { userId: user.id },
    update: { avatarUrl: url },
    create: { userId: user.id, avatarUrl: url },
  });
  await deleteAvatar(old);
  revalidatePath("/profile");
  revalidatePath("/dashboard");
  revalidatePath(`/players/${user.username}`);
  return ok("Profile photo updated.");
}

export async function removeAvatarAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  await deleteAvatar(user.profile?.avatarUrl);
  await prisma.playerProfile.updateMany({ where: { userId: user.id }, data: { avatarUrl: null } });
  revalidatePath("/profile");
  revalidatePath("/dashboard");
  revalidatePath(`/players/${user.username}`);
  return ok("Profile photo removed.");
}
