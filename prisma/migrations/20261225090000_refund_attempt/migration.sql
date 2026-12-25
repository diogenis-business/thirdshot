-- Count failed Stripe refund attempts, so each retry uses a fresh Stripe idempotency key.

ALTER TABLE "Payment" ADD COLUMN "refundAttempt" INTEGER NOT NULL DEFAULT 0;
