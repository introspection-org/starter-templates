import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function withRefreshedCookies(next: NextResponse, source: NextResponse): NextResponse {
  source.cookies.getAll().forEach((cookie) => next.cookies.set(cookie));
  return next;
}

export async function updateSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return new NextResponse("Supabase configuration is missing", { status: 500 });
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const subject = data?.claims.sub;
  const isAuthRoute = request.nextUrl.pathname.startsWith("/auth");
  if (!subject && !isAuthRoute) {
    if (request.nextUrl.pathname.startsWith("/api/")) return withRefreshedCookies(new NextResponse("Authentication required", { status: 401 }), response);
    const destination = request.nextUrl.clone();
    destination.pathname = "/auth";
    destination.search = "";
    destination.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
    return withRefreshedCookies(NextResponse.redirect(destination), response);
  }
  if (subject && request.nextUrl.pathname === "/auth") {
    const destination = request.nextUrl.clone();
    destination.pathname = "/";
    destination.search = "";
    return withRefreshedCookies(NextResponse.redirect(destination), response);
  }
  return response;
}
