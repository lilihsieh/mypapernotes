import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drawn, fontOf, letters } from "./fonts.mjs";

const FontSigns = Function(
    ["public/font-shapes.js", "public/font-signs.js"]
      .map((file) => readFileSync(file, "utf8"))
      .join("\n") + "\nreturn FontSigns;",
  )(),
  ops = Object.fromEntries(
    [
      "save restore setFont setGState showText paintFormXObjectBegin",
      "paintFormXObjectEnd beginGroup endGroup beginAnnotation endAnnotation",
    ]
      .join(" ")
      .split(" ")
      .map((name, n) => [name, n + 1]),
  );
// A page as PDF.js tells it. Every row is one piece of text: its font, its signs
// with the numbers they have there, its place, and its width.
function page(rows, fonts) {
  const operators = { fnArray: [], argsArray: [] },
    add = (fn, args = null) => {
      operators.fnArray.push(ops[fn]);
      operators.argsArray.push(args);
    },
    items = rows.map(([font, signs, x = 0, width = 5, y = 100, size = 10]) => {
      add("setFont", [font, size]);
      add("showText", [
        signs.flatMap(([unicode, number]) => [
          { unicode, originalCharCode: number ?? unicode.charCodeAt(0) },
          -20,
        ]),
      ]);
      return {
        str: signs.map(([unicode]) => unicode).join(""),
        fontName: font,
        transform: [size, 0, 0, size, x, y],
        width,
      };
    });
  return {
    items,
    operators,
    add,
    repair: (own = items) =>
      FontSigns.repair(items, own, operators, (name) => fonts[name], ops),
  };
}
const text = (items) => items.map((item) => item.str).join(""),
  plain = (words) => [...words].map((c) => [c]),
  times = { name: "ABCDEF+Times-Roman" },
  symbols = { name: "TeX_CM_Maths_Symbols" },
  italic = { name: "TeX_CM_Maths_Italic" };

test("the numbers of a paper get their signs back", () => {
  // "r = −0.93, p < 0.001", as a publisher stores it.
  const { items, repair } = page(
    [
      ["t", plain("r ")],
      ["s", [["¼", 0x88]]],
      ["t", plain(" ")],
      ["s", [["\0", 0]]],
      ["t", plain("0")],
      ["i", [[":", 0x3a]]],
      ["t", plain("93")],
      ["i", [[";", 0x3b]]],
      ["t", plain(" p")],
      ["i", [["<"]]],
      ["t", plain("0")],
      ["i", [[":"]]],
      ["t", plain("001: yes")],
    ],
    { t: times, s: symbols, i: italic },
  );
  assert.equal(text(items), "r ¼ \x000:93; p<0:001: yes");
  assert.equal(text(repair()), "r = −0.93, p<0.001: yes");
  assert.equal(text(items), "r ¼ \x000:93; p<0:001: yes", "a copy");
});

test("letters that are printed as one sign come back", () => {
  const { items, repair } = page(
    [
      ["l", [["a"], ["\x8a", 0x8a], ["e"], ["m"], ["p"], ["t"], ["s"]]],
      ["l", [["\x86", 0x86], ["a"], ["l"], ["i"], ["t"], ["y"]]],
      ["l", [["\x01", 1], ["c"], ["e"]]],
      ["l", [["\x02", 2]]],
    ],
    {
      l: {
        name: "NSUQVO+LinLibertineT",
        differences: { 0x8a: "t_t", 0x86: "Q_u", 1: "f_f_i.liga", 2: "g23" },
      },
    },
  );
  const now = repair();
  assert.deepEqual(
    now.map((item) => item.str),
    ["attempts", "Quality", "ffice", "\x02"],
  );
  assert.equal(now[3], items[3], "a name that says nothing");
});

test("the fonts of TeX: ϵ, ≠, ↦, ∉ and ℓ", () => {
  const { repair } = page(
    [
      ["m", [["\x0f", 15]]],
      ["r", plain(" i ")],
      ["s", [["6", 0x36]]],
      ["r", plain("= j, x ")],
      ["s", [["7", 0x37]]],
      ["s", [["→", 0x21]]],
      ["r", plain(" y, a ")],
      ["s", [["6", 0x36]]],
      ["s", [["∈", 0x32]]],
      ["r", plain(" B, 67")],
      ["m", [["`", 0x60]]],
      ["m", [["x"], ["."]]],
    ],
    {
      m: { name: "AAAAAA+CMMI10" },
      s: { name: "BBBBBB+CMSY10" },
      r: { name: "CCCCCC+CMR10" },
    },
  );
  assert.equal(text(repair()), "ϵ i ≠ j, x ↦ y, a ∉ B, 67ℓx▹");
});

