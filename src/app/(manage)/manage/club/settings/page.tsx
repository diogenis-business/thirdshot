import Link from "next/link";
import { redirect } from "next/navigation";
import { Camera, Check, CreditCard, ExternalLink, ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getClubWorkspace } from "@/lib/club-context";
import { CLUB_PLANS, PLAN_ORDER, US_STATES, type PlanKey } from "@/lib/constants";
import { fmtDate, fmtDateTime, money } from "@/lib/format";
import { Flash, PageHead, StatusBadge, firstParam } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { SubmitButton } from "@/components/client/SubmitButton";
import { ClubTabs } from "@/components/app/ManageNav";
import { changePlanAction, removeClubPhotoAction, saveWaiverAction, updateClubAction, uploadClubPhotoAction } from "@/app/actions/manage-club";

export const metadata = { title: "Club settings & plan" };

export default async function ClubSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const user = await requireUser("/manage/club/settings");
  const { active, perms } = await getClubWorkspace(user);
  if (!active || !perms) redirect("/manage");
  if (!perms.canManageClub) redirect("/manage/club?error=" + encodeURIComponent("Only club owners and admins can change club settings and billing."));

  const club = active.club;
  const [subscription, payments, waiver] = await Promise.all([
    prisma.subscription.findFirst({ where: { clubId: club.id }, orderBy: { createdAt: "desc" } }),
    prisma.payment.findMany({
      where: { subscription: { clubId: club.id } },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    prisma.waiver.findUnique({
      where: { clubId: club.id },
      include: {
        versions: { orderBy: { version: "desc" }, take: 1 },
        signatures: {
          orderBy: { createdAt: "desc" },
          take: 30,
          include: { user: { select: { firstName: true, lastName: true, username: true } } },
        },
      },
    }),
  ]);
  const waiverText = waiver?.versions[0] ?? null;
  const currentPlan = (subscription?.plan || "STARTER") as PlanKey;
  const stateLabel = (code: string) => US_STATES.find(([c]) => c === code)?.[1] || code;

  return (
    <>
      <PageHead
        eyebrow={`${club.name} · Settings & plan`}
        title="Club settings"
        description="Update your public club profile, manage how players see the club, and choose the plan that fits your program."
        actions={
          <Link href={`/clubs/${club.slug}`} className="btn btn-outline btn-sm" target="_blank">
            <ExternalLink size={14} /> View public page
          </Link>
        }
      />
      <ClubTabs active="settings" />
      <Flash notice={firstParam(sp.notice)} error={firstParam(sp.error)} />

      <div className="stack-lg">
        <div className="detail-grid">
          <div className="detail-main">
            <div className="card card-pad-lg">
              <div className="card-head">
                <div>
                  <span className="eyebrow">Public profile</span>
                  <h2 style={{ fontSize: 24, marginTop: 3 }}>Club details</h2>
                  <p className="small muted mt-1">
                    Public page: <span className="code-chip">/clubs/{club.slug}</span> · created {fmtDate(club.createdAt, "short")}
                  </p>
                </div>
                <StatusBadge status={club.isPublished ? "ACTIVE" : "INACTIVE"} />
              </div>
              <ActionForm action={updateClubAction} submitLabel="Save club profile" pendingText="Saving…" submitClassName="btn btn-primary btn-lg">
                <input type="hidden" name="clubId" value={club.id} />
                <div className="form-grid">
                  <div className="field span-2">
                    <label className="label" htmlFor="s-name">Club name</label>
                    <input className="input" id="s-name" name="name" required minLength={3} maxLength={80} defaultValue={club.name} />
                    <span className="hint">Changing the name keeps the same public URL so existing links keep working.</span>
                  </div>
                  <div className="field span-2">
                    <label className="label" htmlFor="s-description">Short description</label>
                    <input className="input" id="s-description" name="description" required minLength={10} maxLength={400} defaultValue={club.description} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="s-email">Club email</label>
                    <input className="input" id="s-email" name="email" type="email" required defaultValue={club.email} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="s-phone">
                      <span>Phone</span>
                      <span className="opt">Optional</span>
                    </label>
                    <input className="input" id="s-phone" name="phone" type="tel" maxLength={30} defaultValue={club.phone || ""} />
                  </div>
                  <div className="field span-2">
                    <label className="label" htmlFor="s-address">Street address</label>
                    <input className="input" id="s-address" name="address" required minLength={4} maxLength={160} defaultValue={club.address} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="s-city">City</label>
                    <input className="input" id="s-city" name="city" required minLength={2} maxLength={60} defaultValue={club.city} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="s-state">State</label>
                    <select className="select" id="s-state" name="state" required defaultValue={club.state}>
                      {US_STATES.map(([code, label]) => (
                        <option key={code} value={code}>{label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="s-zip">ZIP code</label>
                    <input className="input" id="s-zip" name="zip" required minLength={3} maxLength={12} defaultValue={club.zip} />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="s-founded">
                      <span>Founded</span>
                      <span className="opt">Optional</span>
                    </label>
                    <input className="input" id="s-founded" name="foundedYear" type="number" min={1900} max={new Date().getFullYear()} defaultValue={club.foundedYear ?? ""} />
                  </div>
                  <div className="field span-2">
                    <label className="label" htmlFor="s-website">
                      <span>Website</span>
                      <span className="opt">Optional</span>
                    </label>
                    <input className="input" id="s-website" name="website" maxLength={160} defaultValue={club.website || ""} placeholder="yourclub.com" />
                  </div>
                  <div className="field span-2">
                    <label className="label" htmlFor="s-about">
                      <span>About the club</span>
                      <span className="opt">Optional · shown on the public page</span>
                    </label>
                    <textarea className="textarea" id="s-about" name="about" rows={5} maxLength={3000} defaultValue={club.about || ""} placeholder="Courts, programs, history, who the club is for…" />
                  </div>
                  <div className="field span-2">
                    <label className="label" htmlFor="s-hours">
                      <span>Opening hours</span>
                      <span className="opt">Optional · shown on the public page</span>
                    </label>
                    <textarea className="textarea" id="s-hours" name="hours" rows={3} maxLength={600} defaultValue={club.hours || ""} placeholder={"Mon–Fri 6:00 am – 10:00 pm\nSat–Sun 7:00 am – 9:00 pm"} />
                    <span className="hint">One line per row. Line breaks are kept on the public page. Leave empty to hide opening hours.</span>
                  </div>
                  <div className="field span-2">
                    <label className="label" htmlFor="s-parking">
                      <span>Parking</span>
                      <span className="opt">Optional · shown on the public page</span>
                    </label>
                    <textarea className="textarea" id="s-parking" name="parkingInfo" rows={3} maxLength={600} defaultValue={club.parkingInfo || ""} placeholder="Free lot behind the building. Street parking after 6 pm. Do not park in the gym lot." />
                  </div>
                  <div className="field span-2">
                    <label className="label" htmlFor="s-directions">
                      <span>Directions</span>
                      <span className="opt">Optional · shown on the public page</span>
                    </label>
                    <textarea className="textarea" id="s-directions" name="directionsInfo" rows={3} maxLength={1000} defaultValue={club.directionsInfo || ""} placeholder="Take exit 12 off the highway, turn right after the bank. Entrance is on the west side." />
                  </div>
                </div>
              </ActionForm>
            </div>

            <div className="card card-pad-lg">
              <div className="card-head">
                <div>
                  <span className="eyebrow">Club photos</span>
                  <h2 style={{ fontSize: 24, marginTop: 3 }}>Photo gallery</h2>
                  <p className="small muted mt-1">Photos appear at the top of the About section on the public club page. {club.photos.length} of 8 photos used.</p>
                </div>
              </div>
              {club.photos.length > 0 ? (
                <div className="photo-manage-grid mt-2">
                  {club.photos.map((url, index) => (
                    <div className="photo-manage-item" key={url}>
                      <img src={url} alt={`${club.name} photo ${index + 1}`} />
                      <ActionForm action={removeClubPhotoAction} submitLabel="Remove" pendingText="Removing…" submitClassName="btn btn-ghost btn-sm">
                        <input type="hidden" name="clubId" value={club.id} />
                        <input type="hidden" name="url" value={url} />
                      </ActionForm>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="small muted mt-2">No photos yet. Upload a photo to show the club to players before they visit.</p>
              )}
              <div className="divider" />
              <ActionForm action={uploadClubPhotoAction} encType="multipart/form-data">
                <input type="hidden" name="clubId" value={club.id} />
                <div className="field">
                  <label className="label" htmlFor="club-photo">
                    <span>Upload a photo</span>
                    <span className="opt">JPG, PNG or WebP · max 4 MB</span>
                  </label>
                  <input className="input" id="club-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" required />
                  <span className="hint">Wide photos look best. The first photo is the large one in the gallery on the public page.</span>
                </div>
                <div className="form-actions" style={{ marginTop: 12 }}>
                  <SubmitButton className="btn btn-primary btn-sm" pendingText="Uploading…">
                    <Camera size={15} /> Upload photo
                  </SubmitButton>
                </div>
              </ActionForm>
            </div>
          </div>

          <aside className="detail-side">
            <div className="side-box">
              <span className="eyebrow">Current subscription</span>
              <h3 style={{ marginTop: 4 }}>{CLUB_PLANS[currentPlan]?.name || "Club Starter"}</h3>
              <div className="stack-sm small mt-2">
                <div className="row-between">
                  <span className="muted">Status</span>
                  <StatusBadge status={subscription?.status || "ACTIVE"} />
                </div>
                <div className="row-between">
                  <span className="muted">Billing interval</span>
                  <strong>{subscription?.billingInterval === "YEARLY" ? "Yearly" : "Monthly"}</strong>
                </div>
                <div className="row-between">
                  <span className="muted">Recurring amount</span>
                  <strong>{money(subscription?.amountCents ?? 0)}{subscription?.amountCents ? ` / ${subscription?.billingInterval === "YEARLY" ? "yr" : "mo"}` : ""}</strong>
                </div>
                <div className="row-between">
                  <span className="muted">Current period ends</span>
                  <strong>{subscription?.currentPeriodEnd ? fmtDate(subscription.currentPeriodEnd, "short") : "—"}</strong>
                </div>
                <div className="row-between">
                  <span className="muted">Club location</span>
                  <strong>{club.city}, {club.state}</strong>
                </div>
              </div>
              <p className="tiny muted mt-2">Payments are recorded in the ThirdShot ledger. In demo mode no real card is charged; with Stripe configured, paid plan changes open Stripe Checkout.</p>
              {club.isPublished === false ? (
                <div className="alert alert-warning mt-2" style={{ fontSize: 12.5 }}>This club is hidden from the public directory by a platform admin. Public links still work for direct visitors only when republished.</div>
              ) : null}
            </div>

            <div className="side-box">
              <span className="eyebrow">Included in your plan</span>
              <ul className="tick-list mt-2">
                {(CLUB_PLANS[currentPlan]?.features || []).map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <p className="tiny muted mt-2"><ShieldCheck size={12} style={{ display: "inline", verticalAlign: "-1px" }} /> State: {stateLabel(club.state)} · ZIP {club.zip}</p>
            </div>
          </aside>
        </div>

        <section id="waiver" className="card card-pad-lg" style={{ scrollMarginTop: 90 }}>
          <div className="card-head">
            <div>
              <span className="eyebrow">Player safety</span>
              <h2 style={{ fontSize: 24, marginTop: 3 }}>Liability waiver</h2>
              <p className="small muted mt-1">
                Players read and sign this waiver when they register for an event that asks for it. Saving new text creates a new version. Old signatures keep the version they signed.
              </p>
            </div>
            <StatusBadge status={waiver?.isActive && waiver.currentVersion > 0 ? "ACTIVE" : "INACTIVE"} />
          </div>
          <ActionForm action={saveWaiverAction} submitLabel="Save waiver" pendingText="Saving…" submitClassName="btn btn-primary btn-lg">
            <input type="hidden" name="clubId" value={club.id} />
            <div className="form-grid">
              <div className="field span-2">
                <label className="label" htmlFor="w-title">Waiver title</label>
                <input className="input" id="w-title" name="title" required minLength={3} maxLength={120} defaultValue={waiverText?.title || "Liability waiver"} />
              </div>
              <div className="field span-2">
                <label className="label" htmlFor="w-body">
                  <span>Waiver text</span>
                  <span className="opt">
                    {waiver && waiver.currentVersion > 0 ? `Current version ${waiver.currentVersion}` : "No version saved yet"}
                  </span>
                </label>
                <textarea className="textarea" id="w-body" name="body" rows={10} maxLength={20000} defaultValue={waiverText?.body || ""} placeholder="Write the liability waiver players agree to before they play. Use plain paragraphs." />
                <span className="hint">Changing the title or text creates a new version. Players who signed an older version may need to sign again for events that require it.</span>
              </div>
              <label className="check span-2">
                <input type="checkbox" name="isActive" defaultChecked={waiver?.isActive ?? false} />
                <span>
                  <strong>Waiver is active for this club.</strong> Events must also turn on &quot;Ask players to sign the club waiver&quot; before players are asked to sign it.
                </span>
              </label>
            </div>
          </ActionForm>

          <div className="divider" />
          <span className="eyebrow">Recent signatures</span>
          {waiver && waiver.signatures.length > 0 ? (
            <div className="table-wrap mt-2" style={{ boxShadow: "none" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Signed as</th>
                    <th>Version</th>
                    <th>Guardian</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {waiver.signatures.map((s) => (
                    <tr key={s.id}>
                      <td className="small">{s.user.firstName} {s.user.lastName} <span className="muted">@{s.user.username}</span></td>
                      <td className="small">{s.typedName}</td>
                      <td><span className="code-chip">v{s.version}</span></td>
                      <td className="small muted">{s.guardianName ? `${s.guardianName} · ${s.guardianEmail || ""}` : "—"}</td>
                      <td className="small muted nowrap">{fmtDateTime(s.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="small muted mt-2">No signatures yet. Saved signatures appear here with the version each player signed.</p>
          )}
        </section>

        <section id="plan" className="card card-pad-lg" style={{ scrollMarginTop: 90 }}>
          <div className="card-head">
            <div>
              <span className="eyebrow">Subscription &amp; billing</span>
              <h2 style={{ fontSize: 24, marginTop: 3 }}>Choose your plan</h2>
              <p className="small muted mt-1">Switch at any time. Free Starter applies immediately; paid plans open checkout and activate when payment completes.</p>
            </div>
            <span className="stat-icon">
              <CreditCard size={16} />
            </span>
          </div>
          <ActionForm action={changePlanAction} submitLabel="Update plan" pendingText="Preparing…" submitClassName="btn btn-primary btn-lg">
            <input type="hidden" name="clubId" value={club.id} />
            <div className="plan-picker">
              {PLAN_ORDER.map((key) => {
                const p = CLUB_PLANS[key];
                const isCurrent = key === currentPlan && subscription?.status === "ACTIVE";
                return (
                  <label className={`plan-option${isCurrent ? " current" : ""}`} key={key} style={{ cursor: "pointer" }}>
                    <div className="row-between">
                      <h4>{p.name}</h4>
                      <input type="radio" name="plan" value={key} defaultChecked={isCurrent || (!subscription && key === "STARTER")} aria-label={`${p.name} plan`} style={{ accentColor: "var(--forest)", width: 16, height: 16 }} />
                    </div>
                    <p className="tiny muted" style={{ marginTop: 3 }}>{p.blurb}</p>
                    <div className="plan-price">
                      <span className="price">{p.priceCents === 0 ? "Free" : money(p.priceCents)}</span>
                      {p.priceCents > 0 ? <small>/ month</small> : null}
                    </div>
                    <div className="plan-billing">
                      {p.yearlyCents === 0 ? "No card required" : `${money(p.yearlyCents)} billed yearly (${money(p.yearlyCents - p.priceCents * 12)} saving)`}
                    </div>
                    <ul>
                      {p.features.map((f) => (
                        <li key={f}><Check size={13} /> {f}</li>
                      ))}
                    </ul>
                    {isCurrent ? <span className="badge badge-green" style={{ alignSelf: "flex-start" }}>Current plan</span> : <span className="badge badge-outline" style={{ alignSelf: "flex-start" }}>Select {p.name}</span>}
                  </label>
                );
              })}
            </div>
            <div className="form-grid mt-3">
              <div className="field">
                <label className="label" htmlFor="billingInterval">Billing interval</label>
                <select className="select" id="billingInterval" name="billingInterval" defaultValue={subscription?.billingInterval === "YEARLY" ? "YEARLY" : "MONTHLY"}>
                  <option value="MONTHLY">Monthly — pay the monthly price</option>
                  <option value="YEARLY">Yearly — pay the yearly price (2 months free on paid plans)</option>
                </select>
                <span className="hint">Applies to paid plans. Starter is always free.</span>
              </div>
              <div className="field" style={{ justifyContent: "flex-end" }}>
                <span className="tiny muted">
                  Paid plans open secure checkout after you submit. Your current plan stays active until payment completes. In demo mode, the checkout records a paid
                  demo payment without charging a card.
                </span>
              </div>
            </div>
          </ActionForm>

          {payments.length > 0 ? (
            <>
              <div className="divider" />
              <span className="eyebrow">Recent subscription payments</span>
              <div className="table-wrap mt-2" style={{ boxShadow: "none" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Description</th>
                      <th>Reference</th>
                      <th>Status</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="small muted nowrap">{fmtDateTime(p.createdAt)}</td>
                        <td className="small">{p.description}</td>
                        <td><span className="code-chip">{p.reference}</span></td>
                        <td><StatusBadge status={p.status} /></td>
                        <td className="num strong">{money(p.amountCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </>
  );
}
