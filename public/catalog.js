// Keep folder membership independent of the PDF. A note save can never
// overwrite a folder change, and a paper may appear in more than one folder.
const Catalog = (() => {
  const colors = [
    ["#65b99a", T("松綠")],
    ["#739feb", T("晴藍")],
    ["#f2aa61", T("杏橙")],
    ["#a692e6", T("藤紫")],
    ["#e987a1", T("玫瑰")],
    ["#ecc550", T("琥珀")],
    ["#58bfc3", T("湖水綠")],
    ["#8b9eb0", T("霧灰")],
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
  // What the reader keeps about a paper besides the paper itself: how far they
  // are, a line that sums it up, its row in the table and how to cite it. Each
  // has a record next to the content notes, so saving a note never undoes it.
  const states = { todo: T("待讀"), reading: T("閱讀中"), done: T("已讀") };
  const stateOf = (paper) =>
    Object.hasOwn(states, paper.study?.status || "")
      ? paper.study.status
      : paper.lastOpened || paper.pos > 0
        ? "reading"
        : "todo";
  const studyKey = (id) => "study:" + id,
    wishKey = (name) => "wish:" + name,
    isExtra = (key) => typeof key === "string" && /^(?:study|wish):/.test(key),
    // Another value here after every change that belongs in a backup.
    versionKey = studyKey("changes");
  const some = (value, most) =>
    typeof value === "string" ? value.slice(0, most) : "";
  const web = (url) =>
    /^https?:\/\/[^\s"<>]+$/i.test(url ?? "") ? String(url) : "";
  // A backup can come from anywhere, so only known details are taken from it.
  function cleanWork(work) {
    if (!some(work?.title, 2000).trim()) return null;
    const all = (list, most) =>
      Array.isArray(list)
        ? list.filter((x) => typeof x === "string").slice(0, most)
        : [];
    return {
      id: some(work.id, 80),
      s2: some(work.s2, 80),
      doi: some(work.doi, 400),
      arxiv: some(work.arxiv, 80),
      title: some(work.title, 2000),
      authors: all(work.authors, 3000),
      year: Number(work.year) || 0,
      when: Number(work.when) || 0,
      venue: some(work.venue, 1000),
      cites: Number(work.cites) || 0,
      abstract: some(work.abstract, 20000),
      free: web(work.free),
      page: web(work.page),
      refs: all(work.refs, 5000),
      retracted: !!work.retracted,
      volume: some(work.volume, 80),
      issue: some(work.issue, 80),
      pages: some(work.pages, 80),
    };
  }
  // Which published work a PDF is belongs to the paper, so it comes along with a
  // backup and goes when the paper is removed. What is known when a PDF arrives
  // may only be enough to find the work again, without all of its details.
  function identity(work) {
    const all = cleanWork({ ...work, abstract: "", refs: [] });
    if (!all) return {};
    if (work.refs) return { work: all, is: null };
    const { id, s2, doi, arxiv, title, authors } = all;
    return { is: { id, s2, doi, arxiv, title, authors: authors.slice(0, 1) } };
  }
  const workOf = (study) => study?.work || study?.is || null;
  function cleanStudy(study) {
    const next = {},
      cells = Object.entries(study?.cells || {}).filter(
        ([name, text]) => /^\w{1,20}$/.test(name) && typeof text === "string",
      ),
      work = cleanWork(study?.work),
      { is } = study?.is ? identity({ ...study.is, refs: null }) : {};
    if (Object.hasOwn(states, study?.status || "")) next.status = study.status;
    // An empty line by the reader means that they do not want one here.
    if (
      typeof study?.brief?.text === "string" &&
      (study.brief.text.trim() || study.brief.by === "me")
    )
      next.brief = {
        text: study.brief.text.slice(0, 600),
        by: some(study.brief.by, 10),
      };
    if (cells.length)
      next.cells = Object.fromEntries(
        cells.map(([name, text]) => [name, some(text, 20000)]),
      );
    if (work) next.work = work;
    else if (is) next.is = is;
    return next;
  }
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
  // The mark for the backup is part of it, so a tab that closes right after an
  // edit cannot hide that edit from the next backup.
  function run(db, names, mode, work, minor = false) {
    return new Promise((resolve, reject) => {
      const counts = mode === "readwrite" && !minor,
        tx = db.transaction(
          counts ? [...new Set([...names, "descriptions"])] : names,
          mode,
        );
      const store = (key) => tx.objectStore(key);
      const out = {};
      let problem, reason;
      const fail = (message, code) => {
        problem = message;
        reason = code;
        tx.abort();
      };
      tx.oncomplete = () => {
        if (counts) changed();
        resolve(out);
      };
      tx.onabort = () =>
        reject(
          Object.assign(
            new Error(problem || T("無法完成儲存，請檢查瀏覽器空間。")),
            { code: reason },
          ),
        );
      try {
        work(store, out, fail);
        if (counts) store("descriptions").put(crypto.randomUUID(), versionKey);
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
  }
  // Which version of the library is stored.
  async function version(db) {
    const out = await run(db, ["descriptions"], "readonly", (store, out) => {
      store("descriptions").get(versionKey).onsuccess = (e) =>
        (out.version = e.target.result);
    });
    return out.version;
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
    for (const paper of result.summaries) {
      paper.description = texts.get(paper.id) || "";
      paper.study = texts.get(studyKey(paper.id)) || {};
      // Many PDFs only bring a file name. Once a paper is recognised, its real
      // title is known.
      const { work } = paper.study;
      if (work && paper.title === paper.fileName.replace(/\.pdf$/i, ""))
        paper.title = work.title;
    }
    return {
      summaries: result.summaries,
      folders: result.folders,
      unattached: texts.get("unattached"),
      wishes: [...texts]
        .filter(([key]) => isExtra(key) && key.startsWith("wish:"))
        .map(([key, wish]) => ({ ...wish, key }))
        .sort((a, b) => b.added - a.added),
    };
  }
  // Changes some of the details and keeps the others. Null removes one.
  function amend(study = {}, { cells, ...rest }) {
    const next = { ...study, ...rest };
    if (cells) next.cells = { ...study.cells, ...cells };
    for (const part of [next.cells || {}, next])
      for (const name of Object.keys(part))
        if (part[name] == null) delete part[name];
    if (next.cells && !Object.keys(next.cells).length) delete next.cells;
    return next;
  }
  // What is stored about one paper, also when it is not in the list yet.
  async function details(db, id) {
    const out = await run(db, ["descriptions"], "readonly", (store, out) => {
      store("descriptions").get(studyKey(id)).onsuccess = (e) =>
        (out.study = e.target.result);
    });
    return out.study || {};
  }
  // Earlier versions kept in the settings of the browser which work a PDF is.
  // What they knew about papers that are gone is not taken over.
  function adopt(db, works) {
    return run(
      db,
      ["descriptions", "summaries"],
      "readwrite",
      (store) => {
        const entries = store("descriptions");
        for (const [key, work] of Object.entries(works || {})) {
          const id = Number(key),
            known = identity({ ...work, refs: null });
          if (!Number.isSafeInteger(id) || !workOf(known)) continue;
          store("summaries").getKey(id).onsuccess = (e) => {
            if (e.target.result === undefined) return;
            entries.get(studyKey(id)).onsuccess = (e) => {
              const now = e.target.result;
              if (!workOf(now)) entries.put({ ...now, ...known }, studyKey(id));
            };
          };
        }
      },
      true,
    );
  }
  // The change can also be a function of what is stored. When that has nothing
  // to change, nothing is written.
  function study(db, id, change, minor = false) {
    return run(
      db,
      ["descriptions", "summaries"],
      "readwrite",
      (store, out, fail) => {
        store("summaries").getKey(id).onsuccess = (e) => {
          if (!id || e.target.result === undefined)
            return fail(T("這篇論文已經刪除。"));
          const entries = store("descriptions");
          entries.get(studyKey(id)).onsuccess = (e) => {
            const now = e.target.result || {},
              next = typeof change === "function" ? change(now) : change;
            out.study = next ? amend(now, next) : now;
            if (!next) return;
            if (Object.keys(out.study).length)
              entries.put(out.study, studyKey(id));
            else entries.delete(studyKey(id));
          };
        };
      },
      minor,
    );
  }
  // Papers that the reader wants to read, but has no PDF of yet.
  function wish(db, name, work) {
    return run(db, ["descriptions"], "readwrite", (store) => {
      const entries = store("descriptions"),
        kept = cleanWork(work);
      if (kept) entries.put({ work: kept, added: Date.now() }, wishKey(name));
      else entries.delete(wishKey(name));
    });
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
            return fail(T("這篇論文已經刪除。"));
          const entries = store("descriptions");
          entries.get(id).onsuccess = (e) => {
            if (previous !== undefined && (e.target.result || "") !== previous)
              return fail(
                T("其他分頁已修改這則註記。請先複製文字，再重新開啟註記。"),
              );
            if (text) entries.put(text, id);
            else entries.delete(id);
          };
        };
      },
    );
  }
  // The list knows the page and the time a paper was opened last, and which
  // version of the paper is stored.
  async function read(db, id) {
    const { paper, entry } = await run(
      db,
      ["docs", "summaries"],
      "readonly",
      (store, out) => {
        store("docs").get(id).onsuccess = (e) => (out.paper = e.target.result);
        store("summaries").get(id).onsuccess = (e) =>
          (out.entry = e.target.result);
      },
    );
    return paper && upToDate(paper, entry);
  }
  const upToDate = (paper, entry) => ({
    ...paper,
    pos: entry?.pos ?? paper.pos,
    lastOpened: Math.max(entry?.lastOpened || 0, paper.lastOpened || 0),
    rev: entry?.rev,
  });
  // "work" is the published work, when that is known already.
  function add(db, paper, folder = 0, work = null) {
    return run(
      db,
      ["docs", "summaries", ...(folder ? ["folders"] : [])],
      "readwrite",
      (store, out, fail) => {
        if (!paper.id) return fail(T("無法儲存這篇論文。"));
        store("docs").add(paper);
        store("summaries").put(summary(paper));
        const known = work ? amend({}, identity(work)) : {};
        if (workOf(known)) store("descriptions").put(known, studyKey(paper.id));
        if (!folder) return;
        store("folders").get(folder).onsuccess = (e) => {
          const f = e.target.result;
          if (f)
            store("folders").put({ ...f, paperIds: [...f.paperIds, paper.id] });
          else out.unfiled = true;
        };
      },
    );
  }
  // Another tab may have the same paper open. This one can only replace the
  // version that it knows, and must not bring back a paper that was removed.
  async function write(db, paper) {
    const { rev: known, ...record } = paper,
      rev = crypto.randomUUID();
    await run(db, ["docs", "summaries"], "readwrite", (store, out, fail) => {
      const docs = store("docs"),
        summaries = store("summaries");
      docs.getKey(paper.id).onsuccess = (e) => {
        if (e.target.result === undefined)
          return fail(T("這篇論文已經刪除。"), "DELETED");
        summaries.get(paper.id).onsuccess = (e) => {
          const entry = e.target.result;
          if (entry?.rev !== known)
            return fail(T("另一個分頁剛才也改了這篇論文。"), "CHANGED");
          docs.put(record);
          summaries.put({ ...summary(upToDate(record, entry)), rev });
        };
      };
    });
    paper.rev = rev;
  }
  // Where the reader is. That is kept apart from what they write, so that a tab
  // with an older copy of the paper can turn pages without undoing anything.
  function place(db, id, now) {
    return run(
      db,
      ["summaries"],
      "readwrite",
      (store, out, fail) => {
        const summaries = store("summaries");
        summaries.get(id).onsuccess = (e) => {
          if (!e.target.result) return fail(T("這篇論文已經刪除。"), "DELETED");
          summaries.put({ ...e.target.result, ...now });
        };
      },
      true,
    );
  }
  function edit(db, id, name, color) {
    name = name.trim().replace(/\s+/g, " ");
    return run(db, ["folders"], "readwrite", (store, out, fail) => {
      if (!name || name.length > 64)
        return fail(T("請輸入 1 到 64 個字的資料夾名稱。"));
      if (!matchesColor(color)) return fail(T("請選擇顏色。"));
      const folders = store("folders");
      folders.getAll().onsuccess = (e) => {
        const items = e.target.result;
        if (
          items.some(
            (f) => f.id !== id && normalize(f.name) === normalize(name),
          )
        )
          return fail(T("這個名稱已經用過了，請換一個。"));
        const prior = items.find((f) => f.id === id);
        if (id && !prior) return fail(T("找不到這個資料夾，請重新整理。"));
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
            return fail(T("有論文已被移除，請重新整理。"));
          const folders = store("folders");
          folders.getAll().onsuccess = (e) => {
            const rows = e.target.result;
            if ([...dest].some((id) => !rows.some((f) => f.id === id)))
              return fail(T("找不到這個資料夾，請重新整理。"));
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
        if (!id) return fail(T("找不到這篇論文。"));
        store("descriptions").delete(id);
        store("descriptions").delete(studyKey(id));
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
    {
      q = "",
      folder = 0,
      filter = "all",
      sort = "recent",
      status = "all",
    } = {},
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
            p.study?.brief?.text,
            ...Object.values(p.study?.cells || {}),
            ...p.folders.map((f) => f.name),
          ].join(" "),
        );
        return keys.every((s) => line.includes(s));
      })
      .filter((p) =>
        filter === "unfiled"
          ? !p.folders.length
          : filter === "notes"
            ? p.notes > 0 || !!p.description
            : filter === "saved"
              ? p.bookmarks > 0
              : true,
      );
    const counts = { todo: 0, reading: 0, done: 0 };
    for (const p of list) counts[stateOf(p)]++;
    const rows = list.filter((p) => status === "all" || stateOf(p) === status);
    rows.sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title, T.locale, { numeric: true })
        : sort === "added"
          ? b.id - a.id
          : (b.lastOpened || b.id) - (a.lastOpened || a.id) || b.id - a.id,
    );
    return { rows, total: list.length, counts };
  }

  // Searching notes. The home page never loads what readers write, so a search
  // reads it from the papers, one after the other.
  async function readNotes(db) {
    const { papers } = await run(db, ["docs"], "readonly", (store, out) => {
      out.papers = new Map();
      store("docs").openCursor().onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return;
        const entries = noteEntries(cursor.value);
        if (entries.length) out.papers.set(cursor.key, entries);
        cursor.continue();
      };
    });
    return papers;
  }
  function noteEntries(paper) {
    const page = (i) => paper.parts[i]?.[0] || "",
      notes = (paper.notes || []).map((n, k) => ({ ...n, kind: "note", k })),
      // Text with a note is highlighted as well. Once is enough.
      noted = new Set(notes.map((n) => n.i + ":" + normalize(n.quote))),
      marks = (paper.marks || [])
        .map((m, k) => ({ ...m, kind: "mark", k }))
        .filter((m) => !noted.has(m.i + ":" + normalize(m.t)));
    return [...notes, ...marks]
      .filter((n) => typeof n.t === "string")
      .map(({ kind, k, i, t, quote }) => ({
        kind,
        k,
        i,
        page: page(i),
        t,
        quote: some(quote, 5000),
        line: folded(t + "\n" + some(quote, 5000)).line,
      }));
  }
  // The text as a search compares it, and where each letter came from.
  function folded(text) {
    const from = [],
      to = [];
    let line = "";
    for (const m of String(text ?? "").matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
      const plain = m[0].normalize("NFKC").toLowerCase(),
        gap = !plain.trim();
      if (gap && (!line || line.endsWith(" "))) continue;
      const put = gap ? " " : plain;
      line += put;
      for (let n = 0; n < put.length; n++) {
        from.push(m.index);
        to.push(m.index + m[0].length);
      }
    }
    return { line, from, to };
  }
  const words = (q) => [...new Set(normalize(q).split(" "))].filter(Boolean);
  function findNotes(notes, papers, q) {
    const keys = words(q);
    if (!keys.length) return [];
    return papers.flatMap((paper) =>
      (notes.get(paper.id) || [])
        .filter((n) => keys.every((key) => n.line.includes(key)))
        .map((note) => ({ paper, note })),
    );
  }
  // The part of a text around the first hit, cut into plain and found pieces.
  function excerpt(text, q, before = 36, most = 170) {
    text = String(text ?? "");
    const { line, from, to } = folded(text),
      hits = [];
    for (const key of words(q))
      for (let n = line.indexOf(key); n >= 0; n = line.indexOf(key, n + 1))
        hits.push([from[n], to[n + key.length - 1]]);
    hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let start = Math.max(0, (hits[0]?.[0] || 0) - before);
    if (text.length <= most) start = 0;
    // Do not begin or end in the middle of a word or of one character.
    const inside = (n) =>
      n > 0 &&
      n < text.length &&
      (/^[\p{L}\p{N}\p{M}]{2}$/u.test(text.slice(n - 1, n + 1)) ||
        /[\ud800-\udbff]/.test(text[n - 1]));
    const latin = (n) => /[\w\ud800-\udfff]/.test(text[n] || "");
    for (let n = 0; n < 20 && inside(start) && latin(start - 1); n++) start--;
    let end = Math.min(text.length, Math.max(start + most, hits[0]?.[1] || 0));
    for (let n = 0; n < 20 && inside(end) && latin(end); n++) end++;
    const pieces = [];
    let at = start;
    const put = (stop, hit) => {
      if (stop > at) pieces.push({ text: text.slice(at, stop), hit });
      at = Math.max(at, stop);
    };
    for (const [a, b] of hits) {
      if (a >= end) break;
      put(Math.min(a, end), false);
      put(Math.min(b, end), true);
    }
    put(end, false);
    return {
      pieces,
      cut: [start > 0, end < text.length],
      found: !!hits.length,
    };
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
    states,
    stateOf,
    study,
    details,
    identity,
    workOf,
    adopt,
    amend,
    wish,
    isExtra,
    studyKey,
    versionKey,
    version,
    cleanStudy,
    cleanWork,
    readNotes,
    noteEntries,
    findNotes,
    excerpt,
    migrateFolder,
    read,
    upToDate,
    add,
    write,
    place,
    edit,
    assign,
    removePaper,
    removeFolder,
    listing,
    onChange: (listener) => (changed = listener),
  };
})();
