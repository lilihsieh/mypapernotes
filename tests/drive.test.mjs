import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load as language } from "./language.mjs";
import { memory, rows } from "./database.mjs";
import { google } from "./google.mjs";
import { settle as quiet } from "./settle.mjs";
const src = (name) =>
  readFileSync("public/" + name + ".js", "utf8")
    // The name of the website at Google only has to be there.
    .replace(/const client =\s*"[^"]*"/, 'const client = "simulated"');
const hour = 3600000,
  mac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  scope = "https://www.googleapis.com/auth/drive.file";

// The website with the real backups and databases, and with a Google that lives in
// memory. Timers only run when a test says so, and nobody has to wait before a
// question is repeated.
async function site({
  drive = google(),
  idb = memory(),
  texts = globalThis,
  offered = true,
} = {}) {
  const timers = [],
    pauses = [],
    messages = [],
    windows = [],
    shown = [],
    nodes = {},
    device = {
      language: "zh-TW",
      vendor: "Apple",
      onLine: true,
      userAgent: mac,
    };
  device.maxTouchPoints = 0;
  device.locks = { request: (name, work) => work() };
  const node = (name) =>
    (nodes[name] ??= {
      innerHTML: "",
      hidden: false,
      dataset: {},
      children: [],
      isConnected: true,
      attributes: {},
      setAttribute: (key, value) => (node(name).attributes[key] = value),
      classes: new Set(),
      classList: {
        toggle: (word, on) =>
          node(name).classes[on ? "add" : "delete"](word) || on,
      },
      contains: () => false,
      querySelector: (tag) => node(name + " " + tag),
      // The buttons in the list of backups.
      querySelectorAll: (what) =>
        what === "[data-backup]"
          ? [...node(name).innerHTML.matchAll(/data-backup="([^"]+)"/g)].map(
              ([, backup]) =>
                Object.assign(node("backup " + backup), {
                  dataset: { backup },
                }),
            )
          : [],
    });
  const opened = {
    // What the reader does in Google's window.
    answer: ({ callback }) =>
      callback({ access_token: "pass", expires_in: 3599, scope }),
  };
  const names = ["catalog", "records", "versions", "backup"].map(src),
    drives = offered ? src("drive") : readFileSync("public/drive.js", "utf8"),
    scopeOf = {
      window: {
        addEventListener() {},
        google: {
          accounts: {
            oauth2: {
              initTokenClient: (config) => ({
                requestAccessToken() {
                  windows.push(config);
                  opened.answer(config);
                },
              }),
            },
          },
        },
      },
      navigator: device,
      document: {
        hidden: false,
        addEventListener() {},
        createElement: () => ({ click() {} }),
      },
      indexedDB: idb,
      fetch: drive.fetch,
      T: texts.T,
      english: texts.english,
      messages,
      shown,
      node,
      timers,
      pauses,
      papers: () => [...rows(idb, "margin-reader", "docs").values()],
    };
  const page = Function(
    ...Object.keys(scopeOf),
    names.join("\n") +
      `
      const Drive = (() => {
        const setTimeout = (go, time) => { pauses.push(time); queueMicrotask(go); };
        ${drives}
        return Drive;
      })();
      const setTimeout = (work, delay) => { const timer = { work, delay }; timers.push(timer); return timer; },
        clearTimeout = (timer) => timers.includes(timer) && timers.splice(timers.indexOf(timer), 1);
      let db;
      const $ = node, d = { open: false, close() {}, querySelectorAll: () => [] },
        E = (x) => String(x).replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
        I = (name) => "[" + name + "]", B = (icon, text, code) => "<" + text + ">",
        toast = (text) => messages.push(text),
        modal = (title, html) => shown.push(html),
        localTask = () => ({ step() {}, stop() {}, done: (text) => messages.push(text) }),
        location = { hostname: "localhost" },
        Shelf = { refresh: async () => {}, isHome: () => true, message() {}, contents: () => ({ papers: papers() }) },
        parse = async () => ({ destroy() {} }),
        readPreference = () => null, savePreference = () => {},
        profileSettings = (part) =>
          LibraryTools.addParts({ dataset: {}, insertAdjacentHTML: (at, html) => shown.push(html) }, part);
      const { AutoBackup, LibraryTools } = (() => {
        function queueMicrotask() {}
        ${src("auto-backup")}
        ${src("library-tools")}
        return { AutoBackup, LibraryTools };
      })();
      return {
        MarginBackup, Catalog, Drive, AutoBackup, LibraryTools,
        async open() { db = await Catalog.open(null, () => {}); },
        get db() { return db; },
      };`,
  )(...Object.values(scopeOf));
  const settle = () => quiet(200);
  await page.open();
  page.AutoBackup.init();
  page.LibraryTools.view("backup");
  await settle();
  const state = () =>
    idb.databases.get("margin-auto-backup").stores.get("state");
  return Object.assign(Object.create(page), {
    drive,
    idb,
    device,
    pauses,
    messages,
    windows,
    shown,
    opened,
    node,
    settle,
    papers: scopeOf.papers,
    state: () => Object.fromEntries(state().rows),
    set: (values) => {
      for (const [key, value] of Object.entries(values))
        state().rows.set(key, value);
    },
    // What the home page says about backups, if anything.
    line: () => {
      const { hidden, innerHTML } = node("#backupStatus");
      assert.equal(hidden, !innerHTML);
      return hidden ? null : innerHTML;
    },
    panel: () => node("#driveBackup p").innerHTML,
    // The dot is on the profile button and on the part with the backups.
    dot: () => {
      const [profile, part] = [".profile-btn", '[data-show="backup"]'].map(
        (name) => node(name).classes.has("needs-backup"),
      );
      assert.equal(profile, part);
      assert.equal(
        /備份|backup/.test(node(".profile-btn").attributes["aria-label"]),
        profile,
      );
      return profile;
    },
    async do(work) {
      await work();
      await settle();
    },
    planned: () => timers.find(({ delay }) => delay < hour),
    async next() {
      const timer = this.planned();
      timers.splice(timers.indexOf(timer), 1);
      await timer.work();
      await settle();
    },
  });
}
const paper = (id, title = "Paper " + id, more = {}) => ({
  id,
  title,
  file: new File(["%PDF-1.7\n" + title + "\n%%EOF"], id + ".pdf", {
    type: "application/pdf",
  }),
  parts: [["Page 1", "Some words", ""]],
  notes: [],
  marks: [],
  saved: [],
  pos: 0,
  ...more,
});
const noted = (id, ...notes) =>
  paper(id, undefined, { notes: notes.map((t) => ({ t, i: 0 })) });
