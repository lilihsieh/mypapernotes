import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { offlineWorker } from "../scripts/margin-offline.mjs";
import {
  before,
  container,
  folder,
  host,
  print,
  start,
  stores,
  workerFor,
} from "./worker.mjs";

const page = '<h1 id="shelfTitle">',
  first = { "./": page, "app.js": "one", "a.css": "same", "b.css": "same" },
  second = { ...first, "app.js": "two", "new.js": "new" };
const serve = (files) => (path) => files[path];
const names = (all) => [...all.keys()].sort();
const own = (version, at = folder) =>
  "mypapernotes-files " + at + " " + version;
async function installed(files, version, more = {}) {
  const worker = start(workerFor(files, version), {
    site: serve(files),
    ...more,
  });
  await worker.run("install");
  await worker.run("activate");
  return worker;
}

test("Two copies of the website in two folders leave each other's files alone", async () => {
  const all = stores(),
    copy = host + "/copy/public/";
  await installed(first, "v1", { all });
  await installed(second, "v2", { all, at: copy });
  assert.deepEqual(names(all), [own("v2", copy), own("v1")]);
  // Each is replaced by its own next version only.
  await installed(second, "v2", { all });
  assert.deepEqual(names(all), [own("v2", copy), own("v2")]);
  assert.equal(all.get(own("v2", copy)).size, 5);
  // Also when one folder is inside the other.
  const inside = folder + "test/";
  await installed(first, "v1", { all, at: inside });
  await installed(first, "v3", { all });
  assert.equal(all.get(own("v1", inside)).size, 4);
});
test("Earlier names do not tell the folder, so the files in them do", async () => {
  const copy = host + "/copy/public/",
    all = stores({
      "mypapernotes-shell-cb40f4bbe68110c2": [folder, folder + "app.js"],
      "mypapernotes-shell-0000000000000000": [copy, copy + "app.js"],
      "mypapernotes-shell-1111111111111111": [],
      "margin-shell-unknown": [copy],
      "somebody-else": [host + "/other/"],
    });
  await installed(first, "v1", { all });
  assert.deepEqual(names(all), [
    "margin-shell-unknown",
    own("v1"),
    "mypapernotes-shell-0000000000000000",
    "mypapernotes-shell-1111111111111111",
    "somebody-else",
  ]);
});
test("A version that cannot be completed leaves the one in use as it is", async () => {
  const all = stores(),
    one = await installed(first, "v1", { all });
  let files = { ...second, "new.js": undefined };
  const site = (path) => files[path];
  const failed = start(workerFor(second, "v2"), { all, site });
  await assert.rejects(failed.run("install"), /not available: new\.js/);
  assert.equal(await (await one.open(folder + "app.js?v=19")).text(), "one");
  assert.deepEqual(await one.ask("check"), { version: "v1", all: 4, left: 0 });
  // The next attempt only gets what is still missing.
  files = second;
  const again = start(workerFor(second, "v2"), { all, site });
  await again.run("install");
  assert.deepEqual(again.asked, [folder + "new.js"]);
  assert.equal(await (await one.open(folder)).text(), page);
  await again.run("activate");
  assert.deepEqual(names(all), [own("v2")]);
  assert.equal(await (await again.open(folder + "app.js")).text(), "two");
});
test("A file of another version or the sign-in page of a network is never kept", async () => {
  for (const wrong of ["one, but older", "<html>Please sign in</html>", ""]) {
    const files = { ...first, "app.js": wrong },
      worker = start(workerFor(first, "v1"), { site: serve(files) });
    await assert.rejects(worker.run("install"), /fingerprint/);
    assert.ok(!worker.all.get(own("v1")).has(folder + "app.js"));
  }
});
test("A download without enough room gives its space back", async () => {
  const all = stores(),
    one = await installed(first, "v1", { all }),
    full = start(workerFor(second, "v2"), {
      all,
      site: serve(second),
      room: (url) => !url.endsWith("new.js"),
    });
  await assert.rejects(full.run("install"), { name: "QuotaExceededError" });
  assert.deepEqual(names(all), [own("v1")]);
  assert.equal((await one.ask("check")).left, 0);
});
test("The worker knows which files are missing, and gets them when asked", async () => {
  let files = first;
  const worker = await installed(first, "v1", { site: (path) => files[path] }),
    kept = worker.all.get(own("v1"));
  kept.delete(folder + "app.js");
  kept.delete(folder);
  assert.equal((await worker.ask("check")).left, 2);
  files = {};
  assert.equal((await worker.ask("fill")).left, 2, "without a connection");
  assert.equal(kept.size, 2, "the others are still there");
  // The website has moved on: its files do not belong to this version.
  files = second;
  assert.equal((await worker.ask("fill")).left, 1);
  assert.ok(!kept.has(folder + "app.js"));
  files = first;
  assert.equal((await worker.ask("fill")).left, 0);
  for (const data of ["delete", null, { what: "fill" }])
    assert.equal(worker.run("message", { data, ports: [{}] }), undefined);
  assert.equal(worker.run("message", { data: "check", ports: [] }), undefined);
});
test("A lost file comes from the website, and a broken storage never stops the page", async () => {
  const worker = await installed(first, "v1");
  worker.all.get(own("v1")).delete(folder + "app.js");
  assert.equal(await (await worker.open(folder + "app.js")).text(), "one");
  worker.caches.open = async () => {
    throw Error("The storage is broken");
  };
  assert.equal(await (await worker.open(folder)).text(), page);
  assert.equal(worker.open(host + "/app.js"), undefined);
  assert.equal(worker.open("https://elsewhere.invalid/app.js"), undefined);
  assert.equal(worker.open(folder + "app.js", "POST"), undefined);
  assert.equal(worker.open(folder + "my.pdf"), undefined);
});
test("The version changes with every file and with the worker itself", () => {
  const paths = ["public/app.js", "public/index.html"],
    code = readFileSync("scripts/offline-worker.js", "utf8"),
    one = offlineWorker(paths, code);
  assert.equal(offlineWorker(paths, code).version, one.version);
  assert.notEqual(offlineWorker(paths, code + "\n").version, one.version);
  assert.notEqual(offlineWorker(paths.slice(1), code).version, one.version);
  assert.ok(
    one.text.includes('"./": "' + print(readFileSync("public/index.html"))),
  );
});

