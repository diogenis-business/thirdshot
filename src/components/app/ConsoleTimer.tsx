"use client";

import { useEffect, useState } from "react";
import { fmtElapsed } from "@/lib/match-console";

/** Court timer: minutes since the match went live, ticking while the page stays open. */
export function ElapsedTimer({ startedAt, initialMinutes }: { startedAt: string; initialMinutes: number }) {
  const [minutes, setMinutes] = useState(Math.max(0, Math.floor(initialMinutes)));
  useEffect(() => {
    const start = new Date(startedAt).getTime();
    if (Number.isNaN(start)) return;
    const tick = () => setMinutes(Math.max(0, Math.floor((Date.now() - start) / 60000)));
    tick();
    const id = setInterval(tick, 10000);
    return () => clearInterval(id);
  }, [startedAt]);
  return <>{fmtElapsed(minutes)}</>;
}
