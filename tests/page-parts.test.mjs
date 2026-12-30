import test from "node:test";
import assert from "node:assert/strict";
import {
  crossing,
  filler,
  kinds,
  open,
  PageParts,
  paper,
  PaperOutline,
  ReadingFlow,
  Records,
  row,
  some,
  typeset,
  wrap,
} from "./typeset.mjs";

const sample = open(paper());

test("A paragraph runs on through columns, a figure and pages", async () => {
  const { flow, units, says } = await sample,
    whole = crossing.replaceAll("|", ""),
    block = [...flow.blocks.values()].find((b) => b.source.startsWith("Forty"));
  // One paragraph, in the words of the author, with the right hyphens.
  assert.equal(block.source, whole);
  assert.deepEqual(
    block.spans.map((r) => r.i),
    [0, 1],
  );
  const at = units.findIndex((u) => u.key === block.key);
  assert.equal(
    units[at].rows.map((r) => (r.join ?? "") + says(r)).join(""),
    whole,
  );
  // The figure stood in the middle of it, and comes after it.
  assert.equal(units[at + 1].kind, "figure");
  assert.match(
    says(units[at + 1].captions[0]),
    /^Figure 1: What .* is better\.$/,
  );
  assert.equal(units[at + 1].labels.length, 1);
  assert.equal(says(units[at + 2].row), "2.2 Measures");
  // A formula stays between the two halves of its sentence.
  const formula = units.findIndex(
    (u) => u.kind === "figure" && !u.captions.length,
  );
  assert.match(says(units[formula - 1].rows[0]), /^The share .* so that$/);
  assert.match(says(units[formula + 1].rows[0]), /^where r is the number/);
});

test("What stood in the way of the text has its place at the end", async () => {
  const { doc, flow, units, says } = await sample;
  assert.equal(units.at(-1).kind, "notes");
  assert.equal(units.at(-1).rows.length, 1);
  assert.equal(
    flow.blocks.get(units.at(-1).rows[0].key).source,
    "1Some scrolls had columns, a kind of page. See https://example.org/scrolls/ about them.",
  );
  assert.equal(flow.publication.length, 1);
  assert.match(says(flow.publication[0]), /^Permission to make .*1234567$/);
  const article = units
    .slice(0, -1)
    .flatMap((u) => u.rows || [])
    .map((r) => r.text)
    .join(" ");
  assert.doesNotMatch(article, /Permission|scrolls had columns/);
  // Running heads and page numbers only belong to the view by pages.
  assert.deepEqual(
    doc.parts.map((_, i) => kinds(doc, i, "running")),
    [["1"], ["Reading Without Pages", "2"], ["Reading Without Pages", "3"]],
  );
  assert.ok(!units.some((u) => u.kind === "running"));
  const pages = ReadingFlow.article(flow, true);
  assert.equal(pages.filter((u) => u.kind === "running").length, 5);
  assert.deepEqual(
    pages.filter((u) => u.kind === "page").map((u) => u.i),
    [0, 1, 2],
  );
  // There a footnote stands at the foot of its own page.
  const notes = pages.findIndex((u) => u.kind === "notes");
  assert.ok(notes < pages.findIndex((u) => u.kind === "page" && u.i === 1));
});

test("Title, authors and headings are told apart from the text", async () => {
  const { doc, units, says } = await sample;
  assert.equal(
    doc.title,
    "Reading Without Pages: How Students Work With Long Research Papers",
  );
  assert.equal(units[0].kind, "title");
  assert.deepEqual(
    units[1].groups.map((rows) => rows.map(says)),
    [
      ["Ada Example", "Example University", "ada@example.org"],
      ["Ben Sample", "Sample College", "ben@example.org"],
    ],
  );
  const headings = units.filter((u) => u.kind === "heading");
  assert.deepEqual(
    headings.map((u) => [u.row.depth, says(u.row)]),
    [
      [0, "Abstract"],
      [0, "1 Introduction"],
      [0, "2 Method"],
      [1, "2.1 Participants"],
      [1, "2.2 Measures"],
      [0, "3 Results"],
      [0, "4 Discussion"],
      [0, "References"],
    ],
  );
  // Each entry of the list of references is one paragraph.
  const list = units.slice(units.indexOf(headings.at(-1)) + 1, -1);
  assert.equal(list.length, 3);
  for (const [n, u] of list.entries()) {
    assert.equal(u.rows[0].ref, true);
    assert.ok(says(u.rows[0]).startsWith("[" + (n + 1) + "]"));
  }
});

test("Every letter of the paper has one place, in the article and in the view by pages", async () => {
  const { doc, flow } = await sample;
  for (const [i, { pieces, publication = [] }] of doc.layouts.entries()) {
    const text = doc.parts[i][1];
    let at = 0;
    for (const p of [...pieces, ...publication].sort((a, b) => a.s - b.s)) {
      assert.equal(p.s, at);
      assert.ok(p.e > p.s);
      at = p.e;
    }
    assert.equal(at, text.length);
  }
  for (const byPage of [false, true]) {
    const shown = doc.parts.map(([, text]) => [...text].map(() => 0)),
      units = ReadingFlow.article(flow, byPage),
      rows = [
        ...flow.publication,
        ...units.flatMap((u) =>
          u.kind === "byline"
            ? u.groups.flat()
            : u.kind === "figure"
              ? [...u.captions, ...u.labels]
              : u.rows || (u.row ? [u.row] : []),
        ),
      ];
    for (const { i, s, e } of rows) for (let k = s; k < e; k++) shown[i][k]++;
    for (const [i, counts] of shown.entries()) {
      const text = doc.parts[i][1],
        running = doc.layouts[i].pieces.filter((p) => p.k === "running");
      for (const [k, n] of counts.entries()) {
        const outside = !byPage && running.some((p) => p.s <= k && k < p.e);
        assert.equal(
          n,
          !text[k].trim() ? n : outside ? 0 : 1,
          "page " + (i + 1) + ": " + text.slice(k, k + 30),
        );
      }
    }
  }
});

test("The layout survives the database, and pages without places are read as before", async () => {
  const { doc } = await sample,
    stored = JSON.parse(JSON.stringify(doc));
  assert.equal(Records.clean(stored), 0);
  assert.deepEqual(stored.layouts, JSON.parse(JSON.stringify(doc.layouts)));
  assert.deepEqual(stored.sections, JSON.parse(JSON.stringify(doc.sections)));
  // A text that has been recognised in a scan has lines, but no places.
  const pages = ["1 Introduction\nWe asked the readers\nabout pages."].map(
    (t) => PaperOutline.plain(t),
  );
  assert.equal(PageParts.read(pages, PaperOutline.detect(pages)), null);
});

