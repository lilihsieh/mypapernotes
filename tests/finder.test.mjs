import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { between } from "./assistant.mjs";
import { memory, rows } from "./database.mjs";

// The part of the page that decides which papers of a folder are used.
const script = readFileSync("public/finder.js", "utf8");
function folder(count) {
  const papers = Array.from({ length: count }, (_, n) => ({
    id: n + 1,
    title: "Paper " + (n + 1),
    lastOpened: 1000 + n,
  }));
  const contents = {
    papers: [...papers, { id: 999, title: "Not in it", lastOpened: 5000 }],
    folders: [{ id: 7, name: "Topic", paperIds: papers.map((p) => p.id) }],
  };
  const api = Function(
    "Shelf",
    "E",
    "I",
    between(script, "  function membersOf(", "  async function loadSeeds(") +
      between(script, "  function startingPapers(", "  function picker(") +
      "return { partOf, membersKey, startingPapers, atOnce };",
  )(
    { contents: () => contents },
    (text) => text,
    () => "",
  );
  const view = { ref: 7, part: 0, seeds: [], missing: [] };
  return {
    papers,
    view,
    key: () => api.membersKey(view),
    used: () => api.partOf(view).map((p) => p.id),
    text: () => {
      view.seeds = api.partOf(view);
      return api.startingPapers(view);
    },
  };
}
test("A folder starts from the twenty papers that were read last, and says so", () => {
  for (const [count, used] of [
    [2, 2],
    [19, 19],
    [20, 20],
    [21, 20],
    [45, 20],
  ]) {
    const f = folder(count);
    assert.equal(f.used().length, used);
    assert.equal(f.used()[0], count, "the paper that was read last");
    const text = f.text(),
      summary = text.match(/<summary>(.*?)<\/summary>/s)[1];
    assert.match(summary, new RegExp("以 " + used + " 篇論文為起點"));
    assert.equal(summary.includes("資料夾共有 " + count + " 篇"), count > 20);
    assert.equal(text.includes("data-part"), count > 20);
  }
  // The other papers can be chosen as well.
  const f = folder(45),
    all = [0, 1, 2].flatMap((part) => {
      f.view.part = part;
      return f.used();
    });
  assert.equal(new Set(all).size, 45);
  assert.match(f.text(), /value="2" selected>第 41 到 45 篇/);
});
test("Reading another paper asks again only when other papers would be used", () => {
  // Paper 1 is the oldest of them, and is not among the twenty.
  const large = folder(21),
    before = large.key();
  assert.ok(!large.used().includes(1));
  large.papers[20].lastOpened = 9000;
  assert.equal(large.key(), before, "the same papers in another order");
  large.papers[0].lastOpened = 9999;
  assert.ok(large.used().includes(1));
  assert.notEqual(large.key(), before);
  const small = folder(20),
    whole = small.key();
  small.papers[0].lastOpened = 9999;
  assert.equal(small.key(), whole);
});

// ---- Which published work a PDF is. A library with the real code that stores
// papers and the parts of the page that recognise, import and remove them. The
// databases on the internet are a list of works here.
const src = (name) => readFileSync("public/" + name + ".js", "utf8"),
  app = src("app"),
  shelf = src("shelf");
