import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";

const js = (file, name, scope = {}) =>
  Function(
    ...Object.keys(scope),
    readFileSync("public/" + file + ".js", "utf8") + "\nreturn " + name,
  )(...Object.values(scope));
const P = js("outline", "PaperOutline");
const A = js("annotations", "Annotations", { PaperOutline: P });
const Evidence = js("evidence", "Evidence", {
  Annotations: A,
  PaperOutline: P,
});

const word = "doomscrolling";
function fixture() {
  const text = ["First", "Second", "Third", "Fourth"]
    .map(
      (label) =>
        label +
        " condition 🎓 " +
        word +
        ". " +
        "Reading and attention. ".repeat(9),
    )
    .join(" ");
  return {
    parts: [
      ["Page 1", text, "中文翻譯 " + word + " 是本篇的關鍵詞。"],
      ["Page 2", word, ""],
    ],
    marks: [],
    notes: [],
  };
}
const paint = (doc, i = 0, layer = 1) => {
  const t = doc.parts[i][layer];
  return A.paint(t, A.links(doc, i, layer), (s) => s)(0, t.length);
};
test("Fourth occurrence survives storage, recolouring and removal without moving the first", () => {
  let d = fixture();
  const [first, , , fourth] = A.occurrences(d, 0, word);
  assert.equal(fourth.s, d.parts[0][1].lastIndexOf(word));
  assert.ok(A.apply(d, [fourth], "sky"));
  d = JSON.parse(JSON.stringify(d));
  assert.equal(paint(d).indexOf("<mark"), fourth.s);
  assert.match(
    paint(d),
    /Fourth condition 🎓 <mark class="ink sky".*?>doomscrolling<\/mark>/,
  );
  assert.doesNotMatch(paint(d, 0, 2), /<mark/);
  assert.doesNotMatch(paint(d, 1), /<mark/);
  A.apply(d, [first], "lilac");
  A.apply(d, [fourth], "rose");
  assert.deepEqual(
    d.marks.map((m) => m.color),
    ["rose", "lilac"],
  );
  A.erase(d, [fourth]);
  assert.equal(d.marks.length, 1);
  assert.ok(A.same(d.marks[0].ranges, [first]));
  assert.match(
    Evidence.selection(d, { i: 0, t: word, ranges: [fourth] }).refs[0].t,
    /Fourth condition/,
  );
});
test("Highlighting notes is reversible and independent of the note text", () => {
  const d = fixture();
  const ranges = [A.occurrences(d, 0, word)[3]];
  d.notes.push({ i: 0, t: "比較第四組", ranges, color: "mint" });
  assert.match(paint(d), /ink mint has-note/);
  A.apply(d, ranges, "lilac");
  assert.equal(d.marks.length, 0);
  assert.match(paint(d), /ink lilac has-note/);
  A.erase(d, ranges);
  assert.doesNotMatch(paint(d), /<mark/);
  assert.equal(d.notes[0].t, "比較第四組");
  A.apply(d, ranges, "sky");
  assert.match(paint(d), /ink sky has-note/);
});
test("Only unique old quotes are anchored automatically", () => {
  const d = fixture();
  d.marks = [
    { i: 0, t: word },
    { i: 0, t: "Third condition" },
  ];
  d.notes = [
    { i: 0, t: "title", quote: "中文翻譯" },
    { i: 0, t: "page note" },
  ];
  assert.deepEqual(A.migrate(d), { changed: true, ambiguous: 1 });
  assert.deepEqual(d.marks[0].ranges, []);
  assert.equal(d.marks[1].ranges[0].s, d.parts[0][1].indexOf("Third"));
  assert.equal(d.notes[0].ranges[0].layer, 2);
  assert.equal(d.notes[1].ranges, undefined);
  assert.deepEqual(A.migrate(d), { changed: false, ambiguous: 0 });
});
test("Overlapping and multi-page ranges keep exact text and do not move after retranslation", () => {
  const d = fixture(),
    t = d.parts[0][1];
  const match = A.occurrences(d, 0, word)[3];
  const other = A.span(0, 1, t, match.s - 12, match.s + 5);
  const zh = A.occurrences(d, 0, word)[4];
  assert.ok(A.apply(d, [match], "sky"));
  assert.ok(A.apply(d, [other, A.occurrences(d, 1, word)[0]], "mint"));
  assert.match(paint(d), /data-ink="m0 m1"/);
  assert.equal(paint(d).replace(/<[^>]*>/g, ""), t);
  assert.match(paint(d, 1), /ink mint/);
  assert.ok(A.apply(d, [zh], "lilac"));
  assert.match(paint(d, 0, 2), /ink lilac/);
  d.parts[0][2] = "另一個譯文，這裡也提到了 " + word;
  assert.doesNotMatch(paint(d, 0, 2), /<mark/);
  assert.equal(A.apply(d, [zh], "gold"), false);
  A.erase(d, [match]);
  assert.match(paint(d), /ink mint/);
});
test("PDF author line is distinct from an embedded abstract and paragraphs keep original offsets", () => {
  const title = "Reading behaviour and memory";
  for (const heading of [
    "Abstract:",
    "ABSTRACT",
    "A B S T R A C T",
    "摘要：",
  ]) {
    const p = P.plain(
      title +
        "\nA. Smith and Jane Reader, Example University " +
        heading +
        " This study examined reading.\n\nAnother paragraph of the summary.\n1 Introduction\nThe first paragraph.",
    );
    const sections = P.detect([p]);
    const layout = P.layoutFor(p, 0, sections);
    assert.equal(layout.front, p.text.indexOf(heading));
    assert.equal(sections[0].s, layout.front);
    assert.equal(sections[1].title, "1 Introduction");
    assert.ok(layout.breaks.includes(p.text.indexOf("Another paragraph")));
    const paper = {
      title,
      sections,
      layouts: [layout],
      parts: [["page 1", p.text, ""]],
    };
    assert.equal(P.frontTitleEnd(paper), title.length + 1);
    assert.equal(P.frontTitleEnd({ ...paper, title: "Some other title" }), 0);
  }
});
test("Line wrapping stays continuous, while paragraph gaps and indentation split", () => {
  const rows = [
    ["First line wrapping", 700, 30, 445],
    ["onto another line in the same paragraph.", 686, 30, 250],
    ["Next paragraph begins", 663, 30, 445],
    ["and continues on a second line.", 649, 30, 420],
    ["Indented text is another paragraph.", 635, 48, 340],
    ["Keywords: perception, interaction", 620, 30, 260],
  ];
  const p = P.pageData(
    rows.map(([str, y, x, width]) => ({
      str,
      width,
      height: 11,
      hasEOL: true,
      transform: [1, 0, 0, 1, x, y],
    })),
    [0, 0, 620, 792],
  );
  assert.deepEqual(
    P.layoutFor(p, 0, []).breaks,
    ["Next paragraph", "Indented", "Keywords"].map((s) => p.text.indexOf(s)),
  );
});

