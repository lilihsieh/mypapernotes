import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { memory, rows } from "./database.mjs";
import { settle } from "./settle.mjs";
const src = (name) => readFileSync("public/" + name + ".js", "utf8");
const load = (names, result, scope = {}) =>
  Function(
    ...Object.keys(scope),
    names.map(src).join("\n") + "\nreturn " + result,
  )(...Object.values(scope));
const { MarginBackup, AutoBackup } = load(
  ["catalog", "records", "backup", "auto-backup"],
  "{ MarginBackup, AutoBackup }",
  { window: {}, navigator: { language: "zh-TW" }, queueMicrotask() {} },
);
const { store, wait } = AutoBackup;
const paper = (note = "") => ({
  id: 5,
  title: "Paper",
  file: new File(["%PDF-1.7\nwords\n%%EOF"], "paper.pdf"),
  parts: [["Page 1", "Some words", ""]],
  notes: note ? [{ t: note, i: 0 }] : [],
  marks: [],
  saved: [],
});
const backup = (note) =>
  MarginBackup.encode({ docs: [paper(note)], folders: [], descriptions: [] });
const noteIn = async (file) =>
  (await MarginBackup.decode(file)).docs[0].notes[0]?.t;
// Behaves like a folder on disk: a new file starts empty, and a write only
// replaces the old content when it is closed.
function disk(files = {}) {
  const at = new Map(Object.entries(files).map(([k, v]) => [k, new Blob([v])]));
  const missing = () =>
    Object.assign(Error("missing"), { name: "NotFoundError" });
  return {
    at,
    full: false,
    // What another program, or a broken disk, does before a write is complete.
    meanwhile: null,
    names: () => [...at.keys()].sort(),
    async getFileHandle(name, { create = false } = {}) {
      if (!at.has(name) && !create) throw missing();
      if (!at.has(name)) at.set(name, new Blob());
      return {
        getFile: async () => at.get(name),
        createWritable: async () => {
          let next;
          return {
            write: async (blob) => {
              if (this.full)
                throw Object.assign(Error(), { name: "QuotaExceededError" });
              next = blob;
              const other = await this.meanwhile?.(name, blob);
              if (other) next = other;
            },
            close: async () => at.set(name, next),
            abort: async () => {},
          };
        },
      };
    },
    async removeEntry(name) {
      if (!at.delete(name)) throw missing();
    },
  };
}
const file = (day, time = "0900") =>
  "MyPaperNotes-自動備份-" + day + "-" + time + ".mypapernotes";
