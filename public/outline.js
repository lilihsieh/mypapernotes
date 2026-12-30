// A section points into the original page string. Page ids and character offsets are also
// used by notes, saved quotes and Gemini citations, so indexing never rewrites that string.
const PaperOutline = (() => {
  const version = 5;
  const tidy = (s) => s.replace(/\s+/g, " ").trim();
  // Many PDFs that were made with Word have second copies of Chinese signs.
  // They look the same, but no search finds them. The usual ones take their
  // place, one for one, so that all places in the text stay the same.
  const usual = (s) =>
    s.replace(/[\u2e80-\u2fdf\uf900-\ufaff]/g, (c) => {
      const sign = c.normalize("NFKC");
      return sign.length === 1 ? sign : c;
    });
  // For comparing words: small letters, and the usual form of wide ones. Every
  // sign keeps its place here as well.
  const folded = (s) =>
    usual(s)
      .replace(/[\uff01-\uff5e\u3000]/g, (c) => c.normalize("NFKC"))
      .replace(/[\u00c0-\u017f\u1e00-\u1eff]/g, (c) => c.normalize("NFD")[0])
      .toLowerCase();
  const compact = (s) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\p{P}\p{Z}\p{Sk}\s]/gu, "");
  // A Chinese sign says more than a letter, and takes the room of two.
  const weight = (s) => s.length + (s.match(/\p{Script=Han}/gu)?.length || 0);
  const common =
    /^(?:abstract|summary|(?:research )?highlights|in brief|introduction|overview|background(?: and motivation)?|context|motivation|theoretical (?:background|framework)|related (?:work|research|literature)|literature review|prior work|previous (?:work|research)|previous studies|aims?|objectives?|purpose|hypothes[ie]s|research (?:questions?|design|methods?|methodology|objectives?)|methods?(?: and materials)?|methodology|materials? and methods?|materials?|data and methods|participants?(?: and (?:design|procedure|methods))?|subjects?|sample|data collection|data analysis|statistical analys[ei]s|apparatus|design(?: and procedure)?|experimental (?:design|setup|procedure|methods?)|stimuli|tasks?|measures?|procedure|protocol|implementation|approach|analysis|results?(?: and discussion)?|findings|experiments?|study [1-9]|evaluation|qualitative results|quantitative results|(?:general )?discussion|design implications|implications|limitations?(?: and future (?:work|research|directions))?|future (?:work|directions|research)|conclusions?(?: and future work)?|acknowledg[e]?ments?|funding|data availability|conflicts? of interest|references|bibliography|appendi(?:x|ces)(?: [a-z0-9])?)$/iu;
  // The names of chapters in Chinese papers, in both kinds of signs.
  const chapters = new RegExp(
    "^(?:" +
      [
        "(?:中文|英文|論文|论文|內容|内容)?摘要",
        "前言|引言|序[言論论]|[緒绪][論论言]|[導导][論论言]|[問问][題题]意[識识]",
        "[問问][題题](?:的)?提出|研究(?:#1(?:[與与和及]#1)*)",
        "(?:相[關关])?文[獻献](?:探[討讨]|回[顧顾]|[綜综]述|[評评][論论述])(?:[與与和及]\\p{Script=Han}{2,6})?",
        "相[關关](?:研究|工作|文[獻献]|理[論论])|理[論论](?:基[礎础]|背景|架[構构]|框架|[觀观][點点])",
        "(?:(?:材料|[資资]料|[數数][據据]|[對对]象|[實实][驗验])[與与和及])?方法",
        "[實实][驗验](?:[設设][計计]|方法|流程|材料|[對对]象|[結结]果)?(?:[與与和及]#2)*",
        "受[試试]者|[參参][與与]者|(?:[資资]料|[數数][據据])(?:蒐集|搜集|收集|[處处]理|分析)(?:[與与和及]分析)?",
        "[統统][計计](?:分析|方法)|#2(?:[與与和及]#2)*|[綜综]合(?:[討讨][論论]|分析)",
        "[結结][語语]|[結结]束[語语]|[總总][結结]|未[來来](?:研究|工作|展望|方向|研究方向)",
        "[致誌志][謝谢]|[謝谢][誌志辭辞]|[參参]考(?:文[獻献]|[書书]目|[資资]料)",
        "(?:引用|[徵征]引)(?:文[獻献]|[書书]目)|附[錄录](?:[一二三四五六七八九十]{1,3}|\\d{1,2}|[A-Z])?",
        "[註注附][釋释註注]|利益[衝冲]突(?:[聲声]明)?|作者(?:[貢贡][獻献]|[簡简]介)|目[錄录次]",
      ]
        .join("|")
        .replaceAll(
          "#1",
          "(?:背景|[動动][機机]|目的|[問问][題题]|重要性|意[義义]|方法|[設设][計计]|[實实]施|架[構构]|框架|流程|步[驟骤]|程序|[對对]象|[參参][與与]者|工具|材料|[範范][圍围]|假[設设說说]|[結结]果|[發发][現现]|[討讨][論论]|[結结][論论]|限制|[貢贡][獻献]|建[議议])",
        )
        .replaceAll(
          "#2",
          "(?:[結结]果|分析|[討讨][論论]|[結结][論论]|建[議议]|展望|[實实][驗验]|未[來来](?:研究|展望|方向|工作))",
        ) +
      ")$",
    "u",
  );
  // Where the list of references begins.
  const sources =
    /^(?:references|bibliography|(?:literature|references|works) ?cited|references ?(?:and|&) ?notes|notes ?(?:and|&) ?references|reference ?list|(?:主要)?[參参]考(?:文[獻献]|[書书]目|[資资]料)|(?:引用|[徵征]引)(?:文[獻献]|[書书]目))$/i;
  // "參考文獻 (References)" and "Abstract 摘要" are two names for one thing.
  function namesOf(name) {
    const own = name.replace(/\s*[:：]$/u, "").trim(),
      two =
        own.match(
          /^(\p{Script=Han}[\p{Script=Han}\s、]*)[/／|｜(（\s]*(\p{Script=Latin}[\p{Script=Latin}\s&,’'-]*)[)）]?$/u,
        ) ||
        own.match(
          /^(\p{Script=Latin}[\p{Script=Latin}\s&,’'-]*)[/／|｜(（\s]*(\p{Script=Han}[\p{Script=Han}\s、]*)[)）]?$/u,
        );
    return two ? [name, own, two[1].trim(), two[2].trim()] : [name, own];
  }
  const named = (name) =>
    namesOf(name).some(
      (t) => common.test(t) || chapters.test(t.replace(/\s/g, "")),
    );
  const inline =
    /^(abstract|summary|introduction|background|methods?|methodology|results|discussion|conclusions?|references|摘\s*要|前言|引言|[緒绪][論论]|研究方法|[結结][論论]|[結结][論论][與与]建[議议]|[結结][語语]|[致誌][謝谢]|[參参]考文[獻献])(?:\s*[:：—–−.．。-]\s*|\s+(?=[A-Z“(]))/iu;
  const prefix =
    /^(\d{1,2}(?:\s?\.\s?\d{1,2}){1,3}\s+(?=[\p{L}\d\s-]*\p{Script=Han})|\d{1,2}(?:\s?[-–－.]\s?\d{1,2}){1,3}\s+(?=[「《]?\p{Script=Han})|(?:\d{1,2}(?:\.\d{1,2}){0,4}|[IVXLCDM]{1,7}(?:-[A-Z]\d{0,2})?(?=[.)、．\s])|[A-Z](?:\.\d{1,2}){1,3}(?=[.)、．\s])|[A-Z](?=[.)]))[.)、．]?(?:\s+(?:\|\s+)?|(?=[A-Z\u3400-\u9fff「《]))|第\s*[一二三四五六七八九十百零〇\d０-９]{1,4}\s*[章節节編编篇]\s*|[一二三四五六七八九十壹貳贰參叁参肆伍陸陆柒捌玖拾]{1,3}\s*[、.．]\s*|[（(]\s*[一二三四五六七八九十]{1,3}\s*[）)]\s*、?\s*|[（(]\s*[\d０-９]{1,2}\s*[）)]\s*(?=\p{Script=Han})|[０-９]{1,2}\s*[、.．]?\s*(?=\p{Script=Han}))/u;
  const strip = (s) => s.replace(prefix, "").trim();
  // Wiley prints its headings as "2 | M A T E R I A L S A N D M E T H O D S".
  // Where a word ends there can only be told by the words of the paper.
  const headings =
    "abstract acknowledgement acknowledgements acknowledgment acknowledgments " +
    "and appendix article author authors availability background conclusion " +
    "conclusions conflict conflicts contribution contributions data " +
    "declaration design disclosure discussion endnotes ethics experiment " +
    "funding general highlights homepage info information interest interests " +
    "introduction journal keywords limitations material materials method methods note notes of " +
    "orcid original paper participants procedure references regular research results " +
    "review statement statistical study summary supporting the";
  function vocabulary(pages) {
    let words = null;
    return (word) => {
      if (!words) {
        words = new Map(headings.split(" ").map((w) => [w, 1]));
        const add = (w) => words.set(w, (words.get(w) || 0) + 1),
          names = new Map();
        for (const { text } of pages)
          for (const w of text.match(/\p{L}{2,}/gu) || [])
            if (/\p{Ll}/u.test(w)) add(w.toLowerCase());
            else names.set(w, (names.get(w) || 0) + 1);
        // "EEG" and "HTTP" are words as well, but "KN" and "WLED" are not.
        for (const [w, n] of names)
          if (n > 2 && w.length > 2) add(w.toLowerCase());
      }
      return words.get(word) || 0;
    };
  }
  // The places of the spaces in such a line that divide a word.
  function apart(t, words) {
    const from = t.match(/^\d[\d.]*\s+(?:\|\s+)?/)?.[0].length || 0,
      name = t.slice(from).trimEnd(),
      parts = name.split(/\s+/),
      // "j o u r n a l h o m e p a g e : w w w . e l s e v i e r . c o m"
      single =
        parts.length > 7 &&
        parts.filter((p) => p.length === 1).length > parts.length * 0.9 &&
        /^[\p{Script=Latin}\s.:/&,-]+$/u.test(name);
    if (
      !single &&
      (parts.length < 4 ||
        !/^[\p{Lu}\d\s&,:/’'()\-]+$/u.test(name) ||
        name.replace(/\s/g, "").length > parts.length * 2.7)
    )
      return [];
    const found = [];
    let count = 0,
      longest = 0;
    if (single)
      for (const { index } of name.matchAll(/ (?=[.:/])|(?<=[./]) /g))
        found.push(from + index);
    for (const m of name.matchAll(/\p{L}(?: *\p{L})*/gu)) {
      const at = [...m[0].matchAll(/\p{L}/gu)].map(({ index }) => index),
        all = at.map((k) => m[0][k].toLowerCase()).join("");
      // As few words as possible, and rather those that are used often.
      const best = [{ cost: 0, words: 0 }];
      for (let end = 1; end <= all.length; end++)
        for (let start = Math.max(0, end - 24); start < end; start++) {
          if (!best[start] || (start && at[start] === at[start - 1] + 1))
            continue;
          const word = all.slice(start, end),
            often = word.length > 1 ? words(word) : word === "a" ? 1 : 0;
          if (!often) continue;
          const cost = best[start].cost + 1 + 0.2 / often;
          if (!best[end] || cost < best[end].cost)
            best[end] = { cost, words: best[start].words + 1, start };
        }
      let end = all.length;
      // An address has words of its own.
      const known = !!best[end];
      if (!known && single) best[end] = { words: 1, start: 0 };
      if (!best[end]) return [];
      count += best[end].words;
      const starts = new Set();
      for (; end; end = best[end].start) {
        starts.add(best[end].start);
        if (known) longest = Math.max(longest, end - best[end].start);
      }
      for (let k = 1; k < at.length; k++)
        if (!starts.has(k))
          for (let n = at[k - 1] + 1; n < at[k]; n++)
            found.push(from + m.index + n);
    }
    // The letters of a formula are no words.
    return count <= parts.length / 2 && longest > 3 ? found : [];
  }
  const without = (t, places) =>
    [...places].reverse().reduce((s, k) => s.slice(0, k) + s.slice(k + 1), t);
  // "Appendix A Proofs" is only "A Proofs" in the list of the PDF.
  const key = (s) => compact(strip(s.replace(/^appendix\s+(?=[A-Z]\b)/i, "")));
  function level(title) {
    const pre = title.match(prefix)?.[1] || "";
    if (/^[IVXLCDM]+-/.test(pre)) return /\d$/.test(pre) ? 2 : 1;
    if (/^\d/.test(pre))
      return Math.min(4, pre.replace(/\D+$/, "").split(/[-–－.]/).length - 1);
    if (/^[A-Z]\.\d/.test(pre)) return Math.min(4, pre.split(".").length - 1);
    return /^(?:[A-Z][.)]|[（(]|第.+[節节])/.test(pre) ? 1 : 0;
  }
  // Numbers tell the level of a heading better than the PDF's own list does.
  // In Chinese papers the way of counting changes with every level.
  const ways = [
    /^第\s*[^\s章編编篇]{1,4}\s*[章編编篇]/u,
    /^第\s*[^\s節节]{1,4}\s*[節节]/u,
    /^[壹貳贰參叁参肆伍陸陆柒捌玖拾]{1,3}\s*[、.]/u,
    /^[一二三四五六七八九十]{1,3}\s*[、.]/u,
    /^\(\s*[一二三四五六七八九十]{1,3}\s*\)/u,
    /^\d{1,2}(?!\d|\.\d)/u,
    /^\d{1,2}\.\d{1,2}(?!\d|\.\d)/u,
    /^(?:\d{1,2}\.){2}\d{1,2}(?!\d|\.\d)/u,
    /^(?:\d{1,2}\.){3}\d{1,2}/u,
    /^\(\s*\d{1,2}\s*\)\s*\p{Script=Han}/u,
  ];
  const wayOf = (title) => {
    // Some printers put gaps into their numbers, as in "1. 1", and others write
    // "2-1" and "2-1.1".
    const t = title
      .normalize("NFKC")
      .replace(/(?<=\d)\s?\.\s?(?=\d)/g, ".")
      .replace(
        /^\d{1,2}(?:\s?[-–.]\s?\d{1,2})+(?=\s*[「《]?\p{Script=Han})/u,
        (number) => number.replace(/\s?[-–]\s?/g, "."),
      );
    return ways.findIndex((re) => re.test(t));
  };
  // "拾貳" is 12, and so is the last number of "3.12".
  const signs = [
    "一二三四五六七八九十",
    "壹貳參肆伍陸柒捌玖拾",
    "壹贰叁肆伍陆柒捌玖拾",
  ];
  function countOf(title) {
    const t = title.normalize("NFKC").trim(),
      number = t.match(/^\(?\s*(?:\d{1,2}\s?[-–.]\s?)*(\d{1,2})/)?.[1];
    if (number) return Number(number);
    const all = [
      ...(t.match(/^(?:第|\()?\s*([^\s、.)章節节編编篇]+)/u)?.[1] || ""),
    ].map((c) => Math.max(...signs.map((row) => row.indexOf(c))) + 1);
    return all.length < 2
      ? all[0] || 0
      : all[0] === 10
        ? 10 + all[1]
        : all[0] * 10 + (all[2] || 0);
  }
  function levels(rows) {
    // "I." and "V." are numbers next to "II." and "IV.", and letters elsewhere.
    if (rows.some((r) => /^(?:II|IV)[.)]\s/.test(r.title) && !r.depth)) {
      let last = "";
      for (const r of rows) {
        const sign = r.title.match(/^([A-Z])[.)]\s/)?.[1];
        if (/^[IVX]$/.test(sign) && last !== { I: "H", V: "U", X: "W" }[sign])
          r.depth = 0;
        else if (sign) last = sign;
      }
    }
    const own = rows.map((r) => wayOf(r.title)),
      chinese = own.some((n) => (n >= 0 && n < 5) || n === 9),
      // What a paper counts its first chapter with stands above the rest.
      first = own.find((n) => n > 1),
      order = first > 4 && first < 9 ? [0, 1, 5, 6, 7, 8, 2, 3, 4, 9] : null,
      used = (order || ways.map((_, n) => n)).filter((n) => own.includes(n));
    for (const [k, r] of rows.entries())
      if (chinese && own[k] >= 0) r.depth = Math.min(4, used.indexOf(own[k]));
      else if (/^(?:\d{1,2}|[A-Z])\.\d/.test(r.title)) r.depth = level(r.title);
    return rows;
  }
  function locate(lines, text) {
    let cursor = 0;
    for (const l of lines) {
      const part = l.t.replace(/-$/, "");
      if (!part) continue;
      const start = text.indexOf(part, cursor);
      if (start < 0) continue;
      l.s = start;
      cursor = start + part.length;
    }
    return { text, lines: lines.filter((l) => l.s != null) };
  }
  // Signs that stand one below the other are read like a line that runs down.
  // The height of such a piece is its length, and its place is above the middle.
  function lying(item) {
    const m = item.transform;
    if (item.dir !== "ttb" || !m) return item;
    const size = item.width || Math.hypot(m[0], m[1]),
      x = m[4] - (Math.abs(m[1]) > Math.abs(m[0]) ? size : size / 2);
    return {
      ...item,
      dir: "ltr",
      width: item.height,
      height: size,
      transform: [0, -size, size, 0, x, m[5]],
    };
  }
  // Word writes the signs of two of its fonts with private numbers, which nobody
  // can read, find or translate: Greek letters and the signs of mathematics
  // ("Symbol"), and the marks in front of list items ("Wingdings").
  const greek =
      "!∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼",
    maths =
      "€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪?⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭",
    marks = new Map(
      Object.entries({
        "☞": [0x46],
        "●": [0x6c],
        "■": [0x6e],
        "□": [0x6f, 0x70, 0xa8],
        "❑": [0x71],
        "❒": [0x72],
        "◆": [0x73, 0x74, 0x75, 0x77],
        "❖": [0x76],
        "•": [0x9e, 0x9f, 0xb7],
        "○": [0x6d, 0xa1, 0xa2],
        "◉": [0xa4],
        "▪": [0xa7],
        "★": [0xab],
        "➢": [0xd8],
        "➤": [0xdc],
        "→": [0xe0],
        "➔": [0xe8],
        "⇨": [0xf0],
        "✗": [0xfb],
        "✓": [0xfc],
        "☒": [0xfd],
        "☑": [0xfe],
      }).flatMap(([sign, all]) => all.map((code) => [code, sign])),
    ),
    // Dots and a few more signs of Word's formulas ("MT Extra"). Some of their
    // numbers are letters that nobody writes in Greek.
    dots = new Map(
      Object.entries({
        "⋂": 0x49,
        "…": 0x4b,
        "⋯": 0x4c,
        "⋮": 0x4d,
        "⋰": 0x4e,
        "⋱": 0x4f,
        "∥": 0x50,
        "∵": 0x51,
        "⋃": 0x55,
        "≻": 0x66,
        ℏ: 0x68,
        ℓ: 0x6c,
        "∓": 0x6d,
        "≺": 0x70,
      }).map(([sign, code]) => [code, sign]),
    ),
    secret = /[\uf021-\uf0fe]/;
  // The same marks stand for something else in the other font. They come at the
  // beginning of a line, with a gap behind them.
  function spelled(items, listed, dotted) {
    const own = items.filter((item) => item.transform && secret.test(item.str));
    if (!own.length) return items;
    const signs = items
      .map((item) => item.str || "")
      .join("")
      .replace(/\s/g, "");
    const place = ({ transform: m, width = 0, height }) => ({
        x: m[4],
        y: m[5],
        end: m[4] + width,
        size: Math.abs(height || m[3]) || 10,
      }),
      words = items.filter((item) => item.transform && item.str?.trim()),
      opens = (item) => {
        const a = place(item),
          line = words
            .filter((o) => o !== item)
            .map(place)
            .filter((o) => Math.abs(o.y - a.y) < a.size * 0.4),
          next = Math.min(...line.map((o) => o.x).filter((x) => x > a.x));
        return (
          item.str.trim().length === 1 &&
          marks.has(item.str.trim().charCodeAt(0) - 0xf000) &&
          !line.some((o) => o.x < a.x && o.end > a.x - a.size * 3) &&
          next - a.end > a.size * 0.3 &&
          next - a.end < a.size * 5
        );
      };
    for (const font of new Set(own.map((item) => item.fontName))) {
      const all = own.filter((item) => item.fontName === font);
      if (all.every(opens)) listed.add(font);
      else if (
        all.some(({ str }) =>
          [...str].some(
            (c) => secret.test(c) && !marks.has(c.charCodeAt(0) - 0xf000),
          ),
        )
      )
        listed.delete(font);
      const text = all.map(({ str }) => str).join("");
      if (
        [...text].some(
          (c) => secret.test(c) && !dots.has(c.charCodeAt(0) - 0xf000),
        )
      )
        dotted.delete(font);
      else if (
        /[\uf049\uf04b\uf04d-\uf04f\uf055]/.test(text) ||
        (text.includes("\uf04c") &&
          /\uf04c\uf04c|[,，+]\uf04c[,，+]/.test(signs))
      )
        dotted.add(font);
    }
    return items.map((item) =>
      own.includes(item)
        ? {
            ...item,
            str: item.str.replace(/[\uf021-\uf0fe]/g, (c) => {
              const code = c.charCodeAt(0) - 0xf000;
              return (
                (dotted.has(item.fontName) && dots.get(code)) ||
                // No text has these two of the Greek font.
                ((listed.has(item.fontName) ||
                  code === 0x6f ||
                  code === 0xa7) &&
                  marks.get(code)) ||
                (code < 0x7f ? greek[code - 0x21] : maths[code - 0xa0]) ||
                c
              );
            }),
          }
        : item,
    );
  }
  // Tables and whole pages can be printed sideways. Their lines are looked at
  // the way they are read. Sentences tell more than the words of a drawing.
  function upright(items) {
    const all = [0, 0, 0, 0];
    for (const { str, transform: m } of items)
      if (str?.trim() && m)
        all[
          Math.abs(m[1]) > Math.abs(m[0])
            ? m[1] > 0
              ? 1
              : 3
            : m[0] < 0
              ? 2
              : 0
        ] += str.length ** 2;
    return all.indexOf(Math.max(...all));
  }
  function turnedBox([a, b, c, d], turn) {
    return turn % 2
      ? [0, 0, d - b, c - a]
      : turn
        ? [0, 0, c - a, d - b]
        : [a, b, c, d];
  }
  function turnedItem(item, [a, b, c, d], turn) {
    const m = item.transform;
    if (!turn || !m) return item;
    const [x, y] =
      turn === 1
        ? [m[5] - b, c - m[4]]
        : turn === 2
          ? [c - m[4], d - m[5]]
          : [d - m[5], m[4] - a];
    const way = [
      [m[1], -m[0]],
      [-m[0], -m[1]],
      [-m[1], m[0]],
    ][turn - 1];
    return { ...item, transform: [way[0], way[1], m[2], m[3], x, y] };
  }
  function pageData(items, box = [0, 0, 0, 0], existing, turn = 0) {
    if (turn) {
      items = items.map((item) => turnedItem(item, box, turn));
      box = turnedBox(box, turn);
    }
    const text =
      existing ??
      tidy(
        items
          .map((x) => (x.str || "") + (x.hasEOL ? "\n" : " "))
          .join("")
          .replace(/-\n/g, ""),
      );
    let line = null,
      // The space in the PDF in front of the next piece: 0 is none, 1 is one
      // without any width, which PDF.js also gives where the PDF has none.
      space = 2;
    const lines = [];
    const wide = ({ str, width, height, transform: m }) =>
      str.trim() || width > Math.abs(height || m?.[3] || 0) * 0.05 ? 2 : 1;
    const push = () => {
      if (line && (line.t = tidy(line.t))) lines.push(line);
      line = null;
    };
    for (const item of items) {
      const word = item.str && tidy(item.str);
      if (/^\s/.test(item.str || "")) space = Math.max(space, wide(item));
      if (word) {
        const m = item.transform,
          size = Math.abs(item.height || m?.[3] || 0),
          y = m?.[5],
          x = m?.[4];
        if (
          line &&
          y != null &&
          (Math.abs(y - line.baseline) > Math.max(2, size * 0.52) ||
            x < line.x - 6 ||
            // The first label of a figure can start where the heading did.
            (word.length > 3 &&
              x < line.end - Math.max(32, size * 4) &&
              Math.abs(y - line.baseline) > size * 0.2) ||
            x - line.end > Math.max(32, size * 4))
        )
          push();
        if (!line)
          line = {
            t: "",
            runs: [],
            size,
            font: item.fontName,
            x,
            baseline: y,
            y:
              box[3] > box[1] && y != null
                ? Math.max(
                    0,
                    Math.min(1, (box[3] - y - size) / (box[3] - box[1])),
                  )
                : null,
          };
        if (
          line.t &&
          !line.change &&
          line.font !== item.fontName &&
          word.length > 2
        )
          line.change = line.t.length;
        line.t += (line.t ? " " : "") + word;
        line.end = x + (item.width || 0);
        // Where each piece stands in the line and on the paper.
        line.runs.push({
          at: line.t.length - word.length,
          n: word.length,
          x,
          y,
          end: line.end,
          size,
          font: item.fontName,
          // 1 is text that runs up the page, and 3 is text that runs down.
          turned: !!m && Math.abs(m[1]) > Math.abs(m[0]) && (m[1] > 0 ? 1 : 3),
          space,
        });
        space = 0;
      }
      if (/\s$/.test(item.str || "")) space = Math.max(space, wide(item));
      if (item.hasEOL) space = 2;
      if (item.hasEOL) push();
    }
    push();
    return { ...locate(lines, text), box };
  }
  function plain(raw, saved = tidy(raw)) {
    const lines = [];
    let blank = false;
    for (const line of raw.split(/\r?\n/)) {
      const t = tidy(line);
      if (!t) {
        blank = true;
        continue;
      }
      lines.push({ t, y: null, size: 0, blankBefore: blank });
      blank = false;
    }
    return locate(lines, saved);
  }
  // The text of a Chinese paper has several fonts in every line: one for letters
  // and numbers, and one or more for the many Chinese signs. Here they become a
  // single one, so that only headings and other special lines stand out.
  function oneFont(pages) {
    const lines = pages.flatMap((p) => p.lines).filter((l) => l.runs?.length),
      all = lines.map((l) => l.t).join(""),
      add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
    if (all.match(/\p{Script=Han}/gu)?.length > all.length * 0.15 !== true)
      return;
    const { size } = stats(pages),
      fonts = new Map(),
      parts = new Map();
    let sum = 0;
    const long = lines.filter(
      (l) => Math.abs(l.size - size) < size * 0.03 && l.t.length > 24,
    );
    for (const l of long)
      for (const r of l.runs) {
        add(fonts, r.font, r.n);
        add(parts, r.font, 1);
        sum += r.n;
      }
    const usual = [...fonts]
        .sort((a, b) => b[1] - a[1])
        .filter(([, n]) => n > sum * 0.03)
        .map(([font]) => font),
      kin = new Set(usual);
    // The rarer signs of a font are in a second one, which has single signs.
    for (const [font, n] of fonts)
      if (
        n < parts.get(font) * 2.5 &&
        long.every(
          (l) =>
            !l.runs.some((r) => r.font === font) ||
            l.runs.some((r) => usual.includes(r.font)),
        )
      )
        kin.add(font);
    for (const l of lines) {
      for (const r of l.runs) if (kin.has(r.font)) r.font = usual[0];
      l.font = l.runs[0].font;
      delete l.change;
      const other = l.runs.find((r) => r.font !== l.font && r.n > 2);
      if (other) l.change = other.at - 1;
    }
  }
  function stats(pages) {
    const sizes = new Map(),
      fonts = new Map(),
      edges = new Map();
    const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
    for (const { lines } of pages) {
      const edge = new Set();
      for (const l of lines) {
        add(sizes, Math.round(l.size * 2) / 2, weight(l.t));
        add(fonts, l.font, weight(l.t));
        if (l.y != null && (l.y < 0.086 || l.y > 0.91))
          edge.add(compact(l.t.replace(/\d+/g, "")));
      }
      for (const k of edge) add(edges, k, 1);
    }
    const most = (m) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { size: most(sizes) || 0, font: most(fonts), edges };
  }
  // An appendix can have a type of its own for all of its text.
  function textFont(lines, size) {
    const fonts = new Map();
    let all = 0;
    for (const l of lines)
      if (Math.abs(l.size - size) < size * 0.03) {
        all += l.t.length;
        fonts.set(l.font, (fonts.get(l.font) || 0) + l.t.length);
      }
    const [font, n] = [...fonts].sort((a, b) => b[1] - a[1])[0] || [];
    return all > 1200 && n > all * 0.6 ? font : undefined;
  }
  // Where the type of the text begins in a line that starts in another one. A
  // bracket belongs to the words in front of it: "1. 合作開發 (HYBRID)".
  function turning(line, usual) {
    const { runs = [], t } = line;
    let at = line.change;
    if (!at || usual.has(line.font)) return at;
    for (;;) {
      const run = runs.find((r) => r.at >= at);
      if (!run) return 0;
      const before = t.slice(0, run.at),
        open = Math.max(before.lastIndexOf("("), before.lastIndexOf("（"));
      if (open >= 0 && !/[)）]/.test(before.slice(open))) {
        const end = t.slice(run.at).search(/[)）]/);
        if (end < 0) return usual.has(run.font) ? run.at : 0;
        const next = runs.find((r) => r.at > run.at + end);
        if (!next) return run.at + end + 1 < t.trimEnd().length ? run.at : 0;
        at = next.at;
      } else if (usual.has(run.font)) return run.at;
      else at = run.at + 1;
    }
  }
  function detect(pages) {
    const body = stats(pages),
      words = vocabulary(pages);
    const found = [];
    // An appendix has letters for its chapters: "A", "A.1", "Appendix B".
    const appended =
      /^(?:(?:appendix|appendices|supplement\w*)\b|附[錄录]|[A-Z](?:\.\d{1,2})*\.?\s+\p{Lu}[\p{L}-]{2})/iu;
    let references = false,
      behind = false;
    pages.forEach(({ lines, text }, i) => {
      const contents =
        lines.filter((l) => /[.…·]{2,}\s*\d+$/.test(l.t)).length >= 3;
      if (contents) return;
      const usual = new Set([body.font, textFont(lines, body.size)]);
      for (const [n, l] of lines.entries()) {
        let title = l.t;
        if (
          l.y != null &&
          (l.y < 0.086 || l.y > 0.91) &&
          body.edges.get(compact(title.replace(/\d+/g, ""))) > 1
        )
          continue;
        if (
          /\.{2,}|…{2,}/.test(title.slice(0, 80)) ||
          /^(\[?\d{4}\]?[\s.])|(?:^doi\b|^https?:|@|©)/i.test(
            title.slice(0, 70),
          )
        )
          continue;
        // A line of wide letters is a title as a whole.
        const gaps = apart(title, words),
          whole = without(title, gaps),
          number = whole.match(prefix)?.[0] || "",
          turn = gaps.length ? 0 : turning(l, usual);
        let name = strip(whole);
        const front = !gaps.length && name.match(inline);
        const first = front?.[1];
        const rest = first && name.substring(first.length);
        // Inline abstracts and run-in headings usually have a dash, colon or a font change.
        if (
          first &&
          !/^\p{Ll}/u.test(first) &&
          (/^\s*[:：.—–−．。-]/.test(rest) ||
            l.change === number.length + first.length ||
            (/^(abstract|summary|摘\s*要)$/i.test(first) &&
              i < 2 &&
              /^\s+[\p{Lu}“(\u3400-\u9fff]/u.test(rest)))
        ) {
          title = number + first;
          name = first;
        } else if (
          turn &&
          turn <= 82 &&
          /\p{L}.*[.:：]$/u.test(title.slice(0, turn).trimEnd()) &&
          !usual.has(l.font) &&
          // "(三)、整個：新興程度、強調用法" is one heading in two types.
          !(
            /\p{Script=Han}/u.test(number + name[0]) &&
            number &&
            title.length < 32 &&
            !/[。，；]/u.test(title)
          )
        ) {
          title = title.slice(0, turn).trimEnd();
          name = strip(title);
        } else if (
          turn &&
          turn <= 82 &&
          !usual.has(l.font) &&
          usual.has(l.runs?.find((r) => r.at >= turn)?.font)
        ) {
          // "Pre-training data The procedure uses": only the first words are
          // the heading. A word in italics within a sentence is none.
          const words = title.slice(0, turn).trimEnd();
          if (
            /^(?:key\s*words?|index terms|關鍵[字詞]|关键[字词])/i.test(words)
          )
            continue;
          if (/^[:：.—–-]?\s*[\p{Lu}\d“]/u.test(title.slice(turn).trim())) {
            title = words;
            name = strip(title);
          } else if (!number) continue;
        }
        // "2.2. Study Design. As a proxy": the number tells that it is one.
        if (
          /^\d{1,2}(?:\.\d{1,2})+\.?\s/.test(title) &&
          title.length < l.t.length &&
          title === l.t.slice(0, turn).trimEnd()
        )
          title = title.replace(/[.．]$/, "");
        name = name.replace(/[:：.。]$/, "").trim();
        // PDF.js puts a space behind the first letter of a word in small caps.
        let norm = name
          .replace(/^[*∗]\s*/u, "")
          .replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/gu, "$1")
          .replace(/(?<!\p{L})(\p{Lu}) (?=\p{Lu}{2})/gu, "$1");
        // "Refe rences": some programs put spaces into the words.
        const solid = norm.replace(/\s/g, ""),
          torn =
            /^[a-z]{6,}$/i.test(solid) &&
            title.length >= l.t.trimEnd().length &&
            !named(norm) &&
            named(solid);
        if (torn) norm = solid;
        const known = named(norm);
        const big = body.size > 0 && l.size >= body.size * 1.1;
        const styled =
          (l.font && !usual.has(l.font) && l.size >= body.size * 0.97) || big;
        const caps =
          /^[\p{Lu}\s&:,/\d’'()\-]{4,}$/u.test(name) && /\p{Lu}{2}/u.test(name);
        // In the list of references only a whole line can be a heading.
        const extra =
          references &&
          styled &&
          (appended.test(title) || /^supportinginformation$/i.test(solid));
        if (references && !big && title.length < l.t.length - 1) continue;
        const terse =
          name.length <= 88 &&
          name.split(/\s+/).length <= 12 &&
          /[\p{L}]{2}/u.test(name);
        if (
          (!known && !terse) ||
          /^(?:(?:fig(?:ure)?\.?|f ?i ?g ?u ?r ?e|table|t ?a ?b ?l ?e|scheme|algorithm|equation|box|圖|表)\s*\d|(?:H|RQ\s?)\d{1,2}[a-z]?\b)/i.test(
            name,
          )
        )
          continue;
        // "90 年代後期", "5 位受訪者": no number of a chapter.
        if (
          /^[\d０-９–-]+\s*$/u.test(number) &&
          (Number(number.normalize("NFKC")) > 40 ||
            (!styled &&
              /^(?:年(?![齡龄級级])|月|日(?![常本誌志])|世[紀纪]|[週周天次倍歲岁秒元萬万億亿%％]|小[時时]|分(?:[鐘钟]|之)|人(?![機机際际工因類类])|位(?![置移])|名(?![詞词稱称])|[個个](?!案|人|[別别])|[項项](?!目)|[種种](?!族)|篇|所(?!得|有)|家(?!庭|[長长]|族)|件|份|[題题](?!目)|[組组](?![織织成合]))/u.test(
                name,
              )))
        )
          continue;
        // "… across / participants (54). During the …": a word of a sentence.
        if (
          known &&
          !number &&
          !styled &&
          /^\p{Ll}/u.test(name) &&
          !/^(?:abstract|summary|references|introduction)$/i.test(norm)
        )
          continue;
        if (!known) {
          if (
            (references && !big && !extra) ||
            (!i && !number && !found.length && n < 5) ||
            /[.?!。;；,，]$|\(\d{4}\)|\b(?:et al|pp|vol)\.|^www\./i.test(
              title,
            ) ||
            // "2.1 Data, tools and measures", but no names and no sentences.
            (/[,;]\s/.test(title.replace(/[（(][^()（）]*[)）]/gu, "")) &&
              !(
                found.length &&
                !/(?<!\p{L})\p{Lu}\.[\s,]|\d,|,\s(?:we|the|it|this|which|that)\s/iu.test(
                  name,
                ) &&
                (number ? styled && /\s$/.test(number) : big && !references)
              )) ||
            /^(?:and|or|of|as|from|with|to|for|in|by|at|using|on|we|the)\s/.test(
              name,
            ) ||
            !(
              /^[\p{Lu}\p{Lt}\u3400-\u9fff]/u.test(name) ||
              (number && /^[「『《〈][^」』》〉]*\p{Script=Han}/u.test(name))
            ) ||
            (l.size && body.size && l.size < body.size * 0.94)
          )
            continue;
          if (number) {
            if (
              !styled &&
              !caps &&
              ((/^\d+[.)]\s/.test(number) && name.split(" ").length > 7) ||
                /^(\d+\s+)(?:Hz|ms|cm|mm|participants|seconds|min|years)\b/i.test(
                  title,
                ))
            )
              continue;
          } else if (!caps && !styled) continue;
          if (
            !number &&
            !big &&
            !caps &&
            !l.change &&
            // "Study 2: Replication" is a heading in spite of its colon.
            !/^(?:(?:task|step|phase|stage|part|case|study|experiment|question|hypothesis)\s*#?\d{1,2}\s*:|appendix\s+[A-Z\d]\b)/i.test(
              name,
            ) &&
            /[.?:]\s|\d{3,}|\b(?:university|college|institute|copyright|department)\b/i.test(
              name,
            )
          )
            continue;
          if (!number && l.y != null && (l.y > 0.94 || l.y < 0.035)) continue;
        }
        if (
          namesOf(norm).some((t) =>
            sources.test(t.replace(/(?<=\p{Script=Han})\s/gu, "")),
          )
        )
          references = true;
        if (/^(appendix|appendices|附錄|附录)/i.test(norm) || extra)
          ((references = false), (behind = true));
        const s = l.s;
        // The text has no hyphen where a word is divided at the end of the line.
        if (/[^\s][-\u2010]$/.test(title) && !text.startsWith(title, s))
          title = title.slice(0, -1);
        if (!text.startsWith(title, s)) continue;
        const depth = number
          ? behind && /^[A-Z][.)]?\s/.test(number)
            ? 0
            : level(gaps.length ? whole : title)
          : /^(?:participants|materials|procedure|stimuli|measures|apparatus|data (?:analysis|collection)|statistical analysis|受試者|參與者|資料分析)$/i.test(
                norm,
              )
            ? 1
            : 0;
        found.push({
          title: torn ? number + norm : gaps.length ? whole : title,
          i,
          s,
          e: s + title.length,
          depth,
          y: l.y,
        });
      }
    });
    return frontHeading(pages, found).sort((a, b) => a.i - b.i || a.s - b.s);
  }
  // Some publishers position the end of the byline and ABSTRACT on the same
  // baseline. PDF.js can deliver both (even the first sentence) as one item.
  function frontHeading(pages, rows) {
    for (const [i, p] of pages.slice(0, 2).entries()) {
      const maybe = rows.find(
        (r) =>
          r.i === i &&
          /^(?:abstract|(?:中文|論文|论文|內容|内容)?摘要)$/i.test(
            key(r.title),
          ),
      );
      if (maybe?.s >= 0 && maybe.e > maybe.s) break;
      const re =
        /(?:\babstract\b|\ba(?:\s+b\s+s\s+t\s+r\s+a\s+c\s+t)\b|摘\s*要|(?<=[\p{Ll}\d])Abstract(?=\s*[:：—.–-]))/giu;
      const text = p.text.slice(0, 4800);
      for (const m of text.matchAll(re)) {
        const s = m.index,
          e = s + m[0].length,
          after = text.slice(e);
        const line = p.lines.find((l) => l.s <= s && s < l.s + l.t.length);
        const startsLine = s === line?.s;
        const byline =
          /(@|university|college|department|institute|laboratory|[A-Z][\p{Ll}]+\s+[A-Z][\p{Ll}]+|大學|研究所)/u.test(
            text.slice(Math.max(0, s - 450), s),
          );
        // The drawing on the first page of some journals has a name like it.
        if (/\b(?:graphical|visual)\s*$/i.test(text.slice(0, s))) continue;
        const punct = /^\s*[:：—–.。-]/.test(after);
        const separated = /\s/.test(m[0]) || m[0].startsWith("摘");
        if (
          !startsLine &&
          !punct &&
          !separated &&
          !(
            byline &&
            /^(?:Abstract|ABSTRACT)$/.test(m[0]) &&
            /^\s+[\p{Lu}“(\u3400-\u9fff]/u.test(after)
          )
        )
          continue;
        if (
          !punct &&
          !separated &&
          !byline &&
          line?.t.length > m[0].length &&
          /^\s+\p{Ll}/u.test(after)
        )
          continue;
        if (i > 0 && !startsLine && !punct) continue;
        const title = separated
          ? m[0].startsWith("摘")
            ? "摘要"
            : "Abstract"
          : m[0];
        rows = rows.filter(
          (r) => r !== maybe && !(r.i === i && r.s < e && r.e > s),
        );
        rows.push({ title, i, s, e, y: line?.y ?? null, depth: 0 });
        return rows;
      }
    }
    return rows;
  }

  // Find publisher boxes in PDF coordinates. A bare word such as "funding"
  // inside a sentence is not enough. Require a field label or a printed heading.
  const publicationLabel =
    /(?:special (?:collection|issue) editors?|(?:action|handling|academic|associate|guest|review) editors?|edited by|orcid(?:\s+i[dD]s?)?|acknowledg(?:e)?ments?|funding(?: sources?| information| statement)?|financial support|(?:open science |financial |author )?disclosures?(?: statement)?|(?:open access |creative commons )?licen[cs]e|open access statement|contact information|(?:author )?correspondence(?: information)?|corresponding authors?|authors?['’]? (?:notes?|contributions?(?: statements?)?|declarations?)|declaration of (?:competing|conflicting) interests?|conflicts? of interests?(?: statement)?|competing interests?|(?:research )?data (?:and (?:materials|code) )?availability(?: statement)?|致謝|致谢|利益衝突(?:聲明)?|利益冲突(?:声明)?|經費來源|資助聲明|通訊作者|聯絡資訊|開放取用授權)/iu;
  function publicationRanges(
    page,
    sections,
    i,
    breaks,
    from = 0,
    to = page.text.length,
  ) {
    const { text, lines } = page;
    const starts = new Map(lines.map((l) => [l.s, l]));
    const fields = [];
    const markers = new RegExp(
      "(?<![\\p{L}\\p{N}])(" + publicationLabel.source + ")(?=\\s|[:：—–]|$)",
      "giu",
    );
    for (const match of text.matchAll(markers)) {
      const s = match.index,
        after = s + match[0].length;
      if (s < from || s >= to) continue;
      const line = starts.get(s);
      const colon = text.slice(after, after + 8).match(/^\s*[:：—–]\s*/)?.[0];
      const alone =
        line &&
        line.t.replace(/[\s:：.。—–]+$/u, "").toLowerCase() ===
          match[0].toLowerCase();
      const before = text.slice(0, s).trimEnd();
      const addressed =
        /^correspondence$/i.test(match[0]) &&
        /^\s+(?:concerning (?:this|the) (?:article|paper|study|work) )?should be (?:addressed|sent) to\b/iu.test(
          text.slice(after, after + 120),
        ) &&
        /@/.test(text.slice(after, after + 640));
      if (!alone && !colon && !addressed) continue;
      if (
        !line &&
        before &&
        !/[.。!！?？;；/)\]\d]$/u.test(before) &&
        !/^(?:special |orcid|action editor|open (?:access|science)|contact information)/iu.test(
          match[0],
        )
      )
        continue;
      if (
        !alone &&
        /^(?:funding|licen[cs]e|disclosure|correspondence)$/iu.test(match[0]) &&
        !/^\p{Lu}/u.test(match[0]) &&
        before &&
        !/[.?!]$/u.test(before)
      )
        continue;
      fields.push({
        s,
        body: after + (colon?.length || 0),
        label: match[0],
        line,
      });
    }
    if (!fields.length) return [];
    const bounds = new Set(breaks);
    const chapters = sections.filter(
      (r) =>
        r.i === i &&
        r.s >= 0 &&
        !fields.some((f) => r.s >= f.s && r.s < f.body),
    );
    const result = [];
    for (const [n, f] of fields.entries()) {
      const next = fields[n + 1]?.s ?? to;
      let e = Math.min(next, to);
      for (const row of chapters) {
        if (
          row.s >= f.body &&
          row.s < e &&
          !/^(?:email|e-mail|the (?:study|data|preregistered))\b/i.test(
            row.title,
          )
        )
          e = row.s;
      }
      const raw = text.slice(f.body, e);
      // These often terminate a floating first-page box, even if the next
      // line is in another column, in the middle of a body sentence.
      const contact = /contact|correspond|通訊|聯絡/i.test(f.label);
      const mail =
        contact &&
        raw.match(
          /[\w.+-]+@\s*[\w-]+(?:\s*\.[\w-]+)*\s*\.[A-Za-z]{2,12}\b[.)]?/,
        );
      const identifiers = /^orcid/i.test(f.label);
      const links = /open science|availability/i.test(f.label);
      const license = /licen[cs]e|open access/i.test(f.label);
      const endings = identifiers
        ? [...raw.matchAll(/\d{4}[-–]\d{4}[-–]\d{4}[-–]\d{3}[\dX][.)]*/gi)]
        : links
          ? [...raw.matchAll(/https?:\/\/[^\s]+/gi)]
          : [];
      const last = endings.at(-1);
      const knownEnd =
        mail ||
        (last && (identifiers || /\b(?:available|osf\.io)\b/i.test(raw))
          ? last
          : null);
      if (knownEnd) e = f.body + knownEnd.index + knownEnd[0].length;
      else {
        // Stop at completed statements, not initials, wrapped addresses,
        // or individual lines of a licence. Never sweep up the rest of a page.
        for (const stop of raw.matchAll(
          /[。！？]|[.!?](?:[”’"')\]]*)(?=\s|$)/gu,
        )) {
          const end = stop.index + stop[0].length;
          const left = raw.slice(0, end),
            right = raw.slice(end).trimStart();
          if (
            !right ||
            /(?:\b[A-Z]|\bet al|\be\.g|\bi\.e|\bDr|\bProf|\bSt|\bNo|\bMr|\bMs|\bJr)\.$/.test(
              left,
            )
          )
            continue;
          if (contact && /^(?:e-?mail|tel|fax)\b/i.test(right)) continue;
          if (
            license &&
            /^(?:this (?:licen[cs]e|article|work)|the (?:licen[cs]e|author|images|original)|no derivative|you (?:may|must|are)|to view|https?:|creative commons|use,|any (?:use|reproduction)|if (?:you|material)|provided )/i.test(
              right,
            )
          )
            continue;
          if (
            /^(?:(?:the )?(?:funders? (?:had|did|were)|authors? (?:declare|disclose|thank|report|acknowledge)|(?:data|materials|study materials|preregistered design|code|datasets?) (?:are|is) (?:publicly )?available)\b|we (?:also )?(?:thank|acknowledge)|this (?:study|research|work) was (?:funded|supported))/i.test(
              right,
            )
          )
            continue;
          e = f.body + end;
          break;
        }
        // When an unpunctuated block has no reliable end, use typography
        // and blank lines. Preserve lowercase continuations within a field.
        for (const l of lines) {
          if (l.s <= f.body || l.s >= e || !bounds.has(l.s)) continue;
          const prefix = text.slice(f.body, l.s).trimEnd();
          if (!prefix || /[,;:，；：-]$/u.test(prefix)) continue;
          if (
            (f.line?.size && l.size > f.line.size * 1.16) ||
            (l.blankBefore &&
              /^(?:we |our |in (?:this|the) |these |participants? |results? |the present )/i.test(
                l.t,
              ))
          ) {
            e = l.s;
            break;
          }
        }
      }
      e = f.s + text.slice(f.s, e).trimEnd().length;
      if (e > f.s) result.push({ s: f.s, e });
    }
    return result;
  }
  function bodySections(sections, layouts) {
    return sections.filter(
      (h) =>
        [h.i, h.s, h.e].every(Number.isInteger) &&
        !layouts?.[h.i]?.publication?.some((r) => r.s <= h.s && h.s < r.e),
    );
  }

  function layoutFor(p, i, sections) {
    const { lines, text } = p;
    const front =
      i === 0
        ? sections.find(
            (r) =>
              r.i === 0 &&
              r.s >= 0 &&
              /^(abstract|摘要|summary)$/i.test(key(r.title)),
          )?.s || 0
        : 0;
    const breaks = new Set();
    const gaps = [];
    const widths = [];
    for (let n = 1; n < lines.length; n++) {
      const a = lines[n - 1],
        b = lines[n],
        dy = a.baseline - b.baseline;
      if (a.s < front || !a.size || !b.size) continue;
      if (dy > a.size * 0.65 && dy < a.size * 2.3) gaps.push(dy / a.size);
      if (a.end > a.x) widths.push(a.end - a.x);
    }
    const quant = (a, f) => a.sort((x, y) => x - y)[Math.floor(a.length * f)];
    const gap = Math.min(1.65, quant(gaps, 0.4) || 1.22),
      width = quant(widths, 0.8) || 0;
    for (let n = 1; n < lines.length; n++) {
      const prev = lines[n - 1],
        line = lines[n],
        s = line.s;
      if (!s || !/\s/.test(text[s - 1])) continue;
      if (s < front) {
        // Keep title, author and affiliation lines distinct, without retyping them.
        breaks.add(s);
        continue;
      }
      if (line.blankBefore) {
        breaks.add(s);
        continue;
      }
      const dy = prev.baseline - line.baseline;
      const em = Math.max(1, line.size || prev.size || 0);
      const dx = line.x - prev.x;
      const end = /[.!?。！？:：][”’"')\]）\d]*$/u.test(prev.t);
      const short = width > em * 10 && prev.end - prev.x < width * 0.79;
      const indent = dx > em * 0.65 && dx < em * 4.6 && dy > 0;
      const largeGap = dy > Math.max(gap * 1.28, 1.52) * em;
      const list = /^(?:[●•▪◦‣]|[(（]\d{1,2}[)）]|\[\d+\])\s*/.test(line.t);
      const keyLine =
        /^(?:key\s*words?|index terms|關鍵字|關鍵詞|关键词|作者簡介|corresponding author)(?:\s*[:：—–-]|\s*$)/i.test(
          line.t,
        );
      if (
        largeGap ||
        (indent && (end || dx > 1.2 * em)) ||
        (end && (short || dy < 0 || Math.abs(dx) > em * 6)) ||
        list ||
        keyLine ||
        (line.size &&
          prev.size &&
          Math.abs(line.size - prev.size) > em * 0.2 &&
          prev.t.length > 3)
      )
        breaks.add(s);
    }
    for (const m of text.matchAll(
      /(?:^|\s)(?:Keywords?|Key words|Index Terms|關鍵詞|關鍵字|关键词)\s*[:：—–-]/g,
    )) {
      const start = m.index + m[0].length - m[0].trimStart().length;
      if (start > 0) breaks.add(start);
    }
    const publication = publicationRanges(p, sections, i, breaks);
    return {
      front,
      breaks: [...breaks].sort((a, b) => a - b),
      ...(publication.length ? { publication } : {}),
    };
  }

  // Use the PDF's own title as the visible h1 when the metadata repeats it.
  // No source characters are dropped, even for a title spanning two lines.
  function frontTitleEnd(paper) {
    const page = paper.parts[0]?.[1],
      layout = paper.layouts?.[0];
    if (!layout?.front || !page || !paper.title) return 0;
    const title = compact(paper.title);
    if (!title) return 0;
    for (const cut of [...layout.breaks, layout.front]) {
      if (cut > layout.front) break;
      const prefix = compact(page.slice(0, cut));
      if (prefix === title) {
        if (paper.sections?.some((r) => r.i === 0 && r.s >= 0 && r.s < cut))
          return 0;
        return cut;
      }
      if (prefix.length > title.length) break;
    }
    return 0;
  }

  function combine(rows) {
    const result = [];
    const seen = new Set();
    for (const row of rows.sort(
      (a, b) => a.i - b.i || a.s - b.s || (a.y || 0) - (b.y || 0),
    )) {
      const id = row.i + "|" + row.s + "|" + key(row.title);
      const last = result.at(-1);
      if (
        seen.has(id) ||
        (last && row.i === last.i && row.s >= 0 && row.s < last.e)
      )
        continue;
      seen.add(id);
      result.push(row);
    }
    return result;
  }
  // "Page 3", or what programs call the places in a file.
  const unnamed =
    /^(?:(?:page|anchor|bookmark|link|ole_?link|slide)?[\s_]*\d+|_\w+|blank page)$/i;
  async function index(reader, pages) {
    let found = detect(pages);
    let tree;
    try {
      tree = await reader?.getOutline();
    } catch {}
    // Some publishers write only the beginning of a long one: "RQ3: What mot ...".
    const cut = /\s*(?:\.{3}|…)$/;
    // A printed heading can take several lines.
    const printed = (p, title) => {
      const short = cut.test(title),
        want = key(title.replace(cut, "")),
        goes = (a, b) =>
          b?.font === a.font &&
          Math.abs(b.size - a.size) < 0.3 &&
          Math.abs(b.x - a.x) < a.size &&
          a.baseline - b.baseline > 0 &&
          a.baseline - b.baseline < a.size * 1.7;
      if (short && want.length < 20) return null;
      for (const [n, l] of want ? p.lines.entries() : []) {
        let sum = key(l.t);
        for (
          let k = n;
          sum &&
          (want.startsWith(sum) || (short && sum.startsWith(want))) &&
          k < n + 5;
          k++
        ) {
          if (short ? sum.startsWith(want) : sum === want) {
            let end = k;
            while (short && end < n + 5 && goes(p.lines[end], p.lines[end + 1]))
              end++;
            const last = p.lines[end],
              e = last.s + last.t.length;
            return {
              s: l.s,
              e,
              y: l.y ?? null,
              title: short ? tidy(p.text.slice(l.s, e)) : title,
            };
          }
          const next = p.lines[k + 1],
            left = want.slice(sum.length);
          // It ends inside the next line: "… with a cBMI. Two cohorts were".
          if (sum.length > 20 && next && compact(next.t).startsWith(left)) {
            let end = 1;
            while (
              end < next.t.length &&
              compact(next.t.slice(0, end)) !== left
            )
              end++;
            const mark = next.t.slice(end).match(/^\s*[.:](?=\s)/)?.[0];
            if (mark)
              return {
                s: l.s,
                e: next.s + end + mark.length,
                y: l.y ?? null,
                title,
              };
          }
          sum += compact(next?.t || "");
        }
      }
      return null;
    };
    // The letter that counts the chapters of an appendix is often missing in the
    // bookmarks.
    const lettered = /^[A-Z][.:]?\s+(?=\S)/,
      same = (title, printed) =>
        key(printed) === key(title) ||
        (lettered.test(printed) &&
          key(printed.replace(lettered, "")) === key(title));
    // Commands of TeX and letters without a name change what a bookmark says.
    // Near its target the number and most of the printed words are the same.
    const count = (t) =>
      t.match(/^(?:\d{1,2}|[A-Z])(?:\.\d{1,2})*(?=[.):]?\s)/)?.[0];
    const alike = (p, title, y) => {
      const all = compact(title);
      return y == null || !count(title)
        ? null
        : p.lines
            .filter((l) => {
              const words = (l.t.match(/\p{L}{3,}/gu) || []).map(compact);
              return (
                l.y != null &&
                Math.abs(l.y - y) < 0.04 &&
                count(l.t) === count(title) &&
                words.length > 1 &&
                words.filter((w) => all.includes(w)).length >=
                  words.length * 0.6
              );
            })
            .map((l) => ({ s: l.s, e: l.s + l.t.length, y: l.y }))[0] || null;
    };
    // Use the PDF's hierarchy and explicit destinations, including named destinations.
    const native = [];
    // "Behavioural coding. The movements were coded": in front of its text. In
    // "Experiment 1. Subjects. A total of 21 cats" there are two of them.
    const leading = (p, i, title, y) => {
      const want = compact(title);
      for (const l of want.length > 5 ? p.lines : []) {
        if (y != null && !(Math.abs((l.y ?? NaN) - y) < 0.06)) continue;
        const first = [...native, ...found].find(
          (h) => h.i === i && h.s === l.s && h.e > h.s,
        );
        for (const from of [0, first && first.e - l.s]) {
          if (from === undefined || from >= l.t.length) continue;
          const text = l.t.slice(from),
            gap = text.length - text.trimStart().length;
          if (!compact(text).startsWith(want)) continue;
          let n = gap + 1;
          while (n < text.length && compact(text.slice(0, n)) !== want) n++;
          const mark = text.slice(n).match(/^[)\]）]?\s*[.:：。](?=\s)/)?.[0],
            s = l.s + from;
          if (mark)
            return { s: s + gap, e: s + n + mark.length, y: l.y ?? null };
        }
      }
      return null;
    };
    let visited = 0;
    async function walk(items, depth = 0) {
      if (!Array.isArray(items) || depth > 8) return;
      for (const item of items) {
        if (++visited > 1200) return;
        try {
          // "Provenance:" is called "Provenance", and "1 | Introduction" has only
          // a line behind its number.
          const title = tidy(item.title || "")
            .slice(0, 180)
            .replace(/^([\dA-Z][\d.]{0,8})\s*[|｜]\s*(?=\S)/u, "$1 ")
            .replace(/(?<=[\p{L}\d)]{2})\s*[:：]$/u, "");
          const dest =
            typeof item.dest === "string"
              ? await reader.getDestination(item.dest)
              : item.dest;
          if (title && dest?.[0] != null && !item.url && !unnamed.test(title)) {
            const i = Number.isInteger(dest[0])
              ? dest[0]
              : await reader.getPageIndex(dest[0]);
            const p = pages[i];
            if (p) {
              const top =
                  dest[{ XYZ: 3, FitH: 2, FitBH: 2, FitR: 5 }[dest[1]?.name]],
                [, low, , high] = p.box || [],
                // A frame without a height at the top only means the page.
                target =
                  Number.isFinite(top) &&
                  high > low &&
                  !(dest[1].name === "FitR" && top > high - 5)
                    ? Math.max(0, Math.min(1, (high - top) / (high - low)))
                    : null,
                line =
                  found.find((x) => x.i === i && same(title, x.title)) ||
                  printed(p, title) ||
                  alike(p, title, target) ||
                  leading(p, i, title, target) ||
                  // Some targets are wrong. A long title stands only once.
                  (compact(title).length > 15 && leading(p, i, title, null)),
                match = found.find((x) => x.i === i && x.s === line?.s);
              if (match) {
                // "CCK" is only the beginning of "CCK LPBN Neurons Are …".
                if (line.title && line.e > match.e)
                  Object.assign(match, { title: line.title, e: line.e });
                Object.assign(match, { depth, sure: true });
              } else {
                let s = line?.s ?? -1,
                  e = line?.e ?? -1;
                const y = line?.y ?? target;
                if (s < 0 && y != null) {
                  const near = p.lines
                      .filter((l) => l.y != null)
                      .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y)),
                    // The list can begin without a heading, in either column.
                    first =
                      sources.test(title) &&
                      near.find(
                        (l) =>
                          l.y > y - 0.01 &&
                          l.y < y + 0.08 &&
                          /^\W{0,2}1\W{0,2}\s*\p{Lu}/u.test(l.t),
                      ),
                    close = first || near[0];
                  if (close) s = e = close.s;
                }
                native.push({
                  title: line?.title || title,
                  i,
                  s,
                  e,
                  depth: Math.min(depth, 4),
                  y,
                  sure: true,
                });
              }
            }
          }
        } catch {}
        await walk(item.items, depth + 1);
      }
    }
    // The paper itself can be the only entry, with all chapters below it. The name
    // of the file can stand above the paper.
    let chapters = tree;
    for (let n = 0; n < 4 && chapters?.length === 1; n++) {
      const [{ title, items }] = chapters,
        name = tidy(title || "");
      if (!items?.length || prefix.test(name) || common.test(name)) break;
      chapters = items;
    }
    // "References" can stand beside the paper, which has all other chapters.
    const [paper, ...others] = chapters || [],
      chapterOf = ({ title }) => {
        const name = tidy(title || "");
        return prefix.test(name) || common.test(name);
      };
    if (
      others.length &&
      others.every((o) => !o.items?.length) &&
      !chapterOf(paper) &&
      paper.items?.filter(chapterOf).length > 2
    )
      chapters = [{ ...paper, items: [] }, ...paper.items, ...others];
    await walk(chapters?.length > 1 ? chapters : tree);
    // A bookmark can lead to the end of the page before its heading.
    const lost = (h) => {
      const next =
        h.e <= h.s &&
        found.find(
          (x) =>
            !x.sure &&
            x.i === h.i + 1 &&
            count(x.title) === count(h.title) &&
            same(h.title, x.title),
        );
      if (next) Object.assign(next, { sure: true, depth: h.depth });
      return !!next;
    };
    return levels(combine([...native.filter((h) => !lost(h)), ...found]));
  }
  // Keep printed folios and running heads out of the paragraph stream without
  // changing the source strings used for citations, highlights or search.
  function pageLayouts(pages, sections) {
    const { edges } = stats(pages);
    return pages.map((p, i) => {
      const result = layoutFor(p, i, sections);
      const lines = p.lines;
      const running = (l) => {
        if (l.y == null || (l.y > 0.092 && l.y < 0.9) || l.t.length > 155)
          return false;
        if (sections.some((h) => h.i === i && h.s === l.s && h.e > h.s))
          return false;
        const label = compact(l.t.replace(/\d+/g, ""));
        const folio =
          /^(?:page\s*)?[–—-]?\s*\d{1,4}(?:\s*(?:of|\/)\s*\d+)?\s*[–—-]?$/i.test(
            l.t,
          );
        return folio || (!!label && edges.get(label) > 1);
      };
      let a = 0,
        b = lines.length - 1;
      while (a <= b && running(lines[a])) a++;
      while (a <= b && running(lines[b])) b--;
      if (a > b) return result;
      if (a && !p.text.slice(0, lines[0].s).trim()) result.start = lines[a].s;
      if (
        b + 1 < lines.length &&
        !p.text.slice(lines.at(-1).s + lines.at(-1).t.length).trim()
      )
        result.end = lines[b + 1].s;
      const first = lines[a],
        last = lines[b];
      const body = lines
        .slice(a, b + 1)
        .filter((l) => l.end - l.x > l.size * 10);
      if (body.length >= 4) {
        const widths = body.map((l) => l.end - l.x).sort((x, y) => x - y);
        const width = widths[Math.floor(widths.length * 0.8)];
        const dx = first.x - lines[a + 1].x;
        result.indented = dx > first.size * 0.72 && dx < first.size * 4;
        result.fullLast = last.end - last.x > width * 0.91;
        result.shortLast = last.end - last.x < width * 0.58;
      }
      return result;
    });
  }

  // Whether the text of a page has all signs of the stored one in their order,
  // and more. Until December 2026 the website missed signs in many Chinese PDFs.
  function fuller(text, stored) {
    const [all, some] = [text, stored].map((t) =>
        t.replace(/[\s\p{Cc}\p{Cf}-]+/gu, ""),
      ),
      words = stored.split(/\s+/).filter(Boolean);
    if (all.length < some.length + 3) return false;
    let n = 0;
    for (let k = 0; k < all.length && n < some.length; k++)
      if (all[k] === some[n]) n++;
    if (n < some.length) return false;
    // A long text has the letters of almost any short one. So its words count
    // too. A few of them may have been joined over a gap.
    let from = 0,
      found = 0;
    for (const word of words) {
      const at = text.indexOf(word, from);
      if (at < 0) continue;
      from = at + word.length;
      found++;
    }
    return found >= words.length * 0.8;
  }

  // The text of a stored paper stays as it is, because notes and marks count its
  // signs. Only a page that lacked some of them gets its new text.
  async function pagesOf(reader, parts, progress, signs) {
    const pages = [],
      listed = new Set(),
      dotted = new Set(),
      { info } = (await reader.getMetadata?.().catch(() => null)) || {},
      // The private signs of other programs have other meanings.
      tex = /(?<!i)tex(?!t)|context|dvi|groff/i.test(
        (info?.Producer || "") + " " + (info?.Creator || ""),
      ),
      tidied = (items) =>
        items
          .map((item) => (item.str ? { ...item, str: usual(item.str) } : item))
          .map(lying);
    for (let i = 0; i < reader.numPages; i++) {
      progress?.(i);
      const p = await reader.getPage(i + 1),
        raw = (await p.getTextContent()).items,
        right = (await signs?.of(i + 1, raw, tex)) || raw,
        plain = tidied(right),
        items = tex ? plain : spelled(plain, listed, dotted),
        turn = upright(items),
        stored = parts?.[i] && usual(parts[i][1]);
      let data = pageData(items, p.view, undefined, turn);
      if (stored !== undefined && stored !== data.text) {
        const textOf = (own) =>
            own === items
              ? data.text
              : pageData(own, p.view, undefined, turn).text,
          text = textOf(plain),
          before = right === raw ? text : textOf(tidied(raw));
        // Only the private signs differ. The stored paper keeps them.
        if (text === stored && text.length === data.text.length)
          data.same = true;
        // It was stored with the wrong signs of its fonts, or lacks some.
        else if (before !== stored || right === raw)
          if (!fuller(text, stored))
            data = pageData(
              right === raw ? plain : tidied(raw),
              p.view,
              stored,
              turn,
            );
      }
      // How much further the page is turned than the PDF asks for.
      data.turn = (turn + 4 - (((p.rotate || 0) / 90) % 4)) % 4;
      pages.push(data);
    }
    progress?.(reader.numPages);
    oneFont(pages);
    return pages;
  }
  // "signs" can give the right signs to pages whose fonts have an order of
  // their own.
  async function read(reader, parts, progress, signs) {
    const pages = await pagesOf(reader, parts, progress, signs).finally(() =>
        signs?.end(),
      ),
      found = await index(reader, pages);
    // With the places of all lines the parts of a page can be told apart.
    const sorted =
      typeof PageParts === "undefined" ? null : PageParts.read(pages, found);
    const sections = sorted?.sections ?? found.map(({ sure, ...h }) => h),
      layouts = sorted?.layouts ?? pageLayouts(pages, sections);
    return {
      sections: bodySections(sections, layouts),
      layouts,
      parts: parts
        ? parts.map(([name, text, ...rest], i) => [
            name,
            pages[i] && !pages[i].same && pages[i].text !== usual(text)
              ? pages[i].text
              : text,
            ...rest,
          ])
        : pages.map((p, i) => ["Page " + (i + 1), p.text, ""]),
      ...(sorted?.title && { title: sorted.title }),
    };
  }
  // What a paper is called: as it says on its first page. The title stored in the
  // file is often the name of a template, and only counts when it is printed too.
  const nameless =
    /^(?:untitled|title|document\s*\d*|slide\s*\d*|microsoft (?:word|powerpoint)|無標題|未命名|无标题)\b|\.(?:dvi|docx?|indd|p65|pdf|pmd|pptx?|ps|qxd|rtf|tex|wpd)$|^<[\da-f]{8,}>$|^[\d\W]*$/iu;
  const letters = (t) =>
      t
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ""),
    beginning = (parts) =>
      letters(
        parts
          .slice(0, 3)
          .map((p) => p[1])
          .join(" "),
      );
  function titleOf(stored, { title = "", parts }) {
    const own = String(stored ?? "").trim();
    if (!title) return nameless.test(own) ? "" : own;
    const words = letters(own),
      printed = beginning(parts);
    return words.length > 12 &&
      words !== letters(title) &&
      printed.includes(words)
      ? own
      : title;
  }
  // Who wrote it. The file often names the computer or the office that made it.
  // So one of the names has to be printed at the beginning, in either order.
  const nobody =
    /^(?:admin(?:istrator)?|anonymous|author|guest|owner|student|unknown|(?:(?:microsoft|office|windows|ms)\s*)*(?:users?|使用者|用[戶户])|使用者|作者|管理[員员])[\s\d]*$/iu;
  function authorOf(stored, { parts }) {
    // Without e-mail addresses and the marks for the notes.
    const own = tidy(String(stored ?? ""))
        .replace(/\s*\([^)]*@[^)]*\)?/g, "")
        .replace(/(?<=\p{L})[\d*†‡]+(?=\s*(?:[,;，；、]|$))/gu, "")
        .replace(/\s+(?=[,;])/g, ""),
      printed = beginning(parts),
      names = own
        .replace(/\([^)]*\)?/g, " ")
        .split(/[,;，；、&]|\band\b/i)
        .map((name) => name.trim())
        .filter((name) => /\p{L}/u.test(name) && letters(name).length > 1);
    if (!names.length || nobody.test(own)) return "";
    // Nothing is known about the first pages of a scanned paper.
    if (!printed) return own;
    return names.some((name) =>
      [name, name.split(/\s+/).reverse().join(" ")].some((n) =>
        printed.includes(letters(n)),
      ),
    )
      ? own
      : "";
  }
  // The line for citing a paper is put together from its author and title. When
  // these change, it changes along, unless the reader has written another one.
  function cited({ title, author, cite = "" }, next) {
    const [was, name] = [author, next.author].map((a) => a || "[Authors]"),
      line = cite.replace(title, () => next.title);
    return line.startsWith(was + " (") ? name + line.slice(was.length) : line;
  }
  // What an older paper is called now. The name of its file or of a template
  // gives way to the printed title. One that is printed there stays as it is.
  function renamed(paper, found) {
    const { title, author = "", file } = paper,
      fileName = file?.name?.replace(/\.pdf$/i, ""),
      better = titleOf(title === fileName ? "" : title, found),
      next = better && letters(better) !== letters(title) ? better : title,
      now = {
        title: next,
        author: found.parts.length ? authorOf(author, found) : author,
      };
    return { ...now, cite: cited(paper, now) };
  }
  function ocr(prior, i, raw) {
    const fresh = detect([plain(raw)]).map((row) => ({ ...row, i }));
    return combine([
      ...(prior || []).filter(
        (r) => r.i !== i || !fresh.some((x) => key(r.title) === key(x.title)),
      ),
      ...fresh,
    ]);
  }
  return {
    levels,
    wayOf,
    countOf,
    chapters,
    sources,
    namesOf,
    usual,
    folded,
    weight,
    version,
    publicationLabel,
    pageData,
    plain,
    detect,
    index,
    pagesOf,
    read,
    titleOf,
    authorOf,
    cited,
    renamed,
    fuller,
    ocr,
    layoutFor,
    pageLayouts,
    bodySections,
    frontTitleEnd,
    vocabulary,
    apart,
  };
})();