test("Bold and underline apply independently to the fourth occurrence and survive storage and removal of colour", () => {
  let d = fixture();
  const fourth = [A.occurrences(d, 0, word)[3]];
  assert.ok(A.toggleFormat(d, fourth, "bold"));
  assert.match(paint(d), /ink no-fill ink-bold/);
  assert.doesNotMatch(paint(d), /ink gold/);
  assert.equal(d.marks.length, 0);
  A.toggleFormat(d, fourth, "underline");
  A.apply(d, fourth, "sky");
  d = structuredClone(d);
  assert.match(paint(d), /ink sky ink-bold ink-underline/);
  assert.equal(paint(d).match(/<mark /g).length, 1);
  assert.equal(paint(d).split("<mark")[0].split(word).length, 4);
  A.erase(d, fourth);
  assert.ok(A.styled(d, fourth, "underline"));
  A.toggleFormat(d, fourth, "bold");
  assert.match(paint(d), /ink no-fill ink-underline/);
  A.toggleFormat(d, fourth, "underline");
  assert.equal(paint(d), d.parts[0][1]);
});
test("Removing part of an underline keeps its outer edges, note and a crossing bold selection", () => {
  const d = fixture(),
    r = A.occurrences(d, 0, word)[3],
    inside = A.span(0, 1, d.parts[0][1], r.s + 4, r.e - 1);
  d.notes = [{ i: 0, t: "想法", quote: word, ranges: [r], color: "rose" }];
  A.toggleFormat(d, [r], "underline");
  A.toggleFormat(d, [inside], "bold");
  assert.ok(A.styled(d, [inside], "underline"));
  A.toggleFormat(d, [inside], "underline");
  assert.equal(A.styled(d, [inside], "underline"), false);
  assert.equal(A.styled(d, [r], "underline"), false);
  assert.equal(A.styled(d, [inside], "bold"), true);
  assert.equal(paint(d).match(/ink-underline/g).length, 2);
  assert.match(paint(d), /ink rose ink-bold has-note/);
  assert.equal(paint(d).replace(/<[^>]*>/g, ""), d.parts[0][1]);
  assert.equal(d.notes[0].t, "想法");
  assert.equal(A.toggleFormat(d, [r], "other"), false);
});