test("names of a font come first, but not those of a publisher's font", () => {
  const { repair } = page(
    [
      // This copy of the font has a real point in the place of the triangle.
      ["m", [["."], ["\x0f", 15]]],
      ["a", [["f"]], 10],
      ["a", [["\x8a", 2]], 20],
    ],
    {
      m: { name: "CMMI7", differences: { 0x2e: "period", 15: "epsilon1" } },
      a: { name: "AdvP4C4E74", differences: { 0x66: "f", 2: "C138" } },
    },
  );
  assert.equal(text(repair()), ".ϵ{]");
});

test("a font with numbers for names", () => {
  const { repair } = page(
    [
      ["t", plain("p")],
      ["n", [["\x01", 1]]],
      ["t", plain(".05, r")],
      [
        "n",
        [
          ["\x02", 2],
          ["\x03", 3],
        ],
      ],
      ["t", plain(".4")],
    ],
    {
      t: times,
      n: {
        name: "MathematicalPi-One",
        differences: { 1: "H11021", 2: "H11005", 3: "H11002" },
      },
    },
  );
  assert.equal(text(repair()), "p<.05, r=−.4");
});

test("other fonts keep their signs, and a page that is fine stays the same", () => {
  const fonts = { t: times, s: { name: "CMSY10" } },
    { items, repair } = page(
      [
        ["t", plain("½ cup : 6 = 7; „þetta“")],
        ["s", [["−", 0], ["×", 2], ["A"]]],
      ],
      fonts,
    );
  assert.equal(repair(), items);
  // Signs that don't agree with the text are not used.
  const other = page([["s", [["\x1c", 28]]]], fonts);
  other.operators.argsArray[1][0].push({ unicode: "x", originalCharCode: 1 });
  assert.equal(other.repair(), other.items);
  assert.equal(other.repair([]), other.items, "another number of pieces");
});

test("fonts are followed through groups, and notes in the margin don't count", () => {
  const { items, operators, add, repair } = page(
      [
        ["s", [["\0", 0]]],
        ["t", plain("5")],
      ],
      { s: { name: "CMSY10" }, t: times },
    ),
    sign = { unicode: "\0", originalCharCode: 0 };
  add("save");
  add("setGState", [[["Font", ["s", 10]]]]);
  add("restore");
  add("beginAnnotation");
  add("setFont", ["s", 10]);
  add("showText", [[sign]]);
  add("endAnnotation");
  assert.equal(operators.fnArray.length, 11);
  assert.equal(text(repair()), "−5");
  assert.equal(text(items), "\x005");
});

test("brackets that are printed behind their words go back into the line", () => {
  // "95%CI[0.468, 0.778])" is stored as "95%CI 0.468, 0.778[ ])".
  const fonts = { t: times, s: symbols, i: italic },
    { repair } = page(
      [
        ["t", plain("95%CI 0"), 10, 37],
        ["i", [[":"]], 47, 3],
        ["t", plain("468"), 50, 15],
        ["i", [[";"]], 65, 3],
        ["t", plain(" 0"), 68, 7],
        ["i", [[":"]], 75, 3],
        ["t", plain("778"), 78, 15],
        ["s", [["½", 0x89]], 37, 3],
        ["t", plain(" "), 40, 53],
        ["s", [["\ufffd", 0x8a]], 93, 3],
        ["t", plain(")"), 96, 3],
      ],
      fonts,
    ),
    now = repair();
  assert.equal(text(now), "95%CI[0.468, 0.778])");
  assert.deepEqual(
    now
      .slice(0, 3)
      .map(({ str, transform, width }) => [str, transform[4], width]),
    [
      ["95%CI", 10, 27],
      ["[", 37, 3],
      ["0", 40, 7],
    ],
  );
  // Those of the line above stay there, and a tall root hangs from above.
  const root = page(
    [
      ["t", plain("above"), 60, 20, 112],
      ["t", plain("AVE"), 40, 15],
      ["s", [["p", 0x70]], 34, 6, 108],
      ["s", [["ð", 0x85]], 31, 3],
      ["s", [["Þ", 0x86]], 55, 3],
    ],
    fonts,
  );
  assert.equal(text(root.repair()), "above(√AVE)");
});

