// Email via Resend (free plan). No SDK: Resend's REST API is one POST.
// https://resend.com/docs/api-reference/emails/send-batch-emails

export type OutgoingEmail = { to: string; subject: string; text: string };

export const RESEND_BATCH_URL = "https://api.resend.com/emails/batch";
/** Resend accepts up to 100 emails per batch; 50 keeps each request small. */
export const RESEND_BATCH_SIZE = 50;

/** The Resend API key from the environment, or "" when email is not set up. */
export function resendKey(): string {
  return (process.env.RESEND_API_KEY || "").trim();
}

/** The From address. Without EMAIL_FROM, Resend's test sender is used. */
export function emailFrom(): string {
  return (process.env.EMAIL_FROM || "").trim() || "ThirdShot <onboarding@resend.dev>";
}

export function isEmailConfigured(): boolean {
  return resendKey().length > 0;
}

/** Public app URL for links in emails: APP_URL when set, otherwise the request origin. */
export function emailAppUrl(origin: string): string {
  const configured = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const clean = origin.trim().replace(/\/+$/, "");
  return clean || "https://thirdshot.app";
}

/** Sends one batch of emails through Resend. */
export async function sendResendBatch(messages: OutgoingEmail[]): Promise<{ ok: boolean; error?: string }> {
  const key = resendKey();
  if (!key || messages.length === 0) return { ok: false, error: "RESEND_API_KEY is not set." };
  const from = emailFrom();
  try {
    const res = await fetch(RESEND_BATCH_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        data: messages.map((m) => ({ from, to: [m.to], subject: m.subject, text: m.text })),
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error("Resend batch failed", res.status, text.slice(0, 300));
      return { ok: false, error: `Resend returned ${res.status}.` };
    }
    return { ok: true };
  } catch (error) {
    console.error("Resend batch error", error);
    return { ok: false, error: "Could not reach Resend." };
  }
}

export type EmailDeliveryCounts = { sent: number; failed: number };

/**
 * Delivers emails in Resend batches. When a batch fails, it tries each email alone, so one
 * bad address does not fail the whole batch and the sent and failed counts stay exact.
 */
export async function deliverEmails(
  messages: OutgoingEmail[],
  sendBatch: (batch: OutgoingEmail[]) => Promise<{ ok: boolean }> = sendResendBatch,
): Promise<EmailDeliveryCounts> {
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < messages.length; i += RESEND_BATCH_SIZE) {
    const chunk = messages.slice(i, i + RESEND_BATCH_SIZE);
    const result = await sendBatch(chunk);
    if (result.ok) {
      sent += chunk.length;
      continue;
    }
    for (const one of chunk) {
      const single = await sendBatch([one]);
      if (single.ok) sent++;
      else failed++;
    }
  }
  return { sent, failed };
}
