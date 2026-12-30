// A small paper, set in two columns like those of a conference: running heads,
// the publisher's words, a figure, a formula, a footnote and a paragraph over
// two pages. Only the places of the lines are known, as in the text of a PDF.
import { readFileSync } from "node:fs";
import "./language.mjs";

const src = (name) => readFileSync("public/" + name + ".js", "utf8");
export const tools = (more = []) =>
  Function(
    ["outline", "page-parts", "flow", "annotations", "records", ...more]
      .map(src)
      .join("\n") +
      "\nreturn { PaperOutline, PageParts, ReadingFlow, Annotations, Records" +
      (more.includes("evidence") ? ", Evidence" : "") +
      " };",
  )();

const wide = 250,
  letter = 0.5;
// The lines that a text takes in a column. "|" is where a word is divided.
export function wrap(text, size = 10, width = wide) {
  const most = Math.floor(width / (size * letter)),
    lines = [""];
  for (const word of text.split(" ")) {
    const now = lines.at(-1),
      plain = word.replace("|", "");
    if (!now) lines[lines.length - 1] = plain;
    else if (now.length + 1 + plain.length <= most)
      lines[lines.length - 1] += " " + plain;
    else if (word.includes("|") && now.length + 2 + word.indexOf("|") <= most) {
      const [a, b] = word.split("|");
      lines[lines.length - 1] += " " + a + (a.endsWith("-") ? "" : "-");
      lines.push(b);
    } else lines.push(plain);
  }
  return lines;
}

export function typeset() {
  const pages = [],
    marks = [],
    left = 50,
    right = 312,
    step = 12;
  let items, x, y;
  // A raised sign behind a line belongs to it: the line is then still "open".
  const put = (
    str,
    at,
    height,
    { size = 10, font = "body", width, open = false } = {},
  ) =>
    items.push({
      str,
      dir: "ltr",
      width: width ?? str.length * size * letter,
      height: size,
      transform: [size, 0, 0, size, at, height],
      fontName: font,
      hasEOL: !open,
    });
  const book = {
    pages,
    put,
    get y() {
      return y;
    },
    page(head) {
      items = [];
      pages.push(items);
      if (head) put(head, left, 760, { size: 8 });
      put(String(pages.length), 303, 30, { size: 8 });
      return book.column(0);
    },
    column(n, top = 730) {
      x = n ? right : left;
      y = top;
      return book;
    },
    space(n) {
      y -= n;
      return book;
    },
    // The lines of a paragraph fill the column, except for the last one.
    text(text, { indent = 0, size = 10, open = false, sign, font } = {}) {
      const lines = wrap(text, size);
      lines.forEach((line, n) => {
        const last = n === lines.length - 1,
          inset = n ? 0 : indent;
        put(line, x + inset, y, {
          size,
          font,
          width: last && !open && !sign ? undefined : wide - inset,
          open: last && !!sign,
        });
        if (last && sign) put(sign, x + wide + 1, y + 4, { size: 6.5 });
        y -= size * 1.2;
      });
      return book;
    },
    // A bookmark of the file. It leads to a height on this page, or to a frame.
    bookmark(title, height, frame) {
      const page = pages.length - 1;
      marks.push({
        title,
        dest: frame
          ? [page, { name: "FitR" }, ...frame]
          : [page, { name: "XYZ" }, 0, height, null],
        items: [],
      });
      return book;
    },
    heading(text, size = 12) {
      y -= 10;
      put(text, x, y, { size, font: "bold" });
      y -= size + 6;
      return book;
    },
    reader: () => ({
      numPages: pages.length,
      getPage: async (n) => ({
        view: [0, 0, 612, 792],
        rotate: 0,
        getTextContent: async () => ({ items: pages[n - 1] }),
      }),
      getOutline: async () => (marks.length ? marks : null),
    }),
    left,
    right,
    step,
  };
  return book;
}

