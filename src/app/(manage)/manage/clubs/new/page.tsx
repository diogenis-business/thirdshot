import Link from "next/link";
import { ArrowLeft, Check, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getManagedClubs } from "@/lib/rbac";
import { CLUB_PLANS, US_STATES } from "@/lib/constants";
import { money } from "@/lib/format";
import { PageHead } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { createClubAction } from "@/app/actions/manage-club";

export const metadata = { title: "Create a club" };

export default async function NewClubPage() {
  const user = await requireUser("/manage/clubs/new");
  const managed = await getManagedClubs(user);
  const starter = CLUB_PLANS.STARTER;

  return (
    <>
      <PageHead
        eyebrow="Organizer workspace"
        title="Create your club."
        description="Set up a home for your tournaments, leagues, events and members. It takes about two minutes."
        actions={
          <Link href={managed.length ? "/manage/clubs" : "/manage"} className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Back
          </Link>
        }
      />

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad-lg">
            <div className="card-head">
              <div>
                <span className="eyebrow">Club profile</span>
                <h2 style={{ fontSize: 24, marginTop: 3 }}>Tell players about your club</h2>
                <p className="small muted mt-1">Everything here can be edited later in club settings. Your public club page is created automatically.</p>
              </div>
            </div>
            <ActionForm action={createClubAction} submitLabel="Create club" pendingText="Creating your club…" submitClassName="btn btn-primary btn-lg">
              <div className="form-grid">
                <div className="field span-2">
                  <label className="label" htmlFor="name">Club name</label>
                  <input className="input" id="name" name="name" required minLength={3} maxLength={80} placeholder="e.g. Harbor Point Pickleball" />
                  <span className="hint">This becomes your public club name and URL slug.</span>
                </div>
                <div className="field span-2">
                  <label className="label" htmlFor="description">
                    <span>Short description</span>
                    <span className="opt">Shown on cards and search results</span>
                  </label>
                  <input className="input" id="description" name="description" required minLength={10} maxLength={400} placeholder="e.g. Community pickleball club with six courts and leagues for every level." />
                </div>
                <div className="field">
                  <label className="label" htmlFor="email">Club email</label>
                  <input className="input" id="email" name="email" type="email" required defaultValue={user.email} placeholder="hello@yourclub.com" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="phone">
                    <span>Phone</span>
                    <span className="opt">Optional</span>
                  </label>
                  <input className="input" id="phone" name="phone" type="tel" maxLength={30} placeholder="(555) 010-0199" />
                </div>
                <div className="field span-2">
                  <label className="label" htmlFor="address">Street address</label>
                  <input className="input" id="address" name="address" required minLength={4} maxLength={160} placeholder="148 Court Street" autoComplete="street-address" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="city">City</label>
                  <input className="input" id="city" name="city" required minLength={2} maxLength={60} placeholder="Brooklyn" autoComplete="address-level2" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="state">State</label>
                  <select className="select" id="state" name="state" required defaultValue="NY" autoComplete="address-level1">
                    {US_STATES.map(([code, label]) => (
                      <option key={code} value={code}>{label}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="zip">ZIP code</label>
                  <input className="input" id="zip" name="zip" required minLength={3} maxLength={12} placeholder="11231" autoComplete="postal-code" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="foundedYear">
                    <span>Founded</span>
                    <span className="opt">Optional</span>
                  </label>
                  <input className="input" id="foundedYear" name="foundedYear" type="number" min={1900} max={new Date().getFullYear()} placeholder="2019" />
                </div>
                <div className="field span-2">
                  <label className="label" htmlFor="website">
                    <span>Website</span>
                    <span className="opt">Optional</span>
                  </label>
                  <input className="input" id="website" name="website" maxLength={160} placeholder="yourclub.com" />
                </div>
                <div className="field span-2">
                  <label className="label" htmlFor="about">
                    <span>About the club</span>
                    <span className="opt">Optional · shown on your public page</span>
                  </label>
                  <textarea className="textarea" id="about" name="about" rows={4} maxLength={3000} placeholder="Courts, programs, history, who the club is for…" />
                </div>
              </div>
            </ActionForm>
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box reg-box">
            <span className="eyebrow eyebrow-lime">Starting plan</span>
            <h3 style={{ marginTop: 5 }}>{starter.name}</h3>
            <p className="side-sub">{starter.blurb}</p>
            <div className="price-row">
              <span>Monthly</span>
              <strong>{money(starter.priceCents)}</strong>
            </div>
            <div className="price-row total">
              <span>Due today</span>
              <strong>Free</strong>
            </div>
            <ul className="tick-list mt-2" style={{ color: "#dbe9df" }}>
              {starter.features.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="tiny mt-2" style={{ color: "#a9c3b3" }}>Upgrade to Club Pro or Association anytime from settings. You can also upgrade an existing club.</p>
          </div>
          <div className="side-box">
            <span className="eyebrow">What happens next</span>
            <ol className="stack-sm mt-2 small" style={{ lineHeight: 1.55 }}>
              <li><strong>1. You become the owner.</strong> Full access to every club area, automatically.</li>
              <li><strong>2. Add courts and staff.</strong> Give tournament directors only the permissions they need.</li>
              <li><strong>3. Publish an event.</strong> Tournaments, leagues and club events appear on the public site immediately.</li>
            </ol>
            <div className="alert mt-3" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
              <ShieldCheck size={16} />
              <span>You can run up to one active tournament at a time on Starter. Club events and the public club page are unlimited.</span>
            </div>
            <div className="row-wrap mt-3">
              <span className="badge badge-neutral"><Check size={12} /> Free to start</span>
              <span className="badge badge-neutral"><Check size={12} /> No card needed</span>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
