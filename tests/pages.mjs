import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/gemini.js";

// Run the real Pages handler with a per-test transport. Never contact Google.
export function createPagesClient(t, provider) {
  const env = { MARGIN_SESSION_SECRET: "ab".repeat(32) };
  let cookie;
  t.mock.method(globalThis, "fetch", (url, options) => {
    assert.equal(options.redirect, "manual");
    return provider(new Request(url, options));
  });
  return async (url, options) => {
    const request = new Request(url, options);
    if (cookie) request.headers.set("Cookie", cookie);
    const response = await onRequestPost({ request, env });
    if (!cookie) {
      const header = response.headers.get("Set-Cookie");
      assert.match(
        header,
        /^__Host-margin-browser=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict;/,
      );
      cookie = header.split(";")[0];
    }
    return response;
  };
}
