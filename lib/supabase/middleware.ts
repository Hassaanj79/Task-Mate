import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";

// Refreshes the Supabase session cookie on every request and guards the
// protected (app) routes. Follows the official @supabase/ssr pattern:
// always return the `supabaseResponse` object so cookies stay in sync.
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // IMPORTANT: do not run code between createServerClient and getUser().
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname, search } = request.nextUrl;

  const isAuthPage =
    pathname.startsWith("/login") || pathname.startsWith("/signup");
  const isPublic =
    isAuthPage ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/invite") ||
    pathname.startsWith("/download") ||
    // How the API works, for whoever connects something to it.
    pathname === "/developers" ||
    // Shared forms and documents: whoever has the link.
    pathname.startsWith("/f/") ||
    pathname.startsWith("/d/") ||
    // The chat of a website and its help pages, for anyone.
    pathname.startsWith("/m/") ||
    pathname.startsWith("/h/") ||
    pathname === "/forgot-password" ||
    // Token-authenticated: these routes check the caller themselves.
    pathname === "/api/mcp" ||
    pathname.startsWith("/api/v1/") ||
    pathname.startsWith("/api/oauth/") ||
    // The link itself says what it opens, and until when.
    pathname.startsWith("/api/design/handoff/") ||
    // Takes no input and says nothing: it only has waiting emails sent.
    pathname === "/api/crm/deliver" ||
    pathname === "/api/notify" ||
    // MCP clients look here for how to sign in.
    pathname.startsWith("/.well-known/");

  // Not signed in and hitting a protected route -> send to login.
  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // Keep the query so a shared task link still opens the task after login.
    url.searchParams.set("redirect", pathname + search);
    return NextResponse.redirect(url);
  }

  // Signed in but on an auth page -> bounce to the app.
  if (user && isAuthPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
