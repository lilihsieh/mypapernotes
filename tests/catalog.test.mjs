import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import "./language.mjs";
const Catalog = Function(
  readFileSync("public/catalog.js", "utf8") + "\nreturn Catalog",
)();
const paper = {
  id: 42,
  title: "Attention and Flow",
  file: { name: "reading-notes.pdf" },
  author: "Example Researcher",
  marks: [{ t: "Flow" }],
  saved: [2],
  insights: { complete: true },
  pos: 2,
  parts: [
    ["Page 1", "Private text", ""],
    ["Page 2", "", ""],
    ["Page 3", "", ""],
  ],
  paragraphTranslations: { b0: { text: "私密譯文" } },
  notes: [{ t: "Private note" }],
  lastOpened: 90,
};
const all = [
  Catalog.summary(paper),
  Catalog.summary({
    ...paper,
    id: 67,
    title: "Scrolling",
    author: "Chang",
    notes: [],
    marks: [],
    saved: [],
    lastOpened: 75,
  }),
  Catalog.summary({
    ...paper,
    id: 75,
    title: "Bookmarks",
    author: "Test",
    file: { name: "book.pdf" },
    notes: [],
    lastOpened: 10,
  }),
];
const folders = [
  { id: 1, name: "眼動實驗", paperIds: [42, 67] },
  { id: 2, name: "User Interaction", paperIds: [42] },
];
const ids = (opts) => Catalog.listing(all, folders, opts).rows.map((p) => p.id);
test("The library index contains counts and position, never document bodies, PDF data, annotation text, or chat", () => {
  const s = all[0];
  assert.deepEqual(
    [s.pages, s.pos, s.notes, s.marks, s.bookmarks, s.card],
    [3, 2, 1, 1, 1, true],
  );
  assert.deepEqual(s.fileName, "reading-notes.pdf");
  for (const k of [
    "parts",
    "file",
    "insights",
    "paragraphTranslations",
    "saved",
  ])
    assert.equal(k in s, false);
  assert.doesNotMatch(JSON.stringify(s), /Private|私密/);
});
test("A paper in two folders appears only once, with both labels. Changing a filter never reorders the stored records", () => {
  const first = structuredClone({ all, folders });
  assert.deepEqual(ids({}), [42, 67, 75]);
  assert.deepEqual(
    Catalog.listing(all, folders).rows[0].folders.map((f) => f.id),
    [1, 2],
  );
  assert.deepEqual(ids({ folder: 1 }), [42, 67]);
  assert.deepEqual(ids({ folder: 2 }), [42]);
  assert.deepEqual(ids({ filter: "unfiled" }), [75]);
  assert.deepEqual(ids({ filter: "notes" }), [42]);
  assert.deepEqual(ids({ filter: "saved", folder: 1 }), [42]);
  assert.deepEqual(ids({ sort: "added" }), [75, 67, 42]);
  assert.deepEqual(ids({ sort: "title" }), [42, 75, 67]);
  assert.deepEqual({ all, folders }, first);
});
test("Search covers author, filename, folder and title with Chinese and normalized Latin input", () => {
  assert.deepEqual(ids({ q: "  眼動   ＦＬＯＷ" }), [42]);
  assert.deepEqual(ids({ q: "researcher" }), [42]);
  assert.deepEqual(ids({ q: "book.pdf" }), [75]);
  assert.deepEqual(ids({ q: "UsER interaction" }), [42]);
  assert.deepEqual(ids({ q: "not in this library" }), []);
});
test("Emptying a folder returns a paper to Unfiled only if it has no other folder", () => {
  const after = Catalog.listing(all, folders.slice(1), { filter: "unfiled" });
  assert.deepEqual(
    after.rows.map((p) => p.id),
    [67, 75],
  );
  assert.equal(Catalog.listing(all, []).total, 3);
});
test("Custom color values cannot introduce unrelated CSS", () => {
  for (const c of [
    "white",
    "transparent",
    "#abf",
    "red;display:none",
    "#001122;",
  ])
    assert.equal(Catalog.matchesColor(c), false);
  assert.ok(Catalog.matchesColor("#EAb987"));
  for (const [color] of Catalog.colors) assert.ok(Catalog.matchesColor(color));
});

