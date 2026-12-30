import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
const src = (name) => readFileSync("public/" + name + ".js", "utf8");
const [P, F, A] = Function(
  src("outline") +
    "\n" +
    src("flow") +
    "\n" +
    src("annotations") +
    "\nreturn [PaperOutline,ReadingFlow,Annotations]",
)();
function paper(lines) {
  const pages = lines.map((t) => P.plain(t)),
    sections = P.detect(pages);
  return {
    id: 21,
    parts: pages.map((p, i) => ["Page " + (i + 1), p.text, ""]),
    layouts: P.pageLayouts(pages, sections),
    sections,
    marks: [],
    notes: [],
  };
}
test("Headings and authors are separate. A continued paragraph has one identity in both reading modes", () => {
  const doc = paper([
    "The Study\nA. Smith Abstract: We tested the idea.\n\nAnother paragraph.\n1 Introduction\nWe asked the readers",
    "about scrolling and recall.\n\nThis is separate.\n2 Methods\nWe recruited twenty adults.",
  ]);
  doc.title = "The Study";
  const flow = F.build(doc);
  assert.equal(flow.pages[0][0].kind, "title");
  assert.equal(flow.pages[0][1].kind, "byline");
  assert.deepEqual(
    [...flow.blocks.values()].map((x) => x.source),
    [
      "We tested the idea.",
      "Another paragraph.",
      "We asked the readers about scrolling and recall.",
      "This is separate.",
      "We recruited twenty adults.",
    ],
  );
  assert.equal(flow.pages[0].at(-1).key, flow.pages[1][0].key);
  assert.equal(flow.pages[0].at(-1).last, false);
  assert.equal(flow.pages[1][0].last, true);
  for (const b of flow.blocks.values()) {
    for (const span of b.spans)
      assert.equal(doc.parts[span.i][1].slice(span.s, span.e), span.text);
  }
});
test("Headers, folios and page labels do not enter the text sent for translation", async () => {
  const lines = [
    ["READING JOURNAL", "1 Introduction", "The readers talked about", "1"],
    [
      "READING JOURNAL",
      "being on their phones.",
      "2 Methods",
      "Twenty volunteers took part.",
      "2",
    ],
  ];
  const reader = {
    numPages: 2,
    getPage: async (n) => ({
      view: [0, 0, 612, 792],
      getTextContent: async () => ({
        items: lines[n - 1].map((str, i) => ({
          str,
          hasEOL: true,
          width: 285,
          height: 11,
          transform: [
            1,
            0,
            0,
            1,
            45,
            !i ? 773 : i === lines[n - 1].length - 1 ? 23 : 720 - i * 20,
          ],
        })),
      }),
    }),
  };
  const data = await P.read(reader);
  const flow = F.build({ ...data, id: 1 });
  assert.deepEqual(
    [...flow.blocks.values()].map((b) => b.source),
    [
      "The readers talked about being on their phones.",
      "Twenty volunteers took part.",
    ],
  );
  assert.ok(data.parts[0][1].includes("READING JOURNAL"));
  assert.ok(data.parts[0][1].endsWith("1"));
});
test("No page-based fallback if headings are absent, including long CJK paragraphs", () => {
  const doc = paper(["受試者在閱讀", "新聞時使用", "自己的手機。"]);
  assert.deepEqual(
    [...F.build(doc).blocks.values()].map((b) => b.source),
    ["受試者在閱讀新聞時使用自己的手機。"],
  );
  for (const lines of [
    ["A sentence ends.", "another idea"],
    ["Do not merge", "2 Methods\nnow begins"],
    ["The sentence", "", "after a scan"],
  ]) {
    assert.equal(F.build(paper(lines)).blocks.size, 2);
  }
});
test("The same translated word on different paragraphs has independent anchors", () => {
  const doc = paper(["One paragraph.\n\nAnother paragraph."]);
  const [a, b] = [...F.build(doc).blocks.values()];
  const text = "一段譯文";
  doc.paragraphTranslations = {
    [a.key]: { text, source: a.source },
    [b.key]: { text, source: b.source },
  };
  const first = { i: 0, layer: 2, block: a.key, s: 2, e: 4, t: "譯文" };
  const second = { ...first, block: b.key };
  assert.ok(A.valid(doc, second));
  assert.equal(A.same([first], [second]), false);
  A.apply(doc, [second], "mint");
  assert.equal(A.links(doc, 0, 2).length, 0);
  assert.equal(A.links(doc, 0, 2, false, a.key).length, 0);
  assert.equal(A.links(doc, 0, 2, false, b.key).length, 1);
  doc.parts[0][2] = "一段譯文";
  assert.equal(A.links(doc, 0, 2).length, 0);
});
test("An inline note uses original page offsets even when the visible root is only one paragraph", () => {
  const doc = paper([
    "doomscrolling was a challenge.\n\nA second doomscrolling example.",
  ]);
  const r = F.build(doc).pages[0][1];
  const start = r.text.indexOf("doomscrolling");
  const root = {
    dataset: { p: "0", text: "1", start: String(r.s), end: String(r.e) },
    textContent: r.text,
    closest: () => root,
    contains: () => true,
    ownerDocument: {
      createRange: () => ({
        selectNodeContents() {},
        setEnd(_, pos) {
          this.end = pos;
        },
        toString() {
          return r.text.slice(0, this.end);
        },
      }),
    },
  };
  const ranges = A.capture(
    doc,
    { contains: () => true, querySelectorAll: () => [root] },
    { intersectsNode: () => true, startOffset: start, endOffset: start + 13 },
  );
  assert.deepEqual(ranges, [A.occurrences(doc, 0, "doomscrolling")[1]]);
});

