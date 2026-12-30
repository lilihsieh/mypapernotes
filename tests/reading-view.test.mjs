import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crossing, paper, tools } from "./typeset.mjs";
const src = (name) => readFileSync("public/" + name + ".js", "utf8");
const app = src("app");
const { PaperOutline, PageParts, ReadingFlow, Annotations, Records, Evidence } =
  tools(["evidence"]);
const between = (from, to) => {
  const a = app.indexOf(from),
    b = app.indexOf(to, a);
  assert.ok(a >= 0 && b > a, from);
  return app.slice(a, b);
};
const read = async (book = paper()) => ({
  id: 1,
  title: "Paper",
  notes: [],
  marks: [],
  formats: [],
  saved: [],
  pos: 0,
  ...(await PaperOutline.read(book.reader(), null)),
});
// The real code that draws the article, searches it and quotes from it.
const view = (doc, { byPage = false, pictures = true } = {}) =>
  Function(
    "doc",
    "byPage",
    "pictures",
    "ReadingFlow",
    "Annotations",
    "Records",
    "PaperOutline",
    `const icons = {}, raw = false, art = null,
      Figures = { place: (i, f) => pictures ? "<img data-figure='" + i + "-" + f + "'>" : "" },
      Translation = { language: (code) => code },
      paragraphPanel = () => "", translatedParagraph = () => "";
    ${between("const $ =", "document\n  .querySelectorAll")}
    let flow = ReadingFlow.build(doc);
    ${between("const openedTranslations =", "function refreshInk() {")}
    ${between("function findPassages(", "function goTranslation(")}
    ${between("// The paragraphs of a paper.", "function relation()")}
    return { renderFlow, rootText, findPassages, extract, wording, quoteOf, flow };`,
  )(doc, byPage, pictures, ReadingFlow, Annotations, Records, PaperOutline);

// A small reader of HTML: what stands in what, and which text that gives.
const decoded = (t) =>
  t.replace(
    /&(amp|lt|gt|quot|#39);/g,
    (_, n) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[n],
  );
function parse(html) {
  const top = { tag: "", at: {}, kids: [] },
    open = [top];
  for (const [, end, tag, rest, text] of html.matchAll(
    /<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g,
  )) {
    if (text !== undefined) open.at(-1).kids.push(decoded(text));
    else if (end) {
      assert.equal(open.pop().tag, tag, "closed in the right order");
    } else {
      const at = {};
      for (const [, name, a, b] of rest.matchAll(
        /([\w-]+)(?:="([^"]*)"|='([^']*)')?/g,
      ))
        at[name] = decoded(a ?? b ?? "");
      const node = { tag, at, kids: [], up: open.at(-1) };
      open.at(-1).kids.push(node);
      if (!["img", "hr", "br", "input"].includes(tag)) open.push(node);
    }
  }
  assert.equal(open.length, 1, "everything is closed");
  return top;
}
const all = (node, fits, found = []) => {
  for (const kid of node.kids)
    if (typeof kid !== "string") {
      if (fits(kid)) found.push(kid);
      all(kid, fits, found);
    }
  return found;
};
const has = (name) => (n) => (n.at.class || "").split(" ").includes(name);
// The text for the program, and the text that a reader sees.
const content = (node) =>
  node.kids.map((k) => (typeof k === "string" ? k : content(k))).join("");
const seen = (node) =>
  node.kids
    .map((k) =>
      typeof k === "string"
        ? k
        : has("gone")(k) || k.tag === "button"
          ? ""
          : has("hyphen")(k)
            ? "-"
            : seen(k),
    )
    .join("");
const above = (node, fits) => {
  for (let n = node.up; n; n = n.up) if (fits(n)) return n;
};

test("The article is drawn like a book: one sentence after the other, and everything else behind it", async () => {
  const doc = await read(),
    page = parse(view(doc).renderFlow()),
    parts = all(page, (n) => n.tag === "h1" || has("paper-authors")(n));
  assert.equal(
    seen(parts[0]),
    "Reading Without Pages: How Students Work With Long Research Papers",
  );
  assert.equal(all(parts[1], has("paper-byline")).length, 6);
  // The paragraph over two pages, with the figure behind it.
  const paragraphs = all(page, has("body-copy")),
    copy = paragraphs.find((n) => seen(n).startsWith("Forty"));
  assert.equal(seen(copy), crossing.replaceAll("|", ""));
  assert.equal(all(copy, (n) => n.at["data-text"]).length, 2);
  const text = page.kids[0].kids,
    next = text[text.indexOf(copy.up) + 1];
  assert.equal(next.tag, "figure");
  assert.equal(all(next, (n) => n.tag === "img").length, 1);
  assert.match(seen(next), /^Figure 1: .* is better\./);
  // The words of the drawing are there, but closed.
  const words = all(next, (n) => n.tag === "details")[0];
  assert.equal("open" in words.at, false);
  assert.match(seen(words), /Remembered 0\.5 Pages No pages$/);
  // Headings tell how high they stand.
  assert.deepEqual(
    all(page, has("paper-heading")).map((n) => [n.at["aria-level"], seen(n)]),
    [
      ["2", "Abstract"],
      ["2", "1 Introduction"],
      ["2", "2 Method"],
      ["3", "2.1 Participants"],
      ["3", "2.2 Measures"],
      ["2", "3 Results"],
      ["2", "4 Discussion"],
      ["2", "References"],
    ],
  );
  assert.equal(all(page, has("reference")).length, 3);
  // The last two things: the footnotes and the publisher's words, which are closed.
  assert.deepEqual(
    text.slice(-2).map((n) => n.at.id),
    ["footnotes", "publication"],
  );
  assert.equal("open" in text.at(-1).at, false);
  assert.match(seen(text.at(-1)), /Permission to make digital/);
  const body = text
    .slice(0, -2)
    .map((n) => (n.kids ? seen(n) : n))
    .join("\n");
  assert.doesNotMatch(body, /Permission|scrolls had columns/);
});

