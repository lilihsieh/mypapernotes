import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";

const src = (name) => readFileSync("public/" + name + ".js", "utf8");
const app = src("app");
const assistant = src("assistant");
const between = (script, start, end) =>
  script.slice(script.indexOf(start), script.indexOf(end));

function reader() {
  const memory = new Map();
  const storage = {
    getItem: (key) => memory.get(key) || null,
    setItem: (key, text) => memory.set(key, text),
    removeItem: (key) => memory.delete(key),
  };
  const document = { querySelector: (selector) => nodes[selector] };
  const panel = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0, bottom: 500 }),
    set innerHTML(value) {
      this.html = value;
      this.scrollTop = 0;
      document.activeElement = null;
      nodes = { "#side": this, "#tabs": {} };
      if (!value.includes('id="memo"')) return;
      nodes["#memoContext"] = {};
      for (const [, id] of value.matchAll(/<textarea id="([^"]+)"/g)) {
        const index = Number(id.slice("note-edit-".length));
        const y = id === "memo" ? 50 : 240 + Math.max(index, 0) * 250;
        nodes["#" + id] = {
          value: "",
          closest: () => null,
          selectionStart: 0,
          selectionEnd: 0,
          focus(options) {
            assert.equal(options.preventScroll, true);
            document.activeElement = this;
            this.onfocus?.();
          },
          setSelectionRange(start, end) {
            this.selectionStart = start;
            this.selectionEnd = end;
          },
          getBoundingClientRect() {
            const top = y - panel.scrollTop;
            return { top, bottom: top + 110 };
          },
        };
        nodes["#note-card-" + index] = {
          querySelector: () => ({}),
          querySelectorAll: () => [],
        };
      }
    },
  };
  let nodes = { "#side": panel, "#tabs": {} };
  const api = Function(
    "document",
    "sessionStorage",
    [
      src("annotations"),
      src("notes"),
      between(app, "const $ =", "document\n  .querySelectorAll"),
      between(app, "function side(", "function updateProfileTitle"),
      between(app, "let picked =", "function readSelection"),
      between(app, "function refreshNotes", "function revealTranslationMark"),
      between(assistant, "function noteAnswer(", "async function copyAnswer"),
      between(
        assistant,
        "function storeParagraph(",
        "function paragraphPanel(",
      ),
      `
      let tab = 0, page = 0, doc;
      const icons = {}, pop = {}, aiShowAsk = true, Shelf = { updateDescription() {} },
        aiChat = () => "Ask", aiResearch = () => "Research", aiData = () => doc.insights,
        translationKey = key => key, hidden = () => false, mobile = () => false,
        getSelection = () => null, ref = i => "p." + i, save = () => {}, refreshInk = () => {};
      const messages = [], toast = t => messages.push(t);
      function readPreference() { return null; }
      function open(paper) { doc = paper; tab = 0; Notebook.open(); side(1); }
      return {
        open, side, book: Notebook, reveal, noteAnswer, storeParagraph, messages,
        select(ranges) { picked = ranges; Notebook.suggest(ranges, "mint"); },
        move(i) { page = i; },
      };`,
    ].join("\n"),
  )(document, storage);
  const paper = {
    id: 9,
    parts: [
      ["p1", "First passage"],
      ["p2", "Second passage"],
    ],
    notes: [],
    marks: [],
    insights: { chat: [{ q: "word?", a: "meaning", refs: [] }] },
  };
  api.open(paper);
  const field = (id) => document.querySelector("#" + id);
  function type(id, text) {
    const input = field(id);
    input.focus({ preventScroll: true });
    input.value = text;
    input.oninput();
  }
  return { ...api, field, panel, paper, type, memory, storage, document };
}

const quote = () => [{ i: 0, layer: 1, s: 0, e: 5, t: "First" }];
const word = () => [{ i: 1, layer: 1, s: 0, e: 6, t: "Second" }];

