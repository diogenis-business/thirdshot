import Link from "next/link";
import { ArrowRight, CalendarDays, HeartHandshake, ShieldCheck, Sparkles, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { SectionHead } from "@/components/ui";

export const metadata = {
  title: "About",
  description: "Why ThirdShot exists: calm, complete tools for pickleball players, clubs and organizers.",
};

export default async function AboutPage() {
  const [players, clubs, tournaments, leagues, matches] = await Promise.all([
    prisma.user.count({ where: { isActive: true } }),
    prisma.club.count(),
    prisma.tournament.count(),
    prisma.league.count(),
    prisma.match.count({ where: { status: "COMPLETED" } }),
  ]);

  return (
    <>
      <section className="page-hero">
        <div className="wrap">
          <span className="eyebrow">About ThirdShot</span>
          <h1>Built for the people who make game day happen.</h1>
          <p>ThirdShot is a home for pickleball competition: easy for players to join, calm enough for organizers to trust, and complete enough that nobody needs a spreadsheet on the sidelines.</p>
          <div className="page-hero-stats">
            <div>
              <strong>{players}</strong>
              <span>Players on the platform</span>
            </div>
            <div>
              <strong>{clubs}</strong>
              <span>Clubs and venues</span>
            </div>
            <div>
              <strong>{tournaments + leagues}</strong>
              <span>Events and seasons</span>
            </div>
            <div>
              <strong>{matches}</strong>
              <span>Matches completed</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="grid grid-2" style={{ alignItems: "start", gap: 40 }}>
            <div>
              <span className="eyebrow">Our point of view</span>
              <h2 style={{ fontSize: "clamp(28px, 3.6vw, 42px)", margin: "7px 0 15px" }}>The game deserves better than a group chat and a spreadsheet.</h2>
              <div className="prose">
                <p>
                  Pickleball grows because it is easy to start and hard to stop. Then someone volunteers to run the league. Suddenly there are
                  registration forms, partner requests, court rotations, ties in the standings and a dozen people asking what time they play.
                </p>
                <p>
                  We built ThirdShot so that volunteer does not have to hold the whole thing in their head. Every registration, division, team,
                  court, score and standing lives in one connected system. Players see the same accurate information organizers see.
                </p>
                <p>
                  The product is deliberately calm. No confetti, no dark patterns, no fifty-step setup wizard. Clear pages, strong defaults and
                  real tools for the jobs that happen before, during and after play.
                </p>
              </div>
            </div>
            <div className="grid" style={{ gap: 12 }}>
              {[
                { icon: Users, title: "Player-first", text: "Profiles, rankings, match history and registration should feel obvious on a phone at the court." },
                { icon: CalendarDays, title: "Organizer-complete", text: "Tournaments, leagues, sessions, brackets, courts and payments are connected, not separate add-ons." },
                { icon: ShieldCheck, title: "Permissions that hold", text: "Club owners decide what staff can manage. The server checks every action, not just the menu." },
                { icon: HeartHandshake, title: "Independent by design", text: "ThirdShot is an original product with its own brand, copy and code. We compete on quality and clarity." },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div className="card card-pad" key={item.title} style={{ display: "flex", gap: 13, alignItems: "flex-start" }}>
                    <span className="stat-icon">
                      <Icon />
                    </span>
                    <div>
                      <h3 style={{ fontSize: 18, marginBottom: 3 }}>{item.title}</h3>
                      <p className="small muted">{item.text}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="section-sm" style={{ background: "#fff", borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)" }}>
        <div className="wrap">
          <SectionHead
            eyebrow="How we got here"
            title="A small idea from a loud gymnasium."
            description="ThirdShot started after one too many Friday nights spent sorting round-robin scores into a spreadsheet while players waited for the next court call. We thought the software should do the sorting — and the players should be able to see it too."
          />
          <div className="grid grid-4">
            {[
              ["01", "Listen to organizers", "Every feature starts with a real job: a waitlist to clear, a partner to find, a score to correct, a court to fill."],
              ["02", "Make it obvious", "One place for each task. Labels in plain language. Tables that scan quickly on a phone."],
              ["03", "Keep data connected", "A score is not copied into three places. It updates the bracket, the standings, the player record and the event page."],
              ["04", "Stay independent", "Original design and engineering, inspired by the best experiences in the sport but never copied from them."],
            ].map(([num, title, text]) => (
              <div className="step-card" key={num}>
                <div className="step-num">{num}</div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
          <div className="host-band mt-4">
            <div>
              <span className="eyebrow" style={{ color: "#46551f" }}>
                Come play
              </span>
              <h2>There is a court with your name on it.</h2>
              <p>Browse open tournaments and leagues, or bring your own club onto ThirdShot. Both take less time than you think.</p>
            </div>
            <div className="host-band-actions">
              <Link href="/tournaments" className="btn btn-primary btn-lg">
                Find a tournament <ArrowRight size={16} />
              </Link>
              <Link href="/pricing" className="btn btn-outline btn-lg">
                See pricing
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