test("Without the PDF, a figure shows its words", async () => {
  const doc = await read(),
    page = parse(view(doc, { pictures: false }).renderFlow()),
    [figure] = all(page, has("paper-figure"));
  assert.ok(has("no-picture")(figure));
  assert.equal(
    all(figure, (n) => n.tag === "details" && "open" in n.at).length,
    1,
  );
  assert.equal(all(page, has("no-picture")).length, 2);
});

test("Notes and marks find every letter at its place, in both views", async () => {
  const doc = await read(),
    text = doc.parts[1][1],
    s = text.indexOf("many self"),
    e = text.indexOf("for several months");
  // A mark over a divided word with a hyphen, and one without.
  doc.marks.push({
    i: 1,
    t: text.slice(s, e),
    color: "mint",
    ranges: [{ i: 1, layer: 1, s, e, t: text.slice(s, e) }],
  });
  for (const byPage of [false, true]) {
    const page = parse(view(doc, { byPage }).renderFlow()),
      roots = all(page, (n) => n.at["data-text"] === "1"),
      ids = all(page, (n) => n.at.id).map((n) => n.at.id),
      places = roots.map(({ at }) => at["data-p"] + "_" + at["data-start"]);
    assert.ok(roots.length > 30);
    for (const root of roots) {
      const { "data-p": i, "data-start": from, "data-end": to } = root.at;
      assert.equal(content(root), doc.parts[i][1].slice(from, to));
      assert.equal(
        seen(root),
        ReadingFlow.words(doc, { i: +i, s: +from, e: +to }),
      );
    }
    assert.equal(new Set(places).size, places.length);
    assert.equal(new Set(ids).size, ids.length);
    // Every page and every heading can be found, in the right order.
    assert.deepEqual(
      ids.filter((id) => /^p\d+$/.test(id)),
      ["p0", "p1", "p2"],
    );
    assert.deepEqual(
      ids.filter((id) => /^section\d+$/.test(id)),
      doc.sections.map((_, k) => "section" + k),
    );
    const marked = all(page, (n) => n.tag === "mark");
    assert.equal(
      marked.map(seen).join("").trim(),
      "many self-controlled studies of the work that needs information",
    );
  }
});

test("The view by pages keeps the lines at their edges, and the notes at the foot", async () => {
  const doc = await read(),
    page = parse(view(doc, { byPage: true }).renderFlow()),
    text = page.kids[0].kids;
  assert.equal(all(page, has("running-copy")).length, 5);
  const at = (fits) => text.findIndex(fits);
  assert.ok(at(has("paper-notes")) < at((n) => n.at?.id === "p1"));
  assert.equal(all(page, (n) => n.at.id === "footnotes").length, 0);
  // A paragraph over two pages has a part on each of them.
  const key = view(doc).flow.pages[1].find((r) => r.kind === "paragraph").key;
  assert.equal(all(page, (n) => n.at["data-paragraph"] === key).length, 2);
});

