import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { between } from "./assistant.mjs";

const source = readFileSync("public/paper-file.js", "utf8"),
  tool = 'await import("./pdf.min.mjs")';
assert.ok(source.includes(tool));
const settle = async () => {
  for (let n = 0; n < 20; n++) await new Promise((done) => setImmediate(done));
};
// A library for PDFs that counts what was opened and released. A test decides
// when a file is ready, or that it is damaged.
function shelf() {
  const opened = [],
    library = {
      GlobalWorkerOptions: {},
      getDocument({ data }) {
        const task = { name: new TextDecoder().decode(data), destroyed: 0 };
        task.promise = new Promise((ready, damaged) => {
          task.ready = () => ready(task.reader);
          task.damaged = () => damaged(new Error("Invalid PDF"));
        });
        task.destroy = async () => void task.destroyed++;
        task.reader = { name: task.name, destroy: task.destroy };
        opened.push(task);
        return task;
      },
    };
  const PaperFile = Function(
    "library",
    source.replace(tool, "library") + "\nreturn PaperFile",
  )(library);
  return { opened, PaperFile };
}
const paper = (name) => ({ file: new Blob([name]) });
const destroyed = (opened) => opened.map((task) => task.destroyed);

test("Everything that needs the open PDF shares one, which stays until the last of it is done", async () => {
  const { opened, PaperFile } = shelf(),
    a = paper("a"),
    b = paper("b");
  PaperFile.open(a);
  let endOCR;
  const seen = [],
    page = PaperFile.use(a, async (reader) => seen.push(reader.name)),
    ocr = PaperFile.use(a, async (reader) => {
      seen.push(reader.name);
      await new Promise((done) => (endOCR = done));
    });
  await settle();
  assert.equal(opened.length, 1, "asked twice before it was there");
  opened[0].ready();
  await page;
  await PaperFile.use(a, async (reader) => seen.push(reader.name));
  assert.deepEqual(seen, ["a", "a", "a"]);
  assert.deepEqual(destroyed(opened), [0]);
  // Another paper opens while the text of the first is still being read.
  PaperFile.open(b);
  await settle();
  assert.deepEqual(destroyed(opened), [0]);
  endOCR();
  await ocr;
  assert.deepEqual(destroyed(opened), [1]);
  // Nothing was asked of the second paper, so it was never loaded.
  assert.equal(opened.length, 1);
});
test("Papers that open and close quickly leave no PDF behind", async () => {
  const { opened, PaperFile } = shelf(),
    works = [];
  for (let n = 0; n < 12; n++) {
    const p = paper("p" + n);
    PaperFile.open(p);
    works.push(PaperFile.use(p, async (reader) => reader.name));
    if (n % 3 === 0) await settle();
  }
  await settle();
  // They become ready in the opposite order.
  for (const task of [...opened].reverse()) task.ready();
  assert.deepEqual(
    await Promise.all(works),
    works.map((_, n) => "p" + n),
  );
  assert.deepEqual(destroyed(opened), [...Array(11).fill(1), 0]);
  PaperFile.close();
  PaperFile.close();
  assert.deepEqual(destroyed(opened), Array(12).fill(1));
});
test("A damaged file is released, and can be tried again", async () => {
  const { opened, PaperFile } = shelf(),
    a = paper("a");
  PaperFile.open(a);
  const first = PaperFile.use(a, async () => assert.fail()),
    second = PaperFile.use(a, async () => assert.fail());
  await settle();
  opened[0].damaged();
  await assert.rejects(first, /Invalid/);
  await assert.rejects(second, /Invalid/);
  await settle();
  assert.deepEqual(destroyed(opened), [1]);
  const again = PaperFile.use(a, async (reader) => reader.name);
  await settle();
  opened[1].ready();
  assert.equal(await again, "a");
  assert.deepEqual(destroyed(opened), [1, 0]);
  // An error in the work itself does not close the PDF for the others.
  await assert.rejects(
    PaperFile.use(a, async () => {
      throw Error("cancelled");
    }),
    /cancelled/,
  );
  assert.deepEqual(destroyed(opened), [1, 0]);
});
test("A paper that is not open gets a PDF of its own for a moment", async () => {
  const { opened, PaperFile } = shelf(),
    a = paper("a"),
    other = paper("other");
  PaperFile.open(a);
  for (const work of [
    async (reader) => reader.name,
    async () => {
      throw Error("no");
    },
  ]) {
    const done = PaperFile.use(other, work).catch(() => "failed");
    await settle();
    opened.at(-1).ready();
    await done;
  }
  assert.deepEqual(destroyed(opened), [1, 1]);
  // The PDF that was read during the import goes on being used.
  const reader = { name: "imported", ends: 0 };
  reader.destroy = async () => void reader.ends++;
  const imported = paper("imported");
  PaperFile.open(imported, reader);
  assert.equal(await PaperFile.use(imported, async (r) => r), reader);
  assert.equal(opened.length, 2);
  PaperFile.open(a);
  assert.equal(reader.ends, 1);
});
test("Turning pages quickly draws only the last one, with one PDF", async () => {
  const { opened, PaperFile } = shelf(),
    app = readFileSync("public/app.js", "utf8"),
    doc = paper("a"),
    toasts = [],
    painted = [],
    cancelled = [];
  const { renderPDF, stopPainting } = Function(
    "PaperFile",
    "doc",
    "toast",
    `const localTask = () => ({ step() {}, stop() {}, done() {} }), size = 100;
    let rawPosition = null;
    ${between(app, "let painting = null;", "function translateSelection(")}
    return { renderPDF, stopPainting };`,
  )(PaperFile, doc, (text) => toasts.push(text));
  let shown = null;
  const turn = (i) => {
    stopPainting();
    if (shown) shown.isConnected = false;
    shown = { isConnected: true, getContext: () => ({}) };
    return renderPDF(shown, i);
  };
  const waiting = [];
  const reader = (task) =>
    Object.assign(task.reader, {
      getPage: async (n) => ({
        getViewport: () => ({ width: 10, height: 10 }),
        render: () => {
          let end, stop;
          const promise = new Promise((done, fail) => {
            end = done;
            stop = fail;
          });
          waiting.push(() => end(painted.push(n)));
          return {
            promise,
            cancel: () => stop(Error("cancelled " + cancelled.push(n))),
          };
        },
      }),
    });
  PaperFile.open(doc);
  const first = turn(0),
    second = turn(1);
  await settle();
  assert.equal(opened.length, 1);
  reader(opened[0]);
  opened[0].ready();
  await settle();
  // The first page was gone before the PDF was ready.
  assert.equal(waiting.length, 1);
  const third = turn(2);
  await settle();
  assert.deepEqual(cancelled, [2]);
  waiting.at(-1)();
  await Promise.all([first, second, third]);
  assert.deepEqual(painted, [3]);
  assert.deepEqual(toasts, []);
  assert.deepEqual(destroyed(opened), [0]);
});
