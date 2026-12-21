import { SITE } from "@/lib/constants";

export const metadata = { title: "Terms of use" };

export default function TermsPage() {
  return (
    <div className="wrap-narrow section">
      <span className="eyebrow">Legal</span>
      <h1 style={{ fontSize: "clamp(34px, 5vw, 52px)", margin: "8px 0 8px" }}>Terms of use</h1>
      <p className="muted" style={{ marginBottom: 22 }}>Last updated: 18 December 2026</p>
      <div className="prose legal-page">
        <p>
          These terms cover your use of ThirdShot, a pickleball tournament, league and club management application. By creating an account or using
          the platform, you agree to the rules below.
        </p>
        <h2>1. Accounts</h2>
        <p>
          You must provide accurate information when creating an account and keep your password private. You must be at least 13 years old. You are
          responsible for activity under your account. Tell us promptly if you believe someone else has access to it.
        </p>
        <h2>2. Player conduct</h2>
        <p>
          Register only for events you intend to play, respect organizers and other players, and enter scores honestly. Organizers may remove teams
          or players from an event for no-shows, unsafe conduct or breach of event rules. Ratings on ThirdShot are self-reported or organizer-entered
          profile fields and are not an official governing-body rating.
        </p>
        <h2>3. Organizers and clubs</h2>
        <p>
          If you create a club or manage an event, you are responsible for the details you publish, including dates, fees, eligibility, refund rules
          and venue safety. You may invite staff and choose their permissions, but you remain responsible for their actions in your club. Plans limit
          the number of active tournaments and members as described on the pricing page.
        </p>
        <h2>4. Fees and payments</h2>
        <p>
          Player accounts are free. Club subscriptions and event entry fees are set by the organizer or by the selected plan. In the default demo mode,
          checkout is simulated and no real charge is made. Where Stripe is configured, payment processing is subject to Stripe's terms. Organizers
          are responsible for honouring the refund policy shown at registration.
        </p>
        <h2>5. Content and availability</h2>
        <p>
          You keep ownership of the content you add, such as your profile text and photo. You allow ThirdShot to display it as needed to operate
          public event and player pages. We work to keep the service available and accurate, but it is provided “as is” without guarantees of
          uninterrupted access. We may suspend accounts that abuse the platform or break these terms.
        </p>
        <h2>6. Changes and contact</h2>
        <p>
          We may update these terms as the product changes. Significant changes will be noted by the “last updated” date above. Questions can be
          sent to <a className="link" href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>.
        </p>
      </div>
    </div>
  );
}