const day = (n) => "2026-12-" + String(n).padStart(2, "0");
// One backup, as the automatic ones make it.
async function save(page, docs, more = {}, pass) {
  const { MarginBackup, Drive } = page,
    { blob } = await MarginBackup.create({
      docs,
      folders: [],
      descriptions: [],
    }),
    steps = [];
  await Drive.save(
    pass || { token: "pass", until: Date.now() + hour },
    more.blob || blob,
    { device: "one", label: "Mac Safari", day: day(1), time: 1000, ...more },
    (n, all) => steps.push(n + "/" + all),
  );
  return steps;
}
const pass = () => ({ token: "pass", until: Date.now() + hour });
// What the home page says while a backup is under way.
function during(page) {
  const { save } = page.Drive,
    seen = [];
  page.Drive.save = async (...what) => {
    await save(...what);
    await page.settle();
    seen.push(page.line());
  };
  return seen;
}
const failed = (work) =>
  work.then(
    () => assert.fail("This should have failed."),
    (error) => error,
  );
const uploads = ({ log }) =>
  log.filter((line) => /multipart|resumable/.test(line));

test("Every PDF goes to Google Drive once, and the notes are one file a day", async () => {
  const page = await site(),
    { drive } = page;
  assert.deepEqual(
    await save(page, [noted(1, "第一則"), paper(2, 'A/B: "What?" ')]),
    ["0/2", "1/2", "2/2"],
  );
  const [folder] = drive.of("folder");
  assert.equal(folder.name, "My Paper Notes 備份");
  assert.deepEqual(
    drive.of("pdf").map(({ name, parents }) => [name, parents]),
    [
      ["Paper 1.pdf", [folder.id]],
      ["A B What.pdf", [folder.id]],
    ],
  );
  const [notes] = drive.of("notes");
  assert.equal(notes.name, "筆記備份 2026-12-01 Mac Safari.mypapernotes");
  assert.deepEqual(notes.parents, [folder.id]);
  assert.deepEqual(notes.appProperties, {
    kind: "notes",
    device: "one",
    label: "Mac Safari",
    day: day(1),
    time: "1000",
    papers: "2",
  });
  assert.doesNotMatch(notes.data.toString("latin1"), /%PDF/);
  // Another note on the same day only changes the file with the notes.
  drive.log.length = 0;
  const first = notes.data;
  assert.deepEqual(
    await save(page, [noted(1, "第一則", "第二則"), paper(2)], { time: 2000 }),
    ["0/1", "1/1"],
  );
  assert.equal(drive.of("notes").length, 1);
  assert.notEqual(notes.data, first);
  assert.equal(notes.appProperties.time, "2000");
  drive.log.length = 0;
  assert.deepEqual(await save(page, [noted(1, "第三則"), paper(2)]), ["0/0"]);
  assert.deepEqual(uploads(drive), ["PATCH files/" + notes.id + " multipart"]);
  assert.equal(drive.of("folder").length, 1);
});
test("What arrived in Google Drive can be restored completely, also on another device", async () => {
  const page = await site(),
    other = await site({ drive: page.drive }),
    docs = [
      noted(1, "一則筆記"),
      paper(2),
      paper(3, "沒有原檔", { file: null }),
    ];
  await save(page, docs);
  const list = await page.Drive.list(pass());
  assert.deepEqual(
    list.map(({ papers, label, time }) => [papers, label, time]),
    [[3, "Mac Safari", 1000]],
  );
  const steps = [],
    { file, missing } = await other.Drive.load(
      pass(),
      list[0].id,
      new Map(),
      (n, all) => steps.push(n + "/" + all),
    ),
    restored = await other.MarginBackup.decode(file);
  assert.deepEqual(missing, []);
  assert.deepEqual(steps, ["0/2", "1/2"]);
  assert.deepEqual(restored.report.damaged, []);
  for (const [n, { file: pdf, ...body }] of restored.docs.entries()) {
    const { file: before, ...expected } = docs[n];
    assert.deepEqual(body, expected);
    assert.equal(await pdf?.text(), await before?.text());
    assert.equal(pdf?.name, before?.name);
  }
});
test("Two papers with the same PDF share one file, and PDFs of deleted papers stay", async () => {
  const page = await site(),
    { drive } = page,
    file = paper(1).file;
  await save(page, [paper(1), paper(2, "Copy", { file })]);
  assert.equal(drive.of("pdf").length, 1);
  await save(page, [paper(2, "Copy", { file: paper(3).file })]);
  assert.equal(drive.of("pdf").length, 2);
  const [{ id }] = await page.Drive.list(pass()),
    { file: whole } = await page.Drive.load(pass(), id, new Map(), () => {});
  assert.equal((await page.MarginBackup.decode(whole)).docs.length, 1);
});
test("The notes of the last 14 days stay, and other devices are left alone", async () => {
  const page = await site(),
    { drive } = page,
    days = (device) =>
      drive
        .of("notes")
        .filter((file) => file.appProperties.device === device)
        .map((file) => file.appProperties.day);
  for (const n of [1, 2])
    await save(page, [paper(1)], { device: "two", day: day(n) });
  for (let n = 1; n <= 20; n++)
    await save(page, [noted(1, "Day " + n)], { day: day(n), time: n * 1000 });
  assert.deepEqual(
    days("one"),
    Array.from({ length: 14 }, (_, n) => day(n + 7)),
  );
  assert.deepEqual(days("two"), [day(1), day(2)]);
  // Older ones are in the trash, where the reader still finds them.
  assert.equal([...drive.files.values()].filter((f) => f.trashed).length, 6);
  // The latest is offered first.
  const list = await page.Drive.list(pass());
  assert.deepEqual(
    list.slice(0, 3).map(({ time }) => time),
    [20000, 19000, 18000],
  );
  // A clock that was set back does not push out what is there.
  await save(page, [noted(1, "Back")], { day: day(3), time: 21000 });
  assert.equal(days("one").length, 14);
  assert.ok(days("one").includes(day(3)));
});
test("More files than one answer holds are all found", async () => {
  const page = await site(),
    docs = [1, 2, 3, 4, 5].map((id) => paper(id));
  page.drive.page = 2;
  await save(page, docs);
  page.drive.log.length = 0;
  assert.deepEqual(await save(page, docs), ["0/0"]);
  assert.equal(uploads(page.drive).length, 1);
  assert.equal(page.drive.log.filter((line) => line === "GET files").length, 4);
});
test("Files that the reader has removed from Google Drive come back with the next backup", async () => {
  const page = await site(),
    { drive } = page,
    docs = [paper(1), paper(2)];
  await save(page, docs);
  drive.of("pdf")[0].trashed = true;
  assert.deepEqual(await save(page, docs), ["0/1", "1/1"]);
  drive.of("notes")[0].trashed = true;
  await save(page, docs);
  assert.equal(drive.of("notes").length, 1);
  // The whole folder.
  drive.of("folder")[0].trashed = true;
  assert.equal(drive.of("pdf").length, 0);
  assert.deepEqual(await save(page, docs), ["0/2", "1/2", "2/2"]);
  assert.equal(drive.of("folder").length, 1);
  assert.equal(drive.of("pdf").length, 2);
  // Today's notes disappear while the backup is on its way.
  drive.instead = (line) => {
    if (/^PATCH files\/\w+ multipart$/.test(line))
      drive.files.delete(drive.of("notes")[0].id);
  };
  await save(page, docs);
  assert.equal(drive.of("notes").length, 1);
});
test("A PDF that is gone from Google Drive is named, and its notes are still restored", async () => {
  const page = await site();
  await save(page, [noted(1, "還在"), paper(2)]);
  page.drive.files.delete(page.drive.of("pdf")[0].id);
  const [{ id }] = await page.Drive.list(pass()),
    { file, missing } = await page.Drive.load(pass(), id, new Map(), () => {}),
    { docs } = await page.MarginBackup.decode(file);
  assert.deepEqual(missing, ["Paper 1"]);
  assert.equal(docs[0].file, null);
  assert.equal(docs[0].notes[0].t, "還在");
  assert.equal(await docs[1].file.text(), await paper(2).file.text());
});
test("PDFs that are already here are not downloaded, and a second attempt goes on", async () => {
  const page = await site(),
    { drive } = page,
    docs = [1, 2, 3].map((id) => paper(id));
  await save(page, docs);
  const [{ id }] = await page.Drive.list(pass()),
    here = new Map(),
    downloads = () => drive.log.filter((line) => /media/.test(line)).length;
  drive.log.length = 0;
  drive.instead = () => (downloads() > 2 ? null : undefined);
  const error = await failed(page.Drive.load(pass(), id, here, () => {}));
  assert.equal(error.code, "OFFLINE");
  assert.equal(here.size, 1);
  drive.instead = () => undefined;
  drive.log.length = 0;
  const { file } = await page.Drive.load(pass(), id, here, () => {});
  // The notes and the two PDFs that were missing.
  assert.equal(downloads(), 3);
  assert.equal((await page.MarginBackup.decode(file)).docs.length, 3);
});
test("A large PDF goes on after an interruption where it ended", async () => {
  const page = await site(),
    { drive } = page,
    words = "x".repeat(6 * 1048576),
    large = paper(1, "Large", {
      file: new File(["%PDF-1.7\n" + words + "\n%%EOF"], "a.pdf"),
    });
  for (const cut of [0, 1000, 5 * 1048576]) {
    drive.files.clear();
    drive.log.length = page.pauses.length = 0;
    drive.cut = cut;
    await save(page, [large]);
    const [{ data }] = drive.of("pdf");
    assert.equal(data.toString(), await large.file.text());
    assert.equal(
      drive.log.filter((line) => line.endsWith("resumable")).length,
      cut ? 4 : 2,
      "one question for the address, one or more for the file",
    );
    assert.equal(page.pauses.length, cut ? 1 : 0);
  }
  // Without a connection it ends, and nothing half finished stays.
  drive.files.clear();
  drive.instead = (line) => (/^PUT/.test(line) ? null : undefined);
  assert.equal((await failed(save(page, [large]))).code, "OFFLINE");
  assert.equal(drive.of("pdf").length, 0);
});
test("A file that arrived damaged does not count, and the notes wait for their PDFs", async () => {
  const page = await site(),
    { drive } = page;
  await save(page, [paper(1)]);
  const before = drive.of("notes")[0].data;
  drive.spoil = (name) => name === "Paper 2.pdf";
  const error = await failed(save(page, [paper(1), paper(2)]));
  assert.equal(error.code, "BUSY");
  assert.match(error.message, /收到的檔案和原本的不一樣/);
  assert.equal(drive.of("pdf").length, 1, "the damaged one is in the trash");
  assert.equal(drive.of("notes")[0].data, before);
  drive.spoil = () => false;
  await save(page, [paper(1), paper(2)]);
  assert.equal(drive.of("pdf").length, 2);
  // Damage that came later. The PDF is sent again, and never used for a restore.
  drive.of("pdf")[0].data = Buffer.from("something else");
  const [{ id }] = await page.Drive.list(pass());
  assert.deepEqual(
    (await page.Drive.load(pass(), id, new Map(), () => {})).missing,
    ["Paper 1"],
  );
  assert.deepEqual(await save(page, [paper(1), paper(2)]), ["0/1", "1/1"]);
});
test("Google Drive is asked again when it is busy, and the reader learns what else is wrong", async () => {
  const page = await site(),
    { drive } = page,
    refusal = (status, reason) => () => drive.refuse(status, reason),
    lists = () => drive.log.filter((line) => line === "GET files").length;
  for (const [instead, code, message, asked] of [
    [refusal(401, "authError"), "PASS", /^$/, 1],
    [refusal(403, "storageQuotaExceeded"), "FULL", /空間滿了/, 1],
    [refusal(403, "accessNotConfigured"), "SETUP", /還沒有開通/, 1],
    [refusal(403, "domainPolicy"), "SCHOOL", /學校或公司/, 1],
    [refusal(400, "invalid"), "REFUSED", /代碼 400/, 1],
    [refusal(403, "userRateLimitExceeded"), "BUSY", /沒有回應/, 5],
    [refusal(429, "whatever"), "BUSY", /沒有回應/, 5],
    [refusal(503, "backendError"), "BUSY", /沒有回應/, 5],
    [() => new Response("<html>", { status: 500 }), "BUSY", /沒有回應/, 5],
    [() => null, "OFFLINE", /檢查網路/, 5],
  ]) {
    drive.log.length = page.pauses.length = 0;
    drive.instead = instead;
    const error = await failed(page.Drive.list(pass()));
    assert.equal(error.code, code);
    assert.match(error.message, message);
    assert.equal(lists(), asked, code);
    // Each time it waits longer.
    assert.equal(page.pauses.length, asked - 1);
    page.pauses.forEach((time, n) =>
      assert.ok(time >= 2 ** n * 1000 && time <= 2 ** n * 1000 + 1000),
    );
  }
  // It helps when the trouble is over before the last attempt.
  let left = 3;
  drive.instead = () => (left-- > 0 ? null : undefined);
  assert.deepEqual(await page.Drive.list(pass()), []);
  // A device that knows that it is offline does not try again and again.
  page.device.onLine = false;
  drive.instead = () => null;
  drive.log.length = 0;
  assert.equal((await failed(page.Drive.list(pass()))).code, "OFFLINE");
  assert.equal(lists(), 1);
  // Nor does one whose permission has ended meanwhile.
  drive.log.length = 0;
  const over = { token: "pass", until: Date.now() - 1 };
  assert.equal((await failed(page.Drive.list(over))).code, "PASS");
  assert.deepEqual(drive.log, []);
});
test("A backup that does not fit leaves the last one as it was", async () => {
  const page = await site(),
    { drive } = page;
  await save(page, [noted(1, "vorher")]);
  const before = drive.of("notes")[0].data;
  drive.room = [...drive.files.values()].reduce(
    (sum, { data }) => sum + (data?.length || 0),
    10,
  );
  const error = await failed(save(page, [noted(1, "nachher"), paper(2)]));
  assert.equal(error.code, "FULL");
  assert.equal(drive.of("notes")[0].data, before);
});
test("A paper that changes during its backup is a reason to start again, not a failure", async () => {
  const page = await site(),
    { blob } = await page.MarginBackup.create({
      docs: [paper(1)],
      folders: [],
      descriptions: [],
    }),
    pdf = blob.size - paper(1).file.size;
  // Safari cannot read the older version of the file any more.
  const changing = {
      size: blob.size,
      slice: (from, to) =>
        from < pdf
          ? blob.slice(from, to)
          : { arrayBuffer: () => Promise.reject(Error("NotFoundError")) },
    },
    error = await failed(save(page, [], { blob: changing }));
  assert.equal(error.code, "AGAIN");
  assert.equal(page.drive.of("notes").length, 0);
});
test("Google's window opens in the click itself, first with the choice of an account", async () => {
  const page = await site(),
    { Drive, windows, opened } = page;
  let given = Drive.sign();
  // Nothing was awaited, so the browser still sees the click.
  assert.equal(windows.length, 1);
  const [first] = windows;
  assert.equal(first.client_id, "simulated");
  assert.equal(first.scope, scope);
  assert.equal(first.prompt, "select_account");
  assert.ok(!("login_hint" in first));
  assert.ok(Drive.valid(await given));
  given = Drive.sign("reader@example.com");
  assert.equal(windows[1].prompt, "");
  assert.equal(windows[1].login_hint, "reader@example.com");
  await given;
  for (const [answer, code, message] of [
    [
      ({ callback }) => callback({ error: "access_denied" }),
      "DENIED",
      /沒有允許/,
    ],
    // The reader has taken the tick away.
    [
      ({ callback }) =>
        callback({ access_token: "x", expires_in: 9, scope: "email" }),
      "DENIED",
      /沒有允許/,
    ],
    [
      ({ error_callback }) => error_callback({ type: "popup_failed_to_open" }),
      "BLOCKED",
      /彈出式視窗/,
    ],
    [
      ({ error_callback }) => error_callback({ type: "popup_closed" }),
      "CLOSED",
      /視窗關掉了/,
    ],
  ]) {
    opened.answer = answer;
    const error = await failed(Drive.sign());
    assert.equal(error.code, code);
    assert.match(error.message, message);
  }
  // A permission that ends within a minute is not worth starting with.
  assert.equal(Drive.valid({ token: "x", until: Date.now() + 30000 }), false);
  assert.equal(Drive.valid({ token: "x", until: Date.now() + 90000 }), true);
  assert.equal(Drive.valid(null), false);
});
test("Backups are listed under the name of their device", async () => {
  const { Drive } = await site(),
    name = (userAgent, maxTouchPoints = 0) =>
      Drive.label({ userAgent, maxTouchPoints });
  assert.equal(name(mac), "Mac Safari");
  assert.equal(name(mac, 5), "iPad Safari");
  assert.equal(
    name(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
      5,
    ),
    "iPhone Safari",
  );
  const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ";
  assert.equal(
    name(windows + "AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36"),
    "Windows Chrome",
  );
  assert.equal(
    name(windows + "Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"),
    "Windows Edge",
  );
  assert.equal(
    name(windows + "Gecko/20100101 Firefox/146.0"),
    "Windows Firefox",
  );
  assert.equal(name("something new"), "");
});