// What the website makes of a paper, and helpers for writing one.
export const { PaperOutline, PageParts, ReadingFlow, Records } = tools();
export const open = async (book) => {
  const got = await PaperOutline.read(book.reader(), null),
    doc = { id: 1, title: "", notes: [], marks: [], saved: [], pos: 0, ...got },
    flow = ReadingFlow.build(doc);
  return {
    doc,
    flow,
    units: ReadingFlow.article(flow),
    says: (r) => ReadingFlow.words(doc, r),
  };
};
export const kinds = (doc, i, k) =>
  doc.layouts[i].pieces
    .filter((p) => p.k === k)
    .map((p) => doc.parts[i][1].slice(p.s, p.e).trim());
const plain =
  "Every line of this page is filled with words that say nothing at all, so that the program knows how wide the columns of the paper are and how far its lines stand apart from each other.";
// A paper whose other pages only tell which type and columns the text has.
export const filler = (book, n = 2) => {
  for (let k = 0; k < n; k++) {
    book.page("A Journal of Reading");
    for (const c of [0, 1]) {
      book.column(c);
      for (let m = 0; m < 5; m++) book.text(plain, { indent: m ? 10 : 0 });
    }
  }
  return book;
};
// Another paragraph that says nothing.
export const some = (book, more) =>
  book.text(
    "Every line of this page is filled with information that says nothing at all, so that the program knows how wide the columns of the paper are. Nobody needs page-free tools for this.",
    more,
  );
// Lines below each other at any place of the page.
export const block = (book, x, y, lines, { size = 10, step, width, font }) =>
  lines.forEach((line, k) =>
    book.put(line, x, y - k * (step || size * 1.2), {
      size,
      font,
      width: width && k < lines.length - 1 ? width : line.length * size * 0.45,
    }),
  );
// Pieces that stand side by side: their words, places and widths.
export const row = (book, pieces, y = book.y) =>
  pieces.forEach(([str, x, width, more], n) =>
    book.put(str, x, y, { width, open: n < pieces.length - 1, ...more }),
  );

// Paragraphs that all begin with another sentence.
const sentences = [
  "People read research papers on screens every day, but most screens still show them as pages that were made for paper.",
  "Readers scroll up and down between two narrow columns, lose the line they were reading, and need a long time to find it again.",
  "Earlier work describes how much effort this takes and why many readers print their papers instead.",
  "Reading is the largest part of the work that students do for their first long-term research project, and few tools have been made for it.",
  "The students who read the text without pages remembered more of the methods, and they looked back less often.",
  "The difference was largest for the papers with many figures, where the pages divide the sentences most often.",
  "Nobody asked for the pages back when the study was over, and several students wanted to keep the tool for their own project.",
  "Some of them wrote more notes beside the text, although nobody had told them that notes were a part of the study.",
  "A few students missed the feeling of how much was left to read, which a pile of paper gives without any effort.",
  "Teachers who saw the results said that they would like to try the same thing with younger readers.",
];
const say = (from, count = 3) =>
  Array.from(
    { length: count },
    (_, n) => sentences[(from + n) % sentences.length],
  ).join(" ");

export const crossing =
  "Forty students took part in the study. Each of them read two papers of the same length on the same screen, one as pages and one as a text that runs on. The order was chosen by chance, and nobody had read either of the papers before. After each paper the students wrote down what they remembered and marked how hard the reading had been, on a scale that has been used in many self-|controlled studies of the work that needs infor|mation for several months and in one large long-|term project.";

