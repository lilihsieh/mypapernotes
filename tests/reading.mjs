// A tab with an open paper: the real code for notes, highlights and saving, and
// a small page around it. Tabs that get the same database share their papers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { memory } from "./database.mjs";

const src = (name) => readFileSync("public/" + name + ".js", "utf8");
const app = src("app");
const assistant = src("assistant");
const between = (script, start, end) => {
  const from = script.indexOf(start),
    to = script.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return script.slice(from, to);
};
export const samplePaper = () => ({
  id: 9,
  title: "Paper",
  file: new File(["%PDF-1.7"], "paper.pdf", { type: "application/pdf" }),
  parts: [
    ["p1", "First passage", ""],
    ["p2", "Second passage", ""],
  ],
  notes: [],
  marks: [],
  saved: [],
  cite: "",
  insights: { fields: {}, chat: [{ q: "word?", a: "meaning", refs: [] }] },
});

export async function reader(idb = memory(), paper = samplePaper()) {
  const session = new Map();
  const storage = {
    getItem: (key) => session.get(key) || null,
    setItem: (key, text) => session.set(key, text),
    removeItem: (key) => session.delete(key),
  };
  const document = {
    querySelector: (selector) => nodes[selector],
    createElement: () => ({ setAttribute() {} }),
    body: {
      append(box) {
        nodes["#unsaved"] = box;
        box.remove = () => delete nodes["#unsaved"];
      },
    },
  };
  const panel = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0, bottom: 500 }),
    set innerHTML(value) {
      this.html = value;
      this.scrollTop = 0;
      document.activeElement = null;
      nodes = {
        "#side": this,
        "#tabs": {},
        "#unsaved": nodes["#unsaved"],
      };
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
    "indexedDB",
    [
      src("catalog"),
      src("records"),
      src("backup"),
      src("versions"),
      src("keeper"),
      src("annotations"),
      src("flow"),
      src("notes"),
      between(app, "const $ =", "document\n  .querySelectorAll"),
      between(
        app,
        "// Tells whether the paper is stored",
        "async function startLibrary",
      ),
      between(app, "function bookmark()", "function bookmarks()"),
      between(app, "// What was marked, in", "function relation()"),
      between(app, "function update() {", "area.onscroll ="),
      between(app, "function side(", "function updateProfileTitle"),
      between(app, "let picked =", "function readSelection"),
      between(app, "function refreshNotes", "function revealTranslationMark"),
      between(
        assistant,
        "async function noteAnswer(",
        "async function copyAnswer",
      ),
      between(
        assistant,
        "function storeParagraph(",
        "function paragraphPanel(",
      ),
      `
      let tab = 0, page = 0, doc, db, home = false, raw = false, activeHeading;
      const icons = {}, pop = {}, aiShowAsk = true,
        Shelf = { updateDescription() {}, changed() {}, message() {}, isHome: () => home },
        Study = { opened() {} },
        aiChat = () => "Ask", aiResearch = () => "Research", aiData = () => doc.insights,
        translationKey = key => key, hidden = () => false, mobile = () => false,
        getSelection = () => null, ref = i => "p." + i, refreshInk = () => {};
      const messages = [], toast = t => messages.push(t), exported = [];
      const visiblePosition = () => null, restorePosition = () => {}, draw = () => drawn++,
        tools = () => {}, outline = () => {}, refreshAssistant = () => {},
        currentHeading = () => 0, exportNotes = paper => exported.push(paper);
      let drawn = 0;
      function readPreference() { return null; }
      function savePreference() {}
      async function open(id) {
        const paper = await Keeper.open(id);
        if (paper) show(paper);
        return paper;
      }
      function show(paper) {
        if (doc && !home) Notebook.stash();
        home = false;
        doc = paper; page = doc.pos || 0; tab = 0; Notebook.open(); side(1);
      }
      return {
        open, show, side, book: Notebook, reveal, noteAnswer, storeParagraph, messages, exported,
        Catalog, Keeper, Versions, MarginBackup,
        connect, save, highlight, eraseInk, removeItem, bookmark, inkChanged,
        turn(i) { page = i; update(); },
        goHome() { Notebook.stash(); home = true; },
        select(ranges) { picked = ranges; Notebook.suggest(ranges, "mint"); },
        move(i) { page = i; },
        get db() { return db; },
        get doc() { return doc; },
        get drawn() { return drawn; },
      };`,
    ].join("\n"),
  )(document, storage, idb);
  await api.connect();
  const stored = () => api.Catalog.read(api.db, paper.id);
  if (!(await stored())) await api.Catalog.add(api.db, paper);
  await api.open(paper.id);
  const field = (id) => document.querySelector("#" + id);
  function type(id, text) {
    const input = field(id);
    // Nobody can type while the note is being stored.
    assert.ok(!input.readOnly);
    input.focus({ preventScroll: true });
    input.value = text;
    input.oninput();
  }
  // Getters of the tab have to stay alive, so nothing is copied here.
  return Object.assign(Object.create(api), {
    field,
    panel,
    type,
    session,
    storage,
    document,
    stored,
    idb,
    warning: () => nodes["#unsaved"]?.innerHTML,
  });
}
