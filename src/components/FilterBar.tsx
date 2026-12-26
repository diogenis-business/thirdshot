"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import type { ChangeEvent } from "react";
import DateField from "@/components/client/DateField";
import LocationField from "@/components/client/LocationField";
import { cn } from "@/lib/format";

export type FilterField =
  | { type: "search"; name: string; id: string; label: string; defaultValue?: string; placeholder?: string }
  | {
      type: "select";
      name: string;
      id: string;
      label: string;
      defaultValue?: string;
      /** Full option list, including the "All ..." option (value "") when there is one. */
      options: Array<{ value: string; label: string }>;
    }
  | { type: "date"; name: string; id: string; label: string; defaultValue?: string; placeholder?: string }
  | { type: "location"; name: string; id: string; label: string; defaultValue?: string; defaultNear?: string; placeholder?: string }
  | { type: "static"; label: string; text: string };

export type FilterCount = { shown: number; total?: number; one: string; many: string };

type Props = {
  action: string;
  fields: FilterField[];
  /** Column layout: "two" (2 fields), "four" (3 fields), "six" (5 fields). Defaults from the field count. */
  layout?: "two" | "four" | "six";
  role?: "search";
  submitLabel?: string;
  /** Extra hidden values sent with the form, e.g. the active view tab. */
  hidden?: Record<string, string>;
  /** Target of the Clear link. Defaults to the action path. */
  clearHref?: string;
  /** True when a filter is set. Defaults to true when any field has a value. */
  active?: boolean;
  /** Result count shown under the bar while a filter is set. */
  count?: FilterCount;
};

const layoutFor = (count: number): Props["layout"] => (count === 2 ? "two" : count === 3 ? "four" : count === 5 ? "six" : undefined);

function resultText(count: FilterCount) {
  if (count.total != null) return `Showing ${count.shown} of ${count.total} ${count.total === 1 ? count.one : count.many}.`;
  return `${count.shown} ${count.shown === 1 ? `${count.one} matches` : `${count.many} match`} your filters.`;
}

/** Shared filter bar for list pages. A plain GET form: dropdowns apply as soon as they change, other fields apply with the button or Enter. */
export function FilterBar({ action, fields, layout = layoutFor(fields.length), role = "search", submitLabel = "Filter", hidden, clearHref, active, count }: Props) {
  const hasValue = fields.some((f) => f.type !== "static" && !!f.defaultValue);
  const isActive = active ?? hasValue;
  const clearTarget = clearHref ?? action;

  function applyOnChange(event: ChangeEvent<HTMLSelectElement>) {
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <div className="filter-panel">
      <form method="get" action={action} className={cn("search-bar", layout)} role={role}>
        {hidden
          ? Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)
          : null}
        {fields.map((f) => (
          <div className="search-cell" key={f.type === "static" ? `static-${f.label}` : f.id}>
            <label htmlFor={f.type === "static" ? undefined : f.id}>{f.label}</label>
            {f.type === "search" ? (
              <input id={f.id} name={f.name} type="search" defaultValue={f.defaultValue} placeholder={f.placeholder} />
            ) : f.type === "select" ? (
              <select id={f.id} name={f.name} defaultValue={f.defaultValue} onChange={applyOnChange}>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : f.type === "date" ? (
              <DateField id={f.id} name={f.name} defaultValue={f.defaultValue} placeholder={f.placeholder} />
            ) : f.type === "location" ? (
              <LocationField id={f.id} name={f.name} defaultValue={f.defaultValue} defaultNear={f.defaultNear} placeholder={f.placeholder} />
            ) : (
              <div style={{ fontSize: 14, fontWeight: 600, padding: "2px 0" }}>{f.text}</div>
            )}
          </div>
        ))}
        <div className="search-submit">
          {isActive ? (
            <Link href={clearTarget} className="btn btn-ghost btn-sm filter-clear">
              Clear
            </Link>
          ) : null}
          <button type="submit" className="btn btn-primary">
            <Search size={16} /> {submitLabel}
          </button>
        </div>
      </form>
      {isActive && count ? <p className="filter-result">{resultText(count)}</p> : null}
    </div>
  );
}