const save = async (folder, files, blob, day, time = "0900") => {
  let noted = files;
  try {
    noted = await store(
      folder,
      files,
      blob,
      day,
      time,
      async (list) => (noted = list),
    );
  } catch (error) {
    return { files: noted, error };
  }
  return { files: noted };
};
test("The last automatic backup of each of the last five days stays, and other files are never touched", async () => {
  const older = file("2020-01-01"),
    folder = disk({ [older]: "another browser", "notes.txt": "personal" });
  let files = [];
  for (let day = 1; day <= 8; day++)
    for (const [time, text] of [
      ["0900", "morning " + day],
      ["1800", "evening " + day],
    ])
      ({ files } = await save(
        folder,
        files,
        await backup(text),
        "2026-12-0" + day,
        time,
      ));
  assert.deepEqual(
    folder.names(),
    [4, 5, 6, 7, 8]
      .map((n) => file("2026-12-0" + n, "1800"))
      .concat(older, "notes.txt")
      .sort(),
  );
  for (const n of [4, 5, 6, 7, 8])
    assert.equal(
      await noteIn(folder.at.get(file("2026-12-0" + n, "1800"))),
      "evening " + n,
    );
  assert.equal(await folder.at.get(older).text(), "another browser");
  assert.equal(await folder.at.get("notes.txt").text(), "personal");
  assert.equal(files.length, 5);
});
test("A backup never writes over a file, not even over the one from a minute ago", async () => {
  const folder = disk(),
    day = "2026-12-27";
  let { files } = await save(folder, [], await backup("first"), day);
  const seen = [];
  folder.meanwhile = async () => {
    seen.push(await noteIn(folder.at.get(file(day))));
  };
  ({ files } = await save(folder, files, await backup("second"), day));
  // The earlier one is still complete while the new one is being written.
  assert.deepEqual(seen, ["first"]);
  assert.deepEqual(folder.names(), [file(day, "0900-2")]);
  assert.equal(await noteIn(folder.at.get(file(day, "0900-2"))), "second");
});
test("A file that took the place of a backup is never removed, even with the same size", async () => {
  const day = (n) => "2026-12-0" + n,
    folder = disk();
  let files = [];
  for (let n = 1; n <= 5; n++)
    ({ files } = await save(folder, files, await backup("mine"), day(n)));
  // A synchronised folder may bring the backup of another computer. With the
  // same library, it is exactly as long as this one.
  const theirs = await backup("mine");
  assert.equal(theirs.size, folder.at.get(file(day(1))).size);
  folder.at.set(file(day(1)), theirs);
  folder.at.set(file(day(2)), new Blob(["x".repeat(theirs.size)]));
  for (const n of [6, 7])
    ({ files } = await save(folder, files, await backup("mine"), day(n)));
  assert.equal(folder.at.get(file(day(1))), theirs);
  assert.match(await folder.at.get(file(day(2))).text(), /^x+$/);
  assert.deepEqual(
    folder.names(),
    [1, 2, 3, 4, 5, 6, 7].map((n) => file(day(n))),
  );
  // On the same day as well.
  const today = await backup("mine");
  folder.at.set(file(day(7)), today);
  await save(folder, files, await backup("mine"), day(7), "2000");
  assert.equal(folder.at.get(file(day(7))), today);
});
test("Files next to a backup, and copies made by a synchronised folder, are left alone", async () => {
  const day = "2026-12-27",
    folder = disk();
  let { files } = await save(folder, [], await backup("first"), day);
  const others = {
    [file(day) + ".crswap"]: "half a file of the browser",
    [file(day).replace(".my", " (conflicted copy).my")]: "copy",
    [file(day, "0930")]: "the name of the next backup",
  };
  for (const [name, text] of Object.entries(others))
    folder.at.set(name, new Blob([text]));
  ({ files } = await save(folder, files, await backup("second"), day, "0930"));
  assert.deepEqual(
    folder.names(),
    [...Object.keys(others), file(day, "0930-2")].sort(),
  );
  for (const [name, text] of Object.entries(others))
    assert.equal(await folder.at.get(name).text(), text);
  assert.equal(files.length, 1);
});
test("Content that appears under the new name while the backup is written is not replaced", async () => {
  const folder = disk(),
    day = "2026-12-27";
  let { files } = await save(folder, [], await backup("first"), day);
  folder.meanwhile = (name) =>
    void folder.at.set(name, new Blob(["from another program"]));
  const result = await save(folder, files, await backup("second"), day, "1000");
  assert.ok(result.error);
  assert.equal(
    await folder.at.get(file(day, "1000")).text(),
    "from another program",
  );
  assert.equal(await noteIn(folder.at.get(file(day))), "first");
  // The next one works again, and still leaves that file alone.
  folder.meanwhile = null;
  await save(folder, result.files, await backup("third"), day, "1100");
  assert.deepEqual(folder.names(), [file(day, "1000"), file(day, "1100")]);
});
test("A name that somebody else uses is never taken, not even for an empty file", async () => {
  const day = "2026-12-27",
    folder = disk({ [file(day)]: "" });
  let { files, error } = await save(folder, [], await backup("first"), day);
  assert.equal(error, undefined);
  assert.equal(folder.at.get(file(day)).size, 0);
  assert.equal(await noteIn(folder.at.get(file(day, "0900-2"))), "first");
  // Another program creates its file in the moment before the backup does.
  const open = folder.getFileHandle;
  folder.getFileHandle = function (name, options) {
    if (options?.create && name === file(day, "1000"))
      folder.at.set(name, new Blob(["from another program"]));
    return open.call(folder, name, options);
  };
  ({ files, error } = await save(
    folder,
    files,
    await backup("second"),
    day,
    "1000",
  ));
  assert.equal(error, undefined);
  assert.equal(
    await folder.at.get(file(day, "1000")).text(),
    "from another program",
  );
  assert.equal(await noteIn(folder.at.get(file(day, "1000-2"))), "second");
  assert.deepEqual(
    files.map((entry) => entry.name),
    [file(day, "1000-2")],
  );
});
test("A complete backup of another computer in the new place does not count as this one", async () => {
  const folder = disk(),
    day = "2026-12-27",
    theirs = await backup("theirs"),
    { files } = await save(folder, [], await backup("first"), day);
  folder.meanwhile = () => theirs;
  const result = await save(folder, files, await backup("second"), day, "1000");
  assert.ok(result.error);
  // The earlier backup of this computer is not given up for it.
  assert.equal(await noteIn(folder.at.get(file(day))), "first");
  assert.equal(folder.at.get(file(day, "1000")), theirs);
});
test("A failed backup keeps the previous one and leaves no broken file behind", async () => {
  const folder = disk(),
    monday = "2026-12-21",
    tuesday = "2026-12-22";
  let { files, error } = await save(folder, [], await backup("monday"), monday);
  assert.equal(error, undefined);
  const damaged = async (name, blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    bytes[bytes.length - 10] ^= 1;
    return new Blob([bytes]);
  };
  for (const [full, meanwhile] of [
    [true, null],
    // The disk did not keep what was written. Only reading it back shows that.
    [false, damaged],
    [false, (name, blob) => blob.slice(0, -3)],
  ])
    for (const day of [monday, tuesday]) {
      Object.assign(folder, { full, meanwhile });
      ({ files, error } = await save(
        folder,
        files,
        await backup("new"),
        day,
        "1000",
      ));
      assert.ok(error);
      if (full) assert.equal(error.name, "QuotaExceededError");
      assert.equal(await noteIn(folder.at.get(file(monday))), "monday");
      if (meanwhile === damaged || full)
        assert.deepEqual(folder.names(), [file(monday)]);
    }
  Object.assign(folder, { full: false, meanwhile: null });
  await save(folder, files, await backup("tuesday"), tuesday, "1100");
  assert.equal(await noteIn(folder.at.get(file(monday))), "monday");
  assert.equal(await noteIn(folder.at.get(file(tuesday, "1100"))), "tuesday");
});
test("Backups that an earlier version noted only with their size are never removed", async () => {
  const old = (n) => "MyPaperNotes-自動備份-2026-12-2" + n + ".mypapernotes",
    numbers = [1, 2, 3, 4, 5],
    folder = disk(Object.fromEntries(numbers.map((n) => [old(n), "before"]))),
    files = numbers.map((n) => ({
      day: "2026-12-2" + n,
      name: old(n),
      sizes: [6],
    })),
    result = await save(folder, files, await backup("new"), "2026-12-26");
  assert.equal(result.files.length, 1);
  assert.deepEqual(
    folder.names(),
    [...numbers.map(old), file("2026-12-26")].sort(),
  );
});
test("After a crash the empty file goes, and a file with content stays", async () => {
  const day = "2026-12-27",
    blob = await backup("lost"),
    noted = [
      {
        day,
        name: file(day),
        size: blob.size,
        mark: await MarginBackup.mark(blob),
        open: true,
      },
    ];
  for (const [left, stays] of [
    ["", false],
    // It was complete, and only the note about that is missing.
    [blob, false],
    ["something else", true],
  ]) {
    const folder = disk({ [file(day)]: left });
    await save(folder, noted, await backup("new"), "2026-12-28");
    assert.deepEqual(
      folder.names(),
      [...(stays ? [file(day)] : []), file("2026-12-28")].sort(),
    );
  }
});
test("A backup is noted before its file exists, so an interrupted one is cleared away next time", async () => {
  const folder = disk(),
    day = "2026-12-27";
  let noted = [];
  // The browser is closed in the middle of the first backup.
  await new Promise(async (closed) => {
    folder.meanwhile = () => {
      closed();
      return new Promise(() => {});
    };
    store(folder, [], await backup("lost"), day, "0900", async (list) => {
      noted = list;
    });
  });
  assert.equal(folder.at.get(file(day)).size, 0);
  folder.meanwhile = null;
  await save(folder, noted, await backup("new"), day, "1000");
  assert.deepEqual(folder.names(), [file(day, "1000")]);
});
test("A backup that cannot be read right now is kept and looked at again later", async () => {
  const folder = disk(),
    day = (n) => "2026-12-0" + n;
  let files = [];
  for (let n = 1; n <= 5; n++)
    ({ files } = await save(folder, files, await backup("mine"), day(n)));
  // Files in a cloud folder may not be on this computer.
  const first = folder.at.get(file(day(1))),
    away = Object.assign(new Blob([first]), {
      slice: () => ({
        arrayBuffer: () => Promise.reject(Error("NotReadableError")),
      }),
    });
  folder.at.set(file(day(1)), away);
  ({ files } = await save(folder, files, await backup("mine"), day(6)));
  assert.equal(folder.at.get(file(day(1))), away);
  assert.equal(files.length, 6);
  folder.at.set(file(day(1)), first);
  ({ files } = await save(folder, files, await backup("mine"), day(7)));
  assert.deepEqual(
    folder.names(),
    [3, 4, 5, 6, 7].map((n) => file(day(n))),
  );
});

