// Until the end of 2026 a program in the browser (sw.js) kept a copy of the
// website and answered with it. These browsers have to get the website again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { settle } from "./settle.mjs";

const host = "https://reader.github.io",
  here = host + "/mypapernotes/public/",
  copy = host + "/copy/public/",
  former = host + "/margin/public/";

// The store for files that all folders of one web address share.
// { name: [addresses] }
function shared(stored) {
  const all = new Map(Object.entries(stored));
  return {
    names: () => [...all.keys()],
    keys: async () => [...all.keys()],
    delete: async (name) => all.delete(name),
    open: async (name) => {
      if (!all.has(name)) all.set(name, []);
      return { keys: async () => all.get(name).map((url) => ({ url })) };
    },
  };
}
// The programs of the browser, one for each folder. The page gets the one that
// is responsible for it, which may belong to a folder further up.
function programs(...folders) {
  const left = new Set(folders);
  return {
    left,
    register: () => assert.fail("nothing is installed any more"),
    async getRegistration(path) {
      const page = new URL(path, here).href,
        [scope] = [...left]
          .filter((folder) => page.startsWith(folder))
          .sort((a, b) => b.length - a.length);
      return scope && { scope, unregister: async () => left.delete(scope) };
    },
  };
}
// The page starts.
async function open(caches, serviceWorker, path = "") {
  const input = {};
  Function(
    "navigator",
    "caches",
    "location",
    "$",
    "queueMicrotask",
    readFileSync("public/library-tools.js", "utf8"),
  )(
    { serviceWorker },
    caches,
    new URL(path, here),
    () => input,
    (start) => start(),
  );
  await settle();
  assert.equal(typeof input.onchange, "function", "the page goes on");
}

test("The copy of the website goes away, and nothing else", async () => {
  const others = {
      // What another folder with this website has, also one inside this folder.
      ["mypapernotes-files " + copy + " v2"]: [copy],
      ["mypapernotes-files " + here + "test/ v2"]: [here + "test/"],
      "mypapernotes-shell-0000000000000000": [copy, copy + "app.js"],
      "mypapernotes-shell-1111111111111111": [],
      "mypapernotes-shell-2222222222222222": [here, copy],
      // It leads from the former address to this one.
      "margin-shell-ec996482bb9719e0": [former],
      "margin-qwen3-v1": [here + "model"],
      "somebody-else": [host + "/other/"],
    },
    caches = shared({
      ["mypapernotes-files " + here + " v1"]: [here, here + "app.js"],
      // A download that had not begun.
      ["mypapernotes-files " + here + " v2"]: [],
      "mypapernotes-shell-cb40f4bbe68110c2": [here, here + "app.js"],
      ...others,
    }),
    known = programs(here, copy, former);
  await open(caches, known);
  assert.deepEqual(caches.names(), Object.keys(others));
  assert.deepEqual([...known.left], [copy, former]);
  // From now on there is nothing to do, however the page is opened.
  await open(caches, known, "index.html?a#b");
  assert.deepEqual(caches.names(), Object.keys(others));
  assert.deepEqual([...known.left], [copy, former]);
});
test("A program of the whole web address does not belong to this website", async () => {
  const known = programs(host + "/");
  await open(shared({}), known);
  assert.equal(known.left.size, 1);
});
test("New readers get neither a program nor a copy", async () => {
  const caches = shared({}),
    known = programs();
  await open(caches, known);
  assert.deepEqual(caches.names(), []);
  assert.equal(known.left.size, 0);
});
test("The page also starts in a browser that has or allows none of this", async () => {
  await open(undefined, undefined);
  await open({ keys: () => Promise.reject(Error("denied")) }, programs());
  const known = programs(here);
  known.getRegistration = () => Promise.reject(Error("denied"));
  await open(shared({}), known);
});

test("The program that takes the place of the former one answers nothing", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const on = {};
  let took = 0;
  Function(
    "self",
    readFileSync("public/sw.js", "utf8"),
  )({
    addEventListener: (type, listener) => (on[type] = listener),
    skipWaiting: () => took++,
  });
  // Without "fetch" everything comes from the website.
  assert.deepEqual(Object.keys(on), ["install"]);
  // It is there at once, also for somebody who only looks in for a moment.
  on.install({ waitUntil: () => assert.fail("nothing to wait for") });
  // An open page gets the rest of its files first. Then nobody has to close it
  // before the next one is up to date.
  t.mock.timers.tick(2000);
  assert.equal(took, 0);
  t.mock.timers.tick(1000);
  assert.equal(took, 1);
});