test("A page that was printed sideways is read like the others", async () => {
  const straight = await sample,
    book = paper(),
    [, page] = book.pages;
  // Turn the second page by 90 degrees, as wide tables are printed.
  for (const item of page) {
    const [a, , , d, x, y] = item.transform;
    item.transform = [0, a, -d, 0, 792 - y, x];
  }
  const reader = book.reader(),
    { getPage } = reader;
  reader.getPage = async (n) => ({
    ...(await getPage(n)),
    ...(n === 2 && { view: [0, 0, 792, 612] }),
  });
  const { layouts, parts } = await PaperOutline.read(reader, null);
  assert.equal(parts[1][1], straight.doc.parts[1][1]);
  const { turn, ...rest } = layouts[1];
  assert.equal(turn, 1);
  assert.deepEqual(rest, straight.doc.layouts[1]);
});

test("Spaces that are none are hidden, and those between words stay", async () => {
  const book = typeset();
  book.page();
  book.column(0);
  // Small caps come in pieces, and so do names in a formula.
  const { put } = book,
    line = (pieces, y) =>
      pieces.forEach(([str, x, width, size], n) =>
        put(str, x, y, { width, size, open: n < pieces.length - 1 }),
      );
  line(
    [
      ["The R", 50, 27, 10],
      ["EADING", 77.2, 33, 8],
      ["group had more time than the P", 115, 142, 10],
      ["APER", 257.2, 22, 8],
      ["one,", 283, 17, 10],
    ],
    730,
  );
  line(
    [["and it used the time to look back at the figures.", 50, 240, 10]],
    718,
  );
  filler(book);
  const { doc, units, says } = await open(book);
  assert.equal(
    says(units[0].rows[0]),
    "The READING group had more time than the PAPER one, and it used the time to look back at the figures.",
  );
  assert.match(doc.parts[0][1], /The R EADING group .* the P APER one, and/);
});

test("Lines of Chinese and the parts of an address are joined without a space", async () => {
  const book = typeset();
  book.page();
  book.column(0);
  for (const [str, width] of [
    ["讀者在螢幕上閱讀論文時，經常需要在兩欄文字之間", 250],
    ["來回尋找，因此花費許多時間。本研究的資料放在", 250],
    ["https://example.org/readers/", 250],
    ["2025/data.html 供人下載。", 120],
  ]) {
    book.put(str, 50, book.y, { width });
    book.space(12);
  }
  filler(book);
  const { units, says } = await open(book);
  assert.equal(
    says(units[0].rows[0]),
    "讀者在螢幕上閱讀論文時，經常需要在兩欄文字之間來回尋找，因此花費許多時間。本研究的資料放在 https://example.org/readers/2025/data.html 供人下載。",
  );
});

test("A footnote goes on in the next column, and a number in it begins no other one", async () => {
  const book = typeset();
  filler(book, 1);
  book.page("A Journal of Reading");
  const small = (lines, y, x) =>
    lines.forEach((str, n) =>
      book.put(str, x, y - n * 9.6, {
        size: 8,
        width: n === lines.length - 1 && x > 300 ? 90 : 250,
      }),
    );
  for (const c of [0, 1]) {
    book.column(c);
    for (let m = 0; m < 4; m++)
      book.text(
        "Every line of this page is filled with words that say nothing at all, so that the program knows how wide the columns of the paper are and how far its lines stand apart from each other.",
      );
  }
  small(
    [
      "2 The share of readers who came back was higher than",
      "18.3% in every group, and nobody could say where the self-",
    ],
    90,
    50,
  );
  small(["taught readers had gone."], 90, 312);
  filler(book, 1);
  const { doc, flow } = await open(book);
  assert.deepEqual(
    doc.layouts[1].pieces.filter((p) => p.k === "note").map((p) => p.goes),
    [undefined, true],
  );
  assert.equal(
    flow.blocks.get(flow.notes[0].key).source,
    "2 The share of readers who came back was higher than 18.3% in every group, and nobody could say where the self-taught readers had gone.",
  );
});

test("A word that is divided at the end of a line gets its hyphen back when it is its own", async () => {
  const cases = [
    // What the other words of the paper say.
    ["This is a follow-|up of the first one.", "follow-up"],
    ["They called it a non-follow-|up of the first one.", "non-follow-up"],
    ["The first one of them read a new water|proof book.", "waterproof"],
    ["These are the results of the read|ers of the first one.", "readers"],
    // Parts that only stand beside a hyphen, or never do.
    ["It was a self-|taught reader of the first one.", "self-taught"],
    ["We call it a self|ish reader of the first one.", "selfish"],
    ["We write this line about the un|usual word here.", "unusual"],
    ["It was a goal-|directed search for the first one.", "goal-directed"],
    ["We found a high-|speed reader in the first group.", "high-speed"],
    ["The names of the readers are high|lighted there.", "highlighted"],
    ["It is a face-to-|face meeting of all the readers.", "face-to-face"],
    ["We saw it in the over|view of the first ones.", "overview"],
    // Both parts are words of the paper, but one word when they are together.
    ["They came to it for one hour more|over they read.", "moreover"],
    ["It goes on in this way, if nobody tells us other|wise.", "otherwise"],
    // Nobody divides numbers and names.
    ["It was measured in the COVID-|19 data of others.", "COVID-19"],
    ["The distance of Kullback-|Leibler is used for it.", "Kullback-Leibler"],
    ["We used the name Ada|Grad for the first of them.", "AdaGrad"],
    // Nor the address of a website, or only at its own hyphens.
    ["See https://example.org/pages/two-|columns/ too.", "two-columns"],
  ];
  // Some PDFs have a space behind the last letter of a line. The hyphen is then
  // in the text of the page, where it may not belong to the word.
  for (const [line, word, behind] of cases.flatMap((c) => [
    [...c, ""],
    [...c, " "],
  ])) {
    const book = typeset();
    book.page();
    book.column(0);
    book.text(
      "There was a follow-up, and all readers of AdaDelta came to it for one more hour, until it was all over. Water is no proof of a waterproof book.",
    );
    book.space(12);
    const [a, b] = line.split("|");
    book.put(a.replace(/-$/, "") + "-" + behind, 50, book.y, { width: 250 });
    book.space(12);
    book.put(b, 50, book.y);
    filler(book);
    const { units, says } = await open(book);
    const said = says(units[1].rows[0]);
    assert.equal(said, line.replace(/-?\|/, word.includes("-") ? "-" : ""));
    assert.ok(said.includes(word));
  }
  const lines = async (...all) => {
    const book = typeset();
    book.page();
    book.column(0);
    for (const line of all) {
      book.put(line, 50, book.y, { width: line === all.at(-1) ? 150 : 250 });
      book.space(12);
    }
    filler(book);
    const { units, says } = await open(book);
    return says(units[0].rows[0]);
  };
  // The space is right where only one of two endings is missing.
  assert.equal(
    await lines(
      "We asked them all of our questions pre- ",
      "and post-test, in the same room.",
    ),
    "We asked them all of our questions pre- and post-test, in the same room.",
  );
  // An address can take more than two lines.
  assert.equal(
    await lines(
      "The page https://example.org/how-long-do-people-",
      "look-for-the-next-line-when-all-of-the-columns-",
      "change/ has the answers.",
    ),
    "The page https://example.org/how-long-do-people-look-for-the-next-line-when-all-of-the-columns-change/ has the answers.",
  );
});

