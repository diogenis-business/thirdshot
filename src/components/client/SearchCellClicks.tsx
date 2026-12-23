"use client";

import { useEffect } from "react";

/** A click anywhere in a search cell focuses (or opens) the control in that cell. */
export function SearchCellClicks() {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const cell = target.closest(".search-cell");
      // Labels run their own click on the control. Handling them here too would click twice.
      if (!cell || target.closest("input, select, button, a, label")) return;
      const control = cell.querySelector<HTMLElement>("button, input:not([type='hidden']), select");
      if (!control) return;
      control.focus();
      if (control instanceof HTMLButtonElement) control.click();
      else if (control instanceof HTMLSelectElement) control.showPicker?.();
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return null;
}