async function library({ idb = memory(), preferences = new Map() } = {}) {
  const seen = { asked: [], recognised: [], toasts: [], drawn: [], seeds: 0 },
    works = new Map(),
    dialogs = [],
    names = {
      E: String,
      I: () => "",
      $: () => ({ replaceChildren() {}, isConnected: true }),
      d: { open: true, close() {} },
      art: { replaceChildren() {} },
      modal: (title, text) => (seen.window = title + "\n" + text),
      toast: (text) => seen.toasts.push(text),
      localTask: () => ({ step() {}, stop() {}, done() {} }),
      indexedDB: idb,
      readPreference: (key) => preferences.get(key) ?? null,
      savePreference: (key, value) => preferences.set(key, value),
      // A PDF is only its text here.
      PaperFile: {
        close() {},
        load: (file) => ({
          promise: (async () => ({
            text: (await file.text()).split("\n").slice(1, -1).join("\n"),
            numPages: 1,
            getMetadata: async () => ({ info: {} }),
            destroy: async () => {},
          }))(),
          incomplete: !!seen.incomplete,
        }),
      },
      PaperOutline: {
        titleOf: (stored, { title }) => title || stored || "",
        authorOf: (stored) => stored || "",
        version: 4,
        read: async (text) => ({
          parts: [["Page 1", text.text, ""]],
          sections: [],
          layouts: [],
        }),
      },
      Versions: { remember() {} },
      Notebook: { forget() {} },
      Finder: {},
      form: (...args) => dialogs.push(args),
      complete: () => {},
      imported() {},
      openDoc() {},
      showPDF() {},
      settingsAI() {},
      aiEnabled: true,
      aiJob: null,
      views: new Map(),
      create: (key) => ({ key, kind: key.split(":")[0], picking: null }),
      redraw: ({ busy, picking }) => seen.drawn.push([!!busy, !!picking]),
      loadSeeds: () => seen.seeds++,
    };
  const api = await Function(
    ...Object.keys(names),
    src("catalog") +
      src("related") +
      src("records") +
      src("backup") +
      `let db, doc = null, flow, list = { papers: [], folders: [], wishes: [] };
      const store = () => db.transaction("docs").objectStore("docs");
      const Shelf = {
        contents: () => list,
        changed() {},
        imported() {},
        isHome: () => true,
        async refresh() {
          const { summaries, folders, wishes } = await Catalog.browse(db);
          list = { papers: summaries, folders, wishes };
        },
      };` +
      src("study") +
      "let view = null, owned = new Map(), wished = new Map();" +
      between(
        script,
        "  // The papers that were opened from here last",
        "  // Every view has a name",
      ) +
      between(
        script,
        "  // A paper is recognised once.",
        "  function membersOf(",
      ) +
      between(
        script,
        "  async function pick(",
        "  // Puts a paper that has no",
      ) +
      between(app, "async function adoptWorks() {", "// Only Safari stored") +
      between(app, "async function importPapers(", "// Only the page in view") +
      `const removal = (() => { let papers = list.papers, state = {}, id = 0;` +
      between(shelf, "  function removeDoc(", "  const checked = ") +
      `return (id) => { papers = list.papers; removeDoc(id); }; })();
      Object.assign(Finder, { expected, arrived, forget });
      return (async () => {
        db = await Catalog.open(null);
        await Shelf.refresh();
        return { Catalog, Related, Shelf, Study, MarginBackup, db, views,
          recognise, pick, expect, adoptWorks, importPapers, removeDoc: removal,
          mine: (w) => (lookThrough(), ownId(w)) };
      })();`,
  )(...Object.values(names));
  Object.assign(api.Related, {
    async one(key) {
      seen.asked.push(key);
      return works.get(key) || null;
    },
    async identify(paper) {
      seen.recognised.push(paper.title);
      await seen.wait;
      return [...works.values()].find((w) =>
        paper.parts[0][1].startsWith(w.title),
      );
    },
  });
  return {
    ...api,
    seen,
    preferences,
    idb,
    know: (...all) => all.forEach((w) => works.set(api.Related.keyOf(w), w)),
    // Everything that is stored about papers besides the papers themselves.
    kept: () => rows(idb, "margin-reader", "descriptions"),
    study: (id) =>
      rows(idb, "margin-reader", "descriptions").get("study:" + id),
    ids: () => [...rows(idb, "margin-reader", "docs").keys()],
    // Presses "delete paper" and then the button in the window.
    async remove(id) {
      api.removeDoc(id);
      await dialogs.pop()[3]();
      await api.Shelf.refresh();
    },
    async import(text, name = "download.pdf") {
      const before = new Set(this.ids());
      await api.importPapers([
        new File(["%PDF-1.7\n" + text + "\n%%EOF"], name),
      ]);
      await api.Shelf.refresh();
      return this.ids().find((id) => !before.has(id));
    },
  };
}
const published = (title, author, doi) => ({
  id: "W" + doi.length + title.charCodeAt(0),
  s2: "",
  doi,
  arxiv: "",
  title,
  authors: [author, "Second Author", "Third Author"],
  year: 2020,
  when: 2020.5,
  venue: "A Journal",
  cites: 12,
  abstract: "What it is about.",
  free: "",
  page: "",
  refs: ["W1", "W2"],
  retracted: false,
  volume: "3",
  issue: "4",
  pages: "5–6",
});
const eyes = published(
    "Following Eyes on Long Pages",
    "Ada Lovelace",
    "10.1/eyes",
  ),
  hands = published(
    "How Hands Move While Reading",
    "Grace Hopper",
    "10.1/hands",
  ),
  text = (w) => w.title + "\n" + w.authors[0] + "\nThe first page of it.";
