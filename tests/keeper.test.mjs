import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reader, samplePaper } from "./reading.mjs";
import { memory, rows } from "./database.mjs";

const at = (i, s, e, t) => [{ i, layer: 1, s, e, t }];
const first = () => at(0, 0, 5, "First"),
  passage = () => at(0, 6, 13, "passage"),
  second = () => at(1, 0, 6, "Second");
const texts = (paper) => paper.notes.map((note) => note.t).sort();
async function twoTabs(paper) {
  const idb = memory(),
    a = await reader(idb, paper),
    b = await reader(idb, paper);
  return {
    idb,
    a,
    b,
    entry: () => rows(idb, "margin-reader", "summaries").get(9),
  };
}
async function note(tab, text, ranges) {
  if (ranges) tab.select(ranges);
  tab.type("memo", text);
  await tab.book.finish();
}

test("Turning a page in another tab never undoes a saved note", async () => {
  const { a, b, entry } = await twoTabs();
  let backups = 0;
  for (const tab of [a, b]) tab.Catalog.onChange(() => backups++);
  await note(a, "重要的發現", first());
  assert.equal(backups, 1);
  // The second tab still has the paper without the note.
  assert.equal(b.doc.notes.length, 0);
  b.turn(1);
  await b.Keeper.sync(b.doc);
  const paper = await a.stored();
  assert.deepEqual(texts(paper), ["重要的發現"]);
  assert.equal(paper.pos, 1);
  assert.equal(entry().notes, 1);
  assert.equal(entry().pos, 1);
  assert.equal(backups, 1);
  // A note in the first tab does not reset the page that was read last.
  await note(a, "第二則");
  assert.equal(entry().pos, 1);
  assert.equal(entry().notes, 2);
  assert.equal((await a.open(9)).pos, 1);
});

test("Two tabs that write at the same time keep both notes, highlights and bookmarks", async () => {
  const { a, b, entry } = await twoTabs();
  a.select(first());
  b.select(second());
  b.turn(1);
  await Promise.all([
    a.highlight(0),
    b.highlight(1),
    b.bookmark(),
    a.bookmark(),
  ]);
  await Promise.all([note(a, "甲"), note(b, "乙", passage())]);
  await Promise.all([a.Keeper.sync(a.doc), b.Keeper.sync(b.doc)]);
  for (const paper of [await a.stored(), a.doc, b.doc]) {
    assert.deepEqual(texts(paper), ["乙", "甲"]);
    assert.deepEqual(paper.marks.map((mark) => mark.t).sort(), [
      "First",
      "Second",
    ]);
    assert.deepEqual([...paper.saved].sort(), [0, 1]);
  }
  assert.deepEqual(
    [entry().notes, entry().marks, entry().bookmarks],
    [2, 2, 2],
  );
  assert.ok(
    [...a.messages, ...b.messages].includes(
      "另一個分頁也改過這篇論文，兩邊的內容已經合併。",
    ),
  );
  assert.ok(a.drawn + b.drawn > 0);
});

test("Edits and removals in two tabs are joined without losing what was written", async () => {
  const { a, b } = await twoTabs();
  for (const text of ["一", "二", "三", "四"]) await note(a, text);
  await b.open(9);
  const place = (tab, text) => tab.doc.notes.findIndex((n) => n.t === text),
    rewrite = async (tab, from, to) => {
      const i = place(tab, from);
      tab.book.edit(i);
      tab.type("note-edit-" + i, to);
      await tab.book.finish(i);
    };
  // Both change one, each removes one, and one is changed here and removed there.
  await rewrite(a, "一", "一 甲");
  await rewrite(b, "一", "一 乙");
  await a.removeItem(0, place(a, "二"));
  await b.removeItem(0, place(b, "三"));
  await a.removeItem(0, place(a, "四"));
  await rewrite(b, "四", "四 改過");
  await Promise.all([a, b].map((tab) => tab.Keeper.sync(tab.doc)));
  for (const paper of [await a.stored(), a.doc, b.doc])
    assert.deepEqual(texts(paper), ["一 乙", "一 甲", "四 改過"]);
});

