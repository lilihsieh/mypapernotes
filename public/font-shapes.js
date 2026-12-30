// What a font draws for a sign. Some PDFs of publishers say "5", "b" or "–" where
// "=", "<" or "±" is printed, and only the drawing in the font tells the truth.
// This reads the drawing and knows signs that are made of plain lines, waves,
// dots and rings.
const FontShapes = (() => {
  // PDF.js hands a font to the browser as an OpenType file. The outlines of the
  // fonts in question are in the compact format of PostScript. This gives the
  // lines around a sign, each as a list of points.
  function outlines(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      u8 = (at) => view.getUint8(at),
      u16 = (at) => view.getUint16(at),
      i16 = (at) => view.getInt16(at),
      u32 = (at) => view.getUint32(at),
      tables = new Map();
    for (let n = 0; n < u16(4); n++) {
      const at = 12 + n * 16,
        name = String.fromCharCode(...[0, 1, 2, 3].map((k) => u8(at + k)));
      tables.set(name, u32(at + 8));
    }
    const maps = tables.get("cmap"),
      base = tables.get("CFF ");
    if (maps === undefined || base === undefined) return null;
    // Most fonts have a thousand units, and here all of them do.
    const unit = 1000 / (u16(tables.get("head") + 18) || 1000);

    // Which drawing belongs to a character.
    const map = maps + u32(maps + 8),
      parts = u16(map) === 4 ? u16(map + 6) / 2 : 0;
    function placeOf(code) {
      for (let n = 0; n < parts; n++) {
        const end = map + 14 + n * 2,
          start = end + parts * 2 + 2,
          delta = start + parts * 2,
          range = delta + parts * 2;
        if (code > u16(end)) continue;
        if (code < u16(start)) return 0;
        const place = u16(range)
          ? u16(range + u16(range) + (code - u16(start)) * 2)
          : code;
        return place && (place + u16(delta)) & 0xffff;
      }
      return 0;
    }

    // The two building blocks of the format: a list of pieces, and a list of
    // names with numbers.
    function pieces(at) {
      const count = u16(at),
        size = count && u8(at + 2),
        data = at + 2 + (count + 1) * size,
        offset = (n) => {
          let value = 0;
          for (let k = 0; k < size; k++)
            value = value * 256 + u8(at + 3 + n * size + k);
          return data + value;
        };
      return {
        list: Array.from({ length: count }, (_, n) => [
          offset(n),
          offset(n + 1),
        ]),
        end: count ? offset(count) : at + 2,
      };
    }
    // A number of one or two bytes, and the place behind it.
    const number = (byte, at) =>
      byte < 247
        ? [byte - 139, at]
        : byte < 251
          ? [(byte - 247) * 256 + u8(at) + 108, at + 1]
          : [-(byte - 251) * 256 - u8(at) - 108, at + 1];
    function entries([from, to]) {
      const all = new Map();
      let values = [];
      for (let at = from; at < to;) {
        const byte = u8(at++);
        if (byte < 22) {
          all.set(byte === 12 ? 1200 + u8(at++) : byte, values);
          values = [];
        } else if (byte === 28) {
          values.push(i16(at));
          at += 2;
        } else if (byte === 29) {
          values.push(view.getInt32(at));
          at += 4;
        } else if (byte === 30) {
          // A broken number, which nothing here needs.
          while ((u8(at) & 15) !== 15) at++;
          at++;
          values.push(NaN);
        } else {
          const [value, next] = number(byte, at);
          values.push(value);
          at = next;
        }
      }
      return all;
    }
    const named = pieces(base + u8(base + 2)),
      tops = pieces(named.end),
      shared = pieces(pieces(tops.end).end).list,
      top = entries(tops.list[0]),
      drawings = pieces(base + top.get(17)[0]).list,
      [size, at] = top.get(18) || [0, 0],
      inner = size && entries([base + at, base + at + size]).get(19),
      own = inner ? pieces(base + at + inner[0]).list : [];

    // Follows the pen.
    function draw(place) {
      const lines = [];
      let x = 0,
        y = 0,
        stack = [],
        hints = 0,
        steps = 0;
      const to = (dx, dy) => {
          x += dx;
          y += dy;
          lines.at(-1)?.push([x, y]);
        },
        move = (dx, dy) => {
          lines.push([]);
          to(dx, dy);
        },
        curve = (a, b, c, d, e, f) => {
          const [x0, y0] = [x, y],
            [x1, y1] = [x0 + a, y0 + b],
            [x2, y2] = [x1 + c, y1 + d],
            [x3, y3] = [x2 + e, y2 + f];
          for (let n = 1; n <= 6; n++) {
            const t = n / 6,
              on = (p, q, r, s) =>
                (1 - t) ** 3 * p +
                3 * (1 - t) ** 2 * t * q +
                3 * (1 - t) * t ** 2 * r +
                t ** 3 * s;
            lines.at(-1)?.push([on(x0, x1, x2, x3), on(y0, y1, y2, y3)]);
          }
          x = x3;
          y = y3;
        },
        curves = (from = 0, end = stack.length) => {
          for (; from + 6 <= end; from += 6)
            curve(...stack.slice(from, from + 6));
          return from;
        },
        straight = (from = 0, end = stack.length) => {
          for (; from + 2 <= end; from += 2) to(stack[from], stack[from + 1]);
          return from;
        };
      // Curves that begin or end level or upright leave out the zeros.
      const level = (upright) => {
          const odd = stack.length % 4;
          let first = odd ? stack[0] : 0;
          for (let n = odd ? 1 : 0; n + 4 <= stack.length; n += 4) {
            const [a, b, c, d] = stack.slice(n, n + 4);
            if (upright) curve(first, a, b, c, 0, d);
            else curve(a, first, b, c, d, 0);
            first = 0;
          }
        },
        turning = (upright) => {
          for (let n = 0; n + 4 <= stack.length; n += 4, upright = !upright) {
            const [a, b, c, d] = stack.slice(n, n + 4),
              last = stack.length - n === 5 ? stack[n + 4] : 0;
            if (upright) curve(0, a, b, c, d, last);
            else curve(a, 0, b, c, last, d);
          }
        },
        bends = {
          34: ([a, b, c, d, e, f, g]) => {
            curve(a, 0, b, c, d, 0);
            curve(e, 0, f, -c, g, 0);
          },
          35: () => curves(0, 12),
          36: ([a, b, c, d, e, f, g, h, i]) => {
            curve(a, b, c, d, e, 0);
            curve(f, 0, g, h, i, -(b + d + h));
          },
          37: ([a, b, c, d, e, f, g, h, i, j, k]) => {
            const dx = a + c + e + g + i,
              dy = b + d + f + h + j;
            curve(a, b, c, d, e, f);
            if (Math.abs(dx) > Math.abs(dy)) curve(g, h, i, j, k, -dy);
            else curve(g, h, i, j, -dx, k);
          },
        };
      // Returns whether the drawing is finished.
      function run([from, end], depth) {
        for (let at = from; at < end;) {
          if (++steps > 20000) throw Error("This drawing has no end.");
          const byte = u8(at++);
          if (byte === 28) {
            stack.push(i16(at));
            at += 2;
            continue;
          }
          if (byte === 255) {
            stack.push(view.getInt32(at) / 65536);
            at += 4;
            continue;
          }
          if (byte > 31) {
            const [value, next] = number(byte, at);
            stack.push(value);
            at = next;
            continue;
          }
          if (byte === 14) return true;
          if (byte === 11) return false;
          if (byte === 10 || byte === 29) {
            const list = byte === 10 ? own : shared,
              few =
                list.length < 1240 ? 107 : list.length < 33900 ? 1131 : 32768,
              piece = list[stack.pop() + few];
            if (piece && depth < 10 && run(piece, depth + 1)) return true;
            continue;
          }
          if ([1, 3, 18, 19, 20, 23].includes(byte)) {
            hints += stack.length >> 1;
            if (byte === 19 || byte === 20) at += (hints + 7) >> 3;
          } else if (byte === 21) move(...stack.slice(-2));
          else if (byte === 22) move(stack.at(-1), 0);
          else if (byte === 4) move(0, stack.at(-1));
          else if (byte === 5) straight();
          else if (byte === 6 || byte === 7)
            stack.forEach((value, n) =>
              n % 2 === byte - 6 ? to(value, 0) : to(0, value),
            );
          else if (byte === 8) curves();
          else if (byte === 24) straight(curves(0, stack.length - 2));
          else if (byte === 25) curves(straight(0, stack.length - 6));
          else if (byte === 26 || byte === 27) level(byte === 26);
          else if (byte === 30 || byte === 31) turning(byte === 30);
          else if (byte === 12) bends[u8(at++)]?.(stack);
          stack = [];
        }
        return false;
      }
      if (drawings[place]) run(drawings[place], 0);
      return lines
        .filter((line) => line.length > 2)
        .map((line) => line.map((point) => point.map((v) => v * unit)));
    }
    return (char) => draw(placeOf(char.codePointAt(0)));
  }

  // The picture of a sign in its box: rows of "#" and ".", and the place and size
  // of the box. The unit is a thousandth of the size of the type.
  const many = 24,
    middle = (many - 1) / 2;
  function picture(lines) {
    const xs = lines.flat().map(([x]) => x),
      ys = lines.flat().map(([, y]) => y),
      left = Math.min(...xs),
      low = Math.min(...ys),
      wide = Math.max(...xs) - left,
      high = Math.max(...ys) - low,
      rows = Array.from({ length: many }, (_, n) => {
        const y = low + (1 - (n + 0.5) / many) * high,
          cuts = lines.flatMap((line) =>
            line.flatMap(([x1, y1], k) => {
              const [x2, y2] = line[(k + 1) % line.length];
              return y1 <= y === y2 <= y
                ? []
                : [[x1 + ((y - y1) / (y2 - y1)) * (x2 - x1), y2 > y1 ? 1 : -1]];
            }),
          );
        return Array.from({ length: many }, (_, k) => {
          const x = left + ((k + 0.5) / many) * wide;
          return cuts.reduce((sum, [at, way]) => sum + (at < x ? way : 0), 0)
            ? "#"
            : ".";
        }).join("");
      });
    return { rows, left, low, wide, high, shape: wide / high };
  }
  const first = (row) => row.indexOf("#"),
    last = (row) => row.lastIndexOf("#"),
    black = (row) => row.replaceAll(".", "").length / row.length,
    // In one piece.
    solid = (row) => /^\.*#+\.*$/.test(row),
    between = (value, from, to) => value > from && value < to;

  // "+": a stem and a bar that meet in the middle.
  function plus(rows) {
    const bar = [...rows.keys()].filter((n) => black(rows[n]) > 0.8),
      [from, to] = [bar[0], bar.at(-1)];
    return (
      rows.length > 8 &&
      bar.length > 0 &&
      bar.length <= rows.length * 0.3 &&
      to - from === bar.length - 1 &&
      Math.abs((from + to) / 2 / (rows.length - 1) - 0.5) < 0.08 &&
      rows.every(
        (row, n) =>
          (n >= from - 1 && n <= to + 1) ||
          (solid(row) &&
            last(row) - first(row) < many * 0.3 &&
            Math.abs((first(row) + last(row)) / 2 - middle) < 1.6),
      )
    );
  }
  // "×": two lines from corner to corner.
  const times = (rows) =>
    rows.every((row, n) => {
      const off = Math.abs(n - middle) / middle,
        gaps = row.slice(first(row), last(row) + 1).match(/\.+/g) || [];
      return (
        row.includes("#") &&
        Math.abs(first(row) - (many - 1 - last(row))) <= 2 &&
        Math.abs(first(row) - ((1 - off) * many) / 2) <= many * 0.17 &&
        (off < 0.25 ||
          (off > 0.45
            ? gaps.length === 1 && gaps[0].length > many * (off - 0.4)
            : gaps.length < 2))
      );
    });
  // "<" or ">": two lines that meet in the middle of one side.
  function corner(rows) {
    if (rows.length < 12 || !rows.every(solid)) return "";
    const half = (rows.length - 1) / 2,
      opens = (near, far) =>
        rows.every((row, n) => {
          const off = Math.abs(n - half) / half;
          return (
            Math.abs(near(row) - off * many * 0.84) < many * 0.16 &&
            far(row) - near(row) < many * 0.5 &&
            (off < 0.8 || far(row) > many * 0.72) &&
            (off > 0.25 || far(row) < many * 0.62)
          );
        });
    return opens(first, last)
      ? "<"
      : opens(
            (row) => many - 1 - last(row),
            (row) => many - 1 - first(row),
          )
        ? ">"
        : "";
  }
  // "∼": up, down and up again.
  function wave(rows) {
    const heights = Array.from({ length: many }, (_, k) => {
      const column = rows.map((row) => row[k]).join("");
      return solid(column) ? (first(column) + last(column)) / 2 / many : NaN;
    });
    const top = Math.min(...heights.slice(3, 9)),
      bottom = Math.max(...heights.slice(15, 21));
    return (
      bottom - top > 0.3 &&
      heights[0] > top + 0.2 &&
      heights.at(-1) < bottom - 0.2 &&
      heights
        .slice(8, 16)
        .every((height, n, all) => !n || height > all[n - 1] - 0.04)
    );
  }
  const round = ({ rows, shape }) =>
    between(shape, 0.88, 1.14) &&
    rows.every((row, n) => {
      const off = (n - middle) / (many / 2),
        half = (Math.sqrt(1 - off * off) * many) / 2;
      return (
        solid(row) &&
        Math.abs((last(row) - first(row) + 1) / 2 - half) < 1.7 &&
        Math.abs((first(row) + last(row)) / 2 - middle) < 1.3
      );
    });

  function look(lines) {
    if (!lines.length) return "";
    const whole = picture(lines),
      { rows, low, wide, high, shape } = whole,
      parts = lines.map((line) => picture([line]));
    if (!wide || !high) return "";
    // The rows from top to bottom: "#" all black, "." empty, "o" others.
    const bands = [];
    for (const row of rows) {
      const part = black(row),
        kind = part > 0.8 ? "#" : part ? "o" : ".";
      if (bands.at(-1)?.kind === kind) bands.at(-1).count++;
      else bands.push({ kind, count: 1 });
    }
    const plan = bands.map(({ kind }) => kind).join("");
    if (plan === "#")
      return shape > 3 && between(wide, 350, 1050) && between(low, 120, 420)
        ? "−"
        : "";
    if (plan === "#.#")
      return between(shape, 1.1, 4) &&
        wide > 350 &&
        Math.abs(bands[0].count - bands[2].count) < 2 &&
        bands[1].count > bands[0].count * 0.9
        ? "="
        : "";
    // Dots and rings.
    if (parts.length === 1 && round(whole))
      return wide > 280 ? "•" : wide > 80 && between(low, 120, 400) ? "·" : "";
    if (parts.length === 2 && parts.every(round)) {
      const [ring, hole] = parts.sort((a, b) => b.wide - a.wide),
        apart = (side, size) =>
          Math.abs(ring[side] + ring[size] / 2 - hole[side] - hole[size] / 2);
      return between(wide, 150, 460) &&
        low > 280 &&
        hole.wide > ring.wide * 0.55 &&
        Math.max(apart("left", "wide"), apart("low", "high")) < wide * 0.06
        ? "°"
        : "";
    }
    if (wide < 250) return "";
    if (between(shape, 0.85, 1.18)) {
      if (wide > 300 && plus(rows)) return "+";
      if (times(rows)) return "×";
    }
    // What stands above a line, and the empty space between them.
    const foot = /[.o]#$/.test(plan) ? bands.at(-1).count : 0,
      above = many - foot - (/\.#$/.test(plan) ? bands.at(-2).count : 0),
      lined = foot > 0 && foot < 5;
    if (between(shape, 0.68, 1.12) && lined && plus(rows.slice(0, above)))
      return "±";
    if (between(shape, 0.6, 1.45) && wide > 300) {
      const plain = corner(rows);
      if (plain && shape > 0.7) return plain;
      let sign =
        lined && above < many - foot ? corner(rows.slice(0, above)) : "";
      if (!sign && parts.length === 2) {
        // The line below can be slanted as well.
        const [up, line] = parts.sort(
          (a, b) => b.low + b.high / 2 - a.low - a.high / 2,
        );
        if (
          line.low < up.low &&
          line.low + line.high < up.low + up.high * 0.75 &&
          line.wide > up.wide * 0.8 &&
          !wave(line.rows) &&
          black(line.rows.join("")) < 0.62 &&
          between(up.shape, 0.7, 1.6)
        )
          sign = corner(up.rows);
      }
      if (sign) return sign === "<" ? "≤" : "≥";
    }
    if (between(shape, 2, 6) && parts.length === 1 && wave(rows)) return "∼";
    if (between(shape, 1, 2.6) && parts.length === 2) {
      const [up, down] = parts.sort((a, b) => b.low - a.low);
      if (
        parts.every((part) => part.shape > 2 && part.wide > wide * 0.9) &&
        parts.every((part) => wave(part.rows)) &&
        up.low > down.low + down.high / 2
      )
        return "≈";
    }
    return "";
  }

  // Only the signs of a keyboard, and those without a meaning, are mistaken for
  // others. And some of them look the same. There the PDF is right.
  const typed = /^[\0-\u00ff–—‘’“”•…€™\ue000-\uf8ff\ufffd]$/,
    alike = {
      "−": "-_¯–—",
      "×": "xX",
      "<": "‹",
      ">": "›",
      "∼": "~",
      "·": ".•",
      "•": ".·",
      "°": "oO0º",
    };
  const known = new WeakMap();
  // The sign that is printed, if the PDF gives another one, or null.
  function of(font, { fontChar, unicode }) {
    if (!font.data || !fontChar) return null;
    if (!known.has(font)) known.set(font, { drawn: null, signs: new Map() });
    const entry = known.get(font);
    if (!entry.signs.has(fontChar)) {
      let sign = "";
      try {
        entry.drawn ||= outlines(font.data);
        sign = entry.drawn ? look(entry.drawn(fontChar)) : "";
      } catch {
        // A drawing that this can't follow tells nothing.
      }
      entry.signs.set(fontChar, sign);
    }
    const sign = entry.signs.get(fontChar);
    return sign &&
      typed.test(unicode) &&
      sign !== unicode &&
      !alike[sign]?.includes(unicode)
      ? sign
      : null;
  }
  // Whether a font draws a sign that the PDF gives another name.
  function misleading(font) {
    if (!known.has(font)) of(font, { fontChar: " ", unicode: " " });
    const entry = known.get(font);
    if (!entry) return false;
    entry.misleading ??= Object.entries(font.toFontChar || {}).some(
      ([code, char]) =>
        of(font, {
          fontChar: String.fromCodePoint(char),
          unicode: font.toUnicode?._map?.[code] ?? String.fromCharCode(code),
        }) !== null,
    );
    return entry.misleading;
  }
  return { of, misleading };
})();