test("A word can be divided between two columns, and a list goes on there without a new paragraph", async () => {
  const book = typeset();
  filler(book, 1);
  book.page("A Journal of Reading");
  const line = (str, x, more) => {
      book.put(str, x, book.y, { width: 250, ...more });
      book.space(12);
    },
    rest = (n) => {
      for (let k = 0; k < n; k++)
        book.text(
          "Every line of this page is filled with words that say nothing at all, so that the program knows how wide the columns of the paper are and how far its lines stand apart from each other.",
          { indent: 10 },
        );
    };
  book.column(0);
  rest(5);
  book.text(
    "The readers of the second group said that they had looked for more infor-",
    { indent: 10, open: true },
  );
  book.column(1);
  line("mation in the figures than in the text of the paper.", 312, {
    width: 230,
  });
  rest(4);
  line("(1) The first reason is that nobody had told the", 312);
  line("readers how long the text of the paper would", 326, { width: 236 });
  // The last line of the entry stands alone in the next column.
  book.page("A Journal of Reading");
  book.column(0);
  line("be for them.", 58, { width: 60 });
  book.space(14);
  rest(5);
  filler(book, 1);
  const { flow } = await open(book),
    sources = [...flow.blocks.values()].map((b) => b.source);
  assert.ok(
    sources.includes(
      "The readers of the second group said that they had looked for more information in the figures than in the text of the paper.",
    ),
  );
  assert.ok(
    sources.includes(
      "(1) The first reason is that nobody had told the readers how long the text of the paper would be for them.",
    ),
  );
});

test("Formulas keep their numbers, and stay out of the lines around them", async () => {
  const book = typeset();
  filler(book, 1);
  book.page("A Journal of Reading");
  book.column(0);
  book.text(
    "The time that a reader needs for a page depends on the number of its lines and on the way back to the next one, so that we have",
    { open: true },
  );
  // This one begins where the lines of the text begin, and takes two lines.
  book.space(8);
  const top = book.y;
  book.put("t = a + b ( n − 1 ) + c ( m − 1 )", 50, top, {
    font: "math",
    width: 170,
  });
  book.put("+ d ( k − 1 ) ( n + m )", 72, top - 14, {
    font: "math",
    width: 120,
  });
  book.column(0, top - 36);
  book.text(
    "where n is the number of lines on the page, and a, b, c and d are the same for all of the readers.",
  );
  // The PDF gives its number last.
  book.put("(4)", 286, top - 7, { width: 14 });
  book.space(20);
  book.text(
    "Every line of this page is filled with words that say nothing at all, so that the program knows how wide the columns of the paper are.",
    { indent: 10 },
  );
  filler(book, 1);
  const { doc, units, says } = await open(book),
    at = units.findIndex((u) => u.kind === "figure");
  assert.equal(units.filter((u) => u.kind === "figure").length, 1);
  assert.equal(doc.layouts[1].figures[units[at].f].k, "formula");
  assert.equal(
    units[at].labels.map(says).join(" "),
    "t = a + b ( n − 1 ) + c ( m − 1 ) + d ( k − 1 ) ( n + m ) (4)",
  );
  assert.match(says(units[at - 1].rows[0]), /so that we have$/);
  assert.match(
    says(units[at + 1].rows[0]),
    /^where n is the number .* readers\.$/,
  );
});

test("The address of a figure belongs to the figure", async () => {
  const book = typeset();
  filler(book, 1);
  book.page("A Journal of Reading");
  // The number of its scale stands as high as the number of a page could.
  for (const [str, x, y] of [
    ["40", 55, 716],
    ["Time", 70, 700],
    ["Lines", 200, 620],
  ])
    book.put(str, x, y, { size: 7, font: "drawing", width: 20 });
  book.put("Fig 1. How long the readers looked for a line.", 50, 600, {
    size: 9,
    font: "bold",
    width: 210,
  });
  book.put("https://doi.org/10.1371/journal.pone.0999999.g001", 50, 588, {
    size: 7,
    width: 170,
  });
  book.column(0, 560);
  book.text(
    "Every line of this page is filled with words that say nothing at all, so that the program knows how wide the columns of the paper are.",
  );
  filler(book, 1);
  const { units, says } = await open(book),
    [figure] = units.filter((u) => u.kind === "figure");
  assert.equal(
    says(figure.captions[0]),
    "Fig 1. How long the readers looked for a line.",
  );
  assert.match(
    figure.labels.map(says).join(" "),
    /^40 Time Lines https:.*g001$/,
  );
  assert.ok(!units.some((u) => u.rows?.some((r) => says(r).includes("g001"))));
});

