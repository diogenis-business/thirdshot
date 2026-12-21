"use server";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { fail, ok, zodErrors, type ActionState } from "@/lib/action-state";

const schema = z.object({
  name: z.string().trim().min(1, "Your name is required").max(80),
  email: z.email("Enter a valid email address"),
  subject: z.string().trim().max(120).optional(),
  message: z.string().trim().min(10, "Tell us a little more (at least 10 characters)").max(4000),
});

export async function contactAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return zodErrors(parsed.error);
  const data = parsed.data;
  try {
    await prisma.contactMessage.create({
      data: {
        name: data.name,
        email: data.email.toLowerCase(),
        subject: data.subject || null,
        message: data.message,
      },
    });
  } catch {
    return fail("We could not save your message. Please try again or email hello@thirdshot.app.");
  }
  return ok("Thanks — your message is in. Our team usually replies within one business day.");
}
