import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { memory } from "./database.mjs";
const src = (name) => readFileSync("public/" + name + ".js", "utf8");

// The window for backups with the real backup code and database. "refresh" is
// what happens when the list of papers is drawn again.
async function site({ refresh = async () => {}, parse, estimate } = {}) {
  const messages = [],
    shown = [],
    downloads = [],
    settings = new Map(),
    idb = memory(),
    nodes = {};
  const node = (name) => (nodes[name] ??= { isConnected: true });
  const page = Function(
    "window",
    "navigator",
    "document",
    "indexedDB",
    "messages",
    "shown",
    "settings",
    "refresh",
    "parse",
    "node",
    ["catalog", "records", "versions", "backup", "library-tools"]
      .map(src)
      .join("\n") +
      `
      let db;
      const $ = node, d = { open: false, close() {}, querySelectorAll: () => [] },
        E = (x) => String(x).replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
        I = () => "", toast = (text) => messages.push(text),
        modal = (title, html) => shown.push(html),
        localTask = () => ({ step() {}, stop: () => messages.push("stopped"), done: (text) => messages.push(text) }),
        Shelf = { refresh, message: (text, again) => messages.push([text, again]) },
        AutoBackup = { changed() {}, draw() {} }, Drive = { offered: false },
        profileSettings = (part) =>
          LibraryTools.addParts({ dataset: {}, insertAdjacentHTML: (at, html) => shown.push(html) }, part),
        readPreference = (key) => settings.get(key) ?? null,
        savePreference = (key, value) => settings.set(key, value);
      function queueMicrotask() {}
      function setTimeout() {}
      return {
        LibraryTools, MarginBackup, Catalog,
        async open() { db = await Catalog.open(null, () => {}); },
        get db() { return db; },
      };`,
  )(
    { addEventListener() {} },
    { storage: { estimate } },
    {
      createElement: () => ({
        click() {
          downloads.push(this);
        },
      }),
    },
    idb,
    messages,
    shown,
    settings,
    refresh,
    parse || (async () => ({ destroy() {} })),
    node,
  );
  await page.open();
  page.LibraryTools.init();
  const settle = async () => {
    for (let n = 0; n < 60; n++) await new Promise((go) => setImmediate(go));
  };
  return Object.assign(Object.create(page), {
    database: idb.databases.get("margin-reader"),
    messages,
    shown,
    settings,
    downloads,
    settle,
    node,
    papers: async () => (await page.Catalog.browse(page.db)).summaries,
    async pick(file) {
      node("#backupInput").onchange({ target: { files: [file], value: "" } });
      await settle();
    },
    async confirm() {
      await node("#confirmRestore").onclick();
      await settle();
    },
  });
}
const paper = (id, title, more = {}) => ({
  id,
  title,
  file: new File(["%PDF-1.7\nwords\n%%EOF"], title + ".pdf"),
  parts: [["Page 1", "Some words", ""]],
  notes: [{ t: "筆記", i: 0 }],
  marks: [],
  saved: [],
  pos: 0,
  ...more,
});
const library = (...docs) => ({ docs, folders: [], descriptions: [] });
// The same file with other details.
async function changed(blob, change) {
  const bytes = new Uint8Array(await blob.arrayBuffer()),
    n = new DataView(bytes.buffer).getUint32(8),
    details = JSON.parse(new TextDecoder().decode(bytes.slice(12, 12 + n)));
  change(details);
  const json = new TextEncoder().encode(JSON.stringify(details));
  new DataView(bytes.buffer).setUint32(8, json.length);
  return new Blob([bytes.slice(0, 12), json, bytes.slice(12 + n)]);
}

