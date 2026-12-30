// Versioned container: magic + uint32 JSON byte length + metadata + original PDF bytes.
const MarginBackup = (() => {
  const magic = new TextEncoder().encode("MARGIN1\n");
  // Browsers cannot read more text than this at once. It is about 1,000 papers.
  const most = 400;
  // Whether papers go to Gemini by themselves is decided on each device, so that
  // choice never travels with a backup.
  const prefs = [
    "topic",
    "margin.appearance",
    "margin.ink",
    "margin.panelWidth",
    "margin.sort",
    "margin.speechRate",
    "margin.translationLanguage",
    "margin.language",
  ];
  const req = (r) =>
    new Promise((ok, no) => {
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  const done = (tx) =>
    new Promise((ok, no) => {
      tx.oncomplete = ok;
      tx.onabort = () =>
        no(tx.error || Error(T("還原已取消，原有的論文和筆記保持不變。")));
      tx.onerror = () => {};
    });
  const validId = (id) => Number.isSafeInteger(id) && id > 0;
  const require = (condition) => {
    if (!condition)
      throw Error(T("備份檔案格式不正確或版本不相容。原有資料沒有變更。"));
  };
  const unreadable = (title) =>
    Error(T("「{0}」的 PDF 檔案讀不到或不完整。", title));
  // Two files with the same checksum have the same content.
  async function checksum(part) {
    const sum = await crypto.subtle.digest("SHA-256", await part.arrayBuffer());
    return [...new Uint8Array(sum)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  async function snapshot(db) {
    const tx = db.transaction(
        ["docs", "summaries", "folders", "descriptions"],
        "readonly",
      ),
      finished = done(tx);
    const [docs, summaries, folders, keys, values] = await Promise.all([
      req(tx.objectStore("docs").getAll()),
      req(tx.objectStore("summaries").getAll()),
      req(tx.objectStore("folders").getAll()),
      req(tx.objectStore("descriptions").getAllKeys()),
      req(tx.objectStore("descriptions").getAll()),
    ]);
    await finished;
    // The reading position is only noted in the list, not in the paper itself.
    const entries = new Map(summaries.map((s) => [s.id, s]));
    for (const paper of docs) {
      paper.file = await ownFile(paper);
      const { pos, lastOpened } = Catalog.upToDate(
        paper,
        entries.get(paper.id),
      );
      Object.assign(paper, { pos, lastOpened });
    }
    const pairs = keys.map((k, i) => [k, values[i]]);
    return {
      docs,
      folders,
      ...sorted(pairs.filter(([key]) => key !== Catalog.versionKey)),
      version: pairs.find(([key]) => key === Catalog.versionKey)?.[1],
    };
  }
  // Reading status, tables and the reading list have their own place in the
  // file. Versions of the website that do not know them can still restore it.
  const sorted = (pairs) => ({
    descriptions: pairs.filter(([key]) => !Catalog.isExtra(key)),
    extras: pairs.filter(([key]) => Catalog.isExtra(key)),
  });
  function allowedPreferences(settings) {
    return Object.fromEntries(
      prefs
        .filter((key) => typeof settings?.[key] === "string")
        .map((key) => [key, settings[key]]),
    );
  }
  async function encode(data, settings = {}) {
    const pdfs = [],
      docs = [];
    for (const { file, ...record } of data.docs) {
      const paper = { ...record, file: null };
      docs.push(paper);
      if (!(file instanceof Blob) || !file.size) continue;
      pdfs.push(file);
      paper.file = {
        name: file.name || record.title + ".pdf",
        type: "application/pdf",
        size: file.size,
        lastModified: file.lastModified || 0,
        sum: await checksum(file).catch(() => {
          throw unreadable(record.title);
        }),
      };
    }
    return container(
      {
        version: 1,
        id: crypto.randomUUID(),
        docs,
        folders: data.folders,
        descriptions: data.descriptions,
        extras: data.extras || [],
        settings: allowedPreferences(settings),
        created: new Date().toISOString(),
      },
      pdfs,
    );
  }
  function container(details, pdfs) {
    const bytes = new TextEncoder().encode(JSON.stringify(details));
    require(bytes.length <= 0xffffffff);
    const header = new Uint8Array(12);
    header.set(magic);
    new DataView(header.buffer).setUint32(8, bytes.length);
    return new Blob([header, bytes, ...pdfs], {
      type: "application/octet-stream",
    });
  }
  // Every PDF has to be in the file exactly as it was when the backup was made.
  async function verify(file) {
    const { docs, report } = await decode(file),
      lost = report.alone ? docs.map((p) => p.title) : report.damaged;
    if (lost.length) throw unreadable(lost[0]);
    return report;
  }
  // For a place that keeps every PDF only once: the papers' details as a file of
  // their own, and the PDFs by their checksum.
  async function apart(file) {
    const { data, start } = await details(file),
      pdfs = new Map();
    let at = start;
    for (const { title, file: meta } of data.docs)
      if (meta)
        pdfs.set(meta.sum, { title, file: file.slice(at, (at += meta.size)) });
    return { head: file.slice(0, start), pdfs, count: data.docs.length };
  }
  // The other way round. "find" gets a PDF by its checksum. A paper whose PDF is
  // gone keeps its text and notes, and its title is in "missing".
  async function together(head, find) {
    const { data } = await details(head),
      papers = data.docs.filter((paper) => paper.file),
      pdfs = [],
      missing = [];
    for (const [n, paper] of papers.entries()) {
      const file = await find(paper.file.sum, n, papers.length);
      if (file?.size === paper.file.size) pdfs.push(file);
      else {
        paper.file = null;
        missing.push(paper.title);
      }
    }
    return { file: container(data, pdfs), missing };
  }
  // The PDFs that are already here, by their checksum.
  async function pdfsOf(db) {
    const found = new Map();
    for (const { file } of (await snapshot(db)).docs)
      if (file instanceof Blob && file.size)
        found.set(await checksum(file).catch(() => ""), file);
    return found;
  }
  // A backup that cannot be restored would be worse than none, so it is read
  // back the way a restore does before anyone relies on it.
  async function create(data) {
    try {
      const blob = await encode(
        data,
        Object.fromEntries(prefs.map((key) => [key, readPreference(key)])),
      );
      return { blob, report: await verify(blob) };
    } catch (e) {
      throw Object.assign(Error(T.known(e.message) ? e.message : ""), {
        name: "BadBackup",
      });
    }
  }
  function download(blob, name) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    // Safari may first ask whether this website can download files, and that
    // question can stay open for a while.
    setTimeout(() => URL.revokeObjectURL(link.href), 3600000);
  }
  // The papers' details come first, then all PDFs. This is where the PDFs start,
  // or zero when the file is not a backup.
  async function startOf(file) {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (header.length < 12 || magic.some((b, i) => header[i] !== b)) return 0;
    const n = new DataView(header.buffer).getUint32(8);
    return n > 0 && n <= file.size - 12 ? 12 + n : 0;
  }
  // The details have an id of their own and the checksum of every PDF, so their
  // own checksum tells this backup from any other file.
  async function mark(file) {
    const start = await startOf(file);
    return start ? checksum(file.slice(0, start)) : "";
  }
  async function details(file) {
    const start = await startOf(file);
    require(start);
    if (start > most * 1048576)
      throw Error(T("這份備份的文字資料超過 {0} MB，瀏覽器無法處理。", most));
    const bytes = await file.slice(12, start).arrayBuffer();
    let data;
    try {
      data = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
    } catch {
      require(false);
    }
    require(
      data.version === 1 &&
        Array.isArray(data.docs) &&
        Array.isArray(data.folders) &&
        Array.isArray(data.descriptions),
    );
    return { data, start };
  }
  // Earlier versions restored papers in Safari with the whole backup file in
  // place of the PDF. The PDF is still inside, so it can be taken out again.
  async function ownFile(paper) {
    let { file } = paper;
    try {
      while (file instanceof Blob) {
        const head = await file.slice(0, magic.length).arrayBuffer();
        if (new TextDecoder().decode(head) !== "MARGIN1\n") break;
        const { data, start } = await details(file),
          text = (record) => record.parts.map((p) => p[1]).join("\n");
        let end = start;
        const all = data.docs
            .filter((p) => p.file)
            .map((p) => ({ ...p, start: end, end: (end += p.file.size) })),
          // A second copy of a paper has an id that is not in the backup.
          alike = all.filter(
            (p) =>
              p.file.name === file.name &&
              p.parts.length === paper.parts.length,
          ),
          own =
            all.find((p) => p.id === paper.id) ||
            (alike.length === 1
              ? alike[0]
              : alike.find((p) => text(p).trim() && text(p) === text(paper)));
        if (!own) break;
        file = new File([file.slice(own.start, own.end)], own.file.name, {
          type: "application/pdf",
          lastModified: Number(own.file.lastModified) || 0,
        });
      }
    } catch {
      // Unreadable now. Whoever needs the PDF reports that.
    }
    return file;
  }
  // The paper as it can be edited and saved.
  async function load(paper) {
    if (!(paper.file instanceof Blob)) return paper;
    return { ...paper, file: await Catalog.copyFile(await ownFile(paper)) };
  }
  // Puts the right PDFs back into the database and returns how many there were.
  async function repair(db) {
    const docs = (mode) => db.transaction("docs", mode).objectStore("docs");
    let count = 0;
    for (const id of await req(docs("readonly").getAllKeys())) {
      const paper = await req(docs("readonly").get(id));
      if (!paper || (await ownFile(paper)) === paper.file) continue;
      const { file } = await load(paper),
        store = docs("readwrite"),
        finished = done(store.transaction);
      store.get(id).onsuccess = (e) => {
        if (e.target.result) store.put({ ...e.target.result, file });
      };
      await finished;
      count++;
    }
    return count;
  }
  // The report tells what is wrong with a backup that can still be restored:
  // "old" when it has no checksums, the titles of papers with a damaged PDF, the
  // papers whose PDF ends in a way that makes it worth opening it once, and how
  // many details did not fit their paper.
  async function decode(file, progress = () => {}) {
    const { data, start } = await details(file),
      report = { old: false, damaged: [], doubtful: [], repaired: 0 };
    let offset = start;
    // In Google Drive the notes are a file of their own. Somebody may have taken
    // just that one, and it still has everything but the PDFs.
    if (start === file.size && data.docs.some((paper) => paper?.file)) {
      report.alone = true;
      for (const paper of data.docs) if (paper) paper.file = null;
    }
    const ids = new Set(),
      folderIds = new Set();
    for (const record of data.docs) {
      require(
        record &&
          Number.isSafeInteger(record.id) &&
          record.id !== 0 &&
          !ids.has(record.id) &&
          typeof record.title === "string" &&
          Array.isArray(record.parts) &&
          record.parts.length > 0 &&
          record.parts.every(
            (p) =>
              Array.isArray(p) &&
              p.length >= 2 &&
              typeof p[0] === "string" &&
              typeof p[1] === "string" &&
              (p[2] == null || typeof p[2] === "string"),
          ) &&
          Array.isArray(record.notes) &&
          Array.isArray(record.marks) &&
          Array.isArray(record.saved),
      );
      ids.add(record.id);
      report.repaired += Records.clean(record);
      const meta = record.file;
      if (meta === null) continue;
      require(
        meta &&
          Number.isSafeInteger(meta.size) &&
          meta.size > 0 &&
          meta.size <= file.size - offset &&
          typeof meta.name === "string",
      );
      const part = file.slice(offset, offset + meta.size, "application/pdf"),
        fail = () => {
          throw unreadable(record.title);
        };
      let intact = true;
      if (typeof meta.sum !== "string") report.old = true;
      else intact = (await checksum(part).catch(fail)) === meta.sum;
      record.file = new File([part], meta.name, {
        type: "application/pdf",
        lastModified: Number(meta.lastModified) || 0,
      });
      record.file = await ownFile(record);
      // A PDF signature can occur within the first 1024 bytes, and the mark for
      // its end within the last ones.
      const has = async (piece, text) =>
        new TextDecoder("latin1")
          .decode(await piece.arrayBuffer().catch(fail))
          .includes(text);
      if (!(await has(record.file.slice(0, 1024), "%PDF-"))) {
        record.file = null;
        intact = false;
      } else if (!(await has(record.file.slice(-2048), "%%EOF")))
        report.doubtful.push(record);
      if (!intact) report.damaged.push(record.title);
      offset += meta.size;
      progress(offset / file.size);
    }
    require(offset === file.size);
    // A tab with an older version puts everything in one list.
    const pairs = sorted(data.descriptions.filter(Array.isArray));
    data.extras = cleanExtras(
      [...pairs.extras, ...(Array.isArray(data.extras) ? data.extras : [])],
      ids,
    );
    data.descriptions = data.descriptions.filter(
      (pair) => !pairs.extras.includes(pair),
    );
    for (const f of data.folders) {
      require(
        f &&
          validId(f.id) &&
          !folderIds.has(f.id) &&
          typeof f.name === "string" &&
          f.name.trim().length > 0 &&
          f.name.length <= 64 &&
          Catalog.matchesColor(f.color) &&
          Array.isArray(f.paperIds) &&
          f.paperIds.every((id) => ids.has(id)),
      );
      folderIds.add(f.id);
    }
    require(
      data.descriptions.every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          (ids.has(pair[0]) || pair[0] === "unattached") &&
          typeof pair[1] === "string",
      ),
    );
    require(
      new Set(data.descriptions.map((p) => p[0])).size ===
        data.descriptions.length,
    );
    data.settings = allowedPreferences(data.settings);
    return { ...data, report };
  }
  // These details are extras: a damaged one is left out, and the papers and
  // notes are restored all the same.
  function cleanExtras(pairs, ids) {
    const kept = new Map();
    for (const pair of pairs) {
      if (!Array.isArray(pair) || !Catalog.isExtra(pair[0])) continue;
      const [key, value] = pair,
        id = Number(key.match(/^study:(-?\d+)$/)?.[1]);
      if (key.startsWith("wish:")) {
        const work = Catalog.cleanWork(value?.work);
        if (work && key.length < 500)
          kept.set(key, { work, added: Number(value.added) || 0 });
      } else if (ids.has(id)) {
        const study = Catalog.cleanStudy(value);
        if (Object.keys(study).length) kept.set(key, study);
      }
    }
    return [...kept];
  }
  // Which papers of a backup are already here with everything that is in the
  // backup ("same"), and which have been changed in different ways ("other").
  async function compare(db, { docs, descriptions, extras = [] }) {
    const { summaries } = await Catalog.browse(db),
      here = new Map(summaries.map((entry) => [entry.id, entry])),
      there = new Map([...descriptions, ...extras]),
      same = new Set(),
      other = new Set();
    // Only the lines and cells that the reader has filled in.
    const texts = ({ brief, cells } = {}) => ({
      ...cells,
      ...(brief?.by === "me" && { "own line": brief.text }),
    });
    for (const paper of docs) {
      const entry = here.get(paper.id),
        stored = entry && (await Catalog.read(db, paper.id));
      if (!stored) continue;
      Records.clean(stored);
      const own = texts(entry.study),
        study = texts(there.get(Catalog.studyKey(paper.id))),
        all =
          Versions.covers(stored, paper) &&
          entry.description.includes(there.get(paper.id) || "") &&
          Object.entries(study).every(([key, text]) => own[key] === text) &&
          (!paper.file || (await alike(stored.file, paper.file)));
      (all ? same : other).add(paper.id);
    }
    return { same, other };
  }
  const alike = async (a, b) =>
    a?.size === b.size &&
    (await Promise.all([a, b].map(checksum)).then(
      ([one, two]) => one === two,
      () => false,
    ));
  // The papers in "leave" are here already and are not stored again.
  async function merge(db, data, leave = new Set()) {
    const loaded = [];
    for (const paper of data.docs)
      if (!leave.has(paper.id)) loaded.push(await load(paper));
    // All writes commit together. Existing papers, annotations and folders are never overwritten.
    const tx = db.transaction(
        ["docs", "summaries", "folders", "descriptions"],
        "readwrite",
      ),
      finished = done(tx);
    const docs = tx.objectStore("docs"),
      summaries = tx.objectStore("summaries"),
      folders = tx.objectStore("folders"),
      descriptions = tx.objectStore("descriptions");
    try {
      const [keys, existing, unattached] = await Promise.all([
        req(docs.getAllKeys()),
        req(folders.getAll()),
        req(descriptions.get("unattached")),
      ]);
      const empty = !keys.length && !existing.length,
        taken = new Set(keys),
        newIds = new Map([...leave].map((id) => [id, id])),
        added = new Set();
      let next = Date.now();
      for (const record of loaded) {
        let id = record.id;
        if (taken.has(id) || id < 0) {
          while (taken.has(next) || data.docs.some((p) => p.id === next))
            next++;
          id = next++;
        }
        taken.add(id);
        added.add(id);
        newIds.set(record.id, id);
        const paper = { ...record, id };
        docs.add(paper);
        summaries.add(Catalog.summary(paper));
      }
      const names = new Set();
      for (const folder of data.folders) {
        const ids = [...new Set(folder.paperIds.map((id) => newIds.get(id)))],
          known = existing.find(
            (f) => Catalog.normalize(f.name) === Catalog.normalize(folder.name),
          );
        // A folder with this name is already here. It gets the papers that have
        // just been added. What the reader has taken out of it stays out.
        if (known) {
          const more = ids.filter(
            (id) => added.has(id) && !known.paperIds.includes(id),
          );
          known.paperIds = [...known.paperIds, ...more];
          if (more.length) folders.put(known);
          continue;
        }
        let name = folder.name,
          n = 1;
        while (names.has(Catalog.normalize(name))) {
          const suffix = " (" + ++n + ")";
          name = folder.name.slice(0, 64 - suffix.length) + suffix;
        }
        names.add(Catalog.normalize(name));
        folders.add({ name, color: folder.color, paperIds: ids });
      }
      for (const [key, value] of data.descriptions) {
        if (key !== "unattached") {
          if (!leave.has(key)) descriptions.add(value, newIds.get(key));
        } else if (!unattached?.includes(value))
          descriptions.put(
            [unattached, value].filter(Boolean).join("\n\n"),
            key,
          );
      }
      for (const [key, value] of data.extras || []) {
        const id = Number(key.match(/^study:(.+)$/)?.[1]);
        if (!id) descriptions.put(value, key);
        else if (!leave.has(id))
          descriptions.put(value, Catalog.studyKey(newIds.get(id)));
      }
      descriptions.put(crypto.randomUUID(), Catalog.versionKey);
      await finished;
      return { empty, count: added.size };
    } catch (e) {
      try {
        tx.abort();
      } catch {}
      await finished.catch(() => {});
      throw e;
    }
  }
  return {
    prefs,
    snapshot,
    encode,
    create,
    verify,
    mark,
    apart,
    together,
    pdfsOf,
    download,
    decode,
    compare,
    merge,
    load,
    repair,
  };
})();
