"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

type Props = {
  id: string;
  name: string;
  defaultValue?: string;
  /** "search" is the borderless style for search bars. "input" matches the .input fields in forms. */
  variant?: "search" | "input";
  required?: boolean;
  /** Also pick a time. The value becomes YYYY-MM-DDTHH:mm like a datetime-local input. */
  withTime?: boolean;
  placeholder?: string;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES = Array.from({ length: 60 }, (_, index) => index);
const POP_WIDTH = 354;
// On screens this wide or narrower, the picker is a sheet fixed to the bottom of the screen.
const SHEET_MAX_WIDTH = 640;
// In a search bar, at this width or narrower the panel matches the search cell width.
const PHONE_MAX_WIDTH = 640;
// From and To fields in a filter bar keep each other in step through this event on their form.
const DATE_SYNC_EVENT = "ts:datefield-sync";
type DateSyncDetail = { name: string; value: string };

type QuickPick = { label: string; from: string; to: string };

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Common date ranges for a From/To pair in a filter bar. */
function quickPicks(): QuickPick[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekday = today.getDay();
  // This weekend: today on Sunday, today and tomorrow on Saturday, else the next Saturday and Sunday.
  const saturday = weekday === 0 ? today : addDays(today, (6 - weekday + 7) % 7);
  const sunday = weekday === 0 ? today : addDays(saturday, 1);
  return [
    { label: "This weekend", from: toISO(saturday), to: toISO(sunday) },
    { label: "Next 30 days", from: toISO(today), to: toISO(addDays(today, 30)) },
    { label: "This month", from: toISO(new Date(today.getFullYear(), today.getMonth(), 1)), to: toISO(new Date(today.getFullYear(), today.getMonth() + 1, 0)) },
  ];
}

function partnerInput(form: HTMLFormElement, name: string) {
  return form.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`);
}

/** Set the other field of the pair, both in its React state and in its hidden input for a submit that follows at once. */
function syncPartnerValue(form: HTMLFormElement | null, name: string, value: string) {
  if (!form) return;
  form.dispatchEvent(new CustomEvent<DateSyncDetail>(DATE_SYNC_EVENT, { detail: { name, value } }));
  const input = partnerInput(form, name);
  if (input) input.value = value;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function parseISO(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function splitValue(raw: string, withTime: boolean) {
  const date = /^(\d{4}-\d{2}-\d{2})/.exec(raw)?.[1] ?? "";
  const time = /T(\d{2}:\d{2})/.exec(raw)?.[1] ?? "";
  return {
    date: parseISO(date) ? date : "",
    time: withTime && /^\d{2}:\d{2}$/.test(time) ? time : "",
  };
}

function toISO(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatTime(hhmm: string) {
  const [hh, mm] = hhmm.split(":").map(Number);
  const suffix = hh >= 12 ? "PM" : "AM";
  const hour12 = hh % 12 || 12;
  return `${hour12}:${pad(mm)} ${suffix}`;
}

function to24(hour12: number, meridiem: "AM" | "PM") {
  return meridiem === "PM" ? (hour12 % 12) + 12 : hour12 % 12;
}

function formatDisplay(datePart: string, timePart: string) {
  const date = parseISO(datePart);
  if (!date) return "";
  const day = `${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  return timePart ? `${day} · ${formatTime(timePart)}` : day;
}

export default function DateField({
  id,
  name,
  defaultValue = "",
  variant = "search",
  required = false,
  withTime = false,
  placeholder,
}: Props) {
  const initial = splitValue(defaultValue, withTime);
  const [datePart, setDatePart] = useState(initial.date);
  const [timePart, setTimePart] = useState(initial.time);
  const value = withTime ? (datePart && timePart ? `${datePart}T${timePart}` : "") : datePart;
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  // In a filter bar, the From and To fields form a pair: they share quick picks and keep From on or before To.
  const pairedName = variant === "search" && !withTime && (name === "from" || name === "to") ? (name === "from" ? "to" : "from") : null;
  const [hasPartner, setHasPartner] = useState(false);
  const [pos, setPos] = useState({ sheet: false, top: 0, left: 0, width: POP_WIDTH, maxHeight: 400, skirtTop: 0, skirtHeight: 0 });
  const base = parseISO(datePart) ?? new Date();
  const [viewYear, setViewYear] = useState(base.getFullYear());
  const [viewMonth, setViewMonth] = useState(base.getMonth());
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const button = btnRef.current;
    if (!button) return;
    // In a search bar, line up with the search cell itself so the panel is flush with its left
    // edge and sits below the whole cell. In forms, line up with the field button.
    const anchor = variant === "search" ? ((button.closest(".search-cell") as HTMLElement | null) ?? button) : button;
    const rect = anchor.getBoundingClientRect();
    // Use the visible viewport so phone toolbars and the keyboard do not cover the popup.
    const viewport = window.visualViewport;
    const viewTop = viewport?.offsetTop ?? 0;
    const viewLeft = viewport?.offsetLeft ?? 0;
    const viewHeight = viewport?.height ?? window.innerHeight;
    // iOS Safari can report a viewport wider than the screen. Cap it to the screen width.
    const screenWidth = window.screen?.width ?? 0;
    let viewWidth = viewport?.width ?? window.innerWidth;
    if (screenWidth >= 320) viewWidth = Math.min(viewWidth, screenWidth);
    const popHeight = popRef.current?.scrollHeight ?? (withTime ? 470 : 400);
    const width = Math.min(POP_WIDTH, viewWidth - 24);
    const maxHeight = Math.max(180, viewHeight - 24);
    // In a search bar, always open below the cell (like the location picker), even on phones,
    // so the cell stays in view. The panel scrolls inside and stops at the bottom of the screen.
    if (variant === "search") {
      const top = Math.round(rect.bottom + 8);
      const room = Math.max(140, Math.floor(viewTop + viewHeight - top - 12));
      let left: number;
      let searchWidth: number;
      if (viewWidth <= PHONE_MAX_WIDTH) {
        // On phones the panel is exactly as wide as the search cell, so both edges line up.
        left = Math.round(rect.left);
        searchWidth = Math.round(rect.width);
      } else {
        const minLeft = viewLeft + 12;
        left = Math.min(Math.max(minLeft, rect.left), Math.max(minLeft, viewLeft + viewWidth - 12 - 200));
        searchWidth = Math.min(POP_WIDTH, Math.max(180, viewLeft + viewWidth - left - 12));
      }
      setPos((prev) =>
        !prev.sheet && prev.top === top && prev.left === left && prev.width === searchWidth && prev.maxHeight === room
          ? prev
          : { sheet: false, top, left, width: searchWidth, maxHeight: room, skirtTop: 0, skirtHeight: 0 },
      );
      return;
    }
    // On phones the sheet is fixed to the bottom by CSS, so page scroll cannot move it.
    if (viewWidth <= SHEET_MAX_WIDTH) {
      // In-app browsers can end the page view above the home indicator and do not paint fixed
      // elements there. A white strip in the page, moved with the scroll position, fills the gap.
      const skirtTop = Math.round(window.scrollY + window.innerHeight - 24);
      // Never let the strip extend the page height, or scrolling at the page end would grow the page.
      const docHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
      const skirtHeight = Math.max(0, Math.min(72, docHeight - skirtTop));
      setPos((prev) =>
        prev.sheet && prev.maxHeight === maxHeight && prev.skirtTop === skirtTop && prev.skirtHeight === skirtHeight
          ? prev
          : { sheet: true, top: 0, left: 0, width, maxHeight, skirtTop, skirtHeight },
      );
      return;
    }
    // On wider screens, anchor the popover to the field and keep it inside the viewport.
    const left = Math.min(Math.max(viewLeft + 12, rect.left), Math.max(viewLeft + 12, viewLeft + viewWidth - width - 12));
    const below = rect.bottom + 8;
    const above = rect.top - 8 - popHeight;
    let top: number;
    if (below + popHeight <= viewTop + viewHeight - 12) top = below;
    else if (above >= viewTop + 12) top = above;
    else top = Math.max(viewTop + 12, viewTop + viewHeight - 12 - popHeight);
    setPos((prev) =>
      !prev.sheet && prev.top === top && prev.left === left && prev.width === width && prev.maxHeight === maxHeight
        ? prev
                  : { sheet: false, top, left, width, maxHeight, skirtTop: pos.skirtTop, skirtHeight: pos.skirtHeight },
    );
  }, [withTime, variant]);

  useEffect(() => {
    if (!open) return;
    place();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      // The sheet backdrop closes on click. Closing on pointerdown would let the click reach the page and reopen the picker.
      if (target instanceof Element && target.closest(".pop-backdrop")) return;
      // Let the field's own label run the button click instead of closing first and reopening.
      if (target instanceof Element && target.closest("label")?.getAttribute("for") === id) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      btnRef.current?.focus();
    };
    const onRelayout = () => place();
    const viewport = window.visualViewport;
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onRelayout);
    window.addEventListener("scroll", onRelayout, true);
    viewport?.addEventListener("resize", onRelayout);
    viewport?.addEventListener("scroll", onRelayout);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onRelayout);
      window.removeEventListener("scroll", onRelayout, true);
      viewport?.removeEventListener("resize", onRelayout);
      viewport?.removeEventListener("scroll", onRelayout);
    };
  }, [open, place, id]);

  useEffect(() => {
    if (!pairedName) return;
    const form = btnRef.current?.closest("form");
    if (!form) return;
    setHasPartner(!!partnerInput(form, pairedName));
  }, [pairedName]);

  // Listen for changes sent by the other field of the pair.
  useEffect(() => {
    const form = btnRef.current?.closest("form");
    if (!form) return;
    function onSync(event: Event) {
      const detail = (event as CustomEvent<DateSyncDetail>).detail;
      if (!detail || detail.name !== name) return;
      const next = splitValue(detail.value, withTime);
      setDatePart(next.date);
      setTimePart(next.time);
      setMissing(false);
    }
    form.addEventListener(DATE_SYNC_EVENT, onSync);
    return () => form.removeEventListener(DATE_SYNC_EVENT, onSync);
  }, [name, withTime]);

  // Final guard for a From after To typed in the URL: keep From and move To up to match it.
  useEffect(() => {
    if (!pairedName) return;
    const form = btnRef.current?.closest("form");
    if (!form) return;
    function onSubmit() {
      const from = partnerInput(form!, "from")?.value ?? "";
      const to = partnerInput(form!, "to")?.value ?? "";
      if (from && to && from > to) syncPartnerValue(form!, "to", from);
    }
    form.addEventListener("submit", onSubmit);
    return () => form.removeEventListener("submit", onSubmit);
  }, [pairedName]);

  useEffect(() => {
    if (!required) return;
    const form = btnRef.current?.closest("form");
    if (!form) return;
    function onSubmit(event: SubmitEvent) {
      if (value) return;
      event.preventDefault();
      event.stopPropagation();
      setMissing(true);
      btnRef.current?.focus();
    }
    form.addEventListener("submit", onSubmit, true);
    return () => form.removeEventListener("submit", onSubmit, true);
  }, [required, value]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    // In a search bar, if the cell sits low on the screen, move the page up so the panel has room below.
    if (variant === "search" && btnRef.current) {
      const cell = (btnRef.current.closest(".search-cell") as HTMLElement | null) ?? btnRef.current;
      const rect = cell.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewHeight = viewport?.height ?? window.innerHeight;
      const viewBottom = (viewport?.offsetTop ?? 0) + viewHeight;
      if (viewBottom - rect.bottom < 320 && rect.top > 90) window.scrollBy(0, rect.top - 100);
    }
    const viewFrom = parseISO(datePart) ?? new Date();
    setViewYear(viewFrom.getFullYear());
    setViewMonth(viewFrom.getMonth());
    place();
    setOpen(true);
  }

  function close() {
    setOpen(false);
    btnRef.current?.focus();
  }

  function chooseDay(iso: string) {
    setDatePart(iso);
    setMissing(false);
    // Keep the range valid: a new From after To moves To to match, and a new To before From moves From to match.
    if (pairedName) {
      const form = btnRef.current?.closest("form") ?? null;
      const partnerValue = form ? (splitValue(partnerInput(form, pairedName)?.value ?? "", false).date) : "";
      if (form && partnerValue && ((name === "from" && iso > partnerValue) || (name === "to" && iso < partnerValue))) {
        syncPartnerValue(form, pairedName, iso);
      }
    }
    if (withTime) {
      if (!timePart) setTimePart("09:00");
    } else {
      close();
    }
  }

  function setTime(next: string) {
    setTimePart(next);
    setMissing(false);
  }

  function clear() {
    setDatePart("");
    setTimePart("");
    setMissing(false);
    close();
  }

  function chooseToday() {
    chooseDay(toISO(new Date()));
  }

  /** Fill both date fields of the pair from a quick pick. */
  function applyQuickRange(fromISO: string, toISOValue: string) {
    const form = btnRef.current?.closest("form") ?? null;
    if (name === "from") {
      setDatePart(fromISO);
      syncPartnerValue(form, "to", toISOValue);
    } else {
      setDatePart(toISOValue);
      syncPartnerValue(form, "from", fromISO);
    }
    setMissing(false);
    close();
  }

  function shiftMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  const todayISO = toISO(new Date());
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(day);

  const time = timePart || "09:00";
  const [hh, mm] = time.split(":").map(Number);
  const meridiem: "AM" | "PM" = hh >= 12 ? "PM" : "AM";
  const hour12 = hh % 12 || 12;

  return (
    <>
      <span className="date-field">
        <button
          ref={btnRef}
          type="button"
          id={id}
          className={`date-field-btn${variant === "input" ? " is-boxed" : ""}${value ? "" : " is-empty"}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-required={required || undefined}
          aria-invalid={missing || undefined}
          onClick={toggle}
        >
          <span>{value ? formatDisplay(datePart, withTime ? timePart : "") : placeholder ?? (withTime ? "Select date & time" : "Select date")}</span>
          <CalendarDays size={16} aria-hidden="true" className="date-field-icon" />
        </button>
        <input type="hidden" name={name} value={value} />
        {open && typeof document !== "undefined"
          ? createPortal(
          <>
          {pos.sheet ? (
            <>
              <div className="pop-skirt" aria-hidden="true" style={{ top: pos.skirtTop, height: pos.skirtHeight }} />
              <div className="pop-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
            </>
          ) : null}
          <div
            ref={popRef}
            className={`date-pop${pos.sheet ? " is-sheet" : ""}`}
            role="dialog"
            aria-modal={pos.sheet || undefined}
            aria-label={withTime ? "Choose date and time" : "Choose date"}
            style={pos.sheet ? { maxHeight: pos.maxHeight } : { top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
          >
            <div className="date-pop-head">
              <strong className="date-pop-title">
                {MONTHS[viewMonth]} {viewYear}
              </strong>
              <div className="date-pop-nav">
                <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
                  <ChevronLeft size={16} />
                </button>
                <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)}>
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
            {pairedName && hasPartner ? (
              <div className="date-pop-quick" role="group" aria-label="Quick date ranges">
                {quickPicks().map((pick) => (
                  <button key={pick.label} type="button" className="date-pop-quick-btn" onClick={() => applyQuickRange(pick.from, pick.to)}>
                    {pick.label}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="date-pop-grid">
              {WEEKDAYS.map((weekday) => (
                <span key={weekday} className="date-pop-wd">
                  {weekday}
                </span>
              ))}
              {cells.map((day, index) => {
                if (day === null) return <span key={`empty-${index}`} className="date-pop-empty" />;
                const iso = toISO(new Date(viewYear, viewMonth, day));
                const selected = iso === datePart;
                return (
                  <button
                    key={iso}
                    type="button"
                    className={`date-pop-day${selected ? " is-selected" : ""}${iso === todayISO ? " is-today" : ""}`}
                    aria-pressed={selected}
                    aria-label={`${MONTHS[viewMonth]} ${day}, ${viewYear}`}
                    onClick={() => chooseDay(iso)}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
            {withTime ? (
              <div className="date-pop-time">
                <span className="date-pop-time-label">Time</span>
                <select className="date-pop-select" aria-label="Hour" value={hour12} onChange={(event) => setTime(`${pad(to24(Number(event.target.value), meridiem))}:${pad(mm)}`)}>
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <span className="date-pop-colon" aria-hidden="true">
                  :
                </span>
                <select className="date-pop-select" aria-label="Minute" value={mm} onChange={(event) => setTime(`${pad(hh)}:${pad(Number(event.target.value))}`)}>
                  {MINUTES.map((m) => (
                    <option key={m} value={m}>
                      {pad(m)}
                    </option>
                  ))}
                </select>
                <div className="date-pop-mer" role="group" aria-label="AM or PM">
                  <button type="button" className={meridiem === "AM" ? "is-active" : ""} aria-pressed={meridiem === "AM"} onClick={() => setTime(`${pad(to24(hour12, "AM"))}:${pad(mm)}`)}>
                    AM
                  </button>
                  <button type="button" className={meridiem === "PM" ? "is-active" : ""} aria-pressed={meridiem === "PM"} onClick={() => setTime(`${pad(to24(hour12, "PM"))}:${pad(mm)}`)}>
                    PM
                  </button>
                </div>
              </div>
            ) : null}
            <div className="date-pop-foot">
              {datePart ? (
                <button type="button" className="date-pop-action" onClick={clear}>
                  Clear
                </button>
              ) : (
                <span />
              )}
              <div className="date-pop-foot-right">
                <button type="button" className="date-pop-action" onClick={chooseToday}>
                  Today
                </button>
                {withTime ? (
                  <button type="button" className="date-pop-action is-primary" onClick={close}>
                    Done
                  </button>
                ) : null}
              </div>
            </div>
          </div>
          </>,
              document.body,
            )
          : null}
      </span>
      {missing ? (
        <span className="date-error" role="alert">
          {withTime ? "Pick a date and time." : "Pick a date."}
        </span>
      ) : null}
    </>
  );
}
