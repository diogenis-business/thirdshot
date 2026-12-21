import Link from "next/link";
import { Logo } from "@/components/ui";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="footer-brand">
            <Logo light />
            <p>
              ThirdShot brings tournaments, leagues and clubs together in one calm place. Find a game, run a season, or host a
              weekend worth remembering.
            </p>
          </div>
          <div className="footer-col">
            <h4>Play</h4>
            <Link href="/tournaments">Tournaments</Link>
            <Link href="/leagues">Leagues</Link>
            <Link href="/clubs">Clubs</Link>
            <Link href="/rankings">Rankings</Link>
            <Link href="/results">Results</Link>
          </div>
          <div className="footer-col">
            <h4>Organize</h4>
            <Link href="/pricing">Pricing</Link>
            <Link href="/manage/clubs/new">Host an event</Link>
            <Link href="/about">About ThirdShot</Link>
            <Link href="/contact">Contact us</Link>
          </div>
          <div className="footer-col">
            <h4>Account</h4>
            <Link href="/login">Sign in</Link>
            <Link href="/signup">Create account</Link>
            <Link href="/dashboard">Player dashboard</Link>
            <Link href="/notifications">Notifications</Link>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} ThirdShot. Built for the love of the game.</span>
          <span className="row" style={{ gap: 16 }}>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </span>
        </div>
      </div>
    </footer>
  );
}
