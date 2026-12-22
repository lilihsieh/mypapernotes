import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handle, origin } from "../scripts/local.mjs";
import { onRequestPost } from "../functions/api/gemini.js";
const host = new URL(origin).host;
const load = (path) =>
  handle(new Request(origin + path, { headers: { host } }));
test("The place where Margin starts is stable and all offline resources are available", async () => {
  const page = await load("/");
  const html = await page.text();
  assert.ok(html.includes('id="shelfTitle"'));
  assert.ok(html.includes('id="backupInput"'));
  assert.ok(!html.includes("論文、筆記和資料夾只儲存在這個瀏覽器。"));
  const manifest = await (await load("/manifest.webmanifest")).json();
  assert.equal(manifest.start_url, "/");
  const sw = await (await load("/sw.js")).text();
  const paths = JSON.parse(sw.match(/const PATHS\s*=\s*(\[.*\]);/)[1]);
  for (const entry of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = new URL(entry[1], origin);
    if (url.origin === origin)
      assert.ok(paths.includes(url.pathname), url.pathname);
  }
  for (const { src } of manifest.icons) assert.ok(paths.includes(src));
  for (const path of paths) {
    const r = await load(path + "?v=13");
    assert.equal(r.status, 200, path);
    if (/\.m?js$/.test(path))
      assert.match(r.headers.get("Content-Type"), /javascript/);
    assert.ok((await r.arrayBuffer()).byteLength > 0, path);
  }
  assert.ok(
    !paths.some(
      (x) => x.startsWith("/api/") || /\.(pdf|marginbackup)$/.test(x),
    ),
  );
});
test("The Mac reader only serves its own resources on the loopback address", async () => {
  for (const path of [
    "/package.json",
    "/.env",
    "/README.md",
    "/lib/gemini.mjs",
    "/_headers",
    "/paper.pdf",
    "/sample.marginbackup",
  ])
    assert.equal((await load(path)).status, 404);
  assert.equal(
    (
      await handle(
        new Request(origin + "/", { headers: { host: "elsewhere.invalid" } }),
      )
    ).status,
    403,
  );
});
const post = (action, from = origin) =>
  new Request(origin + "/api/gemini", {
    method: "POST",
    headers: { host, origin: from, "Content-Type": "application/json" },
    body: JSON.stringify(action),
  });
test("Mac reader supports Gemini sessions and translation with a simulated provider", async () => {
  const key = "invalid_test_key_0123456789";
  const login = { action: "connect", confirmFree: true, key };
  const elsewhere = await handle(post(login, "https://elsewhere.invalid"), () =>
    assert.fail(),
  );
  assert.equal(elsewhere.status, 403);
  const hello = await handle(post(login), async (_url, opts) => {
    assert.equal(opts.headers["x-goog-api-key"], key);
    return Response.json({ name: "models/gemini-3.1-flash-lite" });
  });
  const auth = await hello.json();
  assert.equal(hello.status, 200);
  assert.ok(!JSON.stringify(auth).includes(key));
  const result = await handle(
    post({
      action: "translate",
      text: "People read papers.",
      session: auth.session,
    }),
    async (_url, opts) => {
      assert.ok(!opts.body.includes(key));
      return Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: { parts: [{ text: "人們閱讀論文。" }] },
          },
        ],
      });
    },
  );
  assert.equal(result.status, 200);
  assert.match(await result.text(), /人們閱讀論文/);
});
test("Cloudflare route and secret requirements are in place", async () => {
  const routes = JSON.parse(readFileSync("public/_routes.json", "utf8"));
  assert.ok(routes.include.includes("/api/gemini"));
  const r = await onRequestPost({ request: post({}), env: {} });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, "CONFIG");
  assert.equal(
    (
      await onRequestPost({
        request: post({}, "https://other.invalid"),
        env: {},
      })
    ).status,
    403,
  );
});

test("Build refuses private documents in public before generating a new cache", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } =
    await import("node:fs");
  const { join, resolve } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { spawnSync } = await import("node:child_process");
  const cwd = mkdtempSync(join(tmpdir(), "margin-build-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "public"));
  const personal = join(cwd, "public", "test.marginbackup");
  writeFileSync(personal, "sample");
  const build = spawnSync(
    process.execPath,
    [resolve("scripts/margin-offline.mjs")],
    { cwd, encoding: "utf8" },
  );
  assert.notEqual(build.status, 0);
  assert.match(build.stderr, /未列入部署清單/);
  assert.equal(readFileSync(personal, "utf8"), "sample");
  assert.ok(!existsSync(join(cwd, "public", "sw.js")));
});
