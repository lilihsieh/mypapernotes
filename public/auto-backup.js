// Automatic backups, the way Word does it. Desktop Chrome and Edge let a website
// write into a folder: a complete backup file appears there shortly after
// papers or notes change, and old ones are cleared away. Safari and Firefox do
// not allow that, but a website may start a download. There, a complete backup
// arrives in Downloads when the reader takes a break. A website never learns
// whether a download arrived, so the reader is asked now and then. The settings
// live in a small database of their own, so the papers' database never has to
// change.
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
  // How long a reader's answer that a download arrived is relied on.
  const trust = 30 * 24 * hour;
  let link,
    timer,
    working = 0,
    drawing = 0,
    refocus = false,
    broken = false;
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
      ),
      { folder, downloads, change, kept, copied, last, sure } = state,
      version = db ? await Catalog.version(db) : copied;
    return {
      ...state,
      on: !!(folder || downloads),
      // The papers' database marks every change itself, together with the change.
      // So one is never missed here, even when the page closed right after it.
      waiting: change !== kept || version !== copied,
      asking: !folder && !!last && !(last.time - sure < trust),
    };
  }
  async function put(values) {
    await transact("readwrite", (state) => {
      for (const [key, value] of Object.entries(values)) state.put(value, key);
    });
    broken = false;
  }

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
  const nameFor = (day, time, n = 1) =>
    T(
      "MyPaperNotes-自動備份-{0}-{1}.mypapernotes",
      day,
      time + (n > 1 ? "-" + n : ""),
    );
  async function find(folder, name) {
    try {
      return await (await folder.getFileHandle(name)).getFile();
    } catch (e) {
      if (e.name === "NotFoundError") return null;
      throw e;
    }
  }
  // Whether a file still has the very content that this browser wrote. A backup
  // that was interrupted leaves an empty file.
  const ours = async (file, { size, mark, open }) =>
    file.size
      ? file.size === size && !!mark && (await MarginBackup.mark(file)) === mark
      : !!open;
  async function write(file, blob) {
    const out = await file.createWritable();
    try {
      await out.write(blob);
      // The file stays empty until the next step. When it is not, another
      // program uses the same name, and its content must not be replaced.
      if ((await file.getFile()).size) throw Error("The name is taken.");
      await out.close();
    } catch (e) {
      await out.abort().catch(() => {});
      throw e;
    }
  }
  // Every backup is a new file, and it is read back before an earlier one goes.
  // Of each day the last one stays, for the last five days with a backup. The
  // list has them in the order in which they were written. A file only goes
  // when its content is known. Whatever else is in the folder, or has taken the
  // place of a backup, belongs to the reader.
  async function store(folder, files, blob, day, time, note) {
    const entry = { day, size: blob.size, mark: await MarginBackup.mark(blob) };
    let file;
    for (let n = 1; !file; n++) {
      entry.name = nameFor(day, time, n);
      if (await find(folder, entry.name)) continue;
      // Noted first, so an interrupted backup is recognised next time.
      await note([...files, { ...entry, open: true }]);
      file = await folder.getFileHandle(entry.name, { create: true });
      if ((await file.getFile()).size) file = null;
    }
    try {
      await write(file, blob);
      const written = await file.getFile();
      if (!(await ours(written, entry))) throw Error("The file has changed.");
      await MarginBackup.verify(written);
    } catch (e) {
      const left = await find(folder, entry.name).catch(() => null);
      if (left && (await ours(left, { ...entry, open: true }).catch(() => 0)))
        await folder
          .removeEntry(entry.name)
          .then(() => note(files))
          .catch(() => {});
      throw e;
    }
    await note([...files, entry]);
    const kept = [entry],
      days = new Set([day]);
    for (const old of [...files].reverse())
      try {
        const file = await find(folder, old.name);
        if (!file) continue;
        const good = !old.open && file.size === old.size;
        if (good && !days.has(old.day) && days.size < keep) {
          days.add(old.day);
          kept.push(old);
        } else if (await ours(file, old)) await folder.removeEntry(old.name);
      } catch {
        // It cannot be read or removed now. The next backup tries again.
        kept.push(old);
      }
    return kept.reverse();
  }

  async function backup(manual) {
    const state = await read(),
      { folder, files = [], change, latest = 0, last } = state,
      now = Date.now();
    if (!state.on) return "current";
    if (!manual && (!state.waiting || wait(state, document.hidden)))
      return "current";
    if (folder && (await folder.queryPermission(access)) !== "granted")
      return "paused";
    // Noted first, so a backup that crashes the page is not repeated at once.
    await put({ since: now, tried: { time: now, size: last?.size || 0 } });
    const data = await MarginBackup.snapshot(db);
    // An empty library must never push out a backup that has papers in it.
    if (!data.docs.length) {
      await put({ kept: change, copied: data.version, tried: null });
      return "empty";
    }
    const { blob } = await MarginBackup.create(data),
      time = clock(new Date(), "");
    if (folder)
      await put({
        files: await store(folder, files, blob, today(), time, (files) =>
          put({ files }),
        ),
      });
    else MarginBackup.download(blob, nameFor(today(), time));
    await put({
      kept: change,
      copied: data.version,
      last: { time: Date.now(), size: blob.size },
      // The gap counts from the newest change in this backup, so catching up on
      // an earlier visit does not hold back the work of this one.
      tried: { time: latest, size: blob.size },
      problem: "",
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
      await report(error).catch(() => (broken = true));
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
    clearTimeout(timer);
    if (!db) return (timer = setTimeout(plan, 1000));
    const state = await read();
    clearTimeout(timer);
    if (!state.on || !state.waiting) return;
    // Never at once, because the page may just be opening or closing.
    timer = setTimeout(run, Math.max(5000, wait(state, document.hidden)));
  }
  // Notes the time of a change, which decides when its backup is due.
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
    } catch {
      broken = true;
    }
    draw();
    plan().catch(() => {});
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
  // What the reader sees in Downloads. Without a file there, the panel with the
  // advice opens and another download starts.
  async function arrived(yes) {
    if (working) return;
    await put({ sure: yes ? Date.now() : 0 }).catch(() => (broken = true));
    if (yes) return draw();
    if (!$("#autoBackup")) LibraryTools.view();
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
    answers: () =>
      B("check", T("有，收到了"), "AutoBackup.arrived(true)", "green") +
      B(
        "download",
        T("沒有，再下載一次"),
        "AutoBackup.arrived(false)",
        "shelf-outline",
      ),
  };
  const question = ({ last }) =>
    T(
      "備份檔已經交給瀏覽器下載（{0}）。「下載項目」（Downloads）裡看得到嗎？",
      when(last.time),
    );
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
  function homeLine(mode, state) {
    const { folder, last, sure, problem } = state;
    if (mode === "broken") return "<p>" + lost() + "</p>";
    if (mode === "asking")
      return "<p>" + question(state) + "</p>" + button.answers();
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
    const waiting = !folder && !working && state.waiting;
    return (
      (waiting ? "" : I(folder || sure > last?.time ? "check" : "download")) +
      "<span>" +
      (working
        ? T("正在自動備份…")
        : last
          ? (folder ? T("上次自動備份：") : T("上次送出下載：")) +
            when(last.time) +
            (waiting ? T("，之後有新的變動") : "")
          : waiting
            ? T("已開啟自動備份，稍後會下載第一份")
            : T("已開啟自動備份，匯入論文後就會開始")) +
      "</span>" +
      (waiting ? button.save("shelf-outline") : "")
    );
  }
  const lost = () =>
    "<strong>" +
    T("自動備份停住了。") +
    "</strong>" +
    T(
      "瀏覽器讀不到或存不了自動備份的紀錄。論文和筆記沒有變動。請重新整理網頁，或到「備份與設定」匯出一份備份。",
    );
  function settings(mode, state) {
    const { folder, last, problem, waiting } = state;
    if (mode === "broken") return [lost(), "", ""];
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
    else if (mode === "asking") {
      text = question(state);
      main = button.answers();
    } else if (last)
      text =
        T(
          "上次備份：{0} · {1} MB",
          when(last.time),
          Math.max(0.1, last.size / 1048576).toFixed(1),
        ) + (waiting ? T("。{0}", T("有新的變動，稍後會自動備份。")) : "");
    else
      text = waiting
        ? T("已開啟，稍後會存第一份備份。")
        : T("已開啟，匯入論文後就會開始備份。");
    if (!folder)
      return [
        text,
        main + button.stop(),
        T(
          "網站開著時，有新的變動就會自動下載，通常一天一到兩份。有了新的備份檔，就可以刪掉舊的。瀏覽器不會告訴網站檔案有沒有存好，請偶爾到「下載項目」（Downloads）看一下。",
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
        "存在電腦的「{0}」資料夾。網站開著時，有變動就會自動備份。每次都存成新檔案，確認讀得回來才清掉舊的，保留最近 {1} 天。需要時按「還原備份」，選日期最新的檔案。",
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
              : broken
                ? "broken"
                : state.asking && !working
                  ? "asking"
                  : "on";
    } catch {
      mode = "broken";
    }
    if (turn !== drawing) return;
    const line = $("#backupStatus"),
      box = $("#autoBackup");
    line.hidden = mode === "off";
    line.classList.toggle("needs-you", !["off", "on"].includes(mode));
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
    arrived,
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