test("The reader requests only the chosen paragraph and shares a single cached translation between views", async () => {
  const doc = paper([
    "Title\nA. Smith Abstract: One paragraph.\n\nWe studied scrolling",
    "on phones.\n\nThis paragraph is unrelated.\n2 Methods\nMore text.",
  ]);
  doc.title = "Title";
  doc.parts[0][2] = "舊譯文";
  doc.notes = [{ i: 0, t: "private" }];
  const calls = [];
  const Gemini = {
    active: () => true,
    translate: async (text) => {
      calls.push(text);
      return "我們研究了在手機上滑動的行為。";
    },
  };
  const app = src("app");
  const partial = (from, to) =>
    app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
  const reader = Function(
    "doc",
    "Gemini",
    "Annotations",
    "ReadingFlow",
    "PaperOutline",
    'const toast=()=>{},readPreference=()=>null,I=()=>"",B=()=>"",E=x=>x,hidden=()=>false,save=()=>{},document={querySelectorAll:()=>[]},tab=1,d={open:false}; let raw=false,byPage=false,mode=1; const els={"#enableAI":{insertAdjacentHTML(){}}, "#results":{}};const $=id=>els[id];\n' +
      src("translation") +
      "\n" +
      src("assistant") +
      "\n" +
      partial("let flow =", "function bookmark()") +
      partial("function results(q)", "function ref(i)") +
      "\nflow=ReadingFlow.build(doc);return {flow,show:toggleParagraph,html:pages=>{byPage=pages;return renderFlow()},search:q=>{results(q);return els['#results'].innerHTML}}",
  )(doc, Gemini, A, F, P);
  const key = reader.flow.pages[0].at(-1).key;
  await reader.show(key);
  assert.deepEqual(calls, ["We studied scrolling on phones."]);
  assert.equal(doc.parts[0][2], "舊譯文");
  let html = reader.html(false);
  assert.doesNotMatch(html, /page-label|舊譯文|翻譯這一頁/);
  assert.ok(html.indexOf("滑動的行為") > html.indexOf("on phones."));
  assert.ok(html.indexOf("滑動的行為") < html.indexOf("This paragraph"));
  assert.match(reader.search("滑動"), /<mark>滑動<\/mark>/);
  assert.equal(reader.html(true).match(/page-label/g)?.length, 2);
  assert.match(reader.html(true), /舊譯文/);
  await reader.show(key);
  assert.doesNotMatch(reader.html(false), /滑動的行為/);
  await reader.show(key);
  assert.match(reader.html(false), /滑動的行為/);
  assert.equal(calls.length, 1);
});

const publisherBox = [
  "Special Collection Editors: A. Example,\n\nand B. Reviewer.",
  "Action Editor: Our editor reviewed the paper.",
  "ORCID iDs: A. Example https://orcid.org/0000-0000-0000-0000.",
  "Acknowledgments: We thank the volunteers for\n\nsharing their experiences.",
  "Funding: This work was supported by a grant.",
  "Disclosures: The authors report no conflicts.",
  "Open Science Disclosures:\n\nThe data are available at https://osf.io/example/",
  "Open Access License: This work is licensed under CC BY-ND. This license permits copying. No derivative works are permitted.",
  "Contact Information: Correspondence should be sent to the lead author. Email: reader@x .edu",
].join("\n\n");

