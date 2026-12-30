// Local-only launcher. The process never reads the user's PDFs or IndexedDB.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { serveGemini } from "../lib/gemini.mjs";

const root = new URL("../public/", import.meta.url);
const port = 43186,
  host = "127.0.0.1",
  address = host + ":" + port;
export const origin = "http://" + address;
const key = randomBytes(32).toString("hex");
const permitted = JSON.parse(
  readFileSync(new URL("./public-files.json", import.meta.url), "utf8"),
);
const assets = new Set(
  permitted
    .filter((path) => !path.endsWith(".txt"))
    .map((path) => path.slice("public".length)),
);
assets.add("/");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".bin": "application/octet-stream",
  ".traineddata": "application/octet-stream",
};
const csp =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob:; worker-src 'self' blob:; frame-src https://accounts.google.com/gsi/; connect-src 'self' blob: https://api.openalex.org https://api.semanticscholar.org https://api.crossref.org https://arxiv.org https://www.googleapis.com https://accounts.google.com/gsi/; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const reject = (status, code) =>
  Response.json(
    { error: code },
    { status, headers: { "Cache-Control": "no-store" } },
  );
export async function handle(request, call = fetch) {
  const url = new URL(request.url);
  if (url.origin !== origin || request.headers.get("host") !== address)
    return reject(403, "ORIGIN");
  if (url.pathname === "/api/gemini") {
    if (request.headers.get("origin") !== origin) return reject(403, "ORIGIN");
    return serveGemini(request, "local-browser", key, call);
  }
  if (request.method !== "GET" && request.method !== "HEAD")
    return reject(405, "INPUT");
  if (!assets.has(url.pathname)) return reject(404, "NOT_FOUND");
  const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const body =
    request.method === "HEAD" ? null : readFileSync(new URL(name, root));
  return new Response(body, {
    headers: {
      "Content-Type": mime[extname(name)] || "application/octet-stream",
      "Content-Security-Policy": csp,
      // The browsers' own rule, which the website on GitHub Pages has as well.
      // Google wants to know which website asks for its window.
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
// "call" asks Google. A test can put something else in its place.
export function createReader(call = fetch) {
  return createServer(async (req, res) => {
    const ctrl = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) ctrl.abort();
    });
    try {
      if (
        req.headers.host !== address ||
        !req.url.startsWith("/") ||
        req.url.startsWith("//")
      ) {
        res.writeHead(403);
        res.end();
        return;
      }
      let body;
      if (req.method === "POST") {
        const most = 180000;
        let size = 0;
        const chunks = [];
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > most) break;
          chunks.push(chunk);
        }
        if (size > most) {
          // The rest is read and forgotten. If the connection broke while the
          // browser is still sending, it would never see the answer.
          req.resume();
          res.writeHead(413);
          res.end();
          return;
        }
        body = Buffer.concat(chunks);
      }
      const request = new Request(origin + req.url, {
        method: req.method,
        headers: req.headers,
        body,
        signal: ctrl.signal,
      });
      const response = await handle(request, call);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.fromWeb(response.body), res);
      else res.end();
    } catch {
      if (!res.headersSent) res.writeHead(500, { "Cache-Control": "no-store" });
      res.end();
    }
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const reader = createReader();
  reader.on("error", (e) => {
    console.error(
      e.code === "EADDRINUSE"
        ? "此連接埠正在使用中。若已開啟 My Paper Notes，請回到原本的分頁。"
        : "無法啟動本機網站。",
    );
    process.exitCode = 1;
  });
  reader.listen(port, host, () => {
    console.log("My Paper Notes 已啟動。使用瀏覽器開啟 " + origin + "/");
    console.log("閱讀期間可將此視窗縮小。按 Control + C 結束本機服務。");
    if (process.platform === "darwin" && process.argv.includes("--open"))
      execFile("/usr/bin/open", [origin + "/"], (err) => {
        if (err) console.log("請在瀏覽器開啟上方網址。");
      });
  });
}
