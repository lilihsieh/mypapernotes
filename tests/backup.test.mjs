import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const Catalog = Function(
  readFileSync("public/catalog.js", "utf8") + "\nreturn Catalog",
)();
const backup = Function(
  "Catalog",
  readFileSync("public/backup.js", "utf8") + "\nreturn MarginBackup",
)(Catalog);
const paper = {
  id: 12,
  title: "Example",
  author: "A",
  file: new File(["%PDF-1.7\nmy pdf"], "paper.pdf", {
    type: "application/pdf",
  }),
  parts: [["Page 1", "Example text", "譯文"]],
  notes: [{ t: "個人筆記" }],
  marks: [{ t: "highlight" }],
  saved: [0],
  formats: [{ i: 0 }],
  paragraphTranslations: { b0: { text: "譯文" } },
  insights: { complete: true },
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
  const blob = backup.encode(data, { ...preferences, apiKey: "not allowed" });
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
});
test("Truncated or invalid backup is rejected before writes", async () => {
  const blob = backup.encode(data);
  await assert.rejects(backup.decode(blob.slice(0, blob.size - 1)));
  await assert.rejects(backup.decode(new Blob(["garbage"])));
  await assert.rejects(
    backup.decode(
      backup.encode({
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
  const restored = await backup.decode(backup.encode(data2));
  assert.equal(restored.docs[0].file, null);
  assert.equal(restored.docs[0].notes[0].t, paper.notes[0].t);
});
// Safari's database keeps the whole source when it is given a part of a file.
const stored = (record, blob) => ({
  ...record,
  file: new File([blob], record.file.name, { type: "application/pdf" }),
});
const pdf = (text, name = "main.pdf") =>
  new File(["%PDF-1.7\n" + text], name, { type: "application/pdf" });
const library = [
  { ...paper, id: 21, title: "One", file: pdf("first"), parts: [["1", "a"]] },
  { ...paper, id: 22, title: "Two", file: pdf("second"), parts: [["1", "b"]] },
  { ...paper, id: 23, title: "Scan", file: pdf("third"), parts: [["1", ""]] },
  { ...paper, id: 24, title: "Copy", file: pdf("fourth"), parts: [["1", ""]] },
];
const all = { docs: library, folders: [], descriptions: [] };
test("Papers that Safari stored with the whole backup file get their own PDF back", async () => {
  const blob = backup.encode(all),
    text = async (record) => (await backup.load(record)).file.text();
  for (const record of library) {
    assert.equal(await text(stored(record, blob)), await record.file.text());
    assert.equal(await text(record), await record.file.text());
  }
  // A second copy has another id, and "main.pdf" is a very common name.
  const copy = (n) => stored({ ...library[n], id: 900 + n }, blob);
  assert.equal(await text(copy(0)), "%PDF-1.7\nfirst");
  assert.equal(await text(copy(1)), "%PDF-1.7\nsecond");
  // Two scans without any text cannot be told apart, so nothing is guessed.
  assert.equal(await text(copy(2)), await blob.text());
});
test("A backup made from such papers can be restored after all", async () => {
  const nested = (docs, blob) => ({
    ...all,
    docs: docs.map((record) => stored(record, blob)),
  });
  const once = backup.encode(nested(library, backup.encode(all))),
    twice = backup.encode(nested(library, once));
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
    backup.decode(backup.encode({ ...all, docs: [...library, broken] })),
    /壞掉的論文/,
  );
  await assert.rejects(backup.load({ ...paper, file: lost }));
  const { file, ...older } = paper;
  assert.equal((await backup.load(older)).file, undefined);
});
