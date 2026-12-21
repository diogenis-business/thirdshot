"use server";

import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  getCurrentUser,
  hashPassword,
  isSafeNext,
  verifyPassword,
} from "@/lib/auth";
import { fail, ok, zodErrors, type ActionState } from "@/lib/action-state";

const signupSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required").max(50),
    lastName: z.string().trim().min(1, "Last name is required").max(50),
    email: z.email("Enter a valid email address"),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_-]{3,24}$/, "Use 3–24 lowercase letters, numbers, underscores or hyphens"),
    password: z.string().min(8, "Password must be at least 8 characters").max(100),
    confirmPassword: z.string(),
    city: z.string().trim().max(60).optional(),
    state: z.string().trim().max(30).optional(),
    emailMarketing: z.string().optional(),
    smsMarketing: z.string().optional(),
    acceptTerms: z.string().optional(),
    next: z.string().optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export async function signupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const data = parsed.data;
  if (data.acceptTerms !== "on") return fail("Please agree to the Terms and Privacy Policy to create an account.", { acceptTerms: "Required" });

  const email = data.email.toLowerCase();
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username: data.username }] },
    select: { email: true, username: true },
  });
  if (existing) {
    if (existing.email === email) return fail("An account with that email already exists. Try signing in instead.", { email: "Already in use" });
    return fail("That username is taken. Try another one.", { username: "Already in use" });
  }

  const passwordHash = await hashPassword(data.password);
  const user = await prisma.user.create({
    data: {
      email,
      username: data.username,
      firstName: data.firstName,
      lastName: data.lastName,
      passwordHash,
      emailMarketing: data.emailMarketing === "on",
      smsMarketing: data.smsMarketing === "on",
      profile: {
        create: {
          city: data.city || null,
          state: data.state || null,
          skillLevel: "3.5",
        },
      },
    },
  });

  await prisma.notification.create({
    data: {
      userId: user.id,
      type: "SYSTEM",
      title: "Welcome to ThirdShot",
      body: "Your account is ready. Browse tournaments and leagues, or set up your player profile to get matched with the right divisions.",
      link: "/profile",
    },
  });

  await createSession(user.id);
  const next = isSafeNext(data.next) ? data.next : "/dashboard";
  redirect(next);
}

const loginSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  next: z.string().optional(),
});

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  const valid = user ? await verifyPassword(parsed.data.password, user.passwordHash) : false;
  if (!user || !valid) return fail("Email or password is incorrect.");
  if (!user.isActive) return fail("This account has been deactivated. Contact support for help.");
  await createSession(user.id);
  const next = isSafeNext(parsed.data.next) ? parsed.data.next : "/dashboard";
  redirect(next);
}

export async function updateAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const parsed = z
    .object({
      firstName: z.string().trim().min(1, "First name is required").max(50),
      lastName: z.string().trim().min(1, "Last name is required").max(50),
      email: z.email("Enter a valid email address"),
      username: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9_-]{3,24}$/, "Use 3–24 lowercase letters, numbers, underscores or hyphens"),
      phone: z.string().trim().max(30).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const data = parsed.data;
  const email = data.email.toLowerCase();
  const clash = await prisma.user.findFirst({
    where: { id: { not: user.id }, OR: [{ email }, { username: data.username }] },
    select: { email: true, username: true },
  });
  if (clash) {
    return clash.email === email ? fail("That email is used by another account.", { email: "Already in use" }) : fail("That username is taken.", { username: "Already in use" });
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { firstName: data.firstName, lastName: data.lastName, email, username: data.username, phone: data.phone || null },
  });
  revalidatePath("/settings");
  revalidatePath("/profile");
  revalidatePath("/dashboard");
  return ok("Account details saved.");
}

export async function updatePreferencesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  await prisma.user.update({
    where: { id: user.id },
    data: {
      emailMarketing: formData.get("emailMarketing") === "on",
      smsMarketing: formData.get("smsMarketing") === "on",
    },
  });
  revalidatePath("/settings");
  return ok("Notification preferences saved.");
}

export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("Please sign in again.");
  const parsed = z
    .object({
      currentPassword: z.string().min(1, "Current password is required"),
      newPassword: z.string().min(8, "New password must be at least 8 characters").max(100),
      confirmPassword: z.string(),
    })
    .refine((data) => data.newPassword === data.confirmPassword, { message: "New passwords do not match", path: ["confirmPassword"] })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
  if (!valid) return fail("Your current password is incorrect.", { currentPassword: "Incorrect password" });

  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const currentHash = token ? createHash("sha256").update(token).digest("hex") : "";
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(parsed.data.newPassword) } }),
    prisma.session.deleteMany({ where: { userId: user.id, tokenHash: { not: currentHash } } }),
  ]);
  return ok("Password updated. Other devices have been signed out.");
}

export async function logoutAction() {
  await destroySession();
  redirect("/");
}