test("A PDF is not stored with gaps in its text", async () => {
  const l = await library();
  l.seen.incomplete = true;
  assert.equal(await l.import("Some signs of this paper"), undefined);
  assert.match(l.seen.window, /download\.pdf · 匯入需要的檔案無法載入/);
  assert.deepEqual(l.ids(), []);
  // The connection is back.
  l.seen.incomplete = false;
  assert.ok(await l.import("All signs of this paper"));
});
test("Which work a PDF is belongs to the paper, and nothing of it is left after the paper is removed", async () => {
  const l = await library();
  l.know(eyes, hands);
  l.expect(eyes);
  l.expect(hands);
  const id = await l.import(text(eyes)),
    { is, work } = l.study(id);
  // The import knows the paper from the list, and only its name is kept.
  assert.equal(work, undefined);
  assert.deepEqual(is, {
    id: eyes.id,
    s2: "",
    doi: eyes.doi,
    arxiv: "",
    title: eyes.title,
    authors: ["Ada Lovelace"],
  });
  assert.equal(l.preferences.get("margin.works"), undefined);
  assert.equal(l.mine(eyes), id);
  assert.equal(l.mine(hands), 0);
  // Its number is enough to get the details, without reading the PDF.
  assert.equal((await l.recognise(id)).title, eyes.title);
  assert.deepEqual(l.seen.asked, ["doi:" + eyes.doi]);
  assert.deepEqual(l.seen.recognised, []);
  const complete = l.study(id);
  assert.equal(complete.is, undefined);
  assert.deepEqual(complete.work.authors, eyes.authors);
  assert.equal(complete.work.volume, "3");
  assert.equal(complete.work.abstract, "", "the list stays small");
  l.views.set("paper:" + id, {});
  await l.remove(id);
  assert.deepEqual([...l.kept().keys()], ["study:changes"]);
  assert.ok(!l.views.has("paper:" + id));
  const settings = JSON.stringify([...l.preferences]);
  assert.ok(!settings.includes(eyes.title) && !settings.includes(eyes.doi));
  assert.ok(
    settings.includes(hands.title),
    "it was opened, but is not here yet",
  );
  assert.equal(l.mine(eyes), 0);
});
test("A paper that nobody recognised is removed from the list of opened papers by its title", async () => {
  const l = await library();
  l.expect(eyes);
  l.expect(hands);
  await l.Catalog.add(l.db, {
    id: 5,
    title: eyes.title,
    file: new File(["%PDF"], "scan.pdf"),
    parts: [["Page 1", "", ""]],
  });
  await l.Shelf.refresh();
  await l.remove(5);
  const opened = JSON.parse(l.preferences.get("margin.opened"));
  assert.deepEqual(
    opened.map((w) => w.title),
    [hands.title],
  );
  // A list that cannot be read does not get in the way of removing a paper.
  for (const broken of ["", "{", "5", "[null]"]) {
    l.preferences.set("margin.opened", broken);
    const id = await l.import("Something else entirely");
    await l.remove(id);
    assert.deepEqual(l.ids(), []);
  }
});
test("Another paper that gets the number of a removed one is recognised by its own content", async () => {
  const l = await library();
  l.know(eyes, hands);
  l.expect(eyes);
  const id = await l.import(text(eyes));
  await l.recognise(id);
  await l.remove(id);
  l.seen.asked.length = 0;
  await l.Catalog.add(l.db, {
    id,
    title: "scan",
    file: new File(["%PDF"], "scan.pdf"),
    parts: [["Page 1", text(hands), ""]],
  });
  await l.Shelf.refresh();
  assert.equal(l.mine(eyes), 0);
  assert.equal((await l.recognise(id)).title, hands.title);
  assert.deepEqual(l.seen.asked, []);
  assert.deepEqual(l.seen.recognised, ["scan"]);
  assert.equal(l.study(id).work.title, hands.title);
});
test("The reader's choice outlives a slow recognition, a backup and the move to another device", async () => {
  const l = await library();
  l.know(eyes, hands);
  const id = await l.import(text(eyes));
  let answer;
  l.seen.wait = new Promise((resolve) => (answer = resolve));
  const slow = l.recognise(id),
    before = await l.Catalog.version(l.db),
    view = { ref: id, key: "paper:" + id, busy: false, picking: {} };
  l.views.set("folder:3", { kind: "folder" }).set(view.key, view);
  const picked = l.pick(view, hands);
  // The click is answered before the choice is stored.
  assert.deepEqual(l.seen.drawn, [[true, false]]);
  assert.equal(l.seen.seeds, 0);
  await picked;
  assert.equal(view.busy, false);
  assert.deepEqual([...l.views.keys()], [view.key], "folders start again");
  assert.equal(l.seen.seeds, 1);
  const chosen = await l.Catalog.version(l.db);
  assert.notEqual(chosen, before, "the next automatic backup has it");
  answer();
  assert.equal((await slow).title, eyes.title);
  assert.equal(l.study(id).work.title, hands.title);
  assert.equal(await l.Catalog.version(l.db), chosen);
  await l.Study.setState(id, "done");

  // The other device has another paper with the same number.
  const file = await l.MarginBackup.create(await l.MarginBackup.snapshot(l.db)),
    other = await library();
  other.know(eyes, hands);
  await other.Catalog.add(
    other.db,
    { id, title: eyes.title, parts: [["Page 1", text(eyes), ""]] },
    0,
    eyes,
  );
  await other.MarginBackup.merge(
    other.db,
    await other.MarginBackup.decode(file.blob || file),
  );
  await other.Shelf.refresh();
  const moved = other.ids().find((n) => n !== id);
  assert.equal(other.study(id).work.title, eyes.title);
  assert.equal(other.study(moved).work.title, hands.title);
  assert.equal(other.study(moved).status, "done");
  assert.equal((await other.recognise(moved)).title, hands.title);
  assert.equal((await other.recognise(id)).title, eyes.title);
  assert.deepEqual(other.seen.recognised, []);

  // Restored under the same number after it was removed.
  await l.remove(id);
  assert.equal(l.study(id), undefined);
  await l.MarginBackup.merge(
    l.db,
    await l.MarginBackup.decode(file.blob || file),
  );
  assert.deepEqual(l.ids(), [id]);
  assert.equal(l.study(id).work.title, hands.title);
});
test("A choice that cannot be stored is reported, and the reader can try again", async () => {
  const l = await library();
  l.know(eyes, hands);
  const id = await l.import(text(eyes)),
    view = { ref: id, key: "paper:" + id, busy: false, picking: {} },
    data = l.idb.databases.get("margin-reader");
  data.wrote = () => {
    throw Error("QuotaExceededError");
  };
  await l.pick(view, hands);
  assert.equal(l.seen.toasts.length, 1);
  assert.ok(view.picking);
  assert.deepEqual(l.seen.drawn, [
    [true, false],
    [false, true],
  ]);
  assert.equal(l.seen.seeds, 0);
  // Recognising goes on without a place to keep the result.
  assert.equal((await l.recognise(id)).title, eyes.title);
  assert.equal(l.study(id), undefined);
  data.wrote = null;
  await l.pick(view, hands);
  assert.equal(l.study(id).work.title, hands.title);
  // Removing the paper in another tab ends it.
  await l.remove(id);
  await l.pick(view, eyes);
  assert.equal(l.study(id), undefined);
  assert.equal(l.seen.toasts.at(-1), "這篇論文已經刪除。");
});
test("What earlier versions kept in the settings moves to the papers that are still here", async () => {
  const preferences = new Map(),
    l = await library({ preferences }),
    short = ({ id, s2, doi, arxiv, title, authors }) => ({
      id,
      s2,
      doi,
      arxiv,
      title,
      authors: authors.slice(0, 1),
    });
  l.know(eyes, hands);
  for (const id of [1, 2])
    await l.Catalog.add(l.db, {
      id,
      title: "download",
      parts: [["Page 1", "", ""]],
    });
  await l.Study.setState(1, "done");
  await l.Study.keepWork(2, hands);
  const old = JSON.stringify({
    1: short(eyes),
    2: short(eyes),
    3: short(hands),
    x: short(hands),
    4: null,
    5: "text",
  });
  preferences.set("margin.works", old);
  // Without space, the setting stays until the next start.
  const data = l.idb.databases.get("margin-reader");
  data.wrote = () => {
    throw Error("QuotaExceededError");
  };
  await l.adoptWorks();
  assert.equal(preferences.get("margin.works"), old);
  data.wrote = null;
  const version = await l.Catalog.version(l.db);
  await l.adoptWorks();
  assert.equal(preferences.get("margin.works"), "");
  assert.deepEqual(l.study(1), { status: "done", is: short(eyes) });
  assert.equal(l.study(2).work.title, hands.title);
  assert.equal(l.study(2).is, undefined);
  assert.deepEqual([...l.kept().keys()].sort(), [
    "study:1",
    "study:2",
    "study:changes",
  ]);
  assert.equal(await l.Catalog.version(l.db), version);
  await l.adoptWorks();
  await l.Shelf.refresh();
  assert.equal(l.mine(eyes), 1);
  assert.equal((await l.recognise(1)).title, eyes.title);
  assert.deepEqual(l.seen.recognised, []);
  for (const broken of ["{", "5", "null", '"text"', "[1]"]) {
    preferences.set("margin.works", broken);
    await l.adoptWorks();
    assert.equal(preferences.get("margin.works"), "");
  }
});
test("The name of a work in a backup is checked like everything else", async () => {
  const { Catalog } = await library();
  const is = Catalog.cleanStudy({
    is: { ...eyes, extra: "<img>", doi: 5, authors: ["A", "B", 3] },
  }).is;
  assert.deepEqual(is, {
    id: eyes.id,
    s2: "",
    doi: "",
    arxiv: "",
    title: eyes.title,
    authors: ["A"],
  });
  assert.deepEqual(Catalog.cleanStudy({ is: { title: " " } }), {});
  assert.deepEqual(Catalog.cleanStudy({ is: "text" }), {});
  const both = Catalog.cleanStudy({ is: hands, work: eyes });
  assert.deepEqual(Object.keys(both), ["work"]);
  assert.equal(Catalog.workOf(both).title, eyes.title);
});
