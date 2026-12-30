import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { desk, paperOf } from "./assistant.mjs";
import { paper as typesetPaper, tools } from "./typeset.mjs";

const words = "People read papers with a pen in their hand.";
// Keeps the recognition of letters waiting until the test goes on.
function hold(tab) {
  let go;
  tab.state.reading = new Promise((done) => (go = done));
  return go;
}

test("Reading a scan by hand never sends anything to Gemini", async () => {
  for (const auto of ["on", "off"])
    for (const paused of [false, true])
      for (const complete of [false, true]) {
        const tab = desk(paperOf("", "", "A page that has its own text"), {
          auto,
          letters: [words, "More words"],
        });
        tab.state.paused = paused;
        const card = { 0: { text: "My own words", refs: [] } };
        if (complete) tab.doc.insights = { fields: card, chat: [], complete };
        await tab.readScans();
        await tab.settle();
        const name = [auto, paused, complete].join();
        assert.deepEqual(tab.sent, [], name);
        assert.equal(tab.doc.parts[0][1], words, name);
        // The reader learns how to go on, unless there is a card already.
        assert.match(tab.toasts.at(-1), /已辨識 2 頁文字。/);
        assert.equal(/分析這篇論文/.test(tab.toasts.at(-1)), !complete, name);
        if (complete) assert.equal(tab.doc.insights.fields, card);
      }
  const alone = desk(paperOf(""), { letters: [words] });
  alone.state.connected = false;
  alone.open(alone.doc);
  await alone.readScans();
  assert.equal(alone.toasts.at(-1), "已辨識 1 頁文字。");
});
test("A scan is read and sent by itself only while the reader still allows it", async () => {
  const start = (auto = "on") => {
    const tab = desk(paperOf("", ""), { auto, letters: [words, words] });
    const go = hold(tab);
    tab.autoPaper();
    return { tab, go };
  };
  const usual = start();
  assert.equal(usual.tab.job.kind, "ocr");
  usual.go();
  await usual.tab.settle();
  assert.deepEqual(
    usual.tab.sent.map((job) => job.kind),
    ["card"],
  );
  assert.equal(start("off").tab.job, null);
  for (const [name, change] of [
    ["switched off", (tab) => tab.auto(false)],
    ["used up", (tab) => (tab.state.paused = true)],
    ["disconnected", (tab) => (tab.state.connected = false)],
    ["back in the library", (tab) => tab.goHome()],
    ["card made in the meantime", (tab) => (tab.aiData().complete = true)],
  ]) {
    const { tab, go } = start();
    await tab.settle();
    change(tab);
    go();
    await tab.settle();
    assert.deepEqual(tab.sent, [], name);
    // The recognised text is worth keeping in any case.
    assert.equal(tab.doc.parts[1][1], words, name);
  }
  // Another paper is open by the time the first one has been read.
  const { tab, go } = start("on"),
    first = tab.doc,
    own = "The second paper has a text of its own.";
  await tab.settle();
  tab.auto(false);
  tab.open({ ...paperOf(own), id: 8 });
  go();
  await tab.settle();
  assert.deepEqual(tab.sent, []);
  assert.equal(first.parts[0][1], "");
  assert.equal(tab.doc.parts[0][1], own, "nothing goes into the second paper");
  assert.ok(!first.ocrDone, "the scan of the first paper is not finished");
  assert.ok(!tab.doc.ocrDone, "nor did the second one have a scan");
  assert.equal(usual.tab.doc.ocrDone, true);
});
test("A reader who asks for a card gets it, whatever the switch says", async () => {
  const tab = desk(paperOf("", ""), { auto: "off", letters: [words, words] });
  tab.state.paused = true;
  await tab.analyzePaper(true);
  assert.deepEqual(
    tab.sent.map((job) => job.kind),
    ["card"],
  );
});
test("Every page either has text or can be recognised", () => {
  for (const [length, has] of [
    [0, false],
    [7, false],
    [8, true],
    [9, true],
  ]) {
    const tab = desk(paperOf("  " + "a".repeat(length) + " "));
    assert.equal(tab.hasText(), has, String(length));
    assert.deepEqual(tab.missingPages(), has ? [] : [0], String(length));
  }
});
test("Recognition never replaces words with nothing, and marks stay on their words", async () => {
  const paper = paperOf("摘要", "圖一", "12");
  const range = (i, t, s = 0) => ({ i, layer: 1, s, e: s + t.length, t });
  paper.marks = [
    { i: 0, t: "摘要", ranges: [range(0, "摘要")] },
    { i: 1, t: "圖一", ranges: [range(1, "圖一")] },
  ];
  paper.notes = [{ i: 2, t: "note", quote: "12", ranges: [range(2, "12")] }];
  const layouts = [{ start: 0 }, { start: 0 }, { start: 0 }];
  paper.layouts = [...layouts];
  const tab = desk(paper, {
    letters: [" \n ", "這一頁的 圖一 是閱讀流程", "12 of 12"],
  });
  await tab.readScans();
  // Nothing was read here, so everything is as it was.
  assert.equal(paper.parts[0][1], "摘要");
  assert.equal(paper.layouts[0], layouts[0]);
  assert.ok(tab.Annotations.valid(paper, paper.marks[0].ranges[0]));
  assert.deepEqual(Object.keys(paper.ocrPages), ["1", "2"]);
  // The words stand at another place now, and the mark goes along.
  assert.equal(paper.parts[1][1], "這一頁的 圖一 是閱讀流程");
  assert.deepEqual(paper.marks[1].ranges, [range(1, "圖一", 5)]);
  // Here the old place is still right, although the words come twice.
  assert.deepEqual(paper.notes[0].ranges, [range(2, "12")]);
  assert.equal(tab.toasts.at(-1).slice(0, 10), "已辨識 2 頁文字。");
  const blank = desk(paperOf("", "7"), { letters: ["", "7"] });
  await blank.readScans();
  assert.equal(
    blank.toasts.at(-1),
    "這些頁面沒有辨識出文字，原本的內容沒有改變。",
  );
  assert.equal(blank.doc.parts[1][1], "7");
});
test("When a scan is ready, open windows and panels stay open", async () => {
  const start = async (change) => {
    const tab = desk(paperOf("", ""), { letters: [words, words] });
    const go = hold(tab),
      reading = tab.readScans();
    await tab.settle();
    change(tab);
    go();
    await reading;
    assert.equal(tab.doc.parts[1][1], words);
    return tab;
  };
  // The reader went to the library and is changing a folder there.
  const library = await start((tab) => {
    tab.goHome();
    tab.dialog.open = true;
  });
  assert.equal(library.dialog.open, true);
  assert.deepEqual(library.drawn, []);
  // A window over the paper: the text is there, and the window stays.
  const window = await start((tab) => (tab.dialog.open = true));
  assert.equal(window.dialog.closed, 0);
  assert.deepEqual(window.drawn, ["text"]);
  // The same window over the PDF, which stays the PDF.
  const pdf = await start((tab) => {
    tab.view(true);
    tab.dialog.open = true;
  });
  assert.equal(pdf.dialog.closed, 0);
  assert.deepEqual(pdf.drawn, []);
  assert.equal(pdf.raw, true);
  // Without a window the reader sees the new text instead of the scan.
  const scan = await start((tab) => tab.view(true));
  assert.equal(scan.raw, false);
  assert.deepEqual(scan.drawn, ["text"]);
  // No panel was closed on a small screen in any of these cases.
  for (const tab of [library, window, pdf, scan])
    assert.deepEqual([...tab.classes], []);
  // Moving to a page closes them, as before.
  scan.dialog.open = true;
  scan.jump(1);
  assert.equal(scan.dialog.closed, 1);
  assert.deepEqual([...scan.classes], ["hideleft", "hideright"]);
});

