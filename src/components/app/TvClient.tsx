"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Expand, Minimize2 } from "lucide-react";

/** TV board refresh: read the board again every few seconds while the page is visible. */
export function TvRefresh({ intervalMs = 5000 }: { intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== "hidden") router.refresh();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [router, intervalMs]);
  return null;
}

/** Full-screen button for the console TV mode (needs a click, so it runs in the browser). */
export function TvFullscreenButton() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const sync = () => setOn(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    sync();
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  async function toggle() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Full screen is not allowed in this browser or frame. The board still fills the tab.
    }
  }
  return (
    <button type="button" onClick={() => void toggle()} className="tv-hbtn">
      {on ? <Minimize2 size={15} /> : <Expand size={15} />}
      {on ? "Exit full screen" : "Full screen"}
    </button>
  );
}
