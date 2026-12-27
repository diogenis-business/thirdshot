"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** A pool table with this many matches or more starts with its match list collapsed. */
export const POOL_MATCHES_COLLAPSE_AT = 10;

/**
 * Pool table card: header, standings table and the match list under it.
 * A long match list (10 or more matches) starts collapsed. The header button
 * reads "Show N Matches" and expands the list; it then reads "Hide N Matches".
 * Short lists always show their matches and have no button.
 */
export function PoolMatchesToggle({
  title,
  subtitle,
  matchCount,
  table,
  matches,
}: {
  title: string;
  subtitle: string;
  matchCount: number;
  /** The standings table, rendered on the server. */
  table: ReactNode;
  /** The match cards, rendered on the server. */
  matches: ReactNode;
}) {
  const collapsible = matchCount >= POOL_MATCHES_COLLAPSE_AT;
  const [open, setOpen] = useState(!collapsible);
  const listId = useId();

  return (
    <>
      <div className="bracket-head">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        {collapsible ? (
          <button
            type="button"
            className="btn btn-outline btn-sm pool-toggle"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Hide" : "Show"} {matchCount} Matches
            <ChevronDown size={15} aria-hidden="true" className={`pool-toggle-chevron${open ? " open" : ""}`} />
          </button>
        ) : null}
      </div>
      {table}
      <div id={listId} hidden={!open}>
        <div className="bracket-scroll" style={{ paddingTop: 14 }}>
          <div className="match-list">{matches}</div>
        </div>
      </div>
    </>
  );
}
