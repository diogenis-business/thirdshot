import { BarChart3, CalendarDays, Trophy, Users } from "lucide-react";
import { Logo } from "@/components/ui";

const POINTS = [
  { icon: Trophy, title: "Tournaments that run themselves", text: "Brackets, pools, court calls and standings update as scores go in." },
  { icon: CalendarDays, title: "Leagues with a real season", text: "Schedules, sessions, teams and player stats stay in one place." },
  { icon: Users, title: "A profile that follows your game", text: "Ratings, results and every event you have played, ready to share." },
  { icon: BarChart3, title: "Club tools without the clutter", text: "Members, courts, events and payments under one calm roof." },
];

export function AuthArt({ eyebrow, title, lede }: { eyebrow: string; title: React.ReactNode; lede: string }) {
  return (
    <aside className="auth-art">
      <div style={{ position: "relative", zIndex: 2 }}>
        <Logo light />
      </div>
      <div className="auth-art-copy">
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        <p>{lede}</p>
        <div className="auth-points">
          {POINTS.map((point) => {
            const Icon = point.icon;
            return (
              <div className="auth-point" key={point.title}>
                <span className="auth-point-icon">
                  <Icon />
                </span>
                <div>
                  <strong>{point.title}</strong>
                  <span>{point.text}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="auth-art-foot">ThirdShot · Where every rally counts.</div>
    </aside>
  );
}