test("A restore that is stored but cannot be shown is never announced as failed", async () => {
  let works = false;
  const page = await site({
    refresh: async () => {
      if (!works) throw Error("The list cannot be drawn.");
    },
  });
  const file = await page.MarginBackup.encode(library(paper(1, "One")));
  await page.pick(file);
  await page.confirm();
  const said = JSON.stringify(page.messages);
  assert.doesNotMatch(said, /還原失敗|沒有變動/);
  assert.match(said, /已還原 1 篇論文，但清單沒有更新/);
  // The list offers to load the page again. A second click changes nothing.
  assert.ok(page.messages.some((text) => Array.isArray(text) && text[1]));
  await page.confirm();
  assert.equal((await page.papers()).length, 1);
});
test("A restore that fails halfway says so and leaves the library as it was", async () => {
  const page = await site();
  await page.Catalog.add(page.db, paper(1, "Mine"));
  await page.pick(
    await page.MarginBackup.encode(library(paper(2, "One"), paper(3, "Two"))),
  );
  // The second paper does not fit any more.
  page.database.wrote = (store, value) => {
    if (store === "docs" && value.id === 3) throw Error("QuotaExceededError");
  };
  await page.confirm();
  assert.match(
    JSON.stringify(page.messages),
    /還原失敗，原有的論文和筆記沒有變動/,
  );
  assert.deepEqual(
    (await page.papers()).map((p) => p.title),
    ["Mine"],
  );
});
test("What is wrong with a backup is shown before it is restored", async () => {
  const page = await site({
    // The reader for PDFs finds out that this one cannot be opened.
    parse: async (file) => {
      if (file.size < 20)
        throw Object.assign(Error(), { name: "InvalidPDFException" });
      return { destroy() {} };
    },
    estimate: async () => ({ quota: 5000000, usage: 4999990 }),
  });
  const { encode } = page.MarginBackup;
  await page.pick(await encode(library(paper(1, "Fine"))));
  assert.doesNotMatch(page.shown[0], /損壞|對不上|校驗碼/);
  assert.match(page.shown[0], /可能放不下/);
  const blob = await encode(
      library(
        paper(1, "<b>Stump</b>", { file: new File(["%PDF-1.7"], "a.pdf") }),
        paper(2, "Moved", {
          saved: [12],
          notes: [{ t: "筆記", i: 40 }],
        }),
      ),
    ),
    bytes = new Uint8Array(await blob.arrayBuffer());
  await page.pick(blob);
  assert.match(page.shown[1], /損壞或不完整.*<li>&lt;b>Stump&lt;\/b><\/li>/);
  assert.match(page.shown[1], /有 2 項書籤、標記位置或 AI 出處/);
  await page.confirm();
  const { notes, saved } = await page.Catalog.read(page.db, 2);
  assert.deepEqual(notes, [{ t: "筆記", i: 0 }]);
  assert.deepEqual(saved, []);
  // Damage that leaves the length as it was.
  bytes[bytes.length - 8] ^= 1;
  await page.pick(new Blob([bytes]));
  assert.match(page.shown[2], /<li>Moved<\/li>/);
});
test("A backup without checksums is restored with a word about that, and is due for a backup here", async () => {
  const page = await site(),
    blob = await page.MarginBackup.encode(library(paper(1, "Old"))),
    before = await page.Catalog.version(page.db);
  await page.pick(blob);
  assert.doesNotMatch(page.shown[0], /沒有記錄 PDF 的校驗碼/);
  await page.pick(
    await changed(blob, ({ docs }) => docs.forEach((p) => delete p.file.sum)),
  );
  assert.match(page.shown[1], /沒有記錄 PDF 的校驗碼/);
  assert.equal(await page.Catalog.version(page.db), before);
  await page.confirm();
  assert.equal((await page.papers()).length, 1);
  // The next automatic backup looks at this mark.
  assert.notEqual(await page.Catalog.version(page.db), before);
});
test("Without the reader for PDFs nothing is claimed about a file", async () => {
  const page = await site({
    parse: async () => {
      throw TypeError("Failed to load the module");
    },
  });
  await page.pick(
    await page.MarginBackup.encode(
      library(paper(1, "Stump", { file: new File(["%PDF-1.7"], "a.pdf") })),
    ),
  );
  assert.doesNotMatch(page.shown[0], /損壞/);
});
test("A restore keeps the choice of this device about sending papers to Gemini", async () => {
  for (const [here, there] of [
    ["off", "on"],
    ["off", "off"],
    ["off", undefined],
    ["on", "off"],
    [undefined, "on"],
    ["off", "<b>"],
  ]) {
    const page = await site();
    if (here) page.settings.set("margin.geminiAuto", here);
    // A file from an earlier version, which had this setting in it.
    const blob = await page.MarginBackup.encode(library(paper(1, "One")), {
      "margin.sort": "title",
    });
    await page.pick(
      await changed(blob, ({ settings }) => {
        if (there) settings["margin.geminiAuto"] = there;
      }),
    );
    await page.confirm();
    assert.equal(page.settings.get("margin.sort"), "title");
    assert.equal(page.settings.get("margin.geminiAuto"), here);
  }
});
test("An export names the papers whose PDF cannot be opened, and has everything else", async () => {
  const page = await site({
    parse: async () => {
      throw Object.assign(Error(), { name: "InvalidPDFException" });
    },
  });
  await page.Catalog.add(page.db, paper(1, "Fine"));
  await page.Catalog.add(
    page.db,
    paper(2, "Stump", { file: new File(["%PDF-1.7"], "a.pdf") }),
  );
  page.LibraryTools.view();
  await page.node("#backupLibrary").onclick();
  await page.settle();
  const note = page.node("#backupWarning").innerHTML;
  assert.match(note, /原本就打不開.*<li>Stump<\/li>/);
  assert.doesNotMatch(note, /Fine/);
  assert.match(
    page.downloads[0].download,
    /^MyPaperNotes-Library-.*\.mypapernotes$/,
  );
});
