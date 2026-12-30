import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { memory } from "./database.mjs";
const load = (path, name, scope = {}) =>
  Function(
    ...Object.keys(scope),
    readFileSync(path, "utf8") + "\nreturn " + name,
  )(...Object.values(scope));
const Catalog = load("public/catalog.js", "Catalog"),
  Records = load("public/records.js", "Records"),
  PaperOutline = load("public/outline.js", "PaperOutline"),
  Annotations = load("public/annotations.js", "Annotations", { PaperOutline }),
  Versions = load("public/versions.js", "Versions", {
    PaperOutline,
    Annotations,
  }),
  preferences = new Map(),
  backup = load("public/backup.js", "MarginBackup", {
    Catalog,
    Records,
    Versions,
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

test("A backup can be taken apart into its notes and PDFs, and put together again", async () => {
  const twin = { ...entry(25, "Twin", "c", "first") },
    bare = { ...entry(26, "Text only", "d", ""), file: null },
    { blob } = await backup.create({
      ...data,
      docs: [paper, ...library, twin, bare],
      extras,
    }),
    { head, pdfs, count } = await backup.apart(blob);
  assert.equal(count, 7);
  // "Twin" has the same PDF as "One".
  assert.equal(pdfs.size, 5);
  assert.ok(head.size < blob.size);
  assert.match(await backup.mark(head), /^[\da-f]{64}$/);
  const asked = [],
    { file, missing } = await backup.together(head, async (sum, n, all) => {
      asked.push(n + "/" + all);
      return new Blob([await pdfs.get(sum).file.arrayBuffer()]);
    });
  assert.deepEqual(missing, []);
  assert.deepEqual(asked, ["0/6", "1/6", "2/6", "3/6", "4/6", "5/6"]);
  assert.equal(await backup.mark(file), await backup.mark(blob));
  // One PDF cannot be found any more, and another one has changed its length.
  const [first, second] = pdfs.keys(),
    less = await backup.together(head, async (sum) =>
      sum === first
        ? undefined
        : sum === second
          ? new Blob(["short"])
          : pdfs.get(sum).file,
    ),
    { docs, report } = await backup.decode(less.file);
  assert.deepEqual(less.missing, ["Example", "One", "Twin"]);
  assert.deepEqual(report.damaged, []);
  assert.deepEqual(docs[0].notes, paper.notes);
  assert.equal(docs[0].file, null);
  assert.equal(await docs[2].file.text(), await library[1].file.text());
});
test("The file with only the notes is restored without PDFs, and never counts as a backup", async () => {
  const { blob } = await backup.create({ ...data, docs: [paper] }),
    { head } = await backup.apart(blob),
    { docs, folders, report } = await backup.decode(head);
  assert.equal(report.alone, true);
  assert.equal(docs[0].file, null);
  assert.deepEqual(docs[0].notes, paper.notes);
  assert.deepEqual(docs[0].marks, paper.marks);
  assert.equal(folders[0].name, "眼動");
  await assert.rejects(backup.verify(head), /Example/);
  // Half a file is still refused.
  await assert.rejects(backup.decode(blob.slice(0, head.size + 5)));
  // One without any PDF has nothing missing.
  const text = await backup.encode({
    ...all,
    docs: [{ ...paper, file: null }],
  });
  assert.equal((await backup.decode(text)).report.alone, undefined);
  await backup.verify(text);
});
// A database with the papers and folders of one backup.
async function stocked(library) {
  const Catalog = load("public/catalog.js", "Catalog", {
      indexedDB: memory(),
    }),
    db = await Catalog.open(null, () => {}),
    decoded = await backup.decode(await backup.encode(library));
  await backup.merge(db, decoded);
  return { db, Catalog, browse: () => Catalog.browse(db) };
}
test("Papers that are here with all their notes are told from those that differ", async () => {
  const study = (cells, brief) => [
      "study:21",
      { status: "done", cells, brief },
    ],
    here = {
      docs: [
        {
          ...library[0],
          notes: [
            { t: "Eins", i: 0 },
            { t: "Zwei", i: 0 },
          ],
          saved: [0],
        },
        { ...library[1], notes: [{ t: "Mein Stand", i: 0 }] },
      ],
      folders: [],
      descriptions: [[21, "Worum es geht"]],
      extras: [study({ method: "Umfrage" }, { text: "Mein Satz", by: "me" })],
    },
    { db } = await stocked(here),
    compare = async (docs, descriptions = [], extras = []) => {
      const found = await backup.compare(
        db,
        await backup.decode(
          await backup.encode({ docs, folders: [], descriptions, extras }),
        ),
      );
      return [[...found.same], [...found.other]];
    },
    one = here.docs[0];
  assert.deepEqual(await compare(here.docs, here.descriptions, here.extras), [
    [21, 22],
    [],
  ]);
  // Less than what is here
  assert.deepEqual(
    await compare([{ ...one, notes: [one.notes[1]], saved: [] }]),
    [[21], []],
  );
  // Something that is not here
  for (const more of [
    { notes: [...one.notes, { t: "Drei", i: 0 }] },
    { notes: [{ t: "Eins", i: 0, quote: "a" }] },
    {
      marks: [
        {
          t: "a",
          i: 0,
          ranges: [{ ...place, s: 0, e: 1, t: "a" }],
          color: "mint",
        },
      ],
    },
    { cite: "Eigene Angabe" },
    { parts: [["1", "a", "Übersetzung"]] },
    {
      parts: [
        ["1", "a", ""],
        ["2", "more", ""],
      ],
    },
    { file: library[1].file },
    {
      insights: {
        fields: { 0: { text: "Ziel", refs: [], generated: true } },
        chat: [],
        quotes: [],
      },
    },
  ])
    assert.deepEqual(
      await compare([{ ...one, ...more }]),
      [[], [21]],
      JSON.stringify(more).slice(0, 60),
    );
  assert.deepEqual(await compare([one], [[21, "Etwas anderes"]]), [[], [21]]);
  assert.deepEqual(await compare([one], [], [study({ method: "Labor" })]), [
    [],
    [21],
  ]);
  // What the website has worked out by itself does not count.
  assert.deepEqual(
    await compare(
      [
        {
          ...one,
          pos: 0,
          sections: [{ title: "a", i: 0, s: 0, e: 1, y: null, depth: 0 }],
        },
      ],
      [],
      [study({ method: "Umfrage" }, { text: "From Gemini", by: "ai" })],
    ),
    [[21], []],
  );
  // A paper that is not here at all is in neither list.
  assert.deepEqual(await compare([library[2]]), [[], []]);
});
test("A backup from before the website could read all signs still has the same papers", async () => {
  const before = "1 2008 VIX\n2 2009 VIX 3 \uf061 = 2 and so on",
    now =
      "1 波動 2008 年的 VIX 指標\n2 以及 2009 年的 VIX 指標 3 說明 α = 2 時的結果 and so on",
    of = (t) => {
      const s = before.indexOf(t);
      return { i: 0, layer: 1, s, e: s + t.length, t };
    },
    line = (title, author) =>
      (author || "[Authors]") +
      " (2009). " +
      title +
      ". [Journal, volume, pages, DOI]",
    old = {
      ...library[0],
      title: "untitled",
      author: "jlo-1",
      cite: line("untitled", "jlo-1"),
      parts: [
        ["1", before, ""],
        ["2", "", ""],
      ],
      notes: [{ t: "Eins", i: 0, quote: "2008 VIX", ranges: [of("2008 VIX")] }],
      marks: [{ t: "2009 VIX", i: 0, ranges: [of("2009 VIX")], color: "mint" }],
      formats: [{ kind: "bold", ranges: [of("= 2")] }],
      saved: [],
    },
    // The same paper after it has been opened in the new version.
    opened = structuredClone({ ...old, file: null });
  opened.parts[0][1] = now;
  Annotations.follow(opened, 0, before);
  Object.assign(opened, {
    file: old.file,
    title: "波動指標",
    author: "",
    cite: line("波動指標"),
  });
  assert.equal(opened.marks[0].ranges[0].t, "2009 年的 VIX");
  const compare = async (here, there) => {
    const only = (paper) => ({ docs: [paper], folders: [], descriptions: [] }),
      { db } = await stocked(only(here)),
      found = await backup.compare(
        db,
        await backup.decode(await backup.encode(only(there))),
      );
    return found.same.size === 1;
  };
  // It does not matter which of them is the older one.
  assert.equal(await compare(opened, old), true);
  assert.equal(await compare(old, opened), true);
  // What only the backup has still counts.
  const more = [
    { marks: [...old.marks, { t: "1", i: 0, ranges: [of("1")] }] },
    { notes: [...old.notes, { t: "Zwei", i: 0 }] },
    { formats: [{ kind: "underline", ranges: [of("= 2")] }] },
    { cite: "Eigene Angabe" },
    {
      parts: [
        ["1", before.replace("so on", "nothing else"), ""],
        ["2", "", ""],
      ],
    },
    {
      parts: [
        ["1", before, ""],
        ["2", "typed from the picture", ""],
      ],
    },
    { ocrPages: { 0: true } },
  ];
  for (const change of more)
    assert.equal(
      await compare(opened, { ...old, ...change }),
      false,
      JSON.stringify(change).slice(0, 60),
    );
});
test("Papers that are left out are not stored again, and folders with the same name become one", async () => {
  const folder = (id, name, paperIds) => ({
      id,
      name,
      color: "#227788",
      paperIds,
    }),
    { db, browse, Catalog } = await stocked({
      docs: library.slice(0, 2),
      folders: [folder(1, "Scrolling", [21]), folder(2, "Nur hier", [22])],
      descriptions: [
        [21, "hier"],
        ["unattached", "alte Zeile"],
      ],
    }),
    from = await backup.decode(
      await backup.encode({
        docs: library.slice(0, 3),
        folders: [
          folder(1, "scrolling ", [21, 22, 23]),
          folder(2, "Neu", [21, 23]),
        ],
        descriptions: [
          [21, "aus dem Backup"],
          [23, "neu"],
          ["unattached", "alte Zeile"],
        ],
        extras: [
          ["study:21", { status: "done" }],
          ["study:23", { status: "reading" }],
        ],
      }),
    ),
    done = await backup.merge(db, from, new Set([21, 22])),
    { summaries, folders } = await browse(),
    named = Object.fromEntries(folders.map((f) => [f.name, f.paperIds]));
  assert.deepEqual(done, { empty: false, count: 1 });
  assert.deepEqual(summaries.map(({ id }) => id).sort(), [21, 22, 23]);
  // Paper 22 was taken out of this folder here, so it does not come back.
  assert.deepEqual(named, {
    Scrolling: [21, 23],
    "Nur hier": [22],
    Neu: [21, 23],
  });
  const about = (id) => summaries.find((entry) => entry.id === id);
  assert.equal(about(21).description, "hier");
  assert.equal(about(21).study?.status, undefined);
  assert.equal(about(23).description, "neu");
  assert.equal(about(23).study.status, "reading");
  // The same text without a paper is kept once.
  const loose = await new Promise((resolve) => {
    const request = db
      .transaction("descriptions")
      .objectStore("descriptions")
      .get("unattached");
    request.onsuccess = () => resolve(request.result);
  });
  assert.equal(loose, "alte Zeile");
  // Another version of a paper gets its own place in the folders.
  const again = await backup.merge(db, from, new Set([22, 23]));
  assert.equal(again.count, 1);
  const after = await browse(),
    copy = after.summaries.find(({ id }) => ![21, 22, 23].includes(id)).id;
  assert.deepEqual(after.folders.find((f) => f.name === "Scrolling").paperIds, [
    21,
    23,
    copy,
  ]);
  assert.equal((await Catalog.read(db, copy)).title, "One");
});