export function paper() {
  const book = typeset(),
    { put, left, right } = book;
  // ---- Page 1
  book.page();
  put("Reading Without Pages: How Students Work", 120, 720, {
    size: 18,
    font: "title",
    width: 372,
  });
  put("With Long Research Papers", 190, 698, {
    size: 18,
    font: "title",
    width: 232,
  });
  put("Ada Example", 150, 665, { size: 11, width: 62 });
  put("Example University", 140, 650, { size: 10, width: 90 });
  put("ada@example.org", 145, 637, { size: 10, width: 78 });
  put("Ben Sample", 390, 665, { size: 11, width: 58 });
  put("Sample College", 385, 650, { size: 10, width: 70 });
  put("ben@example.org", 382, 637, { size: 10, width: 78 });
  book.column(0, 600);
  book.heading("Abstract");
  book.text(say(0));
  book.heading("1 Introduction");
  book.text(say(3, 2));
  // A raised number leads to the footnote in the next column.
  book.text(
    "The idea is older than the screen. Scrolls were read in this way for a long time",
    { sign: "1", indent: 10 },
  );
  book.text("before books had pages, and nobody missed the numbers.");
  // The publisher's words at the foot of the first column.
  book.column(0, 130);
  book.text(
    "Permission to make digital or hard copies of all or part of this work for personal or classroom use is granted without fee. Copyright 2025 held by the authors. https://doi.org/10.1145/1234567",
    { size: 7 },
  );
  book.column(1, 600);
  book.text(say(1), { indent: 10 });
  book.text(say(5), { indent: 10 });
  book.text(say(8), { indent: 10 });
  book.heading("2 Method");
  book.heading("2.1 Participants", 11);
  const lines = wrap(crossing),
    half = (from, to) =>
      lines.slice(from, to).forEach((line, n, all) => {
        put(line, from ? left : right, book.y, {
          width: from && n === all.length - 1 ? undefined : wide,
        });
        book.space(12);
      });
  half(0, 5);
  book.column(1, 96);
  put("1", right, book.y + 3, { size: 5.5, open: true });
  put("Some scrolls had columns, a kind of page. See", right + 4, book.y, {
    size: 8,
    width: wide - 5,
  });
  put("https://example.org/scrolls/ about them.", right, book.y - 9.6, {
    size: 8,
    width: 160,
  });
  // ---- Page 2: a figure stands in the middle of the paragraph.
  book.page("Reading Without Pages");
  for (const [str, x, y, width] of [
    ["Remembered", 70, 700, 40],
    ["0.5", 55, 660, 10],
    ["Pages", 110, 620, 20],
    ["No pages", 200, 620, 30],
  ])
    put(str, x, y, { size: 7, font: "drawing", width });
  put("Figure 1: What the students remembered, with and", left, 595, {
    size: 9,
    width: wide,
  });
  put("without pages. Higher is better.", left, 584, { size: 9, width: 140 });
  book.column(0, 550);
  half(5);
  book.heading("2.2 Measures", 11);
  book.text(
    "The share of remembered statements is the number of right ones divided by all that were written down, so that",
    { open: true },
  );
  book.space(10);
  put("s = r / ( r + w ) ,", left + 70, book.y, { font: "math", width: 80 });
  put("(1)", left + 236, book.y, { width: 14 });
  book.space(24);
  book.text(
    "where r is the number of right statements and w is the number of wrong ones. A paper that nobody remembers has a share of zero.",
  );
  book.text(say(7), { indent: 10 });
  book.column(1);
  book.text(say(9), { indent: 10 });
  book.heading("3 Results");
  book.text(say(4));
  book.text(say(6), { indent: 10 });
  book.text(say(2), { indent: 10 });
  // ---- Page 3
  book.page("Reading Without Pages");
  book.heading("4 Discussion");
  book.text(say(5, 4));
  book.text(say(0, 4), { indent: 10 });
  book.column(1);
  book.heading("References");
  for (const line of [
    "[1] Ada Example and Ben Sample. 2019. How long do people look for the line that they were reading? Journal of Reading 12, 3 (2019), 45–67.",
    "[2] Carl Test. 2021. Two columns or one? In Proceedings of the Conference on Paper. 1–10.",
    "[3] Dora Trial. 2023. A short history of the scroll. History of Books 4, 1 (2023), 5–29.",
  ])
    wrap(line, 9, wide - 14).forEach((t, k, all) => {
      put(t, right + (k ? 14 : 0), book.y, {
        size: 9,
        width: k === all.length - 1 ? undefined : wide - (k ? 14 : 0),
      });
      book.space(10.8);
    });
  return book;
}
