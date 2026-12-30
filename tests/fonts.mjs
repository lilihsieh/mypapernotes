// A small font as PDF.js hands it to the browser: an OpenType file with outlines
// in the compact format of PostScript. Every sign is a list of closed lines, each
// a list of points, or the bytes of a drawing.
const u8 = (...all) => all.map((v) => v & 255),
  u16 = (v) => u8(v >> 8, v),
  u32 = (v) => u8(v >> 24, v >> 16, v >> 8, v),
  tag = (name) => [...name].map((c) => c.charCodeAt(0));

export const number = (v) =>
  Math.abs(v) < 108
    ? [v + 139]
    : v > 0 && v < 1132
      ? [((v - 108) >> 8) + 247, (v - 108) & 255]
      : v < 0 && v > -1132
        ? [((-v - 108) >> 8) + 251, (-v - 108) & 255]
        : [28, ...u16(v)];

const pieces = (all) => {
  if (!all.length) return u16(0);
  let at = 1;
  const places = [at, ...all.map((piece) => (at += piece.length))];
  return [...u16(all.length), 2, ...places.flatMap(u16), ...all.flat()];
};

export const drawing = (lines) => {
  let [x, y] = [0, 0];
  const step = ([a, b]) => {
    const both = [...number(Math.round(a) - x), ...number(Math.round(b) - y)];
    [x, y] = [Math.round(a), Math.round(b)];
    return both;
  };
  return [
    ...lines.flatMap(([first, ...rest]) => [
      ...step(first),
      21,
      ...rest.flatMap((point) => [...step(point), 5]),
    ]),
    14,
  ];
};

// Other drawings can use the "parts".
export function fontOf(signs, parts = [], unit = 1000) {
  const names = Object.keys(signs).sort(),
    drawings = pieces([
      [14],
      ...names.map((name) =>
        typeof signs[name][0] === "number" ? signs[name] : drawing(signs[name]),
      ),
    ]),
    inner = parts.length ? [...number(2), 19] : [],
    front = [1, 0, 4, 2, ...pieces([tag("Signs")])],
    top = (charstrings, own) => [
      ...[29, ...u32(charstrings), 17],
      ...(inner.length ? [...number(2), 29, ...u32(own), 18] : []),
    ],
    behind = [...pieces([]), ...pieces([])],
    size = front.length + pieces([top(0, 0)]).length + behind.length,
    cff = [
      ...front,
      ...pieces([top(size, size + drawings.length)]),
      ...behind,
      ...drawings,
      ...(inner.length ? [...inner, ...pieces(parts)] : []),
    ],
    codes = [...names.map((name) => name.charCodeAt(0)), 0xffff],
    count = codes.length,
    list = [
      ...[4, 16 + count * 8, 0, count * 2, 0, 0, 0].flatMap(u16),
      ...codes.flatMap(u16),
      ...u16(0),
      ...codes.flatMap(u16),
      ...codes.flatMap((code, n) => u16(n < count - 1 ? n + 1 - code : 1)),
      ...codes.flatMap(() => u16(0)),
    ],
    head = [...Array(18).fill(0), ...u16(unit), ...Array(34).fill(0)],
    cmap = [...[0, 1, 3, 1].flatMap(u16), ...u32(12), ...list],
    tables = [
      ["CFF ", cff],
      ["cmap", cmap],
      ["head", head],
    ];
  let at = 12 + tables.length * 16;
  const heads = tables.flatMap(([name, data]) => {
    const row = [...tag(name), ...u32(0), ...u32(at), ...u32(data.length)];
    at += data.length;
    return row;
  });
  return Uint8Array.from([
    ...tag("OTTO"),
    ...[tables.length, 0, 0, 0].flatMap(u16),
    ...heads,
    ...tables.flatMap(([, data]) => data),
  ]);
}

export const box = (x, y, end, top) => [
  [x, y],
  [end, y],
  [end, top],
  [x, top],
];
export const circle = (x, y, r, way = 1) =>
  Array.from({ length: 40 }, (_, n) => {
    const turn = (way * n * Math.PI) / 20;
    return [x + r * Math.cos(turn), y + r * Math.sin(turn)];
  });
const wave = (y) => {
    const line = Array.from({ length: 41 }, (_, n) => [
      50 + n * 17,
      y + 65 * Math.sin((n * Math.PI) / 20),
    ]);
    return [...line, ...line.map(([a, b]) => [a, b - 45]).reverse()];
  },
  cross = (up = 0) =>
    [
      ...[
        [50, 230],
        [370, 230],
        [370, -90],
        [410, -90],
        [410, 230],
        [730, 230],
      ],
      ...[
        [730, 270],
        [410, 270],
        [410, 590],
        [370, 590],
        [370, 270],
        [50, 270],
      ],
    ].map(([x, y]) => [x, y + up]),
  less = (up = 0) =>
    [
      [694, -40],
      [83, 238],
      [83, 262],
      [694, 540],
      [694, 495],
      [170, 250],
      [694, 5],
    ].map(([x, y]) => [x, y + up]),
  mirrored = (line) => line.map(([x, y]) => [777 - x, y]);

export const drawn = {
  "−": [box(50, 230, 730, 270)],
  "=": [box(50, 133, 730, 173), box(50, 327, 730, 367)],
  "+": [cross()],
  "±": [cross(80), box(50, -90, 730, -50)],
  "×": [
    [
      [147, 0],
      [389, 222],
      [631, 0],
      [661, 30],
      [419, 250],
      [661, 470],
      [631, 500],
      [389, 278],
      [147, 500],
      [117, 470],
      [359, 250],
      [117, 30],
    ],
  ],
  "<": [less()],
  ">": [mirrored(less())],
  "≤": [less(120), box(83, -138, 694, -98)],
  "≥": [mirrored(less(120)), box(83, -138, 694, -98)],
  "∼": [wave(270)],
  "≈": [wave(360), wave(170)],
  "•": [circle(250, 250, 200)],
  "·": [circle(139, 250, 53)],
  "°": [circle(200, 540, 160), circle(200, 540, 120, -1)],
};
// "5", "b" and a hyphen, as they are printed.
export const letters = {
  5: [
    [
      [90, 60],
      [180, 0],
      [330, 10],
      [420, 120],
      [410, 290],
      [300, 380],
      [170, 370],
      [180, 580],
      [400, 580],
      [410, 660],
      [110, 660],
      [100, 300],
      [250, 310],
      [330, 230],
      [320, 110],
      [230, 60],
      [110, 130],
    ],
  ],
  b: [
    [
      [60, 0],
      [60, 700],
      [140, 700],
      [140, 400],
      [260, 440],
      [420, 380],
      [470, 220],
      [410, 50],
      [260, -10],
      [140, 40],
      [130, 0],
    ],
  ],
  "-": [box(11, 187, 276, 245)],
};
