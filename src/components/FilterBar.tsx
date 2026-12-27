"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState, useTransition, type ChangeEvent, type CompositionEvent, type KeyboardEvent } from "react";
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

// Pause in typing before the keyword applies by itself.
const AUTO_APPLY_MS = 450;

/** Search field with our own round clear button in place of the browser's default "x".
 *  After a short pause in typing, the form applies itself and the URL updates in place. */
function SearchInput({ id, name, defaultValue, placeholder }: { id: string; name: string; defaultValue?: string; placeholder?: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [hasText, setHasText] = useState(!!defaultValue);
  const timerRef = useRef<number | null>(null);
  // Last keyword value sent to the URL (or set by the server), so we do not apply the same text twice.
  const appliedRef = useRef(defaultValue ?? "");
  const [isPending, startTransition] = useTransition();
  // True while a keyword navigation is running; only one runs at a time.
  const navigatingRef = useRef(false);
  // Newest keyword typed while a navigation runs, sent as soon as that navigation ends.
  const pendingRef = useRef<string | null>(null);

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  /** Send the form to the URL for one keyword value. Call only when no other keyword navigation is running. */
  function startNavigation(value: string) {
    const input = inputRef.current;
    const form = input?.closest("form");
    if (!input || !form) return;
    const params = new URLSearchParams();
    for (const [key, raw] of new FormData(form).entries()) {
      if (typeof raw !== "string" || raw === "") continue;
      params.set(key, raw);
    }
    const query = params.toString();
    const base = form.getAttribute("action") ?? "";
    pendingRef.current = null;
    appliedRef.current = value;
    navigatingRef.current = true;
    startTransition(() => router.replace(`${base}${query ? `?${query}` : ""}`, { scroll: false }));
  }

  /** Apply the whole form after a pause, the same way the Search button would, but without a page reload.
   *  A newer keyword typed while a navigation is still running waits for it to end, so a slow older
   *  response can never replace the result for the newest keyword. */
  function scheduleApply(value: string) {
    clearTimer();
    if (value === appliedRef.current) {
      pendingRef.current = null;
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const input = inputRef.current;
      const form = input?.closest("form");
      if (!input || !form) return;
      if (input.value !== value) return;
      if (navigatingRef.current) {
        pendingRef.current = value;
        return;
      }
      startNavigation(value);
    }, AUTO_APPLY_MS);
  }

  // When a navigation ends, apply the newest keyword that was typed while it ran.
  useEffect(() => {
    if (isPending) {
      navigatingRef.current = true;
      return;
    }
    navigatingRef.current = false;
    const next = pendingRef.current;
    if (next !== null && next !== appliedRef.current) startNavigation(next);
    else pendingRef.current = null;
  }, [isPending]);

  // Keep the field in step with the URL when the page changes from outside the field (Back/Forward, a Clear link, a tab).
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const next = defaultValue ?? "";
    appliedRef.current = next;
    if (input.value === next || document.activeElement === input) return;
    clearTimer();
    input.value = next;
    setHasText(next !== "");
  }, [defaultValue]);

  // Enter and the Search button still submit the form. Stop a pending auto-apply, and drop it when a link is pressed.
  useEffect(() => {
    const form = inputRef.current?.closest("form");
    function onSubmit() {
      clearTimer();
      pendingRef.current = null;
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Element && target.closest("a[href]")) {
        clearTimer();
        pendingRef.current = null;
      }
    }
    form?.addEventListener("submit", onSubmit);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      form?.removeEventListener("submit", onSubmit);
      document.removeEventListener("pointerdown", onPointerDown, true);
      clearTimer();
    };
  }, []);

  function clear() {
    if (inputRef.current) inputRef.current.value = "";
    setHasText(false);
    inputRef.current?.focus();
    scheduleApply("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Chrome clears a search field on Escape; keep our button in step with it.
    if (event.key === "Escape" && event.currentTarget.value) {
      event.preventDefault();
      clear();
    }
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;
    setHasText(value !== "");
    // Do not apply half-typed characters while an input method (for example for Chinese) is composing.
    if ((event.nativeEvent as InputEvent).isComposing) return;
    scheduleApply(value);
  }

  function onCompositionStart() {
    clearTimer();
  }

  function onCompositionEnd(event: CompositionEvent<HTMLInputElement>) {
    scheduleApply(event.currentTarget.value);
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
        onChange={onChange}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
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

/** Shared filter bar for list pages. A plain GET form: dropdowns apply as soon as they change, other fields apply with the button or Enter. */
export function FilterBar({ action, fields, layout = layoutFor(fields.length), role = "search", submitLabel = "Filter", hidden, clearHref, active, count }: Props) {
  const hasValue = fields.some((f) => f.type !== "static" && !!f.defaultValue);
  const isActive = active ?? hasValue;
  const clearTarget = clearHref ?? action;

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