test("Floating publication fields are readable at the end. Prose, annotations, and source offsets survive interruptions and page turns", () => {
  const head = "1 Introduction\nWe asked the participants",
    tail = "to tell us about their day.\n2 Methods\nA separate paragraph.";
  const lines = [
    [head + "\n" + publisherBox + "\n" + tail],
    [head, publisherBox, tail],
    [head + "\n" + publisherBox, tail],
    [head + " " + publisherBox.replace(/\s+/g, " ") + " " + tail],
    [
      head + "\n" + publisherBox.slice(0, publisherBox.indexOf("Funding:")),
      publisherBox.slice(publisherBox.indexOf("Funding:")) + "\n" + tail,
    ],
  ];
  for (const pages of lines) {
    const d = paper(pages),
      orig = structuredClone(d.parts);
    const target = A.occurrences(d, pages.length - 1, "their day")[0];
    A.apply(d, [target], "mint");
    const flow = F.build(d);
    assert.equal(flow.publication.length, 9);
    assert.equal(
      flow.publication.map((r) => r.text).join(" "),
      publisherBox.replace(/\s+/g, " "),
    );
    assert.deepEqual(
      [...flow.blocks.values()]
        .filter((b) => !b.publication)
        .map((b) => b.source),
      [
        "We asked the participants to tell us about their day.",
        "A separate paragraph.",
      ],
    );
    assert.deepEqual(d.parts, orig);
    const body = flow.blocks.get(
      flow.pages[0].find((r) => r.kind === "paragraph").key,
    );
    assert.ok(
      body.spans.some(
        (r) => r.i === target.i && r.s <= target.s && r.e >= target.e,
      ),
    );
    assert.ok(A.valid(d, target));
    for (const b of flow.blocks.values())
      for (const span of b.spans)
        assert.equal(orig[span.i][1].slice(span.s, span.e), span.text);
  }
});

test("Contact information ends at the email. Ordinary sentences and real headings stay in the body", () => {
  const d = paper([
    "1 Introduction\nFunding was mentioned during interviews.\n\nContact Information: Email: test@example.org. Readers discussed funding: a recurring theme.\n2 Methods\nWe recruited students.",
  ]);
  const flow = F.build(d);
  assert.deepEqual(
    flow.publication.map((r) => r.text),
    ["Contact Information: Email: test@example.org."],
  );
  assert.deepEqual(
    [...flow.blocks.values()]
      .filter((b) => !b.publication)
      .map((b) => b.source),
    [
      "Funding was mentioned during interviews.",
      "Readers discussed funding: a recurring theme.",
      "We recruited students.",
    ],
  );
  assert.deepEqual(
    P.bodySections(d.sections, d.layouts).map((r) => r.title),
    ["1 Introduction", "2 Methods"],
  );
});

