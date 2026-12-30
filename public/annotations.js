// All offsets are half-open UTF-16 ranges into doc.parts[page][layer].
// The DOM may reflow or contain nested marks. It never supplies line numbers.
const Annotations = (() => {
  const colors = {
    gold: T("黃色"),
    mint: T("綠色"),
    sky: T("藍色"),
    rose: T("粉紅色"),
    lilac: T("紫色"),
  };
  const color = (c) => (Object.hasOwn(colors, c) ? c : "gold");
  const textOf = (paper, r) =>
    r.block && r.layer === 2
      ? paper.paragraphTranslations?.[r.block]?.text || ""
      : paper.parts[r.i]?.[r.layer] || "";
  const quote = (ranges) => ranges.map((r) => r.t).join("\n");
  function valid(paper, r) {
    return (
      r &&
      Number.isInteger(r.i) &&
      [1, 2].includes(r.layer) &&
      Number.isInteger(r.s) &&
      Number.isInteger(r.e) &&
      r.s >= 0 &&
      r.e > r.s &&
      r.e <= textOf(paper, r).length &&
      textOf(paper, r).slice(r.s, r.e) === r.t
    );
  }
  function span(i, layer, str, from, to) {
    const part = str.slice(from, to);
    const s = from + part.length - part.trimStart().length,
      e = from + part.trimEnd().length;
    return s < e ? { i, layer, s, e, t: str.slice(s, e) } : null;
  }
  function capture(paper, article, range) {
    if (
      !range ||
      range.collapsed ||
      !article.contains(range.commonAncestorContainer)
    )
      return [];
    const spans = [];
    for (const root of article.querySelectorAll("[data-text]")) {
      if (!range.intersectsNode(root)) continue;
      const i = +root.closest("[data-p]").dataset.p,
        layer = +root.dataset.text;
      const block = root.dataset.block;
      const text = textOf(paper, { i, layer, block });
      const from = Number(root.dataset.start || 0),
        to = Number(root.dataset.end ?? text.length);
      // Reflow splits a page into many small DOM roots. Measure against the
      // original slice, so repeated words never drift to a different paragraph.
      if (root.textContent !== text.slice(from, to).replaceAll("\0", "\u2060"))
        return [];
      function offset(node, pos, fallback) {
        if (!root.contains(node)) return fallback;
        const prefix = root.ownerDocument.createRange();
        prefix.selectNodeContents(root);
        prefix.setEnd(node, pos);
        return from + prefix.toString().length;
      }
      const r = span(
        i,
        layer,
        text,
        offset(range.startContainer, range.startOffset, from),
        offset(range.endContainer, range.endOffset, to),
      );
      if (r) {
        if (block) r.block = block;
        const previous = spans.at(-1);
        // Publication details stand at the end of the article, but earlier in
        // the text of their page. Only what follows can be joined.
        if (
          previous &&
          previous.i === i &&
          previous.layer === layer &&
          previous.block === block &&
          previous.e <= r.s &&
          /^\s*$/.test(text.slice(previous.e, r.s))
        ) {
          previous.e = r.e;
          previous.t = text.slice(previous.s, r.e);
        } else spans.push(r);
      }
    }
    return spans;
  }
  const same = (a, b) =>
    !!a?.length &&
    a.length === b?.length &&
    a.every(
      (r, k) =>
        r.i === b[k].i &&
        r.layer === b[k].layer &&
        r.block === b[k].block &&
        r.s === b[k].s &&
        r.e === b[k].e &&
        r.t === b[k].t,
    );
  const overlaps = (a, b) =>
    a.i === b.i &&
    a.layer === b.layer &&
    a.block === b.block &&
    a.s < b.e &&
    b.s < a.e;
  function occurrences(paper, i, q, limit = 200) {
    if (!q?.trim()) return [];
    const matches = [];
    for (const layer of [1, 2]) {
      const t = paper.parts[i]?.[layer] || "";
      for (let j = t.indexOf(q); j !== -1; j = t.indexOf(q, j + 1)) {
        matches.push({ i, layer, s: j, e: j + q.length, t: q });
        if (matches.length >= limit) return matches;
      }
    }
    return matches;
  }
  function migrate(paper) {
    let changed = false,
      ambiguous = 0;
    for (const [rows, note] of [
      [paper.marks, false],
      [paper.notes, true],
    ]) {
      for (const item of rows) {
        const q = note ? item.quote : item.t;
        if (!q || item.ranges) continue;
        const candidates = occurrences(paper, item.i, q, 2);
        // The old schema only saved the quote. Do not silently anchor a repeated word.
        item.ranges = candidates.length === 1 ? candidates : [];
        if (candidates.length > 1) ambiguous++;
        item.color = color(item.color);
        changed = true;
      }
    }
    return { changed, ambiguous };
  }
  // A page lacked some of its signs before. All of the old ones are still there
  // and in the same order, so each has a first and a last place where it can be.
  // Spaces, hyphens and the private signs of a font do not count.
  const counts = (c) => !/[\s\p{Cc}\p{Cf}\p{Co}-]/u.test(c);
  function filled(before, now) {
    const first = [],
      last = [];
    for (let k = 0, j = 0; k < before.length; k++) {
      if (!counts(before[k])) continue;
      j = now.indexOf(before[k], j);
      if (j < 0) return replaced(before, now);
      first[k] = j++;
    }
    for (let k = before.length - 1, j = now.length; k >= 0; k--)
      if (first[k] !== undefined)
        last[k] = j = now.lastIndexOf(before[k], j - 1);
    let odd = null;
    const from = (places) => places[0],
      to = (places) => places.at(-1);
    // The shortest part of the page that has all these signs of the old one.
    const shortest = (signs) => {
      const end = last[to(signs)];
      let best = null;
      for (
        let a = first[from(signs)];
        a >= 0 && a <= last[from(signs)];
        a = now.indexOf(before[from(signs)], a + 1)
      ) {
        const places = [a];
        for (const k of signs.slice(1)) {
          const z = now.indexOf(before[k], to(places) + 1);
          if (z < 0 || z > end) return best;
          places.push(z);
        }
        if (!best || to(places) - a < to(best) - from(best)) best = places;
      }
      return best;
    };
    return ({ s, e }) => {
      let signs = [];
      for (let k = s; k < e; k++) if (first[k] !== undefined) signs.push(k);
      if (!signs.length) return (odd ||= replaced(before, now))({ s, e });
      for (;;) {
        const places = shortest(signs);
        if (!places) return null;
        if (to(places) - from(places) < signs.length * 12 + 40)
          return { s: from(places), e: to(places) + 1 };
        // So much was missing between two of them that they do not belong
        // together. The larger part keeps the mark.
        let gap = 1;
        for (let k = 2; k < places.length; k++)
          if (places[k] - places[k - 1] > places[gap] - places[gap - 1])
            gap = k;
        signs = gap * 2 < signs.length ? signs.slice(gap) : signs.slice(0, gap);
      }
    };
  }
  // Some signs of a page were wrong before, such as "¼" for "=" or "e´" for "é".
  // All the others are there in the same order, and tell where the rest belongs:
  // the shortest way from one text to the other (E. Myers, 1986).
  function replaced(before, now) {
    const own = (t) => t.split("").flatMap((c, k) => (counts(c) ? [k] : [])),
      a = own(before),
      b = own(now),
      most = Math.min(a.length + b.length, 1500),
      ways = [],
      far = new Int32Array(2 * most + 3),
      down = (row, k, d, zero) =>
        k === -d || (k !== d && row[zero + k - 1] < row[zero + k + 1]);
    let d = 0,
      found = false;
    for (; d <= most; d++) {
      ways.push(far.slice(most - d, most + d + 3));
      for (let k = -d; k <= d && !found; k += 2) {
        let x = down(far, k, d, most + 1)
          ? far[most + k + 2]
          : far[most + k] + 1;
        while (x < a.length && before[a[x]] === now[b[x - k]]) x++;
        far[most + 1 + k] = x;
        found = x >= a.length && x - k >= b.length;
      }
      if (found) break;
    }
    if (!found) return () => null;
    const place = [];
    let same = 0;
    for (let x = a.length, y = b.length; d >= 0; d--) {
      const row = ways[d],
        k = x - y,
        last = d && k + (down(row, k, d, d + 1) ? 1 : -1),
        from = d && row[d + 1 + last];
      while (x > from && y > from - last && x > 0 && y > 0) {
        place[a[--x]] = b[--y];
        same++;
      }
      x = from;
      y = from - last;
    }
    // This is the text of another page.
    if (same < a.length / 2) return () => null;
    return ({ s, e }) => {
      const kept = (k) => place[k] !== undefined,
        lost = (from, to) =>
          before
            .slice(from, to)
            .split("")
            .some((c, k) => /\S/.test(c) && !kept(from + k)),
        behind = (k) => {
          while (k >= 0 && !kept(k)) k--;
          return k < 0 ? 0 : place[k] + 1;
        },
        until = (k) => {
          while (k < before.length && !kept(k)) k++;
          return k < before.length ? place[k] : now.length;
        };
      let first = s,
        last = e - 1;
      while (first < e && !kept(first)) first++;
      while (last >= s && !kept(last)) last--;
      // When the signs at its ends have become others, the neighbours tell where
      // they are.
      const none = first > last;
      let start = none || lost(s, first) ? behind(s - 1) : place[first],
        end = none || lost(last + 1, e) ? until(e) : place[last] + 1;
      while (start < end && /\s/.test(now[start])) start++;
      while (start < end && /\s/.test(now[end - 1])) end--;
      return start < end && end - start < (e - s) * 2 + 40
        ? { s: start, e: end }
        : null;
    };
  }
  // The text of a page was replaced. Marks go along with their words when there
  // is only one place for them. The reader can choose the place of the others.
  // "before" is the old text, when the new one only has more signs.
  function follow(paper, i, before) {
    const now = paper.parts[i]?.[1] || "",
      usual = (t) => PaperOutline.usual(t),
      place = before === undefined ? null : filled(usual(before), usual(now));
    const moved = (r) => {
      if (r.i !== i || r.layer !== 1 || valid(paper, r)) return r;
      const places = occurrences(paper, i, r.t).filter((p) => p.layer === 1);
      if (places.length === 1) return { ...r, ...places[0] };
      const at = before?.slice(r.s, r.e) === r.t && place({ s: r.s, e: r.e });
      return at ? { ...r, ...at, t: now.slice(at.s, at.e) } : r;
    };
    for (const rows of [paper.marks, paper.notes, paper.formats || []])
      for (const row of rows)
        if (row.ranges) row.ranges = row.ranges.map(moved);
  }
  function apply(paper, ranges, shade) {
    if (!ranges?.length || !ranges.every((r) => valid(paper, r))) return false;
    let applied = false;
    for (const row of [...paper.marks, ...paper.notes]) {
      if (!same(row.ranges, ranges)) continue;
      row.color = color(shade);
      delete row.muted;
      applied = true;
    }
    if (!applied)
      paper.marks.push({
        i: ranges[0].i,
        t: quote(ranges),
        ranges,
        color: color(shade),
      });
    return true;
  }
  // Erasing the highlight does not erase what was written in the notebook.
  function erase(paper, ranges) {
    paper.marks = paper.marks.filter((m) => !same(m.ranges, ranges));
    for (const note of paper.notes)
      if (same(note.ranges, ranges)) note.muted = true;
  }
  // Formatting is independent of the highlight colour and any notebook entry.
  // A smaller selection can turn a style off inside a larger formatted range.
  function styled(paper, ranges, kind) {
    const parts = (paper.formats || [])
      .filter((f) => f.kind === kind)
      .flatMap((f) => f.ranges)
      .filter((r) => valid(paper, r))
      .sort((a, b) => a.s - b.s);
    return (
      !!ranges?.length &&
      ranges.every((r) => {
        let end = r.s;
        for (const piece of parts) {
          if (overlaps(piece, r) && piece.s <= end)
            end = Math.max(end, piece.e);
        }
        return end >= r.e;
      })
    );
  }
  function toggleFormat(paper, ranges, kind) {
    if (
      !["bold", "underline"].includes(kind) ||
      !ranges?.length ||
      !ranges.every((r) => valid(paper, r))
    )
      return false;
    const remove = styled(paper, ranges, kind);
    const rows = [];
    for (const f of paper.formats || []) {
      if (
        f.kind !== kind ||
        !f.ranges.some((r) => ranges.some((a) => overlaps(a, r)))
      ) {
        rows.push(f);
        continue;
      }
      let rest = f.ranges;
      for (const cut of ranges) {
        rest = rest.flatMap((r) => {
          if (!overlaps(r, cut)) return [r];
          const piece = (s, e) => ({
            ...r,
            s,
            e,
            t: r.t.slice(s - r.s, e - r.s),
          });
          const pieces = [];
          if (r.s < cut.s) pieces.push(piece(r.s, cut.s));
          if (r.e > cut.e) pieces.push(piece(cut.e, r.e));
          return pieces;
        });
      }
      for (const r of rest) rows.push({ kind, ranges: [r] });
    }
    if (!remove) rows.push({ kind, ranges });
    paper.formats = rows;
    return true;
  }
  // Everything that is marked, sorted by page, layer and paragraph. An article
  // has thousands of pieces, and looking through all marks for each of them
  // would take long. The result is only good until something is changed.
  function places(paper, includeMuted = false) {
    const found = new Map(),
      nameOf = (i, layer, block) => [i, layer, block ?? ""].join(" ");
    for (const [rows, type] of [
      [paper.marks, "m"],
      [paper.notes, "n"],
      [paper.formats || [], "f"],
    ]) {
      rows.forEach((row, index) => {
        if (row.muted && !includeMuted) return;
        for (const r of row.ranges || []) {
          if (!valid(paper, r)) continue;
          const name = nameOf(r.i, r.layer, r.block);
          if (!found.has(name)) found.set(name, []);
          found
            .get(name)
            .push({ ...r, code: type + index, row, note: type === "n" });
        }
      });
    }
    return (i, layer, block) => found.get(nameOf(i, layer, block)) || [];
  }
  const links = (paper, i, layer, includeMuted, block) =>
    places(paper, includeMuted)(i, layer, block);
  // Split at every boundary. Even partially overlapping notes retain their own anchors.
  // "dress" can give a part of the text its look, but never other letters.
  function paint(
    text,
    items,
    escape,
    dress = (a, b) => escape(text.slice(a, b)),
  ) {
    return (s, e) => {
      if (s >= e) return "";
      const relevant = items.filter((r) => r.s < e && r.e > s);
      if (!relevant.length) return dress(s, e);
      const boundaries = new Set([s, e]);
      for (const r of relevant) {
        boundaries.add(Math.max(s, r.s));
        boundaries.add(Math.min(e, r.e));
      }
      const edges = [...boundaries].sort((a, b) => a - b);
      let html = "";
      for (let k = 0; k < edges.length - 1; k++) {
        const a = edges[k],
          b = edges[k + 1],
          part = dress(a, b);
        const covering = relevant.filter((r) => r.s <= a && r.e >= b);
        if (!covering.length) {
          html += part;
          continue;
        }
        const note = covering.find((r) => r.note);
        const mark = covering.filter((r) => r.code[0] === "m").at(-1);
        const fill = note || mark;
        const active = fill || covering.at(-1);
        const has = (kind) =>
          covering.some((r) => r.code[0] === "f" && r.row.kind === kind);
        const names = covering.map((r) => r.code).join(" ");
        html +=
          '<mark class="ink ' +
          (fill ? color(fill.row.color ?? mark?.row.color) : "no-fill") +
          (has("bold") ? " ink-bold" : "") +
          (has("underline") ? " ink-underline" : "") +
          (note ? " has-note" : "") +
          '" data-ink="' +
          names +
          '" data-main="' +
          active.code +
          '" title="' +
          (note ? T("查看筆記或修改標記") : T("修改標記或文字格式")) +
          '">' +
          part +
          "</mark>";
      }
      return html;
    };
  }
  return {
    colors,
    color,
    textOf,
    span,
    capture,
    valid,
    quote,
    same,
    overlaps,
    occurrences,
    migrate,
    follow,
    apply,
    erase,
    styled,
    toggleFormat,
    places,
    links,
    paint,
  };
})();
