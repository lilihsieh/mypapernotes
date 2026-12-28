// Automatic backups, the way Word does it. Desktop Chrome and Edge let a website
// write into a folder: a complete backup file appears there shortly after
// papers or notes change, and old ones are cleared away. Safari and Firefox do
// not allow that, but a website may start a download. There, a complete backup
// arrives in Downloads when the reader takes a break. The settings live in a
// small database of their own, so the papers' database never has to change.
const AutoBackup = (() => {
  const folders = typeof window.showDirectoryPicker === "function",
    access = { mode: "readwrite" },
    keep = 5,
    minute = 60000,
    hour = 60 * minute,
    within = (low, value, high) => Math.min(high, Math.max(low, value));
  // A backup follows a pause in the changes, a shorter one once the page is out
  // of sight, and never comes later than "longest" after the first change. Each
  // one contains all PDFs, so the gap between two of them grows with their size.
  const often = {
    pause: 15000,
    away: 15000,
    longest: 3 * minute,
    gap: (mb) => within(1, mb / 20, 30) * minute,
  };
  // Downloads pile up, because a website cannot delete them.
  const seldom = {
    pause: 10 * minute,
    away: 3 * minute,
    longest: 3 * hour,
    gap: (mb) => within(3, (mb * 24) / 100, 24) * hour,
  };
  let link,
    timer,
    working = 0,
    drawing = 0,
    refocus = false;
  // One backup at a time, also when the website is open in several tabs.
  const alone = (work) => navigator.locks.request("margin-auto-backup", work);

  const database = () =>
    (link ||= new Promise((resolve, reject) => {
      const request = indexedDB.open("margin-auto-backup", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("state");
      request.onsuccess = () => {
        request.result.onclose = () => (link = null);
        resolve(request.result);
      };
      request.onerror = () => {
        link = null;
        reject(request.error);
      };
    }));
  async function transact(mode, work) {
    const tx = (await database()).transaction("state", mode),
      result = work(tx.objectStore("state"));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
    });
  }
  async function read() {
    const [keys, values] = await transact("readonly", (state) => [
      state.getAllKeys(),
      state.getAll(),
    ]);
    const state = Object.fromEntries(
      keys.result.map((k, i) => [k, values.result[i]]),
    );
    return { ...state, on: !!(state.folder || state.downloads) };
  }
  const put = (values) =>
    transact("readwrite", (state) => {
      for (const [key, value] of Object.entries(values)) state.put(value, key);
    });

  // Milliseconds until the next automatic backup. A time in the future means
  // that the computer's clock was set back, so it no longer counts.
  function wait(
    { folder, since = 0, latest = 0, tried },
    hidden,
    now = Date.now(),
  ) {
    const pace = folder ? often : seldom,
      left = (time, delay) => (time > now ? 0 : time + delay - now);
    return Math.max(
      0,
      Math.min(
        left(latest, hidden ? pace.away : pace.pause),
        left(since, pace.longest),
      ),
      tried ? left(tried.time, pace.gap(tried.size / 1048576)) : 0,
    );
  }
  const two = (n) => String(n).padStart(2, "0");
  const today = () => {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map(two)
      .join("-");
  };
  const clock = (date, mark) =>
    two(date.getHours()) + mark + two(date.getMinutes());
  async function sizeOf(folder, name) {
    try {
      return (await (await folder.getFileHandle(name)).getFile()).size;
    } catch (e) {
      if (e.name === "NotFoundError") return null;
      throw e;
    }
  }
  async function freeName(folder, day) {
    for (let n = 1; ; n++) {
      const name = T(
        "MyPaperNotes-自動備份-{0}{1}.mypapernotes",
        day,
        n > 1 ? "-" + n : "",
      );
      if ((await sizeOf(folder, name)) === null) return name;
    }
  }
  async function write(folder, name, blob) {
    const file = await folder.getFileHandle(name, { create: true }),
      out = await file.createWritable();
    try {
      await out.write(blob);
      // The earlier version stays in place until this moment.
      await out.close();
    } catch (e) {
      await out.abort().catch(() => {});
      throw e;
    }
    if ((await file.getFile()).size !== blob.size)
      throw Error("The backup is incomplete.");
  }
  // One file a day, newest last. A file is only replaced or removed when this
  // browser wrote it and its size is still the one that was written. Anything
  // else in the folder belongs to the reader.
  async function store(folder, files, blob, day, remember) {
    const others = files.filter((f) => f.day !== day);
    let entry = files.find((f) => f.day === day);
    const fresh =
      !entry || !entry.sizes.includes(await sizeOf(folder, entry.name));
    if (fresh) entry = { day, name: await freeName(folder, day), sizes: [0] };
    // Left behind when the computer or browser stopped in the middle of a write.
    for (const { name } of files)
      await folder.removeEntry(name + ".crswap").catch(() => {});
    // Noted first, so a file that gets interrupted is recognised next time.
    await remember([
      ...others,
      { ...entry, sizes: [...entry.sizes, blob.size] },
    ]);
    try {
      await write(folder, entry.name, blob);
    } catch (e) {
      if (fresh) await folder.removeEntry(entry.name).catch(() => {});
      throw e;
    }
    const kept = [{ ...entry, sizes: [blob.size] }];
    for (const f of others.reverse()) {
      const size = await sizeOf(folder, f.name);
      if (!f.sizes.includes(size)) continue;
      if (size && kept.length < keep) kept.push(f);
      else await folder.removeEntry(f.name).catch(() => kept.push(f));
    }
    return kept.reverse();
  }

  async function backup(manual) {
    const state = await read(),
      { folder, files = [], change, latest = 0, last, copies = 0 } = state,
      now = Date.now();
    if (!state.on) return "current";
    if (!manual && (change === state.kept || wait(state, document.hidden)))
      return "current";
    if (folder && (await folder.queryPermission(access)) !== "granted")
      return "paused";
    // Noted first, so a backup that crashes the page is not repeated at once.
    await put({ since: now, tried: { time: now, size: last?.size || 0 } });
    const data = await MarginBackup.snapshot(db);
    // An empty library must never push out a backup that has papers in it.
    if (!data.docs.length) {
      await put({ kept: change, tried: null });
      return "empty";
    }
    const blob = MarginBackup.encode(
      data,
      Object.fromEntries(MarginBackup.prefs.map((k) => [k, readPreference(k)])),
    );
    // Read it back the way a restore does before it replaces anything.
    try {
      await MarginBackup.decode(blob);
    } catch (e) {
      throw Object.assign(Error(e.message), { name: "BadBackup" });
    }
    if (folder)
      await put({
        files: await store(folder, files, blob, today(), (files) =>
          put({ files }),
        ),
      });
    else
      MarginBackup.download(
        blob,
        T(
          "MyPaperNotes-自動備份-{0}-{1}.mypapernotes",
          today(),
          clock(new Date(), ""),
        ),
      );
    await put({
      kept: change,
      last: { time: Date.now(), size: blob.size },
      // The gap counts from the newest change in this backup, so catching up on
      // an earlier visit does not hold back the work of this one.
      tried: { time: latest, size: blob.size },
      problem: "",
      copies: copies + 1,
    });
    return folder ? "saved" : "downloaded";
  }
  async function explain(error, folder) {
    if (error.name === "BadBackup")
      return T(
        "{0}這份備份會無法還原，所以這次沒有存檔。之前的備份都還在。請重新打開瀏覽器再試。",
        error.message,
      );
    if (error.name === "QuotaExceededError")
      return T("電腦的可用空間不夠。請清出空間，再按「再試一次」。");
    try {
      if (folder) for await (const _ of folder.keys()) break;
    } catch {
      return T(
        "無法開啟「{0}」，資料夾可能已經移動、改名或刪除。請按「換資料夾」重新選擇。",
        folder.name,
      );
    }
    return T("這次沒有存成功，之前的備份都還在。下次有變動時會再試一次。");
  }
  async function report(error) {
    const { folder, problem } = await read();
    await put({ problem: await explain(error, folder) });
    if (!problem && !Shelf.isHome())
      toast(T("自動備份沒有成功，請回首頁查看。"));
  }
  async function run(manual = false) {
    clearTimeout(timer);
    if (!db) return (timer = setTimeout(run, 1000));
    working++;
    draw();
    let result = "failed";
    try {
      result = await alone(() => backup(manual));
    } catch (error) {
      await report(error).catch(() => {});
    }
    working--;
    draw();
    if (result === "downloaded") toast(T("正在下載備份檔。"));
    if (manual && result === "saved") toast(T("備份完成。"));
    if (manual && result === "empty") toast(T("還沒有論文可以備份。"));
    // After a failure, wait for the next change, the next visit or the button.
    if (result !== "failed" && result !== "paused") plan().catch(() => {});
  }
  // Behind a button, which may be clicked twice.
  async function save() {
    if (!working) await run(true);
  }
  async function plan() {
    const state = await read();
    clearTimeout(timer);
    if (!state.on || state.change === state.kept) return;
    // Never at once, because the page may just be opening or closing.
    timer = setTimeout(run, Math.max(5000, wait(state, document.hidden)));
  }
  // A mark in the database also covers a tab that closes before the backup:
  // the next visit then catches up.
  async function changed() {
    try {
      const { on, change, kept, since } = await read(),
        time = Date.now();
      if (!on) return;
      await put({
        change: crypto.randomUUID(),
        since: change === kept ? time : since || time,
        latest: time,
      });
      draw();
      await plan();
    } catch {}
  }

  async function choose() {
    let folder;
    try {
      folder = await window.showDirectoryPicker({
        id: "margin-backup",
        startIn: "documents",
        ...access,
      });
    } catch (e) {
      if (e.name !== "AbortError") toast(T("無法選擇資料夾，請再試一次。"));
      return;
    }
    await alone(async () => {
      const { folder: before, files = [], last = null } = await read(),
        same = !!before && (await before.isSameEntry(folder));
      await put({
        folder,
        files: same ? files : [],
        last: same ? last : null,
        tried: null,
        problem: "",
        change: crypto.randomUUID(),
      });
    });
    await run(true);
  }
  // The first download follows a click, so the browser asks its question then.
  async function start() {
    if (working) return;
    working++;
    try {
      await alone(() => put({ downloads: true, change: crypto.randomUUID() }));
    } catch {
      return toast(T("無法開啟自動備份，請檢查瀏覽器的儲存空間。"));
    } finally {
      working--;
    }
    await run(true);
  }
  // Chrome only shows its question in response to a click.
  async function resume() {
    const { folder } = await read(),
      answer = await folder?.requestPermission(access).catch(() => "denied");
    if (answer === "granted") return run(true);
    if (folder) toast(T("瀏覽器沒有允許存檔，自動備份仍然暫停。"));
    draw();
  }
  async function stop() {
    clearTimeout(timer);
    await alone(() => transact("readwrite", (state) => state.clear()));
    toast(T("已關閉自動備份，存好的備份檔會留著。"));
    draw();
  }

  const when = (time) => {
    const date = new Date(time),
      days = Math.round(
        (new Date().setHours(0, 0, 0, 0) -
          new Date(time).setHours(0, 0, 0, 0)) /
          86400000,
      );
    return (
      ([T("今天"), T("昨天")][days] ||
        T(
          "{0} 月 {1} 日",
          english
            ? date.toLocaleString(T.locale, { month: "short" })
            : date.getMonth() + 1,
          date.getDate(),
        )) +
      " " +
      clock(date, ":")
    );
  };
  const button = {
    choose: () =>
      B("folder", T("選擇備份資料夾"), "AutoBackup.choose()", "green"),
    start: () =>
      B("download", T("開啟自動備份"), "AutoBackup.start()", "green"),
    save: (style = "green") =>
      B("download", T("立即備份"), "AutoBackup.save()", style),
    again: () => B("download", T("再試一次"), "AutoBackup.save()", "green"),
    resume: () => B("check", T("繼續自動備份"), "AutoBackup.resume()", "green"),
    change: () =>
      B("folder", T("換資料夾"), "AutoBackup.choose()", "shelf-outline"),
    stop: () => B("x", T("關閉自動備份"), "AutoBackup.stop()", "shelf-outline"),
  };
  // The wording of the browser's own buttons and settings.
  const chinese = /^zh/.test(navigator.language),
    always = chinese ? "每次造訪時允許" : "Allow on every visit",
    safari = /^Apple/.test(navigator.vendor);
  function permission() {
    if (!safari || navigator.maxTouchPoints)
      return T("請在瀏覽器的設定裡，允許這個網站下載檔案。");
    const path = chinese
      ? ["設定", "網站", "下載項目"]
      : ["Settings", "Websites", "Downloads"];
    return T(
      "請打開 Safari 的{0}，把 {1} 設為「{2}」。",
      path.map((name) => T("「{0}」", name)).join("→"),
      E(location.hostname),
      chinese ? "允許" : "Allow",
    );
  }
  const paused = (folder) =>
    "<strong>" +
    T("自動備份暫停了。") +
    "</strong>" +
    T(
      "瀏覽器要你再同意一次，才能存到「{0}」。選「{1}」，之後就不會再問。",
      E(folder.name),
      always,
    );
  // The home page stays quiet unless the backup needs the reader.
  function homeLine(mode, { folder, last, problem, change, kept }) {
    if (mode === "paused")
      return "<p>" + paused(folder) + "</p>" + button.resume();
    if (mode === "failed")
      return (
        "<p><strong>" +
        T("自動備份沒有成功。") +
        "</strong>" +
        E(T.known(problem) ? problem : "") +
        "</p>" +
        button.again() +
        (folder ? button.change() : "")
      );
    // Downloads can be hours apart, so changes may still be waiting for one.
    const waiting = !folder && !working && change !== kept;
    return (
      (waiting ? "" : I("check")) +
      "<span>" +
      (working
        ? T("正在自動備份…")
        : last
          ? (folder ? T("上次自動備份：") : T("上次下載備份：")) +
            when(last.time) +
            (waiting ? T("，之後有新的變動") : "")
          : waiting
            ? T("已開啟自動備份，稍後會下載第一份")
            : T("已開啟自動備份，匯入論文後就會開始")) +
      "</span>" +
      (waiting ? button.save("shelf-outline") : "")
    );
  }
  function settings(mode, state) {
    const { folder, last, problem, change, kept, copies } = state;
    if (mode === "off" && !folders)
      return [
        T(
          "開啟後，論文、筆記或畫線有變動時，網站會自動下載一份完整備份到「下載項目」（Downloads），不用自己匯出。",
        ),
        button.start(),
        T("瀏覽器會先問能不能從這個網站下載，請按「允許」（Allow）。") +
          (safari
            ? T("太久沒打開的網站，Safari 可能會清掉裡面的資料，所以建議開啟。")
            : ""),
      ];
    if (mode === "off")
      return [
        T(
          "選一個電腦資料夾。之後匯入論文、寫筆記或畫線，網站會自動把備份存進去，不用自己匯出。",
        ),
        button.choose(),
        T(
          "請先在「文件」（Documents）裡新增一個資料夾，例如「論文備份」，再選它。瀏覽器不接受直接選「文件」、「桌面」或「下載項目」。選好後它會問能不能存檔，請允許。",
        ),
      ];
    let text,
      main = button.save();
    if (mode === "paused") {
      text = paused(folder);
      main = button.resume();
    } else if (mode === "failed") {
      text =
        "<strong>" +
        T("上次沒有備份成功。") +
        "</strong>" +
        E(T.known(problem) ? problem : "");
      main = button.again();
    } else if (working) text = T("正在備份…");
    else if (last) {
      const more =
        (copies === 1 && !folder
          ? T("請到「下載項目」（Downloads）確認有這個檔案。")
          : "") + (change === kept ? "" : T("有新的變動，稍後會自動備份。"));
      text =
        T(
          "上次備份：{0} · {1} MB",
          when(last.time),
          Math.max(0.1, last.size / 1048576).toFixed(1),
        ) + (more && T("。{0}", more));
    } else
      text =
        change === kept
          ? T("已開啟，匯入論文後就會開始備份。")
          : T("已開啟，稍後會存第一份備份。");
    if (!folder)
      return [
        text,
        main + button.stop(),
        T(
          "網站開著時，有新的變動就會自動下載，通常一天一到兩份。有了新的備份檔，就可以刪掉舊的。",
        ) +
          "<br>" +
          T("沒看到檔案時，") +
          permission() +
          (safari
            ? "<br>" +
              T(
                "太久沒打開的網站，Safari 可能會清掉裡面的資料。長時間不用之前，請先按「立即備份」。",
              )
            : ""),
      ];
    return [
      text,
      main + button.change() + button.stop(),
      T(
        "存在電腦的「{0}」資料夾。網站開著時，有變動就會自動備份。每天一個檔案，保留最近 {1} 個。需要時按「還原備份」，選日期最新的檔案。",
        E(folder.name),
        keep,
      ),
    ];
  }
  async function draw() {
    const turn = ++drawing;
    let state = {},
      mode = "off";
    try {
      state = await read();
      if (state.on)
        mode =
          state.folder &&
          (await state.folder.queryPermission(access)) !== "granted"
            ? "paused"
            : state.problem && !working
              ? "failed"
              : "on";
    } catch {}
    if (turn !== drawing) return;
    const line = $("#backupStatus"),
      box = $("#autoBackup");
    line.hidden = mode === "off";
    line.classList.toggle("needs-you", mode === "paused" || mode === "failed");
    line.innerHTML = mode === "off" ? "" : homeLine(mode, state);
    if (!box) return;
    const [text, buttons, note] = settings(mode, state),
      actions = box.querySelector("div"),
      active = document.activeElement;
    refocus =
      actions.contains(active) ||
      (refocus && (active === d || active === document.body));
    box.querySelector("p").innerHTML = text;
    actions.innerHTML = buttons;
    actions.hidden = !buttons;
    box.querySelector("small").innerHTML = note;
    for (const b of actions.children) b.disabled = !!working;
    if (refocus && !working) {
      actions.querySelector("button")?.focus();
      refocus = false;
    }
  }
  function init() {
    draw();
    Catalog.onChange(changed);
    document.addEventListener("visibilitychange", () => {
      // Another tab may have saved a backup in the meantime.
      if (!document.hidden) draw();
      plan().catch(() => {});
    });
    plan().catch(() => {});
  }
  return {
    choose,
    start,
    resume,
    save,
    stop,
    draw,
    changed,
    init,
    store,
    wait,
  };
})();
queueMicrotask(AutoBackup.init);
