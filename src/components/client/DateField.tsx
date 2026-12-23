"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

type Props = {
  id: string;
  name: string;
  defaultValue?: string;
  /** "search" is the borderless style for search bars. "input" matches the .input fields in forms. */
  variant?: "search" | "input";
  required?: boolean;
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
const POP_WIDTH = 296;

function parseISO(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toISO(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatDisplay(value: string) {
  const date = parseISO(value);
  if (!date) return "";
  return `${MONTHS_SHORT[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

export default function DateField({ id, name, defaultValue = "", variant = "search", required = false, placeholder = "Select date" }: Props) {
  const [value, setValue] = useState(parseISO(defaultValue) ? defaultValue : "");
  const [open, setOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const now = new Date();
  const initial = parseISO(value) ?? now;
  const [viewYear, setViewYear] = useState(initial.getFullYear());
  const [viewMonth, setViewMonth] = useState(initial.getMonth());
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const button = btnRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const popHeight = popRef.current?.offsetHeight ?? 340;
    const width = Math.min(POP_WIDTH, window.innerWidth - 24);
    const left = Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - width - 12));
    let top = rect.bottom + 8;
    if (top + popHeight > window.innerHeight - 12) {
      top = Math.max(12, rect.top - 8 - popHeight);
    }
    setPos({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    place();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      btnRef.current?.focus();
    };
    const onRelayout = () => place();
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onRelayout);
    window.addEventListener("scroll", onRelayout, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onRelayout);
      window.removeEventListener("scroll", onRelayout, true);
    };
  }, [open, place]);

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
    const base = parseISO(value) ?? new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
    place();
    setOpen(true);
  }

  function choose(iso: string) {
    setValue(iso);
    setMissing(false);
    setOpen(false);
    btnRef.current?.focus();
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
          <span>{value ? formatDisplay(value) : placeholder}</span>
          <CalendarDays size={16} aria-hidden="true" className="date-field-icon" />
        </button>
        <input type="hidden" name={name} value={value} />
        {open ? (
          <div ref={popRef} className="date-pop" role="dialog" aria-label="Choose date" style={{ top: pos.top, left: pos.left }}>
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
            <div className="date-pop-grid">
              {WEEKDAYS.map((weekday) => (
                <span key={weekday} className="date-pop-wd">
                  {weekday}
                </span>
              ))}
              {cells.map((day, index) => {
                if (day === null) return <span key={`empty-${index}`} className="date-pop-empty" />;
                const iso = toISO(new Date(viewYear, viewMonth, day));
                const selected = iso === value;
                return (
                  <button
                    key={iso}
                    type="button"
                    className={`date-pop-day${selected ? " is-selected" : ""}${iso === todayISO ? " is-today" : ""}`}
                    aria-pressed={selected}
                    aria-label={`${MONTHS[viewMonth]} ${day}, ${viewYear}`}
                    onClick={() => choose(iso)}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
            <div className="date-pop-foot">
              {value ? (
                <button type="button" className="date-pop-action" onClick={() => choose("")}>
                  Clear
                </button>
              ) : (
                <span />
              )}
              <button type="button" className="date-pop-action" onClick={() => choose(todayISO)}>
                Today
              </button>
            </div>
          </div>
        ) : null}
      </span>
      {missing ? (
        <span className="date-error" role="alert">
          Pick a date.
        </span>
      ) : null}
    </>
  );
}
