// Finds papers related to the ones in the library. The browser asks free
// scholarly databases directly. It only sends titles, authors, DOIs and typed
// keywords, never a PDF or a note.
const Related = (() => {
  const pace = { heavy: 1100, again: 1500, timeout: 20000, publisher: 6000 };
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  // Two spellings of one title compare as equal: "D³: Data-Driven" is d3datadriven.
  const letters = (text) =>
    String(text ?? "")
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "");
  const plain = (text) => letters(String(text ?? "").replace(/<[^>]+>/g, ""));
  // One Chinese character says as much as a few letters.
  const size = (name) =>
    name.length + 2 * (name.match(/[\u3400-\u9fff]/g) || []).length;
  const clean = (text) =>
    String(text ?? "")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;|&apos;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
  // Addresses come from other services, so only real web addresses may be links.
  const web = (url) => (/^https?:\/\/[^\s"<>]+$/i.test(url ?? "") ? url : "");

  function doiIn(text) {
    let doi = String(text ?? "")
      .match(/\b10\.\d{4,9}\/[^\s"<>]+/)?.[0]
      .toLowerCase();
    if (!doi) return "";
    doi = doi.replace(/[.,;:'’”\]}]+$/, "");
    if (doi.endsWith(")") && !doi.includes("("))
      doi = doi.replace(/[).,;:]+$/, "");
    return doi;
  }
  const arxivIn = (text) =>
    String(text ?? "").match(
      /arxiv(?:\.org\/(?:abs|pdf)\/|[.:\s]\s*)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})/i,
    )?.[1] || "";

  // Some records list people as "Brown, Tom B.".
  const suffix = /,?\s+((?:Jr|Sr)\.?|I{2,3}|IV)$/;
  function person(name) {
    const text = clean(name),
      [, last, first] = text.match(/^([^,]+),\s*([^,]+)$/) || [];
    return first && !suffix.test(" " + first) ? first + " " + last : text;
  }
  // One paper, whichever database it came from.
  const short = (id) => String(id ?? "").replace(/^.*\//, "");
  function moment(date, year) {
    const [, y, m = 1] = String(date ?? "").match(/^(\d{4})(?:-(\d\d))?/) || [];
    return y && +y === year ? +y + (m - 1) / 12 : year + 0.5;
  }
  function fromOpenAlex(w) {
    const doi = doiIn(w.doi),
      year = w.publication_year || 0,
      place = w.primary_location,
      places = [place, w.best_oa_location, ...(w.locations || [])].flatMap(
        (p) => [p?.landing_page_url, p?.pdf_url],
      ),
      words = [];
    for (const [word, spots] of Object.entries(w.abstract_inverted_index || {}))
      for (const spot of spots) words[spot] = word;
    return {
      id: short(w.id),
      s2: "",
      doi,
      arxiv: arxivIn(doi) || places.map(arxivIn).find(Boolean) || "",
      title: clean(w.title),
      authors: (w.authorships || [])
        .map((a) => person(a.author?.display_name || a.raw_author_name))
        .filter(Boolean),
      year,
      when: moment(w.publication_date, year),
      venue: clean(
        place?.source?.display_name || place?.raw_source_name,
      ).replace(/^arXiv \(Cornell University\)$/, "arXiv"),
      cites: w.cited_by_count || 0,
      abstract: clean(words.join(" ")).replace(/^abstract[\s:.—-]+/i, ""),
      free: web(w.open_access?.oa_url),
      page: web(place?.landing_page_url),
      refs: (w.referenced_works || []).map(short),
      retracted: !!w.is_retracted,
      volume: w.biblio?.volume || "",
      issue: w.biblio?.issue || "",
      pages: [w.biblio?.first_page, w.biblio?.last_page]
        .filter((p, i, all) => p && all.indexOf(p) === i)
        .join("–"),
    };
  }
  function fromScholar(p) {
    const year = p.year || 0;
    return {
      id: "",
      s2: p.paperId || "",
      doi: doiIn(p.externalIds?.DOI),
      arxiv: p.externalIds?.ArXiv || "",
      title: clean(p.title),
      authors: (p.authors || []).map((a) => person(a.name)).filter(Boolean),
      year,
      when: moment(p.publicationDate, year),
      venue: clean(p.venue),
      cites: p.citationCount || 0,
      abstract: clean(p.abstract),
      free: web(p.openAccessPdf?.url),
      page: web(p.url),
      refs: [],
      retracted: false,
      volume: "",
      issue: "",
      pages: "",
    };
  }
  // Names a paper in the browser history. Both databases understand a DOI.
  const keyOf = (w) =>
    w.doi ? "doi:" + w.doi : w.id || (w.s2 ? "s2:" + w.s2 : "");
  // Everything a paper is known by. Two papers that share a name are the same.
  // Different papers can carry one title, so the first author belongs to it.
  function names(w) {
    const title = plain(w.title),
      [author] = w.authors || [];
    return [
      w.id,
      w.doi && "doi:" + w.doi,
      w.arxiv && "arxiv:" + w.arxiv.toLowerCase(),
      w.s2 && "s2:" + w.s2,
      author
        ? size(title) > 9 && title + ":" + plain(surname(author))
        : titleOf(w),
    ].filter(Boolean);
  }
  // For papers with an unknown author, where only a long title says enough.
  function titleOf(w) {
    const title = plain(w.title);
    return size(title) > 19 ? "title:" + title : "";
  }
  // Databases often list a preprint next to the published version.
  function distinct(works, not = []) {
    const seen = new Set(),
      add = (w) => {
        for (const name of [...names(w), titleOf(w)]) if (name) seen.add(name);
      };
    not.forEach(add);
    return works.filter((w) => {
      if (!w.title || names(w).some((name) => seen.has(name))) return false;
      add(w);
      return true;
    });
  }

  function problem(code, seconds = 0) {
    const minutes = Math.ceil(seconds / 60),
      text = {
        network: T("連不上論文資料庫。請確認網路後再試一次。"),
        limit: T(
          "免費查詢次數用完了，大約 {0}後恢復。",
          minutes > 90
            ? T("{0} 小時", Math.round(minutes / 60))
            : T("{0} 分鐘", minutes),
        ),
        down: T("論文資料庫暫時沒有回應，請過幾分鐘再試。"),
      };
    return Object.assign(new Error(text[code]), { code });
  }
  // Semantic Scholar often turns people away for a second. Browsers report that
  // like a broken connection, unless another database has just answered.
  let heard = 0;
  // Answers null when the database does not know the paper.
  async function ask(url, { body, timeout = pace.timeout } = {}) {
    for (let turn = 1; ; turn++) {
      const signal = AbortSignal.timeout(timeout);
      let reply;
      try {
        reply = await fetch(url, {
          ...(body && {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal,
        });
        heard = Date.now();
        if (reply.ok) return await reply.json();
      } catch {
        if (reply || signal.aborted) throw problem("down");
        const busy =
          /^https:\/\/api\.semanticscholar\.org/.test(url) &&
          Date.now() - heard < 60000;
        if (!busy) {
          heard = 0;
          throw problem("network");
        }
        if (turn > 2) throw problem("down");
        await sleep(pace.again * turn);
        continue;
      }
      if (reply.status === 404) return null;
      if (reply.status !== 429) throw problem("down");
      // A long wait means that the free lookups of the day are used up.
      const wait = Number(reply.headers.get("retry-after")) || 0;
      if (wait > 10) throw problem("limit", wait);
      if (turn > 2) throw problem("down");
      await sleep(wait * 1000 || pace.again * turn);
    }
  }
  // OpenAlex answers one question a second when it names more than ten papers.
  let nextTurn = 0;
  async function ownTurn() {
    const now = Date.now(),
      start = Math.max(now, nextTurn);
    nextTurn = start + pace.heavy;
    if (start > now) await sleep(start - now);
  }
  const full =
    "id,doi,title,publication_year,publication_date,cited_by_count,authorships,primary_location,best_oa_location,open_access,locations,referenced_works,is_retracted,biblio,abstract_inverted_index";
  const light = "id,cited_by_count,referenced_works";
  async function alex(query, path = "") {
    if ((query.filter?.match(/\|/g) || []).length > 9) await ownTurn();
    return ask(
      "https://api.openalex.org/works" +
        path +
        "?" +
        new URLSearchParams(query),
    );
  }
  async function listed(query, page = 1, size = 50) {
    const data = await alex({
      select: full,
      ...query,
      page,
      "per-page": size,
    });
    const total = data?.meta?.count || 0;
    return {
      works: distinct((data?.results || []).map(fromOpenAlex)),
      total,
      more: page * size < Math.min(total, 10000) ? page + 1 : 0,
    };
  }
  const scholarFields =
    "title,year,publicationDate,venue,citationCount,authors,externalIds,openAccessPdf,abstract,url";
  const scholar = (path, query = {}, body) =>
    ask(
      "https://api.semanticscholar.org/" +
        path +
        "?" +
        new URLSearchParams({ fields: scholarFields, ...query }),
      { body },
    );
  const scholarId = (w) =>
    w.s2 || (w.doi ? "DOI:" + w.doi : w.arxiv ? "ARXIV:" + w.arxiv : "");
  // OpenAlex knows more papers. Semantic Scholar steps in when it cannot answer.
  // If that one finds nothing, the reader has to know that a search has failed.
  const isEmpty = (list) => !list.works.length;
  async function either(first, second, empty = isEmpty) {
    try {
      return await first();
    } catch (error) {
      const other = await second().catch(() => null);
      if (!other || empty(other)) throw error;
      return other;
    }
  }

  async function one(key) {
    if (/^s2:/.test(key)) {
      const found = await scholar("graph/v1/paper/" + key.slice(3));
      if (!found) return null;
      const work = fromScholar(found);
      // OpenAlex is better at finding related papers, if it has this one too.
      const twin = work.doi && (await one("doi:" + work.doi).catch(() => null));
      return twin || work;
    }
    const elsewhere = async () => {
      if (!/^doi:/.test(key)) return null;
      const other = await scholar(
        "graph/v1/paper/" + encodeURI("DOI:" + key.slice(4)),
      );
      return other ? fromScholar(other) : null;
    };
    let found;
    try {
      found = await alex({ select: full }, "/" + encodeURI(key));
    } catch (error) {
      const other = await elsewhere().catch(() => null);
      if (!other) throw error;
      return other;
    }
    return found ? fromOpenAlex(found) : elsewhere();
  }

  // What the first pages of an imported PDF say about which paper it is.
  function clues(paper) {
    const pages = paper.parts.slice(0, 2).map((p) => p[1] || ""),
      found = [];
    for (const text of [paper.cite || "", ...pages])
      for (const m of text.matchAll(/\b10\.\d{4,9}\/[^\s"<>]+/g)) {
        // A line break can split a DOI: "10.1145/3313831. 3376234".
        const rest = text
          .slice(m.index + m[0].length)
          .match(/^\s([a-z\d][\w.()/-]*\d)/)?.[1];
        if (rest && /[./_-]$/.test(m[0])) found.push(doiIn(m[0] + rest));
        found.push(doiIn(m[0]));
      }
    const arxiv = pages.map(arxivIn).find(Boolean);
    if (arxiv) found.push("10.48550/arxiv." + arxiv.toLowerCase());
    const dois = [...new Set(found)].filter(
      (doi, i, all) =>
        doi && !all.some((other) => other !== doi && other.startsWith(doi)),
    );
    const text =
      pages[0].slice(0, 3000) + " " + (pages[1] || "").slice(0, 1500);
    const titled = titleLike(paper.title) && fits(paper.title, text),
      [author] = String(paper.author || "").split(/[,;]| and | & /),
      name = letters(author);
    // The start of the first page, without the abstract and email addresses. It
    // is only put into the search box, where the reader sees it before it is sent.
    const end = pages[0].search(/\babstract\b|摘\s*要/i),
      start = pages[0]
        .slice(0, end < 0 ? 300 : Math.min(end, 300))
        .replace(/\{[^}]*\}|\S+@\S+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120);
    return {
      dois: dois.slice(0, 5),
      text,
      titled,
      // Some files carry the name of a computer. Only a printed author counts.
      author:
        size(name) > 3 && letters(text).includes(name) ? clean(author) : "",
      guess: (!titled && start) || clean(paper.title),
    };
  }
  // Words go to a database without asking only when they look like a title. A
  // question or a subtitle can be a second sentence. A paragraph has more.
  function titleLike(text) {
    const title = clean(text),
      sentences = title
        .split(/[.!?](?=\s|$)|[。！？]/)
        .filter((part) => /\p{L}/u.test(part));
    return (
      size(plain(title)) <= 220 &&
      sentences.length < 3 &&
      !title.includes("@") &&
      !title.endsWith("。") &&
      !(title.length > 100 && title.endsWith("."))
    );
  }
  const spot = (title, text) =>
    size(plain(title)) > 9 ? letters(text).indexOf(plain(title)) : -1;
  const fits = (title, text) => spot(title, text) >= 0;
  // Tells whether an author is printed at this word: Michael Bostock,
  // M. Bostock or Bostock M. A citation in the text has the last name only.
  function isNamed(author, words, n) {
    const parts = author
        .split(/[\s.]+/)
        .map(letters)
        .filter(Boolean),
      [first] = parts,
      last = parts.at(-1),
      word = words[n] || "";
    if (parts.length < 2)
      return !!last && size(last) > 4 && word.includes(last);
    const given = (text = "") =>
        text &&
        (text.length === 1 || first.length === 1
          ? text[0] === first[0]
          : text.slice(0, 3) === first.slice(0, 3)),
      // Footnote marks often stick to a name.
      family = (text = "") =>
        text.startsWith(last) &&
        (/^\d*$/.test(text.slice(last.length)) ||
          (last.length > 3 && text.length < last.length + 3));
    return (
      (given(word) && [1, 2, 3, 4].some((next) => family(words[n + next]))) ||
      (family(word) && given(words[n + 1]))
    );
  }
  // Finds the place where a paper prints its own title. Some titles are everyday
  // phrases, such as "Deep learning". So a short one has to stand right before
  // an author, and a longer one near an author.
  function printedAt(w, text) {
    const title = plain(w.title),
      words = text
        .split(/[\s.,;:&]+/)
        .map(letters)
        .filter(Boolean),
      all = words.join(""),
      starts = [];
    if (size(title) < 10) return -1;
    let sum = 0;
    for (const word of words) {
      starts.push(sum);
      sum += word.length;
    }
    const named = (n) => w.authors.some((author) => isNamed(author, words, n));
    for (
      let at = all.indexOf(title);
      at >= 0;
      at = all.indexOf(title, at + 1)
    ) {
      let next = starts.findIndex((start) => start >= at + title.length);
      if (next < 0) next = words.length;
      if (size(title) < 25) {
        while (/^(?:\d+|by|authors?)$/.test(words[next] || "")) next++;
        if (starts.includes(at) && named(next)) return at;
      } else {
        const from = starts.findLastIndex((start) => start <= at);
        for (let n = Math.max(0, from - 40); n < next + 80; n++)
          if (named(n)) return at;
      }
    }
    return -1;
  }
  // A download prints its title at the top of page one, or below a cover page
  // that has only a few words.
  function startsWith(parts, w) {
    const [one = "", two = ""] = parts.map((p) => p[1] || "");
    return [one, one.length < 1500 ? two : ""].some((page) => {
      const at = printedAt(w, page.slice(0, 1800));
      return at >= 0 && at < letters(page.slice(0, 900)).length;
    });
  }
  // The printed title can differ a little, for example in its formulas.
  function nearly(title, text) {
    const words = clean(title)
        .split(/\s+/)
        .map(plain)
        .filter((w) => w.length > 3),
      printed = letters(text);
    return (
      words.length > 3 &&
      words.filter((w) => printed.includes(w)).length / words.length > 0.8
    );
  }
  // Large words that are no title: a chapter, a school or the kind of a thesis.
  const noTitle = [
    /^[\d.\s]*(?:introduction|contents|references|前言|緒論|绪论|目錄|目录)$/i,
    /^(?:the )?(?:university|department|school|institute|college|faculty) of /i,
    / (?:university|institute|college|department|thesis|dissertation)$/i,
    /(?:大學|大学|學院|学院|研究所|學系|学系|論文|论文)$/,
  ];
  const isAbstract = (text) =>
    /^\P{L}*(?:abstract(?!ion|ed\b|ing|s\b|ly)|a b s t r a c t|摘\s*要)/iu.test(
      text,
    );
  // The size that most letters on these lines have.
  function typical(lines) {
    const sorted = [...lines].sort((a, b) => a.size - b.size),
      half = sorted.reduce((sum, l) => sum + l.amount, 0) / 2;
    let sum = 0;
    return sorted.find((l) => (sum += l.amount) >= half)?.size || Infinity;
  }
  // Papers print their title in the largest letters of page one. Some journals
  // print their own name larger, so the second largest letters count as well.
  // These words are sent to a database. So a title has to stand above the
  // abstract and to be clearly larger than the rest: 1.3 times or more in real
  // papers, while names and chapters are 1.2 times as large as the text.
  // The items are the pieces of text that PDF.js finds on the page.
  function headlines(items) {
    const larger = 1.25,
      lines = [];
    let line = null;
    for (const { str = "", transform: m = [], height, hasEOL } of items) {
      // The number of a preprint runs up the side of the page.
      if (Math.abs(m[1]) > Math.abs(m[0])) continue;
      const amount = letters(str).length,
        size = Math.round((height || Math.abs(m[3]) || 0) * 2) / 2;
      if (amount && line && Math.abs(m[5] - line.y) > size) line = null;
      if (amount && !line)
        lines.push((line = { text: "", y: m[5], sizes: new Map() }));
      if (line) {
        // The first letter of a chapter can be huge, so most letters decide.
        line.text += str;
        line.sizes.set(size, (line.sizes.get(size) || 0) + amount);
      }
      if (hasEOL) line = null;
    }
    const written = lines
      .filter(({ text }) => /\p{L}/u.test(text)) // not a page number
      .map(({ text, y, sizes }) => ({
        text,
        y,
        size: [...sizes].sort((a, b) => b[1] - a[1])[0][0],
        amount: letters(text).length,
      }));
    // "Abstract Interpretation" in large letters is a title.
    const most = typical(written),
      abstract = written.find(
        (l) =>
          isAbstract(l.text) &&
          (l.size < larger * most ||
            /^(?:abstract|摘要)$/.test(letters(l.text))),
      ),
      blocks = [];
    for (const l of written) {
      if (abstract && l.y <= abstract.y) continue;
      const last = blocks.at(-1);
      if (last?.size === l.size) {
        last.text += (last.text.endsWith("-") ? "" : " ") + l.text;
        last.lines.push(l);
      } else blocks.push({ text: l.text, size: l.size, lines: [l] });
    }
    // A page number or a footnote mark can follow the last word.
    const end = /\s+\d{1,4}$|(\p{L})\d{1,2}$/u;
    return blocks
      .map((b) => ({ ...b, text: clean(b.text).replace(end, "$1") }))
      .filter(
        ({ text, size: height, lines }) =>
          size(plain(text)) > 9 &&
          height >=
            larger * typical(written.filter((l) => !lines.includes(l))) &&
          titleLike(text) &&
          !noTitle.some((kind) => kind.test(text)) &&
          // The middle of a sentence. "iPhone" and "mRNA" may start a title.
          !/^\p{Ll}{2}/u.test(text),
      )
      .sort((a, b) => b.size - a.size)
      .slice(0, 2)
      .map((b) => b.text);
  }
  // Sends only numbers, the title with its first author, and headlines. Without
  // any of them nothing is sent, and the reader is asked for the title instead.
  // "titles" reads the headlines of the PDF, which takes a moment.
  async function identify(paper, titles = async () => []) {
    const { dois, text, titled, author } = clues(paper);
    let read;
    const heads = () =>
      (read ||= titles().then(
        (all) => all.filter(titleLike),
        () => [], // there is no PDF
      ));
    // The title may still help when a database does not answer about a number.
    let silent = null;
    const ofNumber = (doi) =>
      one("doi:" + doi).catch((error) => {
        if (error.code !== "down") throw error;
        silent = error;
        return null;
      });
    const known = (await Promise.all(dois.map(ofNumber)))
      .filter((w) => w && (fits(w.title, text) || nearly(w.title, text)))
      .map((w) => [spot(w.title, text), w])
      // Its own title stands above the titles of the papers that it cites.
      .sort(
        ([a, v], [b, w]) =>
          Number(a < 0) - Number(b < 0) || a - b || w.cites - v.cites,
      );
    if (known.length) return known[0][1];
    // An author next to the title is the best sign. Without one, for example when
    // a database spells Chinese names in English, the title has to say enough.
    function best(works, headline) {
      const sure = works.filter((w) => printedAt(w, text) >= 0),
        likely = works.filter((w) => {
          const title = plain(w.title);
          return (
            size(title) > (title === plain(headline) ? 24 : 39) &&
            fits(w.title, text)
          );
        });
      // A longer title is more exact. The most cited record is the main one.
      return (
        (sure.length ? sure : likely).sort(
          (a, b) =>
            plain(b.title).length - plain(a.title).length || b.cites - a.cites,
        )[0] || null
      );
    }
    const tried = new Set();
    async function byTitle(title) {
      const name = plain(title);
      if (size(name) < 10 || tried.has(name)) return null;
      tried.add(name);
      const query = clean(title)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
      return best(
        (await listed({ filter: "title.search:" + query }, 1, 10)).works,
        title,
      );
    }
    try {
      let work = titled && (await byTitle(paper.title));
      if (!work)
        for (const title of await heads())
          if ((work = await byTitle(title))) break;
      if (work) return work;
    } catch {
      // The other way does not need this database.
    }
    const own = titled ? clean(paper.title) : "",
      questions = [
        own && clean(own + " " + author),
        ...(await heads()).filter((title) => plain(title) !== plain(own)),
      ];
    // Either can be the better question, and one good answer is enough.
    const answers = questions
      .filter((piece) => size(plain(piece)) > 9)
      .slice(0, 2)
      .map(async (piece) => {
        const data = await ask(
            "https://api.crossref.org/works?" +
              new URLSearchParams({
                "query.bibliographic": piece,
                rows: 5,
                select: "DOI,title,subtitle,author,is-referenced-by-count",
              }),
          ),
          found = best((data?.message?.items || []).flatMap(fromCrossref));
        if (!found) throw null;
        return found;
      });
    try {
      return await one("doi:" + (await Promise.any(answers)).doi);
    } catch (error) {
      const broken = error.errors ? error.errors.find(Boolean) : error;
      if (broken || silent) throw broken || silent;
      return null;
    }
  }
  // Only what recognition needs. The subtitle may or may not be printed.
  function fromCrossref(item) {
    const [title] = item.title || [],
      [more] = item.subtitle || [],
      work = {
        doi: doiIn(item.DOI),
        cites: item["is-referenced-by-count"] || 0,
        authors: (item.author || []).map((a) =>
          [a.given, a.family || a.name].filter(Boolean).join(" "),
        ),
      };
    return [more && title + ": " + more, title]
      .filter((name) => name && work.doi)
      .map((name) => ({ ...work, title: name }));
  }

  // Ten references that few others cite say most about the subject, as long as
  // the papers that cite them still fit into two pages of answers.
  function telling(refs, most = 400, count = 10) {
    const rows = refs
        .filter((r) => r.cites > 1)
        .sort((a, b) => a.cites - b.cites),
      sum = (from) =>
        rows.slice(from, from + count).reduce((n, r) => n + r.cites, 0);
    let from = 0;
    while (from + count < rows.length && sum(from + 1) <= most) from++;
    let total = 0;
    return rows
      .slice(from, from + count)
      .filter((r, i) => (total += r.cites) <= most || i < 3);
  }
  // Cited together by other papers, and sharing references. Both are weighed
  // against how often a paper is cited at all, or famous ones would always win.
  // Some records carry another paper's references, so sharing them has a limit.
  function score(w, { together, mine, citing }) {
    const co = together.get(w.id) || 0,
      shared = w.refs.filter((id) => mine.has(id)).length;
    return {
      co,
      shared,
      points:
        co / Math.sqrt((w.cites + 5) * (citing + 5)) +
        Math.min(
          0.25,
          (0.5 * shared) / Math.sqrt((w.refs.length + 5) * (mine.size + 5)),
        ),
    };
  }
  async function similarByCitations(seeds, step) {
    const ids = seeds.map((s) => s.id).filter(Boolean);
    if (!ids.length) return [];
    const mine = new Set(seeds.flatMap((s) => s.refs)),
      any = ids.slice(0, 50).join("|"),
      lean = (data) =>
        (data?.results || []).map((w) => ({
          id: short(w.id),
          cites: w.cited_by_count || 0,
          refs: (w.referenced_works || []).map(short),
        }));
    step(T("找常被一起引用的論文"), 0.2);
    const [groups, refs] = await Promise.all([
      alex({ filter: "cites:" + any, group_by: "referenced_works" }),
      mine.size
        ? alex({
            select: "id,cited_by_count",
            filter: "cited_by:" + any,
            sort: "cited_by_count",
            "per-page": 100,
          }).then(lean)
        : [],
    ]);
    const together = new Map(
        (groups?.group_by || [])
          .map((g) => [short(g.key), g.count])
          .filter(([id]) => !ids.includes(id)),
      ),
      citing = groups?.meta?.count || 0,
      often = [...together].filter(([, n]) => n > 1 || citing < 2),
      close = telling(refs);
    step(T("找參考文獻相近的論文"), 0.45);
    const pages = Math.min(
      2,
      Math.ceil(close.reduce((n, r) => n + r.cites, 0) / 200),
    );
    const found = await Promise.all([
      often.length
        ? alex({
            select: light,
            filter:
              "openalex:" +
              often
                .slice(0, 100)
                .map(([id]) => id)
                .join("|"),
            "per-page": 100,
          })
        : null,
      ...Array.from({ length: pages }, (_, i) =>
        alex({
          select: light,
          filter: "cites:" + close.map((r) => r.id).join("|"),
          "per-page": 200,
          page: i + 1,
        }),
      ),
    ]);
    const pool = new Map(
        found
          .flatMap(lean)
          .map((w) => [
            w.id,
            { ...w, ...score(w, { together, mine, citing }) },
          ]),
      ),
      top = [...pool.values()]
        .filter((w) => w.points > 0 && !ids.includes(w.id))
        .sort((a, b) => b.points - a.points)
        .slice(0, 50);
    if (!top.length) return [];
    step(T("讀取論文資料"), 0.75);
    const data = await alex({
      select: full,
      filter: "openalex:" + top.map((w) => w.id).join("|"),
      "per-page": 50,
    });
    return (data?.results || [])
      .map(fromOpenAlex)
      .map((w) => {
        const { co, shared, points } = pool.get(w.id) || { points: 0 };
        return { ...w, co, shared, points, ...bond(w, seeds) };
      })
      .sort((a, b) => b.points - a.points);
  }
  // How many of the starting papers cite this one, and how many it cites.
  const bond = (w, seeds) => ({
    citedBy: seeds.filter((s) => w.id && s.refs.includes(w.id)).length,
    citing: seeds.filter((s) => s.id && w.refs.includes(s.id)).length,
  });
  async function similarByScholar(seeds) {
    const ids = seeds.map(scholarId).filter(Boolean);
    if (!ids.length) return [];
    const from = (pool) =>
      ids.length > 1
        ? scholar(
            "recommendations/v1/papers",
            { limit: 40 },
            { positivePaperIds: ids.slice(0, 100) },
          )
        : scholar("recommendations/v1/papers/forpaper/" + encodeURI(ids[0]), {
            limit: 40,
            from: pool,
          });
    let data = await from("all-cs");
    if (!data?.recommendedPapers?.length && ids.length === 1)
      data = await from("recent");
    return (data?.recommendedPapers || []).map(fromScholar);
  }
  // "gap" tells that a database could not answer, so there may be more papers.
  async function similar(seeds, step = () => {}) {
    let failed = null;
    const without = (error) => {
      failed ||= error;
      return [];
    };
    const works = await similarByCitations(seeds, step).catch(without);
    // Too new, or not from a journal that shares its references.
    if (works.length < 5)
      works.push(...(await similarByScholar(seeds).catch(without)));
    const list = distinct(
      works.filter((w) => w.year),
      seeds,
    ).slice(0, 40);
    if (!list.length && failed) throw failed;
    return { works: list, total: list.length, more: 0, gap: !!failed };
  }

  const nothing = { works: [], total: 0, more: 0 };
  // Semantic Scholar does not sort these lists. It gives up to a thousand works
  // at once, so they all come first and are sorted here.
  const most = 1000,
    shown = 50,
    whole = new Map();
  async function wholeList(kind, id, offset) {
    const name = [kind, id, offset].join(" ");
    if (!whole.has(name)) {
      const data = await scholar(
        "graph/v1/paper/" +
          encodeURI(id) +
          (kind === "refs" ? "/references" : "/citations"),
        { limit: most, offset },
      );
      whole.set(name, {
        works: distinct(
          (data?.data || []).map((row) =>
            fromScholar(row.citedPaper || row.citingPaper || {}),
          ),
        ),
        next: !!data?.next,
      });
      if (whole.size > 4) whole.delete(whole.keys().next().value);
    }
    return whole.get(name);
  }
  async function byScholar(kind, seeds, page, newest) {
    if (seeds.length > 1) throw problem("down");
    const id = scholarId(seeds[0]);
    if (!id) return nothing;
    const at = (page - 1) * shown,
      offset = at - (at % most),
      { works, next } = await wholeList(kind, id, offset),
      // Some records carry an impossible date far in the future.
      when = (w) => (w.year < new Date().getFullYear() + 2 ? w.when : 0),
      order = [...works].sort((a, b) =>
        newest
          ? when(b) - when(a) || b.cites - a.cites
          : b.cites - a.cites || when(b) - when(a),
      ),
      end = at - offset + shown;
    return {
      works: order.slice(end - shown, end),
      total: next || offset ? 0 : works.length,
      more: end < works.length || next ? page + 1 : 0,
      // Only this many were compared with each other.
      ...((next || offset) && { within: most }),
    };
  }
  // An empty answer about a paper that is known to have some must not look like
  // the truth. Some publishers keep these lists from Semantic Scholar.
  const known = (kind, seeds, page) => (list) =>
    isEmpty(list) &&
    (page > 1 ||
      seeds.some((s) => (kind === "refs" ? s.refs.length : s.cites)));
  // Works that several of the starting papers cite come first.
  async function references(seeds, page = 1, newest = false) {
    const count = new Map(),
      from = seeds.map((s) => s.id).filter(Boolean);
    for (const s of seeds)
      for (const id of new Set(s.refs)) count.set(id, (count.get(id) || 0) + 1);
    if (!count.size)
      return seeds.length > 1
        ? nothing
        : byScholar("refs", seeds, page, newest);
    const mark = (list) => ({
      ...list,
      works: list.works.map((w) => ({ ...w, ...bond(w, seeds) })),
    });
    return either(
      async () => {
        if (from.length === 1 || newest)
          return mark(
            await listed(
              {
                filter:
                  "cited_by:" + from.slice(0, 50).join("|") + past(newest),
                sort: newest ? "publication_date:desc" : "cited_by_count:desc",
              },
              page,
            ),
          );
        const ids = [...count]
            .filter(([id]) => !from.includes(id))
            .sort((a, b) => b[1] - a[1])
            .map(([id]) => id),
          list = mark(
            await listed(
              {
                filter:
                  "openalex:" + ids.slice(page * 50 - 50, page * 50).join("|"),
              },
              1,
            ),
          );
        list.works.sort((a, b) => b.citedBy - a.citedBy || b.cites - a.cites);
        return {
          works: list.works,
          total: ids.length,
          more: page * 50 < ids.length ? page + 1 : 0,
        };
      },
      () => byScholar("refs", seeds, page, newest),
      known("refs", seeds, page),
    );
  }
  // Some records carry an impossible date far in the future.
  const past = (newest) =>
    newest ? ",publication_year:<" + (new Date().getFullYear() + 2) : "";
  async function citations(seeds, page = 1, newest = false) {
    const ids = seeds.map((s) => s.id).filter(Boolean);
    if (!ids.length)
      return seeds.length > 1
        ? nothing
        : byScholar("cites", seeds, page, newest);
    return either(
      async () => {
        const list = await listed(
          {
            filter: "cites:" + ids.slice(0, 50).join("|") + past(newest),
            sort: newest ? "publication_date:desc" : "cited_by_count:desc",
          },
          page,
        );
        return {
          ...list,
          works: list.works.map((w) => ({ ...w, ...bond(w, seeds) })),
        };
      },
      () => byScholar("cites", seeds, page, newest),
      known("cites", seeds, page),
    );
  }
  async function search(text, page = 1) {
    const arxiv =
        arxivIn(text) || text.match(/^\s*(\d{4}\.\d{4,5})(?:v\d+)?\s*$/)?.[1],
      doi = doiIn(text) || (arxiv && "10.48550/arxiv." + arxiv.toLowerCase());
    if (doi) {
      const work = await one("doi:" + doi);
      return { works: work ? [work] : [], total: work ? 1 : 0, more: 0 };
    }
    return either(
      () => listed({ search: text }, page, 25),
      async () => {
        const offset = (page - 1) * 25,
          data = await scholar("graph/v1/paper/search", {
            query: text,
            limit: 25,
            offset,
          });
        return {
          works: distinct((data?.data || []).map(fromScholar)),
          total: data?.total || 0,
          more: data?.next ? page + 1 : 0,
        };
      },
    );
  }

  // Small words belong to the last name: Laurens van der Maaten. Chinese names
  // stay in one piece.
  function surname(name) {
    const text = String(name || "").trim();
    return /[\u3400-\u9fff]/.test(text)
      ? text
      : text
          .replace(suffix, "")
          .match(/(?:(?<=\S\s+)\p{Ll}[\p{Ll}']*\s+)*\S+$/u)?.[0] || "";
  }
  function nameParts(name) {
    const last = surname(name);
    return {
      last,
      first: String(name || "")
        .replace(suffix, "")
        .slice(0, last ? -last.length : undefined)
        .trim(),
      more: String(name || "").match(suffix)?.[1] || "",
    };
  }
  function byline(w, most = 3) {
    const names = w.authors.slice(0, most).join(", ");
    return (
      names +
      (w.authors.length > most ? " " + T("等 {0} 人", w.authors.length) : "")
    );
  }
  function citation(w) {
    const list = w.authors,
      names = (
        list.length > 20 ? [...list.slice(0, 19), list.at(-1)] : list
      ).map((name) => {
        const { last, first, more } = nameParts(name);
        if (!first) return name;
        const initials = first
          .split(/\s+/)
          .map((part) =>
            part
              .split("-")
              .filter(Boolean)
              .map((piece) => piece[0].toUpperCase() + ".")
              .join("-"),
          )
          .join(" ");
        return last + ", " + initials + (more ? ", " + more : "");
      });
    const people =
      names.length > 1
        ? names.slice(0, -1).join(", ") +
          (list.length > 20 ? ", . . . " : ", & ") +
          names.at(-1)
        : names[0] || "[Authors]";
    const venue =
      w.venue &&
      " " +
        w.venue +
        (w.volume
          ? ", " + w.volume + (w.issue ? "(" + w.issue + ")" : "")
          : "") +
        (w.pages ? ", " + w.pages : "") +
        ".";
    return (
      people +
      (people.endsWith(".") ? "" : ".") +
      " (" +
      (w.year || "n.d.") +
      "). " +
      w.title +
      (/[.?!]$/.test(w.title) ? "" : ".") +
      (venue || "") +
      (w.doi ? " https://doi.org/" + w.doi : "")
    );
  }

  // School sign-ins recognise the publisher's own address, not doi.org.
  async function publisher(w) {
    if (!w.doi) return w.page || w.free;
    const data = await ask(
      "https://api.crossref.org/works/" + encodeURIComponent(w.doi),
      { timeout: pace.publisher },
    ).catch(() => null);
    return (
      web(data?.message?.resource?.primary?.URL) || "https://doi.org/" + w.doi
    )
      .replace(/^http:/i, "https:")
      .replace(
        /^https:\/\/linkinghub\.elsevier\.com\/retrieve\/pii\//i,
        "https://www.sciencedirect.com/science/article/pii/",
      );
  }

  return {
    pace,
    plain,
    doiIn,
    arxivIn,
    fromOpenAlex,
    fromScholar,
    keyOf,
    names,
    titleOf,
    distinct,
    clues,
    startsWith,
    headlines,
    identify,
    one,
    telling,
    similar,
    references,
    citations,
    search,
    surname,
    nameParts,
    byline,
    citation,
    publisher,
  };
})();
