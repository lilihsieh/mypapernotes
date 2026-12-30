import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { memory } from "./database.mjs";
import { reader, samplePaper } from "./reading.mjs";
import { paper as typesetPaper, tools } from "./typeset.mjs";
const src = (name) => readFileSync("public/" + name + ".js", "utf8");
const Records = Function(src("records") + "\nreturn Records")();
const between = (script, start, end) => {
  const from = script.indexOf(start),
    to = script.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return script.slice(from, to);
};
const text = "First passage with some words. The first passage again.",
  other = "Second page.";
const paper = (more = {}) => ({
  id: 5,
  title: "Paper",
  parts: [
    ["Page 1", text, ""],
    ["Page 2", other, ""],
  ],
  notes: [],
  marks: [],
  saved: [],
  pos: 0,
  ...more,
});
const cleaned = (more) => {
  const record = paper(more),
    count = Records.clean(record);
  return { ...record, count };
};
const place = { i: 0, layer: 1, s: 0, e: 5, t: "First" };
// What a damaged or prepared backup could have in the place of a number.
const evil = "0);alert(1);//";
const wrongPages = [-1, 2, 12, 1.5, null, "0", evil, {}, [0], NaN];

test("A paper that was written on this website fits without any change", async () => {
  const idb = memory();
  const a = await reader(idb, samplePaper()),
    words = [{ i: 0, layer: 1, s: 0, e: 5, t: "First" }];
  a.type("memo", "一則筆記");
  await a.book.finish();
  a.select(words);
  a.highlight(0);
  a.turn(1);
  a.bookmark();
  await a.save();
  const stored = await a.stored(),
    before = structuredClone({ ...stored, file: null });
  assert.ok(stored.notes.length && stored.marks.length && stored.saved.length);
  assert.equal(Records.clean(stored), 0);
  assert.deepEqual({ ...stored, file: null }, before);
});
test("Papers from the first versions, with few details, still fit", () => {
  const { count, ...record } = cleaned({
    pos: undefined,
    // Notes had no position at first, and drafts were made for a whole page.
    notes: [{ t: "筆記", i: 1 }],
    marks: [{ t: "First", i: 0 }],
    translationDrafts: { p1: { outputs: ["譯文"] } },
    paragraphTranslations: { b0_0: { text: "譯文", i: 0 } },
    insights: { fields: { 0: { text: "目的" } } },
  });
  assert.equal(count, 0);
  assert.equal(record.pos, 0);
  assert.deepEqual(record.insights.fields[0].refs, []);
  assert.deepEqual(record.insights.chat, []);
  assert.deepEqual(record.translationDrafts.p1.outputs, ["譯文"]);
});
test("Bookmarks only lead to pages of the paper, and the position is on one of them", () => {
  for (const page of wrongPages) {
    const { saved, count } = cleaned({ saved: [1, page, 0, 1] });
    assert.deepEqual(saved, [1, 0]);
    assert.equal(count, 1);
    const { pos } = cleaned({ pos: page });
    assert.ok(pos === 0 || pos === 1, String(page));
  }
  assert.equal(cleaned({ pos: 12 }).pos, 1);
  assert.deepEqual(cleaned({ saved: "none" }).saved, []);
});
test("A note always keeps its text, whatever is wrong with its place", () => {
  for (const i of wrongPages) {
    const { notes, count } = cleaned({
      notes: [
        { t: "想法", i, quote: "First", ranges: [{ ...place, i }] },
        { t: "另一則", i, ranges: [place, { ...place, s: 9, e: 4 }] },
      ],
    });
    assert.deepEqual(
      notes.map((note) => note.t),
      ["想法", "另一則"],
    );
    assert.equal(notes[0].quote, "First");
    assert.deepEqual(notes[0].ranges, []);
    assert.deepEqual(notes[1].ranges, [place]);
    assert.ok(notes.every((note) => note.i === 0 || note.i === 1));
    assert.equal(count, 4);
  }
  const { notes, marks } = cleaned({
    notes: [null, "text", { i: 0 }, { t: 2026, i: 0 }],
    marks: [
      { i: 0, ranges: [place] },
      { t: null, i: 0 },
    ],
  });
  assert.deepEqual(notes, [{ t: "2026", i: 0 }]);
  assert.deepEqual(marks, [{ t: "First", i: 0, ranges: [place] }]);
});
test("A marked place whose words have changed since is kept, so the reader can choose it again", () => {
  const moved = { ...place, t: "Fifth" },
    { notes, count } = cleaned({
      notes: [{ t: "想法", i: 0, ranges: [moved] }],
    });
  assert.equal(count, 0);
  assert.deepEqual(notes[0].ranges, [moved]);
});
test("A source of an AI answer has to be in the paper word for word", () => {
  const good = { i: 0, s: 0, t: "First passage" },
    bad = [
      ...wrongPages.map((i) => ({ ...good, i })),
      { ...good, t: "" },
      { ...good, t: 5 },
      { ...good, t: "Not in the paper" },
      { i: 1, s: 0, t: "First passage" },
      null,
      "First passage",
    ];
  for (const ref of bad) {
    assert.equal(Records.source(paper(), ref), false);
    const { insights, count } = cleaned({
      insights: {
        complete: true,
        fields: { 0: { text: "目的", refs: [good, ref] } },
        chat: [{ q: "問", a: "答", refs: [ref] }],
        relation: { text: "關聯", focus: "眼動", refs: [ref] },
        quotes: [ref, good],
      },
    });
    assert.deepEqual(insights.fields[0], { text: "目的", refs: [good] });
    assert.deepEqual(insights.chat, [{ q: "問", a: "答", refs: [] }]);
    assert.deepEqual(insights.relation.refs, []);
    assert.deepEqual(insights.quotes, [good]);
    assert.equal(count, 4);
  }
});
test("A source with a wrong position is found again on its page", () => {
  for (const s of [3, -4, 1e9, 0.5, null, evil]) {
    const { insights, count } = cleaned({
      insights: { quotes: [{ i: 0, s, t: "The first passage" }] },
    });
    assert.deepEqual(insights.quotes, [
      { i: 0, s: text.indexOf("The first"), t: "The first passage" },
    ]);
    assert.equal(count, 1);
  }
});
test("Damaged translations, formats and answers are left out", () => {
  const record = cleaned({
    formats: [
      { kind: "bold", ranges: [place] },
      { kind: "big", ranges: [place] },
      { kind: "bold", ranges: [] },
    ],
    paragraphTranslations: {
      b0_0: { source: text, text: "譯文", i: 0, history: ["b0_0_old0", 5] },
      b0_0_old0: { source: text, text: "舊譯文", i: 0 },
      ["x');" + evil]: { source: text, text: "譯文", i: 0 },
      b1_0: { source: other },
    },
    translationDrafts: {
      b0_0: { source: text, chunks: ["a", "b"], outputs: ["甲"], i: 0 },
      b1_0: { source: other, chunks: [], outputs: [] },
      selection: { source: other, chunks: ["a"], outputs: ["甲", "乙"] },
      b1_9: "text",
    },
    ocrPages: { 0: true, 9: true, x: true },
    insights: {
      fields: { 0: "text", x: { text: "目的" } },
      chat: [{ q: "問" }],
    },
  });
  assert.deepEqual(record.formats, [{ kind: "bold", ranges: [place] }]);
  assert.deepEqual(Object.keys(record.paragraphTranslations), [
    "b0_0",
    "b0_0_old0",
  ]);
  assert.deepEqual(record.paragraphTranslations.b0_0.history, ["b0_0_old0"]);
  assert.deepEqual(Object.keys(record.translationDrafts), ["b0_0"]);
  assert.deepEqual(record.ocrPages, { 0: true });
  assert.deepEqual(record.insights, { fields: {}, chat: [] });
  assert.equal(record.count, 13);
  assert.equal(cleaned({ insights: "text" }).insights, undefined);
});
test("A paper with a damaged layout is indexed again", () => {
  const fine = {
    layouts: [
      { front: 0, breaks: [6, 31], publication: [{ s: 31, e: 40 }], end: 50 },
      null,
    ],
    sections: [
      { title: "First", i: 0, s: 0, e: 5, y: null, depth: 0 },
      { title: "Second", i: 1, s: -1, e: -1, y: 0.4, depth: 1 },
    ],
    sectionVersion: 4,
  };
  const { count, ...same } = cleaned(structuredClone(fine));
  assert.equal(count, 0);
  assert.deepEqual(same, paper(fine));
  const damage = [
    ({ layouts }) => (layouts[0].breaks[0] = evil),
    ({ layouts }) => (layouts[0].start = evil),
    ({ layouts }) => (layouts[0].end = 9999),
    ({ layouts }) => delete layouts[0].breaks && (layouts[0].front = 9),
    ({ layouts }) => (layouts[0].publication[0].e = null),
    ({ layouts }) => layouts.push({ front: 0, breaks: [] }),
    ({ sections }) => (sections[0].s = evil),
    ({ sections }) => (sections[0].i = 7),
    ({ sections }) => (sections[0].title = null),
    ({ sections }) => (sections[1].depth = evil),
  ];
  for (const change of damage) {
    const broken = structuredClone(fine);
    change(broken);
    const record = cleaned(broken);
    assert.equal(record.count, 1);
    for (const name of ["layouts", "sections", "sectionVersion"])
      assert.equal(name in record, false);
  }
});
test("The pieces of a page fit together, or the paper is indexed again", async () => {
  const { PaperOutline } = tools(),
    fine = await PaperOutline.read(typesetPaper().reader(), null),
    copy = () => ({
      ...paper(),
      ...structuredClone(fine),
      sectionVersion: PaperOutline.version,
    });
  const sound = copy();
  assert.equal(Records.clean(sound), 0);
  assert.deepEqual(sound, copy());
  const text = (l) => l.pieces.find((p) => p.k === "text"),
    figure = (l) => l.figures.find((f) => f.box);
  const damage = {
    "is no list": (a) => (a.pieces = {}),
    "a piece is missing": (a) => a.pieces.splice(3, 1),
    "a piece is there twice": (a) => a.pieces.push({ ...text(a) }),
    "a piece ends early": (a) => text(a).e--,
    "the last one is missing": (a, b, c) => c.pieces.pop(),
    "unknown kind": (a) => (text(a).k = evil),
    "a name of the prototype": (a) => (text(a).k = "constructor"),
    "code as a place": (a) => (text(a).s = evil),
    "half a letter": (a) => (text(a).e += 0.5),
    "a figure that is not there": (a, b) =>
      (b.pieces.find((p) => p.k === "caption").f = 9),
    "code as a figure": (a, b) =>
      (b.pieces.find((p) => p.k === "caption").f = evil),
    "unknown figure": (a, b) => (figure(b).k = evil),
    "code as a size": (a, b) => (figure(b).size[0] = evil),
    "a figure without size": (a, b) => delete figure(b).size,
    "a figure of no width": (a, b) => (figure(b).box[2] = figure(b).box[0]),
    "a figure outside of the page": (a, b) => (figure(b).box[3] = 1.2),
    "half a turn": (a, b) => (b.turn = 0.5),
    "code as a turn": (a, b) => (b.turn = evil),
    "a hyphen behind the page": (a, b) => (b.hyphens[0] = 1e6),
    "code as a hyphen": (a, b) => (b.hyphens[0] = evil),
    "code as a space": (a, b) => (b.glue = [evil]),
    "glue is no list": (a, b) => (b.glue = evil),
    "a sign that ends before it begins": (a) => a.signs[0].splice(0, 2, 9, 8),
    "a sign of a third kind": (a) => (a.signs[0][2] = evil),
    "bold letters nowhere": (a) => (a.strong = [[0, 1e6]]),
    "publication over the text": (a) => (a.publication[0].s = 0),
  };
  for (const [name, change] of Object.entries(damage)) {
    const broken = copy();
    change(...broken.layouts);
    assert.equal(Records.clean(broken), 1, name);
    for (const part of ["layouts", "sections", "sectionVersion"])
      assert.equal(part in broken, false, name);
    // The words themselves are always there.
    assert.deepEqual(broken.parts, fine.parts);
  }
});

