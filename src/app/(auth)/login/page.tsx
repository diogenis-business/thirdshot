import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, isSafeNext } from "@/lib/auth";
import { loginAction } from "@/app/actions/auth";
import { ActionForm } from "@/components/client/ActionForm";
import { DemoLogin } from "@/components/client/DemoLogin";
import { AuthArt } from "@/components/site/AuthArt";
import { Flash, Logo, firstParam } from "@/components/ui";

export const metadata = { title: "Sign in" };

export default async function LoginPage({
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
        eyebrow="Welcome back"
        title={
          <>
            Every rally counted.
            <br />
            Every result in <em>one place.</em>
          </>
        }
        lede="Sign in to follow your brackets, manage your teams and keep your season moving."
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
        <div className="auth-box">
          <span className="eyebrow">Account access</span>
          <h1>Welcome back.</h1>
          <p className="auth-sub">Sign in with your email and password to pick up where you left off.</p>
          <Flash error={firstParam(params.error)} notice={firstParam(params.notice)} />
          <ActionForm action={loginAction} submitLabel="Sign in" submitClassName="btn btn-primary btn-block btn-lg" pendingText="Signing in…">
            <input type="hidden" name="next" value={next} />
            <div className="stack">
              <div className="field">
                <label className="label" htmlFor="login-email">
                  Email
                </label>
                <input className="input" id="login-email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required />
              </div>
              <div className="field">
                <label className="label" htmlFor="login-password">
                  Password
                </label>
                <input className="input" id="login-password" name="password" type="password" autoComplete="current-password" placeholder="Your password" required />
              </div>
            </div>
          </ActionForm>
          {process.env.DEMO_DATA === "true" ? <DemoLogin /> : null}
          <p className="auth-switch">
            New to ThirdShot? <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"} className="link">Create an account</Link>
          </p>
          <p className="auth-switch" style={{ marginTop: 8 }}>
            Trouble signing in? <a className="link" href="mailto:hello@thirdshot.app">Contact support</a>
          </p>
        </div>
        <div className="small muted center">© {new Date().getFullYear()} ThirdShot</div>
      </div>
    </div>
  );
}
