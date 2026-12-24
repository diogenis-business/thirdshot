"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { TriangleAlert } from "lucide-react";

function ConfirmButton({ className, children, onPending }: { className: string; children: ReactNode; onPending: () => void }) {
  const { pending } = useFormStatus();
  useEffect(() => {
    if (pending) onPending();
  }, [pending, onPending]);
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {children}
    </button>
  );
}

export function ConfirmSubmit({
  children,
  confirmTitle,
  confirmMessage,
  confirmLabel = "Confirm",
  className = "btn btn-danger btn-sm",
  confirmClassName = "btn btn-danger",
  extra,
}: {
  children: ReactNode;
  confirmTitle: string;
  confirmMessage: string;
  confirmLabel?: string;
  className?: string;
  confirmClassName?: string;
  /** Optional choices shown inside the dialog, between the message and the buttons. */
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={confirmTitle}
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div className="modal confirm-modal">
            <div className="empty-icon">
              <TriangleAlert size={20} />
            </div>
            <h3>{confirmTitle}</h3>
            <p>{confirmMessage}</p>
            {extra ? <div className="confirm-extra">{extra}</div> : null}
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={close}>
                Cancel
              </button>
              <ConfirmButton className={confirmClassName} onPending={close}>
                {confirmLabel}
              </ConfirmButton>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
