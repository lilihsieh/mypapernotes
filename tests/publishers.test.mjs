// Papers as their publishers print them. Each of these layouts once put words in
// the wrong place, divided a sentence, or lost a part of a figure.
import test from "node:test";
import assert from "node:assert/strict";
import {
  block,
  filler,
  kinds,
  open,
  row,
  some,
  typeset,
  wrap,
} from "./typeset.mjs";

const plain =
    "Readers lose the line that they were reading, and need a long time to find it again. Forty students read two papers of the same length on the same screen, one as pages and one as a text that runs on.",
  // The words of a page that are shown at the end, as facts about the paper.
  facts = (doc, i) =>
    (doc.layouts[i].publication || []).map((p) =>
      doc.parts[i][1].slice(p.s, p.e).trim(),
    ),
  titles = (doc) => doc.sections.map((h) => h.title),
  // Without the number at the foot that every page has.
  bare = (book) => {
    book.page();
    book.pages.at(-1).length = 0;
    return book;
  },
  // Paragraphs as the website shows them, over columns and pages.
  paragraphs = ({ units, says }) =>
    units
      .filter((u) => u.kind === "paragraph")
      .map((u) => u.rows.map((r) => (r.join ?? "") + says(r)).join(""));

// The entries of a list, whose lines go on further to the right.
const names = ["Adams", "Brown", "Clark", "Davis", "Evans", "Frank", "Green"],
  sources = (book, x, n, { size = 8, from = 0 } = {}) => {
    for (let k = from; k < from + n; k++) {
      const name = names[k % names.length] + ", " + "ABCDEFGH"[k % 8] + ". ";
      wrap(
        name +
          `(20${10 + k}). What students read on paper and on screens in the year ${k}. Journal of Reading, ${k + 3}, ${k}1–${k}9.`,
        size,
        240,
      ).forEach((line, i, all) => {
        book.put(line, x + (i ? 10 : 0), book.y, {
          size,
          width: i < all.length - 1 ? 250 - (i ? 10 : 0) : undefined,
        });
        book.space(size * 1.2);
      });
    }
  };

test("The first page of an article: dates, notes and the publisher's lines", async () => {
  const book = bare(typeset()),
    { put } = book;
  put("Reading Without Pages", 50, 700, { size: 18, font: "title" });
  put("Ada Example and Ben Sample", 50, 675, { size: 11 });
  put("Received 1 March 2025; Accepted 3 June 2025", 50, 655, { size: 8 });
  book.column(0, 620);
  book.heading("Abstract");
  some(book);
  book.heading("Introduction");
  book.text(plain);
  book.text(
    "Nobody had asked the students before the study began which of the two texts they would like to have, and the",
    { indent: 10, open: true },
  );
  // Notes below both columns, and what stands beside the page number.
  block(
    book,
    50,
    90,
    [
      "Supplementary information The online version contains supplementary material available at",
      "https://doi.org/10.1000/s1-2025.",
    ],
    { size: 7, width: 350 },
  );
  block(book, 50, 66, ["Ada Example and Ben Sample contributed equally."], {
    size: 7,
  });
  block(book, 50, 52, ["Read Res. 2025;39:43–49."], { size: 7 });
  put("example.com/journal/read 43", 480, 52, { size: 7, width: 82 });
  book.column(1, 620);
  book.text("answers after it surprised everybody who had planned the work.");
  some(book, { indent: 10 });
  const got = await open(filler(book));
  assert.deepEqual(facts(got.doc, 0), [
    "Received 1 March 2025; Accepted 3 June 2025",
    "Supplementary information The online version contains supplementary material available at https://doi.org/10.1000/s1-2025.",
    "Ada Example and Ben Sample contributed equally.",
    "Read Res. 2025;39:43–49.",
    "example.com/journal/read 43",
  ]);
  assert.ok(
    paragraphs(got).includes(
      "Nobody had asked the students before the study began which of the two texts they would like to have, and the answers after it surprised everybody who had planned the work.",
    ),
  );
});

test("The file of a first page can begin with the introduction", async () => {
  const book = bare(typeset()),
    { put } = book;
  // These lines stand below the abstract, where the paper itself begins.
  book.column(0, 300);
  book.text(
    "Screens are made for scrolling, and most papers are not. This is where the paper itself begins, although the file has another order that nobody sees on paper, and the",
    { open: true },
  );
  book.column(1, 300);
  book.text("sentence goes on in the next column.");
  some(book, { indent: 10 });
  put("Read Research. 2025;93:43–60.", 50, 32, { size: 7 });
  put("| 43", 528, 32, { size: 7 });
  put("example.com/journal/read", 406, 32, { size: 7 });
  put("Reading Without Pages", 50, 700, { size: 18, font: "title" });
  put("Ada Example and Ben Sample", 50, 675, { size: 11 });
  put("Abstract", 196, 640, { size: 10, font: "bold" });
  block(book, 196, 625, wrap(plain + " " + plain, 10, 354), { width: 354 });
  const got = await open(filler(book)),
    text = paragraphs(got);
  assert.deepEqual(kinds(got.doc, 0, "byline"), ["Ada Example and Ben Sample"]);
  assert.equal(text[0], plain + " " + plain);
  assert.equal(
    text[1],
    "Screens are made for scrolling, and most papers are not. This is where the paper itself begins, although the file has another order that nobody sees on paper, and the sentence goes on in the next column.",
  );
  assert.deepEqual(kinds(got.doc, 0, "running"), ["| 43"]);
  assert.deepEqual(facts(got.doc, 0), [
    "Read Research. 2025;93:43–60.",
    "example.com/journal/read",
  ]);
  assert.equal(titles(got.doc)[0], "Abstract");
});

test("An accepted manuscript stands behind the sheet of its publisher", async () => {
  const book = bare(typeset()),
    { put } = book,
    stamp = () =>
      put("Journal Pre-proof", 120, 300, { size: 44, font: "stamp" });
  put("Journal Pre-proof", 50, 740, { size: 16 });
  put("Reading Without Pages", 50, 700, { size: 11 });
  put("Ada Example, Ben Sample", 50, 675, { size: 11 });
  put("PII: S0000-0000(25)00012-3", 50, 640, { size: 11 });
  put("To appear in: Journal of Reading", 50, 620, { size: 11 });
  block(
    book,
    50,
    580,
    wrap(
      "This is a PDF file of an article that has undergone enhancements after acceptance, such as the addition of a cover page and metadata, and formatting for readability.",
      11,
      500,
    ),
    { size: 11, width: 500 },
  );
  const wide = (text, y) => {
    const lines = wrap(text, 10, 500);
    block(book, 50, y, lines, { width: 500, step: 20 });
    return y - lines.length * 20 - 10;
  };
  book.page();
  put("Reading Without Pages", 180, 720, { size: 14, font: "title" });
  put("Ada Example, Ben Sample", 220, 690, { size: 10 });
  put("Abstract", 50, 650, { font: "bold" });
  wide(plain + " " + plain, 630);
  stamp();
  for (const name of ["1. Introduction", "2. Method", "3. Results"]) {
    book.page();
    put(name, 50, 730, { size: 12, font: "bold" });
    let y = 700;
    for (let n = 0; n < 4; n++) y = wide(plain + " " + plain, y);
    stamp();
  }
  const { doc } = await open(book);
  assert.equal(doc.recognized?.title ?? doc.title, "Reading Without Pages");
  assert.ok(
    doc.layouts.every(
      (_, i) => !kinds(doc, i, "text").join().includes("proof"),
    ),
  );
  assert.deepEqual(kinds(doc, 0, "text"), []);
  assert.deepEqual(kinds(doc, 1, "running"), ["2", "Journal Pre-proof"]);
  assert.deepEqual(titles(doc), [
    "Abstract",
    "1. Introduction",
    "2. Method",
    "3. Results",
  ]);
});

