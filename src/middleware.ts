import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/profile",
  "/my-tournaments",
  "/my-leagues",
  "/my-matches",
  "/notifications",
  "/settings",
  "/checkout",
  "/manage",
  "/admin",
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const needsAuth = PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (!needsAuth) return NextResponse.next();

  const hasSession = Boolean(request.cookies.get("ts_session")?.value);
  if (hasSession) return NextResponse.next();

  const login = new URL("/login", request.url);
  login.searchParams.set("next", pathname + (request.nextUrl.search || ""));
  return NextResponse.redirect(login);
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/profile/:path*",
    "/my-tournaments/:path*",
    "/my-leagues/:path*",
    "/my-matches/:path*",
    "/notifications/:path*",
    "/settings/:path*",
    "/checkout/:path*",
    "/manage/:path*",
    "/admin/:path*",
  ],
};
