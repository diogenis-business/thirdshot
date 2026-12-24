"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Clock } from "lucide-react";

type Props = {
  id: string;
  name: string;
  /** HH:mm in 24-hour time, as a time input sends it. */
  defaultValue?: string;
  placeholder?: string;
};

const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES = Array.from({ length: 60 }, (_, index) => index);
const POP_WIDTH = 300;
// On screens this wide or narrower, the picker is a sheet fixed to the bottom of the screen.
const SHEET_MAX_WIDTH = 640;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function parseTime(raw: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? raw : "";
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

export default function TimeField({ id, name, defaultValue = "", placeholder = "Select time" }: Props) {
  const [value, setValue] = useState(parseTime(defaultValue));
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ sheet: false, top: 0, left: 0, width: POP_WIDTH, maxHeight: 400, skirtTop: 0, skirtHeight: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const button = btnRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    // Use the visible viewport so phone toolbars and the keyboard do not cover the popup.
    const viewport = window.visualViewport;
    const viewTop = viewport?.offsetTop ?? 0;
    const viewLeft = viewport?.offsetLeft ?? 0;
    const viewHeight = viewport?.height ?? window.innerHeight;
    // iOS Safari can report a viewport wider than the screen. Cap it to the screen width.
    const screenWidth = window.screen?.width ?? 0;
    let viewWidth = viewport?.width ?? window.innerWidth;
    if (screenWidth >= 320) viewWidth = Math.min(viewWidth, screenWidth);
    const popHeight = popRef.current?.scrollHeight ?? 170;
    const width = Math.min(POP_WIDTH, viewWidth - 24);
    const maxHeight = Math.max(180, viewHeight - 24);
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
  }, []);

  useEffect(() => {
    if (!open) return;
    place();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      // The sheet backdrop closes on click. Closing on pointerdown would let the click reach the page and reopen the picker.
      if (target instanceof Element && target.closest(".pop-backdrop")) return;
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
  }, [open, place]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    place();
    setOpen(true);
  }

  function close() {
    setOpen(false);
    btnRef.current?.focus();
  }

  const time = value || "09:00";
  const [hh, mm] = time.split(":").map(Number);
  const meridiem: "AM" | "PM" = hh >= 12 ? "PM" : "AM";
  const hour12 = hh % 12 || 12;

  function setTime(next: string) {
    setValue(next);
  }

  return (
    <span className="date-field">
      <button
        ref={btnRef}
        type="button"
        id={id}
        className={`date-field-btn is-boxed${value ? "" : " is-empty"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
      >
        <span>{value ? formatTime(value) : placeholder}</span>
        <Clock size={16} aria-hidden="true" className="date-field-icon" />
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
        <div className={pos.sheet ? "pop-sheet" : undefined} style={pos.sheet ? { maxHeight: pos.maxHeight } : undefined}>
        <div
          ref={popRef}
          className={`date-pop time-pop${pos.sheet ? " is-sheet" : ""}`}
          role="dialog"
          aria-modal={pos.sheet || undefined}
          aria-label="Choose time"
          style={pos.sheet ? { maxHeight: pos.maxHeight } : { top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
        >
          <div className="date-pop-head">
            <strong className="date-pop-title">Choose time</strong>
          </div>
          <div className="time-pop-row">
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
          <div className="date-pop-foot">
            {value ? (
              <button
                type="button"
                className="date-pop-action"
                onClick={() => {
                  setValue("");
                  close();
                }}
              >
                Clear
              </button>
            ) : (
              <span />
            )}
            <button type="button" className="date-pop-action is-primary" onClick={close}>
              Done
            </button>
          </div>
        </div>
        </div>
        </>,
          document.body,
        )
        : null}
    </span>
  );
}
