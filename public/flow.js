// The paper is indexed once in PDF coordinates. Both reading modes and every
// translation share the same paragraph keys, even at a physical page break.
const ReadingFlow = (() => {
  const keyOf = (r) => "b" + r.i + "_" + r.s;
  function continuation(a, b, layout, next) {
    if (!a || !b || a.kind !== "paragraph" || b.kind !== "paragraph")
      return false;
    if (
      next?.indented ||
      /^(?:[●•▪◦‣]|[\[(（]\d+[\])）]|(?:fig(?:ure)?\.?|table|圖|表)\s*\d|keywords?\b|關鍵詞|關鍵字)/iu.test(
        b.text,
      )
    )
      return false;
    if (/[-\u00ad]$/.test(a.text) && /^\p{Ll}/u.test(b.text)) return true;
    if (/[。！？!?：:]["'”’)\]）]*$/u.test(a.text)) return false;
    if (/\.[”’"')\]]*$/u.test(a.text))
      return /\b(?:e\.g|i\.e|et al|fig|dr|mr|ms|prof|vs)\.$/i.test(a.text);
    if (layout?.shortLast && !/[\p{Ll},;，、]$/u.test(a.text)) return false;
    if (/^[\p{Ll}\p{Lo}\d(“『《,，、]/u.test(b.text)) return true;
    return /[,;，、（(]$/.test(a.text) || layout?.fullLast === true;
  }
  function divider(left, right) {
    if (/[-\u00ad]$/.test(left) || /^[,.;!?，。；！？、)]/.test(right))
      return "";
    return /[\p{Script=Han}（《]$/u.test(left) && /^\p{Script=Han}/u.test(right)
      ? ""
      : " ";
  }
  const separator = /^\s*[:：.．。—–−-]/;
  // The words of a place as they are read: without the false spaces of the PDF,
  // and with the hyphens that it leaves out. Everything that is stored counts
  // the letters of the page itself, and "from" gets the place of each letter.
  const looks = new WeakMap();
  function words(paper, { i, s, e }, from = []) {
    const text = paper.parts[i][1],
      layout = paper.layouts?.[i];
    let look = looks.get(layout?.pieces);
    if (!look && layout?.pieces) {
      look = { gone: new Set(layout.glue), hyphens: new Set(layout.hyphens) };
      looks.set(layout.pieces, look);
    }
    let out = "";
    for (let k = s; k < e; k++) {
      if (!look?.gone.has(k)) {
        out += text[k];
        from.push(k);
      }
      if (look?.hyphens.has(k + 1)) {
        out += "-";
        from.push(k);
      }
    }
    return out;
  }
  function build(paper) {
    const pages = [],
      publication = [],
      notes = [],
      blocks = new Map(),
      headings = paper.parts.map(() => []);
    PaperOutline.bodySections(paper.sections || [], paper.layouts).forEach(
      (r, k) => headings[r.i]?.push({ ...r, k }),
    );
    const titleEnd = PaperOutline.frontTitleEnd(paper);
    let tail,
      // The last paragraph inside a box.
      inner = null,
      gap = false,
      // The footnote that can still go on, and whether the last page had places.
      note = null,
      placed = false;
    for (const [i, part] of paper.parts.entries()) {
      const t = part[1],
        layout = paper.layouts?.[i],
        rows = [];
      // These numbers become the names of paragraphs, which buttons refer to.
      const whole = (n, other) => (Number.isInteger(n) ? n : other),
        start = whole(layout?.start, 0),
        end = whole(layout?.end, t.length),
        extras = (layout?.publication || []).filter(
          (r) => Number.isInteger(r.s) && Number.isInteger(r.e),
        );
      const trimmed = (s, e) => {
        const slice = t.slice(s, e);
        return [
          s + slice.length - slice.trimStart().length,
          e - slice.length + slice.trimEnd().length,
        ];
      };
      const said = (r) => words(paper, r);
      for (const part of extras) {
        const [s, e] = trimmed(Math.max(start, part.s), Math.min(end, part.e));
        if (s >= e) continue;
        const key = "info" + i + "_" + s;
        const r = {
          i,
          s,
          e,
          key,
          last: true,
          kind: "publication",
          text: t.slice(s, e),
        };
        publication.push(r);
        blocks.set(key, {
          key,
          i,
          s,
          source: said(r),
          spans: [r],
          publication: true,
        });
      }
      const push = (kind, s, e, extra = {}) => {
        [s, e] = kind === "anchor" ? [s, e] : trimmed(s, e);
        if (s >= e && kind !== "anchor") return;
        const row = { i, kind, s, e, text: t.slice(s, e), ...extra };
        rows.push(row);
        return row;
      };
      // A paragraph, title or note that can be translated and read aloud.
      const own = (r, block = null, join = "") => {
        if (block) {
          r.join = join;
          block.source += join + said(r);
          block.spans.at(-1).last = false;
        } else {
          block = { key: keyOf(r), i: r.i, s: r.s, source: said(r), spans: [] };
          blocks.set(block.key, block);
        }
        r.last = true;
        r.key = block.key;
        block.spans.push(r);
        return r;
      };
      if (layout?.pieces) {
        const queue = [...headings[i]];
        for (const p of layout.pieces) {
          if (![p.s, p.e].every(Number.isInteger)) continue;
          const more = {
            ...(Number.isInteger(p.f) && { f: p.f }),
            ...((p.k === "caption" || p.k === "label") &&
              layout.figures?.[p.f]?.goes && { onward: true }),
            ...(Number.isInteger(p.b) && { box: p.b }),
            ...(p.group && { group: true }),
          };
          if (p.k === "heading") {
            const h = queue.find((h) => h.s >= p.s && h.s < p.e);
            push("heading", p.s, p.e, {
              ...more,
              ...(h && { k: h.k, depth: h.depth }),
            });
            if (more.box === undefined) tail = null;
            else inner = null;
          } else if (more.box !== undefined) {
            const r = push("paragraph", p.s, p.e, {
              ...more,
              ...(p.item && { item: true }),
            });
            if (!r) continue;
            const before = p.goes && inner?.i === i && inner.box === r.box;
            own(
              r,
              before ? blocks.get(inner.key) : null,
              before && !p.cut ? divider(inner.text, r.text) : "",
            );
            inner = r;
          } else if (p.k === "text") {
            text(p, queue);
          } else if (p.k === "note") {
            const r = push("note", p.s, p.e);
            if (!r) continue;
            const before = p.goes && note;
            own(
              r,
              before ? blocks.get(note.key) : null,
              before && !p.cut ? divider(note.text, r.text) : "",
            );
            note = r;
            notes.push(r);
          } else if (p.k === "caption") {
            const r = push("caption", p.s, p.e, more);
            if (r) own(r);
          } else push(p.k, p.s, p.e, more);
        }
        // Text that goes on behind a heading, a figure or on the next page.
        function text(p, queue) {
          const inside = queue.filter((h) => h.s >= p.s && h.s < p.e);
          let from = p.s,
            goes = p.goes;
          const paragraph = (to) => {
            const [s] = trimmed(from, to),
              flags = {
                ...(p.item && s === trimmed(p.s, p.e)[0] && { item: true }),
                ...(p.ref && { ref: true }),
              },
              r = push("paragraph", from, to, flags);
            if (!r) return;
            const last =
              tail &&
              (placed || i === tail.i
                ? goes
                : paper.id && continuation(tail, r, paper.layouts?.[tail.i]));
            own(
              r,
              last ? blocks.get(tail.key) : null,
              last && !p.cut ? divider(tail.text, r.text) : "",
            );
            tail = r;
            goes = false;
          };
          for (const h of inside) {
            // A chapter of the PDF without a printed heading does not stop
            // the sentence that stands there.
            if (h.e <= h.s) {
              push("anchor", h.s, h.s, { k: h.k, depth: h.depth });
              continue;
            }
            if (h.s < from || h.e > p.e) continue;
            paragraph(h.s);
            push("heading", h.s, h.e, { k: h.k, depth: h.depth });
            tail = null;
            from = h.e;
            const sep = t.slice(from, p.e).match(separator);
            if (sep) from += sep[0].length;
          }
          paragraph(p.e);
        }
        if (!rows.length) push("anchor", 0, 0);
        placed = true;
        gap = false;
        pages.push(rows);
        continue;
      }
      placed = false;
      const breaks = [
        ...new Set([
          ...(layout?.breaks || []).filter(Number.isInteger),
          ...[...t.matchAll(/\n\s*\n/g)].map((m) => m.index + m[0].length),
        ]),
      ].sort((a, b) => a - b);
      const paragraphs = (from, to) => {
        if (to <= from) return;
        const cuts = new Set(breaks.filter((x) => x > from && x < to));
        for (const { s, e } of extras) {
          if (s > from && s < to) cuts.add(s);
          if (e > from && e < to) cuts.add(e);
        }
        for (const cut of [...Array.from(cuts).sort((a, b) => a - b), to]) {
          if (!extras.some((r) => r.s <= from && from < r.e))
            push(layout?.front > from ? "byline" : "paragraph", from, cut);
          from = cut;
        }
      };
      let cursor = start;
      if (i === 0 && titleEnd > start) {
        push("title", start, titleEnd);
        cursor = titleEnd;
      }
      for (const row of headings[i]) {
        const s = row.s < 0 ? cursor : row.s,
          e = row.s < 0 ? s : row.e;
        if (s < cursor || s > end || e < s || e > end) continue;
        paragraphs(cursor, s);
        push(s === e ? "anchor" : "heading", s, e, {
          k: row.k,
          depth: row.depth,
        });
        cursor = e;
        const sep = e > s && t.slice(cursor).match(separator);
        if (sep) cursor += sep[0].length;
      }
      paragraphs(cursor, end);
      if (!rows.length)
        rows.push({
          i,
          s: start,
          e: start,
          text: "",
          kind: extras.length ? "info-anchor" : "empty",
        });
      let previousEnd = start;
      for (const [n, r] of rows.entries()) {
        if (r.kind === "info-anchor") {
          gap = true;
          continue;
        }
        const gapHere =
          gap || extras.some((m) => m.s >= previousEnd && m.e <= r.s);
        previousEnd = r.e;
        gap = false;
        if (r.kind !== "paragraph") {
          tail = null;
          continue;
        }
        // If a publisher box began in mid-sentence, its font, line width
        // and indentation describe the box, not the surrounding paragraph.
        const goes =
          paper.id &&
          tail &&
          (n === 0 || gapHere) &&
          continuation(
            tail,
            r,
            gapHere ? { fullLast: true } : paper.layouts?.[tail.i],
            gapHere ? null : layout,
          );
        own(
          r,
          goes ? blocks.get(tail.key) : null,
          goes ? divider(tail.text, r.text) : "",
        );
        tail = r;
      }
      if (extras.some((m) => m.s >= previousEnd)) gap = true;
      pages.push(rows);
    }
    return { pages, blocks, titleEnd, publication, notes };
  }

  // The words alone, to compare text that was read from its page twice.
  const plain = (text) => text.replace(/[\s\u00ad-]+/g, "");
  const alike = (a, b) =>
    typeof a === "string" && typeof b === "string" && plain(a) === plain(b);
  // Where the paragraph with this name begins.
  function place(name) {
    const [, i, s] = name?.match(/^(?:b|info)(\d+)_(\d+)/) || [];
    return s && { i: +i, s: +s };
  }
  // The name of the paragraph that has this place now. A paper is divided in
  // another way when more of its pages has been understood.
  const spansOf = new WeakMap();
  function home(blocks, name) {
    if (blocks.has(name)) return name;
    const from = place(name);
    if (!from) return;
    let spans = spansOf.get(blocks);
    if (!spans)
      spansOf.set(
        blocks,
        (spans = [...blocks.values()]
          .flatMap((b) => b.spans)
          .sort((a, b) => a.i - b.i || a.s - b.s)),
      );
    return (
      spans.find((r) => r.i > from.i || (r.i === from.i && r.e > from.s)) ||
      spans.at(-1)
    )?.key;
  }
  // How much of a text is in the words of a paragraph, piece by piece.
  function share(words, source) {
    const pieces = plain(source || "").match(/[^]{1,12}/g) || [];
    return pieces.filter((t) => words.includes(t)).length / pieces.length || 0;
  }
  // The same paragraph, in which some signs were wrong before: "¼" is "=" now,
  // and "e´" is "é".
  function kindred(a, b) {
    const [x, y] = [a, b].map((t) =>
      (t || "")
        .normalize("NFD")
        .replace(/[^\p{L}]|[ðÞþ]/gu, "")
        .toLowerCase(),
    );
    return (
      x.length > 20 &&
      Math.abs(x.length - y.length) < Math.max(4, y.length * 0.04) &&
      share(y, x) > 0.75
    );
  }
  // The translations of every paragraph: "names" are those to show, and "whole"
  // tells whether they have all of its words. "others" are of text that is not
  // in the paragraph any more, and "earlier" ones have been replaced.
  function translations(blocks, all, fits) {
    const found = new Map(),
      replaced = new Set(Object.values(all).flatMap((x) => x.history || []));
    for (const [name, item] of Object.entries(all)) {
      if (replaced.has(name) || !item.text || !fits(item)) continue;
      let key = home(blocks, item.owner ?? name);
      if (!key) continue;
      // Its page has other signs now, and this place is in another paragraph.
      if (share(plain(blocks.get(key).source), item.source) < 0.4) {
        const { i } = place(name) || {},
          [best] = [...blocks.values()]
            .filter((b) => b.spans.some((r) => Math.abs(r.i - i) < 2))
            .map((b) => [b.key, share(plain(b.source), item.source)])
            .sort((a, b) => b[1] - a[1]);
        if (best?.[1] > 0.5) [key] = best;
      }
      if (!found.has(key)) found.set(key, []);
      found.get(key).push({ name, item, ...place(name) });
    }
    for (const [key, list] of found) {
      list.sort((a, b) => a.i - b.i || a.s - b.s);
      const { source, spans } = blocks.get(key),
        words = plain(source),
        parts = list.map(({ item }) => plain(item.source || "")),
        // What none of them has.
        rest = parts.reduce((t, p) => (p ? t.replace(p, "") : t), words),
        same = list.filter(
          ({ item }) =>
            alike(item.source, source) || kindred(item.source, source),
        ),
        one =
          same.find(({ item, name }) => (item.owner ?? name) === key) ||
          same[0],
        // Where the text begins that was translated, and where it ends.
        beside = (a, b) =>
          a.i !== b.i || a.s >= b.s + (b.item.source?.length || 0) * 0.9;
      const own = list.filter(({ item }) => share(words, item.source) > 0.4),
        now = !one
          ? own.length
            ? own
            : list
          : // The end of a reference, "2025;166(1):14–28.", can be on its own.
            alike(one.item.source, source)
            ? [one]
            : list.filter(
                (x) =>
                  x === one ||
                  (own.includes(x) &&
                    !same.includes(x) &&
                    (beside(x, one) || beside(one, x))),
              ),
        left = list.filter((x) => !now.includes(x)),
        inside = ({ item, i, s }) =>
          words.includes(plain(item.source || "")) &&
          spans.some((r) => r.i === i && r.s <= s && s < r.e),
        namesOf = (rows) => rows.map((x) => x.name);
      found.set(key, {
        names: namesOf(now),
        whole:
          same.length > 0 ||
          rest.length < words.length * 0.05 ||
          parts.join("").includes(words),
        others: namesOf(left.filter((x) => !inside(x))),
        earlier: namesOf(left.filter(inside)),
      });
    }
    return found;
  }

  // The article in the order it is read. A figure or a box never stops a
  // sentence: it waits until the paragraph has ended. Footnotes stand behind the
  // article, or at the end of their page when the pages are shown one by one.
  function article(flow, byPage = false) {
    const out = [],
      seen = new Set();
    let open = null,
      waiting = [];
    const settle = () => {
      open = null;
      out.push(...waiting);
      waiting = [];
    };
    const place = (unit) => {
      if (!open || open.done) settle();
      (open ? waiting : out).push(unit);
    };
    for (const [i, rows] of flow.pages.entries()) {
      const figures = new Map(),
        boxes = new Map(),
        notes = [];
      if (byPage) {
        settle();
        out.push({ kind: "page", i });
      }
      // In some files the title comes after the text that stands below it.
      const rank = (r) =>
          r.kind === "title" ? 0 : r.kind === "byline" ? 1 : r.first ? 2 : 3,
        order = rows.some((r) => r.kind === "title")
          ? [...rows].sort((a, b) => rank(a) - rank(b))
          : rows;
      for (const r of order) {
        if (r.kind === "running") {
          if (byPage) out.push({ kind: "running", i, row: r });
          continue;
        }
        if (r.kind === "note") {
          notes.push(r);
          continue;
        }
        if (r.kind === "caption" || r.kind === "label") {
          let unit = figures.get(r.f);
          // The title of a figure on the page before.
          if (!unit && r.onward && !byPage)
            unit = [...out, ...waiting].findLast(
              (u) => u.kind === "figure" && u.i === i - 1,
            );
          if (!unit) {
            unit = { kind: "figure", i, f: r.f, captions: [], labels: [] };
            figures.set(r.f, unit);
            place(unit);
          }
          (r.kind === "caption" ? unit.captions : unit.labels).push(r);
          continue;
        }
        if (r.box !== undefined) {
          let unit = boxes.get(r.box);
          if (!unit) {
            unit = { kind: "box", i, units: [] };
            boxes.set(r.box, unit);
            place(unit);
          }
          const last = unit.units.at(-1);
          if (r.join !== undefined && last?.key === r.key) last.rows.push(r);
          else
            unit.units.push({
              kind: r.kind,
              i,
              row: r,
              rows: [r],
              ...(r.key && { key: r.key }),
            });
          continue;
        }
        if (r.kind === "byline") {
          let last = out.at(-1);
          if (last?.kind !== "byline" || last.i !== i) {
            settle();
            out.push((last = { kind: "byline", i, groups: [] }));
          }
          if (r.group || !last.groups.length) last.groups.push([]);
          last.groups.at(-1).push(r);
          continue;
        }
        if (r.kind === "anchor" && open && !open.done) {
          open.rows.push(r);
          continue;
        }
        if (r.kind !== "paragraph") {
          settle();
          const last = out.at(-1);
          // A title can take several lines of different kinds.
          if (r.kind === "title" && last?.kind === "title") last.rows.push(r);
          else out.push({ kind: r.kind, i, row: r, rows: [r] });
          continue;
        }
        if (r.join === undefined || !open || open.key !== r.key) {
          settle();
          open = { kind: "paragraph", i, key: r.key, rows: [], done: false };
          out.push(open);
        }
        open.rows.push(r);
        open.done = r.last;
      }
      if (byPage) {
        settle();
        if (notes.length) out.push({ kind: "notes", i, rows: notes });
      }
    }
    settle();
    if (!byPage && flow.notes.length)
      out.push({ kind: "notes", rows: flow.notes });
    return out;
  }
  return { build, article, words, alike, place, home, translations };
})();
