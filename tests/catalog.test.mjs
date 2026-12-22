import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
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