test("the slash of a formula font", () => {
  const rows = [
      ["i", plain("v=c")],
      ["t", plain(" a=b ")],
    ],
    fonts = {
      i: { name: "CMCIJF+AdvTTd0b5fdba.I" },
      t: times,
      s: { name: "AdvP4C4E74" },
    };
  assert.equal(text(page(rows, fonts).repair()), "v=c a=b ");
  assert.equal(
    text(page([...rows, ["s", [["¼", 0xbc]]]], fonts).repair()),
    "v/c a=b =",
  );
});

// Many papers from 2008 to 2020 store the key that a sign was typed with.
test("the signs that publishers typed with the keys of letters", () => {
  // The signs of special fonts stand between "|".
  const typed = (words, ...names) => {
    const fonts = { t: times },
      rows = words.split("|").map((part, n) => {
        if (n % 2 === 0) return ["t", plain(part)];
        const name = names[(n - 1) / 2] || names.at(-1);
        fonts["s" + n] = { name };
        return ["s" + n, plain(part)];
      });
    return text(page(rows, fonts).repair());
  };
  // "<" is stored in a different way by every one of them.
  assert.equal(typed("p |b| .05", "ABCDEF+AdvTT454a7a89"), "p < .05");
  assert.equal(typed("p |5| .05", "AdvPi1"), "p < .05");
  assert.equal(typed("p |,| .05", "AdvP7DED"), "p < .05");
  assert.equal(typed("p |\\| .05", "AdvPSMP4"), "p < .05");
  assert.equal(typed("p |_| .05", "AdvP42A1B7"), "p < .05");
  assert.equal(typed("t(24) |5 2|2.1", "AdvP7DED"), "t(24) = −2.1");
  assert.equal(typed("2 |3| 2, SD |6| 4", "AdvP80675"), "2 × 2, SD ± 4");
  assert.equal(typed("|v|2 and |g|", "AdvPSMP10"), "χ2 and η");
  assert.equal(typed("|c|2, |m|m, |D|F", "AdvPS4721B4"), "χ2, μm, ΔF");
  assert.equal(
    typed("n |N| 5, 18|e|20", "AdvTT454a7a89", "AdvPS44A44B"),
    "n > 5, 18–20",
  );
  // Springer adds random letters to the names.
  assert.equal(
    typed(
      "|B|yes|^| |0| no",
      "ABCDEF+NfgtsfAdvP0004",
      "BwdclnXmrdysAdvP0005",
      "XmrdysAdvP0004",
    ),
    "“yes” = no",
  );
  // A sign that is not in the table, and the same letters in a font of text.
  assert.equal(typed("|b x|", "AdvTT454a7a89"), "< x");
  assert.equal(typed("|p b .05|", "AdvTT5843c571"), "p b .05");
});

test("fonts of publishers that have the order of TeX", () => {
  const { repair } = page(
    [
      ["t", plain("T")],
      ["r", [["€", 0x80]]],
      ["t", plain("ubingen 5")],
      ["s", [["\x06", 6]]],
      ["t", plain("2")],
      ["w", [["\x97", 0x97]]],
      ["t", plain("yes ")],
      ["c", [["\0", 0]]],
      ["t", plain("1")],
    ],
    {
      t: times,
      r: { name: "KfytplAdvP4C4E59" },
      s: { name: "AdvMT_SY", differences: { 6: "C6" } },
      w: { name: "AdvTimes", differences: { 0x97: "C151" } },
      c: { name: "KODQTQ+CM_Maths_Symbols" },
    },
  );
  assert.equal(text(repair()), "T¨ubingen 5±2—yes −1");
});