test("Notes below both columns divide no sentence, and a line with a number is no note", async () => {
  const book = filler(typeset(), 1);
  book.page("A Journal of Reading");
  for (let n = 0; n < 7; n++) some(book, { indent: n ? 10 : 0 });
  book.column(0, 130);
  block(
    book,
    50,
    130,
    [
      "Written learning was most strongly associated with the",
      "reading of words, while the other skills were mostly",
    ],
    { width: 250 },
  );
  // The number of the note is a raised one, and its first line is indented.
  book.put("1", 62, 91, { size: 5, width: 3, open: true });
  book.put(
    "The scores of the other skills are given on the website of the journal, together with the texts that were read and the",
    66,
    88,
    { size: 8, width: 496 },
  );
  book.put("answers that the students gave.", 50, 78, { size: 8, width: 110 });
  book.column(1);
  book.text("associated with the spelling of new ones.");
  for (let n = 0; n < 6; n++) some(book, { indent: 10 });
  // The methods have a smaller type, and one of their lines begins with a number.
  book.page("A Journal of Reading");
  for (let n = 0; n < 6; n++) some(book, { indent: n ? 10 : 0 });
  book.heading("Participants", 10);
  block(
    book,
    50,
    book.y,
    [
      "Forty students read the papers. Only the younger readers (mean",
      "age 26) took part in the second study. All of them (mean age",
      "26) could read without glasses, and none of them had seen the",
      "papers before. They were paid for each hour in the room, and",
    ],
    { size: 9, width: 250 },
  );
  book.column(1);
  book.text("nobody left it before the end.", { size: 9 });
  for (let n = 0; n < 6; n++) some(book, { indent: 10 });
  const got = await open(filler(book)),
    text = paragraphs(got);
  assert.ok(
    text.includes(
      "Written learning was most strongly associated with the reading of words, while the other skills were mostly associated with the spelling of new ones.",
    ),
  );
  assert.ok(
    text.includes(
      "Forty students read the papers. Only the younger readers (mean age 26) took part in the second study. All of them (mean age 26) could read without glasses, and none of them had seen the papers before. They were paid for each hour in the room, and nobody left it before the end.",
    ),
  );
  assert.deepEqual(kinds(got.doc, 1, "note"), [
    "1 The scores of the other skills are given on the website of the journal, together with the texts that were read and the answers that the students gave.",
  ]);
  assert.deepEqual(kinds(got.doc, 2, "note"), []);
});

test("A frame with a drawing keeps its words as text, and the drawing is a picture", async () => {
  const book = filler(typeset(), 1),
    { put } = book;
  book.page("A Journal of Reading");
  for (const c of [0, 1]) {
    book.column(c);
    for (let n = 0; n < 6; n++) some(book, { indent: n || c ? 10 : 0 });
  }
  put("Box 1.", 50, 345, { font: "bold" });
  block(
    book,
    60,
    320,
    [
      "Dilemmas of readers that were used in the study. In the first one (a), readers decide whether they turn the page",
      "before its last word. In the second one (b), each member of a group of readers decides how long all of them stay",
      "on a page.",
    ],
    { width: 490 },
  );
  put("a", 55, 260, { size: 16, font: "sans" });
  put("b", 330, 260, { size: 16, font: "sans" });
  for (const [str, x, y] of [
    ["stay", 90, 220],
    ["turn", 200, 220],
    ["2, 2", 90, 180],
    ["0, 3", 200, 180],
    ["group", 400, 210],
    ["page", 480, 160],
    ["First Dilemma", 100, 120],
    ["Second Dilemma", 400, 120],
  ])
    put(str, x, y, { font: "sans" });
  const got = await open(filler(book)),
    text = paragraphs(got);
  assert.deepEqual(kinds(got.doc, 1, "label").join(" ").split(" ").sort(), [
    "0,",
    "2",
    "2,",
    "3",
    "Dilemma",
    "Dilemma",
    "First",
    "Second",
    "a",
    "b",
    "group",
    "page",
    "stay",
    "turn",
  ]);
  assert.equal(got.doc.layouts[1].figures.length, 1);
  assert.ok(
    [...text, ...kinds(got.doc, 1, "text")].some((t) =>
      /^Dilemmas of readers .* stay on a page\.$/.test(t),
    ),
  );
});

test("The text behind a table in a smaller type is no part of the table", async () => {
  const book = filler(typeset(), 1),
    { put } = book;
  book.page("A Journal of Reading");
  some(book);
  book.space(14);
  put("Table 1. The scores of all readers", 50, book.y, {
    size: 8,
    font: "bold",
  });
  book.space(14);
  for (const [name, ...cells] of [
    ["Readers", "What they had", "Score"],
    ["First group", "Pages of paper", "12.1"],
    ["Second group", "Pages on a screen", "13.5"],
    ["Third group", "Text on a screen", "16.0"],
    ["Last group", "Whatever they liked", "11.9"],
  ]) {
    row(
      book,
      [
        [name, 56, 50, { size: 8 }],
        ...cells.map((c, n) => [
          c,
          140 + n * 120,
          20 + 60 * (1 - n),
          { size: 8 },
        ]),
      ],
      book.y,
    );
    book.space(10);
  }
  // Right below it an indented line of the text.
  book.space(4);
  book.text(
    "The readers of the text had better scores than those of the pages in all of the three tests, and the difference was largest in the last one.",
    { indent: 10 },
  );
  for (let n = 0; n < 6; n++) some(book, { indent: 10 });
  book.column(1);
  for (let n = 0; n < 9; n++) some(book, { indent: 10 });
  const got = await open(filler(book));
  assert.ok(
    paragraphs(got).includes(
      "The readers of the text had better scores than those of the pages in all of the three tests, and the difference was largest in the last one.",
    ),
  );
  assert.ok(kinds(got.doc, 1, "label").join(" ").endsWith("11.9"));
});

