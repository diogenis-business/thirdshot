-- A single-night sign-up can be paid more than once (cancel, then sign up again), so keep a payment history.
DROP INDEX "Payment_leagueNightSignupId_key";
CREATE INDEX "Payment_leagueNightSignupId_idx" ON "Payment"("leagueNightSignupId");
