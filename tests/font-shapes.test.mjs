import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { box, drawn, fontOf, letters, number } from "./fonts.mjs";

const FontShapes = Function(
  readFileSync("public/font-shapes.js", "utf8") + "\nreturn FontShapes;",
)();
// The keys that a publisher used for these signs.
const keys = {
    "−": "2",
    "=": "5",
    "+": "1",
    "±": "6",
    "×": "3",
    "<": "b",
    ">": "N",
    "≤": "#",
    "≥": "$",
    "∼": "w",
    "≈": "z",
    "•": "d",
    "·": "?",
    "°": "8",
  },
  typed = Object.fromEntries(
    Object.entries(drawn).map(([sign, lines]) => [keys[sign], lines]),
  ),
  font = (signs, more) => ({ data: fontOf(signs), ...more });

test("a drawing tells which sign it is, whatever the PDF calls it", () => {
  const own = font(typed);
  for (const [sign, key] of Object.entries(keys)) {
    assert.equal(FontShapes.of(own, { fontChar: key, unicode: key }), sign);
    // The right name stays.
    assert.equal(FontShapes.of(own, { fontChar: key, unicode: sign }), null);
  }
});

test("letters and numbers stay what they are", () => {
  const own = font(letters);
  for (const key of Object.keys(letters))
    assert.equal(FontShapes.of(own, { fontChar: key, unicode: key }), null);
  // A sign that the font doesn't have, or a space.
  assert.equal(FontShapes.of(own, { fontChar: "Q", unicode: "Q" }), null);
  assert.equal(FontShapes.of(own, { fontChar: "", unicode: " " }), null);
});

test("signs that look the same keep the name that they have", () => {
  const own = font(typed);
  for (const [sign, unicode] of [
    ["−", "–"],
    ["×", "x"],
    ["<", "‹"],
    ["·", "."],
    ["°", "º"],
    // Nor is a word of several letters, or a sign of another alphabet, one that
    // was typed by mistake.
    ["=", "eq"],
    ["=", "≡"],
  ])
    assert.equal(
      FontShapes.of(own, { fontChar: keys[sign], unicode }),
      null,
      sign + unicode,
    );
});

test("a drawing can be made of parts, of steps to one side, and in other units", () => {
  // The bar of "−" is a part that "=" uses twice.
  const side = [...number(680), ...number(40), ...number(-680), 6],
    bar = [...side, 11],
    use = [...number(-107), 10],
    signs = {
      m: [...number(50), ...number(230), 21, ...use, 14],
      // The hints in front of a drawing say how thick its lines are.
      e: [
        ...[133, 40, 154, 40].flatMap(number),
        18,
        ...[50, 40].flatMap(number),
        ...[19, 0b11100000],
        ...[...number(50), ...number(133), 21, ...use],
        ...[...number(0), ...number(154), 21, ...use],
        14,
      ],
    },
    own = { data: fontOf(signs, [bar]) };
  assert.equal(FontShapes.of(own, { fontChar: "m", unicode: "2" }), "−");
  assert.equal(FontShapes.of(own, { fontChar: "e", unicode: "5" }), "=");
  const large = {
    data: fontOf({ 2: [box(100, 460, 1460, 540)] }, [], 2000),
  };
  assert.equal(FontShapes.of(large, { fontChar: "2", unicode: "2" }), "−");
});

test("a font is misleading when one of its signs has a wrong name", () => {
  const all = (signs, names) =>
      font(signs, {
        toFontChar: Object.fromEntries(
          Object.keys(signs).map((key, n) => [n + 1, key.charCodeAt(0)]),
        ),
        toUnicode: {
          _map: Object.fromEntries(names.map((name, n) => [n + 1, name])),
        },
      }),
    [equals, digit] = [typed[5], letters[5]];
  assert.equal(FontShapes.misleading(all({ a: equals }, ["5"])), true);
  assert.equal(FontShapes.misleading(all({ a: equals }, ["="])), false);
  assert.equal(FontShapes.misleading(all({ a: digit }, ["5"])), false);
  assert.equal(
    FontShapes.misleading(all({ a: digit, b: equals }, ["5", "5"])),
    true,
  );
  // Without a list of names their numbers are the names.
  const plain = font({ 5: equals }, { toFontChar: { 53: 53 } });
  assert.equal(FontShapes.misleading(plain), true);
});

test("a font without such outlines, or a damaged one, tells nothing", () => {
  const whole = fontOf(typed);
  for (const data of [
    undefined,
    new Uint8Array(0),
    new Uint8Array(64),
    whole.slice(0, 200),
    whole.map((v, n) => (n > 90 && n % 3 ? 255 : v)),
  ]) {
    const own = { data, toFontChar: { 53: 53 } };
    assert.equal(FontShapes.of(own, { fontChar: "5", unicode: "5" }), null);
    assert.equal(FontShapes.misleading(own), false);
  }
  // A drawing that uses itself has no end.
  const endless = { data: fontOf({ 5: [...number(-107), 10] }, [[32, 10]]) };
  assert.equal(FontShapes.of(endless, { fontChar: "5", unicode: "5" }), null);
});
