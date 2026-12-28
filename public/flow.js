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
  function build(paper) {
    const pages = [],
      publication = [],
      blocks = new Map(),
      headings = paper.parts.map(() => []);
    PaperOutline.bodySections(paper.sections || [], paper.layouts).forEach(
      (r, k) => headings[r.i]?.push({ ...r, k }),
    );
    const titleEnd = PaperOutline.frontTitleEnd(paper);
    let tail,
      gap = false;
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
      for (const part of extras) {
        const s = Math.max(start, part.s),
          e = Math.min(end, part.e);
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
          source: r.text,
          spans: [r],
          publication: true,
        });
      }
      const push = (kind, s, e, extra = {}) => {
        const slice = t.slice(s, e);
        s += slice.length - slice.trimStart().length;
        e -= slice.length - slice.trimEnd().length;
        if (s >= e && kind !== "anchor") return;
        rows.push({ i, kind, s, e, text: t.slice(s, e), ...extra });
      };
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
        const sep = e > s && t.slice(cursor).match(/^\s*[:：.．。—–−-]/);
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
        let block;
        // If a publisher box began in mid-sentence, its font, line width
        // and indentation describe the box, not the surrounding paragraph.
        if (
          paper.id &&
          tail &&
          (n === 0 || gapHere) &&
          continuation(
            tail,
            r,
            gapHere ? { fullLast: true } : paper.layouts?.[tail.i],
            gapHere ? null : layout,
          )
        ) {
          block = blocks.get(tail.key);
          r.join = divider(tail.text, r.text);
          block.source += r.join + r.text;
          tail.last = false;
        } else {
          block = { key: keyOf(r), i: r.i, s: r.s, source: r.text, spans: [] };
          blocks.set(block.key, block);
        }
        r.last = true;
        r.key = block.key;
        block.spans.push(r);
        tail = r;
      }
      if (extras.some((m) => m.s >= previousEnd)) gap = true;
      pages.push(rows);
    }
    return { pages, blocks, titleEnd, publication };
  }
  return { build };
})();
