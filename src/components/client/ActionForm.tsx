"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, CircleAlert } from "lucide-react";
import { emptyActionState, type ActionState } from "@/lib/action-state";
import { cn } from "@/lib/format";
import { SubmitButton } from "./SubmitButton";
import { ConfirmSubmit } from "./ConfirmSubmit";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

// Only the most recent success message stays on screen, and it clears itself after a few
// seconds. This stops old confirmation banners from piling up across forms on one page.
type SuccessListener = (token: object) => void;
const successListeners = new Set<SuccessListener>();
function announceSuccess(token: object) {
  successListeners.forEach((listener) => listener(token));
}
function subscribeSuccess(listener: SuccessListener) {
  successListeners.add(listener);
  return () => {
    successListeners.delete(listener);
  };
}

export function ActionForm({
  action,
  children,
  submitLabel,
  secondary,
  className,
  actionsClassName,
  submitClassName = "btn btn-primary",
  pendingText,
  encType,
  hideMessage = false,
  confirmTitle,
  confirmMessage,
  confirmLabel,
  confirmExtra,
  showWhenIdle,
}: {
  action: Action;
  children?: ReactNode;
  submitLabel?: string;
  secondary?: ReactNode;
  className?: string;
  actionsClassName?: string;
  submitClassName?: string;
  pendingText?: string;
  encType?: "multipart/form-data";
  hideMessage?: boolean;
  confirmTitle?: string;
  confirmMessage?: string;
  /** Optional choices shown inside the confirm dialog (for example a refund checkbox). */
  confirmExtra?: ReactNode;
  confirmLabel?: string;
  /** Shown instead of the message when the form has nothing to report. */
  showWhenIdle?: ReactNode;
}) {
  const [state, formAction] = useActionState(action, emptyActionState);
  const tokenRef = useRef({});
  const [showingToken, setShowingToken] = useState<object | null>(null);

  useEffect(() => {
    if (state?.ok && state.message) {
      setShowingToken(tokenRef.current);
      announceSuccess(tokenRef.current);
      const timer = setTimeout(() => {
        setShowingToken((current) => (current === tokenRef.current ? null : current));
      }, 8000);
      return () => clearTimeout(timer);
    }
    if (state && !state.ok) setShowingToken(null);
  }, [state]);

  useEffect(
    () =>
      subscribeSuccess((token) => {
        if (token !== tokenRef.current) setShowingToken(null);
      }),
    [],
  );

  const visibleMessage = state?.message && (!state.ok || showingToken === tokenRef.current) ? state.message : null;
  return (
    <form action={formAction} className={className} encType={encType}>
      {children}
      {!hideMessage && visibleMessage ? (
        <div className={cn("alert", state?.ok ? "alert-success" : "alert-error")} role={state?.ok ? "status" : "alert"} style={{ marginTop: 14 }}>
          {state?.ok ? <Check size={17} /> : <CircleAlert size={17} />}
          <span>{visibleMessage}</span>
        </div>
      ) : (
        showWhenIdle || null
      )}
      {submitLabel ? (
        <div className={cn("form-actions", actionsClassName)} style={{ marginTop: 16 }}>
          {confirmTitle ? (
            <ConfirmSubmit className={submitClassName} confirmTitle={confirmTitle} confirmMessage={confirmMessage || "This action cannot be undone."} confirmLabel={confirmLabel || submitLabel || "Confirm"} extra={confirmExtra}>
              {submitLabel}
            </ConfirmSubmit>
          ) : (
            <SubmitButton className={submitClassName} pendingText={pendingText}>
              {submitLabel}
            </SubmitButton>
          )}
          {secondary}
        </div>
      ) : secondary ? (
        <div className={cn("form-actions", actionsClassName)} style={{ marginTop: 16 }}>
          {secondary}
        </div>
      ) : null}
    </form>
  );
}
