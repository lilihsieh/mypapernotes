import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { load } from "./language.mjs";

const src = (name) => readFileSync("public/" + name + ".js", "utf8");
const escape = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
const { Study, Related, Catalog } = Function(
  "E",
  [src("catalog"), src("related"), src("study")].join("\n") +
    "\nreturn { Study, Related, Catalog }",
)(escape);
const work = (more) => ({
  ...Catalog.cleanWork({
    title: "A Study",
    authors: ["Ada Lovelace"],
    year: 2020,
  }),
  ...more,
});
const d3 = work({
  title: "D³ Data-Driven Documents",
  authors: ["Michael Bostock", "Vadim Ogievetsky", "Jeffrey Heer"],
  year: 2011,
  venue: "IEEE Transactions on Visualization and Computer Graphics",
  volume: "17",
  issue: "12",
  pages: "2301–2309",
  doi: "10.1109/tvcg.2011.185",
});

test("In-text citations name one, two or more authors the way APA does", () => {
  const by = (...authors) => Study.inText(work({ authors }));
  assert.equal(by("Ada Lovelace"), "(Lovelace, 2020)");
  assert.equal(by("Ada Lovelace", "Alan Turing"), "(Lovelace & Turing, 2020)");
  assert.equal(Study.inText(d3), "(Bostock et al., 2011)");
  assert.equal(Study.inText(d3, 2303), "(Bostock et al., 2011, p. 2303)");
  assert.equal(
    Study.inText(work({ authors: [], year: 0 })),
    "(“A Study”, n.d.)",
  );
  assert.equal(by("Laurens van der Maaten"), "(van der Maaten, 2020)");
});
test("A printed page number is only given when the file has every page of the article", () => {
  const file = (pages) => ({ parts: Array(pages).fill(["", ""]) });
  assert.equal(Study.printedPage(d3, file(9), 2), 2303);
  assert.equal(Study.printedPage(d3, file(10), 2), 0, "there is a cover page");
  assert.equal(Study.printedPage(work({ pages: "" }), file(5), 2), 3);
  assert.equal(Study.printedPage(work({ pages: "1–12" }), file(12), 2), 3);
});
test("The kind of a publication follows from where it appeared", () => {
  const kind = (more) => Study.kindOf(work(more));
  assert.equal(Study.kindOf(d3), "journal");
  assert.equal(
    kind({ venue: "Proceedings of the 2020 CHI Conference" }),
    "conference",
  );
  assert.equal(
    kind({ venue: "arXiv (Cornell University)", arxiv: "1706.03762" }),
    "preprint",
  );
  assert.equal(kind({ venue: "Lecture notes in computer science" }), "chapter");
  assert.equal(kind({ venue: "" }), "other");
});
test("The file for Zotero and EndNote has one complete record for each paper", () => {
  const text = Study.ris([
    d3,
    work({ title: "Two\nlines", arxiv: "1706.03762" }),
  ]);
  const [first, second] = text
    .split("ER  - ")
    .map((x) => x.trim().split("\r\n"));
  assert.deepEqual(first, [
    "TY  - JOUR",
    "TI  - D³ Data-Driven Documents",
    "AU  - Bostock, Michael",
    "AU  - Ogievetsky, Vadim",
    "AU  - Heer, Jeffrey",
    "PY  - 2011",
    "T2  - IEEE Transactions on Visualization and Computer Graphics",
    "VL  - 17",
    "IS  - 12",
    "SP  - 2301",
    "EP  - 2309",
    "DO  - 10.1109/tvcg.2011.185",
    "UR  - https://doi.org/10.1109/tvcg.2011.185",
  ]);
  assert.ok(second.includes("TI  - Two lines"));
  assert.ok(second.includes("UR  - https://arxiv.org/abs/1706.03762"));
});
test("BibTeX keys are unique, and signs with a meaning are escaped", () => {
  const twins = [
      work({ title: "The Flow of Time" }),
      work({ title: "The Flow of Time" }),
    ],
    text = Study.bibtex([
      ...twins,
      work({ title: "50% & more_{x}", authors: ["國立臺灣大學"] }),
    ]);
  const keys = [...text.matchAll(/^@\w+\{([^,]+),$/gm)].map((m) => m[1]);
  assert.equal(new Set(keys).size, 3);
  assert.deepEqual(keys.slice(0, 2), ["lovelace2020flow", "lovelace2020flowb"]);
  assert.ok(text.includes("50\\% \\& more\\_\\{x\\}"));
  // A name in one piece must not be split at its spaces.
  assert.ok(text.includes("author = {{國立臺灣大學}}"));
  assert.match(
    Study.bibtex([d3]),
    /@article\{bostock2011[^]*pages = \{2301--2309\}/,
  );
});
test("A cell never runs as a formula in Excel, and quotes stay inside it", () => {
  assert.equal(Study.csvCell('a "b"'), '"a ""b"""');
  assert.equal(Study.csvCell("=1+1"), '"\'=1+1"');
  assert.equal(Study.csvCell("@SUM(A1)"), '"\'@SUM(A1)"');
  assert.equal(Study.csvCell("-3"), '"\'-3"');
  assert.equal(
    Study.csvCell("- a list\n- of points"),
    '"- a list\n- of points"',
  );
  assert.equal(Study.csvCell(null), '""');
});
test("Journals and volumes are set in italics, and nothing else becomes markup", () => {
  const text = Related.citation(d3);
  assert.match(
    Study.rich(text, d3),
    /<i>IEEE Transactions on Visualization and Computer Graphics, 17<\/i>\(12\)/,
  );
  assert.equal(Study.rich("<b>x</b>", null), escape("<b>x</b>"));
  const odd = work({ venue: "<img src=x>", title: "T" });
  assert.doesNotMatch(Study.rich(Related.citation(odd), odd), /<img/);
});
test("The line under a title is the first sentence of an earlier card, in either language", () => {
  const line = (text, generated = true) =>
    Study.fromCard({ fields: { 0: { text, generated } } });
  assert.equal(
    line("研究手機如何影響閱讀。第二句。"),
    "研究手機如何影響閱讀。",
  );
  assert.equal(
    line("Phones slow reading, e.g. by 1.5 s. More."),
    "Phones slow reading, e.g.",
  );
  assert.equal(line("沒有結論", false), "");
  assert.equal(Study.fromCard(null), "");
  assert.equal(line("長".repeat(200)).length, 109);
  const long = line("word ".repeat(80));
  assert.ok(
    long.length < 245 && /\bword…$/.test(long),
    "ends after a whole word",
  );
});
test("The reading status of a paper is offered in the language of the site", () => {
  const { T, english } = load("en"),
    English = Function(
      "T",
      "english",
      "I",
      "E",
      src("catalog") + src("study") + "\nreturn Study",
    )(T, english, () => "", escape),
    html = English.stateSelect({
      id: 4,
      title: 'A "B"',
      lastOpened: 1,
      study: {},
    });
  assert.match(html, /aria-label="Reading status of “A &#34;B&#34;”"/);
  assert.match(html, /<option value="reading" selected>Reading<\/option>/);
});

// ---- The table of the papers. A paper in the database is large, so the tests
// watch which papers are still held after they were read.
setFlagsFromString("--expose_gc");
const collect = runInNewContext("gc"),
  later = () => new Promise((resolve) => setImmediate(resolve)),
  rest = async () => {
    for (let n = 0; n < 5; n++) await later();
    collect();
  },
  until = async (ready) => {
    for (let n = 0; n < 500 && !ready(); n++) await later();
    assert.ok(ready(), "never happened: " + ready);
  };
function desk(count, { aiEnabled = false, delay = 1 } = {}) {
  const list = Array.from({ length: count }, (_, n) => ({
      id: n + 1,
      title: "Paper " + (n + 1),
      author: "",
      study: {},
    })),
    // Every reading gives a new copy, as a real database does.
    paper = (id) => ({
      id,
      title: "Paper " + id,
      cite: "Someone (2020). Paper " + id + ".",
      notes: [{ t: "Note in " + id, i: 1, quote: "long ".repeat(50) }],
      parts: [["", "The text of paper " + id + ". " + "word ".repeat(500)]],
      insights: {
        fields: {
          0: { text: "Asks " + id, refs: [{ i: 2 }], generated: true },
        },
      },
    }),
    read = [],
    windows = [],
    listeners = new Set(),
    seen = { most: 0, running: 0, toasts: [], sent: [], missing: new Set() },
    element = () => ({
      hidden: false,
      querySelector: element,
      querySelectorAll: () => [],
    }),
    d = {
      open: false,
      box: null,
      querySelector: () => d.box,
      addEventListener: (_, fn) => listeners.add(fn),
      removeEventListener: (_, fn) => listeners.delete(fn),
      async close() {
        if (!d.open) return;
        d.open = false;
        // The browser tells about a closed window a little later.
        for (let n = 0; n < delay; n++) await later();
        [...listeners].forEach((fn) => fn());
      },
    },
    names = {
      E: escape,
      I: () => "",
      d,
      db: {},
      doc: null,
      aiEnabled,
      fieldOrder: [0, 1],
      document: {},
      $: () => null,
      modal() {
        if (d.box) d.box.isConnected = false;
        d.box = {
          innerHTML: "",
          isConnected: true,
          classList: { contains: () => false, add() {} },
          querySelector: element,
          querySelectorAll: () => [],
          remove() {
            this.isConnected = false;
            if (d.box === this) d.box = null;
          },
        };
        windows.push(new WeakRef(d.box));
        d.open = true;
      },
      localTask: () => ({ step() {}, stop() {}, done() {} }),
      toast: (text) => seen.toasts.push(text),
      readPreference: () => null,
      readable: (part) => part[1].length >= 8,
      aiSummary: (from, k) => {
        const a = from.insights.fields[k];
        if (k === 5) return ["Nothing was found", -1];
        return a ? [a.text, a.refs[0].i] : [from.parts[0][1].slice(0, 30), 0];
      },
      store: () => ({
        get(id) {
          const request = {};
          seen.most = Math.max(seen.most, ++seen.running);
          setImmediate(() => {
            seen.running--;
            if (seen.broken === id) return request.onerror();
            if (!seen.missing.has(id)) {
              request.result = paper(id);
              read.push(new WeakRef(request.result));
            }
            request.onsuccess();
          });
          return request;
        },
      }),
      Shelf: {
        contents: () => ({ papers: list, folders: [] }),
        folderName: () => "",
        isHome: () => true,
        changed() {},
      },
      Gemini: {
        async research(from, keys, signal) {
          seen.sent.push([from.id, from.parts[0][1].length]);
          await later();
          signal.throwIfAborted();
          return { card: {}, brief: "", quotes: [] };
        },
      },
      Keeper: {
        open: async (id) => paper(id),
        save: async (from) => ((seen.saved ??= []).push(from.id), true),
      },
    };
  const { Study } = Function(
    ...Object.keys(names),
    [src("catalog"), src("related"), src("study")].join("\n") +
      "\nreturn { Study }",
  )(...Object.values(names));
  const alive = (refs) => refs.filter((ref) => ref.deref()).length;
  return { Study, list, read, windows, listeners, seen, d, alive };
}

test("The table reads a hundred papers one by one, and keeps only what it shows", async () => {
  const { Study, list, read, seen, d, alive } = desk(100);
  await Study.table(list);
  assert.equal(seen.most, 1, "never two papers at the same time");
  assert.equal(read.length, 100);
  await rest();
  assert.equal(alive(read), 0, "no paper is held while the table is open");
  const html = d.box.innerHTML;
  assert.equal(html.match(/<tr data-row=/g).length, 100);
  for (const text of ["Paper 100", "Asks 100", "Note in 100"])
    assert.ok(html.includes(text), text);
  assert.match(
    html,
    /The text of paper 100\./,
    "and what the text itself says",
  );
  assert.doesNotMatch(html, /Nothing was found/);
});
test("Closing the window ends the reading, without a message", async () => {
  const { Study, list, read, seen, d } = desk(100);
  const done = Study.table(list);
  await until(() => read.length >= 10);
  d.close();
  await done;
  await rest();
  assert.ok(read.length <= 12, read.length + " papers were read");
  assert.equal(d.box.innerHTML, "", "no table was drawn");
  assert.deepEqual(seen.toasts, []);
});
test("Opening the table again and again leaves nothing behind", async () => {
  const { Study, list, read, windows, listeners, d, alive } = desk(30);
  for (let n = 0; n < 6; n++) {
    await Study.table(list);
    d.close();
    await rest();
  }
  assert.equal(read.length, 180);
  assert.equal(alive(read), 0);
  assert.equal(listeners.size, 0);
  assert.equal(alive(windows), 0, "the closed windows are gone as well");
});
test("A window that opens while the last one is closing keeps its own ending", async () => {
  const { Study, list, listeners, d } = desk(2, { delay: 4 });
  await Study.table(list);
  // The new table is there before the browser tells about the closed one.
  await Study.table(list);
  assert.equal(listeners.size, 2);
  await rest();
  assert.equal(listeners.size, 1);
  assert.ok(d.open && d.box.innerHTML.includes("Paper 2"));
  d.close();
  await rest();
  assert.equal(listeners.size, 0);
});
test("A paper that is gone gets no row, and one that cannot be read ends the table", async () => {
  const gone = desk(3);
  gone.seen.missing.add(2);
  await gone.Study.table(gone.list);
  assert.deepEqual(
    [...gone.d.box.innerHTML.matchAll(/<tr data-row="(\d+)"/g)].map(
      (m) => m[1],
    ),
    ["1", "3"],
  );
  const broken = desk(3);
  broken.seen.broken = 2;
  await broken.Study.table(broken.list);
  assert.equal(broken.d.open, false);
  assert.deepEqual(broken.seen.toasts, ["無法讀取論文，請再試一次。"]);
});
test("Filling in the table reads each paper again when its turn comes", async () => {
  const { Study, list, read, seen, alive } = desk(3, { aiEnabled: true });
  await Study.table(list, true);
  await until(() => seen.saved?.length === 3);
  await rest();
  assert.deepEqual(
    seen.sent.map(([id]) => id),
    [1, 2, 3],
  );
  assert.ok(
    seen.sent.every(([, length]) => length > 2000),
    "with its whole text",
  );
  assert.equal(seen.most, 1);
  assert.equal(alive(read), 0);
});