// The article as it is shown: every piece of text in its own element, with the
// publication details at the end. Selects from one word to another.
function selection(doc, from, to) {
  const flow = F.build(doc),
    roots = [...flow.pages.flat(), ...flow.publication].map((r) => {
      const root = {
        dataset: {
          p: String(r.i),
          text: "1",
          start: String(r.s),
          end: String(r.e),
        },
        textContent: r.text,
        closest: () => root,
        contains: (node) => node === root,
        ownerDocument: {
          createRange: () => ({
            selectNodeContents() {},
            setEnd(_, at) {
              this.end = at;
            },
            toString() {
              return r.text.slice(0, this.end);
            },
          }),
        },
      };
      return root;
    });
  const at = (word) => roots.findIndex((r) => r.textContent.includes(word)),
    [a, b] = [at(from), at(to)];
  assert.ok(a >= 0 && b >= a, from + " … " + to);
  return A.capture(
    doc,
    { contains: () => true, querySelectorAll: () => roots },
    {
      startContainer: roots[a],
      startOffset: roots[a].textContent.indexOf(from),
      endContainer: roots[b],
      endOffset: roots[b].textContent.indexOf(to) + to.length,
      intersectsNode: (root) => {
        const n = roots.indexOf(root);
        return n >= a && n <= b;
      },
    },
  );
}
test("A selection into the publication details at the end can be marked", () => {
  const contact = "Contact Information: Email: reader@example.org.";
  const check = (d, from, to, texts) => {
    const ranges = selection(d, from, to);
    assert.deepEqual(
      ranges.map((r) => r.t),
      texts,
    );
    assert.ok(ranges.every((r) => A.valid(d, r)));
    assert.ok(A.apply(d, ranges, "mint"));
    assert.equal(d.marks.at(-1).t, texts.join("\n"));
    return ranges;
  };
  // The details stand before the last paragraph in the text of the page.
  const page =
      "1 Introduction\nReaders met at school.\n\n" +
      contact +
      " Readers discussed funding: a recurring theme.\n2 Methods\nReaders wrote notes.",
    one = check(paper([page]), "wrote notes.", "Contact Information", [
      "wrote notes.",
      "Contact Information",
    ]);
  assert.ok(one[0].s > one[1].e, "backwards in the text of the page");
  // Over everything between them, and over two pages.
  check(paper([page]), "Readers discussed", "Email", [
    "Readers discussed funding: a recurring theme. 2 Methods Readers wrote notes.",
    "Contact Information: Email",
  ]);
  const two = check(
    paper([page, "3 Results\nReaders wrote notes."]),
    "recurring theme",
    contact,
    [
      "recurring theme. 2 Methods Readers wrote notes.",
      "3 Results Readers wrote notes.",
      contact,
    ],
  );
  assert.deepEqual(
    two.map((r) => r.i),
    [0, 1, 0],
  );
  // A sentence that the details interrupt keeps both of its parts.
  check(
    paper([
      "1 Introduction\nWe asked the readers\n" + contact + "\nabout their day.",
    ]),
    "asked the readers",
    "reader@example.org.",
    ["asked the readers", "about their day.", contact],
  );
  // Neighbours with nothing but space between them are still one range.
  check(
    paper(["1 Introduction\nOne idea.\n\nAnother idea."]),
    "One idea",
    "Another",
    ["One idea. Another"],
  );
});

test("Research context leaves out publication notes and still links to the right PDF positions", () => {
  const Evidence = Function(
    src("outline") + src("annotations") + src("evidence") + "\nreturn Evidence",
  )();
  const d = paper([
    "We asked readers\n" + publisherBox + "\nabout their reading habits.",
  ]);
  const parts = Evidence.pick(d, { q: "reading", count: 10 });
  assert.equal(parts.length, 2);
  for (const { s, t } of parts) {
    assert.equal(d.parts[0][1].slice(s, s + t.length), t);
    assert.doesNotMatch(t, /Funding|Email|ORCID/i);
  }
  assert.equal(
    Evidence.selection(d, { i: 0, t: "habits" }).refs[0].t.trim(),
    "about their reading habits.",
  );
  assert.match(
    Evidence.selection(d, { i: 0, t: "This work was supported" }).refs[0].t,
    /Funding/,
  );
  assert.match(
    Evidence.pick(d, { q: "Funding", count: 10 })
      .map((r) => r.t)
      .join(" "),
    /Funding/,
  );
});

test("A journal correspondence line can lack a colon. A new sentence about the study stays in the article", () => {
  const d = paper([
    "The participants described\nCorrespondence concerning this article should be addressed to A. Smith. Email: test@example.org.\ntheir routines.\n\nFunding: A research grant supported this study. The data suggest a change in reading behaviour.",
  ]);
  const flow = F.build(d);
  assert.equal(flow.publication.length, 2);
  assert.deepEqual(
    [...flow.blocks.values()]
      .filter((b) => !b.publication)
      .map((b) => b.source),
    [
      "The participants described their routines.",
      "The data suggest a change in reading behaviour.",
    ],
  );
});

