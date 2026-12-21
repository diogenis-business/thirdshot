import Link from "next/link";
import { Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--paper)", display: "flex", flexDirection: "column" }}>
      <div className="wrap" style={{ paddingTop: 24 }}>
        <Logo />
      </div>
      <div className="error-page grow">
        <div>
          <h1>404</h1>
          <h2>That court is not on the map.</h2>
          <p>The page may have moved, or the link may be incomplete. Try the event directory instead.</p>
          <div className="row-wrap" style={{ justifyContent: "center" }}>
            <Link href="/" className="btn btn-primary">
              Back to home
            </Link>
            <Link href="/tournaments" className="btn btn-outline">
              Browse tournaments
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
