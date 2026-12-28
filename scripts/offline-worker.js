// Keeps the files of the website in the browser, so that it also opens without a
// connection. scripts/margin-offline.mjs puts VERSION and FILES in front of this
// text and writes public/sw.js. Papers and notes are kept elsewhere (IndexedDB)
// and are never touched here.

// Taken from this file's own address, because GitHub Pages serves the website
// from a subfolder.
const HERE = new URL("./", self.location.href).href;
// All folders of one web address share this storage, also those with another
// copy of the website. So the name says to which folder the files belong.
const OWN = "mypapernotes-files " + HERE + " ",
  NAME = OWN + VERSION;
const paths = Object.keys(FILES),
  allowed = new Set(paths.map((path) => new URL(path, HERE).pathname));

async function missing() {
  const files = await (await caches.open(NAME)).keys(),
    kept = new Set(files.map((file) => file.url));
  return paths.filter((path) => !kept.has(new URL(path, HERE).href));
}
// Gets what is not there yet, so an interrupted download goes on where it was.
// The browser compares every file with the fingerprint in FILES: a file of
// another version, or the sign-in page of a network, is never kept.
async function fill() {
  const cache = await caches.open(NAME),
    wanted = await missing();
  async function get(path) {
    const file = await fetch(
      new Request(path, {
        cache: "reload",
        credentials: "same-origin",
        redirect: "error",
        integrity: FILES[path],
      }),
    );
    if (!file.ok) throw Error("This file is not available: " + path);
    await cache.put(path, file);
  }
  // A few at a time, to leave the connection to the reader. When one fails, the
  // others beside it are still stored before the attempt ends.
  for (let i = 0; i < wanted.length; i += 4) {
    const results = await Promise.allSettled(wanted.slice(i, i + 4).map(get)),
      failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  }
  if ((await missing()).length) throw Error("Some files were not stored.");
}

// Until December 2026 the website was at /margin/public/. A browser that was
// there still opens its own copy of one of these versions, which gets no more
// updates. They delete all other copies whose name starts with "margin-shell-".
const BEFORE = new URL("../../margin/public/", self.location.href).href;
const EARLIER = [
  "988b36f51e811463",
  "5f60f51a5f562783",
  "276785bd2dd27caf",
  "ec996482bb9719e0",
].map((version) => "margin-shell-" + version);
async function leadHere() {
  if (!(await caches.keys()).some((name) => EARLIER.includes(name))) return;
  for (const name of EARLIER) {
    const page = new Response(
      '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>My Paper Notes</title><script>location.replace("' +
        HERE +
        '")</script><a href="' +
        HERE +
        '">網站搬到新網址了，請按這裡。</a></html>',
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
    await (await caches.open(name)).put(BEFORE, page);
  }
}

self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      try {
        await fill();
      } catch (error) {
        // What was already stored helps the next attempt, unless there is no
        // room: then papers and notes need it more.
        if (error?.name === "QuotaExceededError") await caches.delete(NAME);
        throw error;
      }
      // Not in "activate", which Safari cuts short when it is being closed.
      await leadHere().catch(() => {});
    })(),
  ),
);

// Whether a store has files, and all of them belong to this folder. The names
// of earlier versions do not tell.
async function belongs(name, folder) {
  const files = await (await caches.open(name)).keys();
  return !!files.length && files.every((file) => file.url.startsWith(folder));
}
async function clean() {
  const pages = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  // A page that is still open at the former address needs its files for now.
  const inUse = pages.some((page) => page.url.startsWith(BEFORE));
  for (const name of await caches.keys()) {
    if (name === NAME) continue;
    if (
      name.startsWith(OWN) ||
      (name.startsWith("mypapernotes-shell-") && (await belongs(name, HERE)))
    )
      await caches.delete(name);
    else if (inUse || !name.startsWith("margin-shell-")) continue;
    else if (EARLIER.includes(name)) {
      // Only the page that leads here stays.
      const cache = await caches.open(name);
      for (const file of await cache.keys())
        if (file.url !== BEFORE) await cache.delete(file);
    } else if (await belongs(name, BEFORE)) await caches.delete(name);
  }
}
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      // Leftovers cost some space, but this version works with them as well.
      await clean().catch(() => {});
      await self.clients.claim();
    })(),
  ),
);

// The page asks whether every file is there. "fill" gets missing ones first.
// "clean" removes what earlier versions left, in case "activate" was cut short.
// The page only asks this of the version in use, when no other one is coming.
const jobs = { check: async () => {}, fill, clean };
self.addEventListener("message", (event) => {
  const [port] = event.ports,
    what = event.data;
  if (!port || typeof what !== "string" || !Object.hasOwn(jobs, what)) return;
  event.waitUntil(
    (async () => {
      await jobs[what]().catch(() => {});
      const left = await missing().catch(() => paths);
      port.postMessage({
        version: VERSION,
        all: paths.length,
        left: left.length,
      });
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event,
    url = new URL(request.url);
  // Nothing else is answered here: no other addresses, no questions to Gemini
  // and no papers.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (!allowed.has(url.pathname)) return;
  event.respondWith(
    (async () => {
      const kept = await caches
        .open(NAME)
        .then((cache) => cache.match(url.pathname))
        .catch(() => null);
      return kept || fetch(request);
    })(),
  );
});