test("letters that Calibri prints as one sign", () => {
  const font = { name: "BRBIMM+Calibri-Bold" },
    { repair } = page(
      [
        ["c", [...plain("informa"), ["Ɵ", 415], ...plain("on")]],
        ["c", [...plain("so"), ["Ō", 332], ...plain("ware")]],
        ["c", [...plain("a"), ["\ufffd", 425], ...plain("empt")]],
        // The same letter from another place of the font is what it seems.
        ["c", [["Ō", 700], ...plain("saka")]],
        ["n", [...plain("Ra"), ["\x02", 2], ...plain("ng")]],
      ],
      {
        c: font,
        n: { name: "CEHJEP+Calibri", differences: { 2: "g415" } },
      },
    );
  assert.deepEqual(
    repair().map((item) => item.str),
    ["information", "software", "attempt", "Ōsaka", "Rating"],
  );
  assert.equal(FontSigns.odd([{ str: "informaƟon" }]), true);
  assert.equal(FontSigns.odd([{ str: "soŌware" }]), true);
  assert.equal(FontSigns.odd([{ str: "Ōsaka" }]), false);
});

test("a publisher's font that nobody knows: its drawings tell the signs", () => {
  // "p < .05, n = 12, χ2 = 5.1", as it is stored: "p b .05, n 5 12, …"
  const signs = { b: drawn["<"], 5: drawn["="], q: letters.b },
    font = (name) => ({
      name,
      data: fontOf(signs),
      toFontChar: { 98: 98, 53: 53, 113: 113 },
    }),
    sign = (key) => [[key, key.charCodeAt(0)]],
    write = (name) => {
      const { items, operators, repair } = page(
        [
          ["t", plain("p ")],
          ["s", sign("b")],
          ["t", plain(" .05, n ")],
          ["s", sign("5")],
          ["t", plain(" 12 ")],
          ["s", sign("q")],
        ],
        { t: times, s: font(name) },
      );
      // What is printed is known by the character that the font has for it.
      for (const args of operators.argsArray)
        for (const glyph of args?.[0] || [])
          if (glyph.unicode) glyph.fontChar = glyph.unicode;
      return text(repair(items));
    };
  assert.equal(write("ABCDEF+AdvP9F00"), "p < .05, n = 12 q");
  // The fonts of other programs have the names that they should have.
  assert.equal(write("ABCDEF+MyriadPro"), "p b .05, n 5 12 q");
  const { unknown } = FontSigns;
  for (const name of ["ABCDEF+AdvP9F00", "AdvOTb0c9bf5d"])
    assert.equal(unknown(name), true, name);
  for (const name of [
    "AdvOTb0c9bf5d.I",
    "AdvOTb0c9bf5d+20",
    "Arial",
    undefined,
  ])
    assert.equal(unknown(name), false, name);
});

test("fonts that a page only has single signs of", () => {
  const piece = (fontName, str) => ({ fontName, str });
  assert.deepEqual(
    FontSigns.rare([
      piece("text", "The effect was small (p "),
      piece("sign", "b"),
      piece("text", " .05, "),
      piece("sign", " 5 2"),
      piece("empty", " "),
      piece("both", "a"),
      piece("both", "word"),
      { type: "beginMarkedContent" },
    ]),
    ["sign"],
  );
  assert.equal(FontSigns.special("ABCDEF+AdvPSMP4"), true);
  assert.equal(FontSigns.special("AdvP4C4E74+20"), true);
  assert.equal(FontSigns.special("CMSY10"), true);
  assert.equal(FontSigns.special("AdvTimes"), false);
  assert.equal(FontSigns.special("Times-Roman"), false);
  // Page numbers are often single signs of it, and nothing is wrong with them.
  assert.equal(FontSigns.special("ABCDEF+Calibri"), false);
  assert.equal(FontSigns.special(undefined), false);
});

test("only pages with doubtful signs are looked at", () => {
  const odd = (strings, tex) =>
    FontSigns.odd(
      strings.map((str) => ({ str })),
      tex,
    );
  assert.equal(odd(["Plain words", "with 6 = 7", undefined]), false);
  assert.equal(odd(["a", "\x0f"]), true);
  assert.equal(odd(["a\ufffd"]), true);
  assert.equal(odd(["n ", "¼", " 5"]), true);
  assert.equal(odd(["x", "6", "= y"]), false);
  assert.equal(odd(["x", "6", "= y"], true), true);
  assert.equal(odd(["Tab\tand line\n"], true), false);
});

