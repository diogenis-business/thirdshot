"use client";

import { useEffect } from "react";

/**
 * Counts one public view of an event page for the organizer's marketing dashboard.
 * It sends one small request to /api/track/view after the page loads. No cookies are set.
 */
export function ViewBeacon({ type, id }: { type: "TOURNAMENT" | "LEAGUE"; id: string }) {
  useEffect(() => {
    const timer = setTimeout(() => {
      fetch("/api/track/view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id }),
        keepalive: true,
      }).catch(() => null);
    }, 500);
    return () => clearTimeout(timer);
  }, [type, id]);
  return null;
}
