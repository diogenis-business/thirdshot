import { SITE } from "@/lib/constants";

export const metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  return (
    <div className="wrap-narrow section">
      <span className="eyebrow">Legal</span>
      <h1 style={{ fontSize: "clamp(34px, 5vw, 52px)", margin: "8px 0 8px" }}>Privacy policy</h1>
      <p className="muted" style={{ marginBottom: 22 }}>Last updated: 18 December 2026</p>
      <div className="prose legal-page">
        <p>
          ThirdShot is a demonstration full-stack pickleball platform. This policy explains what the application stores, why it stores it and how
          you can ask for changes. It is written in plain language and applies to this deployment.
        </p>
        <h2>What we collect</h2>
        <ul>
          <li>Account details: first and last name, email address, username, hashed password, optional phone number and marketing choices.</li>
          <li>Player profile details you choose to add: photo, city, state, bio, skill level, ratings, handedness, experience and partner preference.</li>
          <li>Event activity: registrations, teams, league entries, club memberships, match results, standings, payments recorded in the ledger and in-app notifications.</li>
          <li>Content you send us: contact form messages and any information you include in them.</li>
        </ul>
        <h2>How it is used</h2>
        <p>
          Data is used only to run the platform: signing you in, showing public event and player pages, placing you in draws, calculating standings,
          tracking payments and sending the notifications you see in your account. Public pages show your name, username, profile photo, city/state,
          ratings, teams and match history. Your email, phone and password are never shown on public pages.
        </p>
        <h2>Cookies and sessions</h2>
        <p>
          ThirdShot uses a single essential session cookie named <code>ts_session</code> to keep you signed in. It is HttpOnly and SameSite=Lax.
          A second optional cookie, <code>ts_club</code>, remembers which managed club you are working in. We do not use advertising cookies or
          third-party analytics in this build.
        </p>
        <h2>Payments</h2>
        <p>
          In the default demo mode, checkout records a payment as paid inside the application without contacting a payment processor or charging a
          card. When the deployment is configured with its own Stripe keys, card details are collected by Stripe and only payment status, provider
          identifiers and amounts are stored by ThirdShot. ThirdShot never stores full card numbers.
        </p>
        <h2>Sharing and retention</h2>
        <p>
          We do not sell personal data. Event information is shared publicly because the product is built to publish schedules, brackets and
          standings. Club administrators can see member and registration information for their club; platform administrators can see all records to
          operate the service. Data stays in the application database until you or an administrator remove it.
        </p>
        <h2>Your choices</h2>
        <p>
          You can edit your profile and communication preferences in account settings at any time. To request a copy of your data or deletion of your
          account, email <a className="link" href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>. We may need to keep basic records of
          completed payments or match results where needed to preserve event history.
        </p>
        <h2>Contact</h2>
        <p>
          Questions about this policy can be sent through the contact page or by email to <a className="link" href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>.
        </p>
      </div>
    </div>
  );
}
