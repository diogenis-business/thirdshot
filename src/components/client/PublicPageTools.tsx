"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Share2 } from "lucide-react";
import { cn } from "@/lib/format";
import { SharePanel } from "@/components/client/SharePanel";

const LIVE_INTERVAL_MS = 10_000;
const IDLE_INTERVAL_MS = 60_000;
// Ignore a second refresh trigger (for example focus right after returning to the tab).
const MIN_REFRESH_GAP_MS = 2_000;

/**
 * Public event pages: keep scores fresh without a reload and offer a share panel for the
 * current page. On phones and tablets the Share button opens the device share sheet first.
 * Refreshes every 10 seconds while the event is live and every 60 seconds otherwise. Pauses
 * while the tab is hidden and refreshes when the tab becomes visible or gets focus.
 */
export function PublicPageTools({ live }: { live: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const lastRefresh = useRef(0);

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

  async function openShare() {
    const href = window.location.href;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: document.title, url: href });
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
      <div className="public-tools">
        <span className={cn("public-tools-status", live && "is-live")}>
          <span className="public-tools-dot" aria-hidden="true" />
          {live ? "Live · updates every 10 seconds" : "Updates every 60 seconds"}
        </span>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void openShare()}>
          <Share2 size={14} /> Share
        </button>
      </div>

      {url ? (
        <SharePanel
          url={url}
          note={`This page updates by itself: ${live ? "every 10 seconds while the event is live" : "every 60 seconds"}. It pauses while the tab is hidden. Keep the page open on your phone to follow scores.`}
          onClose={() => setUrl(null)}
        />
      ) : null}
    </>
  );
}