// The website in one tab, with the real databases and backups. Timers only run
// when a test says so.
async function site(idb = memory(), { folder } = {}) {
  const downloads = [],
    timers = [],
    messages = [],
    line = { innerHTML: "" },
    page = Function(
      "window",
      "navigator",
      "document",
      "indexedDB",
      "setTimeout",
      "clearTimeout",
      "messages",
      "line",
      ["catalog", "records", "backup", "auto-backup"].map(src).join("\n") +
        `
        let db, views = 0;
        const $ = (name) =>
            name === "#backupStatus" ? line : name === ".profile-btn" ? { classList: { toggle() {} }, setAttribute() {} } : null,
          E = (x) => x, I = (name) => "[" + name + "]", B = (icon, text) => "<" + text + ">",
          toast = (text) => messages.push(text), location = { hostname: "localhost" },
          Shelf = { isHome: () => true, contents: () => ({ papers: [1] }) },
          LibraryTools = { view: () => views++ }, d = {}, Drive = {},
          readPreference = () => null;
        function queueMicrotask() {}
        return {
          AutoBackup, Catalog,
          async open() { db = await Catalog.open(null, () => {}); },
          get db() { return db; },
          get views() { return views; },
        };`,
    )(
      {
        showDirectoryPicker: folder && (async () => folder),
        addEventListener() {},
      },
      {
        language: "zh-TW",
        vendor: "Apple",
        locks: { request: (name, work) => work() },
      },
      {
        hidden: false,
        addEventListener() {},
        createElement: () => ({
          click() {
            downloads.push(this.download);
          },
        }),
      },
      idb,
      (work, delay) => timers.push({ work, delay }) && timers.at(-1),
      (timer) =>
        timers.includes(timer) && timers.splice(timers.indexOf(timer), 1),
      messages,
      line,
    );
  await page.open();
  page.AutoBackup.init();
  await settle();
  return Object.assign(Object.create(page), {
    idb,
    downloads,
    messages,
    settle,
    // What the home page says about backups, if anything.
    line: () => (line.hidden ? null : line.innerHTML),
    state: () => Object.fromEntries(rows(idb, "margin-auto-backup", "state")),
    // The next backup that is waiting, if there is one.
    planned: () => timers.find(({ delay }) => delay < 3600000),
    async next() {
      const timer = this.planned();
      timers.splice(timers.indexOf(timer), 1);
      await timer.work();
      await settle();
    },
  });
}
// As if the last backup and change were a day ago.
const rest = (tab) => {
  const { stores } = tab.idb.databases.get("margin-auto-backup"),
    state = stores.get("state").rows,
    ago = Date.now() - 24 * 3600000;
  state.set("tried", { time: ago, size: 0 });
  state.set("since", ago);
  state.set("latest", ago);
};
test("A change is backed up on the next visit when the page closed right after it was stored", async () => {
  const idb = memory(),
    first = await site(idb);
  await first.Catalog.add(first.db, paper());
  await first.AutoBackup.start();
  await first.settle();
  assert.equal(first.downloads.length, 1);
  assert.equal(first.planned(), undefined);
  // The note is in the database, and nothing after that happened any more.
  first.Catalog.onChange(() => {});
  await first.Catalog.write(first.db, paper("寫完就關掉"));
  rest(first);
  const second = await site(idb);
  assert.ok(second.planned());
  await second.next();
  assert.equal(second.downloads.length, 1);
  assert.equal(second.planned(), undefined);
  // And without a change there is no other download.
  rest(second);
  const third = await site(idb);
  assert.equal(third.planned(), undefined);
});
test("A change that comes in while a backup is made is not forgotten", async () => {
  const tab = await site();
  await tab.Catalog.add(tab.db, paper());
  await tab.AutoBackup.start();
  await tab.settle();
  const job = tab.AutoBackup.save();
  await tab.Catalog.write(tab.db, { ...paper("剛寫的"), rev: undefined });
  await job;
  await tab.settle();
  const { copied } = tab.state();
  assert.equal(tab.downloads.length, 2);
  // Either that backup has the note, or another one is planned.
  if (copied !== (await tab.Catalog.version(tab.db))) assert.ok(tab.planned());
  await tab.Catalog.write(tab.db, {
    ...paper("再一則"),
    rev: (await tab.Catalog.read(tab.db, 5)).rev,
  });
  await tab.settle();
  assert.ok(tab.planned());
});
test("The reader sees it when the record of the backups cannot be stored", async () => {
  const tab = await site();
  await tab.Catalog.add(tab.db, paper());
  await tab.AutoBackup.start();
  await tab.settle();
  const data = tab.idb.databases.get("margin-auto-backup");
  data.wrote = () => {
    throw Error("Full");
  };
  await tab.Catalog.write(tab.db, {
    ...paper("新的"),
    rev: (await tab.Catalog.read(tab.db, 5)).rev,
  });
  await tab.settle();
  assert.match(tab.line(), /自動備份停住了/);
  data.wrote = null;
  await tab.Catalog.describe(tab.db, 5, "About");
  await tab.settle();
  assert.doesNotMatch(tab.line(), /停住了/);
  assert.ok(tab.planned());
});
// Nobody looks for a file, or changes something, within the same millisecond.
const later = async () => {
  const now = Date.now();
  while (Date.now() <= now) await new Promise((go) => setTimeout(go, 1));
};
test("A download only counts as received once the reader has seen the file", async () => {
  const idb = memory(),
    tab = await site(idb);
  await tab.Catalog.add(tab.db, paper());
  await tab.AutoBackup.start();
  await tab.settle();
  assert.equal(tab.downloads.length, 1);
  // The browser may have blocked it, or the reader may have cancelled it.
  assert.match(tab.line(), /看得到嗎.*<有，收到了>.*<沒有，再下載一次>/);
  // Nothing is downloaded over and over, and the question comes back later.
  assert.equal(tab.planned(), undefined);
  const again = await site(idb);
  assert.match(again.line(), /看得到嗎/);
  assert.equal(again.planned(), undefined);
  await again.AutoBackup.arrived(false);
  await again.settle();
  assert.equal(again.downloads.length, 1);
  assert.equal(again.views, 1);
  assert.match(again.line(), /看得到嗎/);
  await later();
  await again.AutoBackup.arrived(true);
  await again.settle();
  assert.equal(again.line(), null);
  assert.equal(again.downloads.length, 1);
  // With that answer, the next ones are sent without a question.
  await later();
  await again.AutoBackup.save();
  await again.settle();
  assert.equal(again.downloads.length, 2);
  assert.equal(again.line(), null);
  // After a month without a look, the question returns.
  const { rows: state } = idb.databases
    .get("margin-auto-backup")
    .stores.get("state");
  state.set("sure", Date.now() - 40 * 24 * 3600000);
  assert.match((await site(idb)).line(), /看得到嗎/);
});
test("A backup in a folder is read back, so nobody has to confirm it", async () => {
  const folder = Object.assign(disk(), {
      name: "論文備份",
      queryPermission: async () => "granted",
      isSameEntry: async (other) => other === folder,
    }),
    tab = await site(memory(), { folder });
  await tab.Catalog.add(tab.db, paper("在資料夾裡"));
  await tab.AutoBackup.choose();
  await tab.settle();
  assert.equal(folder.names().length, 1);
  assert.equal(await noteIn(folder.at.get(folder.names()[0])), "在資料夾裡");
  assert.equal(tab.line(), null);
  assert.deepEqual(tab.downloads, []);
  // Without a change, the next visit leaves the folder as it is.
  assert.equal(tab.planned(), undefined);
});
const minute = 60000,
  hour = 60 * minute,
  noon = Date.UTC(2026, 11, 28, 12),
  ago = (time) => noon - time;
