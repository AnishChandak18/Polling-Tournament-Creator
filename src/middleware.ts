import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { LOCAL_DEV_USER_COOKIE, isLocalDevMode } from "@/lib/local-dev";

function createSupabaseMiddlewareClient(request: NextRequest) {
  const response = NextResponse.next({ request });
  const env = getSupabaseEnv();
  if (!env) return { supabase: null, response };

  const supabase = createServerClient(
    env.url,
    env.anonKey,
    {
      cookies: {
        get(name) {
          return request.cookies.get(name)?.value;
        },
        set(name, value, options) {
          request.cookies.set({ name, value, ...options });
          response.cookies.set({ name, value, ...options });
        },
        remove(name, options) {
          request.cookies.set({ name, value: "", ...options });
          response.cookies.set({ name, value: "", ...options });
        },
      },
    }
  );

  return { supabase, response };
}

function hasSupabaseSessionCookie(request: NextRequest) {
  const cookies = request.cookies.getAll();
  return cookies.some(({ name }) => name.startsWith("sb-") && name.includes("auth-token"));
}

function isProtectedPath(pathname: string) {
  return (
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/tournaments") ||
    pathname === "/predictions" ||
    pathname === "/leaderboard" ||
    pathname === "/profile" ||
    pathname === "/results" ||
    pathname === "/onboarding"
  );
}

/**
 * Local dev mode (see src/lib/local-dev.ts): Supabase is not used at all. The
 * `sp_local_user` cookie set by the /login picker stands in for the session.
 * /login stays reachable while signed in so it can be used to switch users.
 */
function localDevMiddleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const signedIn = Boolean(request.cookies.get(LOCAL_DEV_USER_COOKIE)?.value);
  const toLogin = () => {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (isProtectedPath(pathname)) url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  };

  if (isProtectedPath(pathname) && !signedIn) return toLogin();

  // Email sign-up / password flows need Supabase; the picker replaces them locally.
  if (
    pathname === "/signup" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/auth/callback"
  ) {
    return toLogin();
  }

  if (pathname.startsWith("/setup")) {
    const url = request.nextUrl.clone();
    url.pathname = signedIn ? "/dashboard" : "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next({ request });
}

export async function middleware(request: NextRequest) {
  if (isLocalDevMode()) return localDevMiddleware(request);

  const { supabase, response } = createSupabaseMiddlewareClient(request);

  const pathname = request.nextUrl.pathname;
  const isProtectedRoute = isProtectedPath(pathname);
  const isSetupRoute = pathname.startsWith("/setup");
  const isAuthGateRoute =
    pathname === "/login" || pathname === "/signup" || pathname === "/forgot-password";

  if (!supabase) {
    if (isProtectedRoute) {
      const url = request.nextUrl.clone();
      url.pathname = "/setup";
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
    return response;
  }

  // Fast path: no session cookie → unauthenticated for routing purposes.
  const hasSessionCookie = hasSupabaseSessionCookie(request);
  if (!hasSessionCookie) {
    if (isProtectedRoute) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
    return response;
  }

  // Has a Supabase auth cookie. Do NOT call supabase.auth.getUser() here — that adds a
  // network round-trip on every navigation; Server Components already validate via getAuthContext().
  // We only use cookie presence for redirects; invalid/expired sessions are handled on the page.

  if (isProtectedRoute) {
    return response;
  }

  if (isAuthGateRoute) {
    const next = request.nextUrl.searchParams.get("next");
    if (next && next.startsWith("/") && !next.startsWith("//")) {
      return NextResponse.redirect(new URL(next, request.url));
    }
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (isSetupRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/tournaments/:path*",
    "/predictions",
    "/leaderboard",
    "/profile",
    "/results",
    "/onboarding",
    "/login",
    "/signup",
    "/forgot-password",
    "/reset-password",
    "/auth/callback",
    "/setup",
  ],
};

