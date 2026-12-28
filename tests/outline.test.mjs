import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
const P = Function(
  readFileSync("public/outline.js", "utf8") + "\nreturn PaperOutline",
)();
test("Multiple levels and inline labels retain original offsets on the same page", () => {
  const raw =
    "A paper about stories\nAbstract—We investigate one task.\n1 INTRODUCTION\nReading is a test.\n2 Methods\n2.1 Participants\nWe recruited 24 participants.\n2.2.1 Testing the prompts\nFigure 1. Participation\nResults show agreement.\n3 Discussion\nReferences\nA. Reader, A paper. (2003).";
  const p = P.plain(raw);
  const found = P.detect([p]);
  assert.deepEqual(
    found.map((r) => r.title),
    [
      "Abstract",
      "1 INTRODUCTION",
      "2 Methods",
      "2.1 Participants",
      "2.2.1 Testing the prompts",
      "3 Discussion",
      "References",
    ],
  );
  assert.deepEqual(
    found.map((r) => r.depth),
    [0, 0, 0, 1, 2, 0, 0],
  );
  for (const r of found) assert.equal(p.text.slice(r.s, r.e), r.title);
});
test("OCR and Chinese paper sections preserve the location of other pages", () => {
  const rows = P.ocr(
    [{ i: 0, title: "Introduction", s: 0, e: 12, depth: 0 }],
    1,
    "摘 要\n這是一個範例。\n第一章 緒論\n二、研究方法\n資料分析\n結果與討論\n參考文獻",
  );
  assert.deepEqual(
    rows.map((x) => x.title),
    [
      "Introduction",
      "摘 要",
      "第一章 緒論",
      "二、研究方法",
      "資料分析",
      "結果與討論",
      "參考文獻",
    ],
  );
  assert.equal(rows.at(-1).i, 1);
});
test("Repeated page headers are ignored, while typographic headings and line-break hyphens are preserved", () => {
  const items = (title) =>
    [
      "UX JOURNAL",
      title,
      "A sentence about atten-",
      "tion in a study of reading with reminders.",
      "This sentence continues the paragraph with more details.",
    ].map((str, i) => ({
      str,
      hasEOL: true,
      transform: [1, 0, 0, 1, 10, i ? 700 - i * 22 : 785],
      height: i === 1 ? 14 : 11,
      fontName: i === 1 ? "head" : "body",
    }));
  const pages = ["Introduction", "A novel interface"].map((t) =>
    P.pageData(items(t), [0, 0, 600, 800]),
  );
  assert.deepEqual(
    P.detect(pages).map((x) => x.title),
    ["Introduction", "A novel interface"],
  );
  assert.ok(pages[0].text.includes("attention"));
});
test("Named PDF destinations augment detected labels without duplicating them or inventing headings", async () => {
  const pages = [
    P.plain("The title\nAbstract: A short text."),
    P.plain("A few sentences but no heading here."),
  ];
  const reader = {
    async getOutline() {
      return [
        {
          title: "Abstract",
          dest: [0],
          items: [{ title: "Tests", dest: "anchor" }],
        },
        { title: "External", url: "https://example.invalid" },
        { title: "Wrong page", dest: [777] },
      ];
    },
    async getDestination() {
      return [{ num: 3 }, { name: "Fit" }];
    },
    async getPageIndex() {
      return 1;
    },
  };
  const rows = await P.index(reader, pages);
  assert.deepEqual(
    rows.map((r) => [r.title, r.i, r.depth]),
    [
      ["Abstract", 0, 0],
      ["Tests", 1, 1],
    ],
  );
  assert.deepEqual(P.detect([pages[1]]), []);
});