test("Authors one below the other are told apart by the addresses beside their names", async () => {
  const book = typeset();
  book.page();
  book.put("How Long Do People Look for a Line", 150, 720, {
    size: 18,
    width: 310,
  });
  let y = 680;
  const line = (str, x, more = {}) => book.put(str, x, y, more);
  for (const [name, mail, place] of [
    ["Ada Example", "ADA@EXAMPLE.ORG", "Example University"],
    ["Ben Sample", "BEN@EXAMPLE.ORG", "Sample College"],
  ]) {
    line(name, 90, { font: "bold", width: 60 });
    line(mail, 430, { size: 8, width: 80 });
    y -= 12;
    line(place, 90, { font: "italic", width: 90 });
    y -= 13;
  }
  // Here the address stands beside the place.
  y -= 12;
  line("Cleo Test", 90, { font: "bold", size: 11, width: 50 });
  y -= 13;
  line("Test Institute", 90, { width: 70 });
  line("cleo@example.org", 430, { width: 80 });
  book.column(0, 600);
  book.heading("Abstract");
  book.text(
    "Every line of this page is filled with words that say nothing at all, so that the program knows how wide the columns of the paper are and how far its lines stand apart from each other.",
  );
  filler(book);
  const { units, says } = await open(book);
  assert.deepEqual(
    units.find((u) => u.kind === "byline").groups.map((rows) => rows.map(says)),
    [
      ["Ada Example", "ADA@EXAMPLE.ORG", "Example University"],
      ["Ben Sample", "BEN@EXAMPLE.ORG", "Sample College"],
      ["Cleo Test", "Test Institute", "cleo@example.org"],
    ],
  );
});

test("Headings without a number stand below the numbered ones, or beside those of their kind", async () => {
  // This paper has no title. The first heading is not taken for one.
  const book = typeset(),
    some = () =>
      book.text(
        "Every line of this page is filled with words that say nothing at all, so that the program knows how wide the columns of the paper are.",
      );
  book.page();
  book.column(0);
  for (const [title, size] of [
    ["1 Introduction", 12],
    ["2 Method", 12],
    ["2.1 Readers", 11],
    ["Apparatus and Room", 10],
    ["3 Results", 12],
    ["Reading Time", 10],
  ]) {
    book.heading(title, size);
    some();
  }
  book.column(1);
  book.heading("What We Would Do Next", 12);
  some();
  filler(book);
  const { doc } = await open(book);
  assert.deepEqual(
    doc.sections.map((h) => [h.depth, h.title]),
    [
      [0, "1 Introduction"],
      [0, "2 Method"],
      [1, "2.1 Readers"],
      [2, "Apparatus and Room"],
      [0, "3 Results"],
      [1, "Reading Time"],
      [0, "What We Would Do Next"],
    ],
  );
});

test("A heading in small capitals is known by its name, also with a number", async () => {
  // Its first letter is larger, so the PDF has it in two pieces.
  for (const number of ["", "4 "]) {
    const book = typeset();
    filler(book, 2);
    book.page("A Journal of Reading");
    book.column(0);
    book.text(
      "Every line of this page is filled with words that say nothing at all, so that the program knows how wide the columns of the paper are.",
    );
    book.column(0, 180);
    book.put(number + "R", 50, book.y, {
      font: "bold",
      size: 11,
      width: 8 + number.length * 5,
      open: true,
    });
    book.put("EFERENCES", 58.3 + number.length * 5, book.y, {
      font: "bold",
      size: 9,
      width: 50,
    });
    book.space(18);
    // The list of references is no row of footnotes, although it has their type.
    for (const [first, second] of [
      [
        "1. Ada Example. 2019. How long do people look for the line",
        "that they were reading? Journal of Reading 12.",
      ],
      [
        "2. Ben Sample. 2021. Two columns or one? Conference on",
        "Paper, 1–10.",
      ],
      [
        "3. Dora Trial. 2023. A short history of the scroll. History",
        "of Books 4.",
      ],
    ]) {
      book.put(first, 50, book.y, { size: 8, width: 250 });
      book.space(9.6);
      book.put(second, 60, book.y, { size: 8, width: 150 });
      book.space(9.6);
    }
    const { doc, flow, units } = await open(book);
    assert.deepEqual(
      doc.sections.map((h) => h.title),
      [number + "REFERENCES"],
    );
    assert.equal(flow.notes.length, 0);
    assert.deepEqual(
      units
        .filter((u) => u.rows?.[0]?.ref)
        .map((u) => flow.blocks.get(u.key).source.slice(0, 14)),
      ["1. Ada Example", "2. Ben Sample.", "3. Dora Trial."],
    );
  }
});

test("A paper is called by its printed title. The title in the file counts when it is printed too", () => {
  const parts = [
      ["Page 1", "How People Read Ada Example Abstract We ask.", ""],
    ],
    of = (stored, title) => PaperOutline.titleOf(stored, { title, parts });
  assert.equal(of("untitled", "How People Read"), "How People Read");
  assert.equal(of("paper-final.dvi", "How People Read"), "How People Read");
  assert.equal(
    of("Template of the Conference", "How People Read"),
    "How People Read",
  );
  // The largest line can be a part of the title, or nothing at all.
  assert.equal(of("How People Read", "People Read"), "How People Read");
  assert.equal(of("HOW PEOPLE READ", "How People Read"), "How People Read");
  assert.equal(of("Another Paper", ""), "Another Paper");
  for (const name of [
    "",
    null,
    undefined,
    "Untitled-1",
    "2024_03.docx",
    "main.tex",
    "123-456",
    "Microsoft Word - x",
  ])
    assert.equal(of(name, ""), "", String(name));
});

test("The author named in a file counts when the name is printed, without marks and addresses", () => {
  const parts = [
      [
        "Page 1",
        "How a User Reads Ada Example1 and Ben B. Sample2* 張小明 Abstract We ask.",
        "",
      ],
    ],
    of = (stored, pages = parts) =>
      PaperOutline.authorOf(stored, { parts: pages });
  assert.equal(of(" Ada  Example "), "Ada Example");
  assert.equal(of("Example Ada"), "Example Ada");
  assert.equal(
    of("Ada Example1 ; Ben B. Sample2* ; Dora Trial"),
    "Ada Example; Ben B. Sample; Dora Trial",
  );
  assert.equal(of("Ada Example (ada@example.org)"), "Ada Example");
  assert.equal(of("張小明1,王大文2"), "張小明,王大文");
  // Computers, offices and those who typed it.
  for (const name of [
    "",
    null,
    undefined,
    "116-06",
    "*****",
    "jlo-1",
    "User",
    "Microsoft Office User",
    "Unknown",
    "使用者",
    "Printing Section",
  ])
    assert.equal(of(name), "", String(name));
  // A scanned paper has no words yet.
  assert.equal(of("Ada Example", [["Page 1", "", ""]]), "Ada Example");
  assert.equal(of("user 1", [["Page 1", "", ""]]), "");
});

