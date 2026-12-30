const LibraryTools = (() => {
  let working = false,
    pending = null;
  // Until the end of 2026 the browser kept a copy of the website, to open it
  // without a connection. sw.js took the place of the program that answered with
  // that copy, and what is left of both goes away here. Papers and notes are kept
  // elsewhere (IndexedDB).
  async function forgetCopy() {
    // All folders of one web address share this storage, and another one may have
    // a program and a copy of its own.
    const here = new URL("./", location.href).href,
      program = await navigator.serviceWorker?.getRegistration("./");
    if (program?.scope === here) await program.unregister();
    for (const name of await caches.keys()) {
      // The first names did not tell the folder, but the files do.
      const files = name.startsWith("mypapernotes-shell-")
        ? await (await caches.open(name)).keys()
        : [];
      if (
        name.startsWith("mypapernotes-files " + here + " ") ||
        (files.length && files.every(({ url }) => url.startsWith(here)))
      )
        await caches.delete(name);
    }
  }
  // The backups are another part of the window with the profile. Both parts are
  // there from the start, so what was typed in one stays while the reader looks at
  // the other.
  const backupPart = () => {
    const file =
        "<section><h4>" +
        T("備份檔") +
        "</h4><p>" +
        T(
          "將所有 PDF、註記、筆記、畫線、譯文、AI 紀錄、書籤、閱讀進度及資料夾下載成一個備份檔。",
        ) +
        '</p><div class="library-settings-actions"><button class="' +
        (Drive.offered ? "shelf-outline" : "green") +
        '" id="backupLibrary">' +
        I("download") +
        T("匯出所有論文和筆記") +
        '</button><button class="shelf-outline" id="restoreLibrary">' +
        I("upload") +
        T("從檔案還原") +
        "</button></div><small>" +
        T(
          "還原會保留這裡現有的論文和筆記，已經有的不會重複加入。備份包含私人資料，請妥善保管。",
        ) +
        '</small><p id="backupWarning" role="status"></p></section>',
      automatic =
        '<section id="autoBackup"><h4>' +
        (Drive.offered ? T("自動備份到這台電腦") : T("自動備份")) +
        '</h4><p role="status"></p><div class="library-settings-actions"></div><small></small></section>';
    if (!Drive.offered) return file + automatic;
    return (
      '<section id="driveBackup"><h4>' +
      T("Google Drive 備份") +
      '</h4><p role="status"></p><div class="library-settings-actions"></div><small></small></section><section id="driveList" hidden></section><details id="otherBackups"><summary>' +
      T("其他備份方式") +
      I("chevron-down") +
      "</summary>" +
      file +
      automatic +
      "</details>"
    );
  };
  // "form" is the profile itself.
  function addParts(form, part) {
    form.dataset.part = "profile";
    form.insertAdjacentHTML(
      "beforebegin",
      '<div class="window-parts" role="group" aria-label="' +
        T("設定分類") +
        '">' +
        [
          ["profile", T("一般")],
          ["backup", T("備份")],
        ]
          .map(
            ([id, name]) =>
              '<button type="button" data-show="' +
              id +
              '">' +
              name +
              "</button>",
          )
          .join("") +
        "</div>",
    );
    form.insertAdjacentHTML(
      "afterend",
      '<div class="library-settings" data-part="backup">' +
        backupPart() +
        "</div>",
    );
    d.className = "shelf-dialog library-dialog";
    for (const button of d.querySelectorAll("[data-show]"))
      button.onclick = () => showPart(button.dataset.show);
    prepare();
    showPart(part);
  }
  function showPart(part) {
    // Without the database there is nothing to back up or to restore.
    if (part === "backup" && !db) {
      toast(T("請等論文載入完成。"));
      part = "profile";
    }
    for (const button of d.querySelectorAll("[data-show]"))
      button.setAttribute("aria-pressed", button.dataset.show === part);
    for (const box of d.querySelectorAll("[data-part]"))
      box.hidden = box.dataset.part !== part;
    if (part === "backup" && Drive.offered) Drive.prepare().catch(() => {});
  }
  const view = (part) => profileSettings(part);
  function prepare() {
    $("#backupLibrary").onclick = exportAll;
    $("#restoreLibrary").onclick = () => {
      if (!working) $("#backupInput").click();
    };
    AutoBackup.draw();
  }
  const messageOf = (error, otherwise) =>
    T.known(error?.message) ? error.message : otherwise;
  // A PDF with an unusual ending may still be fine, so it is opened once. The
  // titles of those that cannot be opened.
  async function unopenable(papers) {
    const titles = [];
    for (const { title, file } of papers)
      try {
        const reader = await parse(file);
        await reader.destroy();
      } catch (error) {
        // Without the PDF reader itself, nothing is known about the file.
        if (/Exception$/.test(error?.name)) titles.push(title);
      }
    return titles;
  }
  const listed = (titles, most = 5) =>
    "<ul>" +
    titles
      .slice(0, most)
      .map((title) => "<li>" + E(title) + "</li>")
      .join("") +
    (titles.length > most
      ? "<li>" + T("還有另外 {0} 篇", titles.length - most) + "</li>"
      : "") +
    "</ul>";
  async function exportAll() {
    if (working) return;
    working = true;
    $("#backupWarning").textContent = "";
    const work = localTask("backup", T("讀取論文和筆記"), d);
    try {
      const data = await MarginBackup.snapshot(db);
      work.step(T("建立備份檔"), 0.6);
      const { blob, report } = await MarginBackup.create(data).catch((e) => {
        throw Error(
          T(
            "{0}這份備份會無法還原，所以沒有下載。請重新打開瀏覽器再試。",
            e.message,
          ),
        );
      });
      const broken = await unopenable(report.doubtful);
      MarginBackup.download(
        blob,
        "MyPaperNotes-Library-" +
          new Date().toISOString().slice(0, 10) +
          ".mypapernotes",
      );
      const missing = data.docs.filter(
        (p) => !(p.file instanceof Blob) || !p.file.size,
      ).length;
      work.done(T("備份已建立"));
      const note = $("#backupWarning");
      if (note)
        note.innerHTML =
          (missing
            ? T(
                "{0} 篇舊資料沒有 PDF 原檔，已完整保留可用的文字與筆記。",
                missing,
              )
            : "") +
          (broken.length
            ? T(
                "這些論文的 PDF 原本就打不開，備份裡也一樣。文字和筆記都已備份，請再匯入一次原檔：",
              ) + listed(broken)
            : "");
    } catch (e) {
      work.stop();
      const note = $("#backupWarning"),
        message = messageOf(e, T("無法建立備份。"));
      if (note) note.textContent = message;
      else toast(message);
    } finally {
      working = false;
    }
  }
  // What the reader should know before a restore.
  async function warnings({ docs, report }, lost) {
    const damaged = [
        ...new Set([...report.damaged, ...(await unopenable(report.doubtful))]),
      ],
      mb = (bytes) => Math.max(1, Math.round(bytes / 1048576)),
      needed = docs.reduce((sum, { file }) => sum + (file?.size || 0), 0);
    let free;
    try {
      const { quota, usage } = await navigator.storage.estimate();
      free = quota - usage;
    } catch {}
    return [
      damaged.length &&
        T(
          "這些論文的 PDF 已經損壞或不完整，還原後可能打不開。文字和筆記仍會還原：",
        ) + listed(damaged),
      report.alone &&
        T(
          "這個檔案只有筆記，沒有 PDF。要連 PDF 一起還原，請在「個人設定」的「備份」連接 Google Drive，再按「從 Google Drive 還原」。",
        ),
      lost.length &&
        T("這些論文的 PDF 已經不在 Google Drive 裡，只能還原文字和筆記：") +
          listed(lost),
      !report.alone &&
        docs.some(
          (p) =>
            !p.file && !damaged.includes(p.title) && !lost.includes(p.title),
        ) &&
        T("部分舊資料沒有 PDF 原檔，會保留文字及筆記。"),
      report.repaired &&
        T(
          "有 {0} 項書籤、標記位置或 AI 出處和論文對不上，會修正或略過。你寫的筆記都會保留。",
          report.repaired,
        ),
      report.old &&
        T(
          "這份備份來自較早的版本，沒有記錄 PDF 的校驗碼，只能大致檢查。還原後請打開幾篇論文確認。",
        ),
      free < needed &&
        T(
          "備份裡的 PDF 約 {0} MB，瀏覽器目前只剩約 {1} MB 可用，可能放不下。",
          mb(needed),
          mb(Math.max(0, free)),
        ),
    ].filter(Boolean);
  }
  // "find" gets the backup. "lost" are papers whose PDF was not found.
  async function inspect(find, label = T("檢查備份")) {
    if (working) return;
    working = true;
    pending = null;
    const work = localTask("restore", label, d);
    try {
      const { file, missing: lost = [] } = await find(work);
      pending = await MarginBackup.decode(file, (p) =>
        work.step(T("檢查 PDF 與備份內容"), p * 0.9),
      );
      const { same, other } = (pending.here = await MarginBackup.compare(
          db,
          pending,
        )),
        known = await warnings(pending, lost),
        titles = pending.docs
          .filter((paper) => other.has(paper.id))
          .map((paper) => paper.title);
      work.done(T("備份檢查完成"));
      if (d.open) d.close();
      modal(
        T("還原備份"),
        "<p>" +
          T("備份內有") +
          " <strong>" +
          T("{0} 篇論文", pending.docs.length) +
          "</strong>" +
          T("、{0} 個資料夾。", pending.folders.length) +
          "</p>" +
          known
            .map((text) => '<div class="restore-note">' + text + "</div>")
            .join("") +
          (same.size
            ? "<p>" +
              (same.size === pending.docs.length
                ? T("這些論文和筆記這裡都有了，不會重複加入。")
                : T(
                    "其中 {0} 篇和它們的筆記這裡已經有了，不會重複加入。",
                    same.size,
                  )) +
              "</p>"
            : "") +
          (other.size
            ? '<label class="restore-note restore-other"><input type="checkbox" id="restoreOther" checked /><span>' +
              T(
                "{0} 篇在這裡的內容和備份不同。把備份裡的版本另存一份：",
                other.size,
              ) +
              listed(titles) +
              "</span></label>"
            : "") +
          "<p>" +
          T("這裡現有的論文和筆記都會保留，同名的資料夾會合併。") +
          '</p><div class="shelf-dialog-actions"><button id="cancelRestore">' +
          T("取消") +
          '</button><button class="green" id="confirmRestore">' +
          T("合併並還原") +
          "</button></div>",
      );
      d.className = "shelf-dialog";
      $("#cancelRestore").onclick = () => {
        pending = null;
        d.close();
      };
      $("#confirmRestore").onclick = restore;
      return true;
    } catch (e) {
      work.stop();
      toast(messageOf(e, T("無法讀取備份。")));
    } finally {
      working = false;
    }
  }
  // ---- Backups in Google Drive. PDFs that were downloaded for a restore that did
  // not end stay here for the next attempt.
  const fetched = new Map();
  async function showDrive() {
    const box = $("#driveList");
    if (!box || working) return;
    working = true;
    box.hidden = false;
    box.innerHTML = "<p>" + T("正在查看 Google Drive…") + "</p>";
    try {
      const backups = await AutoBackup.withDrive(Drive.list);
      box.innerHTML =
        "<h4>" +
        T("要還原哪一份？") +
        "</h4>" +
        (backups.length
          ? '<ul class="drive-backups">' +
            backups
              .map(
                ({ id, time, papers, label }) =>
                  "<li><span><b>" +
                  AutoBackup.when(time) +
                  "</b>" +
                  T("{0} 篇論文", papers) +
                  (label ? " · " + E(label) : "") +
                  '</span><button class="shelf-outline" data-backup="' +
                  E(id) +
                  '">' +
                  T("還原") +
                  "</button></li>",
              )
              .join("") +
            "</ul>"
          : "<p>" + T("Google Drive 裡還沒有備份。") + "</p>");
      for (const button of box.querySelectorAll("[data-backup]"))
        button.onclick = () => fromDrive(button.dataset.backup);
      box.scrollIntoView?.({ block: "nearest" });
    } catch (error) {
      box.hidden = true;
      toast(messageOf(error, T("無法讀取 Google Drive 裡的備份。")));
    } finally {
      working = false;
    }
  }
  const fromDrive = (id) =>
    inspect(
      (work) =>
        AutoBackup.withDrive(async (pass) => {
          for (const [sum, file] of await MarginBackup.pdfsOf(db))
            fetched.set(sum, file);
          return Drive.load(pass, id, fetched, (n, all) =>
            work.step(T("下載 PDF {0} / {1}", n + 1, all), (n / all) * 0.9),
          );
        }),
      T("從 Google Drive 下載"),
    );

  async function restore() {
    if (!pending || working) return;
    working = true;
    const data = pending,
      { same, other } = data.here,
      leave = new Set(same);
    if (other.size && !$("#restoreOther").checked)
      for (const id of other) leave.add(id);
    pending = null;
    d.close();
    const work = localTask("restore", T("還原 PDF 和筆記"));
    let result;
    try {
      work.step(T("寫入本機資料庫"), 0.35);
      result = await MarginBackup.merge(db, data, leave);
      fetched.clear();
    } catch (e) {
      work.stop();
      return toast(T("還原失敗，原有的論文和筆記沒有變動。請確認可用空間。"));
    } finally {
      working = false;
    }
    // Everything is stored now. Whatever fails from here on only concerns the
    // page, and must not lead the reader to restore the same backup again.
    AutoBackup.changed();
    if (result.empty)
      for (const [k, v] of Object.entries(data.settings)) savePreference(k, v);
    const done = result.count
      ? T("已還原 {0} 篇論文", result.count)
      : T("備份裡的論文這裡都有了");
    try {
      await Shelf.refresh();
    } catch {
      work.stop();
      const text = T("{0}，但清單沒有更新。請重新載入，不用再還原一次。", done);
      Shelf.message(text, true);
      return toast(text);
    }
    work.done(done);
    if (result.empty && Object.keys(data.settings).length)
      toast(T("還原完成。重新整理後套用備份的閱讀設定。"));
  }
  function init() {
    $("#backupInput").onchange = (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) inspect(async () => ({ file }));
    };
    forgetCopy().catch(() => {});
  }
  return { init, view, addParts, showDrive };
})();
queueMicrotask(LibraryTools.init);
