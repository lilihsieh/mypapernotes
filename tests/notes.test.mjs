import test from "node:test";
import assert from "node:assert/strict";
import { reader, samplePaper } from "./reading.mjs";

const quote = () => [{ i: 0, layer: 1, s: 0, e: 5, t: "First" }];
const word = () => [{ i: 1, layer: 1, s: 0, e: 6, t: "Second" }];

test("Notes keeps the selected quote, unfinished text and caret through an AI lookup", async () => {
  const r = await reader();
  r.select(quote());
  const text = "  我想比較\n第二個例子 <2026> ";
  r.type("memo", text);
  r.field("memo").setSelectionRange(4, 7);
  r.field("memo").scrollTop = 35;
  r.panel.scrollTop = 30;
  r.reveal(2);
  assert.equal(r.field("memo"), undefined);
  r.move(1);
  r.select(word());
  r.book.clearSuggestion();
  r.side(2);
  r.side(0);
  r.side(1);
  const field = r.field("memo");
  assert.equal(field.value, text);
  assert.equal(r.document.activeElement, field);
  assert.deepEqual(
    [field.selectionStart, field.selectionEnd, field.scrollTop],
    [4, 7, 35],
  );
  assert.equal(r.panel.scrollTop, 30);
  assert.match(r.field("memoContext").innerHTML, /mint.*First/);
  assert.equal(r.doc.notes.length, 0);
  await r.book.finish();
  assert.deepEqual(r.doc.notes[0], {
    t: text.trim(),
    quote: "First",
    ranges: quote(),
    color: "mint",
    i: 0,
  });
  assert.equal(r.field("memo").value, "");
  assert.equal(r.field("memoContext").innerHTML, "");
});

test("Editing in the original card survives an AI answer inserted ahead of it", async () => {
  const r = await reader();
  const note = {
    i: 0,
    t: "舊筆記",
    quote: "First",
    ranges: quote(),
    color: "mint",
  };
  r.doc.notes.push({ t: "另一則", i: 1 }, note);
  r.side(1);
  r.panel.scrollTop = 350;
  r.book.edit(1);
  assert.equal(r.panel.scrollTop, 350);
  assert.equal(r.document.activeElement, r.field("note-edit-1"));
  assert.match(
    r.panel.html,
    /note-card note-editor.*First.*note-edit-1.*儲存筆記/s,
  );
  assert.equal(r.field("note-edit-1").value, note.t);
  r.type("note-edit-1", "修改中");
  r.book.shade(1, 3);
  assert.equal(note.t, "舊筆記");
  assert.equal(note.color, "mint");
  r.reveal(2);
  await r.noteAnswer(0);
  r.side(1);
  assert.equal(r.field("note-edit-2").value, "修改中");
  assert.equal(r.panel.scrollTop, 600);
  assert.match(r.panel.html, /mark class="rose"/);
  await r.book.finish(2);
  assert.equal(note.t, "修改中");
  assert.equal(note.color, "rose");
  assert.match(r.doc.notes[0].t, /meaning/);
  assert.equal(r.field("note-edit-2"), undefined);
});

test("Quoted and page drafts coexist and cancelling an edit leaves saved text intact", async () => {
  const r = await reader();
  r.type("memo", "保留我的想法");
  r.move(1);
  r.select(word());
  r.book.edit(-1);
  r.type("note-edit--1", "另一段的想法");
  r.reveal(2);
  r.side(1);
  assert.equal(r.field("memo").value, "保留我的想法");
  assert.equal(r.field("note-edit--1").value, "另一段的想法");
  await r.book.finish(-1);
  r.book.edit(0);
  r.type("note-edit-0", "放棄編輯");
  r.book.cancel(0);
  assert.equal(r.doc.notes[0].t, "另一段的想法");
  assert.equal(r.doc.notes[0].quote, "Second");
  assert.equal(r.field("note-edit-0"), undefined);
  await r.book.finish();
  assert.deepEqual(r.doc.notes[0], { t: "保留我的想法", i: 0 });
});

test("Session drafts are private to a paper and cleared after save or paper removal", async () => {
  const r = await reader();
  r.doc.notes.push({ t: "原文", i: 0 });
  await r.save();
  r.book.edit(0);
  r.type("note-edit-0", "編輯中");
  r.type("memo", "新增中");
  r.book.stash();
  assert.doesNotMatch(JSON.stringify(r.doc), /編輯中|新增中/);
  r.show({ ...r.doc, id: 10 });
  assert.equal(r.field("memo").value, "");
  assert.equal(r.field("note-edit-0"), undefined);
  await r.open(9);
  assert.equal(r.field("memo").value, "新增中");
  assert.equal(r.field("note-edit-0").value, "編輯中");
  await r.book.finish(0);
  await r.book.finish();
  r.book.stash();
  assert.equal(r.session.size, 0);
  r.type("memo", "未完成");
  r.book.stash();
  r.book.forget(9);
  assert.equal(r.session.size, 0);
});