test("The words of a page and their places fit together", async () => {
  const { doc, flow } = await sample;
  for (const r of [...flow.pages.flat(), ...flow.publication]) {
    const from = [],
      words = ReadingFlow.words(doc, r, from),
      text = doc.parts[r.i][1];
    assert.equal(from.length, words.length);
    for (const [k, s] of from.entries())
      assert.ok(text[s] === words[k] || words[k] === "-", r.text);
  }
  assert.ok(wrap("a b").length === 1);
});

test("The names in an abstract without a name of its own are not in the outline", async () => {
  const write = async (chapters) => {
    const book = typeset();
    book.page();
    book.put("Reading Without Pages", 200, 720, {
      size: 18,
      font: "title",
      width: 200,
    });
    book.put("Ada Example", 270, 690, { size: 11, width: 62 });
    book.column(0, 660);
    for (const name of [
      "Background: ",
      "Methods: ",
      "Results: ",
      "Conclusion: ",
    ]) {
      const [first, ...rest] = wrap(
          name +
            "Readers lose the line that they were reading, and need a long time to find it again. Forty students read two papers of the same length on the same screen, and remembered more.",
        ),
        width = name.length * 5;
      row(book, [
        [name, 50, width, { font: "bold" }],
        [first.slice(name.length), 50 + width, 250 - width],
      ]);
      book.space(12);
      rest.forEach((line, n) => {
        book.put(line, 50, book.y, {
          width: n < rest.length - 1 ? 250 : undefined,
        });
        book.space(12);
      });
    }
    for (const name of chapters) {
      book.heading(name);
      some(book);
    }
    return open(filler(book));
  };
  const chapters = ["Background", "Methods", "Results", "Conclusion"],
    { doc, units } = await write(chapters);
  assert.deepEqual(
    doc.sections.map((h) => [h.depth, h.title]),
    chapters.map((name) => [0, name]),
  );
  // In the text they are the first words of its paragraphs, printed in bold.
  assert.equal(units.filter((u) => u.kind === "heading").length, 4);
  const parts = kinds(doc, 0, "text").slice(0, 4),
    bold = doc.layouts[0].strong
      .slice(0, 4)
      .map(([s, e]) => doc.parts[0][1].slice(s, e));
  assert.deepEqual(bold, [
    "Background:",
    "Methods:",
    "Results:",
    "Conclusion:",
  ]);
  parts.forEach((words, n) => assert.ok(words.startsWith(bold[n]), words));
  // Other chapters don't change that.
  const other = await write(["A Short History", "What We Would Do Next"]);
  assert.deepEqual(
    other.doc.sections.map((h) => h.title),
    ["A Short History", "What We Would Do Next"],
  );
});

test("Words that are often set in bold are no headings, also at the beginning of a sentence", async () => {
  const write = async (times, name) => {
    const book = typeset(),
      bold = (words, x) => [words, x, words.length * 5, { font: "bold" }];
    book.page("A Journal of Reading");
    book.column(0);
    book.heading("2 Method");
    for (let k = 0; k < 8; k++) {
      row(book, [
        ["The students who read the", 50, 125],
        k < times ? bold("whole text", 180) : ["whole text", 180, 50],
        ["were the", 235, 65],
      ]);
      book.space(12);
      row(book, [
        ["ones who remembered more of its", 50, 160],
        k < times ? bold("methods", 215) : ["methods", 215, 35],
        ["today.", 255, 45],
      ]);
      book.space(12);
    }
    book.space(6);
    row(book, [
      bold("No pages", 50),
      ["Were asked for when the study was over,", 95, 205],
    ]);
    book.space(12);
    book.put("and several students wanted to keep the tool.", 50, book.y);
    if (name) {
      book.space(18);
      row(book, [
        bold(name, 50),
        ["The students needed less time for", 120, 180],
      ]);
      book.space(12);
      book.put("the text that runs on without any of its pages.", 50, book.y);
    }
    return (await open(filler(book))).doc.sections.map((h) => h.title);
  };
  assert.deepEqual(await write(8), ["2 Method"]);
  // In a paper that uses this type for nothing else, they are headings.
  assert.deepEqual(await write(0), ["2 Method", "No pages"]);
  // And so they are when other headings stand in front of their paragraph, too.
  assert.deepEqual(await write(8, "Reading time:"), [
    "2 Method",
    "No pages",
    "Reading time",
  ]);
});

test("Addresses that a publisher has divided after every fifth sign are whole again", async () => {
  const book = typeset();
  filler(book, 1);
  book.page("A Journal of Reading");
  book.column(0);
  book.heading("References");
  for (const lines of [
    [
      "Example, A. (2021). How long do people look for the",
      "line that they were reading? Journal of Reading, 16(10),",
      "e0257. https:// doi. org/ 10. 1371/ journ al. pone. 02577 28",
    ],
    [
      "Sample, B. (2020). Two columns or one? Current Paper.",
      "https:// doi. org/ 10. 1007/ s12144-020- 00817-x Advance",
      "online publication.",
    ],
    [
      "Trial, D. (2022). Scrolls. Retrieved from https:// www.",
      "vox. com/ the-goods/ 21547 961/ dooms croll ing-meani ng-",
      "defin ition. Accessed 15 June 2022.",
    ],
    [
      "Verse, E. (2020). A history. History of Books, 4. https://",
      "www. wired. com/ story/ stop-dooms croll ing/. Accessed",
      "25 Mar 2022.",
    ],
    [
      "Wall, F. (2019). Walls. https://about. fb.com/news/2025/",
      "more-speech/. Accessed today.",
    ],
  ])
    lines.forEach((line, k) => {
      book.put(line, k ? 60 : 50, book.y, {
        size: 9,
        width: k === lines.length - 1 ? undefined : k ? 240 : 250,
      });
      book.space(10.8);
    });
  const { units, says } = await open(filler(book, 1));
  assert.deepEqual(
    units
      .filter((u) => u.rows?.[0]?.ref)
      .slice(0, 5)
      .map((u) =>
        u.rows
          .map(says)
          .join(" / ")
          .replace(/.*?(?=http)/, ""),
      ),
    [
      "https://doi.org/10.1371/journal.pone.0257728",
      "https://doi.org/10.1007/s12144-020-00817-x Advance online publication.",
      "https://www.vox.com/the-goods/21547961/doomscrolling-meaning-definition. Accessed 15 June 2022.",
      "https://www.wired.com/story/stop-doomscrolling/. Accessed 25 Mar 2022.",
      "https://about.fb.com/news/2025/more-speech/. Accessed today.",
    ],
  );
});

