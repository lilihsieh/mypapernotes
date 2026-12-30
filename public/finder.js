// The page for finding papers: a search, related work for one paper or a whole
// folder, and a map of it. It covers the library or the open paper, and both
// stay exactly as they were underneath.
const Finder = (() => {
  const root = $("#finder"),
    views = new Map(),
    met = new Map();
  let view = null,
    owned = new Map(),
    wished = new Map(),
    shown = [],
    map = null,
    returnTo = null;
  const isOpen = () => !!view;
  const count = (n) => n.toLocaleString(T.locale);
  const act = (go, icon, text, className = "", title = "") =>
    '<button type="button" data-go="' +
    go +
    '" class="' +
    className +
    '"' +
    (title ? ' title="' + E(title) + '" aria-label="' + E(title) + '"' : "") +
    ">" +
    I(icon) +
    "<span>" +
    text +
    "</span></button>";
  const link = (href, icon, text, go = "", className = "") =>
    '<a class="find-link ' +
    className +
    '" target="_blank" rel="noopener noreferrer" data-go="' +
    go +
    '" href="' +
    E(href) +
    '">' +
    I(icon) +
    "<span>" +
    text +
    "</span></a>";
  const scholarSearch = (text) =>
    "https://scholar.google.com/scholar?" + new URLSearchParams({ q: text });

  // The papers that were opened from here last, to know their PDFs again.
  function openedWorks() {
    try {
      return JSON.parse(readPreference("margin.opened")).filter((w) => w.title);
    } catch {
      return [];
    }
  }
  const setOpened = (works) =>
    savePreference("margin.opened", JSON.stringify(works));
  // Which published work an imported PDF is. That is stored with the paper.
  async function remember(id, found, chosen) {
    const study = await Study.keepWork(id, found, chosen);
    await arrived(Catalog.workOf(study));
  }
  // A paper on the reading list is no longer missing once its PDF is here.
  async function arrived(w) {
    const names = Related.names(w).filter(Boolean),
      keys = Shelf.contents()
        .wishes.filter(({ work }) =>
          Related.names(work).some((name) => names.includes(name)),
        )
        .map(({ key }) => key.slice(5));
    try {
      for (const key of keys) await Catalog.wish(db, key, null);
      if (keys.length) await Shelf.refresh();
    } catch {
      // It stays on the list, and the reader can remove it there.
    }
  }
  // A PDF from a publisher often has a poor title. When the reader opened that
  // paper from here or kept it for later, its real title, authors and citation
  // are already known.
  function expect(w) {
    const { id, s2, doi, arxiv, title, year, venue, volume, issue, pages } = w,
      authors = w.authors.slice(0, 20),
      work = {
        id,
        s2,
        doi,
        arxiv,
        title,
        authors,
        year,
        venue,
        volume,
        issue,
        pages,
        cite: Related.citation(w),
      };
    setOpened([
      work,
      ...openedWorks()
        .filter((o) => o.title !== title)
        .slice(0, 29),
    ]);
  }
  const expected = (parts) =>
    [...Shelf.contents().wishes.map(({ work }) => work), ...openedWorks()].find(
      (w) => Related.startsWith(parts, w),
    );
  // Removing a paper from the library removes it from here as well.
  function forget(paper) {
    const mine = new Set(namesOf(paper)),
      opened = openedWorks(),
      left = opened.filter((w) => !everyName(w).some((name) => mine.has(name)));
    if (left.length < opened.length) setOpened(left);
    views.delete("paper:" + paper.id);
  }

  const everyName = (w) =>
    [...Related.names(w), Related.titleOf(w)].filter(Boolean);
  // The names of a paper in the library. Before it is recognised, only its title
  // and file name can tell.
  function namesOf(p) {
    const work = Catalog.workOf(p.study),
      file = p.fileName.replace(/\.pdf$/i, "");
    if (work) return Related.names(work);
    return [
      ...everyName({
        title: p.title,
        authors: p.author ? [p.author.split(/[,;]| and | & /)[0]] : [],
      }),
      ...Related.names({
        title: file,
        arxiv: Related.arxivIn("arxiv:" + file),
      }),
    ];
  }
  // Which works are in the library already, under any name they are known by.
  function lookThrough() {
    owned = new Map();
    for (const p of Shelf.contents().papers)
      for (const name of namesOf(p)) owned.set(name, p.id);
    wished = new Map();
    for (const { work, key } of Shelf.contents().wishes)
      for (const name of Related.names(work))
        if (name) wished.set(name, key.slice(5));
  }
  const wishOf = (w) =>
    Related.names(w)
      .map((name) => wished.get(name))
      .find(Boolean) || "";
  const ownId = (w) =>
    everyName(w)
      .map((name) => owned.get(name))
      .find(Boolean) || 0;

  // Every view has a name, which the browser's history can hold.
  function create(key) {
    const [, kind = "work", rest] =
      key.match(/^(start|paper|folder|q)(?::(.*))?$/s) || [];
    return {
      key,
      kind,
      ref: kind === "q" ? rest : Number(rest),
      seeds: null,
      members: "",
      missing: [],
      busy: false,
      error: null,
      step: [T("準備中"), 0.02],
      tab: "similar",
      sort: { similar: "match", refs: "cites", cites: "cites" },
      map: false,
      chosen: "",
      lists: {},
      part: 0,
      picking: null,
      open: new Set(),
      note: "",
      scroll: 0,
      focus: "",
    };
  }
  function open(key, work) {
    if (work) met.set(key, work);
    if (d.open) d.close();
    if (view?.key === key) return;
    // A folder starts again when other papers would be used than last time.
    const before = views.get(key);
    if (before?.kind === "folder" && before.members !== membersKey(before))
      views.delete(key);
    const { depth = 0, layer = 0 } = history.state || {};
    history.pushState(
      {
        finder: key,
        depth: depth + 1,
        layer: view ? layer + 1 : 1,
        home: Shelf.isHome(),
      },
      "",
    );
    show(key);
  }
  function show(key) {
    if (view) leaveView();
    else cover(key);
    view = views.get(key) || create(key);
    // Going back should not need the internet, but memory has a limit.
    views.delete(key);
    views.set(key, view);
    if (views.size > 40) views.delete(views.keys().next().value);
    $("#findText").value = view.kind === "q" ? view.ref : "";
    draw();
    $(".find-scroll").scrollTop = view.scroll;
    const last =
      view.focus &&
      root.querySelector('[data-key="' + CSS.escape(view.focus) + '"] button');
    if (last) last.focus({ preventScroll: true });
    else if (view.kind === "start" && matchMedia("(pointer: fine)").matches)
      $("#findText").focus({ preventScroll: true });
    else $("#finderTitle").focus({ preventScroll: true });
    if (view.kind === "q") {
      if (!view.lists.found) loadList(view);
    } else if (view.kind !== "start" && !view.seeds) loadSeeds(view);
  }
  function leaveView() {
    view.scroll = $(".find-scroll").scrollTop;
    // Safari does not focus a button that was clicked, so clicks count as well.
    view.focus =
      document.activeElement?.closest?.("#finder [data-key]")?.dataset.key ||
      view.focus;
  }
  const beneath = () => ["header", "#shelf", "#reader"].map($);
  function cover(key) {
    const paper = key.match(/^paper:(\d+)$/)?.[1],
      row = '#shelfRows .shelf-paper-title[data-id="' + paper + '"]';
    // The library draws its rows again, so a row is found by its number.
    returnTo = paper ? () => $(row) : () => opener;
    const opener = document.activeElement;
    if (!Shelf.isHome()) {
      speaker.stop();
      clearSelection();
    }
    shell();
    for (const el of beneath()) el.inert = true;
    document.body.classList.add("finding");
    root.hidden = false;
    if (db)
      Shelf.refresh().then(
        () => view && redraw(view),
        () => {},
      );
  }
  // Tells whether the page was open.
  function hide() {
    if (!view) return false;
    leaveView();
    view = null;
    root.hidden = true;
    document.body.classList.remove("finding");
    for (const el of beneath()) el.inert = false;
    if (Shelf.isHome()) returnTo()?.focus({ preventScroll: true });
    return true;
  }
  const close = () => Shelf.goBack(history.state?.layer || 1, showBeneath);
  function showBeneath() {
    hide();
    history.replaceState(
      Shelf.isHome()
        ? { library: true }
        : { paperView: true, id: doc.id, depth: 1 },
      "",
    );
  }
  // Runs first when the reader goes back or forward. Tells whether the right
  // page is in view now, or the library or a paper still has to open.
  function popped(state) {
    if (state?.finder) {
      show(state.finder);
      return true;
    }
    if (!hide()) return false;
    return state?.paperView
      ? !Shelf.isHome() && doc?.id === state.id
      : Shelf.isHome();
  }

  // A paper is recognised once. After that, its number is enough.
  async function recognise(id) {
    const study = await Catalog.details(db, id),
      known = Catalog.workOf(study),
      key = known && Related.keyOf(known);
    let work = key && (await Related.one(key));
    if (work && study.work) return work;
    if (!work) {
      const paper = doc?.id === id ? doc : await stored(id);
      work = paper && (await Related.identify(paper, () => titlesIn(paper)));
    }
    // Without space for it, the paper is recognised again next time.
    if (work) await remember(id, work).catch(() => {});
    return work || null;
  }
  const titlesIn = async (paper) =>
    paper?.file
      ? PaperFile.use(paper, async (reader) => {
          const page = await reader.getPage(1);
          return Related.headlines((await page.getTextContent()).items);
        })
      : [];
  const stored = (id) =>
    new Promise((resolve, reject) => {
      const r = store().get(id);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  function membersOf(folder) {
    const { papers, folders } = Shelf.contents();
    const ids = folders.find((f) => f.id === folder)?.paperIds || [];
    return papers
      .filter((p) => ids.includes(p.id))
      .sort((a, b) => (b.lastOpened || b.id) - (a.lastOpened || a.id));
  }
  // A large folder is used in parts, beginning with what was read last. The
  // order inside a part makes no difference to what is found.
  const atOnce = 20;
  const partOf = (v) =>
    membersOf(v.ref).slice(v.part * atOnce, (v.part + 1) * atOnce);
  const membersKey = (v) =>
    partOf(v)
      .map((p) => p.id)
      .sort()
      .join();
  async function loadSeeds(v) {
    if (v.busy) return;
    v.busy = true;
    v.error = null;
    const step = (text, value) => {
      v.step = [text, value];
      progress(v);
    };
    step(T("辨識論文"), 0.08);
    try {
      if (v.kind === "folder") {
        v.members = membersKey(v);
        const members = partOf(v),
          found = new Array(members.length).fill(null);
        let next = 0,
          done = 0,
          failed = null;
        const worker = async () => {
          while (next < members.length) {
            const n = next++;
            try {
              found[n] = await recognise(members[n].id);
            } catch (error) {
              failed = error;
            }
            step(
              T("辨識論文 · {0} / {1}", ++done, members.length),
              0.05 + (0.45 * done) / members.length,
            );
          }
        };
        // More at once would be impolite to a free service.
        await Promise.all([worker(), worker(), worker()]);
        // One slow answer should not keep the other papers from being used.
        if (failed && !found.some(Boolean)) throw failed;
        v.missing = members.filter((_, n) => !found[n]);
        v.seeds = Related.distinct(found.filter(Boolean));
      } else {
        const work =
          v.kind === "paper"
            ? await recognise(v.ref).catch((error) => {
                // The reader can search by title while Crossref is too slow.
                if (error.code === "down") return null;
                throw error;
              })
            : met.get(v.key) || (await Related.one(v.key));
        v.seeds = work ? [work] : [];
        if (!work && v.kind === "paper") await suggest(v);
      }
    } catch (error) {
      v.error = error;
    }
    v.busy = false;
    if (v.seeds?.length) loadList(v);
    else redraw(v);
  }
  // The reader points out the right work when a paper was not recognised.
  async function suggest(v) {
    const paper = doc?.id === v.ref ? doc : await stored(v.ref),
      { titled, guess } = paper ? Related.clues(paper) : { guess: "" },
      [title] = titled ? [] : await titlesIn(paper).catch(() => []);
    v.picking = { text: title || guess, list: null };
  }

  const listName = (v) =>
    v.kind === "q"
      ? "found"
      : v.tab === "similar"
        ? "similar"
        : v.tab + ":" + v.sort[v.tab];
  const emptyList = () => ({
    works: [],
    total: 0,
    more: 1,
    busy: false,
    ready: false,
    error: null,
  });
  async function loadList(v) {
    const list = (v.lists[listName(v)] ||= emptyList()),
      { tab, sort } = v;
    if (list.busy) return;
    list.busy = true;
    list.error = null;
    const base = v.kind === "folder" ? 0.5 : 0.1;
    v.step = [T("讀取論文資料"), base];
    redraw(v);
    try {
      const page = list.more || 1,
        newest = sort[tab] === "year",
        got =
          v.kind === "q"
            ? await Related.search(v.ref, page)
            : tab === "refs"
              ? await Related.references(v.seeds, page, newest)
              : tab === "cites"
                ? await Related.citations(v.seeds, page, newest)
                : await Related.similar(v.seeds, (text, part) => {
                    v.step = [text, base + part * (1 - base)];
                    progress(v);
                  });
      list.works = Related.distinct([...list.works, ...got.works]);
      list.total = got.total;
      list.more = got.more;
      list.gap = got.gap;
      list.within = got.within;
      list.ready = true;
    } catch (error) {
      list.error = error;
    }
    list.busy = false;
    redraw(v);
  }
  // Someone who uses the keyboard goes on at the first of the new papers.
  async function loadMore(v, byKeyboard) {
    const name = listName(v),
      before = v.lists[name].works.length;
    await loadList(v);
    if (byKeyboard && v === view && name === listName(v))
      root
        .querySelectorAll(".find-list .find-title")
        [before]?.focus({ preventScroll: true });
  }
  // Drawing again keeps the place on the page and the control in use.
  function redraw(v) {
    if (v !== view) return;
    const area = $(".find-scroll"),
      y = area.scrollTop,
      el = document.activeElement,
      inside = $(".find-page").contains(el),
      key = inside && el.closest("[data-key]")?.dataset.key,
      quote = (name, value) =>
        "[data-" + name + '="' + CSS.escape(value) + '"]',
      same = ["go", "tab", "start", "order", "guess"]
        .filter((name) => name in el.dataset)
        .map((name) => quote(name, el.dataset[name]))
        .join("");
    draw();
    area.scrollTop = y;
    if (!inside) return;
    const again =
      same &&
      root.querySelector(
        ".find-page " + (key ? quote("key", key) + " " : "") + same,
      );
    (again || $("#finderTitle")).focus({ preventScroll: true });
  }
  const meter = (v) => workMeter(...v.step, { estimated: true });
  function progress(v) {
    const box = v === view && $(".find-wait");
    if (box) box.innerHTML = meter(v);
  }

  // Pieces of the page
  const about = (w) =>
    [
      Related.byline(w),
      w.year || "",
      w.venue,
      w.cites ? T("被引用 {0} 次", count(w.cites)) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  function reasons(w, v) {
    const many = v.seeds?.length > 1,
      list = [];
    if (!many && v.tab !== "similar") return list;
    if (w.citedBy)
      list.push(
        many
          ? T("你選的論文有 {0} 篇引用了它", w.citedBy)
          : T("你選的論文引用了它"),
      );
    if (w.citing)
      list.push(
        many
          ? T("它引用了 {0} 篇你選的論文", w.citing)
          : T("它引用了你選的論文"),
      );
    if (w.co > 1)
      list.push(
        T("{0} 篇研究同時引用", count(w.co)) +
          (many ? T("它和你選的論文") : T("兩者")),
      );
    else if (w.shared > 1)
      list.push(T("和你選的論文有 {0} 篇相同的參考文獻", w.shared));
    return list.slice(0, 2);
  }
  const canOpenAtSchool = (w) => !!w.doi;
  function actions(w, isStart) {
    const mine = ownId(w),
      main = mine
        ? act("read", "book-open", T("閱讀"), "strong")
        : w.arxiv
          ? act(
              "import",
              "download",
              T("匯入閱讀"),
              "strong",
              T("從 arXiv 下載 PDF 並匯入"),
            )
          : w.free
            ? link(w.free, "external-link", T("免費全文"), "free", "strong")
            : canOpenAtSchool(w)
              ? act("school", "library", T("學校圖書館"), "strong")
              : "";
    return (
      '<div class="find-actions">' +
      main +
      (isStart ? "" : act("related", "network", T("找相關論文"))) +
      (mine || !db ? "" : laterButton(w)) +
      "</div>"
    );
  }
  function laterButton(w) {
    const on = !!wishOf(w);
    return act(
      "later",
      on ? "check" : "plus",
      on ? T("已在待讀") : T("加入待讀"),
      on ? "find-later" : "",
      on ? T("從待讀移除") : T("先記下來，之後再讀"),
    );
  }
  function details(w) {
    const direct = !ownId(w) && !w.arxiv && !w.free;
    return (
      '<div class="find-more">' +
      (w.abstract
        ? "<p>" + E(w.abstract) + "</p>"
        : '<p class="muted">' + T("資料庫沒有這篇論文的摘要。") + "</p>") +
      '<div class="find-links">' +
      (canOpenAtSchool(w) && !direct
        ? act("school", "library", T("學校圖書館"))
        : "") +
      (w.doi
        ? link(
            "https://doi.org/" + w.doi,
            "external-link",
            T("出版社網頁"),
            "free",
          )
        : "") +
      (w.free && (w.arxiv || ownId(w))
        ? link(w.free, "external-link", T("免費全文"), "free")
        : "") +
      link(scholarSearch(w.title), "search", T("Google 學術搜尋"), "free") +
      act("cite", "copy", T("複製引用（APA）")) +
      "</div></div>"
    );
  }
  function row(w, tag = "li") {
    const v = view,
      n = shown.push(w) - 1,
      key = Related.keyOf(w),
      isOpen = v.open.has(key),
      marks = [
        ...(v.seeds?.includes(w) ? [T("你選的論文")] : []),
        ...(ownId(w) ? [T("已在我的論文")] : []),
        ...(w.retracted ? [T("已撤稿")] : []),
      ];
    return (
      "<" +
      tag +
      ' class="find-row" data-n="' +
      n +
      '" data-key="' +
      E(key) +
      '"><button type="button" class="find-title" data-go="more" aria-expanded="' +
      isOpen +
      '" title="' +
      (isOpen ? T("收合摘要") : T("看摘要")) +
      '">' +
      E(w.title) +
      '</button><p class="find-by">' +
      E(about(w)) +
      "</p>" +
      (marks.length
        ? '<p class="find-marks">' +
          marks
            .map(
              (m) =>
                "<span" +
                (m === T("已撤稿") ? ' class="warn"' : "") +
                ">" +
                m +
                "</span>",
            )
            .join("") +
          "</p>"
        : "") +
      (reasons(w, v).length
        ? '<p class="find-why">' + reasons(w, v).join(T("，")) + "</p>"
        : "") +
      (v.picking
        ? '<div class="find-actions">' +
          act("pick", "check", T("就是這篇"), "strong") +
          "</div>"
        : actions(w, v.seeds?.includes(w))) +
      (v.note === key ? afterSchool() : "") +
      (isOpen ? details(w) : "") +
      "</" +
      tag +
      ">"
    );
  }
  const afterSchool = () =>
    '<div class="find-note" role="status"><p>' +
    T("在新分頁登入並下載 PDF 後，回到這裡匯入，或直接把檔案拖進來。") +
    "</p>" +
    act("upload", "upload", T("匯入 PDF")) +
    "</div>";
  const box = (icon, text, more = "") =>
    '<div class="find-empty">' +
    I(icon) +
    "<p>" +
    text +
    "</p>" +
    more +
    "</div>";
  const problem = (error) =>
    box(
      "triangle-alert",
      E(error.code ? error.message : T("發生問題，請再試一次。")),
      act("retry", "", T("再試一次"), "strong"),
    );
  const waiting = (v) =>
    '<div class="find-wait" role="status">' + meter(v) + "</div>";
  const footer = () =>
    '<footer class="find-foot">' +
    T("論文資料來自") +
    ' <a href="https://openalex.org/" target="_blank" rel="noopener noreferrer">OpenAlex</a>' +
    T("、") +
    '<a href="https://www.semanticscholar.org/" target="_blank" rel="noopener noreferrer">Semantic Scholar</a> ' +
    T("和") +
    ' <a href="https://www.crossref.org/" target="_blank" rel="noopener noreferrer">Crossref</a>' +
    T(
      "。查詢時只會送出 DOI、論文標題與作者，或你輸入的文字。分不出標題時會先問你。PDF 和筆記不會離開這台裝置。",
    ) +
    "</footer>";

  function listHTML(v) {
    const list = v.lists[listName(v)];
    if (!list || (list.busy && !list.ready)) return waiting(v);
    if (list.error && !list.ready) return problem(list.error);
    if (!list.works.length)
      return box(
        "inbox",
        v.kind === "q"
          ? T("找不到符合的論文。試試英文關鍵字，或貼上論文的 DOI。")
          : v.tab === "refs"
            ? T("資料庫沒有這篇論文的參考文獻。")
            : v.tab === "cites"
              ? T("目前還沒有資料庫收錄的研究引用它。")
              : T(
                  "還找不到相關論文。它可能太新，或資料庫沒有它的參考文獻。可以改用關鍵字搜尋。",
                ),
      );
    const works = sorted(v, list.works);
    return (
      (list.gap
        ? '<div class="find-note"><p>' +
          T("有一個論文資料庫暫時沒有回應，可能還有相似的論文沒有列出來。") +
          "</p>" +
          act("again", "", T("再試一次")) +
          "</div>"
        : "") +
      (list.within
        ? '<p class="find-hint">' +
          T("這份清單很長，只在其中 {0} 篇裡排序。", count(list.within)) +
          "</p>"
        : "") +
      (v.map && v.kind !== "q"
        ? mapHTML()
        : '<ul class="find-list">' +
          works.map((w) => row(w)).join("") +
          "</ul>") +
      (list.error ? problem(list.error) : "") +
      (list.busy
        ? waiting(v)
        : list.more && !list.error
          ? '<div class="find-next">' +
            act("next", "", T("載入更多"), "shelf-outline") +
            "</div>"
          : "")
    );
  }
  // The databases sort long lists themselves. The similar papers are all here.
  function sorted(v, works) {
    const by = { year: (w) => w.when, cites: (w) => w.cites }[v.sort.similar];
    return v.kind !== "q" && v.tab === "similar" && by
      ? [...works].sort((a, b) => by(b) - by(a))
      : works;
  }

  function startPage() {
    const { papers, folders } = Shelf.contents(),
      recent = [...papers]
        .sort((a, b) => (b.lastOpened || b.id) - (a.lastOpened || a.id))
        .slice(0, 8),
      full = folders.filter((f) => f.paperIds.length > 1);
    return (
      '<h1 id="finderTitle" tabindex="-1">' +
      T("找學術論文") +
      '</h1><p class="find-lead">' +
      T("在上面輸入關鍵字、論文標題或 DOI，或從你的論文開始，找相似的研究。") +
      "</p>" +
      (School.current()
        ? ""
        : '<div class="find-tip">' +
          I("library") +
          "<p>" +
          T(
            "有些論文（例如 IEEE）要用學校帳號才能看全文。先選好學校，之後就能直接從這裡打開。",
          ) +
          "</p>" +
          act("setSchool", "", T("設定學校圖書館"), "shelf-outline") +
          "</div>") +
      (recent.length
        ? "<h2>" +
          T("從你的論文開始") +
          "</h2><ul class=find-own>" +
          full
            .map(
              (f) =>
                '<li><button type="button" data-go="own" data-start="folder:' +
                f.id +
                '">' +
                I("folder") +
                "<span><strong>" +
                E(f.name) +
                "</strong><small>" +
                (f.paperIds.length > atOnce
                  ? T(
                      "資料夾 · 共 {0} 篇論文，先用最近閱讀的 {1} 篇",
                      f.paperIds.length,
                      atOnce,
                    )
                  : T("整個資料夾 · {0} 篇論文", f.paperIds.length)) +
                "</small></span>" +
                I("chevron-right") +
                "</button></li>",
            )
            .join("") +
          recent
            .map(
              (p) =>
                '<li><button type="button" data-go="own" data-start="paper:' +
                p.id +
                '">' +
                I("file-text") +
                "<span><strong>" +
                E(p.title) +
                "</strong><small>" +
                E(p.author || p.fileName) +
                "</small></span>" +
                I("chevron-right") +
                "</button></li>",
            )
            .join("") +
          "</ul>" +
          (papers.length > recent.length
            ? '<p class="find-hint">' +
              T("其他論文請在「我的論文」按「⋯」，再選「找相關論文」。") +
              "</p>"
            : "")
        : "")
    );
  }
  function searchPage(v) {
    const list = v.lists.found;
    return (
      '<p class="find-kind">' +
      T("搜尋結果") +
      (list?.total ? " " + T("· 共 {0} 篇", count(list.total)) : "") +
      '</p><h1 id="finderTitle" tabindex="-1">' +
      E(v.ref) +
      "</h1>" +
      listHTML(v) +
      '<div class="find-else"><p>' +
      T("沒有想找的論文？也可以到這些網站搜尋：") +
      "</p>" +
      link(School.searchIEEE(v.ref), "library", "IEEE Xplore") +
      link(scholarSearch(v.ref), "search", T("Google 學術搜尋")) +
      "</div>"
    );
  }
  // What is known about the start before the databases answer.
  function nameOf(v) {
    const { papers, folders } = Shelf.contents();
    if (v.kind === "folder")
      return folders.find((f) => f.id === v.ref)?.name || T("這個資料夾");
    if (v.kind === "paper")
      return (
        v.seeds?.[0]?.title ||
        papers.find((p) => p.id === v.ref)?.title ||
        (doc?.id === v.ref ? doc.title : T("論文"))
      );
    return v.seeds?.[0]?.title || met.get(v.key)?.title || T("論文");
  }
  function seedPage(v) {
    const head =
      '<p class="find-kind">' +
      (v.kind === "folder"
        ? T("從資料夾找相關論文")
        : T("從這篇論文找相關研究")) +
      '</p><h1 id="finderTitle" tabindex="-1">' +
      E(nameOf(v)) +
      "</h1>";
    if (v.picking) return head + picker(v);
    if (v.error) return head + problem(v.error);
    if (!v.seeds) return head + waiting(v);
    if (!v.seeds.length)
      return (
        head +
        (v.kind === "folder" ? startingPapers(v) : "") +
        box("inbox", T("找不到這篇論文的資料，請改用標題或關鍵字搜尋。"))
      );
    const [w] = v.seeds,
      single = v.kind !== "folder",
      n = single ? shown.push(w) - 1 : -1;
    return (
      head +
      (single
        ? '<div class="find-seed" data-n="' +
          n +
          '" data-key="seed"><p class="find-by">' +
          E(about(w)) +
          "</p>" +
          (w.retracted
            ? '<p class="find-marks"><span class="warn">' +
              T("已撤稿") +
              "</span></p>"
            : "") +
          (v.kind === "paper"
            ? '<p class="find-wrong">' +
              T("不是這篇嗎？") +
              act("wrong", "", T("選出正確的論文")) +
              "</p>"
            : actions(w, true)) +
          (v.note === Related.keyOf(w) ? afterSchool() : "") +
          (v.kind === "paper" ? "" : details(w)) +
          "</div>"
        : startingPapers(v)) +
      tabsHTML(v) +
      listHTML(v)
    );
  }
  function startingPapers(v) {
    const all = membersOf(v.ref).length,
      parts = Array.from({ length: Math.ceil(all / atOnce) }, (_, n) => [
        n * atOnce + 1,
        Math.min(all, (n + 1) * atOnce),
      ]);
    return (
      '<details class="find-seeds"' +
      (v.seeds.length ? "" : " open") +
      "><summary>" +
      (parts.length > 1
        ? T("以 {0} 篇論文為起點，資料夾共有 {1} 篇", v.seeds.length, all)
        : T("以 {0} 篇論文為起點", v.seeds.length)) +
      (v.missing.length ? T("，有 {0} 篇認不出來", v.missing.length) : "") +
      I("chevron-down") +
      "</summary>" +
      (parts.length > 1
        ? "<p>" +
          T(
            "資料夾有 {0} 篇論文，一次最多用 {1} 篇，從最近閱讀的開始。",
            all,
            atOnce,
          ) +
          ' <label class="shelf-sort"><select data-part aria-label="' +
          T("用哪些論文當起點") +
          '">' +
          parts
            .map(
              ([from, to], n) =>
                '<option value="' +
                n +
                '"' +
                (n === v.part ? " selected" : "") +
                ">" +
                T("第 {0} 到 {1} 篇", from, to) +
                "</option>",
            )
            .join("") +
          "</select><i>" +
          I("chevron-down") +
          "</i></label></p>"
        : "") +
      "<ul>" +
      v.seeds.map((w) => "<li>" + E(w.title) + "</li>").join("") +
      v.missing
        .map(
          (p) =>
            '<li class="lost">' +
            E(p.title) +
            '<button type="button" data-go="own" data-start="paper:' +
            p.id +
            '">' +
            T("選出正確的論文") +
            "</button></li>",
        )
        .join("") +
      "</ul></details>"
    );
  }
  function picker(v) {
    const { text, list } = v.picking;
    return (
      '<div class="find-pick"><p>' +
      (v.seeds?.length
        ? T("請搜尋並選出正確的論文，網站會記住你的選擇。")
        : T("沒辦法自動認出這篇論文。請用英文標題搜尋，再選出正確的那一篇。")) +
      '</p><form class="find-guess"><input type="search" data-guess="" aria-label="' +
      T("論文標題或 DOI") +
      '" placeholder="' +
      T("論文標題或 DOI") +
      '" autocomplete="off" value="' +
      E(text) +
      '"><button class="green" type="submit">' +
      I("search") +
      T("搜尋") +
      '</button></form><p class="find-hint">' +
      T("按「搜尋」後，只有這一行文字會送到論文資料庫。") +
      "</p>" +
      (!list
        ? ""
        : list.busy
          ? waiting(v)
          : list.error
            ? problem(list.error)
            : list.works.length
              ? '<ul class="find-list">' +
                list.works.map((w) => row(w)).join("") +
                "</ul>"
              : box("inbox", T("找不到符合的論文，試試標題裡的其他字。"))) +
      (v.seeds?.length ? act("keep", "x", T("取消"), "shelf-outline") : "") +
      "</div>"
    );
  }
  async function guess(v, text) {
    const list = { ...emptyList(), busy: true };
    v.picking = { text, list };
    v.step = [T("搜尋論文"), 0.3];
    redraw(v);
    try {
      list.works = (await Related.search(text)).works;
    } catch (error) {
      list.error = error;
    }
    list.busy = false;
    redraw(v);
  }

  const tabs = {
    similar: [
      T("相似論文"),
      T("常和你選的論文一起被引用，或參考文獻相近的研究。"),
    ],
    refs: [T("參考文獻"), T("你選的論文引用了這些研究。")],
    cites: [T("後續研究"), T("這些研究後來引用了你選的論文。")],
  };
  const orders = {
    match: T("最相關"),
    cites: T("最多人引用"),
    year: T("最新"),
  };
  function tabsHTML(v) {
    const [w] = v.seeds,
      one = v.seeds.length === 1,
      totals = {
        similar: 0,
        refs:
          v.lists["refs:" + v.sort.refs]?.total || (one ? w.refs.length : 0),
        cites: v.lists["cites:" + v.sort.cites]?.total || (one ? w.cites : 0),
      },
      order = v.sort[v.tab];
    return (
      '<div class="find-tabs"><div role="group" aria-label="' +
      T("論文清單") +
      '">' +
      Object.entries(tabs)
        .map(
          ([name, [text]]) =>
            '<button type="button" data-go="tab" data-tab="' +
            name +
            '" aria-pressed="' +
            (name === v.tab) +
            '">' +
            text +
            (totals[name] ? "<span>" + count(totals[name]) + "</span>" : "") +
            "</button>",
        )
        .join("") +
      '</div><div class="find-tools"><label class="shelf-sort"><select data-order aria-label="' +
      T("排序方式") +
      '">' +
      (v.tab === "similar" ? ["match", "cites", "year"] : ["cites", "year"])
        .map(
          (name) =>
            '<option value="' +
            name +
            '"' +
            (name === order ? " selected" : "") +
            ">" +
            orders[name] +
            "</option>",
        )
        .join("") +
      "</select><i>" +
      I("chevron-down") +
      '</i></label><div class="find-switch" role="group" aria-label="' +
      T("顯示方式") +
      '"><button type="button" data-go="list" aria-pressed="' +
      !v.map +
      '">' +
      I("list") +
      T("清單") +
      '</button><button type="button" data-go="map" aria-pressed="' +
      v.map +
      '">' +
      I("network") +
      T("關係圖") +
      '</button></div></div></div><p class="find-hint">' +
      (v.map
        ? T(
            "每個點是一篇論文：越右邊越新，越上面被引用越多次，線代表引用關係。點一下看論文。",
          )
        : tabs[v.tab][1]) +
      "</p>"
    );
  }

  // The map shows the start and the list, or its first part on a small screen.
  const mapHTML = () =>
    '<div class="find-map"><div><div class="map-area" data-go="" tabindex="0" role="group" aria-label="' +
    T("論文關係圖。用方向鍵選擇論文，內容會顯示在旁邊。") +
    '"><div class="map-canvas"></div><div class="map-tip" hidden></div></div><div class="map-key"><span><i class="start"></i>' +
    T("你選的論文") +
    '</span><span><i class="mine"></i>' +
    T("已在我的論文") +
    "</span><span><i></i>" +
    T("其他論文") +
    '</span></div></div><div class="map-pick" aria-live="polite"><p class="muted">' +
    T("點一下圖上的論文，這裡會顯示摘要和全文按鈕。") +
    "</p></div></div>";
  function drawMap() {
    const area = root.querySelector(".map-area");
    map = null;
    if (!area) return;
    const width = Math.floor(area.clientWidth),
      height = Math.round(Math.min(560, Math.max(360, width * 0.52))),
      list = view.lists[listName(view)],
      works = Related.distinct([
        ...view.seeds,
        ...sorted(view, list.works).slice(0, width < 600 ? 24 : 60),
      ]).filter((w) => w.year),
      papers = works.map((w) => ({
        id: w.id || Related.keyOf(w),
        when: w.when,
        cites: w.cites,
        refs: w.refs,
        label: (Related.surname(w.authors[0]) + " " + w.year).trim(),
        start: view.seeds.includes(w),
        mine: !!ownId(w),
      }));
    if (!papers.length || width < 100) return;
    map = { ...PaperMap.layout(papers, width, height), works, chosen: -1 };
    area.firstChild.innerHTML = PaperMap.draw(map, papers);
    const last = works.findIndex((w) => Related.keyOf(w) === view.chosen);
    if (last >= 0) choose(last);
    area.onpointermove = (e) => {
      if (e.pointerType === "touch") return;
      point(PaperMap.nearest(map, ...spotOf(e, area)));
    };
    area.onpointerleave = () => point(-1);
    area.onclick = (e) => {
      const n = PaperMap.nearest(map, ...spotOf(e, area));
      if (n >= 0) choose(n);
    };
    area.onkeydown = steer;
  }
  function spotOf(e, area) {
    const box = area.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  }
  function mark(n, name) {
    for (const el of root.querySelectorAll(".map-canvas ." + name))
      el.classList.remove(name);
    if (n < 0) return;
    for (const el of root.querySelectorAll(
      '.map-canvas :is([data-dot="' +
        n +
        '"],[data-name="' +
        n +
        '"],[data-a="' +
        n +
        '"],[data-b="' +
        n +
        '"])',
    ))
      el.classList.add(name);
  }
  function point(n) {
    const tip = root.querySelector(".map-tip"),
      area = root.querySelector(".map-area");
    if (!map || map.over === n) return;
    map.over = n;
    mark(n, "over");
    area.classList.toggle("aiming", n >= 0);
    tip.hidden = n < 0;
    if (n < 0) return;
    const w = map.works[n],
      dot = map.dots[n];
    tip.innerHTML = "<strong>" + E(w.title) + "</strong>" + E(about(w));
    tip.style.left =
      Math.max(
        6,
        Math.min(map.width - tip.offsetWidth - 6, dot.x - tip.offsetWidth / 2),
      ) + "px";
    tip.style.top =
      (dot.y - tip.offsetHeight - dot.r - 8 > 0
        ? dot.y - tip.offsetHeight - dot.r - 8
        : dot.y + dot.r + 8) + "px";
  }
  function choose(n) {
    map.chosen = n;
    mark(n, "chosen");
    view.chosen = Related.keyOf(map.works[n]);
    root.querySelector(".map-tip").hidden = true;
    root.querySelector(".map-pick").innerHTML = row(map.works[n], "div");
  }
  function steer(e) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      e.key
    ];
    if (!step || !map) return;
    e.preventDefault();
    const axis = e.key === "ArrowUp" || e.key === "ArrowDown" ? "y" : "x",
      order = map.dots
        .map((dot, n) => [dot[axis], n])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .map(([, n]) => n),
      now = order.indexOf(map.chosen);
    choose(
      order[
        now < 0
          ? order.indexOf(0)
          : Math.max(0, Math.min(order.length - 1, now + step))
      ],
    );
  }

  function draw() {
    const v = view,
      { layer = 1, home = true } = history.state || {},
      back = layer > 1 ? T("上一步") : home ? T("回到我的論文") : T("回到閱讀");
    lookThrough();
    shown = [];
    const button = root.querySelector('.find-bar [data-go="back"]');
    button.title = back;
    button.setAttribute("aria-label", back);
    button.querySelector("span").textContent = back;
    $(".find-page").innerHTML =
      (v.kind === "start"
        ? startPage()
        : v.kind === "q"
          ? searchPage(v)
          : seedPage(v)) + footer();
    drawMap();
  }
  function redrawRow(el, w, go) {
    if (el.dataset.key === "seed") return redraw(view);
    el.outerHTML = row(w, el.localName);
    const now = root.querySelector('[data-n="' + (shown.length - 1) + '"]');
    now
      ?.querySelector('[data-go="' + go + '"]')
      ?.focus({ preventScroll: true });
  }
  function shell() {
    if (root.firstElementChild) return;
    root.innerHTML =
      '<div class="find-bar">' +
      act("back", "chevron-left", T("上一步"), "find-back") +
      '<form class="shelf-search" role="search"><i>' +
      I("search") +
      '</i><input id="findText" type="search" enterkeyhint="search" autocomplete="off" aria-label="' +
      T("輸入關鍵字、論文標題或 DOI") +
      '" placeholder="' +
      T("輸入關鍵字、論文標題或 DOI") +
      '"></form>' +
      act("setSchool", "library", T("學校圖書館"), "find-school") +
      act("upload", "upload", T("匯入 PDF"), "find-upload") +
      act("close", "x", "", "find-close", T("關閉找論文")) +
      '</div><div class="find-scroll"><div class="find-page"></div></div>';
    root.addEventListener("click", click);
    root.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = e.target.querySelector("input").value.trim();
      if (!text) return;
      if (e.target.matches(".find-guess")) guess(view, text);
      else open("q:" + text);
    });
    root.addEventListener("change", (e) => {
      if (e.target.matches("[data-part]")) {
        Object.assign(view, create(view.key), { part: Number(e.target.value) });
        redraw(view);
        return loadSeeds(view);
      }
      if (!e.target.matches("[data-order]")) return;
      view.sort[view.tab] = e.target.value;
      if (view.lists[listName(view)]) redraw(view);
      else loadList(view);
    });
    let width = 0;
    new ResizeObserver(([entry]) => {
      const now = Math.round(entry.contentRect.width);
      if (now !== width && view && map) drawMap();
      width = now;
    }).observe($(".find-page"));
  }
  function click(e) {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    const el = b.closest("[data-n]"),
      w = el && shown[el.dataset.n],
      v = view;
    if (el) v.focus = el.dataset.key;
    switch (b.dataset.go) {
      case "back":
        return history.back();
      case "close":
        return close();
      case "upload":
        return upload.click();
      case "setSchool":
        return School.dialog();
      case "own":
        return open(b.dataset.start);
      case "retry":
        if (v.picking) return guess(v, v.picking.text);
        return v.seeds || v.kind === "q" ? loadList(v) : loadSeeds(v);
      case "again":
        delete v.lists[listName(v)];
        return loadList(v);
      case "next":
        return loadMore(v, document.activeElement === b);
      case "tab":
        v.tab = b.dataset.tab;
        v.chosen = "";
        if (v.lists[listName(v)]) return redraw(v);
        return loadList(v);
      case "list":
      case "map":
        v.map = b.dataset.go === "map";
        return redraw(v);
      case "more": {
        const key = Related.keyOf(w);
        if (!v.open.delete(key)) v.open.add(key);
        return redrawRow(el, w, "more");
      }
      case "related":
        return open(Related.keyOf(w), w);
      case "read":
        return loadDoc(ownId(w));
      case "later":
        return later(el, w);
      case "import":
        return importArxiv(w);
      case "school":
        openAtSchool(w);
        if (v.note === Related.keyOf(w)) redrawRow(el, w, "school");
        return;
      case "free":
        if (w) expect(w);
        return;
      case "cite":
        return copy(Related.citation(w));
      case "wrong":
        v.picking = { text: v.seeds[0].title, list: null };
        redraw(v);
        return root.querySelector(".find-guess input").select();
      case "keep":
        v.picking = null;
        return redraw(v);
      case "pick":
        return pick(v, w);
    }
  }
  async function pick(v, w) {
    const before = { ...v };
    // The click is answered at once, and nothing else can be chosen until this
    // choice is stored.
    Object.assign(v, create(v.key), { busy: true });
    redraw(v);
    try {
      await remember(v.ref, w, true);
    } catch (error) {
      Object.assign(v, before);
      redraw(v);
      return toast(error.message);
    }
    v.busy = false;
    for (const [key, other] of views)
      if (other.kind === "folder") views.delete(key);
    return loadSeeds(v);
  }
  // Puts a paper that has no PDF here on the reading list, or takes it off.
  async function later(el, w) {
    const now = wishOf(w);
    try {
      await Catalog.wish(db, now || Related.keyOf(w), now ? null : w);
      await Shelf.refresh();
      toast(now ? T("已從待讀移除") : T("已加入待讀，可以在「我的論文」找到"));
      lookThrough();
      if (el.isConnected) redrawRow(el, w, "later");
    } catch (error) {
      toast(error.message);
    }
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(T("已複製引用"));
    } catch {
      modal(
        T("引用（APA）"),
        "<textarea readonly rows=5>" + E(text) + "</textarea>",
      );
      d.querySelector("textarea").select();
    }
  }
  function openAtSchool(w) {
    if (!School.ready()) return School.dialog(w);
    expect(w);
    if (view) view.note = Related.keyOf(w);
    School.open(w);
  }
  // arXiv lets any website fetch its papers. Other publishers do not.
  async function importArxiv(w) {
    if (!db) return toast(T("請先允許網站儲存資料，再匯入 PDF。"));
    modal(T("匯入 PDF"), '<div id="status"></div>');
    const stop = new AbortController(),
      host = $("#status"),
      work = localTask("fetch", T("從 arXiv 下載"), host);
    d.addEventListener("close", () => stop.abort(), { once: true });
    try {
      const reply = await fetch("https://arxiv.org/pdf/" + w.arxiv, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: stop.signal,
      });
      if (!reply.ok) throw Error();
      const size = Number(reply.headers.get("content-length")) || 4e6,
        reader = reply.body.getReader(),
        parts = [];
      let have = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        have += value.length;
        work.step(T("從 arXiv 下載"), Math.min(0.98, have / size));
      }
      const name = w.title
          .replace(/[\\/:*?"<>|\s]+/g, " ")
          .slice(0, 120)
          .trim(),
        file = new File(parts, name + ".pdf", { type: "application/pdf" });
      if ((await file.slice(0, 5).text()) !== "%PDF-") throw Error();
      if (!host.isConnected || !d.open) return;
      d.close();
      await importPapers([file], Shelf.activeFolder(), w);
    } catch {
      if (stop.signal.aborted) return;
      d.close();
      toast(T("無法從 arXiv 下載，請確認網路後再試一次。"));
    }
  }
  document.addEventListener("keydown", (e) => {
    if (!view || d.open || e.isComposing) return;
    const typing = e.target.matches?.("input,textarea,select");
    if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      $("#findText").focus();
    }
    if (e.key === "Escape" && !(typing && e.target.value)) {
      e.preventDefault();
      history.back();
    }
  });
  // It looks like a field, so the reader can type at once, also on a phone.
  $("#findPapers").onclick = () => {
    open("start");
    $("#findText").focus({ preventScroll: true });
  };
  $("#folderFind").onclick = () => open("folder:" + Shelf.activeFolder());

  return {
    open,
    isOpen,
    hide,
    popped,
    expected,
    arrived,
    forget,
    recognise,
    openAtSchool,
    changed: () => view && redraw(view),
  };
})();
