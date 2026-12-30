// UI for the library. Reading, annotations and AI continue to work on the
// original document, never on a copy belonging to a folder.
const Shelf = (() => {
  const isHome = () => document.body.classList.contains("at-library");
  const state = {
    folder: 0,
    q: "",
    filter: "all",
    status: "all",
    sort: "recent",
  };
  const activeFolder = () => (isHome() ? state.folder : 0);
  let folders = [],
    papers = [],
    wishes = [],
    visible = [],
    refreshToken = 0,
    homeY = 0,
    found = "",
    lastButton = null;
  let refreshTimer,
    dragId = null,
    dragTimer,
    menuButton;
  const item = (id) => folders.find((f) => f.id === id);
  const label = (action, id, text, icon = "", className = "", title = "") =>
    '<button type="button" data-do="' +
    action +
    '" data-id="' +
    id +
    '" class="' +
    className +
    '"' +
    (title ? ' title="' + E(title) + '" aria-label="' + E(title) + '"' : "") +
    ">" +
    I(icon) +
    text +
    "</button>";
  const tone = (c) =>
    'style="--tone:' +
    (Catalog.matchesColor(c) ? c : Catalog.colors[0][0]) +
    '"';
  const folderTitle = (f) => E(f.name);
  const dot = (f) => '<span class="folder-dot" ' + tone(f.color) + "></span>";
  const showAll = () => {
    state.filter = "all";
    state.status = "all";
  };
  const resetSearch = () => {
    state.q = "";
    $("#shelfSearch").value = "";
  };
  function imported(folder) {
    state.folder = folder;
    showAll();
    resetSearch();
    homeY = 0;
  }
  function message(text, recover = false) {
    $("#shelf").setAttribute("aria-busy", "false");
    $("#shelfRows").innerHTML =
      '<div class="shelf-wait">' +
      E(text) +
      (recover ? label("reload", 0, T("重新載入"), "", "shelf-outline") : "") +
      "</div>";
  }
  async function refresh() {
    const token = ++refreshToken;
    const data = await Catalog.browse(db);
    if (token !== refreshToken) return;
    papers = data.summaries;
    wishes = data.wishes.filter((wish) => wish.work);
    Study.forgetNotes();
    const previous = $("#previousNotes");
    previous.hidden = !data.unattached;
    if (data.unattached && !previous.childElementCount) {
      const download = document.createElement("button");
      download.type = "button";
      download.innerHTML = I("download") + T("下載先前另存的個人筆記");
      download.onclick = () => {
        const a = document.createElement("a");
        a.download = "MyPaperNotes.txt";
        a.href = URL.createObjectURL(
          new Blob([data.unattached], { type: "text/plain;charset=utf-8" }),
        );
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      previous.append(download);
    }
    folders = data.folders;
    if (!item(state.folder)) state.folder = 0;
    $("#shelf").setAttribute("aria-busy", "false");
    $("#newFolder").disabled = $("#importPaper").disabled = false;
    if (isHome()) drawHome();
    else {
      updateDescription();
      // Another tab may have changed the paper that is open here.
      const entry = doc && papers.find((p) => p.id === doc.id);
      if (entry && entry.rev !== doc.rev) Keeper.sync(doc);
    }
    // Papers without any backup are mentioned above the list.
    AutoBackup.draw();
    Study.fillBriefs();
  }
  function changed() {
    if (!isHome()) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      if (isHome() && db) refresh().catch(problem);
    }, 150);
  }
  function problem(error) {
    const note = d.open && d.querySelector(".shelf-error");
    const text = error?.message || T("無法更新論文清單，請稍後重試。");
    if (note) note.textContent = text;
    else toast(text);
  }
  function enterReader(id) {
    closeMenu();
    const found = Finder.hide(),
      { paperView, depth = 0 } = history.state || {};
    if (isHome()) {
      homeY = window.scrollY;
      lastButton = document.activeElement;
    }
    // Going back leads to the page that the paper was opened from.
    if (found || (isHome() && !paperView))
      history.pushState({ paperView: true, id, depth: depth + 1 }, "");
    else history.replaceState({ paperView: true, id, depth }, "");
    document.body.classList.remove("at-library");
    upload.multiple = false;
    window.scrollTo(0, 0);
    $("#shelfDrop").hidden = true;
  }
  async function showHome() {
    loads++;
    closeMenu();
    if (doc && !isHome()) Notebook.stash();
    d.close();
    speaker.stop();
    clearSelection();
    document.body.classList.add("at-library");
    upload.multiple = true;
    aiLabel();
    if (!db) return;
    try {
      await refresh();
      if (!isHome()) return;
      window.scrollTo(0, homeY);
      const back = lastButton?.dataset?.id;
      const element = back
        ? $('#shelfRows .shelf-paper-title[data-id="' + Number(back) + '"]')
        : null;
      (element || $("#shelfTitle")).focus({ preventScroll: true });
    } catch (e) {
      problem(e);
    }
  }
  // Browsers forget the first steps of a long visit, and then do nothing.
  function goBack(steps, otherwise) {
    const wait = setTimeout(otherwise, 500);
    window.addEventListener("popstate", () => clearTimeout(wait), {
      once: true,
    });
    history.go(-steps);
  }
  function home() {
    if (!isHome() && history.state?.paperView)
      return goBack(history.state.depth || 1, () => {
        history.replaceState({ library: true }, "");
        showHome();
      });
    if (isHome() && !d.open) {
      imported(0);
      drawHome();
      window.scrollTo(0, 0);
      return;
    }
    showHome();
  }
  // A layer of paper and the tab remain visible even when the folder is empty.
  function folderFace(f, count) {
    return (
      '<span class="folder-art" aria-hidden="true"><svg class="folder-back" viewBox="0 0 260 146" preserveAspectRatio="none"><path d="M0 14Q0 0 14 0H83Q91 0 96 6L104 15Q108 19 116 19H246Q260 19 260 33V132Q260 146 246 146H14Q0 146 0 132Z"/></svg><span class="sheet back-sheet"></span><span class="sheet front-sheet"></span><span class="folder-cover"></span></span><span class="folder-copy"><strong>' +
      folderTitle(f) +
      "</strong><span>" +
      T("{0} 篇論文", count) +
      "</span></span>"
    );
  }
  function drawFolders() {
    const key = Catalog.normalize(state.q);
    $("#folderGrid").innerHTML = folders
      .map((f) => {
        const on = f.id === state.folder,
          match = key && Catalog.normalize(f.name).includes(key);
        return (
          '<div class="shelf-folder' +
          (on ? " picked" : "") +
          (match ? " match-folder" : "") +
          '" ' +
          tone(f.color) +
          ' data-folder="' +
          f.id +
          '">' +
          '<button class="folder-hit" type="button" data-do="folder" data-id="' +
          f.id +
          '" aria-pressed="' +
          on +
          '" title="' +
          folderTitle(f) +
          '">' +
          folderFace(f, f.paperIds.length) +
          "</button>" +
          label(
            "edit",
            f.id,
            "",
            "ellipsis",
            "folder-options",
            T("編輯資料夾「{0}」", f.name),
          ) +
          (on
            ? '<span class="folder-selected">' + I("check") + "</span>"
            : "") +
          "</div>"
        );
      })
      .join("");
    const current = item(state.folder);
    $("#importPaper").title = current
      ? T("匯入到「{0}」", current.name)
      : T("匯入一或多篇 PDF");
  }
  function cover(p) {
    return (
      '<span class="pdf-cover" aria-hidden="true"><i></i><span>' +
      E(p.title.slice(0, 62)) +
      "</span><i></i><i></i><i></i></span>"
    );
  }
  function paperRow(p) {
    const opened = !!p.lastOpened || p.pos > 0;
    const part = Math.min(p.pages, p.pos + 1),
      percent = opened ? Math.round((part / Math.max(1, p.pages)) * 100) : 0;
    const memberships = p.folders
      .map((f) =>
        label(
          "locate",
          f.id,
          dot(f) + "<span>" + folderTitle(f) + "</span>",
          "",
          "file-chip",
          f.name,
        ),
      )
      .join("");
    const info =
      (p.card
        ? '<span class="analysis-flag">' + T("AI 已整理") + "</span>"
        : "") +
      (p.notes
        ? "<span>" + I("notebook-pen") + T("{0} 則筆記", p.notes) + "</span>"
        : "") +
      (p.marks
        ? "<span>" + I("highlighter") + T("{0} 處畫線", p.marks) + "</span>"
        : "") +
      (p.bookmarks
        ? "<span>" + I("bookmark") + T("{0} 個書籤", p.bookmarks) + "</span>"
        : "");
    return (
      '<div role="listitem" class="shelf-paper" data-paper="' +
      p.id +
      '" draggable="true">' +
      '<span class="cover-hit" data-do="open" data-id="' +
      p.id +
      '" aria-hidden="true">' +
      cover(p) +
      "</span>" +
      '<div class="shelf-info">' +
      label("open", p.id, E(p.title), "", "shelf-paper-title", p.title) +
      '<div class="shelf-author">' +
      E(
        p.author ||
          (p.study.work && Related.byline(p.study.work)) ||
          p.fileName ||
          "PDF",
      ) +
      "</div>" +
      Study.briefLine(p) +
      // One line under the title is enough to know the paper by.
      (p.description || !p.study.brief?.text
        ? descriptionButton(p.id, p.description, p.title)
        : "") +
      '<div class="shelf-meta">' +
      Study.stateSelect(p) +
      memberships +
      info +
      "</div></div>" +
      '<button type="button" class="read-again" data-do="open" data-id="' +
      p.id +
      '" aria-label="' +
      (opened
        ? T("繼續閱讀「{0}」", E(p.title))
        : T("開始閱讀「{0}」", E(p.title))) +
      '">' +
      "<span>" +
      I("book-open") +
      (opened ? T("繼續閱讀") : T("開始閱讀")) +
      "</span>" +
      (opened
        ? '<span class="read-meter" title="' +
          T("上次讀到 {0} / {1}", part, p.pages) +
          '"><i style="width:' +
          percent +
          '%"></i></span>'
        : "") +
      "<small>" +
      (opened ? T("{0} / {1} 頁", part, p.pages) : T("共 {0} 頁", p.pages)) +
      "</small></button>" +
      '<div class="paper-options">' +
      label(
        "assign",
        p.id,
        T("分類"),
        "folder-plus",
        "file-paper",
        T("管理「{0}」的資料夾", p.title),
      ) +
      label(
        "options",
        p.id,
        "",
        "ellipsis",
        "file-options",
        T("「{0}」的更多選項", p.title),
      ) +
      "</div></div>"
    );
  }
  function tabs(total, counts) {
    const f = item(state.folder),
      options = [
        ["all", f ? T("全部") : T("全部論文"), total],
        ...Object.entries(Catalog.states).map(([name, text]) => [
          name,
          text,
          counts[name],
        ]),
      ];
    $("#shelfTabs").innerHTML =
      (f
        ? label(
            "clearFolder",
            0,
            dot(f) + "<span>" + folderTitle(f) + "</span>" + I("x"),
            "",
            "selected-folder",
            T("離開資料夾「{0}」", f.name),
          )
        : "") +
      options
        .map(
          ([name, text, n]) =>
            '<button type="button" data-status="' +
            name +
            '" aria-pressed="' +
            (name === state.status) +
            '">' +
            text +
            (n ? "<span>" + n + "</span>" : "") +
            "</button>",
        )
        .join("");
    // Every paper in a folder has a place already.
    $('#shelfKind [value="unfiled"]').hidden = !!f;
    $("#shelfKind").value = state.filter;
  }
  // Papers to read that have no PDF here yet. They are not in any folder.
  function wanted() {
    if (state.folder || state.filter !== "all") return [];
    const keys = Catalog.normalize(state.q).split(" ");
    return wishes.filter(({ work }) => {
      const line = Catalog.normalize(
        [work.title, ...work.authors, work.venue, work.year].join(" "),
      );
      return keys.every((key) => line.includes(key));
    });
  }
  const wishRow = ({ work, key }) =>
    '<li class="shelf-wish"><div><strong>' +
    E(work.title) +
    '</strong><div class="shelf-author">' +
    E(
      [Related.byline(work), work.year || "", work.venue]
        .filter(Boolean)
        .join(" · "),
    ) +
    "</div></div>" +
    label(
      "wish",
      E(key),
      T("取得全文"),
      "download",
      "file-paper",
      T("取得「{0}」的全文", work.title),
    ) +
    label(
      "unwish",
      E(key),
      "",
      "x",
      "file-options",
      T("從待讀移除「{0}」", work.title),
    ) +
    "</li>";
  function drawList() {
    if (!db) return;
    const { rows, total, counts } = Catalog.listing(papers, folders, state),
      want = wanted();
    visible = rows;
    tabs(total + want.length, { ...counts, todo: counts.todo + want.length });
    const current = item(state.folder);
    const query = state.q.trim();
    const isBase = !query && state.filter === "all" && state.status === "all";
    const wishing = ["all", "todo"].includes(state.status) ? want : [];
    $("#shelfFilters").hidden =
      !papers.length && !wishes.length && !current && !query;
    const addExisting = current && current.paperIds.length < papers.length;
    const existing = addExisting
      ? label(
          "existing",
          current.id,
          T("加入現有論文"),
          "plus",
          "shelf-outline",
        )
      : "";
    $("#folderAdd").hidden = !addExisting || !rows.length;
    $("#folderAdd").dataset.id = current?.id || 0;
    $("#folderFind").hidden = !current?.paperIds.length;
    $("#comparePapers").hidden = $("#exportRefs").hidden = !rows.length;
    $("#shelfTools").hidden = ![...$("#shelfTools").children].some(
      (tool) => !tool.hidden,
    );
    const shows = rows.length + wishing.length;
    found = current
      ? T("「{0}」有 {1} 篇論文", current.name, shows)
      : T("顯示 {0} 篇論文", shows);
    feedback();
    const results =
      (rows.length
        ? '<div role="list" class="shelf-list">' +
          rows.map(paperRow).join("") +
          "</div>"
        : "") +
      (wishing.length
        ? '<section class="shelf-wishes"><h2>' +
          T("還沒有 PDF") +
          "</h2><ul>" +
          wishing.map(wishRow).join("") +
          "</ul></section>"
        : "");
    const addZone =
      !papers.length && !current
        ? '<button type="button" class="first-import" data-do="upload"><span class="first-import-art" aria-hidden="true"><span></span><span></span><span>' +
          I("upload") +
          "</span></span><strong>" +
          T("匯入第一篇論文") +
          '</strong><span class="drop-desktop">' +
          T("將 PDF 拖曳到這裡，或點選檔案。可以一次匯入多篇。") +
          '</span><span class="tap-mobile">' +
          T("點一下選擇 PDF，可以一次匯入多篇。") +
          "</span></button>"
        : '<div class="shelf-empty"><button type="button" class="shelf-upload" data-do="upload">' +
          I("cloud-upload") +
          '<span><span class="drop-desktop">' +
          T("將 PDF 拖曳到這裡，或") +
          "</span><b>" +
          T("選擇 PDF 檔案") +
          "</b></span></button>" +
          existing +
          "</div>";
    const explanation = query
      ? T("找不到符合「{0}」的論文", E(query))
      : state.status !== "all" && total
        ? {
            todo: T("沒有待讀的論文"),
            reading: T("沒有正在讀的論文"),
            done: T("還沒有讀完的論文"),
          }[state.status]
        : state.filter === "unfiled"
          ? T("論文都已經分類好了")
          : state.filter === "saved"
            ? T("這裡還沒有加書籤的論文")
            : state.filter === "notes"
              ? T("這裡還沒有寫過筆記的論文")
              : T("這裡還沒有論文");
    const empty =
      !results && !isBase
        ? '<div class="no-papers">' +
          I(query ? "search" : "inbox") +
          "<strong>" +
          explanation +
          "</strong>" +
          label("clearFilter", 0, T("顯示全部"), "", "shelf-outline") +
          "</div>"
        : "";
    $("#shelfRows").innerHTML =
      results + empty + (isBase && !rows.length ? addZone : "");
    Study.drawHint();
    Study.search(query);
  }
  // Tells people who cannot see the list what it shows now.
  const feedback = (more = "") =>
    ($("#shelfFeedback").textContent = found + more);
  function drawHome() {
    closeMenu();
    drawFolders();
    drawList();
  }
  function chooseFolder(id, clear = true) {
    state.folder = id;
    showAll();
    if (clear) resetSearch();
    drawHome();
    if (id) {
      $('#folderGrid [data-folder="' + id + '"] .folder-hit')?.focus({
        preventScroll: true,
      });
      const filter = $("#shelfFilters");
      if (
        filter.getBoundingClientRect().bottom > innerHeight - 100 ||
        filter.getBoundingClientRect().top < 0
      )
        filter.scrollIntoView({ block: "start" });
    }
  }
  function closeMenu() {
    $("#paperMenu")?.remove();
    menuButton?.setAttribute("aria-expanded", "false");
    menuButton = null;
  }
  function options(button, id) {
    if (menuButton === button) return closeMenu();
    closeMenu();
    const box = document.createElement("div");
    box.id = "paperMenu";
    box.innerHTML =
      label("open", id, T("開啟論文"), "book-open") +
      label("related", id, T("找相關論文"), "network") +
      label("brief", id, T("一句話摘要"), "sparkles") +
      label(
        "describe",
        id,
        description(id) ? T("編輯內容註記") : T("新增內容註記"),
        "notebook-pen",
      ) +
      label("assign", id, T("管理資料夾"), "folder") +
      (state.folder
        ? label("takeOut", id, T("移出此資料夾"), "folder-open")
        : "") +
      label("deleteDoc", id, T("刪除論文"), "trash-2", "danger-text");
    menuButton = button;
    button.setAttribute("aria-expanded", "true");
    $("#shelf").appendChild(box);
    const rect = button.getBoundingClientRect(),
      height = box.offsetHeight;
    box.style.top =
      (rect.bottom + height + 10 < innerHeight
        ? rect.bottom + 5
        : Math.max(5, rect.top - height - 5)) + "px";
    box.style.left =
      Math.max(8, Math.min(innerWidth - 8, rect.right) - box.offsetWidth) +
      "px";
    box.querySelector("button").focus({ preventScroll: true });
  }
  function form(
    title,
    body,
    ok,
    saveAction,
    { danger = false, leading = "", cancel } = {},
  ) {
    if (d.open) d.close();
    modal(
      title,
      '<form class="shelf-form">' +
        body +
        '<div class="shelf-error" role="alert"></div><div class="shelf-dialog-actions">' +
        leading +
        '<button type="button" class="cancel">' +
        T("取消") +
        '</button><button class="' +
        (danger ? "danger" : "green") +
        '" type="submit">' +
        ok +
        "</button></div></form>",
    );
    d.className = "shelf-dialog";
    const form = d.querySelector("form");
    form.querySelector(".cancel").onclick = cancel || (() => d.close());
    const submit = form.querySelector('[type="submit"]');
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        await saveAction(form);
      } catch (error) {
        problem(error);
      } finally {
        submit.disabled = false;
      }
    };
    return form;
  }
  async function complete(text) {
    d.close();
    await refresh();
    toast(text);
  }
  function editFolder(id = 0, onReturn = null) {
    const prior = item(id);
    let color =
      prior?.color || Catalog.colors[folders.length % Catalog.colors.length][0];
    const f = form(
      prior ? T("編輯資料夾") : T("新增資料夾"),
      '<div class="folder-preview" aria-hidden="true">' +
        folderFace(
          { name: prior?.name || T("新資料夾") },
          prior?.paperIds.length || 0,
        ) +
        '</div><label class="shelf-field">' +
        T("資料夾名稱") +
        '<input name="folderName" autocomplete="off" placeholder="' +
        T("輸入名稱") +
        '" required maxlength="64" value="' +
        E(prior?.name) +
        '"></label><fieldset><legend>' +
        T("資料夾顏色") +
        '</legend><div class="color-set">' +
        Catalog.colors
          .map(
            ([c, name]) =>
              '<button type="button" data-color="' +
              c +
              '" ' +
              tone(c) +
              ' aria-label="' +
              name +
              '" title="' +
              name +
              '">' +
              I("check") +
              "</button>",
          )
          .join("") +
        '<label class="custom-tone" title="' +
        T("自訂顏色") +
        '">' +
        I("palette") +
        '<input type="color" aria-label="' +
        T("自訂顏色") +
        '" value="' +
        color +
        '"></label></div></fieldset>',
      prior ? T("儲存變更") : T("建立資料夾"),
      async (form) => {
        const { folder } = await Catalog.edit(
          db,
          id,
          form.elements.folderName.value,
          color,
        );
        await complete(
          prior ? T("已更新資料夾") : T("已建立「{0}」", folder.name),
        );
        if (onReturn) return onReturn(folder.id);
        const created = $(
          '#folderGrid [data-folder="' + folder.id + '"] .folder-hit',
        );
        if (created) {
          created.focus({ preventScroll: true });
          if (created.getBoundingClientRect().bottom > innerHeight)
            created.scrollIntoView({ block: "nearest" });
        }
      },
      {
        leading: prior
          ? label("remove", id, T("刪除"), "trash-2", "danger-text")
          : "",
        cancel: onReturn ? () => onReturn() : null,
      },
    );
    const input = f.elements.folderName,
      preview = f.querySelector(".folder-preview");
    const custom = f.querySelector(".custom-tone");
    function paint(value) {
      color = value;
      preview.style.setProperty("--tone", color);
      let found = false;
      for (const b of f.querySelectorAll("[data-color]")) {
        const on = b.dataset.color === color;
        b.setAttribute("aria-pressed", String(on));
        if (on) found = true;
      }
      custom.classList.toggle("custom-picked", !found);
      custom.style.setProperty("--tone", color);
      custom.querySelector("input").value = color;
    }
    for (const b of f.querySelectorAll("[data-color]"))
      b.onclick = () => paint(b.dataset.color);
    custom.querySelector("input").oninput = (e) => paint(e.target.value);
    input.oninput = () =>
      (preview.querySelector("strong").textContent =
        input.value.trim() || T("新資料夾"));
    if (prior)
      f.querySelector('[data-do="remove"]').onclick = () => removeFolder(prior);
    paint(color);
    input.focus();
    input.select();
  }
  function removeFolder(f) {
    form(
      T("刪除資料夾？"),
      '<div class="delete-text">' +
        T(
          "刪除「{0}」後，裡面的 {1} 篇論文、筆記和畫線都會保留。沒有其他分類的論文會回到「未分類」。",
          folderTitle(f),
          f.paperIds.length,
        ) +
        "</div>",
      T("刪除資料夾"),
      async () => {
        await Catalog.removeFolder(db, f.id);
        if (state.folder === f.id) imported(0);
        await complete(T("已刪除資料夾，論文仍會保留。"));
      },
      { danger: true },
    );
  }
  function description(id) {
    return papers.find((p) => p.id === id)?.description || "";
  }
  function descriptionButton(id, text, title) {
    const action = text ? T("編輯內容註記") : T("新增內容註記"),
      about = E(title);
    return (
      '<button type="button" class="paper-description' +
      (text ? " has-content" : "") +
      '" data-do="describe" data-id="' +
      id +
      '" aria-label="' +
      (text
        ? T("編輯「{0}」的內容註記", about)
        : T("新增「{0}」的內容註記", about)) +
      '" title="' +
      action +
      '">' +
      I(text ? "notebook-pen" : "pencil") +
      "<span>" +
      E(text || T("新增內容註記")) +
      "</span></button>"
    );
  }
  function attachDescription() {
    if (!doc) return;
    const title = art.querySelector("h1") || art.querySelector(".meta");
    title?.insertAdjacentHTML(
      "afterend",
      '<div class="reader-description"></div>',
    );
    updateDescription();
  }
  function updateDescription() {
    if (!doc) return;
    for (const root of document.querySelectorAll(
      "#reader .reader-description",
    )) {
      root.innerHTML = descriptionButton(
        doc.id,
        description(doc.id),
        doc.title,
      );
      root.querySelector("button").onclick = () => editDescription(doc.id);
    }
  }
  function editDescription(id, draft) {
    const paper =
      papers.find((p) => p.id === id) || (doc?.id === id ? doc : null);
    if (!paper) return;
    const initial = description(id);
    const f = form(
      initial ? T("編輯內容註記") : T("新增內容註記"),
      '<div class="assign-title">' +
        E(paper.title) +
        '</div><label class="describe-label">' +
        T("這篇論文在研究什麼？") +
        '<textarea name="about" aria-label="' +
        T("內容註記") +
        '" placeholder="' +
        T("用自己的話記下主題、研究方法或想引用的發現…") +
        '" rows="5"></textarea></label><small class="describe-help">' +
        T("會顯示在首頁和閱讀頁，也可以用關鍵字搜尋。") +
        "</small>",
      T("儲存註記"),
      async (form) => {
        const text = form.elements.about.value.trim();
        if (!text) return;
        await Catalog.describe(db, id, text, initial);
        await complete(T("內容註記已儲存"));
      },
      {
        leading: initial
          ? label(
              "eraseDescription",
              id,
              T("刪除註記"),
              "trash-2",
              "danger-text",
            )
          : "",
      },
    );
    const input = f.elements.about;
    input.value = draft ?? initial;
    input.oninput = () => {
      const text = input.value.trim();
      f.querySelector('[type="submit"]').disabled = !text || text === initial;
    };
    input.oninput();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    if (initial)
      f.querySelector('[data-do="eraseDescription"]').onclick = () => {
        form(
          T("刪除這則內容註記？"),
          '<div class="delete-text">' +
            T("論文、段落筆記和畫線都會保留。") +
            "</div>",
          T("刪除註記"),
          async () => {
            await Catalog.describe(db, id, "", initial);
            await complete(T("內容註記已刪除"));
          },
          { danger: true, cancel: () => editDescription(id, input.value) },
        );
      };
  }
  function removeDoc(id) {
    const p = papers.find((p) => p.id === id);
    if (!id || !p) return;
    form(
      T("刪除論文？"),
      '<div class="assign-title">' +
        E(p.title) +
        '</div><div class="delete-text">' +
        T(
          "這篇論文會從「我的論文」和所有資料夾中移除，內容註記、段落筆記、畫線、譯文、書籤及 AI 紀錄也會一起刪除，無法復原。",
        ) +
        "</div><small>" +
        T("電腦或手機裡的原始 PDF 會保留。") +
        "</small>",
      T("刪除論文"),
      async () => {
        if (doc?.id === id) {
          if (aiJob) stopAI();
          clearTranslationQueue();
        }
        // More may be known about it now than when the question was asked.
        const paper = papers.find((p) => p.id === id) || p;
        await Catalog.removePaper(db, id);
        Notebook.forget(id);
        Finder.forget(paper);
        if (doc?.id === id) {
          doc = null;
          PaperFile.close();
          flow = null;
          art.replaceChildren();
          $("#side").replaceChildren();
          $("#crumb").textContent = "";
        }
        if (Number(readPreference("current")) === id)
          savePreference("current", "");
        if (!papers.some((p) => p.id !== id)) imported(state.folder);
        await complete(T("論文已刪除"));
      },
      { danger: true },
    );
  }
  const checked = (form) =>
    [...form.querySelectorAll('input[type="checkbox"]:checked')].map((input) =>
      Number(input.value),
    );
  function choice(id, text, icon, on = false) {
    return (
      '<label class="shelf-choice"><input type="checkbox" value="' +
      id +
      '" ' +
      (on ? "checked" : "") +
      ">" +
      icon +
      "<span>" +
      E(text) +
      "</span></label>"
    );
  }
  function assign(id, selected = null) {
    const p = papers.find((p) => p.id === id);
    const selectedIds =
      selected ||
      folders.filter((f) => f.paperIds.includes(id)).map((f) => f.id);
    if (!folders.length)
      return editFolder(0, (added) => {
        if (added) assign(id, [added]);
        else d.close();
      });
    const f = form(
      T("管理資料夾"),
      '<div class="assign-title">' +
        E(p.title) +
        '</div><div class="assign-hint">' +
        T("可複選。全部取消後，論文會回到「未分類」。") +
        '</div><div class="shelf-checks">' +
        folders
          .map((f) => choice(f.id, f.name, dot(f), selectedIds.includes(f.id)))
          .join("") +
        "</div>" +
        label("create", 0, T("新增資料夾"), "folder-plus", "create-inside"),
      T("儲存"),
      async (form) => {
        const ids = checked(form);
        await Catalog.assign(db, [id], ids);
        await complete(ids.length ? T("已更新論文分類") : T("已移至未分類"));
      },
    );
    f.querySelector('[data-do="create"]').onclick = () => {
      const prior = checked(f);
      editFolder(0, (added) => assign(id, added ? [...prior, added] : prior));
    };
  }
  async function manageCurrent() {
    const paper = doc;
    try {
      await refresh();
      if (isHome() || doc !== paper) return;
      if (!papers.some((p) => p.id === doc.id))
        return toast(T("找不到這篇論文，可能已經刪除。"));
      assign(doc.id);
    } catch (e) {
      problem(e);
    }
  }
  function existing(id) {
    const folder = item(id);
    const candidates = papers.filter((p) => !folder.paperIds.includes(p.id));
    const f = form(
      T("加入現有論文"),
      '<div class="target-folder">' +
        dot(folder) +
        folderTitle(folder) +
        '</div><input class="find-existing" type="search" placeholder="' +
        T("搜尋標題、作者或註記") +
        '" aria-label="' +
        T("搜尋標題、作者或註記") +
        '"><div class="shelf-checks">' +
        candidates.map((p) => choice(p.id, p.title, I("file-text"))).join("") +
        '</div><div class="empty-search" hidden>' +
        T("找不到符合的論文。") +
        "</div>",
      T("加入"),
      async (form) => {
        const ids = checked(form);
        if (!ids.length) return;
        await Catalog.assign(db, ids, [id], "add");
        await complete(T("已加入 {0} 篇論文", ids.length));
      },
    );
    const save = f.querySelector('[type="submit"]');
    save.disabled = true;
    f.onchange = () => {
      const n = checked(f).length;
      save.textContent = n ? T("加入 {0} 篇", n) : T("加入");
      save.disabled = !n;
    };
    const search = f.querySelector(".find-existing");
    search.oninput = () => {
      const q = Catalog.normalize(search.value);
      let found = 0;
      f.querySelectorAll(".shelf-choice").forEach((row, i) => {
        const p = candidates[i];
        row.hidden = !Catalog.normalize(
          p.title + " " + p.author + " " + p.fileName + " " + p.description,
        ).includes(q);
        if (!row.hidden) found++;
      });
      f.querySelector(".empty-search").hidden = !!found;
    };
    search.focus();
  }
  // The state of a paper, next to its name in the list.
  async function change({ target }) {
    if (!target.matches("[data-state-of]")) return;
    const id = Number(target.dataset.stateOf);
    try {
      await Study.setState(id, target.value);
      await refresh();
      const again = $('#shelfRows [data-state-of="' + id + '"]');
      if (again) again.focus({ preventScroll: true });
      else {
        toast(T("已移到「{0}」", Catalog.states[target.value]));
        $('#shelfTabs [aria-pressed="true"]').focus({ preventScroll: true });
      }
    } catch (error) {
      problem(error);
    }
  }
  function getWish(key) {
    const { work } = wishes.find((wish) => wish.key === key) || {};
    if (work) Finder.open(Related.keyOf(work), work);
  }
  function click(event) {
    const tab = event.target.closest("[data-status]");
    if (tab) {
      state.status = tab.dataset.status;
      drawList();
      $('#shelfTabs [data-status="' + state.status + '"]').focus({
        preventScroll: true,
      });
      return;
    }
    const b = event.target.closest("[data-do]");
    if (!b) return;
    const action = b.dataset.do,
      id = Number(b.dataset.id);
    if (action !== "options") closeMenu();
    switch (action) {
      case "folder":
        return chooseFolder(state.folder === id ? 0 : id);
      case "clearFolder":
        return chooseFolder(0);
      case "locate":
        return chooseFolder(id);
      case "edit":
        return editFolder(id);
      case "existing":
        return existing(id);
      case "open":
        return loadDoc(id);
      case "upload":
        return upload.click();
      case "related":
        return Finder.open("paper:" + id);
      case "describe":
        return editDescription(id);
      case "brief":
        return Study.editBrief(id);
      case "briefs":
        return Study.writeBriefs();
      case "hideHint":
        return Study.hideHint();
      case "note":
        return Study.openHit(id);
      case "moreNotes":
        return Study.moreNotes();
      case "wish":
        return getWish(b.dataset.id);
      case "unwish":
        return Catalog.wish(db, b.dataset.id.slice(5), null)
          .then(() => complete(T("已從待讀移除")))
          .catch(problem);
      case "assign":
        return assign(id);
      case "options":
        return options(b, id);
      case "deleteDoc":
        return removeDoc(id);
      case "clearFilter":
        return chooseFolder(state.folder);
      case "reload":
        return location.reload();
      case "takeOut":
        return Catalog.assign(db, [id], [state.folder], "remove")
          .then(() => complete(T("已從此資料夾移除")))
          .catch(problem);
    }
  }
  function stopDrag() {
    clearTimeout(dragTimer);
    $("#shelfDrop").hidden = true;
    for (const el of document.querySelectorAll(".folder-hover,.is-dragging"))
      el.classList.remove("folder-hover", "is-dragging");
  }
  function dragStart(e) {
    const row = e.target.closest("[data-paper]");
    if (!row || !db) return;
    closeMenu();
    dragId = Number(row.dataset.paper);
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("text/plain", String(dragId));
    row.classList.add("is-dragging");
  }
  // A PDF from the publisher can go straight onto the page for finding papers.
  const takesFiles = () => (isHome() || Finder.isOpen()) && db && !d.open;
  function dragOver(e) {
    if (!takesFiles()) return;
    const files = e.dataTransfer.types.includes("Files");
    if (dragId === null && !files) return;
    e.preventDefault();
    const over = e.target.closest("[data-folder]");
    const prev = $(".folder-hover");
    if (prev !== over) {
      prev?.classList.remove("folder-hover");
      over?.classList.add("folder-hover");
    }
    e.dataTransfer.dropEffect = files || over ? "copy" : "none";
    const badge = $("#shelfDrop");
    badge.hidden = !files;
    if (files) {
      const target = item(over ? +over.dataset.folder : state.folder);
      badge.querySelector("span").textContent = target
        ? T("放開以匯入「{0}」", target.name)
        : T("放開以匯入 PDF");
    }
    clearTimeout(dragTimer);
    dragTimer = setTimeout(stopDrag, 400);
  }
  async function drop(e) {
    if (!takesFiles()) return;
    e.preventDefault();
    const folder = item(
      Number(e.target.closest("[data-folder]")?.dataset.folder),
    );
    const id = dragId;
    dragId = null;
    stopDrag();
    if (id !== null && folder) {
      if (folder.paperIds.includes(id))
        return toast(T("這篇論文已在「{0}」裡。", folder.name));
      try {
        await Catalog.assign(db, [id], [folder.id], "add");
        await complete(T("已加入「{0}」", folder.name));
      } catch (err) {
        problem(err);
      }
    } else if (e.dataTransfer.files.length) {
      importPapers(
        Array.from(e.dataTransfer.files),
        folder?.id || activeFolder(),
      );
    }
  }
  function init() {
    history.replaceState({ library: true }, "");
    upload.multiple = true;
    const saved = readPreference("margin.sort");
    if (["title", "added", "recent"].includes(saved)) state.sort = saved;
    $("#shelfSort").value = state.sort;
    $("#shelfSort").onchange = (e) => {
      state.sort = e.target.value;
      savePreference("margin.sort", state.sort);
      drawList();
    };
    $("#shelfSearch").oninput = (e) => {
      state.q = e.target.value;
      if (state.q) {
        state.folder = 0;
        showAll();
      }
      if (db) drawHome();
    };
    $("#shelfKind").onchange = (e) => {
      state.filter = e.target.value;
      drawList();
    };
    $("#newFolder").onclick = () => editFolder();
    $("#importPaper").onclick = () => upload.click();
    $("#comparePapers").onclick = () => Study.table(visible);
    $("#exportRefs").onclick = () => Study.references(visible);
    $("#shelf").addEventListener("click", click);
    $("#shelf").addEventListener("change", change);
    $("#shelf").addEventListener("dragstart", dragStart);
    window.addEventListener("dragend", () => {
      stopDrag();
      dragId = null;
    });
    window.addEventListener("dragover", dragOver);
    window.addEventListener("drop", drop);
    document.addEventListener("pointerdown", (e) => {
      if (!e.target.closest("#paperMenu, .file-options")) closeMenu();
    });
    window.addEventListener("scroll", closeMenu, { passive: true });
    window.addEventListener("resize", closeMenu);
    window.addEventListener("focus", () => {
      if (isHome()) changed();
      else if (db && doc) refresh().catch(problem);
    });
    window.addEventListener("popstate", (e) => {
      if (Finder.popped(e.state)) return;
      if (e.state?.paperView && e.state.id && db) loadDoc(e.state.id);
      else showHome();
    });
    document.addEventListener("keydown", (e) => {
      if (!isHome() || Finder.isOpen() || d.open || e.isComposing) return;
      if (e.key === "Escape" && menuButton) {
        const b = menuButton;
        closeMenu();
        b.focus();
        return;
      }
      if (e.target.matches("input,textarea,select")) return;
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        $("#shelfSearch").focus();
      }
      if (
        e.key === "Escape" &&
        (state.folder ||
          state.q ||
          state.filter !== "all" ||
          state.status !== "all")
      )
        chooseFolder(0);
    });
  }
  return {
    init,
    form,
    isHome,
    home,
    goBack,
    enterReader,
    activeFolder,
    folderName: () => item(state.folder)?.name || "",
    feedback,
    contents: () => ({ papers, folders, wishes }),
    imported,
    changed,
    message,
    refresh,
    manageCurrent,
    description,
    attachDescription,
    updateDescription,
    editDescription,
  };
})();