test("A heading of two lines is whole, also when they divide a word", async () => {
  for (const numbers of [
    ["3.1 ", "3.2 "],
    ["", ""],
  ]) {
    const book = typeset();
    filler(book, 1);
    book.page("A Journal of Reading");
    book.column(0);
    book.heading("3 Results");
    some(book);
    for (const [n, [first, second]] of [
      ["Reading Long Papers With Page-", "Free Tools"],
      ["How Students Remember Infor-", "mation"],
    ].entries()) {
      book.space(10);
      book.put(numbers[n] + first, 50, book.y, {
        size: 11,
        font: "bold",
        width: 235,
      });
      book.space(13);
      book.put(second, 50, book.y, { size: 11, font: "bold" });
      book.space(17);
      some(book);
    }
    const { doc } = await open(filler(book, 1));
    assert.deepEqual(
      doc.sections.map((h) => [h.depth, h.title]),
      [
        [0, "3 Results"],
        [1, numbers[0] + "Reading Long Papers With Page-Free Tools"],
        [1, numbers[1] + "How Students Remember Information"],
      ],
    );
  }
});

test("A paragraph in a type of its own is no heading when its first line divides a word", async () => {
  const book = typeset();
  filler(book, 1);
  book.page("A Journal of Reading");
  book.column(0);
  book.heading("3 Results");
  some(book);
  book.space(10);
  for (const [line, width] of [
    ["This text looks at the habit of dopamine-", 200],
    ["scrolling and what it means for the health of", 235],
    ["all who read, and mostly for their attention and", 250],
    ["their sleep. Nobody has asked for this before.", 230],
  ]) {
    book.put(line, 50, book.y, { size: 11, font: "italic", width });
    book.space(13);
  }
  some(book);
  const { doc } = await open(filler(book, 1));
  assert.deepEqual(
    doc.sections.map((h) => h.title),
    ["3 Results"],
  );
});

test("A table of contents goes to the end, with dots and without", async () => {
  const entries = [
    ["1 Introduction", 3, true],
    ["2 Method", 5, true],
    ["2.1 Readers", 5],
    ["2.2 Papers and Screens", 6],
    ["3 Results", 7, true],
    ["3.1 Reading Time", 7],
    ["3.2 What They Remembered", 8],
    ["4 Discussion", 9, true],
    ["References", 11, true],
  ];
  for (const dots of [true, false])
    for (const where of ["page", "title", "abstract"]) {
      const book = typeset(),
        inside = where === "abstract";
      book.page();
      book.put("Reading Without Pages", 200, 720, {
        size: 18,
        font: "title",
        width: 200,
      });
      book.put("Ada Example", 270, 690, { size: 11, width: 62 });
      book.column(0, 660);
      if (inside) {
        book.heading("Abstract");
        some(book);
      }
      if (where === "page") {
        some(book);
        book.page();
        book.column(0);
      }
      book.heading("Contents");
      for (const [name, number, chapter] of entries) {
        const x = chapter ? 50 : 62,
          end = x + name.length * 5,
          type = { font: chapter ? "bold" : "body" };
        row(book, [
          [name, x, end - x, type],
          ...(dots ? [[". ".repeat(22).trim(), end + 8, 522 - end]] : []),
          [String(number), 540, 6, type],
        ]);
        book.space(13);
      }
      // The first chapter can begin on the same page.
      if (inside) {
        book.heading("1 Introduction");
        some(book);
        some(book);
      }
      filler(book, 1);
      book.page();
      book.column(0);
      for (const name of [...(inside ? [] : ["1 Introduction"]), "2 Method"]) {
        book.heading(name);
        some(book);
      }
      const { doc, flow, says } = await open(filler(book)),
        i = where === "page" ? 1 : 0;
      assert.deepEqual(
        doc.sections.map((h) => h.title),
        [...(inside ? ["Abstract"] : []), "1 Introduction", "2 Method"],
      );
      const { publication } = doc.layouts[i];
      assert.equal(publication.length, entries.length + 1);
      assert.deepEqual(
        publication.map((p) =>
          says({ i, ...p })
            .trim()
            .replace(/[\s.]+(?=\d+$)/, " "),
        ),
        ["Contents", ...entries.map(([name, number]) => name + " " + number)],
      );
      assert.ok(flow.blocks.size);
    }
});

test("The same words above some tables are no running head", async () => {
  const book = typeset(),
    small = { size: 8 };
  filler(book, 8);
  for (let k = 0; k < 3; k++) {
    book.page();
    row(
      book,
      [
        ["Readers", 60, 40, small],
        ["Pages", 160, 30, small],
        ["Minutes", 240, 40, small],
      ],
      745,
    );
    for (let n = 0; n < 4; n++)
      row(
        book,
        [
          ["Group " + n, 60, 40, small],
          [String(10 + n), 160, 12, small],
          [String(30 + n * (7 - 3 * k)), 240, 12, small],
        ],
        733 - n * 10,
      );
    book.put("Table " + (k + 1) + ": How long the groups have read.", 50, 680, {
      size: 9,
    });
    book.column(0, 650);
    some(book);
    some(book);
    filler(book, 2);
  }
  const { doc } = await open(book);
  for (const i of [8, 11, 14]) {
    assert.match(kinds(doc, i, "label")[0], /^Readers Pages Minutes Group 0/);
    assert.deepEqual(kinds(doc, i, "running"), [String(i + 1)]);
  }
  // On the other pages the name of the journal is one.
  assert.deepEqual(kinds(doc, 9, "running"), ["A Journal of Reading", "10"]);
});

test("An algorithm has all of its steps, and the text goes on behind it", async () => {
  for (const title of [
    "Alg. 5.5.1: Finding the line that a reader has lost",
    "Algorithm 2 Finding the line that a reader has lost",
  ]) {
    const book = typeset();
    filler(book, 1);
    book.page("A Journal of Reading");
    book.column(0);
    some(book);
    book.space(12);
    book.put(title, 50, book.y, { font: "bold", width: 240 });
    book.space(12);
    const steps = [
      ["Input: a paper p and the place of the eyes", 60],
      ["for each line of p do", 60],
      ["if the eyes are near the line then", 74],
      ["mark the line", 88],
      ["end if", 74],
      ["end for", 60],
      ["return the marked lines", 60],
    ];
    for (const [step, x] of steps) {
      book.put(step, x, book.y);
      book.space(12);
    }
    book.space(8);
    some(book);
    const { doc } = await open(filler(book));
    assert.deepEqual(kinds(doc, 1, "caption"), [title]);
    assert.deepEqual(kinds(doc, 1, "label"), [
      steps.map(([step]) => step).join(" "),
    ]);
    assert.equal(kinds(doc, 1, "text").length, 2);
    assert.equal(doc.sections.length, 0);
  }
});

