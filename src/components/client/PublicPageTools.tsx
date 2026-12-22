"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "react-qr-code";
import { Check, Copy, Share2, X } from "lucide-react";
import { cn } from "@/lib/format";

const LIVE_INTERVAL_MS = 10_000;
const IDLE_INTERVAL_MS = 60_000;
// Ignore a second refresh trigger (for example focus right after returning to the tab).
const MIN_REFRESH_GAP_MS = 2_000;

/**
 * Public event pages: keep scores fresh without a reload and offer a QR share
 * panel for the current page. Refreshes every 10 seconds while the event is
 * live and every 60 seconds otherwise. Pauses while the tab is hidden and
 * refreshes when the tab becomes visible or gets focus.
 */
export function PublicPageTools({ live }: { live: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const lastRefresh = useRef(0);
  const copyTimer = useRef<number | null>(null);

  const refresh = useCallback(() => {
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    const now = Date.now();
    if (now - lastRefresh.current < MIN_REFRESH_GAP_MS) return;
    lastRefresh.current = now;
    router.refresh();
  }, [router]);

  useEffect(() => {
    const intervalMs = live ? LIVE_INTERVAL_MS : IDLE_INTERVAL_MS;
    let timer: number | undefined;
    const stop = () => {
      if (timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };
    const start = () => {
      stop();
      timer = window.setInterval(refresh, intervalMs);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refresh();
        start();
      } else {
        stop();
      }
    };
    const onFocus = () => refresh();

    lastRefresh.current = Date.now();
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [live, refresh]);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function openShare() {
    setUrl(window.location.href);
    setCopied("idle");
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setCopied("idle");
  }

  async function copyLink() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const field = document.createElement("textarea");
        field.value = url;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.left = "-9999px";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        ok = document.execCommand("copy");
        document.body.removeChild(field);
      } catch {
        ok = false;
      }
    }
    setCopied(ok ? "copied" : "failed");
    if (ok) {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied("idle"), 2500);
    }
  }

  return (
    <>
      <div className="public-tools">
        <span className={cn("public-tools-status", live && "is-live")}>
          <span className="public-tools-dot" aria-hidden="true" />
          {live ? "Live · updates every 10 seconds" : "Updates every 60 seconds"}
        </span>
        <button type="button" className="btn btn-outline btn-sm" onClick={openShare}>
          <Share2 size={14} /> Share
        </button>
      </div>

      {open ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Share this page"
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div className="modal share-modal">
            <div className="row-between" style={{ alignItems: "flex-start", gap: 10 }}>
              <div>
                <h3>Share this page</h3>
                <p className="share-lead">Scan the code with a phone camera, or copy the link and send it.</p>
              </div>
              <button type="button" className="btn btn-outline btn-sm" aria-label="Close share panel" onClick={close}>
                <X size={14} />
              </button>
            </div>

            {url ? (
              <div className="share-qr">
                <QRCode value={url} size={196} level="M" title={`QR code for ${url}`} />
              </div>
            ) : null}

            <div className="share-link-row">
              <input
                className="input"
                readOnly
                value={url}
                aria-label="Page link"
                onFocus={(event) => event.currentTarget.select()}
              />
              <button type="button" className="btn btn-primary" onClick={() => void copyLink()} aria-live="polite">
                {copied === "copied" ? <Check size={15} /> : <Copy size={15} />}
                {copied === "copied" ? "Copied" : "Copy link"}
              </button>
            </div>
            {copied === "failed" ? (
              <p role="alert" className="share-error">
                Could not copy. Touch and hold the link and copy it by hand.
              </p>
            ) : null}

            <p className="tiny muted share-note">
              This page updates by itself: {live ? "every 10 seconds while the event is live" : "every 60 seconds"}. It pauses while the tab is hidden. Keep
              the page open on your phone to follow scores.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={close}>
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
