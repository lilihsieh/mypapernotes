// An open paper with the real code for Gemini jobs, text recognition and
// questions. Gemini and the recognition of letters are stand-ins that remember
// what they were asked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";

const src = (name) => readFileSync("public/" + name + ".js", "utf8");
const app = src("app");
export function between(script, start, end) {
  const from = script.indexOf(start),
    to = script.indexOf(end, from + 1);
  assert.ok(from >= 0 && to > from, start);
  return script.slice(from, to);
}
const tool = 'await import("./ocr/tesseract.esm.min.js")';
const assistant = src("assistant");
assert.ok(assistant.includes(tool));

export const paperOf = (...texts) => ({
  id: 7,
  title: "Paper",
  file: {},
  parts: texts.map((text, i) => ["Page " + (i + 1), text, ""]),
  notes: [],
  marks: [],
  saved: [],
  sections: [],
  layouts: [],
});

export function desk(paper, { auto = "on", letters = [], answer } = {}) {
  const sent = [],
    toasts = [],
    drawn = [],
    moved = [];
  const state = { connected: true, paused: false, reading: null };
  const element = () => ({
    innerHTML: "",
    scrollTop: 0,
    querySelectorAll: () => [],
    insertAdjacentHTML() {},
    firstElementChild: { remove() {} },
    getBoundingClientRect: () => ({ top: 0 }),
    classList: { add() {}, remove() {}, toggle() {} },
  });
  const preferences = new Map([["margin.geminiAuto", auto]]);
  const elements = {},
    classes = new Set();
  const document = {
    querySelector: (name) =>
      /^#(?:side|enableAI|aiActivity|area|art|query|p\d+)$/.test(name)
        ? (elements[name] ??= element())
        : null,
    querySelectorAll: () => [],
    createElement: () => ({ getContext: () => ({}) }),
    body: { classList: { add: (name) => classes.add(name) } },
  };
  const Gemini = {
    active: () => state.connected,
    paused: () => state.paused,
    async research(paper, keys) {
      sent.push({ kind: "card", paper, keys });
      return {
        card: Object.fromEntries(keys.map((k) => [k, { text: "", refs: [] }])),
        quotes: [],
        brief: "",
      };
    },
    async respond(kind, settings, refs) {
      sent.push({ kind, settings, refs });
      return (
        answer?.(kind, settings, refs) || { text: "Answer", refs: [refs[0]] }
      );
    },
    async translate(text) {
      sent.push({ kind: "translate", text });
      return answer?.("translate", text) || "譯文";
    },
  };
  // Reads the pages in turn. A test can hold it to do something meanwhile.
  const ocr = async () => ({
    default: {
      createWorker: async () => ({
        async recognize() {
          await state.reading;
          return { data: { text: letters.shift() ?? "" } };
        },
        async terminate() {},
      }),
    },
  });
  const dialog = {
    open: false,
    closed: 0,
    close() {
      if (this.open) this.closed++;
      this.open = false;
    },
  };
  const api = Function(
    "document",
    "location",
    "Gemini",
    "doc",
    "d",
    "ocrTool",
    "preferences",
    "note",
    [
      src("annotations"),
      src("evidence"),
      src("translation"),
      src("records"),
      `const PaperOutline = ${between(src("outline"), "(() => {", "\n})();")}\n})();`,
      src("flow"),
      `
      const $ = q => document.querySelector(q);
      let home = false, raw = false, byPage = false, mode = 0, tab = 0, page = 0,
        size = 100, topic = "",
        picked = [], anchor = 0, selected = "",
        rawPosition = null, pinnedHeading = null, flow = { blocks: new Map() };
      const typeSettings = { size: 100 }, area = $("#area"), art = $("#art"),
        openedTranslations = new Set(), foldedTranslations = new Set(),
        Shelf = { isHome: () => home },
        Study = { briefOf: () => "", keepBrief() {} },
        I = () => "", E = s => String(s ?? ""),
        B = (icon, text, action) => "<button " + action + ">" + text + "</button>",
        hidden = () => false, narrow = () => true, mobile = () => true,
        ref = i => "p." + i, pageName = i => "p." + i,
        toast = text => note.toasts.push(text),
        save = async () => true, side = n => { if (n !== undefined) tab = n; },
        reveal = side, update = () => {}, modal = () => {},
        settingsAI = () => note.toasts.push("settings"),
        draw = () => note.drawn.push(raw ? "pdf" : "text"),
        visiblePosition = () => note.place,
        restorePosition = where => note.moved.push(where), rest = () => {},
        extract = () => ["", -1], confirm = () => true, relation = () => "",
        inkChanged = async () => true,
        Notebook = { linkedDrafts: () => [] },
        PaperFile = {
          use: (paper, work) => work({
            getPage: async () => ({
              getViewport: () => ({ width: 100, height: 100 }),
              render: () => ({ promise: Promise.resolve() }),
            }),
          }),
        };
      function readPreference(name) {
        return preferences.get(name) ?? null;
      }
      function savePreference(name, value) {
        try {
          return !!preferences.set(name, value);
        } catch {
          return false;
        }
      }
      function setTimeout() {}
      `,
      between(app, "let inkPlaces = null;", "function legacyTranslation("),
      between(app, "const fields = [", "function "),
      between(app, "// What was marked, in", "function relation()"),
      between(app, "function jump(", "function update() {"),
      assistant.replace(tool, "await ocrTool()"),
      `
      return {
        readScans, scanPages, analyzePaper, autoPaper, askAI, relatePaper,
        hasText, missingPages, aiChat, translateWithAI, aiExplain, noteAnswer,
        jump, Annotations, Evidence, aiData, aiConnection,
        auto: setAuto,
        goHome() { home = true; },
        view(value) { raw = value; },
        open(paper) { stopAI(); doc = paper; home = false; aiOpen(); },
        select(...ranges) {
          picked = ranges;
          anchor = ranges[0].i;
          selected = Annotations.quote(ranges);
        },
        about(text) { topic = text; },
        blocks(map) { flow = { blocks: map }; },
        layOut() { flow = ReadingFlow.build(doc); return [...flow.blocks.values()]; },
        panel: key => paragraphPanel(key),
        store: (key, text) => storeParagraph(flow.blocks.get(key), text, translationLanguage),
        redo: redoParagraph,
        get tab() { return tab; },
        get raw() { return raw; },
        get doc() { return doc; },
        get job() { return aiJob; },
      };`,
    ].join("\n"),
  )(
    document,
    { href: "https://example.org/public/" },
    Gemini,
    paper,
    dialog,
    ocr,
    preferences,
    {
      toasts,
      drawn,
      moved,
      place: null,
    },
  );
  // Lets a job that waits for nothing but promises come to its end.
  const settle = async () => {
    for (let n = 0; n < 60; n++)
      await new Promise((done) => setImmediate(done));
  };
  return Object.assign(Object.create(api), {
    sent,
    toasts,
    drawn,
    moved,
    dialog,
    classes,
    preferences,
    state,
    settle,
  });
}
