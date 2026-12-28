import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
const E = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const PaperMap = Function(
  "E",
  readFileSync("public/paper-map.js", "utf8") + "\nreturn PaperMap",
)(E);
const paper = (n, when, cites, more = {}) => ({
  id: "W" + n,
  when,
  cites,
  refs: [],
  label: "Writer " + Math.floor(when),
  start: false,
  mine: false,
  ...more,
});
const inside = ({ x, y, r }, width, height) =>
  x - r >= 0 && x + r <= width && y - r >= 0 && y + r <= height;

test("Newer papers are further right, and more cited ones higher up", () => {
  const map = PaperMap.layout(
    [paper(1, 1999, 5), paper(2, 2010.5, 50), paper(3, 2024.2, 5000)],
    900,
    460,
  );
  const [a, b, c] = map.dots;
  assert.ok(a.x < b.x && b.x < c.x);
  assert.ok(a.y > b.y && b.y > c.y);
  assert.ok(map.dots.every((dot) => inside(dot, 900, 460)));
  assert.deepEqual(
    map.levels.map((l) => l.text),
    ["10", "100", "1,000"],
  );
  const years = map.years.map((y) => Number(y.text));
  assert.deepEqual([...years].sort(), years);
  assert.ok(years[0] >= 1999 && years.at(-1) <= 2025 && years.length > 2);
});
test("Papers with the same date and citations stay apart, near their place", () => {
  for (const [count, most] of [
    [2, 16],
    [9, 28],
    [30, 44],
  ]) {
    const map = PaperMap.layout(
      Array.from({ length: count }, (_, n) => paper(n, 2020.5, 0)),
      600,
      400,
    );
    for (const [n, p] of map.dots.entries()) {
      assert.ok(inside(p, 600, 400));
      assert.ok(Math.hypot(p.x - p.home[0], p.y - p.home[1]) <= most + 0.1);
      for (const q of map.dots.slice(n + 1))
        assert.ok(Math.hypot(p.x - q.x, p.y - q.y) > 6, "each one can be hit");
    }
  }
});
test("Names never cover a dot or each other, and the first papers get theirs first", () => {
  const many = Array.from({ length: 60 }, (_, n) =>
    paper(n, 2000 + ((n * 7) % 24) + (n % 12) / 12, (n * 37) % 900, {
      start: n === 0,
    }),
  );
  const map = PaperMap.layout(many, 900, 460),
    boxes = map.labels.map((l) => [
      l.x,
      l.y - 11,
      l.x + PaperMap.length(l.text),
      l.y + 3,
    ]);
  assert.ok(map.labels.length > 10 && map.labels.length < 60);
  assert.equal(map.labels[0].n, 0);
  const meet = (a, b) =>
    a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  for (const [n, box] of boxes.entries()) {
    assert.ok(box[0] >= 0 && box[2] <= 900 && box[1] >= 0 && box[3] <= 460);
    assert.ok(!boxes.slice(n + 1).some((other) => meet(box, other)));
    assert.ok(
      !map.dots.some((o) =>
        meet(box, [o.x - o.r, o.y - o.r, o.x + o.r, o.y + o.r]),
      ),
    );
  }
});
test("Lines join papers on the map that cite each other, once", () => {
  const map = PaperMap.layout(
    [
      paper(1, 2015, 9, { refs: ["W2", "W2", "W77", "W1", ""] }),
      paper(2, 2010, 9),
      paper(3, 2020, 9, { id: "", refs: ["W1"] }),
    ],
    500,
    360,
  );
  assert.deepEqual(map.links, [
    [0, 1],
    [2, 0],
  ]);
});
test("A single paper has a place too, and so does a phone", () => {
  for (const cites of [0, 1, 250000]) {
    const map = PaperMap.layout([paper(1, 2021.5, cites)], 340, 360);
    assert.ok(inside(map.dots[0], 340, 360));
    assert.ok(map.years.length >= 2 && map.levels.length >= 1);
    assert.ok([map.dots[0].x, map.dots[0].y].every(Number.isFinite));
  }
});
test("A finger picks the nearest paper, but not one far away", () => {
  const map = PaperMap.layout(
      [paper(1, 2010, 5), paper(2, 2020, 500)],
      600,
      400,
    ),
    [a] = map.dots;
  assert.equal(PaperMap.nearest(map, a.x + 9, a.y - 9), 0);
  assert.equal(PaperMap.nearest(map, a.x + 60, a.y - 60), -1);
});
test("Names from the databases cannot add markup to the map", () => {
  const papers = [paper(1, 2010, 5, { label: "<img src=x> 2010" })],
    svg = PaperMap.draw(PaperMap.layout(papers, 600, 400), papers);
  assert.ok(!svg.includes("<img") && svg.includes("&lt;img"));
  assert.ok(!/NaN|undefined/.test(svg));
});
