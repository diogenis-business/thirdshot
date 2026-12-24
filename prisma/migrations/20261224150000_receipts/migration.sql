-- Receipts: store the policy text a payer accepted, and when they accepted it.
ALTER TABLE "Payment" ADD COLUMN "policyText" TEXT;
ALTER TABLE "Payment" ADD COLUMN "policyAcceptedAt" TIMESTAMP(3);