test("A folder gets a backup seconds after a change. Large libraries wait longer, up to half an hour", () => {
  const next = (state, hidden) => wait({ folder: {}, ...state }, hidden, noon),
    just = { since: noon, latest: noon },
    after = (mb) =>
      next({ ...just, tried: { time: noon, size: mb * 1048576 } }) / minute;
  assert.equal(next(just), 15000);
  assert.equal(next(just, true), 15000);
  assert.equal(next({ since: ago(3 * minute), latest: noon }), 0);
  assert.deepEqual([0, 5, 100, 5000].map(after), [1, 1, 5, 30]);
});
test("Downloads wait for a break in the work and stay hours apart", () => {
  const next = (state, hidden) => wait(state, hidden, noon),
    just = { since: noon, latest: noon },
    after = (mb) =>
      next({ ...just, tried: { time: noon, size: mb * 1048576 } }) / hour;
  assert.equal(next(just), 10 * minute);
  assert.equal(next(just, true), 3 * minute);
  assert.equal(next({ since: ago(hour), latest: ago(4 * minute) }, true), 0);
  // Someone who never pauses still gets one after three hours.
  assert.equal(next({ since: ago(2 * hour), latest: noon }), 10 * minute);
  assert.equal(next({ since: ago(3 * hour), latest: noon }), 0);
  assert.deepEqual([0, 5, 50, 100, 5000].map(after), [3, 3, 12, 24, 24]);
});
test("Work left over from an earlier visit is backed up right away and does not delay today's backup", () => {
  const yesterday = ago(20 * hour),
    size = 5 * 1048576;
  assert.equal(
    wait(
      {
        since: yesterday,
        latest: yesterday,
        tried: { time: ago(24 * hour), size },
      },
      false,
      noon,
    ),
    0,
  );
  // That backup only covers the work until yesterday.
  assert.equal(
    wait(
      { since: noon, latest: noon, tried: { time: yesterday, size } },
      false,
      noon,
    ),
    10 * minute,
  );
});
test("A computer clock that was set back never stops the backups", () => {
  const later = noon + 1000 * hour,
    state = { since: later, latest: later, tried: { time: later, size: 1e9 } };
  assert.equal(wait(state, false, noon), 0);
  assert.equal(wait({ ...state, folder: {} }, false, noon), 0);
  assert.equal(wait({}, false, noon), 0);
});
test("Changes to papers, notes and folders ask for a backup. Opening a paper and turning pages do not", async () => {
  const indexedDB = memory(),
    Catalog = load(["catalog"], "Catalog", { indexedDB }),
    paper = { id: 5, title: "Paper", parts: [["Page 1", "", ""]] };
  let asked = 0;
  Catalog.onChange(() => asked++);
  const db = await Catalog.open(null, () => {});
  const count = async (work) => {
    const before = asked;
    await work.catch(() => {});
    return asked - before;
  };
  assert.equal(await count(Catalog.add(db, paper)), 1);
  assert.equal(await count(Catalog.write(db, paper)), 1);
  assert.equal(await count(Catalog.describe(db, 5, "About")), 1);
  assert.equal(await count(Catalog.edit(db, 0, "Folder", "#65b99a")), 1);
  assert.equal(await count(Catalog.assign(db, [5], [1])), 1);
  assert.equal(await count(Catalog.place(db, 5, { lastOpened: 9 })), 0);
  assert.equal(await count(Catalog.place(db, 5, { pos: 1 })), 0);
  assert.equal(await count(Catalog.removeFolder(db, 1)), 1);
  indexedDB.databases.get("margin-reader").wrote = () => {
    throw Error("Full");
  };
  assert.equal(await count(Catalog.write(db, paper)), 0);
  indexedDB.databases.get("margin-reader").wrote = null;
  assert.equal(await count(Catalog.removePaper(db, 5)), 1);
  assert.equal(await count(Catalog.write(db, paper)), 0);
});
