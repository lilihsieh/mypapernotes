// The offline worker (public/sw.js) in a stand-in for the browser: its storage,
// which all folders of one web address share, and the life of a worker.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const host = "https://reader.github.io",
  folder = host + "/mypapernotes/public/",
  before = host + "/margin/public/";
export const print = (text) =>
  "sha256-" + createHash("sha256").update(text).digest("base64");
// A worker for a small website: the files as { path: text }.
export const workerFor = (files, version) =>
  "const VERSION = " +
  JSON.stringify(version) +
  ", FILES = " +
  JSON.stringify(
    Object.fromEntries(
      Object.entries(files).map(([path, text]) => [path, print(text)]),
    ),
  ) +
  ";\n" +
  readFileSync("scripts/offline-worker.js", "utf8");

// { name of a store: [addresses] } as earlier versions left it.
export const stores = (stored = {}) =>
  new Map(
    Object.entries(stored).map(([name, urls]) => [
      name,
      new Map(urls.map((url) => [url, new Response("file " + url)])),
    ]),
  );
// "site" is what the website serves at this moment: a function from a path to
// its text, nothing for a file that is not there, or a promise that never ends.
export function start(
  source,
  { all = stores(), at = folder, site, pages = [], room = () => true },
) {
  const on = {},
    asked = [],
    address = (file) => new URL(file.url ?? file, at).href;
  const caches = {
    keys: async () => [...all.keys()],
    delete: async (name) => all.delete(name),
    async open(name) {
      if (!all.has(name)) all.set(name, new Map());
      const files = all.get(name);
      return {
        async put(file, reply) {
          if (!room(address(file)))
            throw new DOMException("No room", "QuotaExceededError");
          files.set(address(file), reply);
        },
        match: async (file) => files.get(address(file))?.clone(),
        delete: async (file) => files.delete(address(file)),
        keys: async () => [...files.keys()].map((url) => ({ url })),
      };
    },
  };
  // As a browser does it, a file with another fingerprint is an error.
  async function fetch({ url, integrity }) {
    asked.push(url);
    const text = await site(url.slice(at.length) || "./");
    if (text === undefined) return new Response("", { status: 404 });
    if (integrity && integrity !== print(text))
      throw new TypeError("Another fingerprint");
    return new Response(text);
  }
  const self = {
    location: new URL("sw.js", at),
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
    source,
  )(
    self,
    caches,
    fetch,
    class {
      constructor(path, options) {
        Object.assign(this, options, { url: address(path) });
      }
    },
  );
  const run = (type, event = {}) => {
    let done;
    on[type]({ ...event, waitUntil: (work) => (done = work) });
    return done;
  };
  return {
    all,
    asked,
    caches,
    run,
    // What the page gets for an address, and undefined if it is not answered.
    open(url, method = "GET") {
      let reply;
      on.fetch({ request: { method, url }, respondWith: (r) => (reply = r) });
      return reply;
    },
    // Asks as the page does.
    ask: (data) =>
      new Promise((resolve) =>
        run("message", { data, ports: [{ postMessage: resolve }] }),
      ),
  };
}

// navigator.serviceWorker for one folder. "web" is what the website offers:
// { source, site }. It can change while the test runs.
export function container(web, options = {}) {
  let registration = null;
  const make = (source) => {
    const code = start(source, {
        ...options,
        site: (path) => web.site(path),
      }),
      worker = {
        source,
        code,
        state: "installing",
        onstatechange: null,
        postMessage: (data, [port]) =>
          code.run("message", { data, ports: [port] }),
        to(state) {
          worker.state = state;
          worker.onstatechange?.();
        },
      };
    return worker;
  };
  async function install(reg) {
    const worker = make(web.source);
    reg.installing = worker;
    reg.onupdatefound?.();
    try {
      await worker.code.run("install");
      if (worker.state === "redundant") return;
    } catch {
      // The browser forgets a version that failed before it tells about it.
      reg.installing = null;
      if (!reg.active && registration === reg) registration = null;
      return worker.to("redundant");
    }
    reg.installing = null;
    reg.waiting = worker;
    worker.to("installed");
    if (!reg.active) await reg.next();
  }
  const known = {
    async register() {
      if (registration) return registration;
      if (web.down) throw new TypeError("No connection");
      const reg = (registration = {
        installing: null,
        waiting: null,
        active: null,
        // All tabs were closed: the version that waits takes over. Safari may
        // be closed before that version could do anything.
        async next(cut = false) {
          const old = reg.active;
          reg.active = reg.waiting;
          reg.waiting = null;
          if (!cut) await reg.active.code.run("activate");
          reg.active.to("activated");
          old?.to("redundant");
        },
        async update() {
          if (web.down) throw new TypeError("No connection");
          const newest = reg.installing || reg.waiting || reg.active;
          if (newest?.source !== web.source) known.work = install(reg);
        },
        async unregister() {
          reg.installing?.to("redundant");
          reg.installing = null;
          registration = null;
        },
      });
      known.work = install(reg);
      return reg;
    },
    getRegistration: async () => registration,
  };
  return known;
}
