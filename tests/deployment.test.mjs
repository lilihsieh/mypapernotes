import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handle, origin } from "../scripts/local.mjs";
const host = new URL(origin).host;
const load = (path) =>
  handle(new Request(origin + path, { headers: { host } }));
const folder = "https://reader.github.io/mypapernotes/public/",
  before = "https://reader.github.io/margin/public/",
  earlier = [
    "margin-shell-988b36f51e811463",
    "margin-shell-5f60f51a5f562783",
    "margin-shell-276785bd2dd27caf",
    "margin-shell-ec996482bb9719e0",
  ],
  last = earlier.at(-1);
// The offline worker with a browser's storage, which all addresses of a website share.
function worker(stored = {}, { html = 'id="shelfTitle"', pages = [] } = {}) {
  const at = (file) => new URL(file.url ?? file, folder).href,
    on = {},
    all = new Map(
      Object.entries(stored).map(([name, urls]) => [
        name,
        new Map(urls.map((url) => [url, new Response("file " + url)])),
      ]),
    ),
    caches = {
      keys: async () => [...all.keys()],
      delete: async (name) => all.delete(name),
      async open(name) {
        if (!all.has(name)) all.set(name, new Map());
        const files = all.get(name);
        return {
          put: async (file, reply) => void files.set(at(file), reply),
          match: async (file) => files.get(at(file)),
          delete: async (file) => files.delete(at(file)),
          keys: async () => [...files.keys()].map((url) => ({ url })),
        };
      },
    },
    self = {
      location: new URL("sw.js", folder),
      addEventListener: (type, work) => (on[type] = work),
      clients: {
        claim: async () => {},
        matchAll: async ({ includeUncontrolled }) =>
          includeUncontrolled ? pages.map((url) => ({ url })) : [],
      },
    };
  Function(
    "self",
    "caches",
    "fetch",
    "Request",
    readFileSync("public/sw.js", "utf8"),
  )(
    self,
    caches,
    async ({ url }) => new Response(url === folder ? html : "file " + url),
    class {
      constructor(path) {
        this.url = at(path);
      }
    },
  );
  const run = (type) => {
    let done;
    on[type]({ waitUntil: (work) => (done = work) });
    return done;
  };
  return { all, on, run };
}
test("The place where the website starts is stable and all offline resources are available", async () => {
  const page = await load("/");
  const html = await page.text();
  assert.ok(html.includes('id="shelfTitle"'));
  assert.ok(html.includes('id="backupInput"'));
  assert.ok(!html.includes("論文、筆記和資料夾只儲存在這個瀏覽器。"));
  const manifest = await (await load("/manifest.webmanifest")).json();
  const at = (path) => new URL(path, origin).pathname;
  assert.equal(at(manifest.start_url), "/");
  const sw = await (await load("/sw.js")).text();
  const paths = JSON.parse(sw.match(/const PATHS\s*=\s*(\[.*\]);/)[1]).map(at);
  for (const entry of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = new URL(entry[1], origin);
    if (url.origin === origin)
      assert.ok(paths.includes(url.pathname), url.pathname);
  }
  for (const { src } of manifest.icons) assert.ok(paths.includes(at(src)));
  for (const path of paths) {
    const r = await load(path + "?v=13");
    assert.equal(r.status, 200, path);
    if (/\.m?js$/.test(path))
      assert.match(r.headers.get("Content-Type"), /javascript/);
    assert.ok((await r.arrayBuffer()).byteLength > 0, path);
  }
  assert.ok(
    !paths.some(
      (x) =>
        x.startsWith("/api/") || /\.(pdf|mypapernotes|marginbackup)$/.test(x),
    ),
  );
});
test("The website starts and works offline from the subfolder that GitHub Pages serves", async () => {
  const at = (path) => new URL(path, folder).href;
  const inside = (path) => assert.ok(at(path).startsWith(folder), path);
  const entry = readFileSync("index.html", "utf8");
  const links = [...entry.matchAll(/(?:href="|url=)([^"]+)"/g)];
  assert.equal(links.length, 3);
  for (const [, link] of links)
    assert.equal(
      new URL(link, "https://reader.github.io/mypapernotes/").href,
      folder,
    );
  const html = readFileSync("public/index.html", "utf8");
  for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) inside(link);
  const manifest = JSON.parse(
    readFileSync("public/manifest.webmanifest", "utf8"),
  );
  assert.equal(at(manifest.start_url), folder);
  assert.equal(at(manifest.scope), folder);
  for (const { src } of manifest.icons) inside(src);

  const { all, on, run } = worker({}, { html });
  await run("install");
  const [kept] = all.values();
  for (const url of kept.keys()) inside(url);
  const open = (url) => {
    let reply;
    on.fetch({
      request: { method: "GET", url },
      respondWith: (r) => (reply = r),
    });
    return reply;
  };
  assert.equal(await (await open(folder)).text(), html);
  assert.equal(
    await (await open(folder + "app.js?v=13")).text(),
    "file " + folder + "app.js",
  );
  assert.equal(open("https://reader.github.io/app.js"), undefined);
});
test("The former address leads to this one in the browsers that know it", async () => {
  const { all, run } = worker({
    [last]: [before, before + "app.js"],
    "margin-shell-unknown": [before],
    "mypapernotes-shell-older": [folder],
    "somebody-else": ["https://reader.github.io/other/"],
  });
  await run("install");
  // Whichever version is still there, it finds the way, also before this one is
  // in charge.
  for (const name of earlier) {
    const page = await (await all.get(name).get(before)).text();
    assert.ok(page.includes('location.replace("' + folder + '")'));
  }
  assert.ok(all.get(last).has(before + "app.js"));
  await run("activate");
  for (const name of earlier)
    assert.deepEqual([...all.get(name).keys()], [before]);
  assert.ok(!all.has("margin-shell-unknown"));
  assert.ok(!all.has("mypapernotes-shell-older"));
  assert.ok(all.has("somebody-else"));
  assert.equal(all.size, earlier.length + 2);
});
test("A page that is still open at the former address keeps its files", async () => {
  const { all, run } = worker(
    { [last]: [before, before + "app.js"] },
    { pages: [before] },
  );
  await run("install");
  await run("activate");
  assert.ok(all.get(last).has(before + "app.js"));
});
test("A new reader gets no leftovers of the former address", async () => {
  const { all, run } = worker();
  await run("install");
  await run("activate");
  assert.equal(all.size, 1);
});
test("The page carries the Mac reader's security policy, because GitHub Pages cannot send one", async () => {
  const mac = (await load("/")).headers.get("Content-Security-Policy");
  const page = readFileSync("public/index.html", "utf8").match(
    /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/,
  )[1];
  assert.equal(
    page,
    mac
      .replace("; frame-ancestors 'none'", "")
      .replace(
        "connect-src 'self' blob:",
        "connect-src 'self' blob: https://generativelanguage.googleapis.com",
      ),
  );
});
test("The Mac reader only serves its own resources on the loopback address", async () => {
  for (const path of [
    "/package.json",
    "/.env",
    "/README.md",
    "/lib/gemini.mjs",
    "/paper.pdf",
    "/sample.mypapernotes",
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
test("Build refuses private documents in public before generating a new cache", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } =
    await import("node:fs");
  const { join, resolve } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { spawnSync } = await import("node:child_process");
  const cwd = mkdtempSync(join(tmpdir(), "mypapernotes-build-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "public"));
  const personal = join(cwd, "public", "test.mypapernotes");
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
