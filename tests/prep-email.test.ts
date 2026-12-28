import { describe, expect, it } from "vitest";
import { deliverEmails, emailAppUrl, emailFrom, isEmailConfigured, RESEND_BATCH_SIZE, type OutgoingEmail } from "@/lib/email";

function emails(count: number): OutgoingEmail[] {
  return Array.from({ length: count }, (_, i) => ({
    to: `p${i + 1}@example.com`,
    subject: "Start time",
    text: "Mixed starts at 8:00 AM.",
  }));
}

describe("email delivery counts", () => {
  it("counts a batch that succeeds as all sent", async () => {
    const calls: number[] = [];
    const counts = await deliverEmails(emails(3), async (batch) => {
      calls.push(batch.length);
      return { ok: true };
    });
    expect(counts).toEqual({ sent: 3, failed: 0 });
    expect(calls).toEqual([3]);
  });

  it("splits large sends into batches", async () => {
    const calls: number[] = [];
    const counts = await deliverEmails(emails(RESEND_BATCH_SIZE * 2 + 7), async (batch) => {
      calls.push(batch.length);
      return { ok: true };
    });
    expect(counts).toEqual({ sent: RESEND_BATCH_SIZE * 2 + 7, failed: 0 });
    expect(calls).toEqual([RESEND_BATCH_SIZE, RESEND_BATCH_SIZE, 7]);
  });

  it("retries one by one when a batch fails, and counts each email", async () => {
    const counts = await deliverEmails(emails(3), async (batch) => {
      if (batch.length > 1) return { ok: false };
      return { ok: batch[0]!.to !== "p2@example.com" };
    });
    expect(counts).toEqual({ sent: 2, failed: 1 });
  });

  it("counts every email as failed when Resend cannot be reached", async () => {
    const counts = await deliverEmails(emails(2), async () => ({ ok: false }));
    expect(counts).toEqual({ sent: 0, failed: 2 });
  });

  it("returns zero counts for no emails", async () => {
    const counts = await deliverEmails([], async () => ({ ok: true }));
    expect(counts).toEqual({ sent: 0, failed: 0 });
  });
});

describe("email settings", () => {
  it("uses APP_URL for links when set, otherwise the request origin", () => {
    const old = process.env.APP_URL;
    try {
      delete process.env.APP_URL;
      expect(emailAppUrl("https://thirdshot.example/")).toBe("https://thirdshot.example");
      expect(emailAppUrl("")).toBe("https://thirdshot.app");
      process.env.APP_URL = "https://thirdshot.app/";
      expect(emailAppUrl("http://localhost:3000")).toBe("https://thirdshot.app");
    } finally {
      if (old === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = old;
    }
  });

  it("reads the Resend key and From line from the environment", () => {
    const oldKey = process.env.RESEND_API_KEY;
    const oldFrom = process.env.EMAIL_FROM;
    try {
      process.env.RESEND_API_KEY = "re_test";
      process.env.EMAIL_FROM = "ThirdShot <notices@thirdshot.app>";
      expect(isEmailConfigured()).toBe(true);
      expect(emailFrom()).toBe("ThirdShot <notices@thirdshot.app>");
      delete process.env.RESEND_API_KEY;
      delete process.env.EMAIL_FROM;
      expect(isEmailConfigured()).toBe(false);
      expect(emailFrom()).toBe("ThirdShot <onboarding@resend.dev>");
    } finally {
      if (oldKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = oldKey;
      if (oldFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = oldFrom;
    }
  });
});
