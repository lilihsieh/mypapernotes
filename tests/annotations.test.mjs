import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";

const js = (file, name, scope = {}) =>
  Function(
    ...Object.keys(scope),
    readFileSync("public/" + file + ".js", "utf8") + "\nreturn " + name,
  )(...Object.values(scope));
const A = js("annotations", "Annotations");
const P = js("outline", "PaperOutline");
const Evidence = js("evidence", "Evidence", { Annotations: A });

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
