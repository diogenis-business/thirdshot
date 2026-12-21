"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="error-page">
      <div>
        <div className="empty-icon" style={{ margin: "0 auto 14px" }}>
          <span style={{ fontWeight: 700 }}>!</span>
        </div>
        <h2>Something went out of bounds.</h2>
        <p>We could not load this page. Try again, or head back to the directory.</p>
        <div className="row-wrap" style={{ justifyContent: "center" }}>
          <button type="button" className="btn btn-primary" onClick={() => reset()}>
            Try again
          </button>
          <Link href="/" className="btn btn-outline">
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