// The settings window with the real worker behind it. Time runs faster.
function settings(web, options) {
  const nodes = {},
    known = web && container(web, options),
    fast = (work, ms) => setTimeout(work, ms / 50);
  const { LibraryTools } = Function(
    "window",
    "navigator",
    "d",
    "$",
    "setTimeout",
    "queueMicrotask",
    "modal",
    "AutoBackup",
    "I",
    "db",
    "Drive",
    "profileSettings",
    readFileSync("public/library-tools.js", "utf8") +
      "\nreturn { LibraryTools }",
  )(
    { addEventListener() {} },
    { serviceWorker: known },
    { open: true, querySelectorAll: () => [] },
    (name) => (nodes[name] ??= {}),
    fast,
    () => {},
    () => {},
    { draw() {} },
    () => "",
    {},
    { offered: false },
    (part) =>
      LibraryTools.addParts({ dataset: {}, insertAdjacentHTML() {} }, part),
  );
  return {
    known,
    open: () => (LibraryTools.init(), LibraryTools.view("offline")),
    text: () => nodes["#offlineStatus"]?.textContent,
    retry: () => nodes["#retryOffline"].onclick(),
    offered: () => !nodes["#retryOffline"].hidden,
  };
}
const until = async (ready, what) => {
  for (let n = 0; n < 600 && !ready(); n++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(ready(), what || String(ready));
};
const ready = "離線閱讀已就緒",
  failed = "離線需要的檔案還沒存好。請連上網路，再按「再試一次」。";
const offer = (files, version, site = serve(files)) => ({
  source: workerFor(files, version),
  site,
});

test("Reading offline is announced when every file is there, not before", async () => {
  let go;
  const wait = new Promise((resolve) => (go = resolve)),
    web = offer(first, "v1", async (path) => {
      if (path === "b.css") await wait;
      return first[path];
    }),
    window = settings(web);
  window.open();
  await until(() => /3 \/ 4/.test(window.text()));
  assert.match(window.text(), /^準備離線資源中… 已存好 3 \/ 4 個檔案$/);
  assert.equal(window.offered(), false);
  go();
  await until(() => window.text() === ready);
  assert.equal(window.offered(), false);
});
test("A first download that fails is told, and can be tried again", async () => {
  let files = { ...first, "b.css": undefined };
  const web = offer(first, "v1", (path) => files[path]),
    all = stores(),
    window = settings(web, { all });
  window.open();
  await until(() => window.text() === failed);
  assert.equal(window.offered(), true);
  await window.retry();
  await until(() => window.text() === failed, "it can fail again");
  files = first;
  await window.retry();
  await until(() => window.text() === ready);
  assert.equal(window.offered(), false);
});
test("A first download that hangs can be started again", async () => {
  let hangs = true;
  const web = offer(first, "v1", (path) =>
      path === "b.css" && hangs ? new Promise(() => {}) : first[path],
    ),
    window = settings(web);
  window.open();
  await until(() => window.offered());
  assert.match(window.text(), /3 \/ 4/);
  hangs = false;
  await window.retry();
  await until(() => window.text() === ready);
});
test("Lost files are fetched again at the next visit", async () => {
  const web = offer(first, "v1"),
    all = stores(),
    one = settings(web, { all });
  one.open();
  await until(() => one.text() === ready);
  const lose = () => all.get(own("v1")).delete(folder + "app.js");
  lose();
  await one.retry();
  await until(() => one.text() === ready);
  assert.equal(all.get(own("v1")).size, 4);
  // Without a connection it is said, although the worker is active.
  lose();
  web.site = () => Promise.reject(new TypeError("No connection"));
  web.down = true;
  await one.retry();
  await until(() => one.text() === failed);
  assert.equal(one.offered(), true);
});
test("An update that fails changes nothing for the version in use", async () => {
  const web = offer(first, "v1"),
    window = settings(web);
  window.open();
  await until(() => window.text() === ready);
  const reg = await window.known.getRegistration();
  Object.assign(web, offer(second, "v2", serve({ ...second, "new.js": "?" })));
  await reg.update();
  await window.known.work;
  window.open();
  await until(() => window.text() === ready);
  assert.equal(reg.active.source, workerFor(first, "v1"));
  // The next one is complete and takes over when the tabs were closed.
  web.site = serve(second);
  await reg.update();
  await window.known.work;
  await reg.next();
  window.open();
  await until(() => window.text() === ready);
  assert.equal(reg.active.source, workerFor(second, "v2"));
});
test("A version that never answers does not count, and one that waits does", async () => {
  const web = {
      source:
        'self.addEventListener("install", (e) => e.waitUntil(1)); self.addEventListener("activate", (e) => e.waitUntil(1)); self.addEventListener("message", () => {});',
      site: serve(second),
    },
    window = settings(web);
  window.open();
  await until(() => window.text() === failed);
  web.source = workerFor(second, "v2");
  await window.retry();
  await until(() => window.text() === ready);
  const reg = await window.known.getRegistration();
  assert.ok(reg.waiting, "the new one waits until the tabs are closed");
});
test("What an earlier version left is removed later when the browser was closed too soon", async () => {
  const web = offer(first, "v1"),
    old = "mypapernotes-shell-cb40f4bbe68110c2",
    all = stores({ [old]: [folder, folder + "app.js"] }),
    window = settings(web, { all });
  await window.known.register();
  await window.known.work;
  const reg = await window.known.getRegistration();
  all.set(old, new Map([[folder, new Response("")]]));
  Object.assign(web, offer(second, "v2"));
  await reg.update();
  await window.known.work;
  // One that still waits must keep its files, and so must the one in use.
  window.open();
  await until(() => window.text() === ready);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(names(all), [own("v1"), own("v2"), old]);
  await reg.next(true);
  assert.equal(names(all).length, 3, "nothing was cleaned yet");
  window.open();
  await until(() => names(all).join() === own("v2"));
  assert.equal(all.get(own("v2")).size, 5);
});
test("A version counts as installed only with every file", async () => {
  const all = stores(),
    // Something else removes the store while the files arrive.
    site = (path) => {
      if (path === "b.css") all.delete(own("v1"));
      return first[path];
    },
    worker = start(workerFor(first, "v1"), { all, site });
  await assert.rejects(worker.run("install"), /not stored/);
});
test("A browser without offline support says so", async () => {
  const window = settings(null);
  window.open();
  assert.equal(window.text(), "這個瀏覽器不支援離線使用，請保持連網。");
  assert.equal(window.offered(), false);
});