// ---- Everything together: the settings window, the automatic backups and Google
const add = (page, ...docs) =>
  page.do(async () => {
    for (const doc of docs) await page.Catalog.add(page.db, doc);
    // The list of papers does this when it is drawn.
    await page.AutoBackup.draw();
  });
const write = (page, id, ...notes) =>
  page.do(async () => {
    const stored = await page.Catalog.read(page.db, id);
    stored.notes = notes.map((t) => ({ t, i: 0 }));
    await page.Catalog.write(page.db, stored);
  });
const connected = async (options, ...docs) => {
  const page = await site(options);
  await add(page, ...docs);
  await page.do(page.AutoBackup.connect);
  return page;
};
// The notes of the first paper in the latest backup.
async function stored(page, device = 0) {
  const list = await page.Drive.list(pass()),
    { file } = await page.Drive.load(
      pass(),
      list[device].id,
      new Map(),
      () => {},
    );
  return (await page.MarginBackup.decode(file)).docs[0].notes.map(({ t }) => t);
}
test("Connecting Google Drive takes one click, and the first backup follows at once", async () => {
  const page = await site();
  await add(page, noted(1, "vorher"));
  assert.match(page.panel(), /備份到你自己的 Google Drive/);
  assert.match(
    page.node("#driveBackup div").innerHTML,
    /^<連接 Google Drive>$/,
  );
  await page.do(page.AutoBackup.connect);
  assert.equal(page.windows.length, 1);
  assert.deepEqual(await stored(page), ["vorher"]);
  assert.match(
    page.panel(),
    /上次備份：今天.*共 1 篇.*帳號：reader@example\.com/,
  );
  assert.match(
    page.node("#driveBackup div").innerHTML,
    /<立即備份><從 Google Drive 還原><中斷連接>/,
  );
  assert.equal(page.dot(), false);
  assert.equal(page.planned(), undefined);
  // The other automatic backups are not needed next to this one.
  assert.equal(page.node("#autoBackup").hidden, true);
  // The next change follows by itself.
  await write(page, 1, "vorher", "nachher");
  assert.ok(page.planned());
  page.set({ tried: null, latest: 0 });
  await page.next();
  assert.deepEqual(await stored(page), ["vorher", "nachher"]);
  assert.equal(page.windows.length, 1);
});
test("The home page says nothing about backups, whether there are any or not", async () => {
  const page = await site();
  assert.equal(page.line(), null);
  await add(page, noted(1, "一"));
  assert.equal(page.line(), null);
  assert.equal(page.dot(), false);
  await page.do(page.AutoBackup.connect);
  assert.match(page.panel(), /上次備份：今天/);
  assert.equal(page.line(), null);
  // The next backup comes by itself, and nobody has to follow it.
  await write(page, 1, "二");
  assert.match(page.panel(), /有新的變動，稍後會自動備份/);
  const seen = during(page);
  page.set({ tried: null, latest: 0 });
  await page.next();
  assert.deepEqual(await stored(page), ["二"]);
  assert.deepEqual(seen, [null]);
  assert.equal(page.line(), null);
  assert.equal(page.dot(), false);
});
test("Without a name for the website at Google, nothing about Google Drive shows up", async () => {
  const page = await site({ offered: false }),
    bare = await site();
  if (page.Drive.offered) return;
  await add(page, paper(1));
  const html = page.shown.join("");
  assert.doesNotMatch(html, /Google|driveBackup/);
  assert.match(html, /匯出所有論文和筆記/);
  assert.match(html, /id="autoBackup"/);
  assert.match(
    bare.shown.join(""),
    /id="driveBackup".*其他備份方式.*從檔案還原/,
  );
});
test("When the permission has ended, changes wait for one click", async () => {
  const page = await connected({}, noted(1, "一")),
    { prepare } = page.Drive;
  let loaded = 0;
  page.Drive.prepare = () => (loaded++, prepare());
  page.set({ pass: { token: "pass", until: Date.now() - 1 } });
  // Nothing has changed, so nothing is asked for.
  await page.do(page.AutoBackup.draw);
  assert.equal(page.dot(), false);
  await write(page, 1, "一", "二");
  assert.equal(page.planned(), undefined);
  assert.equal(page.dot(), true);
  assert.equal(page.line(), null);
  assert.deepEqual(await stored(page), ["一"]);
  assert.match(page.panel(), /之後有新的變動，請按「立即備份」/);
  // Google is only asked for its window where there is a button for it.
  assert.equal(loaded, 0);
  // After a day the home page says it as well.
  page.set({ since: Date.now() - 25 * hour });
  await page.do(page.AutoBackup.draw);
  assert.match(
    page.line(),
    /有超過一天的變動還沒有備份。.*上次備份到 Google Drive：今天.*<立即備份>/,
  );
  assert.equal(page.dot(), true);
  assert.equal(loaded, 1);
  // Its button starts the backup, and the line stays until that is done.
  const seen = during(page);
  await page.do(page.AutoBackup.save);
  assert.equal(seen.length, 1);
  assert.match(seen[0], /正在備份到 Google Drive…/);
  assert.doesNotMatch(seen[0], /<立即備份>/);
  // Google knows the account and does not ask again.
  assert.equal(page.windows.length, 2);
  assert.equal(page.windows[1].login_hint, "reader@example.com");
  assert.deepEqual(await stored(page), ["一", "二"]);
  assert.equal(page.dot(), false);
  assert.equal(page.line(), null);
  assert.equal(page.messages.at(-1), "備份完成。");
});
test("A permission that Google has withdrawn is noticed, and the change is kept for later", async () => {
  const page = await connected({}, noted(1, "一"));
  await write(page, 1, "二");
  page.drive.passes.clear();
  page.set({ tried: null, latest: 0 });
  await page.next();
  assert.equal(page.dot(), true);
  assert.equal(page.planned(), undefined);
  assert.equal(page.state().problem, "");
  page.drive.passes.add("new");
  page.opened.answer = ({ callback }) =>
    callback({ access_token: "new", expires_in: 3599, scope });
  await page.do(page.AutoBackup.save);
  page.drive.passes.add("pass");
  assert.deepEqual(await stored(page), ["二"]);
  // The same while the list of backups is opened.
  page.drive.passes.clear();
  await page.do(page.LibraryTools.showDrive);
  assert.equal(page.messages.at(-1), "Google 的授權時間到了，請再按一次。");
  assert.equal(page.node("#driveList").hidden, true);
  page.drive.passes.add("new");
  await page.do(page.LibraryTools.showDrive);
  assert.match(page.node("#driveList").innerHTML, /1 篇論文 · Mac Safari/);
});
test("Closing Google's window or refusing changes nothing", async () => {
  const page = await site();
  await add(page, paper(1));
  for (const [answer, message] of [
    [
      ({ error_callback }) => error_callback({ type: "popup_closed" }),
      /視窗關掉了/,
    ],
    [({ callback }) => callback({ error: "access_denied" }), /沒有允許/],
  ]) {
    page.opened.answer = answer;
    await page.do(page.AutoBackup.connect);
    assert.match(page.messages.at(-1), message);
    assert.equal(page.state().drive, undefined);
    assert.match(page.panel(), /備份到你自己的 Google Drive/);
  }
});
test("Without a connection a backup waits, and is made as soon as there is one", async () => {
  const page = await connected({}, noted(1, "一"));
  await write(page, 1, "二");
  page.drive.instead = () => null;
  page.set({ tried: null, latest: 0 });
  await page.next();
  assert.match(page.panel(), /上次備份：今天.*連不到 Google Drive/);
  assert.equal(page.state().problem, "", "this passes by itself");
  assert.ok(page.planned());
  assert.equal(page.line(), null);
  assert.equal(page.dot(), false);
  // Not if it takes longer than a day.
  page.set({ since: Date.now() - 25 * hour });
  await page.do(page.AutoBackup.draw);
  assert.match(page.line(), /有超過一天.*。連不到 Google Drive.*<立即備份>/);
  assert.equal(page.dot(), true);
  page.drive.instead = () => undefined;
  page.set({ tried: null, latest: 0 });
  await page.next();
  assert.equal(page.line(), null);
  assert.equal(page.dot(), false);
  assert.deepEqual(await stored(page), ["二"]);
});
test("What only the reader can put right is shown until it works again", async () => {
  const page = await connected({}, noted(1, "一"));
  await write(page, 1, "二");
  page.drive.room = 0;
  page.set({ tried: null, latest: 0 });
  await page.next();
  assert.match(page.line(), /自動備份沒有成功.*空間滿了.*<再試一次>/);
  assert.match(page.panel(), /上次沒有備份成功.*空間滿了/);
  assert.equal(page.dot(), true);
  assert.equal(page.planned(), undefined);
  page.drive.room = Infinity;
  await page.do(page.AutoBackup.save);
  assert.equal(page.line(), null);
  assert.equal(page.dot(), false);
});
test("An empty library never replaces a backup, and a new device is offered a restore", async () => {
  const page = await connected({}, noted(1, "一"), paper(2)),
    { drive } = page;
  await page.do(async () => {
    for (const id of [1, 2]) await page.Catalog.removePaper(page.db, id);
  });
  await page.do(page.AutoBackup.save);
  assert.equal(page.messages.at(-1), "還沒有論文可以備份。");
  assert.deepEqual(await stored(page), ["一"]);
  // Another device with the same account
  const fresh = await connected({ drive });
  assert.equal(drive.of("notes").length, 1, "nothing was stored for it yet");
  assert.match(fresh.node("#driveList").innerHTML, /要還原哪一份.*2 篇論文/);
  const [{ id }] = drive.of("notes");
  await fresh.do(fresh.node("backup " + id).onclick);
  assert.match(fresh.shown.at(-1), /2 篇論文.*合併並還原/);
  assert.doesNotMatch(fresh.shown.at(-1), /不會重複加入|另存一份/);
  await fresh.do(fresh.node("#confirmRestore").onclick);
  assert.deepEqual(
    fresh.papers().map(({ title }) => title),
    ["Paper 1", "Paper 2"],
  );
  // From now on it has backups of its own.
  page.set({ latest: 0 });
  fresh.set({ tried: null, latest: 0 });
  await fresh.next();
  assert.equal(drive.of("notes").length, 2);
  assert.equal(drive.of("pdf").length, 2);
});
test("A restore adds nothing twice, and asks before it stores another version", async () => {
  const page = await connected(
      {},
      noted(1, "一"),
      noted(2, "甲"),
      noted(3, "x"),
    ),
    [{ id }] = page.drive.of("notes"),
    open = () => page.do(page.node("backup " + id).onclick);
  await page.do(page.LibraryTools.showDrive);
  // Everything is still there, and one paper has got another note since.
  await write(page, 1, "一", "二");
  page.drive.log.length = 0;
  await open();
  assert.match(page.shown.at(-1), /這些論文和筆記這裡都有了，不會重複加入/);
  assert.doesNotMatch(page.shown.at(-1), /另存一份/);
  assert.equal(
    page.drive.log.filter((line) => /media/.test(line)).length,
    1,
    "only the notes are downloaded",
  );
  await page.do(page.node("#confirmRestore").onclick);
  assert.equal(page.papers().length, 3);
  assert.equal(page.messages.at(-1), "備份裡的論文這裡都有了");
  // One is gone, and one has lost a note that the backup still has.
  await page.do(() => page.Catalog.removePaper(page.db, 3));
  await write(page, 2, "乙");
  await open();
  assert.match(page.shown.at(-1), /其中 1 篇和它們的筆記這裡已經有了/);
  assert.match(
    page.shown.at(-1),
    /1 篇在這裡的內容和備份不同.*<li>Paper 2<\/li>/,
  );
  page.node("#restoreOther").checked = false;
  await page.do(page.node("#confirmRestore").onclick);
  assert.deepEqual(
    page.papers().map(({ id }) => id),
    [1, 2, 3],
  );
  await open();
  page.node("#restoreOther").checked = true;
  await page.do(page.node("#confirmRestore").onclick);
  const all = page.papers();
  assert.equal(all.length, 4);
  assert.deepEqual(
    all
      .filter(({ title }) => title === "Paper 2")
      .map(({ notes }) => notes[0].t),
    ["乙", "甲"],
  );
});
test("Leaving Google Drive keeps the backups, and coming back goes on with them", async () => {
  const page = await connected({}, noted(1, "一")),
    { device } = page.state();
  await page.do(page.AutoBackup.stop);
  assert.match(page.messages.at(-1), /備份都還在你的 Google Drive 裡/);
  assert.deepEqual(page.state(), { device });
  assert.equal(page.drive.of("pdf").length, 1);
  assert.match(page.panel(), /備份到你自己的 Google Drive/);
  assert.equal(page.line(), null);
  await page.do(page.AutoBackup.connect);
  assert.equal(page.drive.of("notes").length, 1);
  assert.equal(page.state().device, device);
  // With another account it starts from the beginning there.
  page.drive.account = "other@example.com";
  page.set({ pass: null });
  await write(page, 1, "二");
  await page.do(page.AutoBackup.save);
  assert.match(page.panel(), /帳號：other@example\.com/);
});
test("In English, the files and the messages about Google Drive are English", async () => {
  const page = await connected({ texts: language("en") }, paper(1));
  assert.match(page.drive.of("folder")[0].name, /^[\x20-\x7e]+$/);
  assert.match(page.drive.of("notes")[0].name, /^[\x20-\x7e]+$/);
  // As well as what the home page says when a backup is stuck.
  page.set({ pass: null });
  await write(page, 1, "Later");
  page.set({ since: Date.now() - 25 * hour });
  await page.do(page.AutoBackup.draw);
  assert.equal(page.dot(), true);
  assert.match(page.line(), /Google Drive/);
  assert.doesNotMatch(page.line() + page.panel(), /[\u3400-\u9fff]/);
});
