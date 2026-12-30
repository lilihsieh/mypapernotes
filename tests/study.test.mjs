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
    seen = {
      most: 0,
      running: 0,
      toasts: [],
      sent: [],
      missing: new Set(),
      said: [],
      scans: new Set(),
      kept: {},
    },
    element = () => ({
      hidden: false,
      set textContent(text) {
        seen.said.push(text);
      },
      querySelector: element,
      querySelectorAll: () => [],
    }),
    // The row above the list that offers to write the sentences.
    hint = {
      hidden: true,
      innerHTML: "",
      contains: () => false,
      querySelector: () => null,
    },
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
      $: (name) => (name === "#briefHint" ? hint : null),
      workMeter: (label) => "<p>" + label + "</p>",
      savePreference() {},
      settingsAI: (then) => (seen.connect = then),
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
        async refresh() {},
      },
      Gemini: {
        opening: ({ id, parts }) => (seen.scans.has(id) ? "" : parts[0][1]),
        async brief(papers, signal, waiting) {
          const ids = papers.map((p) => p.id);
          seen.sent.push(ids);
          await later();
          const answer = await seen.answer?.(ids, waiting, signal);
          signal.throwIfAborted();
          return answer || ids.map((id) => "Sentence " + id);
        },
        async research(from, keys, signal, progress, waiting) {
          seen.sent.push([from.id, from.parts[0][1].length]);
          await later();
          await seen.answer?.(from.id, waiting);
          signal.throwIfAborted();
          return { card: {}, brief: "", quotes: [] };
        },
      },
      Keeper: {
        open: async (id) => paper(id),
        save: async (from) => ((seen.saved ??= []).push(from.id), true),
      },
    };
  const { Study, Catalog } = Function(
    ...Object.keys(names),
    [src("catalog"), src("related"), src("study")].join("\n") +
      "\nreturn { Study, Catalog }",
  )(...Object.values(names));
  // The database is not a part of these tests.
  Catalog.study = async (db, id, what) => {
    const { study } = list.find((p) => p.id === id),
      more = typeof what === "function" ? what(study) : what;
    if (more?.brief) seen.kept[id] = more.brief.text;
    return { study: { ...study, ...more } };
  };
  const alive = (refs) => refs.filter((ref) => ref.deref()).length;
  return { Study, list, read, windows, listeners, seen, d, alive, hint };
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
test("One paper that Gemini cannot do does not end the table, and a busy moment is shown", async () => {
  const { Study, list, seen, d } = desk(4, { aiEnabled: true });
  seen.answer = (id, waiting) => {
    if (id === 1) waiting("Busy for 5 seconds");
    if (id === 1) waiting("");
    if (id === 2) throw problem("BLOCKED", "[BLOCKED] 沒有回答");
  };
  await Study.table(list, true);
  await until(() => seen.saved?.length === 3 && seen.said.at(-1).length > 9);
  assert.deepEqual(seen.saved, [1, 3, 4]);
  assert.ok(seen.said.includes("正在整理 1 / 4 · Busy for 5 seconds"));
  assert.ok(seen.said.includes("正在整理 3 / 4"));
  assert.equal(
    seen.said.at(-1),
    "已整理 3 篇 · Gemini 沒有整理出「Paper 2」。可以再試一次，或自己填寫。",
  );
  d.close();
  // The limit of the day does end it.
  const over = desk(4, { aiEnabled: true });
  over.seen.answer = (id) => {
    if (id === 2) throw problem("QUOTA_DAY", "[QUOTA_DAY] 今天用完了");
  };
  await over.Study.table(over.list, true);
  await until(() => over.seen.said.at(-1) === "今天用完了");
  assert.equal(over.seen.sent.length, 2);
  over.d.close();
});