test("Numbered items stay text when they have formulas with small signs", async () => {
  const book = typeset(),
    small = { size: 6 },
    math = { font: "math" };
  filler(book, 1);
  book.page("A Journal of Reading");
  book.column(0);
  some(book);
  book.space(4);
  for (const [n, words] of [
    ["(1)", "The share"],
    ["(2)", "The mean"],
    ["(3)", "The rest"],
  ]) {
    row(book, [
      [n, 60, 14],
      [words + " of all words w", 80, 95],
      ["i", 176, 3, small],
      ["that were read in the time", 182, 118],
    ]);
    book.space(12);
    row(book, [
      ["t", 80, 4, math],
      ["i", 84, 3, small],
      ["= w", 90, 20, math],
      ["i", 110, 3, small],
      ["/ n by a student", 116, 80],
    ]);
    book.space(13);
  }
  book.space(4);
  some(book);
  const { doc, flow, units } = await open(filler(book));
  assert.deepEqual(kinds(doc, 1, "label"), []);
  assert.deepEqual(
    units
      .map((u) => flow.blocks.get(u.key)?.source.slice(0, 12))
      .filter((t) => /^\(\d\)/.test(t)),
    ["(1) The shar", "(2) The mean", "(3) The rest"],
  );
});

// Lines of Chinese, where every sign is as wide as it is high.
const lines = (
  book,
  text,
  { size = 12, indent = 24, x = 85, most = 35, step = 27, font } = {},
) => {
  for (let rest = text, first = true; rest; first = false) {
    const n = most - (first ? indent / size : 0),
      line = rest.slice(0, n);
    rest = rest.slice(n);
    book.put(line, x + (first ? indent : 0), book.y, {
      size,
      font,
      width: line.length * size,
    });
    book.space(step);
  }
};
const chinese =
  "近年來學生在螢幕上閱讀論文的時間越來越長，但是多數的閱讀工具仍然保留紙本的分頁，讀者常常在換頁時失去原來的位置。本研究想知道，如果把分頁拿掉，學生是否能夠記得更多內容，並且用比較少的時間找到需要的句子。";

test("A thesis in Chinese has its chapters in four levels, and its cover at the end", async () => {
  const book = typeset(),
    middle = (text, y, size, font = "kai") => {
      const width =
        text.length * size * (/\p{Script=Han}/u.test(text) ? 1 : 0.5);
      book.put(text, 300 - width / 2, y, { size, font, width });
    },
    chapter = (name) => {
      book.page();
      book.column(0, 700);
      middle(name, book.y, 18, "bold");
      book.space(45);
    },
    heading = (name, size = 14, x = 85) => {
      book.space(8);
      book.put(name, x, book.y, {
        size,
        font: "bold",
        width: name.length * size,
      });
      book.space(32);
    },
    say = (times = 1) => {
      while (times--) lines(book, chinese);
    };
  book.page();
  middle("國立範例大學資訊學系", 720, 18);
  middle("碩士論文", 690, 18);
  middle("沒有分頁的閱讀：學生如何在螢幕上讀長篇論文", 600, 20);
  middle("Reading Without Pages: How Students Read Long Papers", 560, 14);
  middle("研究生：王小明", 420, 16);
  middle("指導教授：陳大華 博士", 390, 16);
  middle("中華民國一一四年六月", 200, 16);
  // The lines of the abstract are further apart than all others.
  chapter("摘要");
  lines(book, chinese, { step: 36 });
  lines(book, chinese.slice(0, 70), { step: 36 });
  const keywords = "關鍵詞：螢幕閱讀、分頁、記憶、學術論文";
  book.put(keywords, 85, book.y, { size: 12, width: keywords.length * 12 });
  chapter("目錄");
  const contents = [
    ["摘要", "i", 85],
    ["第一章 緒論", "1", 85],
    ["第一節 研究背景", "1", 109],
    ["第二節 研究目的", "2", 109],
    ["第二章 文獻探討", "3", 85],
    ["參考文獻", "9", 85],
  ];
  for (const [name, number, x] of contents) {
    book.put(name + " " + "…".repeat(12) + " " + number, x, book.y, {
      size: 12,
      width: 505 - x,
    });
    book.space(27);
  }
  chapter("第一章 緒論");
  say();
  heading("第一節 研究背景");
  say(2);
  heading("一、螢幕上的閱讀", 12);
  say();
  book.page();
  book.column(0, 700);
  say();
  heading("（一）換頁的問題", 12, 109);
  say();
  heading("第二節 研究目的");
  say(2);
  chapter("第二章 文獻探討");
  say(3);
  chapter("參考文獻");
  const works = [
    "王大明（2019）。讀者如何尋找剛才讀到的那一行。閱讀研究，12（3），45–67。",
    "陳小華（2021）。兩欄還是一欄？學術論文版面的比較研究。臺北市：範例出版社。",
    "Example, A. (2020). How long do people look for the line that they were reading? Journal of Reading, 12(3), 45–67.",
  ];
  for (const work of works) {
    const han = /\p{Script=Han}/u.test(work),
      cut = han ? 35 : work.lastIndexOf(" ", 70) + 1;
    [work.slice(0, cut), work.slice(cut)].forEach((line, k) => {
      book.put(line, k ? 109 : 85, book.y, {
        size: 12,
        width: line.length * (han ? 12 : 6),
      });
      book.space(22);
    });
  }
  const { doc, flow, units, says } = await open(book);
  assert.equal(doc.title, "沒有分頁的閱讀：學生如何在螢幕上讀長篇論文");
  assert.deepEqual(
    doc.sections.map((h) => [h.depth, h.title]),
    [
      [0, "摘要"],
      [0, "第一章 緒論"],
      [1, "第一節 研究背景"],
      [2, "一、螢幕上的閱讀"],
      [3, "（一）換頁的問題"],
      [1, "第二節 研究目的"],
      [0, "第二章 文獻探討"],
      [0, "參考文獻"],
    ],
  );
  // Every paragraph is whole, and has no space where a line ended.
  const paragraphs = units
    .filter((u) => u.kind === "paragraph")
    .map((u) => u.rows.map(says).join(" / "));
  assert.equal(paragraphs.filter((t) => t === chinese).length, 12);
  assert.ok(paragraphs.includes(keywords));
  assert.deepEqual(
    units
      .filter((u) => u.rows?.[0]?.ref)
      .map((u) => u.rows.map(says).join(" / ")),
    works,
  );
  const last = doc.layouts[0].publication.map((p) => says({ i: 0, ...p }));
  assert.ok(last.some((t) => t.includes("國立範例大學資訊學系")));
  assert.ok(last.some((t) => t.includes("指導教授：陳大華 博士")));
  assert.equal(doc.layouts[2].publication.length, contents.length + 1);
  assert.ok(flow.blocks.size);
});

