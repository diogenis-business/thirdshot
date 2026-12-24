-- Refund rules in price tiers, plus partial refund tracking on payments.

ALTER TABLE "PriceTier" ADD COLUMN "refundPercent" INTEGER NOT NULL DEFAULT 100;

ALTER TABLE "Payment" ADD COLUMN "refundPolicyText" TEXT;
ALTER TABLE "Payment" ADD COLUMN "refundPercent" INTEGER;
ALTER TABLE "Payment" ADD COLUMN "refundedCents" INTEGER NOT NULL DEFAULT 0;

UPDATE "Payment" SET "refundedCents" = "amountCents" WHERE "status" = 'REFUNDED';
