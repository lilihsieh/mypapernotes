import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handle, origin } from "../scripts/local.mjs";
const host = new URL(origin).host;
const load = (path) =>
  handle(new Request(origin + path, { headers: { host } }));
test("The place where the website starts is stable and all its files are available", async () => {
  const html = await (await load("/")).text();
  assert.ok(html.includes('id="shelfTitle"'));
  assert.ok(html.includes('id="backupInput"'));
  assert.ok(!html.includes("論文、筆記和資料夾只儲存在這個瀏覽器。"));
  const paths = JSON.parse(readFileSync("scripts/public-files.json", "utf8"))
    .filter((path) => !path.endsWith(".txt"))
    .map((path) => path.slice("public".length));
  for (const entry of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = new URL(entry[1], origin);
    if (url.origin === origin)
      assert.ok(paths.includes(url.pathname), url.pathname);
  }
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
test("The website works in the subfolder that GitHub Pages serves", () => {
  const folder = "https://reader.github.io/mypapernotes/public/",
    entry = readFileSync("index.html", "utf8"),
    links = [...entry.matchAll(/(?:href="|url=)([^"]+)"/g)];
  assert.equal(links.length, 3);
  for (const [, link] of links)
    assert.equal(
      new URL(link, "https://reader.github.io/mypapernotes/").href,
      folder,
    );
  const html = readFileSync("public/index.html", "utf8");
  for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g))
    assert.ok(new URL(link, folder).href.startsWith(folder), link);
});
test("All programs and styles have the number of this version, so that no browser mixes them with those of another", () => {
  const html = readFileSync("public/index.html", "utf8"),
    [first, ...others] = [
      ...html.matchAll(/(?:href|src)="[^"]+\.(?:css|js)([^"]*)"/g),
    ].map(([, number]) => number);
  assert.match(first, /^\?v=\d+$/);
  assert.ok(others.length > 30);
  assert.deepEqual([...new Set(others)], [first]);
  // This one is only loaded when it is needed.
  assert.ok(
    readFileSync("public/gemini.js", "utf8").includes(
      'import("./gemini-core.mjs' + first + '")',
    ),
  );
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
test("A release is refused with files that are not on the list and with keys", (t) => {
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
  // Google gave the owner of the website this one.
  put("google0123456789abcdef.html", "google-site-verification");
  assert.equal(check().status, 0);
  for (const [name, text, expected] of [
    ["notes.txt", "my notes", /不在發布清單內：notes\.txt/],
    ["tests/letter.docx", "private", /不在發布清單內：tests\/letter\.docx/],
    ["public/extra.js", "", /不在發布清單內：public\/extra\.js/],
    ["google-notes.html", "my notes", /不在發布清單內：google-notes\.html/],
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
  rmSync(join(cwd, "public/app.js"));
  assert.match(check().said, /缺少檔案：public\/app\.js/);
  assert.equal(check().status, 1);
});