test("Only unused default folders disappear. User edits and imported documents survive the upgrade", () => {
  const previous = {
    id: 1,
    name: "Doomscrolling",
    color: "#65b99a",
    paperIds: [0],
  };
  assert.equal(Catalog.migrateFolder(previous), null);
  assert.equal(
    Catalog.migrateFolder({
      id: 2,
      name: "Circular Scrolling",
      color: "#739feb",
      paperIds: [],
    }),
    null,
  );
  for (const change of [
    { id: 8 },
    { name: "My own research" },
    { color: "#aaffff" },
    { paperIds: [0, 42] },
  ]) {
    const folder = { ...previous, ...change };
    const saved = Catalog.migrateFolder(folder);
    assert.deepEqual(saved, {
      ...folder,
      paperIds: folder.paperIds.filter((n) => n !== 0),
    });
  }
  assert.deepEqual(previous.paperIds, [0]);
});
test("A description is searchable and counted by the Notes filter even without paragraph notes", () => {
  const item = { ...all[1], description: "  眨眼換頁與記憶\n視覺轉場  " };
  const collections = [
    ...folders,
    { id: 4, name: "閱讀", paperIds: [item.id] },
  ];
  const candidates = [all[0], item, all[2]];
  for (const folder of [0, 1, 4]) {
    const result = Catalog.listing(candidates, collections, {
      q: "眨眼 轉場 chang",
      filter: "notes",
      folder,
    });
    assert.deepEqual(
      result.rows.map((p) => p.id),
      [item.id],
    );
    assert.equal(result.rows[0].description, item.description);
    assert.equal(result.rows[0].notes, 0);
  }
  assert.deepEqual(
    Catalog.listing(candidates, collections, { filter: "notes" }).rows.map(
      (p) => p.id,
    ),
    [42, 67],
  );
  assert.equal(Catalog.listing(all, collections, { q: "眨眼" }).total, 0);
});

