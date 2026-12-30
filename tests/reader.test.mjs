import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";

const src = (name) => readFileSync("public/" + name + ".js", "utf8");
function reader(translate) {
  const app = src("app");
  const doc = {
    id: 8,
    parts: [
      ["Page 1", "First sentence.\n\nThey read", ""],
      ["Page 2", "on the bus.\n\nThey read at home.\n\nFourth.", ""],
    ],
    marks: [],
    notes: [],
  };
  return Function(
    "doc",
    "Gemini",
    "setTimeout",
    [
      "translation",
      "annotations",
      "evidence",
      "records",
      "notes",
      "outline",
      "flow",
      "assistant",
    ]
      .map(src)
      .join("\n") +
      "\n" +
      app.slice(app.indexOf("let flow ="), app.indexOf("function bookmark()")) +
      app.slice(
        app.indexOf("function translationLanguageField"),
        app.indexOf("function modes()"),
      ) +
      app.slice(
        app.indexOf("function revealTranslationMark"),
        app.indexOf("function showEntry("),
      ) +
      `
      function readPreference(){}
      const preferences = {}, savePreference = (k, v) => preferences[k] = v;
      const header = {insertAdjacentHTML(_, s){this.innerHTML += s}};
      const panels = {};
      const document = {
        querySelectorAll: () => [],
        getElementById: id => id.startsWith("translation-") ?
          {insertAdjacentHTML(_, html){panels[id] = html}} : null,
      };
      const $ = name => name === "#enableAI" ? header : null, tab = 1,
        I = () => "", B = (i,t,a,c,title) => "<button>" + (t || title) + "</button>",
        E = x => x, toast = () => {}, save = () => {}, d = {open:false},
        Shelf = {isHome: () => false}, area = {scrollTop: 0}, speaker = {},
        draw = () => {}, reveal = () => {};
      let mode = 1, byPage = false, raw = false;
      flow = ReadingFlow.build(doc);
      return {
        doc, A: Annotations, blocks: [...flow.blocks.values()], queue: translationQueue,
        job: () => aiJob, clear: clearTranslationQueue, show: toggleParagraph,
        redo: redoParagraph, resume: resumeTranslation, cancel: cancelQueued,
        html: pages => {byPage = pages; return renderFlow()}, header, meter: workMeter,
        setLanguage: setTranslationLanguage, field: translationLanguageField, preferences,
        select: translateWithAI, revealMark: revealTranslationMark, panels,
      };`,
  )(
    doc,
    { active: () => true, translate, retryDelay: async () => {} },
    () => {},
  );
}
const next = () => new Promise((resolve) => setImmediate(resolve));
test("A language switch keeps old translations, their marks and selection translations separate", async () => {
  const calls = [];
  const r = reader(async (text, signal, progress, lang) => {
    calls.push([text, lang]);
    return lang === "ja" ? "最初の文。" : "Première phrase.";
  });
  const { key, source } = r.blocks[0];
  r.doc.paragraphTranslations = { [key]: { source, i: 0, text: "第一句。" } };
  assert.match(r.field(), /value="zh-TW" selected/);
  assert.doesNotMatch(r.field(false), /onchange/);
  await r.show(key);
  assert.match(r.html(false), /第一句。/);
  r.setLanguage("ja");
  assert.equal(r.preferences["margin.translationLanguage"], "ja");
  assert.match(r.field(), /value="ja" selected/);
  assert.doesNotMatch(r.html(false), /第一句。/);
  await r.show(key);
  assert.match(r.html(false), /lang="ja".*最初の文。/s);
  const block = r.html(false).match(/data-block="([^"]+)"/)[1];
  const range = { i: 0, layer: 2, block, s: 0, e: 2, t: "最初" };
  assert.ok(r.A.apply(r.doc, [range], "mint"));
  r.setLanguage("fr");
  await r.select(0, source, [
    { i: 0, layer: 1, s: 0, e: source.length, t: source },
  ]);
  assert.deepEqual(r.doc.insights.chat[0].refs, [{ i: 0, s: 0, t: source }]);
  assert.equal(r.doc.insights.chat[0].targetLanguage, "fr");
  assert.match(r.doc.insights.chat[0].q, /法文/);
  assert.equal(r.doc.insights.chat[0].a, "Première phrase.");
  assert.doesNotMatch(r.html(true), /最初の文。/);
  r.revealMark(range);
  assert.match(r.panels["translation-" + key], /日文.*ink mint.*最初/s);
  assert.match(r.field(), /value="fr" selected/);
  r.setLanguage("zh-TW");
  assert.match(r.html(false), /第一句。/);
  r.setLanguage("ja");
  assert.match(r.html(true), /ink mint.*最初/s);
  assert.deepEqual(calls, [
    [source, "ja"],
    [source, "fr"],
  ]);
});
test("Running and queued paragraphs keep the language requested before a switch", async () => {
  const sent = [];
  let finish;
  const r = reader(async (text, signal, progress, lang) => {
    sent.push(lang);
    if (sent.length === 1)
      await new Promise((resolve) => {
        finish = resolve;
      });
    return lang === "ja" ? "日本語訳" : "Traduction";
  });
  const [a, b] = r.blocks.map((x) => x.key);
  r.setLanguage("ja");
  const first = r.show(a);
  r.show(b);
  r.setLanguage("fr");
  assert.doesNotMatch(r.html(false), /等待翻譯/);
  r.show(a);
  assert.equal(r.queue.size, 2);
  finish();
  await first;
  await next();
  assert.deepEqual(sent, ["ja", "ja", "fr"]);
  assert.equal(r.queue.size, 0);
  assert.match(r.html(false), /Traduction/);
  assert.doesNotMatch(r.html(false), /日本語訳/);
  r.setLanguage("ja");
  assert.match(r.html(false), /日本語訳/);
  assert.doesNotMatch(r.html(false), /Traduction/);
});
test("Every visible paragraph has a control. Either half of a page-spanning paragraph can show its one translation", async () => {
  const sent = [];
  const r = reader(async (text) => {
    sent.push(text);
    return "他們在公車上看書。";
  });
  assert.equal(r.blocks.length, 4);
  assert.equal(r.html(false).match(/aria-label="翻譯此段"/g).length, 4);
  assert.equal(r.html(true).match(/aria-label="翻譯此段"/g).length, 5);
  assert.equal(r.html(false).match(/aria-label="朗讀原文"/g).length, 4);
  assert.equal(r.html(true).match(/aria-label="朗讀原文"/g).length, 5);
  const key = r.blocks[1].key;
  await r.show(key, 0);
  let html = r.html(true);
  assert.ok(html.includes('data-speak="' + key + '" data-layer="2"'));
  assert.equal(html.match(/aria-label="朗讀譯文"/g).length, 1);
  assert.equal(
    html.split('data-speak="' + key + '" data-layer="1"').length - 1,
    2,
  );
  assert.equal(html.match(/他們在公車上看書。/g).length, 1);
  assert.ok(html.indexOf("他們在公車上看書。") < html.indexOf("第 2 頁"));
  await r.show(key, 1);
  html = r.html(true);
  assert.ok(html.indexOf("他們在公車上看書。") > html.indexOf("Page 2"));
  assert.equal(r.html(false).match(/他們在公車上看書。/g).length, 1);
  for (const b of r.blocks.filter((b) => b.key !== key)) await r.show(b.key);
  assert.deepEqual(sent, [
    "They read on the bus.",
    "First sentence.",
    "They read at home.",
    "Fourth.",
  ]);
});
test("A queued click is never dropped or sent twice. Cancel skips just its target and meters remain monotone", async () => {
  const sent = [],
    jobs = [];
  const r = reader(
    (text, signal, progress) =>
      new Promise((resolve) => {
        sent.push(text);
        jobs.push({ resolve, progress });
      }),
  );
  const [a, b, c, d] = r.blocks.map((x) => x.key);
  const task = r.show(a);
  const observed = [r.job().value];
  jobs[0].progress(6);
  observed.push(r.job().value);
  jobs[0].progress(1);
  observed.push(r.job().value);
  assert.equal(observed[1], observed[2]);
  assert.ok(observed[0] > 0 && observed[1] > observed[0] && observed[1] < 1);
  r.show(b);
  r.show(b);
  r.show(c);
  r.show(d);
  assert.equal(r.queue.size, 3);
  assert.match(r.html(false), /等待翻譯.*0%/s);
  assert.match(r.html(true), /查看翻譯進度/);
  r.cancel(c);
  assert.equal(r.queue.size, 2);
  assert.deepEqual(sent, ["First sentence."]);
  jobs[0].resolve("第一句。");
  await task;
  await next();
  assert.equal(r.job().translationKey, b);
  jobs[1].resolve("他們在公車上看書。");
  await next();
  jobs[2].resolve("第四句。");
  await next();
  assert.equal(r.job(), null);
  assert.equal(r.queue.size, 0);
  assert.deepEqual(sent, [
    "First sentence.",
    "They read on the bus.",
    "Fourth.",
  ]);
  assert.match(r.header.innerHTML, /100%/);
  assert.equal(Object.keys(r.doc.paragraphTranslations).length, 3);
});
test("A quota response suspends outstanding paragraphs without attempting them, and manual resume works", async () => {
  let calls = 0;
  const r = reader(async () => {
    if (!calls++) throw Object.assign(Error("額度不足"), { code: "QUOTA" });
    return "第二段。";
  });
  const [a, b] = r.blocks.map((x) => x.key);
  const task = r.show(a);
  r.show(b);
  await task;
  await next();
  assert.equal(calls, 1);
  assert.equal(r.queue.size, 0);
  assert.equal(r.doc.translationDrafts[b].issue, "額度不足");
  assert.doesNotMatch(r.html(false), /aria-valuenow="100"/);
  await r.resume(b);
  assert.equal(r.doc.paragraphTranslations[b].text, "第二段。");
  assert.equal(calls, 2);
});
test("A failed retranslation leaves the existing text intact. Successful rewording keeps marked older text separately", async () => {
  let n = 0;
  const r = reader(async () => {
    if (!n++) throw Object.assign(Error("無回應"), { code: "BLOCKED" });
    return "這是第一句話。";
  });
  const key = r.blocks[0].key;
  r.doc.paragraphTranslations = {
    [key]: { source: r.blocks[0].source, i: 0, text: "第一個句子。" },
  };
  const range = { i: 0, layer: 2, block: key, s: 3, e: 5, t: "句子" };
  r.A.toggleFormat(r.doc, [range], "bold");
  r.A.toggleFormat(r.doc, [range], "underline");
  r.A.apply(r.doc, [range], "mint");
  r.doc.notes = [
    { i: 0, t: "筆記", quote: range.t, ranges: [structuredClone(range)] },
  ];
  await r.show(key);
  await r.redo(key);
  assert.ok(r.A.valid(r.doc, range));
  assert.match(r.html(false), /重試翻譯/);
  await r.resume(key);
  assert.equal(r.doc.paragraphTranslations[key].text, "這是第一句話。");
  assert.equal(r.doc.paragraphTranslations[range.block].owner, key);
  assert.ok(r.A.valid(r.doc, range));
  assert.ok(r.A.valid(r.doc, r.doc.notes[0].ranges[0]));
  assert.match(r.html(false), /ink mint ink-bold ink-underline has-note/);
  assert.match(r.html(false), /保有標記的先前譯文/);
});
test("Shared processing bar presents both endpoints and identifies estimates with accessible values", () => {
  const { meter } = reader(async () => "");
  for (const n of [0, 0.15, 0.5, 0.99999, 1]) {
    const v = n === 1 ? 100 : Math.min(99, Math.round(100 * n));
    const html = meter("處理中", n, { estimated: true });
    assert.ok(html.includes('aria-valuenow="' + v + '"'));
    assert.ok(html.includes("width:" + v + "%"));
    assert.ok(html.includes(">" + (v > 0 && v < 100 ? "約 " : "") + v + "%<"));
    assert.doesNotMatch(html, /indeterminate/);
  }
});
test("The papers wait for all scripts. While an earlier version is open in another tab, the page says so and does not look busy", async () => {
  const app = src("app"),
    start = app.slice(
      app.indexOf("async function connect("),
      app.indexOf("queueMicrotask(startLibrary)"),
    );
  // The browser can tell about the other tab before or after 180 ms.
  for (const early of [true, false]) {
    const busy = new Set(),
      said = [];
    let later, blocked, open, loaded;
    const begin = Function(
      "Catalog",
      "setTimeout",
      "clearTimeout",
      "localTask",
      "Shelf",
      "document",
      `let db = null, translationLanguage;
      const nothing = () => null, readPreference = nothing,
        savePreference = nothing, updateProfileTitle = nothing,
        aiLabel = nothing, adoptWorks = nothing, repairLibrary = nothing,
        Translation = {language: nothing}, location = {search: ""};
      ${start}
      return startLibrary`,
    )(
      {
        open(current, tell) {
          blocked = tell;
          return new Promise((done) => (open = done));
        },
      },
      (fn) => (later = fn),
      () => (later = null),
      (id) => {
        const end = () => busy.delete(id);
        busy.add(id);
        return { stop: end, done: end };
      },
      {
        init() {},
        message: (text) => said.push(text),
        refresh: async () => said.push("the papers"),
      },
      { addEventListener: (type, ready) => (loaded = ready) },
    );
    const started = begin();
    // The backup and other parts, which the papers need, are still missing.
    await new Promise(setImmediate);
    assert.equal(open, undefined);
    loaded();
    await new Promise(setImmediate);
    if (!early) later();
    assert.equal(busy.size, early ? 0 : 1);
    blocked();
    later?.();
    assert.equal(busy.size, 0);
    assert.deepEqual(said, [
      "請先關閉其他開著舊版網站的分頁，論文會自動載入。",
    ]);
    // The other tab was closed.
    open({});
    await started;
    assert.equal(said.at(-1), "the papers");
    assert.equal(busy.size, 0);
  }
});
