"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";
import { SharePanel } from "@/components/client/SharePanel";
import { cn } from "@/lib/format";

/**
 * "Share this screen" button. On phones and tablets it opens the device share sheet with the
 * exact page you are on (tab, filters and all). Elsewhere it opens a panel with a QR code and
 * a copy-link button.
 */
export function ShareButton({ title, className }: { title?: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);

  async function share() {
    const href = window.location.href;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share(title ? { title, url: href } : { url: href });
        return;
      } catch (error) {
        // The user closed the share sheet: nothing more to do.
        if ((error as { name?: string } | null)?.name === "AbortError") return;
      }
    }
    setUrl(href);
  }

  return (
    <>
      <button type="button" className={cn("btn btn-ghost-light btn-sm", className)} onClick={() => void share()}>
        <Share2 size={14} /> Share
      </button>
      {url ? <SharePanel url={url} onClose={() => setUrl(null)} /> : null}
    </>
  );
}
