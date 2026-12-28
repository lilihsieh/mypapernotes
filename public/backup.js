// Versioned container: magic + uint32 JSON byte length + metadata + original PDF bytes.
const MarginBackup = (() => {
  const magic = new TextEncoder().encode("MARGIN1\n");
  const prefs = [
    "topic",
    "margin.appearance",
    "margin.ink",
    "margin.panelWidth",
    "margin.sort",
    "margin.speechRate",
    "margin.translationLanguage",
    "margin.geminiAuto",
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
    // Opening a paper is only noted in the list, not in the paper itself.
    const opened = new Map(summaries.map((s) => [s.id, s.lastOpened || 0]));
    for (const paper of docs) {
      paper.file = await ownFile(paper);
      paper.lastOpened = Math.max(
        paper.lastOpened || 0,
        opened.get(paper.id) || 0,
      );
    }
    return { docs, folders, ...sorted(keys.map((k, i) => [k, values[i]])) };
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
  function encode(data, settings = {}) {
    const pdfs = [],
      docs = data.docs.map(({ file, ...record }) => {
        if (!(file instanceof Blob) || !file.size)
          return { ...record, file: null };
        pdfs.push(file);
        return {
          ...record,
          file: {
            name: file.name || record.title + ".pdf",
            type: "application/pdf",
            size: file.size,
            lastModified: file.lastModified || 0,
          },
        };
      });
    const bytes = new TextEncoder().encode(
      JSON.stringify({
        version: 1,
        docs,
        folders: data.folders,
        descriptions: data.descriptions,
        extras: data.extras || [],
        settings: allowedPreferences(settings),
        created: new Date().toISOString(),
      }),
    );
    require(bytes.length <= 0xffffffff);
    const header = new Uint8Array(12);
    header.set(magic);
    new DataView(header.buffer).setUint32(8, bytes.length);
    return new Blob([header, bytes, ...pdfs], {
      type: "application/octet-stream",
    });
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
  // The papers' details come first, then all PDFs from "start" onwards.
  async function details(file) {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    require(header.length === 12 && magic.every((b, i) => header[i] === b));
    const n = new DataView(header.buffer).getUint32(8);
    require(n > 0 && n <= file.size - 12);
    const data = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        await file.slice(12, 12 + n).arrayBuffer(),
      ),
    );
    require(
      data.version === 1 &&
        Array.isArray(data.docs) &&
        Array.isArray(data.folders) &&
        Array.isArray(data.descriptions),
    );
    return { data, start: 12 + n };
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
  async function decode(file, progress = () => {}) {
    const { data, start } = await details(file);
    let offset = start;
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
      const meta = record.file;
      if (meta === null) continue;
      require(
        meta &&
          Number.isSafeInteger(meta.size) &&
          meta.size > 0 &&
          meta.size <= file.size - offset &&
          typeof meta.name === "string",
      );
      record.file = new File(
        [file.slice(offset, offset + meta.size, "application/pdf")],
        meta.name,
        {
          type: "application/pdf",
          lastModified: Number(meta.lastModified) || 0,
        },
      );
      record.file = await ownFile(record);
      // A PDF signature can occur within the first 1024 bytes.
      const first = await record.file
        .slice(0, 1024)
        .arrayBuffer()
        .catch(() => null);
      if (!first || !new TextDecoder().decode(first).includes("%PDF-"))
        throw Error(T("「{0}」的 PDF 檔案讀不到或不完整。", record.title));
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
    return data;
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
  async function merge(db, data) {
    const loaded = [];
    for (const paper of data.docs) loaded.push(await load(paper));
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
        newIds = new Map();
      let next = Date.now(),
        copies = 0;
      for (const record of loaded) {
        let id = record.id;
        if (taken.has(id) || id < 0) {
          copies++;
          while (taken.has(next) || data.docs.some((p) => p.id === next))
            next++;
          id = next++;
        }
        taken.add(id);
        newIds.set(record.id, id);
        const paper = { ...record, id };
        docs.add(paper);
        summaries.add(Catalog.summary(paper));
      }
      const names = new Set(existing.map((f) => Catalog.normalize(f.name)));
      for (const folder of data.folders) {
        let name = folder.name,
          n = 1;
        while (names.has(Catalog.normalize(name))) {
          const suffix = " (" + ++n + ")";
          name = folder.name.slice(0, 64 - suffix.length) + suffix;
        }
        names.add(Catalog.normalize(name));
        folders.add({
          name,
          color: folder.color,
          paperIds: [...new Set(folder.paperIds.map((id) => newIds.get(id)))],
        });
      }
      for (const [key, value] of data.descriptions) {
        if (key === "unattached")
          descriptions.put(
            [unattached, value].filter(Boolean).join("\n\n"),
            key,
          );
        else descriptions.add(value, newIds.get(key));
      }
      for (const [key, value] of data.extras || []) {
        if (!key.startsWith("study:")) descriptions.put(value, key);
        else {
          const id = newIds.get(Number(key.slice(6)));
          descriptions.put(value, Catalog.studyKey(id));
        }
      }
      await finished;
      return { empty, copies, count: data.docs.length };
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
    download,
    decode,
    merge,
    load,
    repair,
  };
})();