test("Coming back to a tab shows what the other one saved and keeps an open draft", async () => {
  const { a, b } = await twoTabs();
  await note(a, "原文");
  await b.open(9);
  b.type("memo", "還在寫");
  b.book.edit(0);
  b.type("note-edit-0", "改到一半");
  await note(a, "新的一則");
  a.book.edit(1);
  a.type("note-edit-1", "甲改過了");
  await a.book.finish(1);
  await b.Keeper.sync(b.doc);
  // The note that is being edited here is still there, next to its new version.
  assert.deepEqual(texts(b.doc), ["原文", "新的一則", "甲改過了"].sort());
  assert.equal(b.field("memo").value, "還在寫");
  const open = b.doc.notes.findIndex((n) => n.t === "原文");
  assert.equal(b.field("note-edit-" + open).value, "改到一半");
  await b.book.finish(open);
  assert.deepEqual(
    texts(await b.stored()),
    ["改到一半", "新的一則", "甲改過了"].sort(),
  );
  // Nothing new: the page stays as it is.
  const drawn = b.drawn;
  await b.Keeper.sync(b.doc);
  assert.equal(b.drawn, drawn);
});

test("A paper that was removed in another tab does not come back, and its new notes can be downloaded", async () => {
  const { idb, a, b } = await twoTabs();
  await a.Catalog.removePaper(a.db, 9);
  b.turn(1);
  b.select(first());
  await b.highlight(0);
  assert.equal(rows(idb, "margin-reader", "docs").size, 0);
  assert.equal(rows(idb, "margin-reader", "summaries").size, 0);
  assert.match(b.warning(), /「Paper」有內容還沒存好.*這篇論文已經刪除/);
  assert.doesNotMatch(b.warning(), /再試一次/);
  assert.equal(b.Keeper.unsaved(), 1);
  b.Keeper.download();
  assert.deepEqual(b.exported, [b.doc]);
  b.Keeper.drop();
  assert.equal(b.warning(), undefined);
  await note(b, "寫給刪掉的論文");
  assert.match(b.messages.at(-1), /還沒存好.*已經刪除/);
  assert.equal(b.field("memo").value, "寫給刪掉的論文");
});

test("A highlight that cannot be stored stays visible as unsaved until a retry works", async () => {
  const tab = await reader(),
    full = tab.idb.databases.get("margin-reader");
  full.wrote = () => {
    throw new DOMException("Full", "QuotaExceededError");
  };
  tab.select(first());
  assert.equal(await tab.highlight(0), false);
  assert.match(tab.warning(), /請先不要關閉這個分頁/);
  assert.match(tab.warning(), /再試一次.*下載筆記/);
  assert.equal(tab.Keeper.unsaved(), 1);
  // Opening the paper again must not go back to the stored version.
  tab.goHome();
  assert.equal((await tab.open(9)).marks.length, 1);
  await tab.Keeper.retry();
  assert.equal(tab.Keeper.unsaved(), 1);
  full.wrote = null;
  await tab.Keeper.retry();
  assert.equal(tab.Keeper.unsaved(), 0);
  assert.equal(tab.warning(), undefined);
  assert.equal(tab.messages.at(-1), "已經存好了");
  assert.equal((await tab.stored()).marks.length, 1);
});

test("Papers from before there were versions, and tabs with the old website, still work", async () => {
  const { idb, a, b, entry } = await twoTabs();
  assert.equal(entry().rev, undefined);
  await note(a, "新版寫的");
  assert.ok(entry().rev);
  // The old website puts its whole copy back and knows nothing about versions.
  const db = idb.databases.get("margin-reader").stores,
    old = { ...samplePaper(), pos: 1 };
  old.notes.push({ t: "舊版寫的", i: 0 });
  db.get("docs").rows.set(9, old);
  db.get("summaries").rows.set(9, a.Catalog.summary(old));
  await note(a, "又一則");
  assert.deepEqual(texts(await a.stored()), ["又一則", "舊版寫的"].sort());
  await b.Keeper.sync(b.doc);
  assert.deepEqual(texts(b.doc), ["又一則", "舊版寫的"].sort());
});

test("Text recognition, translations and answers of two tabs come together", async () => {
  const { a, b } = await twoTabs();
  const layouts = [{ start: 0 }, { start: 1 }];
  a.doc.parts[0][1] = "Recognised here";
  (a.doc.layouts ??= [])[0] = layouts[0];
  (a.doc.ocrPages ??= {})[0] = true;
  a.doc.insights.fields[2] = { text: "方法", refs: [] };
  a.doc.insights.chat.unshift({ q: "甲問", a: "答", refs: [] });
  a.doc.cite = "Lee (2020)";
  b.doc.parts[1][1] = "Recognised there";
  (b.doc.layouts ??= [])[1] = layouts[1];
  (b.doc.ocrPages ??= {})[1] = true;
  b.doc.insights.fields[3] = { text: "結果", refs: [] };
  b.doc.insights.chat.unshift({ q: "乙問", a: "答", refs: [] });
  b.doc.paragraphTranslations = { "1-0": { text: "譯文", i: 1 } };
  b.doc.cite = "Lee, A. (2020)";
  assert.deepEqual(await Promise.all([a.save(), b.save()]), [true, true]);
  await a.Keeper.sync(a.doc);
  for (const paper of [await a.stored(), a.doc]) {
    assert.deepEqual(
      paper.parts.map((part) => part[1]),
      ["Recognised here", "Recognised there"],
    );
    assert.deepEqual(paper.layouts, layouts);
    assert.deepEqual(paper.ocrPages, { 0: true, 1: true });
    assert.deepEqual(Object.keys(paper.insights.fields), ["2", "3"]);
    assert.deepEqual(paper.insights.chat.map((entry) => entry.q).sort(), [
      "word?",
      "乙問",
      "甲問",
    ]);
    assert.equal(paper.paragraphTranslations["1-0"].text, "譯文");
    assert.deepEqual(paper.cite.split("\n").sort(), [
      "Lee (2020)",
      "Lee, A. (2020)",
    ]);
  }
});

