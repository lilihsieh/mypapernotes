// Keep folder membership independent of the PDF. A note save can never
// overwrite a folder change, and a paper may appear in more than one folder.
const Catalog = (() => {
  const colors = [
    ["#65b99a", "松綠"],
    ["#739feb", "晴藍"],
    ["#f2aa61", "杏橙"],
    ["#a692e6", "藤紫"],
    ["#e987a1", "玫瑰"],
    ["#ecc550", "琥珀"],
    ["#58bfc3", "湖水綠"],
    ["#8b9eb0", "霧灰"],
  ];
  // Only used during the one-time upgrade from version 2. A renamed,
  // recolored or populated folder is now the reader's own collection.
  const originalNames = [
    "Doomscrolling",
    "Circular Scrolling",
    "Blink Interaction",
    "UX Research",
  ];
  const normalize = (value) =>
    String(value || "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  const matchesColor = (s) => /^#[\da-f]{6}$/i.test(s);
  function summary(paper, recent = false) {
    return {
      id: paper.id,
      title: paper.title,
      author: paper.author || "",
      fileName: paper.file?.name || "",
      pos: paper.pos || 0,
      pages: paper.parts.length,
      marks: paper.marks?.length || 0,
      notes: paper.notes?.length || 0,
      bookmarks: paper.saved?.length || 0,
      card: !!paper.insights?.complete,
      lastOpened: paper.lastOpened || (recent ? Date.now() : 0),
    };
  }
  function migrateFolder(folder) {
    const index = folder.id - 1;
    const paperIds = folder.paperIds.filter((id) => id !== 0);
    if (
      !paperIds.length &&
      originalNames[index] === folder.name &&
      colors[index]?.[0] === folder.color
    )
      return null;
    return paperIds.length === folder.paperIds.length
      ? folder
      : { ...folder, paperIds };
  }
  // The website was called Margin at first. The names under which the browser
  // stores papers, notes and settings must stay as they are: with another name
  // here, everything that readers have saved would seem to be gone.
  function open(current, blocked) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("margin-reader", 3);
      req.onblocked = blocked;
      req.onupgradeneeded = ({ oldVersion }) => {
        const db = req.result,
          tx = req.transaction;
        const descriptions = db.createObjectStore("descriptions");
        if (!oldVersion) db.createObjectStore("docs", { keyPath: "id" });
        if (oldVersion < 2) {
          db.createObjectStore("summaries", { keyPath: "id" });
          db.createObjectStore("folders", {
            keyPath: "id",
            autoIncrement: true,
          });
        }
        if (!oldVersion) return;
        const docs = tx.objectStore("docs"),
          summaries = tx.objectStore("summaries");
        // Zero was reserved for the bundled guide. Imported files always
        // have positive ids, even if a reader imported the same article.
        docs.get(0).onsuccess = (e) => {
          const guide = e.target.result;
          const personal = (guide?.notes || [])
            .map((note) => note.t)
            .filter(Boolean);
          if (personal.length)
            descriptions.put(personal.join("\n\n"), "unattached");
          docs.delete(0);
          summaries.delete(0);
        };
        if (oldVersion === 1) {
          docs.openCursor().onsuccess = (e) => {
            const cursor = e.target.result;
            if (!cursor) return;
            if (cursor.key !== 0)
              summaries.put(summary(cursor.value, current === cursor.key));
            cursor.continue();
          };
        } else {
          const folders = tx.objectStore("folders");
          folders.getAll().onsuccess = (e) => {
            for (const folder of e.target.result) {
              const next = migrateFolder(folder);
              if (!next) folders.delete(folder.id);
              else if (next !== folder) folders.put(next);
            }
          };
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  // Safari stops being able to read a file from its database once that record
  // is saved again, and the next save then fails. Given a part of a file, it
  // stores the whole file. A copy in memory has neither problem, so every paper
  // gets one before it is saved.
  async function copyFile(file) {
    return new File([await file.arrayBuffer()], file.name, {
      type: file.type,
      lastModified: file.lastModified,
    });
  }
  // The automatic backup listens for changes that belong in a backup. Turning
  // a page is not one of them, because every backup contains all the PDFs.
  let changed = () => {};
  // Only announce a successful edit after IndexedDB commits the whole change.
  function run(db, names, mode, work, minor = false) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, mode);
      const store = (key) => tx.objectStore(key);
      const out = {};
      let problem;
      const fail = (message) => {
        problem = message;
        tx.abort();
      };
      tx.oncomplete = () => {
        if (mode === "readwrite" && !minor) changed();
        resolve(out);
      };
      tx.onabort = () =>
        reject(new Error(problem || "無法完成儲存，請檢查瀏覽器空間。"));
      try {
        work(store, out, fail);
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
  }
  async function browse(db) {
    const result = await run(
      db,
      ["summaries", "folders", "descriptions"],
      "readonly",
      (store, out) => {
        for (const name of ["summaries", "folders"])
          store(name).getAll().onsuccess = (e) => (out[name] = e.target.result);
        const descriptions = store("descriptions");
        descriptions.getAllKeys().onsuccess = (e) =>
          (out.keys = e.target.result);
        descriptions.getAll().onsuccess = (e) => (out.values = e.target.result);
      },
    );
    const texts = new Map(result.keys.map((key, i) => [key, result.values[i]]));
    for (const paper of result.summaries)
      paper.description = texts.get(paper.id) || "";
    return {
      summaries: result.summaries,
      folders: result.folders,
      unattached: texts.get("unattached"),
    };
  }
  // Independently keyed text stays private and survives page saves, AI
  // work and reclassification. Saving from an outdated tab cannot revive a PDF.
  function describe(db, id, value, previous) {
    const text = value.trim();
    return run(
      db,
      ["descriptions", "summaries"],
      "readwrite",
      (store, out, fail) => {
        store("summaries").getKey(id).onsuccess = (e) => {
          if (!id || e.target.result === undefined)
            return fail("這篇論文已經刪除。");
          const entries = store("descriptions");
          entries.get(id).onsuccess = (e) => {
            if (previous !== undefined && (e.target.result || "") !== previous)
              return fail(
                "其他分頁已修改這則註記。請先複製文字，再重新開啟註記。",
              );
            if (text) entries.put(text, id);
            else entries.delete(id);
          };
        };
      },
    );
  }
  function write(
    db,
    paper,
    { insert = false, folder = 0, opened = false, turned = false } = {},
  ) {
    const keys = ["docs", "summaries"];
    if (folder) keys.push("folders");
    const index = summary(paper);
    const work = (store, out, fail) => {
      if (!paper.id) return fail("無法儲存這篇論文。");
      const docs = store("docs");
      if (insert) {
        docs.add(paper);
        store("summaries").put(index);
        if (folder)
          store("folders").get(folder).onsuccess = (e) => {
            const f = e.target.result;
            if (f)
              store("folders").put({
                ...f,
                paperIds: [...f.paperIds, paper.id],
              });
            else out.unfiled = true;
          };
        return;
      }
      // Check before putting. An edit in a tab with an old copy must not
      // resurrect a paper that has already been removed in another tab.
      docs.getKey(paper.id).onsuccess = (e) => {
        if (e.target.result === undefined) fail("這篇論文已經刪除。");
      };
      if (!opened) docs.put(paper);
      store("summaries").put(index);
    };
    return run(db, keys, "readwrite", work, opened || turned);
  }
  function edit(db, id, name, color) {
    name = name.trim().replace(/\s+/g, " ");
    return run(db, ["folders"], "readwrite", (store, out, fail) => {
      if (!name || name.length > 64)
        return fail("請輸入 1 到 64 個字的資料夾名稱。");
      if (!matchesColor(color)) return fail("請選擇顏色。");
      const folders = store("folders");
      folders.getAll().onsuccess = (e) => {
        const items = e.target.result;
        if (
          items.some(
            (f) => f.id !== id && normalize(f.name) === normalize(name),
          )
        )
          return fail("這個名稱已經用過了，請換一個。");
        const prior = items.find((f) => f.id === id);
        if (id && !prior) return fail("找不到這個資料夾，請重新整理。");
        const data = { ...(prior || { paperIds: [] }), name, color };
        folders.put(data).onsuccess = (event) =>
          (out.folder = { ...data, id: event.target.result });
      };
    });
  }
  function removeFolder(db, id) {
    return run(db, ["folders"], "readwrite", (store) => {
      store("folders").delete(id);
    });
  }
  function assign(db, paperIds, targetIds, mode = "replace") {
    const picked = new Set(paperIds),
      dest = new Set(targetIds);
    return run(
      db,
      ["folders", "summaries"],
      "readwrite",
      (store, out, fail) => {
        store("summaries").getAllKeys().onsuccess = (e) => {
          const existing = new Set(e.target.result);
          if ([...picked].some((id) => !existing.has(id)))
            return fail("有論文已被移除，請重新整理。");
          const folders = store("folders");
          folders.getAll().onsuccess = (e) => {
            const rows = e.target.result;
            if ([...dest].some((id) => !rows.some((f) => f.id === id)))
              return fail("找不到這個資料夾，請重新整理。");
            for (const f of rows) {
              const belongs = dest.has(f.id);
              if (!belongs && mode !== "replace") continue;
              const next =
                belongs && mode !== "remove"
                  ? [...new Set([...f.paperIds, ...picked])]
                  : f.paperIds.filter((i) => !picked.has(i));
              if (next.length !== f.paperIds.length)
                folders.put({ ...f, paperIds: next });
            }
          };
        };
      },
    );
  }
  function removePaper(db, id) {
    return run(
      db,
      ["folders", "summaries", "docs", "descriptions"],
      "readwrite",
      (store, out, fail) => {
        if (!id) return fail("找不到這篇論文。");
        store("descriptions").delete(id);
        store("docs").delete(id);
        store("summaries").delete(id);
        const folders = store("folders");
        folders.getAll().onsuccess = (e) => {
          for (const f of e.target.result)
            if (f.paperIds.includes(id))
              folders.put({
                ...f,
                paperIds: f.paperIds.filter((i) => i !== id),
              });
        };
      },
    );
  }
  function listing(
    summaries,
    folders,
    { q = "", folder = 0, filter = "all", sort = "recent" } = {},
  ) {
    const keys = normalize(q).split(" ");
    const references = new Map();
    for (const f of folders)
      for (const i of f.paperIds) {
        if (!references.has(i)) references.set(i, []);
        references.get(i).push(f);
      }
    const list = summaries
      .map((p) => ({ ...p, folders: references.get(p.id) || [] }))
      .filter((p) => {
        if (folder && !p.folders.some((f) => f.id === folder)) return false;
        if (!keys[0]) return true;
        const line = normalize(
          [
            p.title,
            p.author,
            p.fileName,
            p.description,
            ...p.folders.map((f) => f.name),
          ].join(" "),
        );
        return keys.every((s) => line.includes(s));
      });
    const rows = list.filter((p) =>
      filter === "unfiled"
        ? !p.folders.length
        : filter === "notes"
          ? p.notes > 0 || !!p.description
          : filter === "saved"
            ? p.bookmarks > 0
            : true,
    );
    rows.sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title, "zh-Hant", { numeric: true })
        : sort === "added"
          ? b.id - a.id
          : (b.lastOpened || b.id) - (a.lastOpened || a.id) || b.id - a.id,
    );
    return { rows, total: list.length };
  }
  return {
    colors,
    normalize,
    matchesColor,
    summary,
    copyFile,
    open,
    browse,
    describe,
    migrateFolder,
    write,
    edit,
    assign,
    removePaper,
    removeFolder,
    listing,
    onChange: (listener) => (changed = listener),
  };
})();
