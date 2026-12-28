import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
const load = (path, name, scope = {}) =>
  Function(
    ...Object.keys(scope),
    readFileSync(path, "utf8") + "\nreturn " + name,
  )(...Object.values(scope));
const Catalog = load("public/catalog.js", "Catalog"),
  Records = load("public/records.js", "Records"),
  preferences = new Map(),
  backup = load("public/backup.js", "MarginBackup", {
    Catalog,
    Records,
    readPreference: (key) => preferences.get(key) ?? null,
  });
const source = { i: 0, s: 0, t: "Example" },
  place = { i: 0, layer: 1, s: 8, e: 12, t: "text" };
const paper = {
  id: 12,
  title: "Example",
  author: "A",
  file: new File(["%PDF-1.7\nmy pdf\n%%EOF"], "paper.pdf", {
    type: "application/pdf",
  }),
  parts: [["Page 1", "Example text", "譯文"]],
  notes: [{ t: "個人筆記", i: 0 }],
  marks: [{ t: "text", i: 0, ranges: [place], color: "mint" }],
  saved: [0],
  formats: [{ kind: "bold", ranges: [place] }],
  paragraphTranslations: {
    b0_0: { source: "Example text", text: "譯文", i: 0, history: [] },
  },
  insights: {
    complete: true,
    fields: { 0: { text: "目的", refs: [source], generated: true } },
    chat: [{ q: "問", a: "答", refs: [source], provider: "gemini" }],
    relation: { text: "關聯", focus: "眼動", refs: [source] },
    quotes: [source],
  },
  layouts: [{ front: 0, breaks: [8] }],
  sections: [{ title: "Example", i: 0, s: 0, e: 7, y: null, depth: 0 }],
  sectionVersion: 4,
  pos: 0,
};
const data = {
  docs: [paper],
  folders: [{ id: 1, name: "眼動", color: "#227788", paperIds: [12] }],
  descriptions: [[12, "相關研究"]],
};
test("Complete backup round-trips original PDF, notes, translations, folders, AI and whitelisted settings", async () => {
  const preferences = {
    topic: "眼動",
    "margin.translationLanguage": "ja",
    "margin.panelWidth": "450",
  };
  const blob = await backup.encode(data, {
    ...preferences,
    apiKey: "not allowed",
  });
  assert.ok(!(await blob.text()).includes("not allowed"));
  const result = await backup.decode(blob);
  assert.equal(await result.docs[0].file.text(), await paper.file.text());
  assert.equal(result.docs[0].file.name, "paper.pdf");
  const { file, ...body } = result.docs[0];
  const { file: original, ...expected } = paper;
  assert.deepEqual(body, expected);
  assert.deepEqual(result.folders, data.folders);
  assert.deepEqual(result.descriptions, data.descriptions);
  assert.deepEqual(result.settings, preferences);
  assert.deepEqual(result.report, {
    old: false,
    damaged: [],
    doubtful: [],
    repaired: 0,
  });
});
test("Truncated or invalid backup is rejected before writes", async () => {
  const blob = await backup.encode(data);
  await assert.rejects(backup.decode(blob.slice(0, blob.size - 1)));
  await assert.rejects(backup.decode(new Blob(["garbage"])));
  await assert.rejects(
    backup.decode(
      await backup.encode({
        ...data,
        folders: [{ id: 1, name: "Bad", color: "#abcdef", paperIds: [99] }],
      }),
    ),
  );
});
test("Older text-only records survive a backup even when the original PDF is absent", async () => {
  const legacy = { ...paper, id: -12, file: null };
  const data2 = {
    docs: [legacy],
    folders: [],
    descriptions: [[-12, "legacy note"]],
  };
  const restored = await backup.decode(await backup.encode(data2));
  assert.equal(restored.docs[0].file, null);
  assert.equal(restored.docs[0].notes[0].t, paper.notes[0].t);
});
// Safari's database keeps the whole source when it is given a part of a file.
const stored = (record, blob) => ({
  ...record,
  file: new File([blob], record.file.name, { type: "application/pdf" }),
});
const pdf = (text, name = "main.pdf") =>
  new File(["%PDF-1.7\n" + text + "\n%%EOF"], name, {
    type: "application/pdf",
  });
