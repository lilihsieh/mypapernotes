// Checks a stored paper before it is used. A backup can be damaged, older than
// this version or made by anybody, and what it says about pages and positions
// ends up in buttons and in the text. So all of that has to fit the paper. What
// can be put right is put right, and what the reader wrote always stays.
const Records = (() => {
  const whole = (n, from, to) => Number.isInteger(n) && n >= from && n <= to;
  const isMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const pairs = (x) => (x && typeof x === "object" ? Object.entries(x) : []);
  const texts = (x) =>
    Array.isArray(x) && x.every((t) => typeof t === "string");

  // Whether a quoted source is in the paper, exactly at the place it names.
  function source(paper, ref) {
    const text =
      isMap(ref) && Number.isInteger(ref.i) && paper.parts[ref.i]?.[1];
    return (
      typeof text === "string" &&
      whole(ref.s, 0, text.length) &&
      typeof ref.t === "string" &&
      ref.t !== "" &&
      text.startsWith(ref.t, ref.s)
    );
  }

  // Changes the paper, and tells how many details did not fit.
  function clean(paper) {
    let count = 0;
    const wrong = () => {
      count++;
      return false;
    };
    const last = paper.parts.length - 1,
      page = (i) => whole(i, 0, last),
      nearest = (i) => Math.min(last, Math.max(0, Math.floor(i) || 0)),
      length = (i) => paper.parts[i][1].length;
    const list = (rows, fits) =>
      (Array.isArray(rows) ? rows : [null]).filter((x) => fits(x) || wrong());
    const map = (values, fits) =>
      Object.fromEntries(
        pairs(values).filter(
          ([key, x]) =>
            (/^[a-z0-9][\w-]{0,119}$/i.test(key) && isMap(x) && fits(x, key)) ||
            wrong(),
        ),
      );

    // An answer without its source can still be read. A source that is somewhere
    // else in the paper would only mislead.
    const sources = (refs) =>
      list(refs ?? [], (ref) => {
        if (source(paper, ref)) return true;
        if (!isMap(ref) || !page(ref.i) || typeof ref.t !== "string" || !ref.t)
          return false;
        // The same page may have the text at another place.
        const s = paper.parts[ref.i][1].indexOf(ref.t);
        if (s < 0) return false;
        ref.s = s;
        wrong();
        return true;
      });
    const answer = (a) => {
      if (!isMap(a) || typeof a.text !== "string") return false;
      a.refs = sources(a.refs);
      return true;
    };
    function insights(card) {
      if (!isMap(card)) return wrong() || undefined;
      card.fields = map(
        card.fields,
        (a, key) => /^\d{1,2}$/.test(key) && answer(a),
      );
      card.chat = list(card.chat ?? [], (h) => {
        if (!isMap(h) || !texts([h.q, h.a])) return false;
        h.refs = sources(h.refs);
        return true;
      });
      if (card.quotes !== undefined) card.quotes = sources(card.quotes);
      const { relation } = card;
      if (
        relation &&
        !(answer(relation) && typeof relation.focus === "string")
      ) {
        delete card.relation;
        wrong();
      }
      return card;
    }

    // The text at a marked place may have changed since. The reader then offers
    // to choose the place again, so only a place that cannot exist goes.
    const range = (r) =>
      isMap(r) &&
      page(r.i) &&
      [1, 2].includes(r.layer) &&
      Number.isInteger(r.e) &&
      whole(r.s, 0, r.e - 1) &&
      typeof r.t === "string" &&
      ["string", "undefined"].includes(typeof r.block);
    function entry(row) {
      if (!isMap(row)) return false;
      if (row.ranges !== undefined) row.ranges = list(row.ranges, range);
      for (const name of ["t", "quote"])
        if (row[name] !== undefined && typeof row[name] !== "string") {
          row[name] = typeof row[name] === "number" ? String(row[name]) : "";
          wrong();
        }
      row.t ??= (row.ranges || []).map((r) => r.t).join("\n");
      if (!row.t.trim() && !row.quote?.trim()) return false;
      if (!page(row.i)) {
        row.i = row.ranges?.[0]?.i ?? nearest(row.i);
        wrong();
      }
      return true;
    }

    const translation = (item, key, all) => {
      if (typeof item.text !== "string") return false;
      if (item.history !== undefined)
        item.history = list(
          item.history,
          (old) => typeof old === "string" && Object.hasOwn(all, old),
        );
      for (const name of ["source", "owner", "targetLanguage"])
        if (typeof item[name] !== "string") delete item[name];
      return true;
    };
    const draft = (item, key) => {
      if (item.issue !== undefined && typeof item.issue !== "string")
        delete item.issue;
      if (item.range && !range(item.range)) delete item.range;
      if (item.ranges !== undefined) item.ranges = list(item.ranges, range);
      if (item.i !== undefined && !page(item.i)) item.i = nearest(item.i);
      // Of drafts for a whole page, which are older, only the result is used.
      return (
        texts(item.outputs) &&
        (/^p\d+$/.test(key) ||
          (typeof item.source === "string" &&
            texts(item.chunks) &&
            item.chunks.length > 0 &&
            item.outputs.length <= item.chunks.length))
      );
    };

    const part = (i) => (r) =>
      isMap(r) && whole(r.e, 0, length(i)) && whole(r.s, 0, r.e);
    // What the pieces of a page are. Together they have all of its text.
    const kinds = "running title byline heading text note caption label";
    function pieces(l, i) {
      const list = (name) => l[name] ?? [],
        given = ["pieces", "figures", "glue", "hyphens", "signs", "strong"];
      if (!given.every((name) => Array.isArray(list(name)))) return false;
      const figures = list("figures"),
        spot = (n) => whole(n, 0, length(i)),
        between = (r) => Array.isArray(r) && spot(r[1]) && whole(r[0], 0, r[1]),
        share = (n) => Number.isFinite(n) && n >= 0 && n <= 1,
        fits = (p) =>
          part(i)(p) &&
          kinds.split(" ").includes(p.k) &&
          (p.b === undefined || whole(p.b, 0, l.pieces.length)) &&
          (p.f === undefined || whole(p.f, 0, figures.length - 1)),
        picture = (f) =>
          isMap(f) &&
          ["figure", "table", "formula"].includes(f.k) &&
          (f.turn === undefined || whole(f.turn, 1, 3)) &&
          (f.head === undefined || share(f.head)) &&
          (f.box === undefined
            ? f.size === undefined
            : [f.box, f.size].every(Array.isArray) &&
              f.box.length === 4 &&
              f.box.every(share) &&
              f.box[0] < f.box[2] &&
              f.box[1] < f.box[3] &&
              f.size.length === 2 &&
              f.size.every((n) => Number.isFinite(n) && n > 0 && n < 1e4));
      if (!l.pieces.every(fits)) return false;
      let end = 0;
      const all = [...l.pieces, ...list("publication")];
      for (const p of all.sort((a, b) => a.s - b.s || a.e - b.e)) {
        if (p.s !== end) return false;
        end = p.e;
      }
      return (
        end === length(i) &&
        figures.every(picture) &&
        (l.turn === undefined || whole(l.turn, 0, 3)) &&
        [...list("glue"), ...list("hyphens")].every(spot) &&
        list("strong").every(between) &&
        list("signs").every((r) => between(r) && [1, -1].includes(r[2]))
      );
    }
    const layout = (l, i) =>
      l == null ||
      (isMap(l) &&
        page(i) &&
        ["front", "start", "end"].every(
          (name) => l[name] === undefined || whole(l[name], 0, length(i)),
        ) &&
        (l.breaks === undefined
          ? !l.front
          : Array.isArray(l.breaks) &&
            l.breaks.every((n) => whole(n, 0, length(i)))) &&
        (l.publication === undefined ||
          (Array.isArray(l.publication) && l.publication.every(part(i)))) &&
        (l.pieces === undefined || pieces(l, i)));
    const section = (h) =>
      isMap(h) &&
      typeof h.title === "string" &&
      page(h.i) &&
      whole(h.e, -1, length(h.i)) &&
      whole(h.s, -1, h.e) &&
      (h.depth === undefined || whole(h.depth, 0, 20)) &&
      (h.y == null || Number.isFinite(h.y));

    for (const name of ["author", "cite"])
      if (paper[name] !== undefined && typeof paper[name] !== "string") {
        paper[name] = "";
        wrong();
      }
    if (!page((paper.pos ??= 0))) {
      paper.pos = nearest(paper.pos);
      wrong();
    }
    if (
      paper.lastOpened !== undefined &&
      !(Number.isFinite(paper.lastOpened) && paper.lastOpened >= 0)
    ) {
      paper.lastOpened = 0;
      wrong();
    }
    paper.saved = [...new Set(list(paper.saved ?? [], page))];
    paper.notes = list(paper.notes ?? [], entry);
    paper.marks = list(paper.marks ?? [], entry);
    if (paper.formats !== undefined)
      paper.formats = list(paper.formats, (f) => {
        if (!isMap(f) || !["bold", "underline"].includes(f.kind)) return false;
        f.ranges = list(f.ranges, range);
        return f.ranges.length > 0;
      });
    if (paper.insights !== undefined) paper.insights = insights(paper.insights);
    if (paper.paragraphTranslations !== undefined) {
      const all = paper.paragraphTranslations || {};
      paper.paragraphTranslations = map(all, (item, key) =>
        translation(item, key, all),
      );
    }
    if (paper.translationDrafts !== undefined)
      paper.translationDrafts = map(paper.translationDrafts, draft);
    if (paper.ocrPages !== undefined)
      paper.ocrPages = Object.fromEntries(
        pairs(paper.ocrPages).filter(
          ([i, done]) =>
            (/^\d+$/.test(i) && page(+i) && done === true) || wrong(),
        ),
      );
    // Without these the reader looks for the sections and paragraphs again.
    const { layouts = [], sections = [] } = paper;
    if (
      !Array.isArray(layouts) ||
      !Array.isArray(sections) ||
      !layouts.every(layout) ||
      !sections.every(section)
    ) {
      delete paper.layouts;
      delete paper.sections;
      delete paper.sectionVersion;
      wrong();
    }
    return count;
  }
  return { clean, source };
})();