// The window for the connection, without the rest of the page.
function connectionWindow(connected = false, choice = null) {
  const source = readFileSync("public/gemini.js", "utf8"),
    choices = new Map(
      choice === null ? [] : [["margin.geminiRemember", choice]],
    ),
    seen = { windows: [], toasts: [], queue: [], drawn: 0, home: 0 },
    page = { raw: false, atHome: false, mode: 0 },
    fields = {
      "#gemKey": { value: "", isConnected: true, focus() {} },
      "#freeCheck": { checked: true },
      "#rememberKey": { checked: false },
      "#setupActions": {},
    };
  const d = {
    open: false,
    className: "",
    addEventListener() {},
    close: () => (d.open = false),
  };
  let changed;
  const Gemini = {
    direct: true,
    stores: true,
    active: () => connected,
    remembered: () => true,
    watch: (fn) => (changed = fn),
    forget: () => (connected = false),
    async connect(key, free, signal, remember) {
      connected = true;
      return !!remember && this.stores;
    },
  };
  const api = Function(
    "Gemini",
    "d",
    "seen",
    "page",
    "fields",
    "choices",
    `
    let aiEnabled = Gemini.active(), aiPending = null, aiSetupError = "",
      aiJob = null, aiError = "", doc = {}, raw = false, mode = 0;
    const I = () => "", E = String, B = (icon, text) => "<button>" + text + "</button>",
      $ = name => fields[name], Shelf = { isHome: () => page.atHome, changed: () => seen.home++ },
      modal = (title, html) => { seen.windows.push(html); d.open = true; },
      toast = text => seen.toasts.push(text), autoOn = () => true, aiLabel = () => {},
      translationLanguageField = () => "", aiActivity = () => "", side = () => {},
      refreshAssistant = () => {}, draw = () => seen.drawn++, stopAI = () => {},
      visiblePosition = () => null, restorePosition = () => {}, autoPaper = () => {},
      clearTranslationQueue = text => seen.queue.push(text), aiUpdate = () => {},
      aiProgress = () => {}, oldCache = () => {}, navigator = {}, caches = {
        keys: async () => [] },
      readPreference = name => choices.get(name) ?? null,
      savePreference = (name, value) => choices.set(name, value),
      aiRun = async (kind, work) => { await work({}); return true; };
    ${source.slice(source.indexOf("function aiActions()"))}
    return { settingsAI, disableAI, activateAI, get on() { return aiEnabled; } };`,
  )(Gemini, d, seen, page, fields, choices);
  return Object.assign(Object.create(api), {
    seen,
    page,
    fields,
    choices,
    dialog: d,
    Gemini,
    change(value) {
      connected = value;
      changed();
    },
  });
}
test("The window says what Google does with the text, before and after connecting", () => {
  const use = "Google 會用免費版收到的內容改進產品";
  for (const connected of [false, true]) {
    const tab = connectionWindow(connected);
    tab.settingsAI();
    const [html] = tab.seen.windows,
      at = html.indexOf(use);
    assert.equal(html.split(use).length, 2);
    // Google treats the free tier differently in these places.
    assert.match(html.slice(at), /^[^。]*歐洲經濟區、瑞士和英國的使用者除外/);
    assert.match(html, /還沒公開或需要保密的論文，請不要使用 AI 功能。/);
    if (connected) continue;
    // Whoever connects has it in front of the box to agree and the button.
    const agree = html.indexOf('id="freeCheck"');
    assert.ok(html.indexOf('id="gemKey"') < at && at < agree);
    assert.ok(agree < html.indexOf("驗證並連接 Gemini"));
    assert.match(html.slice(agree), /^[^/]*也了解上面的資料用途/);
  }
});
test("Whoever connects for the first time chooses to be remembered, and later the choice is known", async () => {
  const box = (tab) =>
    tab.seen.windows
      .at(-1)
      .match(/id="rememberKey" type="checkbox"( checked)?/);
  for (const [choice, checked] of [
    [null, false],
    ["off", false],
    ["on", true],
  ]) {
    const tab = connectionWindow(false, choice);
    tab.settingsAI();
    assert.equal(!!box(tab)[1], checked, String(choice));
  }
  const tab = connectionWindow();
  for (const checked of [true, false]) {
    tab.settingsAI();
    tab.fields["#gemKey"].value = "a key";
    tab.fields["#rememberKey"].checked = checked;
    await tab.activateAI();
    assert.equal(tab.seen.toasts.at(-1), "已連接 Gemini 3.5 Flash-Lite。");
    tab.disableAI();
    tab.settingsAI();
    assert.equal(!!box(tab)[1], checked);
  }
  // This browser does not store the key, and the reader is told.
  tab.Gemini.stores = false;
  tab.fields["#gemKey"].value = "a key";
  tab.fields["#rememberKey"].checked = true;
  await tab.activateAI();
  assert.match(tab.seen.toasts.at(-1), /無法記住金鑰，所以只在這個分頁有效/);
});
test("When another tab disconnects, this one shows it and forgets what was waiting", () => {
  const tab = connectionWindow(true);
  tab.settingsAI();
  tab.change(false);
  assert.equal(tab.on, false);
  assert.match(tab.seen.queue[0], /翻譯已暫停/);
  assert.equal(tab.seen.drawn, 1);
  assert.match(tab.seen.windows.at(-1), /id="gemKey"/);
  // A key that is being typed here stays, whatever happens elsewhere.
  tab.fields["#gemKey"].value = "half a key";
  const windows = tab.seen.windows.length;
  tab.change(true);
  assert.equal(tab.on, true);
  assert.equal(tab.seen.windows.length, windows);
  assert.equal(tab.seen.queue.length, 1);
  tab.page.atHome = true;
  tab.change(false);
  assert.equal(tab.seen.home, 1);
  assert.equal(tab.seen.drawn, 2);
});
test("The switch for automatic cards follows the other tabs, and counts here in any case", () => {
  const tab = desk(paperOf(words), { auto: "off" });
  tab.autoPaper();
  assert.equal(tab.job, null);
  // Turned on elsewhere.
  tab.preferences.set("margin.geminiAuto", "on");
  tab.autoPaper();
  assert.equal(tab.job.kind, "card");
  // Turned off here, although this browser cannot store it.
  const full = desk(paperOf(words), { auto: "on" });
  full.preferences.set = () => {
    throw new Error("full");
  };
  full.auto(false);
  full.autoPaper();
  assert.equal(full.job, null);
  assert.match(full.toasts.at(-1), /只在這個分頁有效/);
});

