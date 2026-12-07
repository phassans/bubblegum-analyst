import { NextResponse, type NextRequest } from "next/server";

/**
 * Optional HTTP Basic auth for the web app (the AI key has a budget).
 * The Teams webhook is excluded: Microsoft authenticates it with a signed JWT.
 */
export function proxy(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) return NextResponse.next();

  const header = request.headers.get("authorization") ?? "";
  const [scheme, encoded] = header.split(" ");
  if (scheme === "Basic" && encoded) {
    const [, given] = atob(encoded).split(":");
    if (given === password) return NextResponse.next();
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="BubbleGum Analyst"' },
  });
}

export const config = {
  matcher: ["/((?!api/webhooks|_next/static|_next/image|favicon.ico).*)"],
};
