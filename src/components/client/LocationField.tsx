"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Building2, LocateFixed, Map as MapIcon, MapPin } from "lucide-react";
import { NEAR_RADIUS_MILES, formatDistance, parseNear } from "@/lib/location-search";

type Suggestion = {
  kind: "club" | "city" | "place";
  label: string;
  sublabel: string;
  value: string;
  distanceMiles?: number;
  latitude?: number;
  longitude?: number;
};

type Props = {
  id: string;
  name: string;
  defaultValue?: string;
  /** `lat,lng` when the page was opened with a "Near me" or place search. */
  defaultNear?: string;
  placeholder?: string;
};

const NEAR_TEXT = "Near me";
const POP_WIDTH = 360;
// At this width or narrower, the panel matches the search cell width.
const PHONE_MAX_WIDTH = 640;

function displayValue(value: string) {
  return value === NEAR_TEXT ? NEAR_TEXT : value;
}

function roundCoord(value: number) {
  return Math.round(value * 100) / 100;
}

export default function LocationField({ id, name, defaultValue = "", defaultNear = "", placeholder }: Props) {
  const initialNear = parseNear(defaultNear);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // The hidden `near` value is kept in React state: a hidden input set through the DOM
  // would be reset to its default on the next render.
  const [nearValue, setNearValue] = useState(initialNear ? defaultNear : "");
  const [nearActive, setNearActive] = useState(Boolean(initialNear));
  const [coords, setCoords] = useState(initialNear);
  const [query, setQuery] = useState("");
  const [clubs, setClubs] = useState<Suggestion[]>([]);
  const [cities, setCities] = useState<Suggestion[]>([]);
  const [places, setPlaces] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  // True while more of the list is hidden below the bottom of the panel, so a fade can show it.
  const [moreBelow, setMoreBelow] = useState(false);
  const [message, setMessage] = useState("");
  const [pos, setPos] = useState({ top: 0, left: 0, width: POP_WIDTH, maxHeight: 400 });

  // Move the page up so the search cell sits near the top of the visible area. On phones this
  // runs again when the keyboard opens, so the panel still gets as much height as possible.
  const scrollForRoom = useCallback(() => {
    const field = wrapRef.current;
    if (!field) return;
    const anchor = (field.closest(".search-cell") as HTMLElement | null) ?? field;
    const rect = anchor.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewTop = viewport?.offsetTop ?? 0;
    const viewHeight = viewport?.height ?? window.innerHeight;
    const viewBottom = viewTop + viewHeight;
    // Keep the cell below the sticky site header so the field stays readable while typing.
    const header = document.querySelector(".site-header");
    const headerBottom = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
    const safeTop = Math.max(viewTop, headerBottom) + 8;
    if (viewBottom - rect.bottom < 320 && rect.top > safeTop + 8) {
      window.scrollBy(0, rect.top - safeTop);
    }
  }, []);

  // The panel is placed in page coordinates, right below its search cell. It belongs to the same
  // page as the cell, so when the phone browser scrolls the page (for example when the keyboard
  // opens) the panel moves with the cell and can never cover it.
  const place = useCallback(() => {
    const field = wrapRef.current;
    if (!field) return;
    // Line up with the search cell itself so the panel is flush with its edges and sits
    // below the whole cell, not on top of its bottom edge.
    const anchor = (field.closest(".search-cell") as HTMLElement | null) ?? field;
    const rect = anchor.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewTop = viewport?.offsetTop ?? 0;
    const viewLeft = viewport?.offsetLeft ?? 0;
    const viewHeight = viewport?.height ?? window.innerHeight;
    const screenWidth = window.screen?.width ?? 0;
    let viewWidth = viewport?.width ?? window.innerWidth;
    if (screenWidth >= 320) viewWidth = Math.min(viewWidth, screenWidth);
    // Height stops 12px above the bottom of the visible area (above the keyboard on phones).
    const maxHeight = Math.max(140, Math.floor(viewTop + viewHeight - (rect.bottom + 8) - 12));
    let left: number;
    let width: number;
    if (viewWidth <= PHONE_MAX_WIDTH) {
      // On phones the panel is exactly as wide as the search cell, so both edges line up.
      left = Math.round(rect.left);
      width = Math.round(rect.width);
    } else {
      // On wider screens keep a comfortable width and stay inside the viewport.
      const minLeft = viewLeft + 12;
      left = Math.min(Math.max(minLeft, rect.left), Math.max(minLeft, viewLeft + viewWidth - 12 - 200));
      width = Math.min(POP_WIDTH, Math.max(180, viewLeft + viewWidth - left - 12));
    }
    const top = Math.round(rect.bottom + window.scrollY + 8);
    const pageLeft = Math.round(left + window.scrollX);
    setPos((prev) =>
      prev.top === top && prev.left === pageLeft && prev.width === width && prev.maxHeight === maxHeight
        ? prev
        : { top, left: pageLeft, width, maxHeight },
    );
  }, []);

  // The panel is in page coordinates. Drop its position on scroll: the panel scrolls with the page
  // by itself, and only its height limit may change when the visible area changes.

  // Load suggestions while the panel is open. Typing waits a moment so each key does not send a request.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        setLoading(true);
        try {
          const params = new URLSearchParams();
          if (query) params.set("q", query);
          if (coords) params.set("near", `${coords.lat},${coords.lng}`);
          const response = await fetch(`/api/locations?${params.toString()}`, { signal: controller.signal });
          if (!response.ok) throw new Error("Could not load places");
          const data = (await response.json()) as { clubs?: Suggestion[]; cities?: Suggestion[]; places?: Suggestion[] };
          setClubs(data.clubs || []);
          setCities(data.cities || []);
          setPlaces(data.places || []);
          setLoading(false);
        } catch (error) {
          if ((error as { name?: string })?.name === "AbortError") return;
          setClubs([]);
          setCities([]);
          setPlaces([]);
          setLoading(false);
        }
      },
      query ? 300 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, coords]);

  // Show a fade at the bottom only while the list has more items to scroll to.
  useEffect(() => {
    if (!open) return;
    const panel = popRef.current;
    if (!panel) return;
    const update = () => {
      setMoreBelow(panel.scrollHeight - panel.scrollTop - panel.clientHeight > 4);
    };
    update();
    panel.addEventListener("scroll", update, { passive: true });
    return () => panel.removeEventListener("scroll", update);
  }, [open, clubs, cities, places, pos]);

  useEffect(() => {
    if (!open) return;
    place();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target) || wrapRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("label")?.getAttribute("for") === id) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      inputRef.current?.focus();
    };
    const onRelayout = () => place();
    // The visible area changed (for example the keyboard opened): first give the panel more room,
    // then place it again.
    const onResize = () => {
      scrollForRoom();
      place();
    };
    const viewport = window.visualViewport;
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onRelayout, true);
    viewport?.addEventListener("resize", onResize);
    viewport?.addEventListener("scroll", onRelayout);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onRelayout, true);
      viewport?.removeEventListener("resize", onResize);
      viewport?.removeEventListener("scroll", onRelayout);
    };
  }, [open, place, id, scrollForRoom]);

  function openPanel() {
    const current = inputRef.current?.value ?? "";
    setQuery(current === NEAR_TEXT || nearActive ? "" : current);
    // With "Near me" in the box, select the text so typing a place replaces it.
    if (nearActive) inputRef.current?.select();
    setMessage("");
    scrollForRoom();
    place();
    setOpen(true);
    // On phones the keyboard may still be sliding in. Check again after it settles.
    window.setTimeout(() => {
      scrollForRoom();
      place();
    }, 350);
  }

  /** Fill the cell with the chosen place. The person presses Search when ready. */
  function choose(item: Suggestion) {
    if (item.kind === "place" && typeof item.latitude === "number" && typeof item.longitude === "number") {
      const lat = roundCoord(item.latitude);
      const lng = roundCoord(item.longitude);
      setNearValue(`${lat},${lng}`);
      setNearActive(true);
      setCoords({ lat, lng });
      if (inputRef.current) inputRef.current.value = item.label;
    } else {
      setNearValue("");
      setNearActive(false);
      setCoords(null);
      if (inputRef.current) inputRef.current.value = item.value;
    }
    setOpen(false);
  }

  function useMyLocation() {
    setMessage("");
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setMessage("This browser cannot share your location. Type a city or club instead.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        // Two decimal places is close enough for a 50 mile search and keeps the exact spot private.
        const lat = roundCoord(position.coords.latitude);
        const lng = roundCoord(position.coords.longitude);
        setCoords({ lat, lng });
        setNearActive(true);
        setNearValue(`${lat},${lng}`);
        if (inputRef.current) inputRef.current.value = NEAR_TEXT;
        // Only fill the cell. The person presses Search when ready.
        setOpen(false);
      },
      () => {
        setLocating(false);
        setMessage("We could not get your location. Allow location access, or type a city or club instead.");
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
    );
  }

  function onInputChange() {
    const next = inputRef.current?.value ?? "";
    if (nearValue) setNearValue("");
    if (nearActive || coords) {
      setNearActive(false);
      setCoords(null);
    }
    setQuery(next);
    setOpen(true);
  }

  const nothingFound = !loading && clubs.length === 0 && cities.length === 0 && places.length === 0;

  return (
    <>
      <span className="loc-field" ref={wrapRef}>
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          className="loc-input"
          autoComplete="off"
          defaultValue={displayValue(defaultValue)}
          placeholder={placeholder}
          role="combobox"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onFocus={openPanel}
          onClick={() => {
            if (!open) openPanel();
          }}
          onChange={onInputChange}
        />
        <input type="hidden" name="near" value={nearValue} readOnly />
        {open && typeof document !== "undefined"
          ? createPortal(
              <div
                ref={popRef}
                id={`${id}-panel`}
                className="date-pop loc-pop"
                role="dialog"
                aria-label="Choose a location"
                style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
              >
                <button type="button" className="loc-near-btn" onClick={useMyLocation} disabled={locating}>
                  <LocateFixed size={16} aria-hidden="true" />
                  {locating ? "Finding your location…" : "Use my current location"}
                </button>
                {message ? (
                  <p className="loc-message" role="alert">
                    {message}
                  </p>
                ) : null}
                {nearActive ? (
                  <p className="loc-hint">Showing clubs and cities within {NEAR_RADIUS_MILES} miles.</p>
                ) : null}
                {loading && nothingFound ? <p className="loc-hint">Looking up places…</p> : null}
                {clubs.length > 0 ? (
                  <div className="loc-group">
                    <span className="loc-group-title">Clubs</span>
                    {clubs.map((item) => (
                      <button
                        key={`club-${item.label}-${item.sublabel}`}
                        type="button"
                        className="loc-item"
                        onClick={() => choose(item)}
                      >
                        <span className="loc-item-icon" aria-hidden="true">
                          <Building2 size={15} />
                        </span>
                        <span className="loc-item-text">
                          <span className="loc-item-label">{item.label}</span>
                          {item.sublabel ? <span className="loc-item-sub">{item.sublabel}</span> : null}
                        </span>
                        {typeof item.distanceMiles === "number" ? (
                          <span className="loc-item-dist">{formatDistance(item.distanceMiles)}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : null}
                {cities.length > 0 ? (
                  <div className="loc-group">
                    <span className="loc-group-title">Cities</span>
                    {cities.map((item) => (
                      <button key={`city-${item.label}`} type="button" className="loc-item" onClick={() => choose(item)}>
                        <span className="loc-item-icon" aria-hidden="true">
                          <MapPin size={15} />
                        </span>
                        <span className="loc-item-text">
                          <span className="loc-item-label">{item.label}</span>
                        </span>
                        {typeof item.distanceMiles === "number" ? (
                          <span className="loc-item-dist">{formatDistance(item.distanceMiles)}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : null}
                {places.length > 0 ? (
                  <div className="loc-group">
                    <span className="loc-group-title">Places</span>
                    {places.map((item) => (
                      <button key={`place-${item.label}`} type="button" className="loc-item" onClick={() => choose(item)}>
                        <span className="loc-item-icon" aria-hidden="true">
                          <MapIcon size={15} />
                        </span>
                        <span className="loc-item-text">
                          <span className="loc-item-label">{item.label}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
                {nothingFound ? (
                  <p className="loc-hint">
                    {nearActive
                      ? `No clubs within ${NEAR_RADIUS_MILES} miles.`
                      : "No clubs, cities or places match that text. Press Search to use it as typed."}
                  </p>
                ) : null}
                {moreBelow ? <div className="loc-fade" aria-hidden="true" /> : null}
              </div>,
              document.body,
            )
          : null}
      </span>
    </>
  );
}
