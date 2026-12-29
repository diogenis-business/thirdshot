"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

function parseMessage(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
}

/**
 * Opens DUPR's sign-in page in an iframe inside a dialog. DUPR posts the player's tokens to this
 * window; the tokens go straight to /api/dupr/sso, which checks them with DUPR and saves the link.
 */
export function DuprConnect({ ssoUrl, allowedOrigins }: { ssoUrl: string; allowedOrigins: string[] }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const allowed = new Set(allowedOrigins);
    function onMessage(event: MessageEvent) {
      if (!allowed.has(event.origin)) return;
      if (busyRef.current) return;
      const outer = parseMessage(event.data);
      if (!outer) return;
      const inner =
        outer.data && typeof outer.data === "object" ? (outer.data as Record<string, unknown>) : outer;
      const token = inner.userToken ?? inner.accessToken ?? inner.token;
      if (typeof token !== "string" || token.length < 20) return;
      const refresh = inner.refreshToken ?? inner.refresh_token;

      busyRef.current = true;
      setBusy(true);
      setError(null);
      fetch("/api/dupr/sso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userToken: token,
          refreshToken: typeof refresh === "string" && refresh.trim() ? refresh : null,
        }),
      })
        .then(async (response) => {
          const payload = (await response.json().catch(() => null)) as { error?: string } | null;
          if (!response.ok) throw new Error(payload?.error || "Could not connect your DUPR account. Try again.");
          window.location.reload();
        })
        .catch((err: unknown) => {
          busyRef.current = false;
          setBusy(false);
          setError(err instanceof Error ? err.message : "Could not connect your DUPR account. Try again.");
        });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [open, allowedOrigins]);

  return (
    <>
      <button
        type="button"
        id="dupr-connect"
        className="btn btn-primary btn-sm"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      >
        Connect DUPR account
      </button>
      {open ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !busy) setOpen(false);
          }}
        >
          <div className="modal dupr-modal" role="dialog" aria-modal="true" aria-label="Connect DUPR account">
            <div className="card-head" style={{ marginBottom: 10 }}>
              <div>
                <span className="eyebrow">DUPR</span>
                <h3 style={{ marginTop: 3 }}>Connect your DUPR account</h3>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" aria-label="Close" disabled={busy} onClick={() => setOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <p className="small muted" style={{ marginBottom: 10, lineHeight: 1.5 }}>
              Sign in on DUPR&apos;s secure page inside this window. ThirdShot never sees your DUPR password. After you sign in,
              the window closes and your DUPR rating appears on your profile.
            </p>
            <iframe src={ssoUrl} title="DUPR sign in" className="dupr-frame" allow="payment" />
            {busy ? (
              <p className="small muted" role="status" style={{ marginTop: 10 }}>
                Saving your DUPR connection…
              </p>
            ) : null}
            {error ? (
              <p className="small dupr-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
