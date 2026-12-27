"use client";

import Link from "next/link";
import { Search, X } from "lucide-react";
import { useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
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
      /** Value that is not a filter (for example the default sort). It gets no chip and stays out of remove links. */
      inactiveValue?: string;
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

/** Search field with our own round clear button in place of the browser's default "x". */
function SearchInput({ id, name, defaultValue, placeholder }: { id: string; name: string; defaultValue?: string; placeholder?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [hasText, setHasText] = useState(!!defaultValue);

  function clear() {
    if (inputRef.current) inputRef.current.value = "";
    setHasText(false);
    inputRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Chrome clears a search field on Escape; keep our button in step with it.
    if (event.key === "Escape" && event.currentTarget.value) {
      event.preventDefault();
      clear();
    }
  }

  return (
    <div className={cn("search-input", hasText && "has-clear")}>
      <input
        ref={inputRef}
        id={id}
        name={name}
        type="search"
        defaultValue={defaultValue}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => setHasText(e.target.value !== "")}
        onKeyDown={onKeyDown}
      />
      {hasText ? (
        <button type="button" className="search-clear-x" aria-label="Clear search text" onClick={clear}>
          <X size={13} strokeWidth={2.5} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

function resultText(count: FilterCount) {
  if (count.total != null) return `Showing ${count.shown} of ${count.total} ${count.total === 1 ? count.one : count.many}.`;
  return `${count.shown} ${count.shown === 1 ? `${count.one} matches` : `${count.many} match`} your filters.`;
}

/** True when a field holds a filter value that the user can remove. */
function isFilterSet(f: FilterField): f is Exclude<FilterField, { type: "static" }> {
  if (f.type === "static") return false;
  const value = (f.defaultValue ?? "").trim();
  if (!value) return false;
  if (f.type === "select" && f.inactiveValue !== undefined && value === f.inactiveValue) return false;
  return true;
}

/** 2027-01-15 to "Jan 15, 2027". Other text is returned as is. */
function chipDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Short text shown on a chip: the option name for dropdowns, a readable date for dates, the raw text otherwise. */
function chipValue(f: Exclude<FilterField, { type: "static" }>) {
  const value = (f.defaultValue ?? "").trim();
  if (f.type === "select") return (f.options.find((o) => o.value === value)?.label ?? value).replace(/\s*\(\d+\)$/, "");
  if (f.type === "date") return chipDate(value);
  return value;
}

/** Shared filter bar for list pages. A plain GET form: dropdowns apply as soon as they change, other fields apply with the button or Enter. */
export function FilterBar({ action, fields, layout = layoutFor(fields.length), role = "search", submitLabel = "Filter", hidden, clearHref, active, count }: Props) {
  const hasValue = fields.some((f) => f.type !== "static" && !!f.defaultValue);
  const isActive = active ?? hasValue;
  const clearTarget = clearHref ?? action;

  // One chip per set filter. Its link is the same page with that filter (and the page number) removed.
  const chips = fields.filter(isFilterSet).map((f) => {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(hidden ?? {})) if (value) params.set(name, value);
    for (const other of fields) {
      if (other === f || !isFilterSet(other)) continue;
      params.set(other.name, (other.defaultValue ?? "").trim());
      if (other.type === "location" && other.defaultNear) params.set("near", other.defaultNear);
    }
    const query = params.toString();
    return { key: f.id, label: f.label, value: chipValue(f), removeHref: `${action}${query ? `?${query}` : ""}` };
  });

  function applyOnChange(event: ChangeEvent<HTMLSelectElement>) {
    event.currentTarget.form?.requestSubmit();
  }

  return (
    <div className={cn("filter-panel", layout)}>
      <form method="get" action={action} className={cn("search-bar", layout)} role={role}>
        {hidden
          ? Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)
          : null}
        {fields.map((f) => (
          <div className="search-cell" key={f.type === "static" ? `static-${f.label}` : f.id}>
            <label htmlFor={f.type === "static" ? undefined : f.id}>{f.label}</label>
            {f.type === "search" ? (
              <SearchInput id={f.id} name={f.name} defaultValue={f.defaultValue} placeholder={f.placeholder} />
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
      {chips.length > 0 ? (
        <div className="filter-chips" aria-label="Active filters">
          {chips.map((chip) => (
            <Link key={chip.key} href={chip.removeHref} className="filter-chip" aria-label={`Remove ${chip.label} filter: ${chip.value}`}>
              <span className="filter-chip-label">{chip.label}:</span>
              <span className="filter-chip-text">{chip.value}</span>
              <span className="filter-chip-x" aria-hidden="true">
                <X size={13} strokeWidth={2.5} />
              </span>
            </Link>
          ))}
        </div>
      ) : null}
      {isActive && count ? (
        <p className="filter-result">
          <span>{resultText(count)}</span>
          <Link href={clearTarget} className="filter-clear-under">
            Clear filters
          </Link>
        </p>
      ) : null}
      {isActive && !count ? (
        <p className="filter-result filter-clear-line">
          <Link href={clearTarget} className="filter-clear-under">
            Clear filters
          </Link>
        </p>
      ) : null}
    </div>
  );
}
