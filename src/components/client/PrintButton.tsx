"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileDown, Printer } from "lucide-react";

/**
 * Receipt actions: download the server-made PDF, print, or download the
 * standalone HTML file. The print button has a fallback for browsers that
 * block the print dialog (common in in-app browsers and phone webviews).
 */
export function PrintButton({ downloadHref, pdfHref }: { downloadHref: string; pdfHref?: string }) {
  const [blocked, setBlocked] = useState(false);
  const opened = useRef(false);
  const fallbackHref = pdfHref ?? downloadHref;

  useEffect(() => {
    const mark = () => {
      opened.current = true;
      setBlocked(false);
    };
    window.addEventListener("beforeprint", mark);
    return () => window.removeEventListener("beforeprint", mark);
  }, []);

  function handlePrint() {
    opened.current = false;
    setBlocked(false);
    try {
      window.print();
    } catch {
      setBlocked(true);
      return;
    }
    // If the browser never fired beforeprint, it likely ignored window.print().
    window.setTimeout(() => {
      if (!opened.current) setBlocked(true);
    }, 1200);
  }

  return (
    <div className="no-print" style={{ display: "grid", gap: 8, justifyItems: "end" }}>
      <div className="row-wrap" style={{ gap: 8 }}>
        {pdfHref ? (
          <a href={pdfHref} className="btn btn-primary btn-sm">
            <FileDown size={14} /> Download PDF
          </a>
        ) : null}
        <button type="button" className="btn btn-outline btn-sm" onClick={handlePrint}>
          <Printer size={14} /> Print / Save as PDF
        </button>
        <a href={downloadHref} className="btn btn-ghost btn-sm">
          <Download size={14} /> Download HTML
        </a>
      </div>
      {blocked ? (
        <div className="alert alert-info" role="status" style={{ fontSize: 12.5, maxWidth: 340, alignItems: "flex-start" }}>
          <Download size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            Your browser did not open the print dialog.{" "}
            <a href={fallbackHref} className="link" style={{ fontWeight: 700 }}>
              Download the receipt file
            </a>{" "}
            {pdfHref
              ? "instead."
              : "and open it to print or save as PDF from your phone's files or share sheet."}
          </span>
        </div>
      ) : null}
    </div>
  );
}
