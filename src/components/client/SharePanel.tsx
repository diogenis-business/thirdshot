"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "react-qr-code";
import { Check, Copy, Share2, X } from "lucide-react";

/**
 * Share panel with a QR code and a copy-link button. Used when the device has no native
 * share sheet (mostly desktop browsers).
 */
export function SharePanel({ url, note, onClose }: { url: string; note?: string; onClose: () => void }) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimer = useRef<number | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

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

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Share this page"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal share-modal">
        <button type="button" className="share-close" aria-label="Close share panel" onClick={onClose}>
          <X size={16} />
        </button>
        <div className="empty-icon">
          <Share2 size={20} />
        </div>
        <h3>Share this page</h3>
        <p className="share-lead">Scan the code with a phone camera, or copy the link and send it.</p>

        {url ? (
          <div className="share-qr">
            <QRCode value={url} size={196} level="M" title={`QR code for ${url}`} />
          </div>
        ) : null}

        <div className="share-link-row">
          <input className="input" readOnly value={url} aria-label="Page link" onFocus={(event) => event.currentTarget.select()} />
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

        {note ? <p className="tiny muted share-note">{note}</p> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
