import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
const load = (path, name, scope = {}) =>
  Function(
    ...Object.keys(scope),
    readFileSync(path, "utf8") + "\nreturn " + name,
  )(...Object.values(scope));
const { store, wait } = load("public/auto-backup.js", "AutoBackup", {
  window: {},
  navigator: { language: "zh-TW" },
  queueMicrotask() {},
});
// Behaves like a folder on disk: a new file starts empty, and a write only
// replaces the old content when it is closed.
function disk(files = {}) {
  const at = new Map(Object.entries(files).map(([k, v]) => [k, new Blob([v])]));
  const missing = () =>
    Object.assign(Error("missing"), { name: "NotFoundError" });
  return {
    at,
    full: false,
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
const file = (day) => "MyPaperNotes-自動備份-" + day + ".mypapernotes";
const save = async (folder, files, text, day) => {
  let noted = files;
  try {
    noted = await store(
      folder,
      files,
      new Blob([text]),
      day,
      async (list) => (noted = list),
    );
  } catch (error) {
    return { files: noted, error };
  }
  return { files: noted };
};
test("Automatic backups keep one file for each of the last five days and never touch other files", async () => {
  const older = file("2020-01-01");
  const folder = disk({ [older]: "another browser", "notes.txt": "personal" });
  let files = [];
  for (let day = 1; day <= 8; day++) {
    for (const text of ["morning", "evening " + day])
      ({ files } = await save(folder, files, text, "2026-12-0" + day));
    // The reader puts something else under the name of the first backup.
    if (day === 1) folder.at.set(file("2026-12-01"), new Blob(["replaced"]));
  }
  assert.deepEqual(
    folder.names(),
    [1, 4, 5, 6, 7, 8]
      .map((n) => file("2026-12-0" + n))
      .concat(older, "notes.txt")
      .sort(),
  );
  assert.equal(await folder.at.get(file("2026-12-08")).text(), "evening 8");
  assert.equal(await folder.at.get(file("2026-12-01")).text(), "replaced");
  assert.equal(await folder.at.get(older).text(), "another browser");
});
test("A file that the reader or another browser put there is never replaced or removed", async () => {
  const day = "2026-12-27",
    folder = disk({ [file(day)]: "from another computer" });
  let { files } = await save(folder, [], "mine", day);
  assert.equal(files[0].name, file(day + "-2"));
  folder.at.set(file(day + "-2"), new Blob(["changed by the reader"]));
  ({ files } = await save(folder, files, "mine again", day));
  assert.equal(files.length, 1);
  assert.deepEqual(
    await Promise.all(folder.names().map((n) => folder.at.get(n).text())),
    ["changed by the reader", "mine again", "from another computer"],
  );
});
test("A failed backup keeps the previous one and leaves no broken file behind", async () => {
  const folder = disk();
  let { files, error } = await save(folder, [], "monday", "2026-12-21");
  assert.equal(error, undefined);
  folder.full = true;
  for (const day of ["2026-12-21", "2026-12-22"]) {
    ({ files, error } = await save(folder, files, "too large", day));
    assert.equal(error.name, "QuotaExceededError");
    assert.deepEqual(folder.names(), [file("2026-12-21")]);
    assert.equal(await folder.at.get(file("2026-12-21")).text(), "monday");
  }
  folder.full = false;
  ({ files } = await save(folder, files, "tuesday", "2026-12-22"));
  assert.deepEqual(folder.names(), [file("2026-12-21"), file("2026-12-22")]);
});
test("Backups from before the website got its new name are looked after like the others", async () => {
  const old = (day) => "Margin-自動備份-" + day + ".marginbackup",
    days = [21, 22, 23, 24, 25].map((n) => "2026-12-" + n),
    folder = disk(Object.fromEntries(days.map((day) => [old(day), "before"])));
  let files = days.map((day) => ({ day, name: old(day), sizes: [6] }));
  ({ files } = await save(folder, files, "same day", "2026-12-25"));
  assert.deepEqual(folder.names(), days.map(old));
  assert.equal(await folder.at.get(old("2026-12-25")).text(), "same day");
  await save(folder, files, "next day", "2026-12-26");
  assert.deepEqual(
    folder.names(),
    [...days.slice(1).map(old), file("2026-12-26")].sort(),
  );
});
test("After a crash the unfinished file is completed the same day, or cleared on a later one", async () => {
  for (const [next, left] of [
    ["2026-12-27", ["2026-12-27"]],
    ["2026-12-30", ["2026-12-30"]],
  ]) {
    const name = file("2026-12-27"),
      folder = disk({ [name]: "", [name + ".crswap"]: "half" }),
      noted = [{ day: "2026-12-27", name, sizes: [0, 500] }];
    await save(folder, noted, "complete", next);
    assert.deepEqual(folder.names(), left.map(file));
    assert.equal(await folder.at.get(file(left[0])).text(), "complete");
  }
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
  const Catalog = load("public/catalog.js", "Catalog"),
    paper = { id: 5, title: "Paper", parts: [["Page 1", "", ""]] };
  let asked = 0,
    broken = false;
  Catalog.onChange(() => asked++);
  const db = {
    transaction() {
      const store = new Proxy({}, { get: () => () => ({}) }),
        tx = { objectStore: () => store };
      setTimeout(() => (broken ? tx.onabort() : tx.oncomplete()));
      return tx;
    },
  };
  const count = async (work) => {
    const before = asked;
    await work.catch(() => {});
    return asked - before;
  };
  assert.equal(await count(Catalog.write(db, paper)), 1);
  assert.equal(await count(Catalog.write(db, paper, { insert: true })), 1);
  assert.equal(await count(Catalog.describe(db, 5, "About")), 1);
  assert.equal(await count(Catalog.edit(db, 0, "Folder", "#65b99a")), 1);
  assert.equal(await count(Catalog.assign(db, [5], [1])), 1);
  assert.equal(await count(Catalog.removeFolder(db, 1)), 1);
  assert.equal(await count(Catalog.removePaper(db, 5)), 1);
  assert.equal(await count(Catalog.write(db, paper, { opened: true })), 0);
  assert.equal(await count(Catalog.write(db, paper, { turned: true })), 0);
  broken = true;
  assert.equal(await count(Catalog.write(db, paper)), 0);
});
