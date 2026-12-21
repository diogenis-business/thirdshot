import { Clock, Mail, MapPin, MessageSquare } from "lucide-react";
import { contactAction } from "@/app/actions/contact";
import { ActionForm } from "@/components/client/ActionForm";
import { firstParam } from "@/components/ui";

export const metadata = {
  title: "Contact",
  description: "Contact the ThirdShot team about tournaments, leagues, clubs or your account.",
};

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const plan = firstParam(sp.plan);
  const defaultSubject = plan === "association" ? "Association plan question" : "";

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <span className="eyebrow">Contact</span>
          <h1>Talk to a real person.</h1>
          <p>Questions about hosting an event, moving a league, permissions or your account? Send a note and we will get back to you.</p>
        </div>
      </section>

      <div className="wrap overlap-top">
        <div className="contact-grid">
          <div className="card card-pad-lg">
            <span className="eyebrow">Send a message</span>
            <h2 style={{ fontSize: 27, margin: "5px 0 6px" }}>How can we help?</h2>
            <p className="small muted mb-3">Every message goes into the ThirdShot support queue. Include your event or club name if it is relevant.</p>
            <ActionForm action={contactAction} submitLabel="Send message" submitClassName="btn btn-primary btn-lg">
              <div className="stack">
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="ct-name">
                      Your name
                    </label>
                    <input className="input" id="ct-name" name="name" autoComplete="name" required maxLength={80} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="ct-email">
                      Email
                    </label>
                    <input className="input" id="ct-email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="ct-subject">
                    Subject <span className="opt">Optional</span>
                  </label>
                  <input className="input" id="ct-subject" name="subject" maxLength={120} defaultValue={defaultSubject} placeholder="Hosting a tournament, league setup, billing…" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="ct-message">
                    Message
                  </label>
                  <textarea className="textarea" id="ct-message" name="message" rows={6} required minLength={10} maxLength={4000} placeholder="Tell us what you are planning or what you need help with." />
                </div>
              </div>
            </ActionForm>
          </div>

          <div className="stack">
            <div className="contact-info-card">
              <h3>Other ways to reach us</h3>
              <p>We are a small team, so email is the fastest route. We answer support requests in the order they arrive.</p>
              <div className="contact-info-list">
                <div>
                  <Mail />
                  <div>
                    <strong>Email</strong>
                    <span>
                      <a href="mailto:hello@thirdshot.app">hello@thirdshot.app</a>
                    </span>
                  </div>
                </div>
                <div>
                  <Clock />
                  <div>
                    <strong>Support hours</strong>
                    <span>Monday–Friday, 9:00 AM – 6:00 PM Eastern</span>
                  </div>
                </div>
                <div>
                  <MessageSquare />
                  <div>
                    <strong>Existing events</strong>
                    <span>Include the event name and your club so we can find it quickly.</span>
                  </div>
                </div>
                <div>
                  <MapPin />
                  <div>
                    <strong>Where we are</strong>
                    <span>Remote team, with roots in Brooklyn, Denver and St. Petersburg.</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="card card-pad">
              <h3 style={{ fontSize: 18, marginBottom: 6 }}>Planning a first tournament?</h3>
              <p className="small muted" style={{ lineHeight: 1.55 }}>
                You can create your club and publish a tournament page before you talk to us. Bring your questions to the call and we can look at
                your real setup together.
              </p>
            </div>
          </div>
        </div>
        <div style={{ height: 30 }} />
      </div>
    </>
  );
}
