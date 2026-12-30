import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
import { between } from "./assistant.mjs";
import { settle } from "./settle.mjs";

const source = readFileSync("public/paper-file.js", "utf8"),
  tool = 'await import("./pdf.min.mjs")';
assert.ok(source.includes(tool));
// A library for PDFs that counts what was opened and released. A test decides
// when a file is ready, or that it is damaged.
function shelf(fetch, FontSigns, FontShapes) {
  const opened = [],
    library = {
      GlobalWorkerOptions: {},
      getDocument(options) {
        const { data, CMapReaderFactory, StandardFontDataFactory } = options;
        const task = {
          name: new TextDecoder().decode(data),
          names: !!options.fontExtraProperties,
          destroyed: 0,
          maps: new CMapReaderFactory({}),
          fonts: new StandardFontDataFactory({}),
        };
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
    "fetch",
    "FontSigns",
    "FontShapes",
    source.replace(tool, "library") + "\nreturn PaperFile",
  )(library, fetch, FontSigns, FontShapes);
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
  // Only the last one stays. The files may have been read in another order.
  assert.deepEqual(
    opened.map(({ name, destroyed }) => name + " " + destroyed).sort(),
    works.map((_, n) => "p" + n + (n === 11 ? " 0" : " 1")).sort(),
  );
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

// ---- Signs that a PDF only names. The website has a file for them.
const signs = readFileSync("public/pdf-signs.json");
// A small PDF with a line of Chinese, as many programs write it: the bytes of an
// old encoding, without the font and without a table of its characters.
function chinese(bytes) {
  const text = "BT /F1 20 Tf 20 100 Td <" + bytes + "> Tj ET",
    parts = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R " +
        "/Resources << /Font << /F1 5 0 R >> >> >>",
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
      "<< /Type /Font /Subtype /Type0 /BaseFont /MingLiU " +
        "/Encoding /ETen-B5-H /DescendantFonts [6 0 R] >>",
      "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /MingLiU /DW 1000 " +
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (CNS1) " +
        "/Supplement 0 >> /FontDescriptor 7 0 R >>",
      "<< /Type /FontDescriptor /FontName /MingLiU /Flags 4 /ItalicAngle 0 " +
        "/FontBBox [0 -200 1000 900] /Ascent 900 /Descent -200 " +
        "/CapHeight 700 /StemV 80 >>",
    ];
  let file = "%PDF-1.7\n";
  const places = parts.map((part, n) => {
    const at = file.length;
    file += `${n + 1} 0 obj\n${part}\nendobj\n`;
    return String(at).padStart(10, "0") + " 00000 n \n";
  });
  const at = file.length;
  return new Blob([
    file +
      `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${places.join("")}` +
      `trailer << /Size ${parts.length + 1} /Root 1 0 R >>\n` +
      `startxref\n${at}\n%%EOF`,
  ]);
}
// The same page with the website's own reader for PDFs.
async function lineOf(bytes, fetch) {
  const library = await import("../public/pdf.min.mjs"),
    worker = new URL("../public/pdf.worker.min.mjs", import.meta.url).href,
    names = '"./pdf.worker.min.mjs"';
  assert.ok(source.includes(names));
  const PaperFile = Function(
      "library",
      "worker",
      "fetch",
      source.replace(tool, "library").replace(names, "worker") +
        "\nreturn PaperFile",
    )(library, worker, fetch),
    pdf = PaperFile.load(chinese(bytes)),
    page = await (await pdf.promise).getPage(1),
    { items } = await page.getTextContent();
  await pdf.end();
  return [items.map((x) => x.str).join(""), pdf.incomplete];
}
test("A Chinese PDF that only names its signs is read with all of them", async (t) => {
  // The reader for PDFs says that it is not made for Node.js.
  for (const name of ["log", "warn"]) t.mock.method(console, name, () => {});
  const asked = [],
    bytes = "A4A4A4E5BDD7A4E5";
  assert.deepEqual(
    await lineOf(bytes, async (name) => {
      asked.push(name);
      return new Response(signs);
    }),
    ["中文論文", false],
  );
  assert.deepEqual(asked, ["./pdf-signs.json"]);
  // When the file does not arrive, the reader knows that signs are missing.
  assert.deepEqual(
    await lineOf(bytes, async () => new Response("", { status: 503 })),
    ["", true],
  );
});
test("The file with the signs is loaded once, and only for a PDF that asks", async () => {
  let answer = async () => new Response(signs);
  const asked = [],
    { opened, PaperFile } = shelf(async (name) => {
      asked.push(name);
      return answer();
    }),
    all = JSON.parse(signs),
    [a, b, c] = ["a", "b", "c"].map(paper);
  const start = async (p) => {
    PaperFile.open(p);
    const done = PaperFile.use(p, async (reader, pdf) => pdf);
    await settle();
    opened.at(-1).ready();
    return [opened.at(-1), await done];
  };
  const [first, one] = await start(a),
    [second, two] = await start(b);
  assert.deepEqual(asked, []);
  const [map, font] = await Promise.all([
    first.maps.fetch({ name: "ETen-B5-H" }),
    second.fonts.fetch({ filename: "FoxitSymbol.pfb" }),
  ]);
  assert.deepEqual(asked, ["./pdf-signs.json"]);
  assert.equal(map.isCompressed, true);
  assert.deepEqual(
    [map.cMapData, font].map((x) => Buffer.from(x).toString("base64")),
    [all.maps["ETen-B5-H"], all.fonts["FoxitSymbol.pfb"]],
  );
  // A name that no PDF should use is only a mistake in this PDF.
  await assert.rejects(first.maps.fetch({ name: "toString" }), /Unknown/);
  await assert.rejects(first.maps.fetch({ name: "UniCNS-UTF32-H" }), /Unknown/);
  assert.deepEqual([one.incomplete, two.incomplete], [false, false]);
  assert.equal(asked.length, 1);
  // Everything that a PDF can name is there, also what one map takes from
  // another one.
  const names =
    "83pv-RKSJ-H 90ms-RKSJ-H 90msp-RKSJ-H 90pv-RKSJ-H Add-RKSJ-H B5pc-H " +
    "CNS-EUC-H ETen-B5-H ETenms-B5-H EUC-H Ext-RKSJ-H GB-EUC-H GBK-EUC-H " +
    "GBK2K-H GBKp-EUC-H GBpc-EUC-H H HKscs-B5-H KSC-EUC-H KSCms-UHC-H " +
    "KSCms-UHC-HW-H KSCpc-EUC-H UniCNS-UCS2-H UniCNS-UTF16-H UniGB-UCS2-H " +
    "UniGB-UTF16-H UniJIS-UCS2-H UniJIS-UCS2-HW-H UniJIS-UTF16-H " +
    "UniKS-UCS2-H UniKS-UTF16-H";
  for (const name of names.split(" ")) {
    assert.ok(all.maps[name], name);
    const upright = name.replace(/H$/, "V");
    if (!["83pv-RKSJ-V", "KSCpc-EUC-V"].includes(upright))
      assert.ok(all.maps[upright], upright);
  }
  for (const name of ["CNS1", "GB1", "Japan1", "Korea1"])
    assert.ok(all.maps["Adobe-" + name + "-UCS2"], name);
  assert.deepEqual(Object.keys(all.fonts), [
    "FoxitDingbats.pfb",
    "FoxitSymbol.pfb",
  ]);
});
test("A PDF without its signs is opened again when they can be loaded", async () => {
  let answer = async () => {
    throw TypeError("Load failed");
  };
  const asked = [],
    { opened, PaperFile } = shelf((name) => {
      asked.push(name);
      return answer();
    }),
    a = paper("a");
  PaperFile.open(a);
  let endFirst;
  const seen = [],
    first = PaperFile.use(a, async (reader, pdf) => {
      await assert.rejects(
        opened[0].maps.fetch({ name: "ETen-B5-H" }),
        /failed/,
      );
      seen.push(pdf.incomplete);
      await new Promise((done) => (endFirst = done));
    }),
    second = PaperFile.use(a, async (reader, pdf) => seen.push(pdf.incomplete));
  await settle();
  opened[0].ready();
  await second;
  await settle();
  // It stays until the last work with it is done.
  assert.deepEqual(destroyed(opened), [0]);
  answer = async () => new Response(signs);
  endFirst();
  await first;
  assert.deepEqual(destroyed(opened), [1]);
  const again = PaperFile.use(a, async (reader, pdf) => {
    const { cMapData } = await opened[1].maps.fetch({ name: "ETen-B5-H" });
    assert.ok(cMapData.length > 100);
    seen.push(pdf.incomplete);
  });
  await settle();
  opened[1].ready();
  await again;
  assert.deepEqual(asked, ["./pdf-signs.json", "./pdf-signs.json"]);
  assert.equal(seen.at(-1), false);
  // This one goes on being used.
  assert.deepEqual(destroyed(opened), [1, 0]);
});

test("A PDF is not called damaged when the library could not be loaded", async () => {
  const load = (library) =>
    Function(
      "library",
      source.replace(tool, "await library()") + "\nreturn PaperFile.load",
    )(library);
  const failing = (error) => async () => ({
    GlobalWorkerOptions: {},
    getDocument: () => ({
      promise: Promise.reject(error),
      destroy: async () => {},
    }),
  });
  // Without a connection there is no library, or its other half is missing.
  for (const library of [
    () => Promise.reject(TypeError("Importing a module script failed.")),
    failing(Error("Setting up fake worker failed")),
  ]) {
    const pdf = load(library)(new Blob(["a"]));
    await assert.rejects(pdf.promise, /failed/);
    assert.equal(pdf.incomplete, true);
  }
  for (const name of ["InvalidPDFException", "PasswordException"]) {
    const error = Object.assign(Error("The file"), { name }),
      pdf = load(failing(error))(new Blob(["a"]));
    await assert.rejects(pdf.promise, { name });
    assert.equal(pdf.incomplete, false, name);
  }
});

test("A second reader tells the names of the signs, only as long as it is needed", async () => {
  const asked = [],
    joined = [],
    { opened, PaperFile } = shelf(null, {
      odd: (items, tex) => items.includes("odd") && asked.push(tex),
      rare: () => [],
      repair: (...all) => all,
      accented: (items, tex) => (joined.push([items, tex]), items),
    }),
    pdf = PaperFile.load(new Blob(["a"])),
    page = {
      getTextContent: async () => ({ items: [{ fontName: "f1" }] }),
      getOperatorList: async () => "operators",
      // A font arrives a moment later than the page.
      commonObjs: { get: (name, done) => setImmediate(done, "font " + name) },
      cleanup: () => released++,
    };
  let released = 0;
  await settle();
  opened[0].ready();
  await pdf.promise;
  assert.equal(opened[0].names, false);
  const fine = ["fine"];
  assert.equal(await pdf.signs.of(1, fine, true), fine);
  assert.equal(opened.length, 1, "not opened for a page without doubts");
  assert.deepEqual(
    joined,
    [[fine, true]],
    "its accents are joined all the same",
  );
  const look = async (number) => {
    const work = pdf.signs.of(number, ["odd"], true);
    await settle();
    const task = opened.at(-1);
    task.reader.getPage = async (n) => ((task.page = n), page);
    task.ready();
    return work;
  };
  const repaired = await look(3),
    [items, own, operators, fontOf] = repaired;
  assert.equal(joined[1][0], repaired, "first the signs, then their accents");
  assert.deepEqual(items, ["odd"]);
  assert.deepEqual(own, [{ fontName: "f1" }]);
  assert.equal(operators, "operators");
  assert.equal(fontOf("f1"), "font f1");
  assert.equal(released, 1, "the page lets its memory go");
  assert.equal(opened[1].names, true);
  await look(4);
  assert.equal(opened.length, 2, "one for all pages");
  assert.equal(opened[1].page, 4);
  assert.deepEqual(asked, [true, true]);
  await pdf.signs.end();
  await pdf.signs.end();
  assert.deepEqual(destroyed(opened), [0, 1], "the paper stays open");
  await look(5);
  assert.equal(opened.length, 3);
  // The file ends with both of its readers.
  await pdf.end();
  assert.deepEqual(destroyed(opened), [1, 1, 1]);
});
test("The name of a font that is only used for single signs is looked up once", async () => {
  const { opened, PaperFile } = shelf(null, {
      odd: () => false,
      rare: (items) => items,
      special: (name) => name === "AdvPSMP4",
      unknown: () => false,
      repair: () => ["repaired"],
      accented: (items) => items,
    }),
    pdf = PaperFile.load(new Blob(["a"])),
    names = { f1: "Times", f2: "AdvPSMP4", f3: "Arial" },
    looked = [];
  await settle();
  opened[0].reader.getPage = async (number) => ({
    getOperatorList: async () => void looked.push(number),
    commonObjs: {
      get: (name, done) => setImmediate(done, { name: names[name] }),
    },
    cleanup() {},
  });
  opened[0].ready();
  assert.deepEqual(await pdf.signs.of(1, []), [], "no such font");
  assert.deepEqual(await pdf.signs.of(2, ["f1"]), ["f1"]);
  assert.deepEqual(await pdf.signs.of(3, ["f1"]), ["f1"]);
  assert.deepEqual(looked, [2], "known from then on");
  assert.equal(opened.length, 1, "no second reader for ordinary fonts");
  const repaired = async (number, items) => {
    const work = pdf.signs.of(number, items);
    await settle();
    opened[1].reader.getPage = async () => ({
      getTextContent: async () => ({ items: [] }),
      getOperatorList: async () => {},
      cleanup() {},
    });
    opened[1].ready();
    return work;
  };
  assert.deepEqual(await repaired(4, ["f1", "f2"]), ["repaired"]);
  assert.deepEqual(await repaired(5, ["f3", "f2"]), ["repaired"]);
  assert.deepEqual(await repaired(6, ["f2"]), ["repaired"]);
  assert.deepEqual(looked, [2, 4, 5]);
  await pdf.end();
});
test("Only the drawings tell about an unknown font of a publisher, and they are looked at once", async () => {
  const asked = [],
    { opened, PaperFile } = shelf(
      null,
      {
        odd: () => false,
        rare: (items) => items,
        special: () => false,
        unknown: (name) => name.startsWith("Adv"),
        repair: () => ["repaired"],
        accented: (items) => items,
      },
      {
        misleading: ({ name }) => (asked.push(name), name === "AdvWrong"),
      },
    ),
    pdf = PaperFile.load(new Blob(["a"])),
    names = { f1: "Times", f2: "AdvRight", f3: "AdvWrong" },
    commonObjs = {
      get: (name, done) => setImmediate(done, { name: names[name] }),
    };
  await settle();
  opened[0].reader.getPage = async () => ({
    getOperatorList: async () => {},
    commonObjs,
    cleanup() {},
  });
  opened[0].ready();
  assert.deepEqual(await pdf.signs.of(1, ["f1"]), ["f1"]);
  assert.equal(opened.length, 1, "Times needs no second reader");
  const read = [],
    look = async (number, items) => {
      const work = pdf.signs.of(number, items);
      await settle();
      if (opened[1])
        opened[1].reader.getPage = async (n) => (
          read.push(n),
          {
            // The names of the fonts differ from those of the first reader.
            getTextContent: async () => ({
              items: ["g1", "g2", "g3"].map((fontName) => ({ fontName })),
            }),
            getOperatorList: async () => {},
            commonObjs: {
              get: (name, done) =>
                setImmediate(done, { name: names[name.replace("g", "f")] }),
            },
            cleanup() {},
          }
        );
      opened[1]?.ready();
      return work;
    };
  assert.deepEqual(await look(2, ["f2"]), ["f2"]);
  assert.deepEqual(await look(3, ["f2"]), ["f2"]);
  assert.deepEqual(asked, ["AdvRight"]);
  assert.deepEqual(read, [2]);
  assert.deepEqual(await look(4, ["f2", "f3"]), ["repaired"]);
  assert.deepEqual(await look(5, ["f3"]), ["repaired"]);
  assert.deepEqual(asked, ["AdvRight", "AdvWrong"]);
  assert.equal(opened.length, 2, "one for all of them");
  await pdf.end();
});
test("A font that never arrives doesn't stop a paper", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { opened, PaperFile } = shelf(null, {
      odd: () => false,
      rare: () => ["f1"],
      special: (name) => !!name,
      unknown: (name) => !!name,
      accented: (items) => items,
    }),
    pdf = PaperFile.load(new Blob(["a"])),
    items = ["as it was"];
  await settle();
  opened[0].reader.getPage = async () => ({
    getOperatorList: async () => {},
    commonObjs: { get() {} },
    cleanup() {},
  });
  opened[0].ready();
  const work = pdf.signs.of(1, items);
  await settle();
  t.mock.timers.tick(3000);
  assert.equal(await work, items);
  await pdf.end();
});
test("Without the names of the signs the text stays as it is", async () => {
  const { opened, PaperFile } = shelf(null, {
      odd: () => true,
      accented: (items) => items,
    }),
    pdf = PaperFile.load(new Blob(["a"])),
    items = ["odd"];
  await settle();
  opened[0].ready();
  const work = pdf.signs.of(1, items);
  await settle();
  opened[1].damaged();
  assert.equal(await work, items);
  await pdf.signs.end();
  await pdf.end();
  assert.equal(await pdf.signs.of(1, items), items, "after the end");
  assert.equal(opened.length, 2);
});
