const LibraryTools = (() => {
  let working = false,
    pending = null,
    installEvent = null,
    offlineReady = false,
    offlineError = false;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvent = e;
  });
  const storageStatus = async () => {
    let estimate = {},
      persistent = false;
    try {
      estimate = (await navigator.storage?.estimate()) || {};
      persistent = (await navigator.storage?.persisted()) || false;
    } catch {}
    const el = $("#storageStatus");
    if (el)
      el.textContent =
        (estimate.usage == null
          ? T("無法取得使用量")
          : T("網站已使用 {0} MB", (estimate.usage / 1048576).toFixed(1))) +
        (persistent
          ? " " + T("· 已取得持久化儲存")
          : " " + T("· 一般瀏覽器儲存"));
    const save = $("#persistLibrary");
    if (save) save.disabled = persistent || !navigator.storage?.persist;
  };
  function offlineStatus() {
    const el = $("#offlineStatus");
    if (el)
      el.textContent = offlineReady
        ? T("離線閱讀已就緒")
        : offlineError
          ? T("離線快取尚未完成，請連網重新整理再試。")
          : T("準備離線資源中…");
  }
  async function startOffline() {
    if (!("serviceWorker" in navigator)) {
      offlineError = true;
      return offlineStatus();
    }
    try {
      const reg = await navigator.serviceWorker.register("./sw.js", {
        scope: "./",
      });
      const sync = () => {
        offlineReady = !!reg.active;
        offlineStatus();
      };
      sync();
      navigator.serviceWorker.ready.then(() => {
        offlineReady = true;
        offlineStatus();
      });
      reg.addEventListener("updatefound", () =>
        reg.installing?.addEventListener("statechange", () => {
          if (reg.installing?.state === "redundant" && !reg.active) {
            offlineError = true;
            offlineStatus();
          } else sync();
        }),
      );
    } catch {
      offlineError = true;
      offlineStatus();
    }
  }
  function view() {
    if (!db) return toast(T("請等論文載入完成。"));
    modal(
      T("備份與設定"),
      '<div class="library-settings"><section><h4>' +
        T("備份與移轉") +
        "</h4><p>" +
        T(
          "將所有 PDF、註記、筆記、畫線、譯文、AI 紀錄、書籤、閱讀進度及資料夾下載成一個備份檔。",
        ) +
        '</p><div class="library-settings-actions"><button class="green" id="backupLibrary">' +
        I("download") +
        T("匯出所有論文和筆記") +
        '</button><button class="shelf-outline" id="restoreLibrary">' +
        I("upload") +
        T("還原備份") +
        "</button></div><small>" +
        T(
          "還原會合併資料，保留原有論文。相同 ID 的論文會另存一份。備份包含私人資料，請妥善保管。",
        ) +
        '</small><p id="backupWarning" role="status"></p></section><section id="autoBackup"><h4>' +
        T("自動備份") +
        '</h4><p role="status"></p><div class="library-settings-actions"></div><small></small></section><section><h4>' +
        T("儲存空間") +
        '</h4><p id="storageStatus">' +
        T("正在檢查…") +
        '</p><button class="shelf-outline" id="persistLibrary">' +
        T("要求持久化儲存") +
        "</button><small>" +
        T("即使取得持久化儲存，仍建議定期備份。") +
        "</small></section><section><h4>" +
        T("離線閱讀與安裝") +
        '</h4><p id="offlineStatus"></p><button class="shelf-outline" id="installMargin">' +
        I("monitor") +
        T("安裝 My Paper Notes") +
        "</button><small>" +
        T("離線時可閱讀與編輯已匯入的論文。新的 Gemini 翻譯和分析需要網路。") +
        "</small></section></div>",
    );
    d.className = "shelf-dialog library-dialog";
    $("#backupLibrary").onclick = exportAll;
    $("#restoreLibrary").onclick = () => {
      if (!working) $("#backupInput").click();
    };
    $("#persistLibrary").onclick = async () => {
      try {
        const yes = await navigator.storage.persist();
        toast(
          yes
            ? T("已取得持久化儲存。")
            : T("瀏覽器未授予持久化儲存，仍可正常使用。"),
        );
      } catch {
        toast(T("這個瀏覽器無法要求持久化儲存。"));
      }
      await storageStatus();
    };
    $("#installMargin").onclick = async () => {
      if (installEvent) {
        const event = installEvent;
        installEvent = null;
        await event.prompt();
      } else {
        d.close();
        modal(
          T("安裝 My Paper Notes"),
          "<p>" +
            T("Mac Safari：選擇「檔案」→「加入 Dock」。") +
            "<br>" +
            T(
              "Chrome 或 Edge：在網址列或瀏覽器選單找「安裝 My Paper Notes」。",
            ) +
            "<br>" +
            T("iPhone Safari：分享 → 加入主畫面。") +
            "</p><p>" +
            T(
              "若目前的瀏覽器不支援安裝，仍可直接使用網站。獨立 App 的資料可能與瀏覽器分開，請先匯出備份。",
            ) +
            "</p>",
        );
      }
    };
    storageStatus();
    offlineStatus();
    AutoBackup.draw();
  }
  async function exportAll() {
    if (working) return;
    working = true;
    $("#backupWarning").textContent = "";
    const work = localTask("backup", T("讀取論文和筆記"), d);
    try {
      const data = await MarginBackup.snapshot(db);
      work.step(T("建立備份檔"), 0.6);
      const settings = Object.fromEntries(
        MarginBackup.prefs
          .map((k) => [k, readPreference(k)])
          .filter(([, v]) => v !== null),
      );
      const blob = MarginBackup.encode(data, settings);
      // An export that cannot be restored would be worse than none.
      await MarginBackup.decode(blob).catch((e) => {
        throw Error(
          T(
            "{0}這份備份會無法還原，所以沒有下載。請重新打開瀏覽器再試。",
            e.message,
          ),
        );
      });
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
      if (missing) {
        const note = $("#backupWarning");
        if (note)
          note.textContent = T(
            "{0} 篇舊資料沒有 PDF 原檔，已完整保留可用的文字與筆記。",
            missing,
          );
      }
    } catch (e) {
      work.stop();
      const note = $("#backupWarning"),
        message = e.message || T("無法建立備份。");
      if (note) note.textContent = message;
      else toast(message);
    } finally {
      working = false;
    }
  }
  async function inspect(file) {
    if (!file || working) return;
    working = true;
    pending = null;
    const work = localTask("restore", T("檢查備份"), d);
    try {
      pending = await MarginBackup.decode(file, (p) =>
        work.step(T("檢查 PDF 與備份內容"), p * 0.9),
      );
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
          (pending.docs.some((p) => !p.file)
            ? "<p>" + T("部分舊資料沒有 PDF 原檔，會保留文字及筆記。") + "</p>"
            : "") +
          "<p>" +
          T(
            "會匯入所有內容，並保留現有的論文和筆記。重複 ID 的論文會另存一份，重名資料夾會加上編號。",
          ) +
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
    } catch (e) {
      work.stop();
      toast(e.message || T("無法讀取備份。"));
    } finally {
      working = false;
    }
  }
  async function restore() {
    if (!pending || working) return;
    working = true;
    const data = pending;
    pending = null;
    d.close();
    const work = localTask("restore", T("還原 PDF 和筆記"));
    try {
      work.step(T("寫入本機資料庫"), 0.35);
      const result = await MarginBackup.merge(db, data);
      AutoBackup.changed();
      if (result.empty)
        for (const [k, v] of Object.entries(data.settings))
          savePreference(k, v);
      await Shelf.refresh();
      work.done(T("已還原 {0} 篇論文", result.count));
      if (result.empty && Object.keys(data.settings).length)
        toast(T("還原完成。重新整理後套用備份的閱讀設定。"));
    } catch (e) {
      work.stop();
      toast(T("還原失敗，原有的論文和筆記沒有變動。請確認可用空間。"));
    } finally {
      working = false;
    }
  }
  function init() {
    $("#librarySettings").onclick = view;
    $("#backupInput").onchange = (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      inspect(file);
    };
    startOffline();
  }
  return { init, view };
})();
queueMicrotask(LibraryTools.init);
