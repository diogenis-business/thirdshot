"use client";

import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";

/**
 * "Subscribe to calendar" link for a club. On iPhone and iPad it opens the Calendar app so the
 * club's calendar is added as a subscription. Elsewhere it downloads the calendar file.
 */
export function CalendarSubscribe({ slug, className }: { slug: string; className?: string }) {
  const path = `/api/clubs/${encodeURIComponent(slug)}/calendar.ics`;
  const [href, setHref] = useState(path);

  useEffect(() => {
    const ua = navigator.userAgent || "";
    const appleMobile =
      /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (appleMobile) setHref(`webcal://${window.location.host}${path}`);
  }, [path]);

  return (
    <a className={className ?? "btn btn-outline btn-sm btn-block mt-2"} href={href}>
      <CalendarPlus size={15} /> Subscribe to calendar
    </a>
  );
}
