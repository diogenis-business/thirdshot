import Link from "next/link";
import { Building2 } from "lucide-react";
import type { Club } from "@prisma/client";
import { setActiveClubAction } from "@/app/actions/manage-club";
import { SubmitButton } from "./SubmitButton";
import { cn } from "@/lib/format";

export function ClubSwitcher({
  clubs,
  activeSlug,
  next = "/manage/club",
}: {
  clubs: Array<{ club: Pick<Club, "id" | "slug" | "name"> }>;
  activeSlug: string | null;
  next?: string;
}) {
  if (clubs.length === 0) return null;
  return (
    <div className="club-switcher">
      <span className="notice-bar" style={{ marginRight: 4 }}>
        <Building2 size={14} /> Working club:
      </span>
      {clubs.map(({ club }) => {
        const active = club.slug === activeSlug;
        if (active) {
          return (
            <span key={club.id} className="badge badge-neutral" style={{ background: "var(--forest)", color: "#fff", borderColor: "var(--forest)" }}>
              {club.name}
            </span>
          );
        }
        return (
          <form action={setActiveClubAction} key={club.id} style={{ display: "inline" }}>
            <input type="hidden" name="slug" value={club.slug} />
            <input type="hidden" name="next" value={next} />
            <SubmitButton className={cn("")} pendingText="Switching…">
              {club.name}
            </SubmitButton>
          </form>
        );
      })}
      <Link href="/manage/clubs" className="tiny muted" style={{ marginLeft: 4 }}>
        All clubs
      </Link>
    </div>
  );
}
