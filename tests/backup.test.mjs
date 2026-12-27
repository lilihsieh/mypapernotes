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
