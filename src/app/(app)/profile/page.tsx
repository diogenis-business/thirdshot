import Link from "next/link";
import { Camera, ExternalLink, MapPin, Settings, Trash2 } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { duprClientSetup, hasBasicEntitlement, hasPremiumEntitlement, ratingSourceMode, readStoredEntitlements } from "@/lib/dupr";
import { fmtDate, fullName } from "@/lib/format";
import { Avatar, Badge, PageHead } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { SubmitButton } from "@/components/client/SubmitButton";
import { DuprConnect } from "@/components/client/DuprConnect";
import { removeAvatarAction, updateProfileAction, uploadAvatarAction } from "@/app/actions/profile";
import { disconnectDuprAction, syncDuprAction } from "@/app/actions/dupr";

export const metadata = { title: "Profile" };

const SKILLS = ["2.0", "2.5", "3.0", "3.5", "4.0", "4.5", "5.0", "5.5+"];
const FORMATS = ["Doubles", "Mixed doubles", "Singles", "Both"];

export default async function ProfilePage() {
  const user = await requireUser("/profile");
  const p = user.profile;
  const publicHref = `/players/${user.username}`;
  const setup = duprClientSetup();
  const duprConn = setup ? await prisma.duprConnection.findUnique({ where: { userId: user.id } }) : null;
  const duprEntitlements = duprConn ? readStoredEntitlements(duprConn.entitlementsJson) : null;
  const ratingSource = ratingSourceMode();
  const doublesHint =
    ratingSource === "dupr"
      ? "Shown on your profile as a club rating when no DUPR account is connected. Rating checks, team averages and rankings use official DUPR ratings."
      : ratingSource === "demo"
        ? "Shown on your profile as a club rating. On the demo site, rating checks, team averages and rankings use demo club ratings."
        : "Shown on your profile as a club rating. DUPR is off, so rating checks do not use it until DUPR is turned on.";
  const usageItems =
    ratingSource === "dupr"
      ? [
          "Divisions with a rating range check the official DUPR rating (player rating or team average) before accepting an entry.",
          "Rankings, team averages and rating checks use your official DUPR doubles or singles rating from your connected DUPR account.",
          "Club ratings show on your profile when no DUPR account is connected.",
          "When you connect DUPR, your official DUPR rating shows on your dashboard and public profile.",
        ]
      : ratingSource === "demo"
        ? [
            "Divisions with a rating range check the club rating (player rating or team average) before accepting an entry.",
            "Rankings, team averages and rating checks use your club doubles or singles rating. The demo site does not call DUPR.",
            "Club ratings show on your profile.",
          ]
        : [
            "DUPR is off, so divisions with a rating range and rankings have no ratings until DUPR is turned on.",
            "Club ratings show on your profile.",
          ];

  return (
    <>
      <PageHead
        eyebrow="Player profile"
        title="Your player profile"
        description="This information powers rankings, division eligibility checks and your public player card."
        actions={
          <>
            <Link href="/settings" className="btn btn-outline btn-sm">
              <Settings size={15} /> Settings
            </Link>
            <Link href={publicHref} className="btn btn-primary btn-sm">
              <ExternalLink size={15} /> View public profile
            </Link>
          </>
        }
      />

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="row" style={{ alignItems: "flex-start", flexWrap: "wrap", gap: 18 }}>
              <Avatar person={user} size="xl" />
              <div className="grow" style={{ minWidth: 220 }}>
                <span className="eyebrow">Account identity</span>
                <h2 style={{ fontSize: 25, marginTop: 3 }}>{fullName(user)}</h2>
                <div className="small muted" style={{ marginTop: 3 }}>@{user.username} · {user.email}</div>
                <div className="row-wrap mt-2">
                  {p?.city ? (
                    <span className="badge badge-neutral">
                      <MapPin size={12} /> {p.city}{p.state ? `, ${p.state}` : ""}
                    </span>
                  ) : null}
                  <Badge tone="lime">Skill {p?.skillLevel || "3.5"}</Badge>
                  {p?.lookingForPartner ? <Badge tone="green">Looking for a partner</Badge> : null}
                  <span className="small muted">Member since {fmtDate(user.createdAt, "month")}</span>
                </div>
              </div>
            </div>

            <div className="divider" />
            <div className="eyebrow" style={{ marginBottom: 8 }}>Profile photo</div>
            <div className="form-grid">
              <ActionForm action={uploadAvatarAction} encType="multipart/form-data">
                <div className="field">
                  <label className="label" htmlFor="avatar">
                    <span>Upload a new photo</span>
                    <span className="opt">JPG, PNG or WebP · max 2 MB</span>
                  </label>
                  <input className="input" id="avatar" name="avatar" type="file" accept="image/jpeg,image/png,image/webp" required />
                  <span className="hint">Square photos look best. Your photo appears on your public profile, team lists and standings.</span>
                </div>
                <div className="form-actions" style={{ marginTop: 12 }}>
                  <SubmitButton className="btn btn-primary btn-sm" pendingText="Uploading…">
                    <Camera size={15} /> Upload photo
                  </SubmitButton>
                </div>
              </ActionForm>
              <div>
                {p?.avatarUrl ? (
                  <ActionForm action={removeAvatarAction} submitLabel="Remove current photo" submitClassName="btn btn-ghost btn-sm" pendingText="Removing…">
                    <p className="small muted" style={{ lineHeight: 1.55 }}>
                      <Trash2 size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: 5 }} />
                      Your current photo is stored on this server. Removing it returns your account to the initials avatar.
                    </p>
                  </ActionForm>
                ) : (
                  <p className="small muted" style={{ lineHeight: 1.55 }}>You are using the generated initials avatar. Upload a photo to replace it.</p>
                )}
              </div>
            </div>
          </div>

          {setup ? (
            <div className="card card-pad" id="dupr">
              <div className="card-head">
                <div>
                  <span className="eyebrow">DUPR</span>
                  <h3 style={{ marginTop: 3 }}>Official DUPR rating</h3>
                </div>
                <Badge tone={duprConn ? "green" : "neutral"}>{duprConn ? "Connected" : "Not connected"}</Badge>
              </div>
              {duprConn ? (
                <>
                  <p className="small muted" style={{ lineHeight: 1.55 }}>
                    Your results can be sent to DUPR with this account. DUPR ID <strong className="mono">{duprConn.duprId}</strong>
                    {duprConn.duprName ? ` · ${duprConn.duprName}` : ""}.
                  </p>
                  <div className="rating-grid mt-3">
                    <div className="rating-box">
                      <span>DUPR doubles</span>
                      <strong>{duprConn.doublesRating?.toFixed(2) ?? "—"}</strong>
                    </div>
                    <div className="rating-box">
                      <span>DUPR singles</span>
                      <strong>{duprConn.singlesRating?.toFixed(2) ?? "—"}</strong>
                    </div>
                    <div className="rating-box">
                      <span>Rated play</span>
                      <strong>{duprEntitlements ? (hasBasicEntitlement(duprEntitlements) ? "Eligible" : "Restricted") : "—"}</strong>
                    </div>
                  </div>
                  <p className="tiny muted mt-2" style={{ lineHeight: 1.5 }}>
                    {duprConn.lastSyncedAt ? `Last updated ${fmtDate(duprConn.lastSyncedAt, "long")} · ` : ""}
                    Rating updates arrive from DUPR automatically.{" "}
                    {duprEntitlements && hasPremiumEntitlement(duprEntitlements) ? "DUPR+ member. " : ""}
                    {duprConn.webhookSubscribed ? "Rating updates are on." : "Rating updates are not subscribed yet. Use Refresh DUPR rating."}
                  </p>
                  <div className="row-wrap mt-2" style={{ gap: 8 }}>
                    <ActionForm
                      action={syncDuprAction}
                      submitLabel="Refresh DUPR rating"
                      pendingText="Checking…"
                      submitClassName="btn btn-outline btn-sm"
                    />
                    <ActionForm
                      action={disconnectDuprAction}
                      submitLabel="Disconnect DUPR account"
                      pendingText="Disconnecting…"
                      submitClassName="btn btn-ghost btn-sm"
                      confirmTitle="Disconnect DUPR account?"
                      confirmMessage="Your results will no longer be sent with your DUPR ID, and your DUPR rating will be removed from your profile."
                      confirmLabel="Disconnect"
                    />
                  </div>
                </>
              ) : (
                <>
                  <p className="small muted" style={{ lineHeight: 1.55 }}>
                    Connect your DUPR account to show your official DUPR rating and let organizers send your match results to DUPR.
                    You sign in on DUPR&apos;s own page. Typed DUPR IDs are not accepted because DUPR requires this sign-in.
                  </p>
                  <div className="mt-2">
                    <DuprConnect ssoUrl={setup.ssoUrl} allowedOrigins={setup.allowedOrigins} />
                  </div>
                </>
              )}
            </div>
          ) : null}

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Player details</span>
                <h3 style={{ marginTop: 3 }}>Club ratings, style & bio</h3>
              </div>
              <span className="small muted">Visible on your public profile</span>
            </div>

            <ActionForm action={updateProfileAction} submitLabel="Save profile" pendingText="Saving…">
              <div className="form-grid">
                <div className="field span-2">
                  <label className="label" htmlFor="headline">
                    <span>Headline</span>
                    <span className="opt">Up to 110 characters</span>
                  </label>
                  <input className="input" id="headline" name="headline" maxLength={110} defaultValue={p?.headline || ""} placeholder="e.g. Left-side doubles player who loves a third-shot drop" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="city">City</label>
                  <input className="input" id="city" name="city" maxLength={60} defaultValue={p?.city || ""} placeholder="Brooklyn" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="state">State / region</label>
                  <input className="input" id="state" name="state" maxLength={30} defaultValue={p?.state || ""} placeholder="NY" />
                </div>

                <div className="field">
                  <label className="label" htmlFor="duprDoubles">
                    <span>Club doubles rating</span>
                    <span className="opt">Shown when no DUPR account is connected</span>
                  </label>
                  <input className="input" id="duprDoubles" name="duprDoubles" type="number" step="0.01" min="1.5" max="8" defaultValue={p?.duprDoubles ?? ""} placeholder="3.75" />
                  <span className="hint">{doublesHint}</span>
                </div>
                <div className="field">
                  <label className="label" htmlFor="duprSingles">
                    <span>Club singles rating</span>
                    <span className="opt">Optional</span>
                  </label>
                  <input className="input" id="duprSingles" name="duprSingles" type="number" step="0.01" min="1.5" max="8" defaultValue={p?.duprSingles ?? ""} placeholder="3.50" />
                  <span className="hint">Shown on your profile as a club rating when no DUPR account is connected.</span>
                </div>
                <div className="field">
                  <label className="label" htmlFor="duprReliability">
                    <span>Club reliability</span>
                    <span className="opt">Percent</span>
                  </label>
                  <input
                    className="input"
                    id="duprReliability"
                    name="duprReliability"
                    type="number"
                    step="1"
                    min="0"
                    max="100"
                    defaultValue={p?.duprReliability != null ? Math.round(p.duprReliability * 100) : ""}
                    placeholder="85"
                  />
                  <span className="hint">How confident you are in the rating, 0–100%.</span>
                </div>
                <div className="field">
                  <label className="label" htmlFor="skillLevel">Self-rated skill level</label>
                  <select className="select" id="skillLevel" name="skillLevel" defaultValue={p?.skillLevel || "3.5"}>
                    {SKILLS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="handedness">
                    <span>Handedness</span>
                    <span className="opt">Optional</span>
                  </label>
                  <select className="select" id="handedness" name="handedness" defaultValue={p?.handedness || ""}>
                    <option value="">Prefer not to say</option>
                    <option value="Right">Right-handed</option>
                    <option value="Left">Left-handed</option>
                    <option value="Both">Ambidextrous</option>
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="yearsPlaying">
                    <span>Years playing</span>
                    <span className="opt">Optional</span>
                  </label>
                  <input className="input" id="yearsPlaying" name="yearsPlaying" type="number" step="1" min="0" max="70" defaultValue={p?.yearsPlaying ?? ""} placeholder="3" />
                </div>
                <div className="field">
                  <label className="label" htmlFor="preferredFormats">Preferred format</label>
                  <select className="select" id="preferredFormats" name="preferredFormats" defaultValue={p?.preferredFormats || "Doubles"}>
                    {FORMATS.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>

                <div className="field span-2">
                  <label className="label" htmlFor="bio">
                    <span>Bio</span>
                    <span className="opt">Up to 1400 characters</span>
                  </label>
                  <textarea className="textarea" id="bio" name="bio" rows={4} maxLength={1400} defaultValue={p?.bio || ""} placeholder="Tell players about your game, favourite shots, or what you are looking for in a team." />
                </div>
                <label className="check span-2">
                  <input type="checkbox" name="lookingForPartner" defaultChecked={p?.lookingForPartner ?? false} />
                  <span>
                    <strong>Looking for a partner or team.</strong> Show a badge on your public profile and in club member lists so captains can find you.
                  </span>
                </label>
              </div>
            </ActionForm>
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Public preview</span>
            <div className="row mt-2" style={{ alignItems: "flex-start" }}>
              <Avatar person={user} size="lg" />
              <div className="grow">
                <strong style={{ display: "block", fontFamily: "var(--font-display)", fontSize: 19, letterSpacing: "-0.02em" }}>{fullName(user)}</strong>
                <span className="small muted">@{user.username}</span>
              </div>
            </div>
            <p className="small muted mt-2" style={{ lineHeight: 1.5 }}>{p?.headline || "No headline yet."}</p>
            <div className="rating-grid mt-3">
              <div className="rating-box">
                <span>{duprConn ? "DUPR doubles" : "Club doubles"}</span>
                <strong>{(duprConn ? duprConn.doublesRating : p?.duprDoubles)?.toFixed(2) ?? "—"}</strong>
              </div>
              <div className="rating-box">
                <span>{duprConn ? "DUPR singles" : "Club singles"}</span>
                <strong>{(duprConn ? duprConn.singlesRating : p?.duprSingles)?.toFixed(2) ?? "—"}</strong>
              </div>
              <div className="rating-box">
                <span>Skill</span>
                <strong>{p?.skillLevel || "—"}</strong>
              </div>
            </div>
            {p?.bio ? <p className="small muted mt-3" style={{ lineHeight: 1.55, whiteSpace: "pre-line" }}>{p.bio}</p> : null}
            <Link href={publicHref} className="btn btn-outline btn-sm btn-block mt-3">
              Open public profile
            </Link>
          </div>

          <div className="side-box">
            <span className="eyebrow">How it is used</span>
            <ul className="tick-list mt-2">
              {usageItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
              <li>Your email and phone are never shown on your public profile.</li>
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
