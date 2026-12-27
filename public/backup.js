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
        no(tx.error || Error("還原已取消，原有的論文和筆記保持不變。"));
      tx.onerror = () => {};
    });
  const validId = (id) => Number.isSafeInteger(id) && id > 0;
  const require = (condition) => {
    if (!condition)
      throw Error("備份檔案格式不正確或版本不相容。原有資料沒有變更。");
  };
  async function snapshot(db) {
    const tx = db.transaction(["docs", "folders", "descriptions"], "readonly"),
      finished = done(tx);
    const [docs, folders, keys, values] = await Promise.all([
      req(tx.objectStore("docs").getAll()),
      req(tx.objectStore("folders").getAll()),
      req(tx.objectStore("descriptions").getAllKeys()),
      req(tx.objectStore("descriptions").getAll()),
    ]);
    await finished;
    return { docs, folders, descriptions: keys.map((k, i) => [k, values[i]]) };
  }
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
  async function decode(file, progress = () => {}) {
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
    let offset = 12 + n;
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
      const pdf = file.slice(offset, offset + meta.size, "application/pdf");
      // A PDF signature can occur within the first 1024 bytes.
      require(
        new TextDecoder()
          .decode(await pdf.slice(0, 1024).arrayBuffer())
          .includes("%PDF-"),
      );
      record.file = new File([pdf], meta.name, {
        type: "application/pdf",
        lastModified: Number(meta.lastModified) || 0,
      });
      offset += meta.size;
      progress(offset / file.size);
    }
    require(offset === file.size);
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
  async function merge(db, data) {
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
      for (const record of data.docs) {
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
  return { prefs, snapshot, encode, decode, merge };
})();