test("What stands behind the references is shown at the end", async () => {
  const book = filler(typeset(), 1);
  book.page("A Journal of Reading");
  for (let n = 0; n < 5; n++) some(book, { indent: n ? 10 : 0 });
  book.heading("References");
  sources(book, 50, 10);
  book.column(1);
  sources(book, 312, 6, { from: 10 });
  // Below the last entry, in the type of the entries. Each of these lines could
  // be the first one of an entry.
  const thanks = [
    "Acknowledgments: We want to thank the library for its rooms.",
    "A.E. has received a prize for this work, which nobody paid for.",
    "B.S. has received nothing. Author contributions: A.E. had the idea.",
    "B.S. asked the students. A.E. and B.S. wrote the text.",
  ];
  block(book, 312, book.y - 8, thanks, { size: 8, width: 250 });
  // The publisher's own page, with the name of the journal above it.
  book.page();
  book.put("Readings and Research", 50, 700, { size: 14, font: "bold" });
  book.put("Publish your work in this journal", 50, 670, {
    size: 12,
    font: "bold",
  });
  block(
    book,
    50,
    650,
    wrap(
      "Readings and Research is an open journal for everybody who reads. All papers are read by two people before they are printed. Visit our website to learn more about the journal.",
      9,
      500,
    ),
    { size: 9, width: 500 },
  );
  const got = await open(book),
    entries = paragraphs(got).filter((t) =>
      /^\p{Lu}\w+, [A-H]\. \(20/u.test(t),
    );
  assert.equal(entries.length, 16);
  assert.ok(entries.every((t) => /, \d+1–\d+9\.$/.test(t)));
  assert.deepEqual(facts(got.doc, 1), [thanks.join(" ")]);
  assert.equal(
    facts(got.doc, 2).join(" ").slice(0, 80),
    "Readings and Research Publish your work in this journal Readings and Research is",
  );
  assert.deepEqual(titles(got.doc), ["References"]);
});

test("Forms, lists of numbers and advertisements are no part of the text", async () => {
  const book = filler(typeset(), 1),
    { put } = book;
  book.page("A Journal of Reading");
  for (const name of ["Results", "Discussion", "Conclusions"])
    some(book.heading(name));
  // Its letters stand apart, like those of all headings of this publisher.
  book.heading("ORC I D");
  put("Ada Example https://orcid.org/0000-0001-2345-6789", 50, book.y, {
    size: 9,
  });
  put("Ben Sample https://orcid.org/0000-0002-3456-7890", 50, book.y - 11, {
    size: 9,
  });
  book.space(30);
  book.heading("References");
  sources(book, 50, 5);
  // What some journals ask their readers stands beside the references.
  put("Outstanding Questions", 312, 730, { size: 12, font: "bold" });
  const questions =
    "Do readers need pages at all? Which tools help them to find a place again? How long does the effect of a good night last?";
  block(book, 312, 712, wrap(questions, 9, 250), { size: 9, width: 250 });
  book.column(1, 640);
  sources(book, 312, 9, { from: 5 });
  // The advertisement of a society fills the rest of its page.
  book.page();
  sources(book, 50, 4, { from: 14 });
  put("E-Mail Notification of Your Latest Issue Online!", 120, 420, {
    size: 14,
    font: "bold",
  });
  block(
    book,
    50,
    390,
    wrap(
      "Would you like to know when the next issue of your favorite journal will be available online? This service is now available to you. Sign up and you will be notified by e-mail when issues of interest to you become available.",
      10,
      500,
    ),
    { width: 500 },
  );
  const got = await open(book),
    text = paragraphs(got),
    entries = text.filter((t) => /^\p{Lu}\w+, [A-H]\. \(20/u.test(t));
  assert.deepEqual(titles(got.doc).sort(), [
    "Conclusions",
    "Discussion",
    "Outstanding Questions",
    "References",
    "Results",
  ]);
  assert.equal(entries.length, 18);
  assert.ok(entries.every((t) => /, \d+1–\d+9\.$/.test(t)));
  assert.ok(text.includes(questions));
  assert.match(facts(got.doc, 1).join(" "), /^ORC ?I ?D Ada Example .*-7890$/);
  assert.match(
    facts(got.doc, 2).join(" "),
    /^E-Mail Notification .* become available\.$/,
  );
});

test("A cover with a drawing and the main results stands in front of the paper", async () => {
  const book = bare(typeset()),
    { put } = book;
  put("Article", 488, 740, { size: 18, font: "title" });
  put("Reading Without Pages Helps Students", 50, 690, {
    size: 19,
    font: "title",
  });
  put("to Remember Their Papers", 50, 669, { size: 19, font: "title" });
  put("Graphical Abstract", 50, 640, { size: 12, font: "bold" });
  put("Highlights", 50, 300, { size: 12, font: "bold" });
  block(book, 50, 282, ["• Students remember more of a text that has"], {});
  put("no pages", 62, 268);
  block(book, 50, 245, ["• They look back less often"], {});
  put("Authors", 355, 640, { size: 12, font: "bold" });
  put("Ada Example, ..., Ben Sample", 355, 622);
  put("Correspondence", 355, 590, { size: 12, font: "bold" });
  put("ada@example.org (A.E.)", 355, 574);
  put("In Brief", 355, 530, { size: 12, font: "bold" });
  block(
    book,
    355,
    512,
    [
      "Pages divide the sentences of a paper.",
      "Example et al. show that students who read",
      "without them remember more.",
    ],
    { width: 200, step: 14 },
  );
  put("Example et al., 2025, Reading Reports 13, 43–60", 105, 60, { size: 8 });
  put("December 1, 2025 © 2025 The Authors", 105, 50, { size: 8 });
  // The paper itself, with its title again.
  book.page();
  book.pages.at(-1).length = 0;
  put("Reading Reports", 50, 760, { size: 11, font: "title" });
  put("Article", 50, 740, { size: 24, font: "title" });
  put("Reading Without Pages Helps", 50, 700, { size: 20, font: "title" });
  put("Students to Remember Their Papers", 50, 679, {
    size: 20,
    font: "title",
  });
  put("Ada Example,1,* Carl Other,2 and Ben Sample1", 50, 655, { size: 9 });
  put("1 Example University, 72 Long Street, London, UK", 50, 640, { size: 8 });
  put("2 Department of Reading, Sample College, Bath, UK", 50, 630, {
    size: 8,
  });
  put("*Correspondence: ada@example.org (A.E.)", 50, 620, { size: 8 });
  put("https://doi.org/10.1000/reading.2025.10.052", 50, 610, { size: 8 });
  book.column(0, 590);
  book.heading("SUMMARY");
  book.text(plain);
  book.heading("INTRODUCTION");
  some(book);
  for (let n = 0; n < 5; n++) some(book, { indent: 10 });
  book.column(1, 580);
  for (let n = 0; n < 8; n++) some(book, { indent: 10 });
  const got = await open(filler(book)),
    { doc } = got;
  assert.equal(
    doc.recognized?.title ?? doc.title,
    "Reading Without Pages Helps Students to Remember Their Papers",
  );
  assert.deepEqual(titles(doc), [
    "Highlights",
    "In Brief",
    "SUMMARY",
    "INTRODUCTION",
  ]);
  assert.deepEqual(kinds(doc, 1, "title"), []);
  assert.deepEqual(kinds(doc, 1, "heading"), ["SUMMARY", "INTRODUCTION"]);
  assert.equal(doc.layouts[0].figures.length, 1, "the drawing on the cover");
  assert.ok(facts(doc, 0).join(" ").includes("ada@example.org (A.E.)"));
  assert.ok(
    facts(doc, 1)
      .join(" ")
      .includes("Example University, 72 Long Street, London, UK"),
  );
});

// The words of a drawing that takes the page from one height to the other.
const drawing = (book, top, low, size = 7) => {
  const words = ["pages", "text", "score", "week 1", "week 2", "readers"];
  for (let y = top, n = 0; y > low; y -= 37, n++)
    for (const x of [70, 210, 350, 490])
      book.put(words[(n * 3 + x / 70) % words.length], x + (n % 3) * 9, y, {
        size,
        font: "sans",
      });
};
// Every figure and table with its page, its kind and the words of its title.
const pictures = ({ doc, units, says }) =>
  units
    .filter((u) => u.kind === "figure")
    .map((u) => [
      u.i + 1,
      doc.layouts[u.i].figures[u.f].k,
      u.captions.map(says).join(" "),
    ]);

test("The legend of a figure can stand on the next page, or go on there", async () => {
  const book = filler(typeset(), 1),
    text = (top) => {
      for (const c of [0, 1]) {
        book.column(c, top);
        for (let n = 0; n < 7; n++) some(book, { indent: n || c ? 10 : 0 });
      }
    },
    legend = (y, lines) => block(book, 50, y, lines, { size: 8, width: 510 });
  book.page("A Journal of Reading");
  drawing(book, 700, 90);
  book.put("(legend on next page)", 480, 50, { size: 8 });
  book.page("A Journal of Reading");
  text(730);
  legend(200, [
    "Figure 1. Readers of the text without pages remember more than the others. (A) The scores of all readers in the first",
    "week. (B) The same scores in the second week, when nobody had read the papers again.",
  ]);
  book.page("A Journal of Reading");
  drawing(book, 700, 160);
  legend(120, [
    "Figure 2. Pages divide the sentences of a paper. (A) How often this happens in papers with one column and in those",
    "with two columns.",
  ]);
  book.put("(legend continued on next page)", 440, 50, { size: 8 });
  book.page("A Journal of Reading");
  text(730);
  legend(120, [
    "(B) How often it happens in papers with many figures, compared with those that have only a few of them or none, and",
    "in books.",
  ]);
  const got = await open(filler(book));
  assert.deepEqual(pictures(got), [
    [
      2,
      "figure",
      "Figure 1. Readers of the text without pages remember more than the others. (A) The scores of all readers in the first week. (B) The same scores in the second week, when nobody had read the papers again.",
    ],
    [
      4,
      "figure",
      "Figure 2. Pages divide the sentences of a paper. (A) How often this happens in papers with one column and in those with two columns. (B) How often it happens in papers with many figures, compared with those that have only a few of them or none, and in books.",
    ],
  ]);
});

test("Where the text begins is noted with a figure that has nothing written above it", async () => {
  // The name of this journal is a drawing, so no page has a line at its top.
  const book = filler(typeset(), 1),
    pages = [
      () => drawing(book, 700, 200),
      // The first words of this one stand higher than the text.
      () => {
        book.put("A", 60, 752, { size: 8, font: "drawing" });
        drawing(book, 700, 200);
      },
    ];
  for (const [n, draw] of pages.entries()) {
    book.page();
    draw();
    for (const [k, words] of [
      `Figure ${n + 1}. Readers of the text without pages remember more than the others in all of the weeks. The`,
      "bars show the scores of all readers.",
    ].entries())
      book.put(words, 50, 170 - k * 10, { size: 8, width: k ? 160 : 512 });
    book.page();
    for (const c of [0, 1]) {
      book.column(c, 730);
      for (let k = 0; k < 8; k++) some(book, { indent: 10 });
    }
  }
  const { doc } = await open(filler(book)),
    [plain, higher] = doc.layouts.flatMap(({ figures }) => figures || []);
  // The first lines of the text stand at 730 to 745 of 800 points.
  assert.ok(plain.head > 0.06 && plain.head < 0.08, "at " + plain.head);
  assert.ok(plain.box[1] < 0.02);
  assert.equal(higher.head, undefined);
});

test("Titles below tables, a figure without a number, and notes in the margin", async () => {
  const book = filler(typeset(), 1),
    { put } = book,
    table = (top, rows) =>
      ["Group", "First week", "Second week", "Third week"].forEach(
        (name, c) => {
          put(name, 60 + c * 130, top, { size: 7, font: "sans" });
          for (let r = 0; r < rows; r++)
            put(
              c ? `${10 + r}.${c} (${r}.4)` : "Readers of kind " + (r + 1),
              60 + c * 130,
              top - 14 - r * 12,
              { size: 7, font: "sans" },
            );
        },
      ),
    text = (top) => {
      for (const c of [0, 1]) {
        book.column(c, top);
        for (let n = 0; n < 5; n++) some(book, { indent: n || c ? 10 : 0 });
      }
    };
  book.page("A Journal of Reading");
  table(700, 20);
  put("(Table 1 continues on next page)", 420, 430, { size: 7, font: "sans" });
  text(400);
  // The notes stand beside the text, in letters of their own.
  put("See Online", 5, 300, { size: 6, width: 32 });
  put("for appendix", 5, 293, { size: 6, width: 36 });
  book.page("A Journal of Reading");
  table(700, 18);
  put("Table 1: Scores of all readers", 60, 450, { size: 7, font: "bold" });
  text(420);
  book.page("A Journal of Reading");
  text(730);
  for (const [str, x, y] of [
    ["60 students asked", 240, 400],
    ["20 did not answer", 400, 350],
    ["40 students took part", 240, 300],
    ["20 read the pages", 120, 230],
    ["20 read the text", 380, 230],
    ["19 finished", 120, 160],
    ["20 finished", 380, 160],
  ])
    put(str, x, y, { size: 7, font: "sans" });
  put("Figure: Trial profile", 60, 110, { size: 7, font: "bold" });
  const got = await open(filler(book));
  assert.deepEqual(pictures(got), [
    [2, "table", "(Table 1 continues on next page)"],
    [3, "table", "Table 1: Scores of all readers"],
    [4, "figure", "Figure: Trial profile"],
  ]);
  assert.deepEqual(facts(got.doc, 1), ["See Online for appendix"]);
  for (const i of [1, 2, 3])
    assert.equal(kinds(got.doc, i, "text").length, 10, "page " + (i + 1));
});

test("Bookmarks show headings that nothing else tells", async () => {
  const book = filler(typeset(), 1),
    { put } = book;
  book.page("A Journal of Reading");
  book.heading("Results");
  book.bookmark("Results", 720);
  some(book);
  // The bold words go on over a line, and the text begins right behind them.
  book.space(8);
  const name = "Readers of the Text Without Pages Remember More of the Methods";
  put("Readers of the Text Without Pages Remember", 50, book.y, {
    font: "bold",
    width: 250,
  });
  put("More of the Methods. ", 50, book.y - 12, {
    font: "bold",
    width: 100,
    open: true,
  });
  put("The scores of these readers were", 152, book.y - 12, { width: 148 });
  // A frame that begins at the top of every page tells nothing.
  book.bookmark(name, 0, [0, 0, 612, 792]);
  book.space(24);
  book.text(
    "higher than those of the others in all of the tests that we made in both weeks.",
  );
  for (let n = 0; n < 6; n++) some(book, { indent: 10 });
  // "participants" is a word of this sentence.
  book.column(0, 200);
  block(
    book,
    50,
    200,
    [
      "The first study had 20 readers, and the second one had more",
      "participants. During both of them nobody left the room, and",
      "nobody had to.",
    ],
    { width: 250 },
  );
  book.column(1);
  for (let n = 0; n < 6; n++) some(book, { indent: 10 });
  // The list begins without a word above it.
  book.column(1, 400);
  book.bookmark("References", 438);
  for (let k = 1; k < 9; k++) {
    block(
      book,
      312,
      book.y,
      [
        `${k}. ${names[k % 7]}, A. What students read on paper in the`,
        `year ${k}. J. Reading ${k + 3}, ${k}1–${k}9 (20${k + 10}).`,
      ],
      { size: 8, width: 250 },
    );
    book.space(20);
  }
  const got = await open(filler(book)),
    { doc } = got,
    text = paragraphs(got);
  assert.deepEqual(titles(doc), ["Results", name, "References"]);
  assert.ok(
    text.includes(
      "The scores of these readers were higher than those of the others in all of the tests that we made in both weeks.",
    ),
  );
  assert.ok(
    text.includes(
      "The first study had 20 readers, and the second one had more participants. During both of them nobody left the room, and nobody had to.",
    ),
  );
  assert.equal(
    text.filter((t) => /^\d\. \w+, A\. .*\(20\d\d\)\.$/.test(t)).length,
    8,
  );
  const { i, s } = doc.sections[2];
  assert.equal(i, 1);
  assert.match(doc.parts[1][1].slice(s), /^1\. Brown, A\./);
});

test("A file can have the right column in front of the left one", async () => {
  const book = filler(typeset(), 1);
  for (const n of [0, 1]) {
    book.page("A Journal of Reading");
    // First everything on the right, with the end of a sentence of the left.
    book.column(1);
    book.text("without a page between them on the evening of that day.");
    for (let k = 0; k < 6; k++) some(book, { indent: 10 });
    if (n) {
      book.heading("References");
      sources(book, 312, 8);
    }
    book.column(0);
    book.heading(n ? "Discussion" : "Results");
    for (let k = 0; k < (n ? 5 : 11); k++) some(book, { indent: k ? 10 : 0 });
    book.text(
      "The readers of the second group had all of the text on one long page and read it",
      { indent: 10, open: true },
    );
  }
  const got = await open(filler(book)),
    text = paragraphs(got);
  assert.deepEqual(titles(got.doc), ["Results", "Discussion", "References"]);
  assert.equal(
    text.filter(
      (t) =>
        t ===
        "The readers of the second group had all of the text on one long page and read it without a page between them on the evening of that day.",
    ).length,
    2,
  );
  assert.equal(
    text.filter((t) => /^\p{Lu}\w+, [A-H]\. \(20.*–\d+9\.$/u.test(t)).length,
    8,
  );
});

test("The methods can have a smaller type, and the cells of a large table are none of the text", async () => {
  const book = filler(typeset(), 3),
    small = (indent) => some(book, { indent, size: 8 });
  // Two pages in a smaller type, the first with headings and the other without.
  book.page("A Journal of Reading");
  book.heading("Methods");
  for (const c of [0, 1]) {
    if (c) book.column(1);
    for (const name of c
      ? ["Procedure", "Data Analysis"]
      : ["Participants", "Materials"]) {
      book.heading(name, 8);
      for (let n = 0; n < 6; n++) small(n ? 8 : 0);
    }
  }
  book.page("A Journal of Reading");
  for (const c of [0, 1]) {
    book.column(c);
    for (let n = 0; n < (c ? 8 : 16); n++) small(n || c ? 8 : 0);
  }
  // A drawing stands right below the small text.
  for (const [str, x, y] of [
    ["score", 330, 360],
    ["week 1", 360, 200],
    ["week 2", 460, 200],
    ["pages", 380, 330],
    ["text", 480, 300],
  ])
    book.put(str, x, y, { size: 7, font: "sans" });
  block(
    book,
    312,
    170,
    ["Figure 1. The scores of all readers in the first", "and second week."],
    { size: 7, width: 250 },
  );
  // Cells with several lines take a whole page, from one edge to the other.
  book.page("A Journal of Reading");
  book.put(
    "Table 1. What the readers said about both kinds of texts",
    50,
    730,
    {
      size: 8,
      font: "bold",
    },
  );
  for (let r = 0; r < 16; r++)
    for (const [c, x] of [50, 180, 310, 440].entries())
      block(
        book,
        x,
        712 - r * 40,
        [
          "Reader " + (r * 4 + c + 1) + " liked the text",
          "without pages more than",
          "the other one",
        ],
        { size: 8, width: 110 },
      );
  const got = await open(filler(book, 4)),
    { doc } = got,
    count = (i) => kinds(doc, i, "text").length;
  assert.deepEqual(titles(doc), [
    "Methods",
    "Participants",
    "Materials",
    "Procedure",
    "Data Analysis",
  ]);
  assert.deepEqual([count(3), count(4), count(5)], [24, 24, 0]);
  assert.deepEqual(pictures(got), [
    [
      5,
      "figure",
      "Figure 1. The scores of all readers in the first and second week.",
    ],
    [6, "table", "Table 1. What the readers said about both kinds of texts"],
  ]);
});

test("Names whose letters stand apart are read as words", async () => {
  const book = bare(typeset()),
    { put } = book,
    chapter = (n, name, y = book.y) => {
      row(
        book,
        [
          [n, 50, n.length * 5, { font: "bold" }],
          ["|", 50 + n.length * 5 + 5, 2],
          [name, 50 + n.length * 5 + 15, name.length * 4.5, { font: "bold" }],
        ],
        y,
      );
      book.space(18);
    };
  put("R E G U L A R R E S E A R C H P A P E R", 50, 735, { size: 9 });
  put("Reading Without Pages", 50, 700, { size: 18, font: "title" });
  put("Ada Example | Ben Sample", 50, 675, { size: 12 });
  put("Abstract", 208, 640, { font: "bold" });
  block(book, 208, 625, wrap(plain + " " + plain, 9, 350), {
    size: 9,
    width: 350,
    step: 14,
  });
  put("K E Y W O R D S", 208, 510, { size: 7, font: "bold" });
  put("pages, papers, reading, screens", 208, 498, { size: 8 });
  book.column(0, 440);
  chapter("1", "I N T R O D U C T I O N");
  for (let n = 0; n < 6; n++) some(book, { indent: n ? 10 : 0 });
  book.column(1, 440);
  for (let n = 0; n < 7; n++) some(book, { indent: 10 });
  book.page("A Journal of Reading");
  row(
    book,
    [
      ["T A B L E 1", 50, 38, { size: 8, font: "bold" }],
      ["The scores of all readers", 95, 100, { size: 8 }],
    ],
    730,
  );
  for (const [n, line] of [
    ["Readers", "First week", "Second week"],
    ["Pages", "12.1", "13.5"],
    ["Text", "15.7", "16.0"],
    ["Both", "13.9", "14.8"],
  ].entries())
    row(
      book,
      line.map((t, c) => [t, 56 + c * 80, 40, { size: 8 }]),
      712 - n * 12,
    );
  book.column(0, 640);
  chapter("2", "M E T H O D S");
  chapter("2.1", "Participants");
  for (let n = 0; n < 6; n++) some(book, { indent: n ? 10 : 0 });
  book.column(1, 730);
  for (let n = 0; n < 5; n++) some(book, { indent: 10 });
  for (const [str, x, y] of [
    ["score", 330, 440],
    ["week 1", 360, 300],
    ["week 2", 460, 300],
    ["pages", 380, 400],
    ["text", 480, 380],
  ])
    put(str, x, y, { size: 7, font: "sans" });
  row(
    book,
    [
      ["F I G U R E 1", 312, 43, { size: 8, font: "bold" }],
      ["The same scores for each reader.", 362, 130, { size: 8 }],
    ],
    260,
  );
  const got = await open(filler(book)),
    { doc } = got;
  assert.deepEqual(titles(doc), [
    "Abstract",
    "1 INTRODUCTION",
    "2 METHODS",
    "2.1 Participants",
  ]);
  assert.deepEqual(
    pictures(got).map((f) => f.slice(1)),
    [
      ["table", "TABLE 1 The scores of all readers"],
      ["figure", "FIGURE 1 The same scores for each reader."],
    ],
  );
  assert.ok(
    paragraphs(got).includes("KEYWORDS pages, papers, reading, screens"),
  );
  assert.deepEqual(facts(doc, 0), ["R E G U L A R R E S E A R C H P A P E R"]);
});

test("Dates and key words beside the abstract, and notes on both sides of it", async () => {
  const running = "A. Example and B. Sample  Reading Research 12 (2025) 100001",
    book = bare(typeset()),
    { put } = book;
  put("Reading Research 12 (2025) 100001", 230, 770, { size: 8 });
  put("Contents lists available at ScienceDirect", 220, 750, { size: 9 });
  put("Reading Research", 230, 725, { size: 14 });
  put("journal homepage: www.example.com/locate/reading", 200, 705, {
    size: 9,
  });
  put("Full Length Article", 50, 680, { size: 9 });
  put("Reading without pages: How students work with papers", 50, 655, {
    size: 16,
    font: "title",
  });
  put("Ada Example a,*, Ben Sample b", 50, 630, { size: 12 });
  put("a Example University, Reading Street 1, Example City", 50, 614, {
    size: 7,
  });
  put("b Sample College, Sample City", 50, 604, { size: 7 });
  put("a r t i c l e i n f o", 50, 580, { size: 8 });
  put("a b s t r a c t", 220, 580, { size: 8 });
  block(
    book,
    50,
    562,
    [
      "Article history:",
      "Received 1 March 2025",
      "Accepted 3 June 2025",
      "Keywords:",
      "Reading",
      "Research papers",
      "Memory",
    ],
    { size: 7, step: 9 },
  );
  block(book, 220, 562, wrap(plain + " " + plain, 8, 330), {
    size: 8,
    step: 10,
    width: 330,
  });
  book.column(0, 480);
  book.heading("1. Introduction");
  for (let n = 0; n < 6; n++) some(book, { indent: n ? 10 : 0 });
  put("* Corresponding author.", 58, 96, { size: 7 });
  put("E-mail address: ada@example.org (A. Example).", 58, 87, { size: 7 });
  put("https://doi.org/10.1016/j.example.2025.100001", 50, 66, { size: 7 });
  put(
    "0000-0001/© 2025 The Authors. Published by Example Ltd. This is an open access article under the CC BY license.",
    50,
    48,
    { size: 7 },
  );
  book.column(1, 480);
  for (let n = 0; n < 3; n++) some(book, { indent: 10 });
  book.heading("2. Method");
  book.heading("2.1. Readers", 10);
  for (let n = 0; n < 3; n++) some(book, { indent: n ? 10 : 0 });
  for (let n = 0; n < 2; n++) {
    book.page(running);
    for (const c of [0, 1]) {
      book.column(c);
      for (let k = 0; k < 12; k++) some(book, { indent: k || c ? 10 : 0 });
    }
  }
  book.page(running);
  book.heading("3. Conclusion");
  some(book);
  for (const [name, text] of [
    [
      "CRediT authorship contribution statement",
      "Ada Example: Writing – original draft, Methodology. Ben Sample: Writing – review & editing.",
    ],
    [
      "Declaration of competing interest",
      "The authors declare that they have no known competing financial interests.",
    ],
    ["Data availability", "Data will be made available on request."],
  ])
    book.heading(name, 10).text(text);
  book.heading("References");
  sources(book, 50, 6);
  book.column(1);
  sources(book, 312, 9, { from: 6 });
  const got = await open(book),
    { doc } = got;
  assert.equal(
    doc.recognized?.title ?? doc.title,
    "Reading without pages: How students work with papers",
  );
  assert.deepEqual(titles(doc), [
    "abstract",
    "1. Introduction",
    "2. Method",
    "2.1. Readers",
    "3. Conclusion",
    "References",
  ]);
  assert.ok(paragraphs(got).includes(plain + " " + plain));
  const told = facts(doc, 0).join(" ");
  for (const words of [
    "Contents lists available at ScienceDirect",
    "Received 1 March 2025",
    "* Corresponding author. E-mail address: ada@example.org (A. Example).",
    "https://doi.org/10.1016/j.example.2025.100001",
    "© 2025 The Authors.",
  ])
    assert.ok(told.includes(words), words);
  assert.match(
    facts(doc, 3).join(" "),
    /^CRediT authorship .* Declaration of .* Data availability .* on request\.$/,
  );
});

test("A narrow title beside its figure, and the publisher's sign on every page", async () => {
  const book = typeset(),
    { put } = book,
    // The sign "1 3" is stored as "123" at times.
    page = () => {
      book.page("Read Res (2025) 56:43–60");
      put("123", pages() % 2 ? 540 : 50, 46, { size: 15, font: "sign" });
    },
    pages = () => book.pages.length,
    text = () => {
      page();
      for (const c of [0, 1]) {
        book.column(c);
        for (let n = 0; n < 12; n++) some(book, { indent: n || c ? 10 : 0 });
      }
    };
  text();
  page();
  block(
    book,
    50,
    730,
    [
      "Fig. 1 The scores of all",
      "readers in the first week",
      "and in the second one, for",
      "the text without pages and",
      "for the one that has them.",
      "Bars show standard errors",
    ],
    { size: 8, width: 120, step: 10 },
  );
  for (const [str, x, y] of [
    ["100", 200, 725],
    ["50", 204, 660],
    ["0", 208, 600],
    ["pages", 260, 585],
    ["text", 330, 585],
    ["pages", 420, 585],
    ["text", 500, 585],
    ["first week", 280, 570],
    ["second week", 440, 570],
  ])
    put(str, x, y, { size: 7, font: "sans" });
  for (const c of [0, 1]) {
    book.column(c, 540);
    for (let n = 0; n < 9; n++) some(book, { indent: 10 });
  }
  for (let n = 0; n < 3; n++) text();
  const got = await open(book),
    { doc } = got;
  assert.deepEqual(pictures(got), [
    [
      2,
      "figure",
      "Fig. 1 The scores of all readers in the first week and in the second one, for the text without pages and for the one that has them. Bars show standard errors",
    ],
  ]);
  assert.equal(kinds(doc, 1, "text").length, 18);
  for (const i of doc.layouts.keys())
    assert.ok(kinds(doc, i, "running").includes("123"), "page " + (i + 1));
});

test("The manuscript of the authors has its own title, tables and figures", async () => {
  const book = typeset(),
    { put } = book,
    wide = (text, y, indent = 24) => {
      wrap(text, 10, 420).forEach((line, n, all) =>
        put(line, 90 + (n ? 0 : indent), y - n * 14, {
          width: n < all.length - 1 ? 420 - (n ? 0 : indent) : undefined,
        }),
      );
      return y - wrap(text, 10, 420).length * 14;
    },
    // The words run down the left side of every page.
    side = () => {
      for (const y of [725, 480, 230])
        book.pages.at(-1).push({
          str: "Author Manuscript",
          dir: "ltr",
          width: 90,
          height: 12,
          transform: [0, 12, -12, 0, 34, y - 90],
          fontName: "side",
          hasEOL: true,
        });
    },
    page = () => {
      book.page();
      book.pages.at(-1).length = 0;
      side();
      put("Example et al.", 90, 753, { size: 9 });
      put("Page " + book.pages.length, 480, 753, { size: 9 });
      put(
        "Read Res. Author manuscript; available in PMC 2026 June 02.",
        180,
        30,
        {
          size: 8,
        },
      );
    };
  bare(book);
  side();
  put("HHS Public Access", 131, 753, { size: 22, font: "banner" });
  put("Author manuscript", 131, 737, { size: 14, font: "banner" });
  put("Read Res. Author manuscript; available in PMC 2026 June 02.", 131, 723, {
    size: 11,
    font: "banner",
  });
  put("Published in final edited form as:", 90, 705);
  put(
    "Read Res. 2025 November 01; 321: 43–60. doi:10.1000/read.2025.1",
    96,
    693,
  );
  put("Reading Without Pages", 90, 651, { size: 14, font: "title" });
  put("Ada Example1, Ben Sample2,*", 90, 625, { size: 11 });
  put("1Department of Reading, Example University, Bath, UK", 90, 605);
  put("2Sample College, London, UK", 90, 590);
  put("*Corresponding author. ben@example.org (B. Sample).", 90, 60, {
    size: 8,
  });
  put("Abstract", 90, 560, { size: 12, font: "bold" });
  wide(plain + " " + plain, 540, 0);
  for (const name of ["Introduction", "Methods", "Results"]) {
    page();
    put(name, 90, 725, { size: 12, font: "bold" });
    let y = 705;
    for (let n = 0; n < 9; n++) y = wide(plain + " " + plain, y, n ? 24 : 0);
  }
  // Tables and figures have pages of their own at the end.
  page();
  for (const [str, x, y] of [
    ["100", 120, 700],
    ["50", 124, 620],
    ["0", 128, 540],
    ["first week", 220, 520],
    ["second week", 380, 520],
  ])
    put(str, x, y, { size: 8, font: "sans" });
  put("Figure 1.", 90, 480, { font: "bold" });
  put("The scores of all readers.", 90, 466);
  put("(A) The first week. (B) The second week.", 90, 452);
  page();
  put("Table 1:", 90, 700, { font: "bold" });
  put("What the readers said", 90, 684);
  for (const [n, line] of [
    ["Group", "First week", "Second week"],
    ["Pages", "12.1", "13.5"],
    ["Text", "15.7", "16.0"],
    ["Both", "13.9", "14.8"],
    ["None", "11.0", "11.2"],
  ].entries())
    row(
      book,
      line.map((t, c) => [t, 96 + c * 130, 50, { size: 8 }]),
      662 - n * 14,
    );
  const got = await open(book),
    { doc } = got;
  assert.equal(doc.recognized?.title ?? doc.title, "Reading Without Pages");
  assert.deepEqual(titles(doc), [
    "Abstract",
    "Introduction",
    "Methods",
    "Results",
  ]);
  assert.deepEqual(pictures(got), [
    [
      5,
      "figure",
      "Figure 1. The scores of all readers. (A) The first week. (B) The second week.",
    ],
    [6, "table", "Table 1: What the readers said"],
  ]);
  assert.ok(
    paragraphs(got).every((t) => !/manuscript|public access|page \d/i.test(t)),
  );
});

test("Sentences and entries go on behind abbreviations, numbers and addresses", async () => {
  const book = filler(typeset(), 1),
    lines = (x, y, list, more) =>
      block(book, x, y, list, { width: 250, ...more });
  book.page("A Journal of Reading");
  book.column(0);
  // A line that is not full, with the full stop of an abbreviation at its end.
  book.put("In a long study of the same question Dodson et al.", 50, 730, {
    width: 225,
  });
  lines(50, 718, [
    "demonstrate-that-this-is-true-for-all-readers of papers",
    "with many figures.",
  ]);
  // "0.5" is no end of a sentence with the number of a note behind it.
  book.put("The difference between them was small, d = 0.5", 60, 694, {
    width: 215,
  });
  lines(50, 682, [
    "although-nobody-knows-why. It was found on 3 March",
    "2025, on the last day of the study.",
  ]);
  book.column(0, 646);
  for (let n = 0; n < 5; n++) some(book, { indent: 10 });
  book.heading("References");
  const entry = (x, list) => {
    list.forEach((line, n) => {
      book.put(line, x + (n ? 10 : 0), book.y, {
        size: 8,
        width: n < list.length - 1 ? 250 - (n ? 10 : 0) : undefined,
      });
      book.space(10);
    });
  };
  sources(book, 50, 8);
  entry(50, [
    "Keller, A. (2019). How long do people look for the line that",
    "they were reading? Journal of Reading, 24",
  ]);
  // The pages of this entry stand at the top of the next column.
  book.column(1);
  entry(322, ["(12), 6917–6922."]);
  entry(312, [
    "Lopez, B. (2020). Two columns or one? Journal of Reading, 3,",
    "17–29. https://doi.org/10.1000/read.2020.",
    "012.",
  ]);
  sources(book, 312, 9, { from: 8 });
  const got = await open(filler(book)),
    text = paragraphs(got);
  for (const words of [
    "In a long study of the same question Dodson et al. demonstrate-that-this-is-true-for-all-readers of papers with many figures.",
    "The difference between them was small, d = 0.5 although-nobody-knows-why. It was found on 3 March 2025, on the last day of the study.",
    "Keller, A. (2019). How long do people look for the line that they were reading? Journal of Reading, 24 (12), 6917–6922.",
    "Lopez, B. (2020). Two columns or one? Journal of Reading, 3, 17–29. https://doi.org/10.1000/read.2020.012.",
  ])
    assert.ok(text.includes(words), words);
});

test("A legend can stand beside its figure and go on below it, or have two columns", async () => {
  const book = filler(typeset(), 1),
    { put } = book,
    words = (list) => {
      for (const [str, x, y] of list) put(str, x, y, { size: 7, font: "sans" });
    },
    text = (top, n) => {
      for (const c of [0, 1]) {
        book.column(c, top);
        for (let k = 0; k < n; k++) some(book, { indent: 10 });
      }
    };
  // The title stands on the right of the drawing, the rest of it below.
  book.page("A Journal of Reading");
  words([
    ["A", 55, 725],
    ["score", 60, 660],
    ["week 1", 120, 560],
    ["week 2", 240, 560],
    ["B", 205, 725],
    ["pages", 250, 690],
    ["text", 330, 640],
    ["readers", 300, 600],
  ]);
  block(
    book,
    420,
    728,
    [
      "Figure 1. Readers of the Text",
      "Remember More Than All Others",
      "(A) The scores of the readers in",
      "both weeks of the first study.",
      "(B) The same scores for readers",
      "of pages and of the text.",
    ],
    { size: 7, width: 142, step: 9 },
  );
  text(520, 8);
  // Both halves of this legend stand below the figure.
  book.page("A Journal of Reading");
  words([
    ["A", 55, 725],
    ["B", 305, 725],
    ["score", 60, 640],
    ["week 1", 120, 560],
    ["week 2", 240, 560],
    ["week 3", 400, 560],
    ["week 4", 520, 560],
  ]);
  block(
    book,
    50,
    530,
    [
      "Figure 2. The same scores in the second study.",
      "(A and B) The readers of pages in all of the four weeks of this",
      "study, and those of the text.",
    ],
    { size: 7, width: 250, step: 9 },
  );
  block(
    book,
    312,
    530,
    [
      "(C) The scores of the readers who had both of them in turn. Bars",
      "show standard errors, and stars show differences between both",
      "groups.",
    ],
    { size: 7, width: 250, step: 9 },
  );
  text(490, 8);
  const got = await open(filler(book)),
    { doc } = got;
  assert.deepEqual(pictures(got), [
    [
      2,
      "figure",
      "Figure 1. Readers of the Text Remember More Than All Others (A) The scores of the readers in both weeks of the first study. (B) The same scores for readers of pages and of the text.",
    ],
    [
      3,
      "figure",
      "Figure 2. The same scores in the second study. (A and B) The readers of pages in all of the four weeks of this study, and those of the text. (C) The scores of the readers who had both of them in turn. Bars show standard errors, and stars show differences between both groups.",
    ],
  ]);
  assert.deepEqual(
    [1, 2].map((i) => kinds(doc, i, "text").length),
    [16, 16],
  );
});

test("A table of materials without a title is a table, and the form of a publisher is no text", async () => {
  const book = filler(typeset(), 1),
    { put } = book;
  book.page("A Journal of Reading");
  book.heading("Methods");
  some(book);
  book.heading("Key Resources Table");
  for (const [n, line] of [
    ["REAGENT or RESOURCE", "SOURCE", "IDENTIFIER"],
    ["Software and Algorithms", "", ""],
    ["Reading Tool", "This paper", "https://example.org/tool"],
    ["Text Library 2", "Example and Sample", "https://example.org/library"],
    ["Papers", "", ""],
    ["Forty papers of one journal", "Reading Reports", "N/A"],
    ["Two papers of another one", "Read Research", "N/A"],
    ["Other", "", ""],
    ["Large screen", "Example Ltd", "Cat#1234"],
    ["Small screen", "Example Ltd", "Cat#5678"],
  ].entries())
    row(
      book,
      line
        .map((t, c) => [t, 56 + c * 180, t.length * 4, { size: 8 }])
        .filter(([t]) => t),
      book.y - n * 16,
    );
  book.column(0, 440);
  book.heading("Readers");
  for (let n = 0; n < 7; n++) some(book, { indent: n ? 10 : 0 });
  book.column(1, 440);
  for (let n = 0; n < 8; n++) some(book, { indent: 10 });
  filler(book, 1);
  // The publisher's own questions, with boxes for the answers.
  book.page();
  put("nature portfolio | reporting summary", 330, 770, { size: 8 });
  put("Reporting Summary", 50, 700, { size: 18, font: "bold" });
  block(
    book,
    50,
    670,
    wrap(
      "This form wishes to improve the reproducibility of the work that we publish. It gives structure for consistency in reporting. For further information see our policies and the checklist.",
      9,
      500,
    ),
    { size: 9, width: 500 },
  );
  for (const [n, line] of [
    "The exact sample size for each group, given as a number",
    "A statement on whether measurements were taken twice",
    "The tests that were used, and whether they are one-sided",
    "A description of all covariates that were tested",
  ].entries())
    put(line, 90, 600 - n * 22, { size: 9 });
  const got = await open(book),
    { doc } = got;
  assert.deepEqual(pictures(got), [[2, "table", "Key Resources Table"]]);
  assert.match(kinds(doc, 1, "label").join(" "), /^REAGENT or .* Cat#5678$/);
  assert.equal(kinds(doc, 1, "text").length, 16);
  assert.deepEqual(kinds(doc, 3, "text"), []);
  assert.match(
    facts(doc, 3).join(" "),
    /Reporting Summary This form wishes .* covariates that were tested$/,
  );
  assert.deepEqual(titles(doc), ["Methods", "Readers"]);
});