test("A Chinese journal in two columns: headings, figures and notices", async () => {
  const text =
      "近年来学生在屏幕上阅读论文的时间越来越长，但是多数的阅读工具仍然保留纸本的分页，读者常常在换页时失去原来的位置。本文想知道，如果把分页拿掉，学生是否能够记得更多内容，并且用比较少的时间找到需要的句子。",
    book = typeset(),
    { put, left, right } = book;
  let x = left;
  const column = (n, top) => {
      x = n ? right : left;
      book.column(n, top);
    },
    say = (times) => {
      while (times--)
        lines(book, text, { size: 10, indent: 20, x, most: 25, step: 15 });
    },
    heading = (name, size = 12) => {
      book.space(6);
      put(name, x, book.y, {
        size,
        font: "bold",
        width: name.replace(/\s/g, "").length * size * 0.8,
      });
      book.space(18);
    },
    small = (words, at, y, width, size = 9) =>
      put(words, at, y, { size, width }),
    // Pages on the left and on the right have other heads.
    page = (n) => {
      book.page();
      book.pages.at(-1).length = 0;
      if (n % 2) {
        small("第 3 期", 50, 760, 40);
        small("王小明，等：没有分页的阅读", 230, 760, 130);
        small(String(n), 540, 760, 6);
      } else {
        small(String(n), 50, 760, 6);
        small("阅 读 研 究", 270, 760, 60);
        small("第 12 卷", 510, 760, 40);
      }
    };
  book.page();
  small("第 12 卷 第 3 期", 50, 760, 80);
  small("阅 读 研 究", 270, 760, 60);
  small("Vol. 12 No. 3", 480, 760, 60);
  put("没有分页的阅读：学生如何在屏幕上读长篇论文", 90, 715, {
    size: 20,
    font: "title",
    width: 420,
  });
  put("王小明1，陈大华2", 250, 685, { size: 12, width: 100 });
  small("（1. 范例大学 计算机学院，北京 100000）", 200, 668, 200);
  const abstract = "摘 要：" + text;
  let y = 645;
  for (let k = 0; k < abstract.length; k += 54, y -= 13.5)
    small(
      abstract.slice(k, k + 54),
      60,
      y,
      abstract.slice(k, k + 54).length * 9,
    );
  small("关键词：屏幕阅读；分页；记忆；学术论文", 60, y, 190);
  small("中图分类号：G252 文献标志码：A", 60, y - 13.5, 160);
  column(0, 560);
  heading("0 引 言");
  say(3);
  small("收稿日期：2025-01-10；修回日期：2025-02-20", 50, 90, 180, 8);
  small("基金项目：国家自然科学基金资助项目（00000000）", 50, 78, 200, 8);
  small("作者简介：王小明（1995—），男，博士研究生。", 50, 66, 190, 8);
  column(1, 560);
  say(1);
  heading("1 研究方法");
  say(1);
  heading("1 . 1 研究对象", 10.5);
  say(2);
  page(2);
  for (const n of [0, 1]) {
    column(n);
    say(5);
  }
  page(3);
  for (const [words, at, height, width] of [
    ["记得的内容", 60, 720, 40],
    ["分页", 110, 640, 16],
    ["无分页", 200, 640, 24],
  ])
    put(words, at, height, { size: 8, font: "drawing", width });
  small("图 1 两组学生记得的内容", 110, 620, 110);
  small("Fig. 1 What the two groups remembered", 95, 608, 160);
  column(0, 580);
  say(2);
  heading("1 . 2 实验步骤", 10.5);
  say(2);
  column(1);
  say(5);
  page(4);
  column(0);
  heading("2 结 论");
  say(4);
  column(1);
  heading("参考文献：");
  const works = [
    "[1] 李某某，张某某．读者如何寻找刚才读到的那一行[J]．阅读研究，2019，12（3）：45⁃67．",
    "[2] 赵某某．两栏还是一栏？学术论文版面的比较研究[M]．北京：范例出版社，2021．",
  ];
  for (const work of works) {
    const rest = work.slice(29);
    small(work.slice(0, 29), right, book.y, 250);
    book.space(13);
    small(rest, right + 20, book.y, rest.length * 8);
    book.space(13);
  }
  const { doc, units, says } = await open(book);
  assert.deepEqual(
    doc.sections.map((h) => [h.depth, h.title]),
    [
      [0, "摘要"],
      [0, "0 引言"],
      [0, "1 研究方法"],
      [1, "1 . 1 研究对象"],
      [1, "1 . 2 实验步骤"],
      [0, "2 结论"],
      [0, "参考文献"],
    ],
  );
  // The title of the figure is there in both languages.
  assert.deepEqual(kinds(doc, 2, "caption"), [
    "图 1 两组学生记得的内容",
    "Fig. 1 What the two groups remembered",
  ]);
  assert.deepEqual(kinds(doc, 2, "running"), [
    "第 3 期",
    "王小明，等：没有分页的阅读",
    "3",
  ]);
  const last = doc.layouts[0].publication.map((p) => says({ i: 0, ...p }));
  for (const words of ["中图分类号", "收稿日期", "基金项目", "作者简介"])
    assert.ok(
      last.some((t) => t.includes(words)),
      words,
    );
  const paragraphs = units
    .filter((u) => u.kind === "paragraph")
    .map((u) => u.rows.map(says).join(" / "));
  assert.equal(paragraphs.filter((t) => t === text).length, 31);
  assert.deepEqual(
    paragraphs.filter((t) => t !== text).map((t) => t.replace(/\s(?=．)/g, "")),
    ["关键词：屏幕阅读；分页；记忆；学术论文", ...works],
  );
});
