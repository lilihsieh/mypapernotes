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
      if (root.textContent !== text.slice(from, to)) return [];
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
        if (
          previous &&
          previous.i === i &&
          previous.layer === layer &&
          previous.block === block &&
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
  function links(paper, i, layer, includeMuted = false, block = undefined) {
    const out = [];
    for (const [rows, type] of [
      [paper.marks, "m"],
      [paper.notes, "n"],
      [paper.formats || [], "f"],
    ]) {
      rows.forEach((row, index) => {
        if (row.muted && !includeMuted) return;
        for (const r of row.ranges || []) {
          if (
            r.i === i &&
            r.layer === layer &&
            r.block === block &&
            valid(paper, r)
          )
            out.push({ ...r, code: type + index, row, note: type === "n" });
        }
      });
    }
    return out;
  }
  // Split at every boundary. Even partially overlapping notes retain their own anchors.
  function paint(text, items, escape) {
    return (s, e) => {
      if (s >= e) return "";
      const relevant = items.filter((r) => r.s < e && r.e > s);
      if (!relevant.length) return escape(text.slice(s, e));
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
          part = escape(text.slice(a, b));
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
    apply,
    erase,
    styled,
    toggleFormat,
    links,
    paint,
  };
})();
