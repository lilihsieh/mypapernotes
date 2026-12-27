// Automatic backups, the way Word does it. Shortly after papers or notes change,
// a complete .marginbackup is written into a folder on the reader's computer.
// Only desktop Chrome and Edge let a website do that. The folder and the list of
// files written here live in a small database of their own, so the papers'
// database never has to change for this.
const AutoBackup = (() => {
  const supported = typeof window.showDirectoryPicker === "function",
    access = { mode: "readwrite" },
    keep = 5,
    minute = 60000,
    quiet = 15000,
    longest = 3 * minute;
  let link,
    timer,
    since = 0,
    working = 0,
    drawing = 0,
    refocus = false;
  // One backup at a time, also when Margin is open in several tabs.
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
    return Object.fromEntries(keys.result.map((k, i) => [k, values.result[i]]));
  }
  const put = (values) =>
    transact("readwrite", (state) => {
      for (const [key, value] of Object.entries(values)) state.put(value, key);
    });

  // Every backup contains all PDFs, so a large library is written less often.
  const gap = (size) => Math.min(30, Math.max(1, size / 20971520)) * minute;
  const today = () => {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
  };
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
      const name =
        "Margin-自動備份-" + day + (n > 1 ? "-" + n : "") + ".marginbackup";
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
    const { folder, files = [], change, kept, last } = await read();
    if (!folder || (!manual && change === kept)) return "current";
    if ((await folder.queryPermission(access)) !== "granted") return "paused";
    await put({ tried: { time: Date.now(), size: last?.size || 0 } });
    const data = await MarginBackup.snapshot(db);
    // An empty library must never push out a backup that has papers in it.
    if (!data.docs.length) {
      await put({ kept: change });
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
    const list = await store(folder, files, blob, today(), (files) =>
      put({ files }),
    );
    const now = { time: Date.now(), size: blob.size };
    await put({
      files: list,
      kept: change,
      last: now,
      tried: now,
      problem: "",
    });
    return "saved";
  }
  async function explain(error, folder) {
    if (error.name === "BadBackup")
      return "有論文資料不完整，存成備份會無法還原，所以這次沒有存檔。之前的備份都還在。";
    if (error.name === "QuotaExceededError")
      return "電腦的可用空間不夠。請清出空間，再按「再試一次」。";
    try {
      for await (const _ of folder.keys()) break;
    } catch {
      return (
        "無法開啟「" +
        folder.name +
        "」，資料夾可能已經移動、改名或刪除。請按「換資料夾」重新選擇。"
      );
    }
    return "這次沒有存成功，之前的備份都還在。下次有變動時會再試一次。";
  }
  async function report(error) {
    const { folder, problem } = await read();
    await put({ problem: await explain(error, folder) });
    if (!problem && !Shelf.isHome()) toast("自動備份沒有成功，請回首頁查看。");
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
    since = 0;
    draw();
    if (manual && result === "saved") toast("備份完成。");
    if (manual && result === "empty") toast("還沒有論文可以備份。");
    // After a failure, wait for the next change, the next visit or the button.
    if (result !== "failed" && result !== "paused") plan().catch(() => {});
  }
  async function plan(wait = quiet) {
    const { folder, change, kept, tried } = await read();
    clearTimeout(timer);
    if (!folder || change === kept) return;
    const now = Date.now(),
      next = tried ? Math.min(tried.time, now) + gap(tried.size) : now;
    since ||= now;
    timer = setTimeout(
      run,
      Math.max(0, next - now, Math.min(wait, since + longest - now)),
    );
  }
  // A mark in the database also covers a tab that closes before the backup:
  // the next visit then catches up.
  async function changed() {
    if (!supported) return;
    try {
      if (!(await read()).folder) return;
      await put({ change: crypto.randomUUID() });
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
      if (e.name !== "AbortError") toast("無法選擇資料夾，請再試一次。");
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
  // Chrome only shows its question in response to a click.
  async function resume() {
    const { folder } = await read(),
      answer = await folder?.requestPermission(access).catch(() => "denied");
    if (answer === "granted") return run(true);
    if (folder) toast("瀏覽器沒有允許存檔，自動備份仍然暫停。");
    draw();
  }
  async function stop() {
    clearTimeout(timer);
    await alone(() => transact("readwrite", (state) => state.clear()));
    toast("已關閉自動備份，資料夾裡的備份檔會留著。");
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
      (["今天", "昨天"][days] ||
        date.getMonth() + 1 + " 月 " + date.getDate() + " 日") +
      " " +
      [date.getHours(), date.getMinutes()]
        .map((n) => String(n).padStart(2, "0"))
        .join(":")
    );
  };
  const button = {
    choose: () => B("folder", "選擇備份資料夾", "AutoBackup.choose()", "green"),
    now: () => B("download", "立即備份", "AutoBackup.run(true)", "green"),
    again: () => B("download", "再試一次", "AutoBackup.run(true)", "green"),
    resume: () => B("check", "繼續自動備份", "AutoBackup.resume()", "green"),
    change: () =>
      B("folder", "換資料夾", "AutoBackup.choose()", "shelf-outline"),
    stop: () => B("x", "關閉自動備份", "AutoBackup.stop()", "shelf-outline"),
  };
  // The wording of the button in Chrome's own question.
  const always = /^zh/.test(navigator.language)
    ? "每次造訪時允許"
    : "Allow on every visit";
  const paused = (folder) =>
    "<strong>自動備份暫停了。</strong>瀏覽器要你再同意一次，才能存到「" +
    E(folder.name) +
    "」。選「" +
    always +
    "」，之後就不會再問。";
  // The home page stays quiet unless the backup needs the reader.
  function homeLine(mode, { folder, last, problem }) {
    if (mode === "paused")
      return "<p>" + paused(folder) + "</p>" + button.resume();
    if (mode === "failed")
      return (
        "<p><strong>自動備份沒有成功。</strong>" +
        E(problem) +
        "</p>" +
        button.again() +
        button.change()
      );
    return (
      I("check") +
      "<span>" +
      (working
        ? "正在自動備份…"
        : last
          ? "上次自動備份：" + when(last.time)
          : "已開啟自動備份，匯入論文後就會開始") +
      "</span>"
    );
  }
  function settings(mode, { folder, last, problem, change, kept }) {
    if (!supported)
      return [
        "這個瀏覽器不讓網站存檔到電腦資料夾，所以不能自動備份。Safari 和 Firefox 都是這樣，電腦版的 Chrome 和 Edge 可以。",
        "",
        "想換到 Chrome：先在這裡按「匯出所有論文和筆記」，再用 Chrome 開啟同一個網址，按「還原備份」選剛才的檔案。",
      ];
    if (mode === "off")
      return [
        "選一個電腦資料夾。之後匯入論文、寫筆記或畫線，網站會自動把備份存進去，不用自己匯出。",
        button.choose(),
        "請先在「文件」（Documents）裡新增一個資料夾，例如「Margin 備份」，再選它。瀏覽器不接受直接選「文件」、「桌面」或「下載項目」。選好後它會問能不能存檔，請允許。",
      ];
    const [text, main] = {
      on: [
        working
          ? "正在備份…"
          : last
            ? "上次備份：" +
              when(last.time) +
              " · " +
              Math.max(0.1, last.size / 1048576).toFixed(1) +
              " MB" +
              (change === kept ? "" : "。有新的變動，稍後會自動備份。")
            : "已開啟，匯入論文後就會開始備份。",
        button.now(),
      ],
      paused: [paused(folder), button.resume()],
      failed: [
        "<strong>上次沒有備份成功。</strong>" + E(problem),
        button.again(),
      ],
    }[mode];
    return [
      text,
      main + button.change() + button.stop(),
      "存在電腦的「" +
        E(folder.name) +
        "」資料夾。網站開著時，有變動就會自動備份。每天一個檔案，保留最近 " +
        keep +
        " 個。需要時按「還原備份」，選日期最新的檔案。",
    ];
  }
  async function draw() {
    const turn = ++drawing;
    let state = {},
      mode = "off";
    if (supported)
      try {
        state = await read();
        if (state.folder)
          mode =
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
    if (!supported) return;
    Catalog.onChange(changed);
    // Another tab may have written a backup in the meantime.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) draw();
    });
    plan(5000).catch(() => {});
  }
  return { choose, resume, run, stop, draw, changed, init, store, gap };
})();
queueMicrotask(AutoBackup.init);