test("Pages without a word of the article have their place too", async () => {
  const book = paper(),
    [first, second, third] = book.pages.splice(0),
    head = (n) => [
      { ...second[0], str: "Reading Without Pages" },
      { ...second[1], str: String(n) },
    ];
  // An empty page in front of the one that begins with a figure, and one at the
  // end. Pages 2 and 3 keep their numbers, as in a paper that begins to count
  // again.
  book.pages.push(first, head(2), second, third, head(5));
  const doc = await read(book),
    html = view(doc).renderFlow(),
    ids = [...html.matchAll(/ id="(p\d+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    doc.layouts.map((l) => l.pieces.every((p) => p.k === "running")),
    [false, true, false, false, true],
  );
  assert.deepEqual(ids, ["p0", "p1", "p2", "p3", "p4"]);
  // The article still goes on over the empty page.
  const page = parse(html);
  assert.ok(
    all(page, has("body-copy")).some(
      (n) => seen(n) === crossing.replaceAll("|", ""),
    ),
  );
  assert.deepEqual(
    all(parse(view(doc, { byPage: true }).renderFlow()), has("page-label")).map(
      (n) => n.at.id,
    ),
    ids,
  );
  // Without footnotes, and with a figure that stands behind an empty page and
  // in front of nothing else.
  const last = [
    { ...second[0], str: "Reading Without Pages" },
    { ...second[1], str: "6" },
    ...second.slice(2, 8),
  ];
  book.pages.splice(
    0,
    9,
    first.filter((item) => item.height !== 8 && item.height !== 5.5),
    head(2),
    second,
    third,
    head(5),
    last,
    head(7),
  );
  const bare = await read(book),
    drawn = view(bare),
    text = drawn.renderFlow();
  assert.equal(drawn.flow.notes.length, 0);
  assert.equal(all(parse(text), has("paper-figure")).length, 2);
  assert.deepEqual(
    [...text.matchAll(/ id="(p\d+)"/g)].map((m) => m[1]),
    ["p0", "p1", "p2", "p3", "p4", "p5", "p6"],
  );
});

test("A raised number opens its footnote. The number of the note and an exponent do not", async () => {
  const doc = await read(),
    { flow, renderFlow } = view(doc),
    page = parse(renderFlow()),
    signs = all(page, has("note-sign"));
  assert.equal(signs.length, 1);
  assert.equal(content(signs[0]), "1");
  assert.equal(signs[0].at["data-note"], flow.notes[0].key);
  assert.match(content(signs[0].up), /for a long time/);
  // The note leads back to the text.
  const note = all(page, has("note"))[0];
  assert.equal(note.at["data-paragraph"], flow.notes[0].key);
  assert.equal(
    all(note, has("note-back"))[0].at.onclick,
    "leaveNote('" + flow.notes[0].key + "')",
  );
  assert.equal(all(note, (n) => n.tag === "sup").length, 1);
  // "x" and a raised 1 is a formula.
  const other = await read(),
    text = other.parts[0][1],
    [[s, e]] = other.layouts[0].signs;
  other.parts[0][1] = text.slice(0, s - 5) + " in x" + text.slice(s);
  assert.equal(other.parts[0][1].slice(s, e), "1");
  other.layouts[0].glue = [];
  const again = parse(view(other).renderFlow());
  assert.equal(all(again, has("note-sign")).length, 0);
  assert.equal(all(again, (n) => n.tag === "sup").length, 2);
});

test("The search finds the words as they are read, once for every paragraph", async () => {
  const doc = await read(),
    { findPassages } = view(doc),
    text = doc.parts[1][1];
  // The PDF has "selfcontrolled", "longterm" and two halves of a sentence.
  assert.ok(text.includes("selfcontrolled"));
  const [hit, ...more] = findPassages("self-controlled studies");
  assert.equal(more.length, 0);
  assert.equal(hit.i, 1);
  assert.equal(text.slice(hit.s, hit.e), "selfcontrolled studies");
  assert.equal(hit.words.slice(hit.at, hit.at + 23), "self-controlled studies");
  assert.equal(findPassages("longterm").length, 0);
  assert.equal(findPassages("long-term").length, 5);
  // A sentence that begins on one page and ends on the next one.
  const [turn] = findPassages("before. after each paper the students");
  assert.equal(turn.i, 0);
  assert.equal(doc.parts[0][1].slice(turn.s, turn.e), "before. After");
  // Running heads are on every page, and say nothing.
  assert.equal(findPassages("reading without pages").length, 1);
  assert.equal(findPassages("personal or classroom").length, 1);
  assert.equal(findPassages("scrolls had columns").length, 1);
  assert.equal(findPassages("nowhere to be found").length, 0);
});

test("The search finds words that were stored with second copies of Chinese signs", async () => {
  const doc = await read(),
    text =
      "People asked: \u2f08\u2f2f\u2f64\u4f86\uff0c\uff21\uff29 and \uf9b4.",
    [first] = doc.parts;
  // As it was stored before December 2026, when the signs were left as they were.
  const s = first[1].indexOf("Forty students took part in the study.");
  assert.ok(s > 0 && text.length <= 38);
  first[1] =
    first[1].slice(0, s) + text.padEnd(38, ".") + first[1].slice(s + 38);
  const { findPassages } = view(doc);
  const { folded } = PaperOutline;
  for (const words of ["\u4eba\u5de5\u7528\u4f86", "AI", "\u9818"]) {
    const [hit, ...more] = findPassages(folded(words)).filter(
      (r) => r.i === 0 && r.s >= s && r.s < s + 38,
    );
    assert.equal(more.length, 0);
    assert.equal(folded(first[1].slice(hit.s, hit.e)), folded(words));
  }
  // The passages for a question are found the same way, and quoted as stored.
  const [best] = Evidence.pick(doc, {
    q: "\u4eba\u5de5\u7528\u4f86",
    count: 1,
  });
  assert.ok(best.t.includes("\u2f08\u2f2f"));
  assert.ok(Records.source(doc, best));
});

test("The search finds names with accents, however they are typed", async () => {
  const doc = await read(),
    [first] = doc.parts,
    text = "G\u00e4chter and \u00c7i\u00e7ek asked Dvo\u0159\u00e1k.",
    s = first[1].indexOf("Forty students took part in the study.");
  assert.ok(s > 0 && text.length <= 38);
  first[1] =
    first[1].slice(0, s) + text.padEnd(38, ".") + first[1].slice(s + 38);
  const { findPassages } = view(doc),
    { folded } = PaperOutline;
  assert.equal(folded(text), "gachter and cicek asked dvorak.");
  assert.equal(folded("\u1ec7\u00df\u00f8\u0131").length, 4, "no sign is lost");
  for (const [typed, there] of [
    ["gachter", "G\u00e4chter"],
    ["G\u00c4CHTER", "G\u00e4chter"],
    ["cicek asked", "\u00c7i\u00e7ek asked"],
    ["dvo\u0159\u00e1k", "Dvo\u0159\u00e1k"],
  ]) {
    const [hit, ...more] = findPassages(folded(typed));
    assert.equal(more.length, 0);
    assert.equal(first[1].slice(hit.s, hit.e), there);
  }
});

test("A quote has the words of the author, and an old one stays as it is", async () => {
  const doc = await read(),
    { wording, quoteOf } = view(doc),
    text = doc.parts[1][1],
    s = text.indexOf("many self"),
    t = text.slice(s, text.indexOf(" for several")),
    range = { i: 1, layer: 1, s, e: s + t.length, t };
  assert.equal(
    quoteOf({ t, quote: t, ranges: [range] }),
    "many self-controlled studies of the work that needs information",
  );
  // The page has other words there now, or it is a translation.
  assert.equal(wording([{ ...range, s: s + 1 }]), t);
  assert.equal(wording([{ ...range, layer: 2, t: "譯文" }]), "譯文");
  assert.equal(quoteOf({ quote: "An old quote", ranges: [] }), "An old quote");
  assert.equal(quoteOf({ quote: "An old quote" }), "An old quote");
});

test("The sentences for the research card come from the paper that is asked for", async () => {
  const doc = await read(),
    other = await read(),
    { extract } = view(doc),
    first = "Forty students took part in the study.";
  assert.deepEqual(extract(/took part/), [first, 0]);
  // Another paper, for the table that compares several of them.
  const text = other.parts[0][1];
  other.parts[0][1] = text.replace("Forty", "Sixty");
  assert.deepEqual(extract(/took part/, other), [
    first.replace("Forty", "Sixty"),
    0,
  ]);
  assert.deepEqual(extract(/took part/), [first, 0]);
  // A sentence over two pages is whole, and references are none.
  assert.equal(
    extract(/self-controlled/)[0],
    crossing.replaceAll("|", "").match(/After each paper.*/)[0],
  );
  assert.equal(extract(/Proceedings/)[1], -1);
  // An older paper that has not been read again yet.
  const { layouts, ...older } = other;
  assert.equal(extract(/took part/, { ...older, id: 2 })[1], 0);
});

test("The research card finds sentences in papers that are written in Chinese", async () => {
  const doc = await read(),
    first = "Forty students took part in the study.",
    said = "本研究採用問卷調查法收集資料。",
    fields = Function(
      "Evidence",
      between("const fields = [", "// The numbers above") + "return fields",
    )(Evidence);
  const { extract } = view(doc);
  assert.equal(extract(fields[1][2])[1], -1);
  doc.parts[0][1] = doc.parts[0][1].replace(first, said.padEnd(first.length));
  const [text, i] = view(doc).extract(fields[1][2]);
  assert.equal(text.trim(), said);
  assert.equal(i, 0);
});

test("A source in a changed paper still leads to its place, and drawings are no evidence", async () => {
  const doc = await read(),
    { flow } = view(doc),
    bare = (i) =>
      Evidence.bodyRanges(doc, i)
        .map((r) => {
          assert.equal(doc.parts[i][1].slice(r.s, r.s + r.t.length), r.t);
          return r.t;
        })
        .join("");
  assert.doesNotMatch(bare(1), /Remembered 0\.5|Reading Without Pages/);
  assert.match(bare(1), /Figure 1: What the students remembered/);
  assert.match(bare(1), /s = r/);
  assert.doesNotMatch(bare(0), /Permission/);
  // A paragraph that was translated before the two pages were joined.
  const key = [...flow.blocks.values()].find((b) =>
      b.source.startsWith("Forty"),
    ).key,
    half = doc.parts[1][1]
      .slice(
        doc.parts[1][1].indexOf("each paper the"),
        doc.parts[1][1].indexOf("2.2 Measures"),
      )
      .trim(),
    name = "b1_" + doc.parts[1][1].indexOf(half);
  doc.paragraphTranslations = {
    [name]: { source: half, text: "每篇論文之後", i: 1, history: [] },
    [key]: {
      source: crossing.replaceAll("|", "").replaceAll("-", " "),
      text: "四十位學生",
      i: 0,
      history: [],
    },
  };
  const from = (block, t) =>
    Evidence.origin(
      doc,
      { i: 0, t, ranges: [{ i: 0, layer: 2, block, s: 0, e: t.length, t }] },
      flow.blocks,
    );
  assert.deepEqual(from(name, "每篇"), {
    refs: [{ i: 1, s: doc.parts[1][1].indexOf(half), t: half }],
    exact: true,
  });
  // Other spaces and hyphens are no other paragraph.
  const whole = from(key, "四十");
  assert.equal(whole.exact, true);
  assert.deepEqual(
    whole.refs.map((r) => r.i),
    [0, 1],
  );
});

test("Text with a letter that HTML does not have can be marked", async () => {
  const doc = await read(),
    text = doc.parts[0][1],
    at = text.indexOf("Forty students");
  doc.parts[0][1] = text.slice(0, at + 5) + "\0" + text.slice(at + 6);
  const page = parse(view(doc).renderFlow()),
    root = all(
      page,
      (n) => n.at["data-p"] === "0" && +n.at["data-start"] === at,
    )[0],
    { "data-start": start, "data-end": end } = root.at,
    node = {
      dataset: { p: "0", text: "1", start, end },
      textContent: content(root),
      closest: () => node,
      contains: (n) => n === node,
      ownerDocument: {
        createRange: () => ({
          selectNodeContents() {},
          setEnd(_, n) {
            this.n = n;
          },
          toString() {
            return node.textContent.slice(0, this.n);
          },
        }),
      },
    };
  assert.equal(node.textContent.length, end - start);
  assert.ok(node.textContent.includes("Forty\u2060students"));
  const [range] = Annotations.capture(
    doc,
    { contains: () => true, querySelectorAll: () => [node] },
    {
      collapsed: false,
      commonAncestorContainer: node,
      startContainer: node,
      startOffset: 0,
      endContainer: node,
      endOffset: 14,
      intersectsNode: () => true,
    },
  );
  assert.equal(range.t, "Forty\0students");
  assert.ok(Annotations.valid(doc, range));
});

// Papers that were read and translated with the version before this one.
const Before = Function(
  src("outline") +
    "\n" +
    src("flow") +
    "\nreturn { PaperOutline, ReadingFlow };",
)();
test("Translations of the paragraphs of the version before are all shown again", async () => {
  const doc = await read(),
    old = await Before.PaperOutline.read(paper().reader(), null);
  // This is the same text, but divided in another way.
  assert.deepEqual(old.parts, doc.parts);
  assert.ok(!old.layouts.some((l) => l?.pieces));
  const stored = {};
  for (const b of Before.ReadingFlow.build({
    id: 1,
    title: "",
    ...old,
  }).blocks.values())
    stored[b.key] = {
      source: b.source,
      text: "譯：" + b.source,
      i: b.i,
      owner: b.key,
      history: [],
    };
  const { flow } = view(doc),
    found = ReadingFlow.translations(flow.blocks, stored, () => true),
    shown = [...found.values()].flatMap((x) => [...x.names, ...x.others]);
  assert.deepEqual(shown.sort(), Object.keys(stored).sort());
  // The paragraph over two pages has the two translations of its halves.
  const block = [...flow.blocks.values()].find((b) =>
      b.source.startsWith("Forty"),
    ),
    now = found.get(block.key);
  assert.equal(now.whole, true);
  assert.equal(now.names.length, 2);
  assert.ok(stored[now.names[0]].source.startsWith("Forty"));
  // Without one of them, the reader can have the whole paragraph translated.
  const { [now.names[1]]: gone, ...rest } = stored;
  assert.ok(gone);
  const part = ReadingFlow.translations(flow.blocks, rest, () => true).get(
    block.key,
  );
  assert.deepEqual(part.names, [now.names[0]]);
  assert.equal(part.whole, false);
  // A new translation of the whole paragraph takes the place of both.
  rest[block.key] = { ...stored[now.names[0]], source: block.source };
  const fresh = ReadingFlow.translations(
    flow.blocks,
    { ...stored, [block.key + "_x"]: { ...rest[block.key], owner: block.key } },
    () => true,
  ).get(block.key);
  assert.deepEqual(fresh.names, [block.key + "_x"]);
  assert.equal(fresh.whole, true);
  assert.deepEqual(fresh.earlier.sort(), now.names.slice().sort());
  assert.deepEqual(fresh.others, []);
  // Other languages, empty ones and those that were replaced are left out.
  assert.equal(
    ReadingFlow.translations(flow.blocks, stored, () => false).size,
    0,
  );
  const replaced = {
    b0_0: { source: "x", text: "" },
    [block.key]: { ...rest[block.key], history: [now.names[1]] },
    [now.names[1]]: gone,
  };
  assert.deepEqual(
    ReadingFlow.translations(flow.blocks, replaced, () => true).get(block.key),
    { names: [block.key], whole: true, others: [], earlier: [] },
  );
});

test("Translations stay with their paragraph when its signs or its place have changed", async () => {
  const doc = await read(),
    { flow } = view(doc),
    blocks = [...flow.blocks.values()].filter((b) => b.source.length > 120),
    [first, second, third] = blocks,
    // As the paragraph was stored before its signs were right.
    odd = (b) =>
      b.source.replace(/e/, "e´").replace(/\. /g, " ¼ ").replace(/a/, "a¨"),
    entry = (b, source = b.source) => ({
      source,
      text: "譯：" + b.source,
      i: b.i,
      owner: b.key,
      history: [],
    }),
    of = (stored, b) =>
      ReadingFlow.translations(flow.blocks, stored, () => true).get(b.key);
  assert.ok(third);
  assert.notEqual(odd(first), first.source);
  // The whole paragraph is there, so nothing asks for a new translation.
  assert.deepEqual(of({ [first.key]: entry(first, odd(first)) }, first), {
    names: [first.key],
    whole: true,
    others: [],
    earlier: [],
  });
  // Only a part of its words is not the same paragraph.
  assert.equal(
    of(
      {
        [first.key]: entry(first, odd(first).slice(0, first.source.length / 2)),
      },
      first,
    ).whole,
    false,
  );
  // More signs in front of it: the old place belongs to the paragraph before.
  const moved = {
    [first.key]: entry({ ...second, key: first.key }, odd(second)),
  };
  assert.equal(of(moved, first), undefined);
  assert.deepEqual(of(moved, second).names, [first.key]);
  assert.equal(of(moved, second).whole, true);
  // The end of a paragraph can have been on its own: "2025;166(1):14–28."
  const cut = first.source.length - 5,
    end = {
      [first.key]: entry(first, odd(first).slice(0, -5)),
      ["b0_" + (first.spans[0].s + cut)]: entry(
        { ...first, key: "b0_" + (first.spans[0].s + cut) },
        first.source.slice(cut),
      ),
    };
  assert.deepEqual(of(end, first), {
    names: Object.keys(end),
    whole: true,
    others: [],
    earlier: [],
  });
  // Words that no paragraph has any more stay where they were.
  const gone = {
    [first.key]: entry(first, "Nothing of this stands in the paper now."),
  };
  assert.deepEqual(of(gone, first).names, [first.key]);
});

test("A place in a paragraph of the version before leads to the one that has it now", async () => {
  const doc = await read(),
    { flow } = view(doc),
    block = [...flow.blocks.values()].find((b) => b.source.startsWith("Forty")),
    [first, second] = block.spans;
  assert.equal(ReadingFlow.home(flow.blocks, block.key), block.key);
  assert.equal(ReadingFlow.home(flow.blocks, "b0_" + (first.s + 9)), block.key);
  assert.equal(ReadingFlow.home(flow.blocks, "b1_" + second.s), block.key);
  assert.equal(
    ReadingFlow.home(flow.blocks, "b1_" + (second.e - 1)),
    block.key,
  );
  assert.notEqual(ReadingFlow.home(flow.blocks, "b1_" + second.e), block.key);
  // Behind the last paragraph there is only the last one.
  assert.ok(flow.blocks.has(ReadingFlow.home(flow.blocks, "b99_0")));
  assert.equal(ReadingFlow.home(flow.blocks, "something"), undefined);
  assert.equal(ReadingFlow.home(new Map(), "b0_0"), undefined);
  assert.ok(ReadingFlow.alike("self- controlled", "selfcontrolled"));
  assert.ok(!ReadingFlow.alike("a", undefined));
  assert.ok(PageParts);
});

// The window around the paper, as far as these functions know it.
function screen(width, saved) {
  const classes = new Set(["at-first"]),
    keys = [],
    stored = [],
    page = {
      body: {
        dataset: {},
        classList: {
          contains: (name) => classes.has(name),
          add: (...names) => names.forEach((n) => classes.add(n)),
          remove: (...names) => names.forEach((n) => classes.delete(n)),
          toggle: (name, on) => classes[on ? "add" : "delete"](name),
        },
      },
      addEventListener: (_, listener) => keys.push(listener),
    },
    state = {
      width,
      pop: { hidden: true, contains: () => false },
      d: { open: false, querySelectorAll: () => [] },
      found: false,
      places: [],
    };
  const api = Function(
    "document",
    "state",
    "readPreference",
    "savePreference",
    `const { pop, d } = state, art = { style: { setProperty() {} } },
      Finder = { isOpen: () => state.found },
      Notebook = { clearSuggestion() {} },
      visiblePosition = () => "here", restorePosition = (at) => state.places.push(at),
      clearSelection = () => (pop.hidden = true), noteSign = null, tools = () => {},
      $ = () => null, area = { getBoundingClientRect: () => ({ top: 0 }), scrollTop: 0 },
      activeHeading = -1, page = 0;
    let raw = false, size;
    const narrow = () => state.width <= 1120, mobile = () => state.width <= 840;
    ${between("function layout() {", "// An open window covers")}
    ${between("const papers =", "function typePanel() {")}
    ${between('document.addEventListener("keydown", (e) => {\n  if (e.key === "Escape" && !pop.hidden)', "function refreshNotes() {")}
    layout();
    applyType();
    return { layout, focusReading, setPaper, setType, resetType, typeSettings };`,
  )(
    page,
    state,
    () => saved ?? null,
    (name, text) => stored.push([name, JSON.parse(text)]),
  );
  return {
    ...api,
    classes,
    state,
    stored,
    paper: () => page.body.dataset.paper,
    press(key, target = { matches: () => false }) {
      const e = {
        key,
        target,
        defaultPrevented: false,
        preventDefault: () => (e.defaultPrevented = true),
      };
      for (const listener of keys) listener(e);
      return e.defaultPrevented;
    },
  };
}
const shut = (page) =>
  ["focus", "hideleft", "hideright"].filter((name) => page.classes.has(name));

test("Focus reading leaves only the paper, and brings back the panels that were open", () => {
  const page = screen(1360);
  assert.deepEqual(shut(page), []);
  page.focusReading();
  assert.deepEqual(shut(page), ["focus", "hideleft", "hideright"]);
  page.focusReading();
  assert.deepEqual(shut(page), []);
  // The same line of the text stays on the screen.
  assert.deepEqual(page.state.places, ["here", "here"]);
  // A panel that the reader had closed stays closed.
  page.classes.add("hideright");
  page.focusReading();
  page.focusReading();
  assert.deepEqual(shut(page), ["hideright"]);
  // The window became narrow in the meantime, as when a tablet is turned.
  page.focusReading();
  page.state.width = 800;
  page.focusReading();
  assert.deepEqual(shut(page), ["hideleft", "hideright"]);
  // The next paper opens with everything beside it.
  page.state.width = 1360;
  page.focusReading();
  page.layout();
  assert.deepEqual(shut(page), []);
  page.focusReading();
  assert.deepEqual(shut(page), ["focus", "hideleft", "hideright"]);
});

test("Escape ends focus reading, but first closes what is open", () => {
  const page = screen(1360),
    { state } = page;
  assert.equal(page.press("Escape"), false);
  page.focusReading();
  state.pop.hidden = false;
  assert.equal(page.press("Escape"), true);
  assert.ok(page.classes.has("focus"));
  for (const [open, close] of [
    [() => (state.d.open = true), () => (state.d.open = false)],
    [() => (state.found = true), () => (state.found = false)],
  ]) {
    open();
    assert.equal(page.press("Escape"), false);
    assert.ok(page.classes.has("focus"));
    close();
  }
  assert.equal(page.press("Escape", { matches: () => true }), false);
  assert.equal(page.press("a"), false);
  assert.ok(page.classes.has("focus"));
  assert.equal(page.press("Escape"), true);
  assert.deepEqual(shut(page), []);
});

test("The colour of the paper is remembered, and only the three that there are", () => {
  const page = screen(1360);
  assert.equal(page.paper(), "white");
  page.setPaper("night");
  assert.equal(page.paper(), "night");
  assert.deepEqual(page.stored.at(-1), [
    "margin.appearance",
    { size: 100, lines: 1.9, tracking: 2, paper: "night" },
  ]);
  // Next time, and together with the other settings.
  const next = screen(1360, JSON.stringify(page.stored.at(-1)[1]));
  assert.equal(next.paper(), "night");
  next.setType("size", 120);
  assert.equal(next.stored.at(-1)[1].paper, "night");
  next.resetType();
  assert.equal(next.paper(), "white");
  assert.deepEqual(next.stored.at(-1)[1], {
    size: 100,
    lines: 1.9,
    tracking: 2,
    paper: "white",
  });
  for (const saved of [
    '{"size":120,"lines":1.5,"tracking":3}',
    '{"paper":"constructor"}',
    '{"paper":7}',
    '{"paper":null}',
    "null",
    "[]",
    "{",
  ])
    assert.equal(screen(1360, saved).paper(), "white", saved);
  assert.equal(
    screen(1360, '{"size":120,"lines":1.5,"tracking":3}').typeSettings.size,
    120,
  );
});

// ---- Papers that lack signs, because an earlier version could not read them.
// The Chinese lines of this paper have a font of their own.
const study = "本研究探討大學生在手機上閱讀論文時的理解程度與閱讀習慣。";
function bilingual() {
  const book = paper(),
    [first, second] = book.pages;
  first.splice(4, 0, {
    ...first[4],
    str: study,
    fontName: "chinese",
    hasEOL: true,
  });
  second.push({
    ...second.at(-1),
    str: "資料來源：作者整理",
    fontName: "chinese",
  });
  return book;
}
function gaps(book) {
  for (const items of book.pages)
    items.splice(
      0,
      items.length,
      ...items.filter((item) => item.fontName !== "chinese"),
    );
  return book;
}
test("Pages that lacked signs get their whole text, and all others stay as they are", async () => {
  const before = await read(gaps(bilingual())),
    now = await read(bilingual());
  assert.ok(!before.parts[0][1].includes("本研究"));
  assert.ok(now.parts[0][1].includes(study));
  // The pages also have a name and a translation, which stay.
  const stored = before.parts.map(([name, text], i) => [name, text, "譯" + i]);
  // This page was recognised from its picture.
  const scanned = "Text that was read from the picture of this page.";
  stored[2][1] = scanned;
  const given = JSON.stringify(stored),
    found = await PaperOutline.read(bilingual().reader(), stored);
  assert.equal(JSON.stringify(stored), given, "the given pages do not change");
  assert.deepEqual(
    found.parts,
    now.parts.map(([name, text], i) => [
      name,
      i === 2 ? scanned : text,
      "譯" + i,
    ]),
  );
  for (const i of [0, 1])
    assert.deepEqual(found.layouts[i], now.layouts[i], "page " + (i + 1));
  // A text with other words, or with fewer signs than before, is not taken.
  for (const change of [
    (text) => text.replace("Forty", "Fifty"),
    (text) => text + " " + study,
    (text) => [...text].reverse().join(""),
  ]) {
    const own = now.parts.map(([name, text]) => [name, change(text), ""]),
      { parts } = await PaperOutline.read(bilingual().reader(), own);
    for (const [i, part] of own.entries())
      if (part[1] !== now.parts[i][1]) assert.equal(parts[i][1], part[1]);
  }
});
test("The names that fonts give to their signs correct a paper, also one that was stored before", async () => {
  // What the file says, and what its fonts say.
  const right = paper(),
    wrong = paper(),
    seen = { asked: [], ended: 0 },
    signs = {
      of: async (number, items, tex) => {
        seen.asked.push(tex);
        return items.map((item, n) => ({
          ...item,
          str: right.pages[number - 1][n].str,
        }));
      },
      end: async () => void seen.ended++,
    };
  for (const items of wrong.pages)
    for (const item of items)
      item.str = item.str
        ?.replaceAll("study", "stud\x0f")
        .replaceAll("tt", "\x8a");
  const whole = await read(right),
    before = await read(wrong),
    texts = ({ parts }) => parts.map((part) => part[1]);
  assert.notDeepEqual(texts(before), texts(whole));
  const now = await PaperOutline.read(wrong.reader(), null, null, signs);
  assert.deepEqual(texts(now), texts(whole));
  assert.deepEqual(now.layouts, whole.layouts);
  assert.equal(seen.ended, 1);
  assert.equal(seen.asked.length, wrong.pages.length);
  // The stored one is made from the same file, so its text gets the signs, too.
  const stored = before.parts.map(([name, text]) => [name, text, ""]),
    own = "Text that was read from the picture of this page.";
  stored[1][1] = own;
  const again = await PaperOutline.read(wrong.reader(), stored, null, signs);
  assert.deepEqual(
    texts(again),
    texts(whole).map((text, i) => (i === 1 ? own : text)),
  );
  // It also ends when the work is cancelled.
  await assert.rejects(
    PaperOutline.read(
      wrong.reader(),
      null,
      (i) => {
        if (i) throw Error("Cancelled");
      },
      signs,
    ),
    /Cancelled/,
  );
  assert.equal(seen.ended, 3);
});
test("An older paper that lacked signs is made whole when it is opened, with its marks and answers", async () => {
  const book = bilingual(),
    old = await read(gaps(bilingual())),
    now = await read(bilingual()),
    quote = "Forty students took part in the study.",
    at = (doc, i, t) => {
      const s = doc.parts[i][1].indexOf(t);
      assert.ok(s >= 0, t);
      return { i, layer: 1, s, e: s + t.length, t };
    },
    page = old.parts.findIndex((part) => part[1].includes(quote));
  assert.notEqual(
    at(old, page, quote).s,
    at(now, page, quote).s,
    "the place has moved",
  );
  const paperNow = () => ({
    ...structuredClone(old),
    file: {},
    sectionVersion: 4,
    marks: [
      { i: page, t: quote, ranges: [at(old, page, quote)], color: "sky" },
    ],
    notes: [{ i: page, t: "mine", quote, ranges: [at(old, page, quote)] }],
    insights: {
      fields: { 0: { text: "An answer", refs: [at(old, page, quote)] } },
    },
  });
  const open = async (doc, pdf) => {
    const seen = { saved: 0, drawn: 0, stopped: 0 };
    await Function(
      "doc",
      "PaperOutline",
      "Annotations",
      "Records",
      "PaperFile",
      "seen",
      `let indexing = null, activeHeading, raw = false;
      const localTask = () => ({ step() {}, done() {}, stop: () => seen.stopped++ }),
        outline = () => {}, tools = () => {}, currentHeading = () => 0,
        visiblePosition = () => null, restorePosition = () => {},
        Study = { known: () => !!doc.known }, $ = () => ({}),
        draw = () => seen.drawn++, save = () => seen.saved++;
      ${between("async function indexOlderPaper(", "function chooseOutline(")}
      return indexOlderPaper(doc);`,
    )(
      doc,
      PaperOutline,
      Annotations,
      Records,
      { use: (given, work) => work(book.reader(), pdf) },
      seen,
    );
    return seen;
  };
  const doc = paperNow();
  assert.deepEqual(await open(doc, { incomplete: false }), {
    saved: 1,
    drawn: 1,
    stopped: 0,
  });
  assert.deepEqual(doc.parts, now.parts);
  assert.deepEqual(doc.layouts, now.layouts);
  assert.equal(doc.sectionVersion, PaperOutline.version);
  const there = at(now, page, quote);
  assert.deepEqual(doc.marks[0].ranges, [there]);
  assert.deepEqual(doc.notes[0].ranges, [there]);
  assert.equal(doc.notes[0].t, "mine");
  assert.equal(doc.insights.fields[0].refs[0].s, there.s);
  assert.equal(Records.clean(structuredClone({ ...doc, file: null })), 0);
  // The next time there is nothing to do.
  assert.deepEqual(await open(doc, { incomplete: false }), {
    saved: 0,
    drawn: 0,
    stopped: 0,
  });

  // The name of a file or a template gives way to the title that is printed.
  for (const [title, name] of [
    ["untitled", "x.pdf"],
    ["scan 12", "scan 12.pdf"],
    ["Microsoft Word - final", "x.pdf"],
    ["<4D6963726F736F6674>", "x.pdf"],
    ["A Template of the Journal", "x.pdf"],
  ]) {
    const named = {
      ...paperNow(),
      title,
      file: { name },
      author: "jlo-1",
      cite: "jlo-1 (2012). " + title + ". [Journal, volume, pages, DOI]",
    };
    const known = { ...structuredClone(named), known: true };
    await open(named, { incomplete: false });
    assert.equal(named.title, now.title);
    assert.equal(named.author, "");
    assert.equal(
      named.cite,
      "[Authors] (2012). " + now.title + ". [Journal, volume, pages, DOI]",
    );
    // When it is known which work it is, all of that is right already.
    await open(known, { incomplete: false });
    assert.equal(known.title, title);
    assert.equal(known.author, "jlo-1");
  }
  const own = { ...paperNow(), title: now.title.toUpperCase(), cite: "Mine." };
  await open(own, { incomplete: false });
  assert.equal(own.title, now.title.toUpperCase());
  assert.equal(own.cite, "Mine.");

  // Without the signs nothing changes, and the next time it is tried again.
  const waiting = paperNow(),
    same = structuredClone(waiting);
  assert.equal((await open(waiting, { incomplete: true })).saved, 0);
  assert.deepEqual(waiting.parts, same.parts);
  assert.deepEqual(waiting.marks, same.marks);
  assert.equal(waiting.sectionVersion, 4);

  // A page that was recognised from its picture keeps that text.
  const scanned = paperNow();
  scanned.ocrPages = { [page]: true };
  await open(scanned, { incomplete: false });
  assert.equal(scanned.parts[page][1], old.parts[page][1]);
});