test("Changing a translated paragraph preserves drafts linked to the old wording", async () => {
  const r = await reader();
  const block = { key: "x", i: 0, source: "First" };
  r.storeParagraph(block, "第一", "zh-TW");
  r.select([{ i: 0, layer: 2, block: "x", s: 0, e: 2, t: "第一" }]);
  r.type("memo", "舊譯文");
  r.side(2);
  r.storeParagraph(block, "首先", "zh-TW");
  r.side(1);
  await r.book.finish();
  const range = r.doc.notes[0].ranges[0];
  assert.equal(r.doc.paragraphTranslations[range.block].text, "第一");
});

test("Storage failure cannot break in-page draft recovery", async () => {
  const r = await reader();
  r.storage.setItem = () => {
    throw new Error("disabled");
  };
  r.type("memo", "還沒寫完");
  r.book.stash();
  r.side(2);
  r.side(1);
  assert.equal(r.field("memo").value, "還沒寫完");
});

test("A note only counts as saved once the database has it. Until then the draft stays", async () => {
  const r = await reader();
  r.select(quote());
  r.type("memo", "我的想法");
  const work = r.book.finish();
  // Still being stored: the text is there, cannot be changed, and nothing says "saved".
  assert.equal(r.field("memo").value, "我的想法");
  assert.equal(r.field("memo").readOnly, true);
  assert.deepEqual(r.messages, []);
  assert.equal(r.doc.notes.length, 0);
  await work;
  assert.deepEqual(r.messages, ["已儲存筆記並標記選取文字"]);
  assert.equal(r.field("memo").value, "");
  assert.equal(r.field("memo").readOnly, false);
  assert.equal((await r.stored()).notes[0].t, "我的想法");
});

test("A note that cannot be stored stays in the editor, and trying again makes one note", async () => {
  const r = await reader(),
    full = r.idb.databases.get("margin-reader");
  r.select(quote());
  r.type("memo", "寫了很久的筆記");
  full.wrote = () => {
    throw new DOMException("Full", "QuotaExceededError");
  };
  await r.book.finish();
  assert.match(r.messages.at(-1), /^筆記還沒存好，內容留在編輯框裡。.*空間/);
  assert.ok(!r.messages.some((text) => text.startsWith("已儲存")));
  assert.equal(r.field("memo").value, "寫了很久的筆記");
  assert.equal(r.field("memo").readOnly, false);
  assert.match(r.field("memoContext").innerHTML, /First/);
  assert.deepEqual([r.doc.notes, r.doc.marks], [[], []]);
  // Leaving the paper keeps the draft too.
  r.book.stash();
  assert.match(r.session.get("margin.noteDrafts.9"), /寫了很久的筆記/);
  await r.open(9);
  assert.equal(r.field("memo").value, "寫了很久的筆記");
  full.wrote = null;
  await r.book.finish();
  assert.equal(r.doc.notes.length, 1);
  assert.equal((await r.stored()).notes.length, 1);
  assert.equal(r.field("memo").value, "");
  r.book.stash();
  assert.equal(r.session.size, 0);
});

test("An edit that cannot be stored leaves the old note as it was", async () => {
  const r = await reader();
  r.doc.notes.push({ t: "原文", i: 0, ranges: quote(), color: "mint" });
  await r.save();
  r.book.edit(0);
  r.type("note-edit-0", "改過的筆記");
  r.book.shade(0, 3);
  r.idb.databases.get("margin-reader").wrote = () => {
    throw Error("Aborted");
  };
  await r.book.finish(0);
  assert.equal(r.doc.notes[0].t, "原文");
  assert.equal(r.doc.notes[0].color, "mint");
  assert.equal(r.field("note-edit-0").value, "改過的筆記");
  r.idb.databases.get("margin-reader").wrote = null;
  await r.book.finish(0);
  const [note] = (await r.stored()).notes;
  assert.deepEqual([note.t, note.color], ["改過的筆記", "rose"]);
  assert.equal(r.field("note-edit-0"), undefined);
});

test("Pressing save twice, or leaving the paper while it saves, makes one note", async () => {
  const r = await reader();
  await r.Catalog.add(r.db, { ...samplePaper(), id: 10 });
  r.type("memo", "只要一則");
  const first = r.book.finish(),
    second = r.book.finish();
  // Another paper opens before the note is stored, and then this one again.
  await r.open(10);
  await Promise.all([first, second]);
  assert.equal(r.doc.id, 10);
  assert.deepEqual(r.doc.notes, []);
  await r.open(9);
  assert.equal(r.doc.notes.length, 1);
  assert.equal(r.field("memo").value, "");
  // Going home does not close the paper.
  r.type("memo", "第二則");
  const third = r.book.finish();
  r.goHome();
  await third;
  await r.open(9);
  assert.equal(r.doc.notes.length, 2);
  assert.equal(r.field("memo").value, "");
});