const entry = (id, title, text, file) => ({
  id,
  title,
  file: pdf(file),
  parts: [["1", text]],
  notes: [],
  marks: [],
  saved: [],
});
const library = [
  entry(21, "One", "a", "first"),
  entry(22, "Two", "b", "second"),
  entry(23, "Scan", "", "third"),
  entry(24, "Copy", "", "fourth"),
];
const all = { docs: library, folders: [], descriptions: [] };
test("Papers that Safari stored with the whole backup file get their own PDF back", async () => {
  const blob = await backup.encode(all),
    text = async (record) => (await backup.load(record)).file.text();
  for (const record of library) {
    assert.equal(await text(stored(record, blob)), await record.file.text());
    assert.equal(await text(record), await record.file.text());
  }
  // A second copy has another id, and "main.pdf" is a very common name.
  const copy = (n) => stored({ ...library[n], id: 900 + n }, blob);
  assert.equal(await text(copy(0)), await library[0].file.text());
  assert.equal(await text(copy(1)), await library[1].file.text());
  // Two scans without any text cannot be told apart, so nothing is guessed.
  assert.equal(await text(copy(2)), await blob.text());
});
test("A backup made from such papers can be restored after all", async () => {
  const nested = (docs, blob) => ({
    ...all,
    docs: docs.map((record) => stored(record, blob)),
  });
  const once = await backup.encode(nested(library, await backup.encode(all))),
    twice = await backup.encode(nested(library, once));
  for (const file of [once, twice]) {
    const { docs } = await backup.decode(file);
    assert.deepEqual(
      await Promise.all(docs.map((record) => record.file.text())),
      await Promise.all(library.map((record) => record.file.text())),
    );
    assert.deepEqual(
      docs.map((record) => record.file.name),
      library.map((record) => record.file.name),
    );
  }
});
test("A PDF that cannot be read is named, and is never backed up as if it were fine", async () => {
  const broken = { ...paper, title: "壞掉的論文", file: new File(["x"], "a") },
    lost = Object.assign(pdf("gone"), {
      arrayBuffer: () => Promise.reject(Error("NotFoundError")),
    });
  await assert.rejects(
    backup.create({ ...all, docs: [...library, broken] }),
    (e) => e.name === "BadBackup" && /壞掉的論文/.test(e.message),
  );
  await assert.rejects(
    backup.create({ ...all, docs: [{ ...broken, file: lost }] }),
    (e) => e.name === "BadBackup" && /壞掉的論文/.test(e.message),
  );
  await assert.rejects(backup.load({ ...paper, file: lost }));
  const { file, ...older } = paper;
  assert.equal((await backup.load(older)).file, undefined);
});
// The same backup with other details, and with some bytes of its PDFs changed.
async function rewritten(blob, change, swap = (bytes) => bytes) {
  const bytes = new Uint8Array(await blob.arrayBuffer()),
    n = new DataView(bytes.buffer).getUint32(8),
    details = JSON.parse(new TextDecoder().decode(bytes.slice(12, 12 + n)));
  change?.(details);
  const json = new TextEncoder().encode(JSON.stringify(details)),
    header = bytes.slice(0, 12);
  new DataView(header.buffer).setUint32(8, json.length);
  return new Blob([header, json, swap(bytes.slice(12 + n))]);
}
test("A PDF whose content changed in the backup is noticed, and the rest is still restored", async () => {
  const blob = await backup.encode(all),
    flipped = await rewritten(blob, null, (pdfs) => {
      // One letter of the second PDF. The length stays the same.
      const at = new TextDecoder().decode(pdfs).indexOf("second");
      pdfs[at] ^= 1;
      return pdfs;
    });
  assert.equal(flipped.size, blob.size);
  const { docs, report } = await backup.decode(flipped);
  assert.deepEqual(report.damaged, ["Two"]);
  assert.equal(docs.length, 4);
  // The bytes are handed over as they are. Many damaged files still open.
  assert.match(await docs[1].file.text(), /%PDF-1\.7\nrecond/);
  await assert.rejects(backup.verify(flipped), /Two/);
  await backup.verify(blob);
});
test("A paper keeps its text and notes when its file in the backup is no PDF at all", async () => {
  const erased = await rewritten(await backup.encode(data), null, (pdfs) =>
      pdfs.fill(32),
    ),
    { docs, report } = await backup.decode(erased);
  assert.deepEqual(report.damaged, ["Example"]);
  assert.equal(docs[0].file, null);
  assert.deepEqual(docs[0].notes, paper.notes);
});
test("A file that only has the beginning of a PDF is pointed out", async () => {
  const stump = {
      ...entry(31, "Stump", "text", ""),
      file: new File(["%PDF-1.7"], "stump.pdf", { type: "application/pdf" }),
    },
    { report } = await backup.decode(
      await backup.encode({ ...all, docs: [...library, stump] }),
    );
  assert.deepEqual(
    report.doubtful.map((record) => record.title),
    ["Stump"],
  );
  assert.deepEqual(report.damaged, []);
});
test("Backups from before the checksums are restored, with a word about it", async () => {
  const older = await rewritten(await backup.encode(all), (details) => {
      delete details.id;
      for (const record of details.docs) delete record.file.sum;
    }),
    { docs, report } = await backup.decode(older);
  assert.equal(report.old, true);
  assert.deepEqual(report.damaged, []);
  assert.equal(await docs[0].file.text(), await library[0].file.text());
});
test("Details of a backup that do not fit its papers are put right while it is read", async () => {
  const evil = "0);alert(1);//",
    blob = await rewritten(await backup.encode(data), (details) => {
      const [record] = details.docs;
      record.saved.push(12);
      record.insights.fields[0].refs[0].i = evil;
      record.insights.chat[0].refs[0].s = evil;
    }),
    { docs, report } = await backup.decode(blob);
  assert.equal(report.repaired, 3);
  assert.deepEqual(docs[0].saved, [0]);
  assert.deepEqual(docs[0].insights.fields[0].refs, []);
  assert.deepEqual(docs[0].insights.chat[0].refs, [source]);
  assert.doesNotMatch(JSON.stringify(docs[0]), /alert/);
  assert.deepEqual(docs[0].notes, paper.notes);
});
test("A file with more text than a browser can read is refused before it is read", async () => {
  const header = new Uint8Array(12),
    read = [];
  header.set(new TextEncoder().encode("MARGIN1\n"));
  new DataView(header.buffer).setUint32(8, 401 * 1048576);
  const file = {
    size: 500 * 1048576,
    slice: (from, to) => {
      read.push([from, to]);
      return { arrayBuffer: async () => header.slice(from, to).buffer };
    },
  };
  await assert.rejects(backup.decode(file), /超過 400 MB/);
  assert.deepEqual(read, [[0, 12]]);
});
test("A backup is told from every other file by its content", async () => {
  const one = await backup.encode(data),
    two = await backup.encode(data);
  // The same library, for example from another computer. Even the size agrees.
  assert.equal(one.size, two.size);
  assert.match(await backup.mark(one), /^[\da-f]{64}$/);
  assert.equal(await backup.mark(one), await backup.mark(new Blob([one])));
  assert.notEqual(await backup.mark(one), await backup.mark(two));
  for (const other of ["", "MARGIN1\n", "a text file with some words"])
    assert.equal(await backup.mark(new Blob([other])), "");
});
test("The choice to send papers to Gemini by themselves never travels with a backup", async () => {
  preferences.set("margin.geminiAuto", "on").set("margin.sort", "title");
  const { blob } = await backup.create(data);
  assert.deepEqual((await backup.decode(blob)).settings, {
    "margin.sort": "title",
  });
  preferences.clear();
  // Earlier versions put it into the file.
  for (const value of ["on", "off", "maybe", 1, null])
    assert.deepEqual(
      (
        await backup.decode(
          await rewritten(blob, (details) => {
            details.settings["margin.geminiAuto"] = value;
          }),
        )
      ).settings,
      { "margin.sort": "title" },
    );
});

