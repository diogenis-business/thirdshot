import Link from "next/link";
import { Bell, KeyRound, ShieldCheck, UserRound } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { fmtDate, label as pretty } from "@/lib/format";
import { Badge, PageHead } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { changePasswordAction, updateAccountAction, updatePreferencesAction } from "@/app/actions/auth";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser("/profile");

  return (
    <>
      <PageHead
        eyebrow="Account"
        title="Settings"
        description="Manage your sign-in details, contact information and notification preferences."
        actions={
          <Link href="/profile" className="btn btn-outline btn-sm">
            Edit player profile
          </Link>
        }
      />

      <div className="settings-grid">
        <aside className="settings-nav">
          <div className="side-box">
            <span className="eyebrow">On this page</span>
            <div className="stack-sm mt-2">
              <a href="#account" className="settings-link">
                <UserRound size={15} /> Account details
              </a>
              <a href="#notifications" className="settings-link">
                <Bell size={15} /> Notifications
              </a>
              <a href="#password" className="settings-link">
                <KeyRound size={15} /> Password
              </a>
            </div>
            <div className="divider" />
            <div className="stack-sm small">
              <div className="row-between">
                <span className="muted">Username</span>
                <strong>@{user.username}</strong>
              </div>
              <div className="row-between">
                <span className="muted">Account type</span>
                <Badge tone={user.role === "PLATFORM_ADMIN" ? "dark" : "neutral"}>{user.role === "PLATFORM_ADMIN" ? "Platform admin" : "Player"}</Badge>
              </div>
              <div className="row-between">
                <span className="muted">Joined</span>
                <strong>{fmtDate(user.createdAt, "month")}</strong>
              </div>
              <div className="row-between">
                <span className="muted">Status</span>
                <Badge tone={user.isActive ? "green" : "red"}>{user.isActive ? "Active" : "Deactivated"}</Badge>
              </div>
            </div>
            <p className="tiny muted mt-2">
              Tournament directors and club admins are managed through club memberships. Ask a club owner or platform admin to change your organizer access.
            </p>
          </div>
        </aside>

        <div className="stack-lg" style={{ minWidth: 0 }}>
          <section id="account" className="card card-pad-lg" style={{ scrollMarginTop: 90 }}>
            <div className="card-head">
              <div>
                <span className="eyebrow">Account</span>
                <h2 style={{ fontSize: 23, marginTop: 3 }}>Sign-in &amp; contact details</h2>
                <p className="small muted mt-1">Your username is part of your public profile URL. Changing it updates your profile link.</p>
              </div>
              <span className="stat-icon">
                <UserRound size={16} />
              </span>
            </div>
            <ActionForm action={updateAccountAction} submitLabel="Save account details" pendingText="Saving…">
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="firstName">First name</label>
                  <input className="input" id="firstName" name="firstName" required maxLength={50} defaultValue={user.firstName} autoComplete="given-name" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="lastName">Last name</label>
                  <input className="input" id="lastName" name="lastName" required maxLength={50} defaultValue={user.lastName} autoComplete="family-name" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="email">Email address</label>
                  <input className="input" id="email" name="email" type="email" required defaultValue={user.email} autoComplete="email" />
                  <span className="hint">Used to sign in and receive payment receipts.</span>
                </div>
                <div className="field">
                  <label className="label" htmlFor="username">Username</label>
                  <input className="input" id="username" name="username" required minLength={3} maxLength={24} pattern="[a-z0-9_\-]{3,24}" defaultValue={user.username} autoComplete="username" />
                  <span className="hint">3–24 lowercase letters, numbers, underscores or hyphens.</span>
                </div>
                <div className="field span-2">
                  <label className="label" htmlFor="phone">
                    <span>Phone</span>
                    <span className="opt">Optional · never shown publicly</span>
                  </label>
                  <input className="input" id="phone" name="phone" type="tel" maxLength={30} defaultValue={user.phone || ""} placeholder="+1 (555) 010-0199" autoComplete="tel" />
                  <span className="hint">Club organizers may use this number for day-of schedule changes.</span>
                </div>
              </div>
            </ActionForm>
          </section>

          <section id="notifications" className="card card-pad-lg" style={{ scrollMarginTop: 90 }}>
            <div className="card-head">
              <div>
                <span className="eyebrow">Notifications</span>
                <h2 style={{ fontSize: 23, marginTop: 3 }}>How we keep you posted</h2>
                <p className="small muted mt-1">In-app notifications are always on for entries, payments, draws and results.</p>
              </div>
              <span className="stat-icon">
                <Bell size={16} />
              </span>
            </div>
            <ActionForm action={updatePreferencesAction} submitLabel="Save notification preferences" pendingText="Saving…">
              <div className="stack-sm">
                <label className="check">
                  <input type="checkbox" name="emailMarketing" defaultChecked={user.emailMarketing} />
                  <span>
                    <strong>Email updates from ThirdShot.</strong> Occasional product news, tips and featured tournaments. Transactional emails about your entries are separate.
                  </span>
                </label>
                <label className="check">
                  <input type="checkbox" name="smsMarketing" defaultChecked={user.smsMarketing} />
                  <span>
                    <strong>SMS updates from ThirdShot.</strong> Short text reminders about featured events and registration deadlines. Message rates may apply.
                  </span>
                </label>
                <div className="alert mt-1" style={{ background: "var(--surface-2)", borderColor: "var(--line)", color: "var(--ink-2)", fontSize: 12.5 }}>
                  <ShieldCheck size={16} />
                  <span>This preview stores your in-app notifications in the database. Connecting an email or SMS provider is a deployment step; no marketing email is sent from the demo.</span>
                </div>
              </div>
            </ActionForm>
          </section>

          <section id="password" className="card card-pad-lg" style={{ scrollMarginTop: 90 }}>
            <div className="card-head">
              <div>
                <span className="eyebrow">Security</span>
                <h2 style={{ fontSize: 23, marginTop: 3 }}>Change password</h2>
                <p className="small muted mt-1">Use at least 8 characters. Changing your password signs out your other devices.</p>
              </div>
              <span className="stat-icon">
                <KeyRound size={16} />
              </span>
            </div>
            <ActionForm action={changePasswordAction} submitLabel="Update password" pendingText="Updating…" submitClassName="btn btn-primary">
              <div className="form-grid">
                <div className="field span-2">
                  <label className="label" htmlFor="currentPassword">Current password</label>
                  <input className="input" id="currentPassword" name="currentPassword" type="password" required autoComplete="current-password" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="newPassword">New password</label>
                  <input className="input" id="newPassword" name="newPassword" type="password" required minLength={8} autoComplete="new-password" />
                  <span className="hint">Minimum 8 characters.</span>
                </div>
                <div className="field">
                  <label className="label" htmlFor="confirmPassword">Confirm new password</label>
                  <input className="input" id="confirmPassword" name="confirmPassword" type="password" required minLength={8} autoComplete="new-password" />
                </div>
              </div>
            </ActionForm>
          </section>
        </div>
      </div>
    </>
  );
}