// Pieces of a line, one right behind the other: "in" tells how far a piece
// begins before the end of the last one, in parts of the size of the letters.
function line(...pieces) {
  let x = 50;
  return pieces.map((piece) => {
    const [str, back = 0, font = "t"] = [piece].flat(),
      width = str.length * 5;
    x -= back * 10;
    const item = {
      str,
      fontName: font,
      transform: [10, 0, 0, 10, x, 100],
      width,
      height: 10,
      hasEOL: false,
    };
    x += width;
    return item;
  });
}
const accented = (tex, ...pieces) =>
  FontSigns.accented(line(...pieces), tex).map((item) => item.str);

test("an accent and its letter become one, and the pieces of the word too", () => {
  // TeX prints the accent first, and the letter over it.
  assert.deepEqual(accented(true, "S´", ["emiologie", 0.5]), ["Sémiologie"]);
  assert.deepEqual(accented(true, "Raphae", "¨", ["l", 0.5]), [
    "Raphae",
    "¨",
    "l",
  ]);
  assert.deepEqual(accented(true, "Rapha", "¨", ["el", 0.5]), ["Raphaël"]);
  assert.deepEqual(accented(true, "by M", "¨", ["uller, 1950", 0.5]), [
    "by Müller, 1950",
  ]);
  assert.deepEqual(accented(true, "le caf´", ["e ", 0.5]), ["le café "]);
  assert.deepEqual(accented(true, "na", "¨", ["ıve", 0.5]), ["naïve"]);
  // Publishers print the letter first.
  assert.deepEqual(accented(false, "Ga", ["¨chter", 0.5]), ["Gächter"]);
  assert.deepEqual(accented(false, "PLAVE", ["´ N-SIGRAY", 0.5]), [
    "PLAVÉN-SIGRAY",
  ]);
  assert.deepEqual(accented(false, "C", ["¸ ic", 0.5], ["¸ek", 0.5]), [
    "Çiçek",
  ]);
  // Both signs in one piece.
  assert.deepEqual(accented(false, "Mu¨ller and Go¨del"), ["Müller and Gödel"]);
  assert.deepEqual(accented(false, "Rene´ has a cafe´."), ["René has a café."]);
  assert.deepEqual(accented(false, "Plave´ n-Sigray"), ["Plavén-Sigray"]);
  assert.deepEqual(accented(true, "Fran¸cois, Franc¸ois"), [
    "Fran¸cois, François",
  ]);
});

test("the place of a joined piece is that of all its parts", () => {
  const [first, sign, rest] = line("Rapha", "¨", ["el ", 0.5]),
    [one, ...more] = FontSigns.accented(
      [first, sign, { ...rest, hasEOL: true }],
      true,
    );
  assert.equal(more.length, 0);
  assert.equal(one.transform[4], first.transform[4]);
  assert.equal(one.transform[4] + one.width, rest.transform[4] + rest.width);
  assert.equal(one.hasEOL, true);
  assert.equal(first.str, "Rapha", "the pieces of PDF.js stay as they are");
});

test("other uses of these signs stay as they are", () => {
  for (const tex of [true, false])
    for (const piece of [
      "I don´t know, and the participants´ age",
      "`I'm here´, they said",
      "http://www.math.harvard.edu/˜eriehl",
      "x ˆ y and 5 ˆ 2",
      "a ˜ b",
      "ordinary words",
    ])
      assert.deepEqual(accented(tex, piece), [piece]);
  // A hat over a letter of a formula: they have different fonts.
  assert.deepEqual(accented(true, ["ˆ", 0, "s"], ["y", 0.5, "i"]), ["ˆ", "y"]);
  // Not over each other: the accent stands alone.
  assert.deepEqual(accented(true, "S´", "emiologie"), ["S´", "emiologie"]);
  // A line above or below.
  const [a, b] = line("Ga", ["¨chter", 0.5]);
  b.transform[5] = 88;
  assert.deepEqual(FontSigns.accented([a, b], false), [a, b]);
  // The same list comes back when nothing has changed.
  const items = [...line("Plain ", "words"), { type: "beginMarkedContent" }];
  assert.equal(FontSigns.accented(items, true), items);
});