test("Marks find their words again when a page gets the signs that it lacked", () => {
  // Only some fonts of the file could be read before.
  const before = "1 2008 VIX\n2 2009 VIX 3 \uf061 = 2",
    now =
      "1 波動 2008 年的 VIX 指標\n2 以及 2009 年的 VIX 指標 3 說明 α = 2 時的結果",
    of = (t, from = 0) => {
      const s = before.indexOf(t, from);
      return { i: 0, layer: 1, s, e: s + t.length, t };
    },
    paper = {
      parts: [["Page 1", now, ""]],
      marks: [{ i: 0, t: "2009 VIX", ranges: [of("2009 VIX")] }],
      notes: [
        { i: 0, t: "a", quote: "2008 VIX", ranges: [of("2008 VIX")] },
        { i: 0, t: "b", quote: "= 2", ranges: [of("= 2")] },
        // The number of the first line, not the one in "2009".
        { i: 0, t: "c", quote: "2 2009", ranges: [of("2 2009")] },
        { i: 0, t: "d", quote: "\uf061", ranges: [of("\uf061")] },
        { i: 0, t: "e", quote: "elsewhere", ranges: [{ ...of("3"), t: "?" }] },
      ],
      formats: [],
    };
  A.follow(paper, 0, before);
  assert.equal(paper.marks[0].ranges[0].t, "2009 年的 VIX");
  assert.deepEqual(
    paper.notes.map((n) => n.ranges[0].t),
    ["2008 年的 VIX", "= 2", "2 以及 2009", "說明 α", "?"],
  );
  for (const { ranges } of [...paper.marks, ...paper.notes.slice(0, 3)])
    assert.ok(A.valid(paper, ranges[0]));
  // Another text has nothing to do with the old one.
  const other = {
    parts: [["Page 1", "Something else.", ""]],
    marks: [{ i: 0, t: "VIX", ranges: [of("VIX")] }],
    notes: [],
  };
  A.follow(other, 0, before);
  assert.deepEqual(other.marks[0].ranges, [of("VIX")]);
});

test("A mark over places that turn out to be far apart keeps its larger part", () => {
  // Between "霆" and "20" a whole abstract could not be read.
  const before = "701 20 李宥霆 20",
    now =
      "701 20 世紀晚期以降的中國論述 李宥霆 " +
      "近年來各式各樣的論述也在學界發酵，觀點不一。".repeat(12) +
      "本文檢視 20 世紀的變化。",
    paper = {
      parts: [["Page 1", now, ""]],
      marks: [
        {
          i: 0,
          t: before,
          ranges: [{ i: 0, layer: 1, s: 0, e: before.length, t: before }],
        },
      ],
      notes: [],
    };
  A.follow(paper, 0, before);
  const [r] = paper.marks[0].ranges;
  assert.equal(r.t, "701 20 世紀晚期以降的中國論述 李宥霆");
  assert.equal(now.slice(r.s, r.e), r.t);
});