// A long paper: ten paragraphs on each page, with marks, notes and formats that
// partly cover each other, and some in a translation. "reads" counts how often
// the places of the marks are looked at.
function marked(pages, count) {
  const line = "Readers wrote notes in the margins of page ",
    d = paper(
      Array.from({ length: pages }, (_, i) =>
        Array.from({ length: 10 }, (_, n) => line + i + "." + n + ".").join(
          "\n\n",
        ),
      ),
    ),
    reads = { count: 0 };
  const flow = F.build(d),
    blocks = [...flow.blocks.values()];
  d.paragraphTranslations = {
    [blocks[3].key]: {
      source: blocks[3].source,
      text: "讀者在書頁邊緣寫筆記。",
    },
  };
  d.formats = [];
  const row = (ranges, more) =>
    Object.defineProperty({ ...more }, "ranges", {
      enumerable: true,
      get() {
        reads.count++;
        return ranges;
      },
    });
  for (let n = 0; n < count; n++) {
    const b = blocks[(n * 7) % blocks.length],
      s = b.s + (n % 5),
      e = s + 9 + (n % 11),
      ranges = [{ i: b.i, layer: 1, s, e, t: d.parts[b.i][1].slice(s, e) }];
    if (n % 25 === 0)
      ranges[0] = {
        i: 0,
        layer: 2,
        block: blocks[3].key,
        s: 0,
        e: 2,
        t: "讀者",
      };
    if (n % 40 === 1) ranges[0].t = "moved";
    [d.marks, d.notes, d.formats][n % 3].push(
      row(ranges, {
        color: "mint",
        kind: "bold",
        ...(n % 10 === 4 && { muted: true }),
      }),
    );
  }
  return { d, flow, blocks, reads };
}
const drawn = (() => {
  const app = src("app");
  return (doc, flow, art = null) =>
    Function(
      "doc",
      "flow",
      "Annotations",
      "art",
      `const E = (s) => s, raw = false;
      ${app.slice(app.indexOf("let inkPlaces = null;"), app.indexOf("function listenButton("))}
      ${app.slice(app.indexOf("function refreshInk() {"), app.indexOf("function visiblePosition() {"))}
      return {
        refreshInk,
        all: () => drawingInk(() => flow.pages.flat().map((r) => rootText(r.i, 1, r.s, r.e))),
        one: (r) => rootText(r.i, 1, r.s, r.e),
        translated: (key, text) => rootText(0, 2, 0, text.length, "", key),
      };`,
    )(doc, flow, A, art);
})();
test("Drawing a long paper looks at every mark once, and shows the same as looking each time", () => {
  for (const [pages, count] of [
    [50, 250],
    [100, 500],
    [200, 1000],
  ]) {
    const { d, flow, reads } = marked(pages, count),
      page = drawn(d, flow);
    reads.count = 0;
    const all = page.all();
    assert.equal(all.length, pages * 10);
    assert.ok(reads.count <= count, reads.count + " looks at " + count);
    // The earlier way: go through all marks for a single piece of text.
    for (const n of [0, 1, 7, 14, 70, pages * 10 - 1]) {
      const r = flow.pages.flat()[n],
        near = [];
      for (const [rows, type] of [
        [d.marks, "m"],
        [d.notes, "n"],
        [d.formats, "f"],
      ])
        rows.forEach((row, index) => {
          for (const at of row.muted ? [] : row.ranges)
            if (
              at.i === r.i &&
              at.layer === 1 &&
              at.block === undefined &&
              A.valid(d, at)
            )
              near.push({ ...at, code: type + index, row, note: type === "n" });
        });
      const html = A.paint(d.parts[r.i][1], near, (s) => s)(r.s, r.e);
      assert.ok(all[n].endsWith(">" + html + "</span>"), html);
      assert.equal(page.one(r), all[n]);
    }
    assert.ok(all.join("").includes("<mark"));
    const { key, source } = flow.blocks.get(flow.pages[0][3].key),
      { text } = d.paragraphTranslations[key];
    assert.ok(source);
    assert.match(page.translated(key, text), /<mark[^>]*>讀者<\/mark>/);
  }
});
test("Changing one mark only draws the pieces again that have marks", () => {
  const { d, flow } = marked(20, 30),
    changed = [];
  const page = drawn(d, flow),
    roots = flow.pages.flat().map((r, n) => {
      const html = page.one(r).replace(/^<span[^>]*>|<\/span>$/g, "");
      return {
        dataset: { p: r.i, text: 1, start: r.s, end: r.e },
        now: html,
        get firstElementChild() {
          return this.now.includes("<mark") ? {} : null;
        },
        set innerHTML(next) {
          changed.push(n);
          this.now = next;
        },
      };
    }),
    { refreshInk } = drawn(d, flow, { querySelectorAll: () => roots });
  const before = roots.map((r) => r.now),
    has = (html) => html.includes("<mark"),
    r = flow.pages.flat()[199];
  assert.ok(!has(before[199]));
  d.marks.push({
    color: "sky",
    ranges: [{ i: r.i, layer: 1, s: r.s, e: r.s + 7, t: "Readers" }],
  });
  refreshInk();
  assert.match(roots[199].now, /<mark[^>]* sky[^>]*>Readers<\/mark>/);
  assert.equal(changed.length, before.filter(has).length + 1);
  // Without the last mark, the piece is plain again.
  d.marks.pop();
  refreshInk();
  assert.deepEqual(
    roots.map((root) => root.now),
    before,
  );
});