// ---- One sentence about each paper, for all papers at once
const problem = (code, text) => Object.assign(Error(text), { code });
test("One click writes the sentences of all papers, six at a time", async () => {
  const { Study, seen, hint } = desk(16, { aiEnabled: true });
  Study.drawHint();
  assert.match(hint.innerHTML, /16 篇論文還沒有一句話摘要/);
  assert.match(hint.innerHTML, /AI 寫摘要/);
  const done = Study.writeBriefs();
  assert.match(hint.innerHTML, /寫一句話摘要 · 0 \/ 16.*停止/);
  await done;
  assert.deepEqual(
    seen.sent.map((ids) => ids.length),
    [6, 6, 4],
  );
  assert.equal(Object.keys(seen.kept).length, 16);
  assert.equal(seen.kept[16], "Sentence 16");
  assert.deepEqual(seen.toasts, ["已寫好 16 篇摘要"]);
  assert.equal(hint.hidden, true, "nothing is left to offer");
  // Without a connection, the work begins as soon as there is one.
  const later = desk(2);
  await later.Study.writeBriefs();
  assert.equal(typeof later.seen.connect, "function");
  assert.equal(later.seen.sent.length, 0);
});
test("A paper that Gemini cannot do costs the others nothing, and is named in the end", async () => {
  const { Study, list, seen, hint } = desk(8, { aiEnabled: true });
  list[1].title = "<b>" + "Long title ".repeat(9);
  seen.scans.add(5).add(6);
  seen.answer = (ids) => {
    if (ids.includes(2)) throw problem("BLOCKED", "[BLOCKED] 沒有回答");
    // An answer without a line for one paper, once.
    if (ids.length === 2) return ["", "Sentence 8"];
  };
  await Study.writeBriefs();
  assert.deepEqual(seen.sent, [[1, 2, 3, 4], [7, 8], [1], [2], [3], [4], [7]]);
  assert.deepEqual(Object.keys(seen.kept), ["1", "3", "4", "7", "8"]);
  assert.deepEqual(seen.toasts, ["已寫好 5 篇摘要"]);
  assert.match(hint.innerHTML, /讀不到「Paper 5」等 2 篇論文的文字/);
  assert.match(hint.innerHTML, /沒有寫出「&#60;b&#62;Long title .{40,60}…」的/);
  assert.doesNotMatch(hint.innerHTML, /<b>|data-do="briefs"/);
  // The papers are not offered again until something about them has changed.
  await Study.writeBriefs();
  assert.equal(seen.sent.length, 7);
  Study.hideHint();
  assert.equal(hint.hidden, true);
  list[4].rev = "after recognizing its pages";
  seen.scans.clear();
  Study.drawHint();
  assert.match(hint.innerHTML, /1 篇論文還沒有一句話摘要/);
  await Study.writeBriefs();
  assert.deepEqual(seen.sent.at(-1), [5]);
});
test("What ended the work stays on the page, and the next click only does the rest", async () => {
  const { Study, seen, hint } = desk(16, { aiEnabled: true });
  seen.answer = (ids, waiting) => {
    if (seen.sent.length !== 2) return;
    waiting("Busy for 5 seconds");
    assert.match(hint.innerHTML, /Busy for 5 seconds · 6 \/ 16.*停止/);
    waiting("");
    assert.match(hint.innerHTML, /寫一句話摘要 · 6 \/ 16/);
    throw problem("QUOTA_DAY", "[QUOTA_DAY] 今天用完了");
  };
  await Study.writeBriefs();
  assert.equal(Object.keys(seen.kept).length, 6);
  assert.deepEqual(seen.toasts, ["今天用完了"]);
  assert.match(
    hint.innerHTML,
    /還有 10 篇論文沒有一句話摘要。今天用完了.*接著寫.*關閉/,
  );
  // Closing the message leaves the offer.
  Study.hideHint();
  assert.match(hint.innerHTML, /10 篇論文還沒有一句話摘要.*AI 寫摘要/);
  await Study.writeBriefs();
  assert.deepEqual(
    seen.sent.map((ids) => ids.length),
    [6, 6, 6, 4],
  );
  assert.equal(Object.keys(seen.kept).length, 16);
  // An error of the browser itself is not shown word for word.
  const odd = desk(1, { aiEnabled: true });
  odd.seen.answer = () => {
    throw Error("undefined is not an object");
  };
  await odd.Study.writeBriefs();
  assert.deepEqual(odd.seen.toasts, ["無法寫摘要，請稍後再試。"]);
});
test("The second click of a double click does not stop the work, and a later one does", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1e12 });
  const { Study, seen, hint } = desk(16, { aiEnabled: true });
  const answers = [];
  seen.answer = () => new Promise((resolve) => answers.push(resolve));
  const done = Study.writeBriefs();
  t.mock.timers.tick(300);
  Study.writeBriefs();
  await until(() => answers.length === 1);
  answers[0]();
  await until(() => answers.length === 2);
  assert.equal(Object.keys(seen.kept).length, 6);
  t.mock.timers.tick(900);
  Study.writeBriefs();
  answers[1]();
  await done;
  assert.equal(seen.sent.length, 2, "nothing is sent any more");
  assert.equal(Object.keys(seen.kept).length, 6);
  assert.deepEqual(seen.toasts, [], "stopping is no error");
  assert.match(hint.innerHTML, /10 篇論文還沒有一句話摘要.*AI 寫摘要/);
});
test("A paper that got its sentence in the meantime is not asked about", async () => {
  const { Study, list, seen } = desk(8, { aiEnabled: true });
  seen.answer = () => {
    list[6].study.brief = { text: "From its card", by: "ai" };
  };
  await Study.writeBriefs();
  assert.deepEqual(seen.sent, [[1, 2, 3, 4, 5, 6], [8]]);
});
