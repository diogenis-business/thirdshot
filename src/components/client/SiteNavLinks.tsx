"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/format";

const LINKS = [
  { href: "/tournaments", label: "Tournaments" },
  { href: "/leagues", label: "Leagues" },
  { href: "/clubs", label: "Clubs" },
  { href: "/rankings", label: "Rankings" },
  { href: "/results", label: "Results" },
];

export function SiteNavLinks() {
  const pathname = usePathname();
  return (
    <nav className="site-nav" aria-label="Main navigation">
      {LINKS.map((link) => {
        const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link key={link.href} href={link.href} className={cn(active && "active")}>
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