test("Marks stay with their words when wrong signs of a page become the right ones", () => {
  const before =
      "Rapha¨el and Ga¨ chter found r ¼ 0:61 (p < 0:001), with \u0000 1.5 to 2.0 points. Then b ¼ 7 was the last one.",
    now =
      "Raphaël and Gächter found r = 0.61 (p < 0.001), with − 1.5 to 2.0 points. Then b = 7 was the last one.",
    of = (t, from = 0) => {
      const s = before.indexOf(t, from);
      assert.ok(s >= 0, t);
      return { i: 0, layer: 1, s, e: s + t.length, t };
    },
    follow = (t, from) => {
      const paper = {
        parts: [["Page 1", now, ""]],
        marks: [{ i: 0, t, ranges: [of(t, from)] }],
        notes: [{ i: 0, t: "a note", quote: t, ranges: [of(t, from)] }],
      };
      A.follow(paper, 0, before);
      const [r] = paper.marks[0].ranges;
      assert.deepEqual(paper.notes[0].ranges, [r]);
      if (A.valid(paper, r)) assert.equal(now.slice(r.s, r.e), r.t);
      return r.t;
    };
  assert.equal(follow("Rapha¨el and"), "Raphaël and");
  assert.equal(follow("Rapha¨el"), "Raphaël");
  assert.equal(follow("Ga¨ chter found r ¼ 0:61"), "Gächter found r = 0.61");
  assert.equal(follow("r ¼ 0:61"), "r = 0.61");
  assert.equal(follow("0:61 (p"), "0.61 (p");
  assert.equal(follow("0:001"), "0.001");
  assert.equal(follow("with \u0000 1.5"), "with − 1.5");
  // The signs at its ends are the ones that have changed.
  assert.equal(follow("¼ 0:61"), "= 0.61");
  assert.equal(follow("found r ¼"), "found r =");
  assert.equal(follow("\u0000 1.5"), "− 1.5");
  // Of two places that look alike it is the right one.
  assert.equal(follow("¼ 7"), "= 7");
  assert.equal(follow("Then b ¼ 7"), "Then b = 7");
  // What did not change is where it was.
  assert.equal(follow("the last one."), "the last one.");
  assert.equal(follow("¼"), "=");
  assert.equal(follow("\u0000"), "−");
  // A page with other words is no other form of this one.
  const other = {
    parts: [
      ["Page 1", "Completely different words stand here. ".repeat(80), ""],
    ],
    marks: [{ i: 0, t: "Rapha¨el", ranges: [of("Rapha¨el")] }],
    notes: [],
  };
  A.follow(other, 0, before);
  assert.deepEqual(other.marks[0].ranges, [of("Rapha¨el")]);
});

test("Marks on a long page find their places quickly", () => {
  const words = Array.from(
      { length: 1400 },
      (_, n) => "word" + ((n * 7919) % 997),
    ),
    now = words.map((w, n) => (n % 40 ? w : w + " = " + n)).join(" "),
    before = now.replace(/=/g, "¼"),
    s = before.indexOf("¼ 1200") - 9,
    range = { i: 0, layer: 1, s, e: s + 15, t: before.slice(s, s + 15) },
    paper = {
      parts: [["Page 1", now, ""]],
      marks: [{ i: 0, t: range.t, ranges: [range] }],
      notes: [],
    },
    start = performance.now();
  A.follow(paper, 0, before);
  assert.ok(performance.now() - start < 500);
  assert.equal(paper.marks[0].ranges[0].t, "word393 = 1200");
});
