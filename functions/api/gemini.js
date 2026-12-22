import { serveGemini } from "../../lib/gemini.mjs";

// The browser supplies its own key. No shared Google key, account database,
// or server-side library is used. The cookie binds encrypted sessions to
// the browser; it does not identify a person.
export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  if (request.headers.get("Origin") !== origin)
    return Response.json(
      { error: "ORIGIN" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  const cookie = request.headers.get("Cookie") || "";
  const existing = cookie.match(
    /(?:^|;\s*)__Host-margin-browser=([a-f0-9]{64})(?:;|$)/,
  )?.[1];
  const id =
    existing ||
    Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  const response = await serveGemini(request, id, env.MARGIN_SESSION_SECRET);
  const result = new Response(response.body, response);
  if (!existing)
    result.headers.append(
      "Set-Cookie",
      "__Host-margin-browser=" +
        id +
        "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800",
    );
  return result;
}
