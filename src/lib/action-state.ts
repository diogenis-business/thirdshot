export type ActionState = {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
} | null;

export const emptyActionState: ActionState = null;

export function fail(message: string, fieldErrors?: Record<string, string>): ActionState {
  return { ok: false, message, fieldErrors };
}

export function ok(message: string): ActionState {
  return { ok: true, message };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

type ZodIssueLike = { path: PropertyKey[]; message: string };
type ZodLikeError = { issues: ZodIssueLike[] };

export function zodErrors(error: ZodLikeError): ActionState {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : "form";
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  const first = error.issues[0];
  const where = first && first.path.length > 0 ? String(first.path[0]) : "form";
  return {
    ok: false,
    message: first ? `Please check ${where}: ${first.message}` : "Please check the form and try again.",
    fieldErrors,
  };
}