// The second line of defence: what is drawn from a paper that was not checked.
const app = src("app"),
  assistant = src("assistant");
const screen = (doc) => {
  const shown = [];
  return {
    shown,
    ...Function(
      "doc",
      "modal",
      [
        src("records"),
        src("outline"),
        src("flow"),
        between(app, "const $ =", "document\n  .querySelectorAll"),
        between(app, "function pageName(", "function jump("),
        between(app, "function ref(", "const fields ="),
        between(app, "// What was marked, in", "function relation()"),
        between(assistant, "function aiSources(", "function aiJump("),
        between(assistant, "function quoteCard(", "function aiConnection("),
        "const icons = {}; return { aiSources, quoteCard, bookmarks, ref, pageName, ReadingFlow }",
      ].join("\n"),
    )(doc, (title, html) => shown.push(html)),
  };
};
test("Values that do not fit never reach the page as code", () => {
  const good = { i: 0, s: 0, t: "First passage" };
  const page = screen(
    paper({
      saved: [evil, 1, 9],
      insights: {
        quotes: [
          { i: 0, s: evil, t: "" },
          { i: evil, s: 0, t: "First" },
          { i: 0, s: evil, t: "First passage" },
          good,
        ],
      },
    }),
  );
  const sources = page.aiSources([
    { i: evil, s: 0, t: "x" },
    { i: 0, s: evil, t: "First passage" },
    { i: 0, s: 0, t: { length: evil, slice: () => "x" } },
    { i: 40, s: 0, t: "x" },
    null,
    good,
  ]);
  page.bookmarks();
  for (const html of [sources, page.quoteCard(), page.shown[0], page.ref(evil)])
    assert.ok(!html.includes("alert"), html);
  assert.equal(sources.match(/aiJump\(0,0,13\)/g).length, 1);
  assert.equal(page.quoteCard().match(/aiJump\(0,0,13\)/g).length, 1);
  assert.equal(page.shown[0].match(/jump\(1\)/g).length, 1);
  assert.equal(page.aiSources(undefined), "");
  assert.equal(page.pageName(40), "");
});
test("Damaged positions never become the name of a paragraph", () => {
  const { ReadingFlow } = screen(paper());
  for (const layout of [
    { start: evil, breaks: [] },
    { end: evil, breaks: [] },
    { breaks: [evil, " 6 ", 6] },
    {
      breaks: [6],
      publication: [
        { s: evil, e: 9 },
        { s: 0, e: evil },
      ],
    },
    {
      pieces: [
        { k: "text", s: evil, e: 9 },
        { k: "note", s: 0, e: evil },
        { k: "caption", s: 0, e: 5, f: evil },
        { k: "text", s: 5, e: 20 },
      ],
      figures: [{ k: evil }],
      glue: [evil],
      hyphens: [evil],
    },
  ])
    for (const section of [
      { title: "A", i: 0, s: evil, e: 9, depth: 0 },
      { title: "A", i: 0, s: 0, e: evil, depth: evil },
      { title: "A", i: evil, s: 0, e: 5, depth: 0 },
    ]) {
      const flow = ReadingFlow.build(
        paper({ layouts: [layout], sections: [section] }),
      );
      for (const key of flow.blocks.keys()) assert.match(key, /^b\d+_\d+$/);
      assert.ok(!JSON.stringify(flow.pages).includes("alert"));
    }
});
