import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { PageHead } from "@/components/ui";
import { cn } from "@/lib/format";
import { prepStep, prepStepBuilt } from "@/lib/prep";

export type PrepRailStep = {
  id: string;
  number: number;
  label: string;
  status: "current" | "check" | "issues" | "edit" | "locked";
  count?: number;
};

/** Focused wizard shell: step rail on the left, step panel and Back/Next on the right. No manage tabs here. */
export function PrepWizard({
  tournamentId,
  eyebrow,
  steps,
  activeStepId,
  prevStepId,
  nextStepId,
  navQuery,
  children,
}: {
  tournamentId: string;
  eyebrow: string;
  steps: PrepRailStep[];
  activeStepId: string;
  prevStepId: string | null;
  nextStepId: string | null;
  /** Extra query text (simulator choices) kept on the Back and Next links. */
  navQuery?: string;
  children: ReactNode;
}) {
  const base = `/manage/tournaments/${tournamentId}/prep`;
  const overview = `/manage/tournaments/${tournamentId}`;
  const active = prepStep(activeStepId);
  const locked = active != null && !prepStepBuilt(active);
  const prev = prepStep(prevStepId);
  const next = prepStep(nextStepId);
  const stepHref = (id: string | undefined) => `${base}?step=${id}${navQuery ? `&${navQuery}` : ""}`;

  let forward: ReactNode = <span />;
  if (!locked && next) {
    forward = (
      <Link href={stepHref(next.id)} className="btn btn-primary">
        Next: {next.label} <ArrowRight size={14} />
      </Link>
    );
  } else if (!locked && active) {
    forward = (
      <Link href={overview} className="btn btn-primary">
        Finish <ArrowRight size={14} />
      </Link>
    );
  }

  return (
    <>
      <PageHead
        eyebrow={eyebrow}
        title="Event Planner"
        actions={
          <Link href={overview} className="btn btn-outline btn-sm">
            <ArrowLeft size={14} /> Exit
          </Link>
        }
      />
      <div className="prep-wizard">
        <nav className="prep-rail" aria-label="Event Planner steps">
          {steps.map((s) => {
            const cls = cn("prep-step", `is-${s.status}`);
            const inner = (
              <>
                <span className="prep-step-num">
                  {s.status === "check" ? <Check size={14} /> : s.status === "issues" ? s.count : s.number}
                </span>
                <span className="prep-step-label">{s.label}</span>
                {s.status === "locked" ? <span className="prep-step-tag">Soon</span> : null}
              </>
            );
            if (s.status === "current" || s.status === "locked") {
              return (
                <span key={s.id} className={cls} aria-current={s.status === "current" ? "step" : undefined}>
                  {inner}
                </span>
              );
            }
            return (
              <Link key={s.id} href={`${base}?step=${s.id}`} className={cls}>
                {inner}
              </Link>
            );
          })}
        </nav>
        <div className="prep-main">
          <section className="prep-panel" aria-label={active ? `${active.label} step` : "Prep step"}>
            {children}
          </section>
          <div className="prep-nav">
            {prev ? (
              <Link href={stepHref(prev.id)} className="btn btn-outline">
                <ArrowLeft size={14} /> {locked ? `Back to ${prev.label}` : "Back"}
              </Link>
            ) : (
              <span />
            )}
            {forward}
          </div>
        </div>
      </div>
    </>
  );
}
