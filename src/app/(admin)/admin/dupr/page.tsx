import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { Badge, PageHead } from "@/components/ui";
import { ActionForm } from "@/components/client/ActionForm";
import { registerDuprWebhookAction, subscribeDuprPlayersAction } from "@/app/actions/dupr";
import { hasPremiumEntitlement } from "@/lib/dupr";
import { ENTITLEMENT_MAX_AGE_MS, loadDuprAdminData } from "@/lib/dupr-server";

export const metadata = { title: "Admin · DUPR" };

export default async function AdminDuprPage() {
  await requirePlatformAdmin();
  const data = await loadDuprAdminData();
  const webhookCurrent = !!data.webhook && data.webhook.webhookUrl === data.configuredWebhookUrl;
  const now = Date.now();

  return (
    <>
      <PageHead
        eyebrow="Platform admin · DUPR"
        title="DUPR integration"
        description="Connection state, rating webhook and player links for the DUPR partner API."
      />

      {!data.configured ? (
        <div className="alert alert-warning mb-3" role="status">
          <span>
            <strong>DUPR is off.</strong> Add these project environment variables, then redeploy: <code>DUPR_ENABLED=true</code>,{" "}
            <code>DUPR_CLIENT_KEY</code> and <code>DUPR_CLIENT_SECRET</code>. Optional: <code>DUPR_ENV=prod</code> (default is UAT),{" "}
            <code>DUPR_TOKEN_KEY</code> (encrypts saved player tokens; 64 hex characters or Base64 of 32 bytes) and{" "}
            <code>DUPR_WEBHOOK_URL</code> (default is <code>APP_URL</code> + <code>/api/dupr/webhook</code>). The demo site stays
            off while <code>DEMO_DATA=true</code>.
          </span>
        </div>
      ) : null}

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Partner setup</span>
                <h3 style={{ marginTop: 3 }}>Rating webhook</h3>
              </div>
              <Badge tone={webhookCurrent ? "green" : "neutral"}>{webhookCurrent ? "Registered" : "Not registered"}</Badge>
            </div>
            <div className="stack-sm small">
              <div>
                <strong>Environment:</strong> {data.env === "prod" ? "Production" : data.env === "uat" ? "UAT (test)" : "Off"}
              </div>
              <div>
                <strong>Webhook URL:</strong>{" "}
                {data.configuredWebhookUrl ? <code>{data.configuredWebhookUrl}</code> : "Not set. Add APP_URL or DUPR_WEBHOOK_URL."}
              </div>
              <div>
                <strong>Last registration:</strong>{" "}
                {data.webhook ? `${fmtDateTime(new Date(data.webhook.registeredAt))} (${data.webhook.webhookUrl})` : "Never registered"}
              </div>
            </div>
            <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>
              DUPR calls this URL during registration and expects <code>200 OK</code>. This site answers 200 on GET and POST{" "}
              <code>/api/dupr/webhook</code>. Register the webhook once per environment, then request fresh ratings for connected
              players. A player who connects later is subscribed automatically.
            </p>
            <div className="row-wrap mt-2" style={{ gap: 8 }}>
              {data.configured && data.configuredWebhookUrl ? (
                <ActionForm
                  action={registerDuprWebhookAction}
                  submitLabel={webhookCurrent ? "Register webhook again" : "Register webhook"}
                  pendingText="Registering…"
                  submitClassName="btn btn-primary btn-sm"
                />
              ) : null}
              {data.configured && data.counts.connected > 0 ? (
                <ActionForm
                  action={subscribeDuprPlayersAction}
                  submitLabel="Request fresh ratings for connected players"
                  pendingText="Subscribing…"
                  submitClassName="btn btn-outline btn-sm"
                />
              ) : null}
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div>
                <span className="eyebrow">Connected players</span>
                <h3 style={{ marginTop: 3 }}>DUPR accounts</h3>
              </div>
              <span className="small muted">{data.counts.connected} connected</span>
            </div>
            {data.connections.length === 0 ? (
              <p className="small muted">
                No player has connected a DUPR account yet. A player connects from <Link href="/profile" className="link">Profile</Link>.
              </p>
            ) : (
              <div className="table-wrap" style={{ boxShadow: "none" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th>DUPR ID</th>
                      <th className="num">Doubles</th>
                      <th className="num">Singles</th>
                      <th>Rating updates</th>
                      <th>Last update</th>
                      <th>Saved entitlements</th>
                      <th>Entitlements checked</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.connections.map((row) => {
                      const entitlementsStale =
                        !!row.entitlements &&
                        !!row.entitlementsFetchedAt &&
                        now - row.entitlementsFetchedAt.getTime() > ENTITLEMENT_MAX_AGE_MS;
                      return (
                      <tr key={row.userId}>
                        <td>
                          <strong>{row.name}</strong>
                          <div className="tiny muted">@{row.username}</div>
                        </td>
                        <td className="mono small">{row.duprId}</td>
                        <td className="num">{row.doublesRating != null ? row.doublesRating.toFixed(2) : "—"}</td>
                        <td className="num">{row.singlesRating != null ? row.singlesRating.toFixed(2) : "—"}</td>
                        <td>
                          <Badge tone={row.webhookSubscribed ? "green" : "neutral"}>
                            {row.webhookSubscribed ? "Subscribed" : "Not subscribed"}
                          </Badge>
                        </td>
                        <td className="small muted nowrap">{row.lastSyncedAt ? fmtDateTime(row.lastSyncedAt) : "—"}</td>
                        <td className="small">
                          {row.entitlements ? (
                            <>
                              {hasPremiumEntitlement(row.entitlements) ? (
                                <Badge tone="lime">DUPR+</Badge>
                              ) : null}
                              {entitlementsStale ? <Badge tone="amber">Stale</Badge> : null}
                              <div>
                                <span className="muted">Tournaments:</span>{" "}
                                {row.entitlements.tournaments.length > 0 ? row.entitlements.tournaments.join(", ") : "—"}
                              </div>
                              <div>
                                <span className="muted">Merchandise:</span>{" "}
                                {row.entitlements.merchandise.length > 0 ? row.entitlements.merchandise.join(", ") : "—"}
                              </div>
                            </>
                          ) : (
                            <span className="muted">Not saved</span>
                          )}
                        </td>
                        <td className="small muted nowrap">{row.entitlementsFetchedAt ? fmtDateTime(row.entitlementsFetchedAt) : "—"}</td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <aside className="detail-side">
          <div className="side-box">
            <span className="eyebrow">Match results</span>
            <h3 style={{ marginTop: 4 }}>Submissions</h3>
            <div className="rating-grid mt-2">
              <div className="rating-box">
                <span>Sent</span>
                <strong>{data.counts.submitted}</strong>
              </div>
              <div className="rating-box">
                <span>Failed</span>
                <strong>{data.counts.failed}</strong>
              </div>
              <div className="rating-box">
                <span>Players</span>
                <strong>{data.counts.connected}</strong>
              </div>
            </div>
            <p className="small muted mt-2" style={{ lineHeight: 1.55 }}>
              Organizers send results from the DUPR tab of a tournament or a league. Each event has its own switch, off by default.
            </p>
          </div>

          <div className="side-box">
            <span className="eyebrow">Partner checklist</span>
            <ol className="tick-list mt-2" style={{ listStyle: "decimal", paddingLeft: 18 }}>
              <li>A player connects from Profile. DUPR shows its consent screen in the iframe.</li>
              <li>Register the webhook above. Ratings then update from DUPR webhooks.</li>
              <li>Turn on &quot;Send results to DUPR&quot; on a tournament or league and enter a score.</li>
              <li>Send the compliance summary, platform link and test accounts to tech@mydupr.com for production keys.</li>
            </ol>
          </div>

          <div className="side-box">
            <span className="eyebrow">Support</span>
            <p className="small muted mt-1" style={{ lineHeight: 1.55 }}>
              Players and organizers can reach support for match disputes through the{" "}
              <Link href="/contact" className="link">contact page</Link>. Each DUPR result row also links to it.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
