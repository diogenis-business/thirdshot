"use client";

import { useEffect, useState } from "react";

export const THEMES = [
  { value: "default", label: "Default" },
  { value: "ocean", label: "Ocean" },
  { value: "clay", label: "Clay" },
  { value: "berry", label: "Berry" },
  { value: "gold", label: "Gold" },
  { value: "ember", label: "Ember" },
  { value: "espresso", label: "Espresso" },
] as const;

type ThemeName = (typeof THEMES)[number]["value"];
const NAMES: ThemeName[] = THEMES.map((theme) => theme.value);
const STORAGE_KEY = "paletteMode";
const STYLESHEET = "/palettes.css";
const THEME_EVENT = "thirdshot:theme";

function readTheme(): ThemeName {
  const root = document.documentElement;
  const active = NAMES.find((name) => name !== "default" && root.classList.contains(`palette-${name}`));
  return active ?? "default";
}

export function applyTheme(theme: ThemeName) {
  const root = document.documentElement;
  for (const name of NAMES) {
    if (name !== "default") root.classList.remove(`palette-${name}`);
  }
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Private mode or storage disabled: the theme still applies for this page.
  }
  if (theme !== "default") {
    root.classList.add(`palette-${theme}`);
    if (!document.querySelector(`link[href*="${STYLESHEET}"]`)) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = STYLESHEET;
      document.head.appendChild(link);
    }
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Select for the color theme. The root layout script applies the saved theme on page load. */
export function ThemePicker({ className }: { className?: string }) {
  const [theme, setTheme] = useState<ThemeName>("default");

  useEffect(() => {
    setTheme(readTheme());
    const sync = () => setTheme(readTheme());
    window.addEventListener("storage", sync);
    window.addEventListener(THEME_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(THEME_EVENT, sync);
    };
  }, []);

  return (
    <select
      className={className ? `theme-select ${className}` : "theme-select"}
      aria-label="Theme"
      value={theme}
      onChange={(event) => {
        const next = event.target.value as ThemeName;
        applyTheme(next);
        setTheme(next);
      }}
    >
      {THEMES.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
