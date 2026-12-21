import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, isSafeNext } from "@/lib/auth";
import { signupAction } from "@/app/actions/auth";
import { US_STATES } from "@/lib/constants";
import { ActionForm } from "@/components/client/ActionForm";
import { AuthArt } from "@/components/site/AuthArt";
import { Flash, Logo, firstParam } from "@/components/ui";

export const metadata = { title: "Create account" };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const next = firstParam(params.next) || "";
  const user = await getCurrentUser();
  if (user) redirect(isSafeNext(next) ? next : "/dashboard");

  return (
    <div className="auth-page">
      <AuthArt
        eyebrow="Join ThirdShot"
        title={
          <>
            Your next game is
            <br />
            <em>already waiting.</em>
          </>
        }
        lede="Create a free player account to register for events, join a league and track every match."
      />
      <div className="auth-main">
        <div className="auth-main-top">
          <span className="auth-logo-mobile">
            <Logo />
          </span>
          <span />
          <Link href="/" className="small muted">
            ← Back to site
          </Link>
        </div>
        <div className="auth-box wide">
          <span className="eyebrow">Free player account</span>
          <h1>Create your account.</h1>
          <p className="auth-sub">It takes less than a minute. You can add ratings, a photo and partner preferences after you sign in.</p>
          <Flash error={firstParam(params.error)} />
          <ActionForm action={signupAction} submitLabel="Create my account" submitClassName="btn btn-primary btn-block btn-lg" pendingText="Creating account…">
            <input type="hidden" name="next" value={next} />
            <div className="stack">
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="su-first">
                    First name
                  </label>
                  <input className="input" id="su-first" name="firstName" autoComplete="given-name" required maxLength={50} />
                </div>
                <div className="field">
                  <label className="label" htmlFor="su-last">
                    Last name
                  </label>
                  <input className="input" id="su-last" name="lastName" autoComplete="family-name" required maxLength={50} />
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="su-email">
                  Email
                </label>
                <input className="input" id="su-email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required />
              </div>
              <div className="field">
                <label className="label" htmlFor="su-username">
                  Username
                </label>
                <input className="input" id="su-username" name="username" autoComplete="off" placeholder="alexrivera" pattern="[A-Za-z0-9_\-]{3,24}" required />
                <span className="hint">Your public @handle. Use 3–24 letters, numbers, underscores or hyphens.</span>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="su-city">
                    City <span className="opt">Optional</span>
                  </label>
                  <input className="input" id="su-city" name="city" autoComplete="address-level2" maxLength={60} />
                </div>
                <div className="field">
                  <label className="label" htmlFor="su-state">
                    State <span className="opt">Optional</span>
                  </label>
                  <select className="select" id="su-state" name="state" defaultValue="">
                    <option value="">Select a state</option>
                    {US_STATES.map(([code, name]) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="su-password">
                    Password
                  </label>
                  <input className="input" id="su-password" name="password" type="password" autoComplete="new-password" minLength={8} required placeholder="At least 8 characters" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="su-confirm">
                    Confirm password
                  </label>
                  <input className="input" id="su-confirm" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required />
                </div>
              </div>
              <div className="stack-sm">
                <label className="check">
                  <input type="checkbox" name="emailMarketing" /> Send me occasional event news and product updates by email.
                </label>
                <label className="check">
                  <input type="checkbox" name="smsMarketing" /> Send me text updates about events I register for. Message rates may apply.
                </label>
                <label className="check">
                  <input type="checkbox" name="acceptTerms" required /> I am at least 13 years old and I agree to the{" "}
                  <Link href="/terms" className="link">
                    Terms
                  </Link>{" "}
                  and{" "}
                  <Link href="/privacy" className="link">
                    Privacy Policy
                  </Link>
                  .
                </label>
              </div>
            </div>
          </ActionForm>
          <p className="auth-switch">
            Already have an account? <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"} className="link">Sign in</Link>
          </p>
        </div>
        <div className="small muted center">© {new Date().getFullYear()} ThirdShot</div>
      </div>
    </div>
  );
}
