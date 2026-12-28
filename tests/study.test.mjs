import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
