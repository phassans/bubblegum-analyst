import { NextResponse, type NextRequest } from "next/server";

/**
 * Optional HTTP Basic auth for the web app (the AI key has a budget).
 * The Teams webhook is excluded: Microsoft authenticates it with a signed JWT.
 */
export function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) return NextResponse.next();

  if (basicAuthPassword(request.headers.get("authorization")) === password) return NextResponse.next();
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="BubbleGum Analyst"' },
  });
}

/** The password from a Basic auth header (it may itself contain ":"), or null if the header is missing or malformed. */
function basicAuthPassword(header: string | null): string | null {
  const [scheme, encoded] = header?.split(" ") ?? [];
  if (scheme !== "Basic" || !encoded) return null;
  try {
    const decoded = atob(encoded);
    const colon = decoded.indexOf(":");
    return colon === -1 ? null : decoded.slice(colon + 1);
  } catch {
    return null;
  }
}

export const config = {
  matcher: ["/((?!api/webhooks|_next/static|_next/image|favicon.ico).*)"],
};
