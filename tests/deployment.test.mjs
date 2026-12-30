import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { handle, origin } from "../scripts/local.mjs";
import { offlineWorker } from "../scripts/margin-offline.mjs";
import { before, folder, start, stores, workerFor } from "./worker.mjs";
const host = new URL(origin).host;
const load = (path) =>
  handle(new Request(origin + path, { headers: { host } }));
const earlier = [
    "margin-shell-988b36f51e811463",
    "margin-shell-5f60f51a5f562783",
    "margin-shell-276785bd2dd27caf",
    "margin-shell-ec996482bb9719e0",
  ],
  last = earlier.at(-1);
// The offline worker of a small website.
const small = { "./": "page", "app.js": "script" };
const worker = (stored, pages) =>
  start(workerFor(small, "v1"), {
    all: stores(stored),
    site: (path) => small[path],
    pages,
  });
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
  const files = JSON.parse(sw.match(/const FILES = (\{[^}]*\});/)[1]),
    paths = Object.keys(files).map(at);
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

  // The real worker with the real files, which it compares with its list.
  const { all, open, run, ask } = start(readFileSync("public/sw.js", "utf8"), {
    site: (path) =>
      readFileSync("public/" + (path === "./" ? "index.html" : path)),
  });
  await run("install");
  const [kept] = all.values();
  for (const url of kept.keys()) inside(url);
  assert.equal((await ask("check")).left, 0);
  assert.equal(await (await open(folder)).text(), html);
  assert.equal(
    await (await open(folder + "app.js?v=13")).text(),
    readFileSync("public/app.js", "utf8"),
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
  const { all, run } = worker({ [last]: [before, before + "app.js"] }, [
    before,
  ]);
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
test("The privacy policy is on the home page and names everyone who gets something from the browser", () => {
  const [html, page, drive] = ["index.html", "privacy.html", "drive.js"].map(
      (name) => readFileSync("public/" + name, "utf8"),
    ),
    // Chinese and English
    versions = page
      .replace(/\s+/g, " ")
      .split(/(?=<article)/)
      .slice(1);
  for (const name of ["privacy", "terms"])
    assert.match(html, RegExp('<a\\s[^>]*href="' + name + '\\.html"'));
  assert.equal(versions.length, 2);
  const names = {
    "accounts.google.com": "Google Drive",
    "www.googleapis.com": "Google Drive",
    "generativelanguage.googleapis.com": "Gemini",
    "api.openalex.org": "OpenAlex",
    "api.semanticscholar.org": "Semantic Scholar",
    "api.crossref.org": "Crossref",
    "arxiv.org": "arXiv",
  };
  const [, rule] = html.match(
    /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/,
  );
  for (const [, host] of rule.matchAll(/https:\/\/([^\s/;]+)/g)) {
    assert.ok(names[host], "public/privacy.html does not cover " + host);
    for (const text of versions) assert.ok(text.includes(names[host]), host);
  }
  const permissions = [
    ...drive.matchAll(/googleapis\.com\/auth\/([\w.]+)/g),
  ].map(([, name]) => name);
  assert.ok(permissions.length);
  for (const name of permissions)
    for (const text of versions)
      assert.ok(text.includes("<code>" + name + "</code>"), name);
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
    return Response.json({ name: "models/gemini-3.5-flash-lite" });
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
test("The offline worker belongs to the files that are here now", () => {
  assert.ok(
    readFileSync("public/sw.js", "utf8") === offlineWorker().text,
    "run npm run build",
  );
});
test("A release is refused with files that are not on the list, keys or an old offline worker", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "mypapernotes-release-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => spawnSync("git", args, { cwd, encoding: "utf8" });
  if (git("init", "-q").status !== 0) return t.skip("git is not installed");
  for (const name of [
    ".github",
    ".gitignore",
    ".nojekyll",
    "README.md",
    "Start-MyPaperNotes.command",
    "index.html",
    "lib",
    "package.json",
    "public",
    "scripts",
  ])
    cpSync(name, join(cwd, name), { recursive: true });
  mkdirSync(join(cwd, "tests"));
  const check = () => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ["scripts/check-release.mjs"],
      { cwd, encoding: "utf8" },
    );
    return { status, said: stdout + stderr };
  };
  git("add", "-A");
  const fine = check();
  assert.equal(fine.status, 0, fine.said);
  const put = (name, text) => writeFileSync(join(cwd, name), text);
  // The project ignores these, so a push does not take them along.
  put("thesis.pdf", "%PDF-");
  put("papers.mypapernotes", "backup");
  assert.equal(check().status, 0);
  for (const [name, text, expected] of [
    ["notes.txt", "my notes", /不在發布清單內：notes\.txt/],
    ["tests/letter.docx", "private", /不在發布清單內：tests\/letter\.docx/],
    ["public/extra.js", "", /不在發布清單內：public\/extra\.js/],
    [
      "tests/key.test.mjs",
      "AIza" + "x".repeat(35),
      /疑似金鑰的內容：tests\/key\.test\.mjs/,
    ],
  ])
    for (const added of [false, true]) {
      put(name, text);
      if (added) git("add", name);
      const { status, said } = check();
      assert.equal(status, 1, name);
      assert.match(said, expected);
      git("rm", "-q", "--cached", name);
      rmSync(join(cwd, name));
    }
  const style = readFileSync("public/style.css");
  put("public/style.css", style + "\n/* changed */");
  assert.match(check().said, /sw\.js 不是最新的/);
  put("public/style.css", style);
  rmSync(join(cwd, "public/app.js"));
  assert.match(check().said, /缺少檔案：public\/app\.js/);
  assert.equal(check().status, 1);
});
test("Build refuses private documents in public before generating a new cache", (t) => {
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