const study = (id, more) => ({ ...all.find((p) => p.id === id), study: more });
test("A paper is to read, being read or read. Without a choice, opening it decides", () => {
  assert.deepEqual(Object.keys(Catalog.states), ["todo", "reading", "done"]);
  const state = (more) => Catalog.stateOf({ pos: 0, lastOpened: 0, ...more });
  assert.equal(state({}), "todo");
  assert.equal(state({ lastOpened: 5 }), "reading");
  assert.equal(state({ pos: 3 }), "reading");
  assert.equal(state({ lastOpened: 5, study: { status: "todo" } }), "todo");
  assert.equal(state({ study: { status: "done" } }), "done");
  assert.equal(state({ study: { status: "constructor" } }), "todo");
});
test("The status tabs count within the folder and search that are open", () => {
  const papers = [
    study(42, {
      status: "done",
      brief: { text: "手機如何影響閱讀", by: "ai" },
    }),
    study(67, { status: "todo", cells: { method: "Eye tracking" } }),
    study(75, undefined),
  ];
  const list = (opts) => Catalog.listing(papers, folders, opts);
  assert.deepEqual(list({}).counts, { todo: 1, reading: 1, done: 1 });
  // The numbers of the other tabs stay when one is chosen.
  const chosen = list({ status: "done" });
  assert.deepEqual(
    chosen.rows.map((p) => p.id),
    [42],
  );
  assert.deepEqual(chosen.counts, { todo: 1, reading: 1, done: 1 });
  assert.equal(chosen.total, 3);
  assert.deepEqual(list({ folder: 1 }).counts, {
    todo: 1,
    reading: 0,
    done: 1,
  });
  // The sentence under the title and the table can be searched too.
  assert.deepEqual(
    list({ q: "影響閱讀" }).rows.map((p) => p.id),
    [42],
  );
  assert.deepEqual(
    list({ q: "eye TRACKING" }).rows.map((p) => p.id),
    [67],
  );
});
test("Changing one detail of a paper keeps the others, and null removes one", () => {
  const now = {
    status: "todo",
    brief: { text: "一句話", by: "ai" },
    cells: { method: "a", sample: "b" },
  };
  const before = structuredClone(now);
  assert.deepEqual(Catalog.amend(now, { status: "done" }), {
    ...now,
    status: "done",
  });
  assert.deepEqual(
    Catalog.amend(now, { cells: { method: null, result: "c" } }).cells,
    {
      sample: "b",
      result: "c",
    },
  );
  assert.equal(
    "cells" in Catalog.amend(now, { cells: { method: null, sample: null } }),
    false,
  );
  assert.deepEqual(Catalog.amend(undefined, { status: null }), {});
  assert.deepEqual(now, before, "what is stored is not changed in place");
});
test("Only known details of a paper are taken from a backup", () => {
  assert.equal(Catalog.cleanWork(null), null);
  assert.equal(Catalog.cleanWork({ title: "  " }), null);
  const work = Catalog.cleanWork({
    title: "T",
    authors: ["A", 5, null],
    year: "2020",
    page: "javascript:alert(1)",
    free: 'https://a.example/"onclick=',
    html: "<b>",
  });
  assert.deepEqual(
    [work.authors, work.year, work.page, work.free, "html" in work],
    [["A"], 2020, "", "", false],
  );
  assert.equal(
    Catalog.cleanWork({ title: "T", page: "https://a.example/x" }).page,
    "https://a.example/x",
  );
  assert.deepEqual(
    Catalog.cleanStudy({ status: "gone", brief: { text: " " } }),
    {},
  );
  assert.deepEqual(Catalog.cleanStudy("text"), {});
  assert.deepEqual(
    Catalog.cleanStudy({
      status: "done",
      brief: { text: "", by: "me" },
      cells: { method: "x", "a b": "y", result: 7 },
      work: { title: "" },
      more: 1,
    }),
    { status: "done", brief: { text: "", by: "me" }, cells: { method: "x" } },
  );
});
const written = {
  id: 42,
  parts: [
    ["Page 1", "", ""],
    ["Page 2", "", ""],
  ],
  notes: [{ i: 1, t: "可以用在\n報告", quote: "Phones  slow reading" }],
  marks: [
    { i: 1, t: "Phones slow reading" },
    { i: 0, t: "Résumé of the ﬁndings" },
    { i: 0 },
  ],
};
test("Notes and highlights of every paper can be searched, and nothing is listed twice", () => {
  const entries = Catalog.noteEntries(written);
  assert.deepEqual(
    entries.map((n) => [n.kind, n.k, n.page]),
    [
      ["note", 0, "Page 2"],
      ["mark", 1, "Page 1"],
    ],
  );
  const notes = new Map([[42, entries]]),
    find = (q) => Catalog.findNotes(notes, all, q).map((x) => x.note.kind);
  assert.deepEqual(find("報告"), ["note"]);
  assert.deepEqual(find("用在 報告"), ["note"]);
  assert.deepEqual(
    find("phones 報告"),
    ["note"],
    "the note and its quotation together",
  );
  assert.deepEqual(find("résumé FINDINGS"), ["mark"]);
  assert.deepEqual(find("報告 missing"), []);
  assert.deepEqual(find("   "), []);
  assert.deepEqual(Catalog.noteEntries({ parts: [] }), []);
});
test("A result shows the words around the first hit and marks all of them", () => {
  const line = (text, q, ...more) => {
    const { pieces, cut } = Catalog.excerpt(text, q, ...more);
    assert.ok(text.includes(pieces.map((p) => p.text).join("")));
    return [
      pieces.map((p) => (p.hit ? `[${p.text}]` : p.text)).join(""),
      ...cut,
    ];
  };
  assert.deepEqual(line("Reading on phones", "PHONES"), [
    "Reading on [phones]",
    false,
    false,
  ]);
  assert.deepEqual(line("the ﬁndings", "findings"), [
    "the [ﬁndings]",
    false,
    false,
  ]);
  assert.deepEqual(line("aaa", "aa"), ["[aa][a]", false, false]);
  assert.deepEqual(line("nothing", "zzz"), ["nothing", false, false]);
  const long = "word ".repeat(100) + "眼動儀" + " more".repeat(100),
    [text, before, after] = line(long, "眼動儀");
  assert.ok(text.includes("[眼動儀]") && before && after);
  assert.ok(
    text.length < 220 && /^\s?word/.test(text) && /more\s?$/.test(text),
  );
});