const work = Catalog.cleanWork({
  title: "Example",
  authors: ["Ada Lovelace"],
  year: 2020,
  doi: "10.1/example",
});
const extras = [
  [
    "study:12",
    {
      status: "done",
      brief: { text: "一句話", by: "ai" },
      cells: { method: "眼動儀" },
      work,
    },
  ],
  ["wish:doi:10.1/other", { work, added: 5 }],
];
test("Reading status, summaries, the table and the reading list are in the backup", async () => {
  const blob = await backup.encode(
      { ...data, extras },
      { "margin.language": "en" },
    ),
    result = await backup.decode(blob);
  assert.deepEqual(result.extras, extras);
  assert.deepEqual(result.descriptions, data.descriptions);
  assert.deepEqual(result.settings, { "margin.language": "en" });
  // An open tab with the previous version writes everything into one list.
  const mixed = await backup.decode(
    await backup.encode({
      ...data,
      descriptions: [...data.descriptions, ...extras],
    }),
  );
  assert.deepEqual(mixed.extras, extras);
  assert.deepEqual(mixed.descriptions, data.descriptions);
});
test("An older backup without them is restored as before", async () => {
  const blob = await backup.encode(data);
  assert.deepEqual((await backup.decode(blob)).extras, []);
  const older = await backup.decode(
    await rewritten(blob, (details) => delete details.extras),
  );
  assert.deepEqual(older.extras, []);
  assert.deepEqual(older.descriptions, data.descriptions);
});
test("Damaged or unknown extras are left out, and the papers are restored all the same", async () => {
  const result = await backup.decode(
    await backup.encode({
      ...data,
      extras: [
        ...extras,
        null,
        ["study:99", { status: "done" }],
        ["study:x", { status: "done" }],
        ["study:12.5", { status: "done" }],
        ["other:12", { status: "done" }],
        ["wish:broken", { work: { title: "" } }],
        ["wish:" + "x".repeat(600), { work }],
        ["wish:text", "text"],
        [12, "not an extra"],
      ],
    }),
  );
  assert.deepEqual(result.extras, extras);
  assert.equal(result.docs.length, 1);
  for (const wrong of ["text", 5, { a: 1 }, null])
    assert.deepEqual(
      (await backup.decode(await backup.encode({ ...data, extras: wrong })))
        .extras,
      [],
    );
});
