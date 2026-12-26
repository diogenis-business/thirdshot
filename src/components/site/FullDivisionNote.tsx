import type { CSSProperties } from "react";
import { TriangleAlert, Users } from "lucide-react";
import { fullDivisionNote, fullDivisionWarning } from "@/lib/interclub";
import { cn } from "@/lib/format";

type Props = {
  registeredCount: number;
  maxTeams: number;
  teamSize?: number;
  /** Applications waiting for commissioner review (status APPLIED). */
  appliedCount: number;
  /** "note": the long note on the register page and the public division list. "warning": the short warning on the league page. */
  variant?: "note" | "warning";
  /** Division name. Used by the short warning. */
  divisionName?: string;
  /** Box style: "info" (blue), "warning" (amber) or "dark" (on a dark side box). */
  tone?: "info" | "warning" | "dark";
  className?: string;
  style?: CSSProperties;
};

/** Full-division note for inter-club leagues. One component so the wording stays the same on every page. */
export function FullDivisionNote({ registeredCount, maxTeams, teamSize, appliedCount, variant = "note", divisionName, tone, className, style }: Props) {
  const resolvedTone = tone ?? (variant === "note" ? "info" : "warning");
  const message =
    variant === "note"
      ? fullDivisionNote({ registeredCount, maxTeams, teamSize, appliedCount })
      : fullDivisionWarning({ divisionName, registeredCount, maxTeams, teamSize, appliedCount });
  const Icon = variant === "note" ? Users : TriangleAlert;
  const dark = resolvedTone === "dark";
  return (
    <div
      className={cn("alert", resolvedTone === "info" && "alert-info", resolvedTone === "warning" && "alert-warning", className)}
      role="status"
      style={{
        ...(dark ? { background: "rgba(253, 241, 216, 0.14)", borderColor: "rgba(244, 223, 177, 0.45)", color: "#f6e3b8", fontSize: 12.5 } : null),
        ...style,
      }}
    >
      <Icon size={variant === "note" ? 16 : 17} />
      <span>
        <strong>{message.headline}</strong> {message.body}
      </span>
    </div>
  );
}