test("The same change in both tabs counts once", async () => {
  const { a, b } = await twoTabs();
  for (const text of ["兩邊都刪", "寫了兩次", "寫了兩次", "留著"])
    await note(a, text);
  await b.Keeper.sync(b.doc);
  const place = (tab, text) => tab.doc.notes.findIndex((n) => n.t === text);
  await Promise.all([
    a.removeItem(0, place(a, "兩邊都刪")),
    b.removeItem(0, place(b, "兩邊都刪")),
  ]);
  // Of two equal notes, each tab removes one. The other one is still wanted.
  await a.removeItem(0, place(a, "寫了兩次"));
  await b.removeItem(0, place(b, "寫了兩次"));
  // The same answer of Gemini was added to the notes in both.
  for (const tab of [a, b]) tab.doc.notes.unshift({ t: "兩邊都加", i: 0 });
  await Promise.all([a.save(), b.save()]);
  await Promise.all([a, b].map((tab) => tab.Keeper.sync(tab.doc)));
  for (const paper of [await a.stored(), a.doc, b.doc])
    assert.deepEqual(texts(paper), ["兩邊都加", "寫了兩次", "留著"].sort());
});

test("What is written while a save is running is still new when both tabs are joined", async () => {
  const { idb, a, b } = await twoTabs(),
    data = idb.databases.get("margin-reader");
  a.doc.notes.unshift({ t: "先寫的", i: 0 });
  // The second note arrives while the first one is on its way to the database.
  data.wrote = (store) => {
    if (store !== "docs") return;
    data.wrote = null;
    a.doc.notes.unshift({ t: "存檔途中寫的", i: 0 });
  };
  assert.equal(await a.save(), true);
  assert.deepEqual(texts(await a.stored()), ["先寫的"]);
  await note(b, "另一個分頁");
  assert.equal(await a.save(), true);
  for (const paper of [await a.stored(), a.doc])
    assert.deepEqual(
      texts(paper),
      ["先寫的", "存檔途中寫的", "另一個分頁"].sort(),
    );
});

test("Opening a paper waits for what is still being saved", async () => {
  const tab = await reader();
  tab.doc.cite = "剛改好的引用";
  const job = tab.save();
  assert.equal((await tab.Keeper.open(9)).cite, "剛改好的引用");
  await job;
});

test("A research card that was made in another tab also arrives here", async () => {
  const { a, b } = await twoTabs({ ...samplePaper(), insights: undefined });
  b.doc.insights = {
    complete: true,
    fields: { 0: { text: "目的", refs: [] } },
    chat: [],
  };
  await b.save();
  assert.equal(a.doc.insights, undefined);
  await a.Keeper.sync(a.doc);
  assert.equal(a.doc.insights.fields[0].text, "目的");
  await note(a, "看過了");
  assert.equal((await b.stored()).insights.complete, true);
});

test("Values that do not fit are put right when a paper is opened, and when they come from another tab", async () => {
  const idb = memory(),
    evil = "0);alert(1);//",
    bad = () => ({
      complete: true,
      fields: { 0: { text: "目的", refs: [{ i: 0, s: evil, t: "?" }] } },
      chat: [{ q: "問", a: "答", refs: [{ i: evil, s: 0, t: "First" }] }],
    }),
    tab = await reader(idb, { ...samplePaper(), insights: bad() }),
    code = () => JSON.stringify([tab.doc, tab.panel.html]);
  // An earlier version restored it without a check.
  assert.match(JSON.stringify(await tab.stored()), /alert/);
  assert.equal(tab.doc.insights.fields[0].text, "目的");
  assert.doesNotMatch(code(), /alert/);
  // A tab with that version puts the same values back.
  const { rows: docs } = idb.databases.get("margin-reader").stores.get("docs"),
    { rows: list } = idb.databases.get("margin-reader").stores.get("summaries");
  docs.set(9, {
    ...docs.get(9),
    insights: { ...bad(), quotes: [{ i: evil }] },
  });
  list.set(9, { ...list.get(9), rev: "another tab" });
  await tab.Keeper.sync(tab.doc);
  assert.equal(tab.doc.rev, "another tab");
  assert.doesNotMatch(code(), /alert/);
});

