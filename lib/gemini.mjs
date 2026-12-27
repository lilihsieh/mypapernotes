// The Mac reader's /api/gemini route. It checks the caller and seals the reader's key
// into a short-lived session, so the browser never has to store the key itself.
import { askGemini, fail, reply, text, ttl } from "../public/gemini-core.mjs";

const enc = new TextEncoder(),
  dec = new TextDecoder();
const to64 = (bytes) => btoa(String.fromCharCode(...bytes));
const from64 = (str) => Uint8Array.from(atob(str), (x) => x.charCodeAt(0));

async function sessionKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(secret.match(/../g), (x) => parseInt(x, 16)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
async function seal(secret, user, apiKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    expires = Date.now() + ttl;
  const body = enc.encode(JSON.stringify({ apiKey, expires }));
  const value = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: enc.encode("margin-gemini/v1/" + user),
    },
    await sessionKey(secret),
    body,
  );
  return { session: to64(iv) + "." + to64(new Uint8Array(value)), expires };
}
async function openSession(secret, user, token) {
  if (!text(token, 2000)) return null;
  const [nonce, cipher, extra] = token.split(".");
  if (extra !== undefined) return null;
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: from64(nonce),
      additionalData: enc.encode("margin-gemini/v1/" + user),
    },
    await sessionKey(secret),
    from64(cipher),
  );
  const record = JSON.parse(dec.decode(plain));
  return record.expires > Date.now() ? record.apiKey : null;
}
export async function serveGemini(req, user, secret, call = fetch) {
  if (!user) return fail(401, "LOGIN");
  const origin = req.headers.get("origin");
  if (!origin || origin !== new URL(req.url).origin) return fail(403, "ORIGIN");
  if (
    req.method !== "POST" ||
    !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") || "")
  )
    return fail(415, "INPUT");
  if (Number(req.headers.get("content-length")) > 180000)
    return fail(413, "INPUT");
  let b;
  try {
    const raw = await req.text();
    if (raw.length > 80000) return fail(413, "INPUT");
    b = JSON.parse(raw);
  } catch {
    return fail(400, "INPUT");
  }
  if (!b || typeof b !== "object" || !Object.hasOwn(b, "action"))
    return fail(400, "INPUT");
  if (b.action !== "connect") {
    let apiKey;
    try {
      apiKey = await openSession(secret, user, b.session);
    } catch {}
    return apiKey
      ? askGemini(b, apiKey, req.signal, call)
      : fail(401, "EXPIRED");
  }
  if (b.confirmFree !== true) return fail(400, "FREE");
  if (!text(b.key, 512) || !/^[A-Za-z0-9_.-]{20,512}$/.test(b.key))
    return fail(400, "KEY");
  const response = await askGemini(b, b.key, req.signal, call);
  if (!response.ok) return response;
  try {
    return reply(200, await seal(secret, user, b.key));
  } catch {
    return fail(503, "SESSION");
  }
}