test("Notes keeps the selected quote, unfinished text and caret through an AI lookup", () => {
  const r = reader();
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
  assert.equal(r.paper.notes.length, 0);
  r.book.finish();
  assert.deepEqual(r.paper.notes[0], {
    t: text.trim(),
    quote: "First",
    ranges: quote(),
    color: "mint",
    i: 0,
  });
  assert.equal(r.field("memo").value, "");
  assert.equal(r.field("memoContext").innerHTML, "");
});

test("Editing in the original card survives an AI answer inserted ahead of it", () => {
  const r = reader();
  const note = {
    i: 0,
    t: "舊筆記",
    quote: "First",
    ranges: quote(),
    color: "mint",
  };
  r.paper.notes.push({ t: "另一則", i: 1 }, note);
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
  r.noteAnswer(0);
  r.side(1);
  assert.equal(r.field("note-edit-2").value, "修改中");
  assert.equal(r.panel.scrollTop, 600);
  assert.match(r.panel.html, /mark class="rose"/);
  r.book.finish(2);
  assert.equal(note.t, "修改中");
  assert.equal(note.color, "rose");
  assert.match(r.paper.notes[0].t, /meaning/);
  assert.equal(r.field("note-edit-2"), undefined);
});

test("Quoted and page drafts coexist and cancelling an edit leaves saved text intact", () => {
  const r = reader();
  r.type("memo", "保留我的想法");
  r.move(1);
  r.select(word());
  r.book.edit(-1);
  r.type("note-edit--1", "另一段的想法");
  r.reveal(2);
  r.side(1);
  assert.equal(r.field("memo").value, "保留我的想法");
  assert.equal(r.field("note-edit--1").value, "另一段的想法");
  r.book.finish(-1);
  r.book.edit(0);
  r.type("note-edit-0", "放棄編輯");
  r.book.cancel(0);
  assert.equal(r.paper.notes[0].t, "另一段的想法");
  assert.equal(r.paper.notes[0].quote, "Second");
  assert.equal(r.field("note-edit-0"), undefined);
  r.book.finish();
  assert.deepEqual(r.paper.notes[0], { t: "保留我的想法", i: 0 });
});

test("Session drafts are private to a paper and cleared after save or paper removal", () => {
  const r = reader();
  r.paper.notes.push({ t: "原文", i: 0 });
  r.book.edit(0);
  r.type("note-edit-0", "編輯中");
  r.type("memo", "新增中");
  r.book.stash();
  assert.doesNotMatch(JSON.stringify(r.paper), /編輯中|新增中/);
  r.open({ ...r.paper, id: 10 });
  assert.equal(r.field("memo").value, "");
  assert.equal(r.field("note-edit-0"), undefined);
  r.open(structuredClone(r.paper));
  assert.equal(r.field("memo").value, "新增中");
  assert.equal(r.field("note-edit-0").value, "編輯中");
  r.book.finish(0);
  r.book.finish();
  r.book.stash();
  assert.equal(r.memory.size, 0);
  r.type("memo", "未完成");
  r.book.stash();
  r.book.forget(9);
  assert.equal(r.memory.size, 0);
});

test("Changing a translated paragraph preserves drafts linked to the old wording", () => {
  const r = reader();
  const block = { key: "x", i: 0, source: "First" };
  r.storeParagraph(block, "第一", "zh-TW");
  r.select([{ i: 0, layer: 2, block: "x", s: 0, e: 2, t: "第一" }]);
  r.type("memo", "舊譯文");
  r.side(2);
  r.storeParagraph(block, "首先", "zh-TW");
  r.side(1);
  r.book.finish();
  const range = r.paper.notes[0].ranges[0];
  assert.equal(r.paper.paragraphTranslations[range.block].text, "第一");
});

test("Storage failure cannot break in-page draft recovery", () => {
  const r = reader();
  r.storage.setItem = () => {
    throw new Error("disabled");
  };
  r.type("memo", "還沒寫完");
  r.book.stash();
  r.side(2);
  r.side(1);
  assert.equal(r.field("memo").value, "還沒寫完");
});