test("An answer about a research interest of any length is shown, with what it was based on", async () => {
  const ask = async (topic) => {
    const tab = desk(paperOf(words.repeat(20)));
    tab.about(topic);
    await tab.relatePaper();
    await tab.settle();
    return { tab, sent: tab.sent[0].settings.focus, html: tab.aiConnection() };
  };
  const letters = "Blinking while reading. ".repeat(40);
  for (const length of [1, 399, 400, 401, 900]) {
    const { sent, html } = await ask(letters.slice(0, length));
    assert.equal(sent, letters.slice(0, Math.min(400, length)));
    assert.match(html, /延伸想法.*Answer/s, String(length));
    assert.equal(/只用了前 400 字/.test(html), length > 400, String(length));
  }
  // Half a character would be refused or shown as a strange sign.
  const { tab, sent, html } = await ask("眼".repeat(399) + "👁" + "睛");
  assert.equal(sent, "眼".repeat(399));
  assert.match(html, /延伸想法/);
  // Another interest needs another answer.
  tab.about("Something else");
  assert.doesNotMatch(tab.aiConnection(), /延伸想法/);
  assert.match(tab.aiConnection(), /分析與論文的關聯/);
});
test("The form tells how long a research interest can be", () => {
  const app = readFileSync("public/app.js", "utf8"),
    from = app.indexOf("function topicCount("),
    topicCount = Function(
      "topicLimit",
      app.slice(from, app.indexOf("const glossary")) + "return topicCount",
    )(400);
  assert.equal(topicCount(""), "還可以輸入 400 字。");
  assert.equal(topicCount("a".repeat(400)), "還可以輸入 0 字。");
  assert.match(topicCount("a".repeat(401)), /最多 400 字，現在有 401 字/);
  // A longer one is refused with this message, instead of being cut in silence.
  assert.match(
    app,
    /nextTopic\.length > topicLimit\)\s+throw Error\(topicCount\(nextTopic\)\)/,
  );
});
test("A question after a long translation keeps what belongs to it", async () => {
  const long = "They looked at the page and then at the clock. ".repeat(90),
    tab = desk(paperOf(long, "Then the readers slept. " + words.repeat(3))),
    [whole] = [{ i: 0, layer: 1, s: 0, e: long.trimEnd().length }].map((r) => ({
      ...r,
      t: long.slice(r.s, r.e),
    }));
  tab.layOut();
  tab.select(whole);
  await tab.translateWithAI(0, whole.t, [whole]);
  await tab.settle();
  assert.deepEqual(tab.aiData().chat[0].refs, [{ i: 0, s: 0, t: whole.t }]);
  assert.equal(tab.aiData().chat[0].loose, undefined);
  // An answer kept by an earlier version may name a place that is gone.
  tab.aiData().chat[0].refs.push({ i: 1, s: 3, t: "not there" });
  tab.askAI("那後來呢？ Then the readers slept");
  await tab.settle();
  const { refs, settings } = tab.sent.at(-1);
  assert.match(settings.prior, /翻譯/);
  assert.ok(
    refs.findIndex((r) => r.i === 1) < refs.findIndex((r) => r.t === whole.t),
  );
  assert.equal(refs.at(-1).t, whole.t);
  assert.ok(!refs.some((r) => r.t === "not there"));
});
test("A paragraph that was translated in two halves shows both, and the rest can be added", async () => {
  // Two pages of a typeset paper. The paragraph in question is on both of them.
  const { PaperOutline } = tools(),
    read = await PaperOutline.read(typesetPaper().reader(), null),
    tab = desk({ ...paperOf(), ...structuredClone(read) }, { auto: "off" }),
    block = tab.layOut().find((b) => b.source.startsWith("Forty")),
    { key, source, spans } = block,
    [one, two] = spans.map(({ i, s, text }) => ({
      name: "b" + i + "_" + s,
      item: { source: text, i, history: [] },
    }));
  assert.equal(one.name, key);
  const names = (html) =>
    [...html.matchAll(/data-block="([^"]+)"/g)].map((m) => m[1]);
  // Nothing yet, then only the second half, then both of them.
  assert.doesNotMatch(tab.panel(key), /class="zh"/);
  tab.doc.paragraphTranslations = {
    [two.name]: { ...two.item, text: "後半段譯文" },
  };
  let html = tab.panel(key);
  assert.deepEqual(names(html), [two.name]);
  assert.match(html, /data-p="1"[^>]*>後半段譯文/);
  assert.match(html, /翻譯整段/);
  assert.doesNotMatch(html, /重新翻譯/);
  tab.doc.paragraphTranslations[one.name] = { ...one.item, text: "前半段譯文" };
  html = tab.panel(key);
  assert.deepEqual(names(html), [one.name, two.name]);
  assert.match(html, /重新翻譯/);
  assert.doesNotMatch(html, /翻譯整段|先前的譯文/);
  // The whole paragraph is translated anew. What is marked in the old
  // translations can still be opened, and nothing else of them is shown.
  tab.doc.marks.push({
    i: 1,
    t: "後半",
    color: "mint",
    ranges: [{ i: 1, layer: 2, block: two.name, s: 0, e: 2, t: "後半" }],
  });
  await tab.redo(key);
  await tab.settle();
  assert.deepEqual(
    tab.sent.filter((x) => x.kind === "translate").map((x) => x.text),
    [source],
  );
  html = tab.panel(key);
  assert.deepEqual(names(html), [key, two.name]);
  assert.match(html, /保有標記的先前譯文/);
  assert.match(html, /<mark[^>]* mint[^>]*>後半<\/mark>/);
  assert.equal(tab.doc.paragraphTranslations[key].text, "譯文");
});
test("A translation of words that are no longer in the paragraph is kept as an earlier one", async () => {
  const { PaperOutline } = tools(),
    read = await PaperOutline.read(typesetPaper().reader(), null),
    tab = desk({ ...paperOf(), ...structuredClone(read) }),
    block = tab.layOut().find((b) => b.source.startsWith("Figure 1")),
    { i, s } = block,
    name = "b" + i + "_" + (s - 5);
  tab.doc.paragraphTranslations = {
    [name]: {
      source: "Words of the drawing",
      text: "圖中文字",
      i,
      history: [],
    },
  };
  // As long as there is nothing better, it stands where a translation stands.
  let html = tab.panel(block.key);
  assert.match(html, /圖中文字/);
  assert.match(html, /翻譯整段/);
  assert.doesNotMatch(html, /先前的譯文/);
  // The first sentence of the paragraph has a translation of its own.
  tab.doc.paragraphTranslations["b" + i + "_" + s] = {
    source: block.source.slice(0, 60),
    text: "圖一",
    i,
    history: [],
  };
  html = tab.panel(block.key);
  assert.match(html, /圖一[\s\S]*先前的譯文[\s\S]*圖中文字[\s\S]*翻譯整段/);
  // And so it does when the whole paragraph has one.
  tab.store(block.key, "圖一：學生記得什麼");
  html = tab.panel(block.key);
  assert.match(
    html,
    /圖一：學生記得什麼[\s\S]*先前的譯文[\s\S]*圖中文字[\s\S]*重新翻譯/,
  );
});
test("Text of a translation leads to the paragraph that was translated, or to no source at all", async () => {
  const paper = paperOf(
    "Ears moved when people listened to music.\n\nTwenty students took part in the",
    "second study at their school.\n\nMusic was played for an hour.",
  );
  const start = (change = () => {}) => {
    const tab = desk(structuredClone(paper));
    const blocks = tab.layOut();
    const students = blocks.find((b) => b.source.startsWith("Twenty"));
    assert.equal(students.spans.length, 2);
    const { key, source } = students,
      text = "有二十名學生參加了第二個研究。";
    const all = (tab.doc.paragraphTranslations = {
      [key]: { source, text, i: 0, owner: key },
      [key + "_ja"]: { source, text: "二十人の学生", i: 0, owner: key },
      [key + "_old0"]: { source, text: "廿位學生", i: 0, owner: key },
    });
    tab.doc.parts[1][2] = "舊版整頁譯文：學生";
    change(tab, all, key);
    const pick = (block, t, i = 0) => {
      const s = (block ? all[block].text : tab.doc.parts[i][2]).indexOf(t);
      return { i, layer: 2, s, e: s + t.length, t, ...(block && { block }) };
    };
    return { tab, key, pick, students };
  };
  const both = [
    { i: 0, s: 43, t: "Twenty students took part in the" },
    { i: 1, s: 0, t: "second study at their school." },
  ];
  const translated = async ({ tab }, ...ranges) => {
    tab.select(...ranges);
    await tab.translateWithAI(0, tab.Annotations.quote(ranges), ranges);
    await tab.settle();
    return tab.aiData().chat[0];
  };
  const explained = async ({ tab }, ...ranges) => {
    tab.select(...ranges);
    tab.aiExplain();
    await tab.settle();
    return {
      refs: tab.sent.at(-1).refs,
      ...{ loose: tab.aiData().chat[0].loose },
    };
  };
  // In every language, and in a wording that was replaced later.
  for (const [name, text] of [
    ["", "有二十名學生"],
    ["_ja", "学生"],
    ["_old0", "廿位"],
  ])
    for (const run of [translated, explained]) {
      const place = start(),
        { refs, loose } = await run(place, place.pick(place.key + name, text));
      assert.deepEqual(refs, both, run.name + name);
      assert.equal(loose, undefined);
    }
  // Translations of the first version did not say which paragraph they are of.
  const old = start((tab, all, key) => delete all[key].owner);
  assert.deepEqual(
    (await translated(old, old.pick(old.key, "學生"))).refs,
    both,
  );
  // Two paragraphs with the same words: the name of the paragraph decides.
  for (const owner of [undefined, "b0_30"]) {
    const twice = desk(
      paperOf("Thank you for reading.\n\nBye.\n\nThank you for reading."),
    );
    twice.layOut();
    twice.doc.paragraphTranslations = {
      b0_30: { source: "Thank you for reading.", text: "謝謝", i: 0, owner },
    };
    const range = { i: 0, layer: 2, block: "b0_30", s: 0, e: 2, t: "謝謝" },
      { refs } = await translated({ tab: twice }, range);
    assert.deepEqual(refs, [{ i: 0, s: 30, t: "Thank you for reading." }]);
  }
  // The paragraph is another one now, or the whole page was translated at once.
  const changed = start(
    (tab, all, key) => (all[key].source = "Fifty students"),
  );
  for (const place of [changed, start()]) {
    const range =
        place === changed
          ? place.pick(place.key, "學生")
          : place.pick("", "學生", 1),
      answer = await translated(place, range);
    assert.deepEqual([answer.refs, answer.loose], [[], true]);
    assert.match(place.tab.aiChat(), /所以沒有標出處/);
    await place.tab.noteAnswer(0);
    assert.match(place.tab.doc.notes[0].t, /不一定是出處：無$/);
    // To explain it, Gemini still gets the most similar passages.
    const { refs, loose } = await explained(place, range);
    assert.ok(refs.length > 0 && loose);
    assert.match(place.tab.aiChat(), /下面是相關的段落，請自行核對/);
    await place.tab.noteAnswer(0);
    assert.deepEqual(place.tab.doc.notes[0].ranges, []);
    assert.match(place.tab.doc.notes[0].t, /不一定是出處：p\./);
  }
  // A selection over several paragraphs keeps the source of each of them.
  const mixed = start(),
    first = { i: 0, layer: 1, s: 0, e: 4, t: "Ears" },
    answer = await translated(mixed, first, mixed.pick(mixed.key, "二十名"));
  assert.deepEqual(answer.refs, [{ i: 0, s: 0, t: "Ears" }, ...both]);
  assert.equal(answer.loose, undefined);
  await mixed.tab.noteAnswer(0);
  assert.equal(mixed.tab.doc.notes[0].ranges.length, 3);
  assert.match(mixed.tab.doc.notes[0].t, /依據：p\.0、p\.0、p\.1$/);
});
