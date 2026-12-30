// The same paper can be open in two tabs, and each of them saves the whole paper.
// So a tab first makes sure that the stored paper is still the one it knows. When
// it is not, both versions are joined, and nothing that was written gets lost.
const Versions = (() => {
  const known = new WeakMap();
  // Equal content has the same code, no matter in which order it was filled in.
  const code = (value) =>
    JSON.stringify(value, (key, x) =>
      x && typeof x === "object" && !Array.isArray(x)
        ? Object.fromEntries(
            Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)),
          )
        : x,
    ) ?? "";
  // How the parts of a paper are joined. Everything else is taken as one piece.
  // Pages, the reading position and the file have their own rules.
  const paperShape = {
      lists: ["notes", "marks", "formats", "saved"],
      maps: ["paragraphTranslations", "translationDrafts", "ocrPages"],
      apart:
        "id file rev pos lastOpened insights parts layouts sections sectionVersion".split(
          " ",
        ),
    },
    answerShape = { lists: ["chat"], maps: ["fields"], apart: [] };

  function describe(item, { lists, maps, apart }) {
    const out = {};
    for (const [name, value] of Object.entries(item || {}))
      if (lists.includes(name)) out[name] = (value || []).map(code);
      else if (maps.includes(name))
        out[name] = Object.fromEntries(
          Object.entries(value || {}).map(([key, x]) => [key, code(x)]),
        );
      else if (!apart.includes(name)) out[name] = code(value);
    return out;
  }
  // A light picture of the paper, to find out later what has changed since.
  const picture = (paper) => ({
    ...describe(paper, paperShape),
    insights: describe(paper.insights, answerShape),
    pages: paper.parts.map((part) => [...part]),
    layouts: [...(paper.layouts || [])],
    sections: paper.sections,
  });
  // Keeps in mind what the database has of this paper.
  const remember = (paper, state = picture(paper)) => known.set(paper, state);

  // Changes the list of this tab in place. What was added or changed in either
  // tab stays, and what was removed in either goes. When both changed the same
  // entry, both of its versions stay. "held" are entries that are being edited.
  function joinList(before, mine, theirs, held) {
    const amounts = (codes) => {
      const all = new Map();
      for (const key of codes) all.set(key, (all.get(key) || 0) + 1);
      return (key) => all.get(key) || 0;
    };
    const here = mine.map(code),
      there = theirs.map(code),
      [was, own, other] = [before, here, there].map(amounts),
      left = new Map(),
      unused = new Map();
    for (const key of new Set([...here, ...there])) {
      const a = own(key) - was(key),
        b = other(key) - was(key),
        // The same change in both tabs only counts once.
        twice = a * b > 0,
        change = !twice ? a + b : a > 0 ? Math.max(a, b) : Math.min(a, b);
      left.set(key, was(key) + change);
      unused.set(key, []);
    }
    here.forEach((key, n) => unused.get(key).push(n));
    const take = (key) => {
      const n = left.get(key);
      if (n) left.set(key, n - 1);
      return !!n;
    };
    // Each row is an entry and its number in this tab, or -1.
    const rows = [],
      placed = new Set();
    theirs.forEach((item, k) => {
      if (!take(there[k])) return;
      const n = unused.get(there[k]).shift() ?? -1;
      placed.add(n);
      rows.push([n < 0 ? item : mine[n], n]);
    });
    mine.forEach((item, n) => {
      if (placed.has(n) || (!take(here[n]) && !held(item))) return;
      // It goes behind the entry that it follows here.
      let at = 0;
      for (let k = n - 1; k >= 0 && !at; k--)
        if (placed.has(k)) at = rows.findIndex((row) => row[1] === k) + 1;
      placed.add(n);
      rows.splice(at, 0, [item, n]);
    });
    const changed =
      rows.length !== mine.length || rows.some(([, n], k) => n !== k);
    mine.splice(0, mine.length, ...rows.map(([item]) => item));
    return changed;
  }
  // A key that both tabs changed keeps the value of this tab.
  function joinMap(before, mine, theirs) {
    let changed = false;
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const now = code(mine[key]);
      if (now !== (before[key] ?? "") || now === code(theirs[key])) continue;
      if (Object.hasOwn(theirs, key)) mine[key] = theirs[key];
      else delete mine[key];
      changed = true;
    }
    return changed;
  }
  function join(before, mine, theirs, { lists, maps, apart }, held) {
    const special = [...lists, ...maps, ...apart],
      rest = (item) =>
        Object.fromEntries(
          Object.entries(item).filter(([name]) => !special.includes(name)),
        ),
      changes = [];
    for (const name of lists)
      if (mine[name] || theirs[name])
        changes.push(
          joinList(
            before[name] || [],
            (mine[name] ??= []),
            theirs[name] || [],
            held,
          ),
        );
    for (const name of maps)
      if (mine[name] || theirs[name])
        changes.push(
          joinMap(before[name] || {}, (mine[name] ??= {}), theirs[name] || {}),
        );
    // The pieces that are neither lists nor maps.
    const single = rest(mine);
    if (joinMap(before, single, rest(theirs))) {
      for (const name of Object.keys(rest(mine)))
        if (!Object.hasOwn(single, name)) delete mine[name];
      Object.assign(mine, single);
      changes.push(true);
    }
    return changes.includes(true);
  }
  // A page keeps the text that was recognised in either tab.
  function joinPages(before, mine, theirs) {
    if (mine.parts.length !== theirs.parts.length) return false;
    let changed = false;
    const layouts = [...(mine.layouts || [])];
    mine.parts.forEach((part, i) => {
      const was = before.pages?.[i] || [],
        there = theirs.parts[i];
      if (part[1] === was[1] && layouts[i] === before.layouts?.[i])
        layouts[i] = theirs.layouts?.[i];
      for (const n of there.keys())
        if (part[n] === was[n] && part[n] !== there[n]) {
          part[n] = there[n];
          changed = true;
        }
    });
    if (layouts.some(Boolean)) mine.layouts = layouts;
    if (mine.sections === before.sections) {
      mine.sections = theirs.sections;
      mine.sectionVersion = theirs.sectionVersion;
    }
    return changed;
  }
  // Both tabs may have highlighted the same words. One highlight is enough, and
  // the colour that was chosen in this tab stays.
  function oneEach(marks, own) {
    const place = (mark) => (mark.ranges?.length ? code(mark.ranges) : ""),
      chosen = new Map();
    for (const mark of marks)
      if (!chosen.has(place(mark)) || own.has(mark))
        chosen.set(place(mark), mark);
    const kept = marks.filter(
        (mark) => !place(mark) || chosen.get(place(mark)) === mark,
      ),
      changed = kept.length < marks.length;
    marks.splice(0, marks.length, ...kept);
    return changed;
  }
  // Brings the stored version into the paper of this tab, and tells whether that
  // changed anything here.
  function combine(paper, stored, held = () => false) {
    const before = known.get(paper) || {},
      state = picture(stored),
      own = new Set(paper.marks),
      changes = [joinPages(before, paper, stored)];
    // A corrected citation is the reader's own text, so none of them is dropped.
    const changedIn = (one) => !!one.cite && code(one.cite) !== before.cite;
    if (changedIn(paper) && changedIn(stored) && paper.cite !== stored.cite) {
      paper.cite += "\n" + stored.cite;
      changes.push(true);
    }
    changes.push(
      join(before, paper, stored, paperShape, held),
      oneEach(paper.marks, own),
    );
    if (!paper.insights && stored.insights) {
      paper.insights = stored.insights;
      changes.push(true);
    } else if (paper.insights && stored.insights)
      changes.push(
        join(
          before.insights || {},
          paper.insights,
          stored.insights,
          answerShape,
          held,
        ),
      );
    paper.rev = stored.rev;
    remember(paper, state);
    return changes.includes(true);
  }
  // An older version can lack signs that the website could not read at that time.
  // It gets them here as if it was opened again, so that both can be compared.
  function evened(paper, other) {
    const plain = (t) => PaperOutline.usual(t).replace(/\p{Co}/gu, ""),
      typed = (i) => [paper, other].some((one) => one.ocrPages?.[i]),
      pages = paper.parts.flatMap(([, text], i) => {
        const now = other.parts[i]?.[1];
        return now && now !== text && text.trim() && !typed(i)
          ? PaperOutline.fuller(plain(now), plain(text))
            ? [[i, now]]
            : []
          : [];
      });
    if (!pages.length) return paper;
    const { parts, notes = [], marks = [], formats = [] } = paper,
      same = structuredClone({ parts, notes, marks, formats });
    for (const [i, now] of pages) {
      const before = same.parts[i][1];
      same.parts[i][1] = now;
      Annotations.follow(same, i, before);
    }
    return { ...paper, ...same };
  }
  // Whether everything that a reader has in one version of a paper is also in
  // another one, so that only the other one is needed. What the website worked
  // out by itself, like the sections, does not count. Translations and answers
  // may have been made again since.
  function covers(one, other) {
    const whole = evened(one, other),
      part = evened(other, one);
    const every = (name, key) => {
      const there = new Set((whole[name] || []).map((x) => code(key(x))));
      return (part[name] || []).every((x) => there.has(code(key(x))));
    };
    const keys = (all, some) =>
      Object.keys(some || {}).every((key) => Object.hasOwn(all || {}, key));
    const page = (i, n) => part.parts[i][n] || "";
    return (
      every("notes", ({ t, i, quote }) => [t, i, quote || ""]) &&
      every("marks", (m) => (m.ranges?.length ? m.ranges : [m.t, m.i])) &&
      every("formats", (x) => x) &&
      every("saved", (x) => x) &&
      (!part.cite ||
        part.cite === whole.cite ||
        PaperOutline.cited(part, whole) === whole.cite ||
        PaperOutline.cited(whole, part) === part.cite) &&
      keys(whole.paragraphTranslations, part.paragraphTranslations) &&
      keys(whole.insights?.fields, part.insights?.fields) &&
      (part.insights?.chat || []).every((x) =>
        (whole.insights?.chat || []).some((y) => y.q === x.q && y.a === x.a),
      ) &&
      whole.parts.length === part.parts.length &&
      whole.parts.every(
        (own, i) =>
          (own[1] === page(i, 1) || !page(i, 1).trim()) &&
          (own[2] || !page(i, 2).trim()),
      )
    );
  }
  return { picture, remember, combine, covers };
})();