test("Drawing the list again brings in what another tab saved in the open paper", async () => {
  const asked = [],
    script = readFileSync("public/shelf.js", "utf8"),
    from = script.indexOf("  async function refresh() {"),
    to = script.indexOf("  function changed() {", from),
    doc = { id: 9, rev: "one" };
  let home = false,
    rev = "one",
    drawn = 0;
  const refresh = Function(
    "Catalog",
    "Study",
    "Keeper",
    "AutoBackup",
    "doc",
    "isHome",
    `let papers, wishes, folders, refreshToken = 0, db;
    const state = { folder: 0 }, item = () => null, drawHome = () => {},
      updateDescription = () => {},
      $ = () => ({ setAttribute() {}, childElementCount: 0 });` +
      script.slice(from, to) +
      "return refresh;",
  )(
    {
      browse: async () => ({
        summaries: [{ id: 9, rev }],
        folders: [],
        wishes: [],
      }),
    },
    { forgetNotes() {}, fillBriefs() {} },
    { sync: (paper) => asked.push(paper) },
    // A library with its first paper may need a backup.
    { draw: () => drawn++ },
    doc,
    () => home,
  );
  await refresh();
  assert.equal(drawn, 1);
  assert.deepEqual(asked, []);
  rev = "two";
  await refresh();
  assert.deepEqual(asked, [doc]);
  // The home page does not show the paper.
  home = true;
  await refresh();
  assert.equal(asked.length, 1);
});

test("The browser asks before it closes a page with something that is not saved", () => {
  const script = readFileSync("public/app.js", "utf8"),
    from = script.indexOf('window.addEventListener("beforeunload"'),
    to = script.indexOf("// ", from);
  assert.ok(from > 0 && to > from);
  for (const unsaved of [0, 1]) {
    const event = {
      stopped: false,
      preventDefault: () => (event.stopped = true),
    };
    Function(
      "window",
      "Keeper",
      script.slice(from, to),
    )(
      { addEventListener: (name, work) => work(event) },
      { unsaved: () => unsaved },
    );
    assert.equal(event.stopped, !!unsaved);
    assert.equal(!!event.returnValue, !!unsaved);
  }
});

test("Many changes in two tabs in any order lose nothing", async () => {
  // A small random number generator, so that a failure can be repeated.
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 60; round++) {
    const { a, b, entry } = await twoTabs(),
      tabs = [a, b],
      expected = new Set();
    let count = 0;
    for (let step = 0; step < 14; step++) {
      const tab = tabs[random(2)],
        work = [];
      switch (random(6)) {
        case 0:
        case 1: {
          const text = "note " + count++;
          expected.add(text);
          await tab.typing;
          work.push((tab.typing = note(tab, text)));
          break;
        }
        case 2: {
          const i = random(tab.doc.notes.length || 1),
            gone = tab.doc.notes[i];
          if (!gone) break;
          expected.delete(gone.t);
          work.push(tab.removeItem(0, i));
          break;
        }
        case 3:
          tab.turn(random(2));
          break;
        case 4:
          tab.select([first(), second(), passage()][random(3)]);
          work.push(tab.highlight(random(5)));
          break;
        default:
          work.push(tab.Keeper.sync(tab.doc));
      }
      // Sometimes the next step does not wait for this one.
      if (random(2)) await Promise.all(work);
    }
    await Promise.all(tabs.map((tab) => tab.save()));
    await Promise.all(tabs.map((tab) => tab.Keeper.sync(tab.doc)));
    const paper = await a.stored();
    assert.deepEqual(texts(paper), [...expected].sort(), "round " + round);
    for (const tab of tabs) assert.deepEqual(texts(tab.doc), texts(paper));
    assert.equal(entry().notes, expected.size);
    assert.equal(entry().marks, paper.marks.length);
    // One highlight for the same words, whatever colours the tabs gave them.
    const places = paper.marks.map((mark) => mark.t);
    assert.equal(new Set(places).size, places.length);
    for (const tab of tabs) assert.deepEqual(tab.doc.marks, paper.marks);
  }
});
