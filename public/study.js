// Tools for working with many papers at once: what each one is about, how far
// the reader is, a search in all notes, the references and a table of them all.
const Study = (() => {
  const list = () => Shelf.contents().papers,
    one = (id) => list().find((p) => p.id === id),
    count = (n) => n.toLocaleString(T.locale);
  const stored = (id) =>
    new Promise((resolve, reject) => {
      const r = store().get(id);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  const button = (go, icon, text, className = "", more = "") =>
    '<button type="button" data-study="' +
    go +
    '" class="' +
    className +
    '" ' +
    more +
    ">" +
    I(icon) +
    "<span>" +
    text +
    "</span></button>";
  // Saves a change, and keeps the list on the page up to date.
  async function change(id, what, minor) {
    const { study } = await Catalog.study(db, id, what, minor),
      paper = one(id);
    if (paper) paper.study = study;
    return study;
  }
  function download(text, name, type) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  // Word and Google Docs take the formatted copy, everything else the plain one.
  async function copy(html, text, done) {
    try {
      const part = (type, data) => ({ [type]: new Blob([data], { type }) });
      await navigator.clipboard.write([
        new ClipboardItem({
          ...part("text/html", html),
          ...part("text/plain", text),
        }),
      ]);
    } catch {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        return toast(T("瀏覽器不允許複製，請改用下載。"));
      }
    }
    toast(done);
  }
  const fileName = (start, end) =>
    start +
    (Shelf.folderName() ? "-" + Shelf.folderName() : "")
      .replace(/[\\/:*?"<>|\s]+/g, " ")
      .trim() +
    end;

  // ---- To read, reading, read
  function stateSelect(p) {
    const now = Catalog.stateOf(p);
    return (
      '<label class="read-state" data-state="' +
      now +
      '"><i aria-hidden="true"></i><select data-state-of="' +
      p.id +
      '" aria-label="' +
      T("「{0}」的閱讀狀態", E(p.title)) +
      '">' +
      Object.entries(Catalog.states)
        .map(
          ([name, text]) =>
            '<option value="' +
            name +
            '"' +
            (name === now ? " selected" : "") +
            ">" +
            text +
            "</option>",
        )
        .join("") +
      "</select>" +
      I("chevron-down") +
      "</label>"
    );
  }
  const setState = (id, status) => change(id, { status });
  // Opening a paper that was put aside means that it is being read now.
  function opened(id) {
    if (one(id)?.study.status === "todo")
      change(id, { status: null }, true).catch(() => {});
  }
  const isRead = () => !!doc && one(doc.id)?.study.status === "done";
  const readerButton = () =>
    B(
      "circle-check",
      isRead() ? T("已讀") : T("標示為已讀"),
      "Study.toggleRead()",
      isRead() ? "is-read" : "",
      isRead() ? T("取消已讀") : T("標示為已讀"),
    );
  async function toggleRead() {
    const { id } = doc;
    try {
      // A paper that was only just imported is not in the list yet.
      if (!one(id)) await Shelf.refresh();
      const done = one(id)?.study.status !== "done";
      await change(id, { status: done ? "done" : null });
      toast(done ? T("已標示為已讀") : T("已改回閱讀中"));
      if (doc?.id === id && !Shelf.isHome()) outline();
    } catch (error) {
      toast(error.message);
    }
  }

  // ---- One sentence about each paper
  const tried = new Set(),
    // Papers that got no sentence during this visit, and what was wrong.
    without = new Map();
  let writing = null,
    problem = "";
  // Comes with the research card. What the reader wrote stays.
  function keepBrief(id, text, by = "ai") {
    if (!db || !text.trim()) return Promise.resolve();
    return change(id, (study) =>
      study.brief?.by === "me" ? null : { brief: { text: text.trim(), by } },
    ).then(Shelf.changed, () => {});
  }
  // Cards from before there was a sentence already say what the paper asks.
  function fromCard(insights) {
    const answer = insights?.fields?.[0];
    if (!answer?.generated) return "";
    const line = answer.text.replace(/\s+/g, " ").trim(),
      first = line.match(/^.*?(?:[。！？]|[.!?](?=\s|$))/)?.[0] || line;
    if (/[\u3400-\u9fff]/.test(first))
      return first.length > 110 ? first.slice(0, 108) + "…" : first;
    return first.length > 240
      ? first.slice(0, 238).replace(/\s+\S*$/, "") + "…"
      : first;
  }
  async function fillBriefs() {
    const papers = list().filter(
      (p) => p.card && !p.study.brief && !tried.has(p.id),
    );
    let found = false;
    for (const { id } of papers) {
      tried.add(id);
      const text = fromCard((await stored(id).catch(() => null))?.insights);
      if (!text) continue;
      await change(
        id,
        (study) => (study.brief ? null : { brief: { text, by: "card" } }),
        true,
      ).catch(() => {});
      found = true;
    }
    if (found) Shelf.changed();
  }
  const briefOf = (id) => one(id)?.study.brief?.text || "";
  // A paper that was changed since, by recognizing its pages, gets another try.
  const reasonOf = (p) => {
    const reason = without.get(p.id);
    return reason?.rev === p.rev ? reason : undefined;
  };
  const withoutBrief = () =>
    list().filter((p) => !p.study.brief && !reasonOf(p));
  function briefLine(p) {
    const { text, by } = p.study.brief || {};
    if (!text) return "";
    return (
      '<button type="button" class="paper-brief" data-do="brief" data-id="' +
      p.id +
      '" title="' +
      T("修改這句摘要") +
      '"><span>' +
      E(text) +
      "</span>" +
      (by === "me" ? "" : '<span class="ai-tag">AI</span>') +
      "</button>"
    );
  }
  // The second half of a double click must not stop what the first one began.
  const begin = () =>
    Object.assign(new AbortController(), { since: Date.now() });
  const halt = (work) => Date.now() - work.since > 800 && work.abort();
  // Something is wrong with this one paper, so the others still get their turn.
  const onlyHere = ({ code }) =>
    ["BLOCKED", "FORMAT", "TRUNCATED", "INPUT", "NO_TEXT"].includes(code);
  const allOf = ([{ title = "" }, ...more]) => {
    const name = title.length > 70 ? title.slice(0, 68).trim() + "…" : title;
    return more.length
      ? T("「{0}」等 {1} 篇論文", name, more.length + 1)
      : T("「{0}」", name);
  };
  // The code in front of a message says nothing to somebody who looks at a list.
  const plain = ({ message }, other) =>
    T.known(message) ? message.replace(/^\[\w+\] /, "") : other;
  // Which papers could not be done is said when nothing else is left to do.
  function whoIsLeft() {
    const left = list().filter(
        (p) => !p.study.brief && reasonOf(p) && !reasonOf(p).told,
      ),
      scans = left.filter((p) => reasonOf(p).scan),
      others = left.filter((p) => !reasonOf(p).scan);
    return [
      scans.length &&
        T("讀不到{0}的文字，請先打開論文，再辨識掃描頁。", allOf(scans)),
      others.length &&
        T(
          "Gemini 沒有寫出{0}的摘要。可以按論文的「⋯」→「一句話摘要」自己寫。",
          allOf(others),
        ),
    ]
      .filter(Boolean)
      .join(" ");
  }
  function drawHint() {
    const box = $("#briefHint"),
      focused = box.contains(document.activeElement);
    if (writing) {
      const meter = workMeter(writing.label, writing.value),
        old = box.querySelector(".card-progress");
      // The button stays the same one, so that no click on it gets lost.
      if (old) old.outerHTML = meter;
      else
        box.innerHTML =
          meter +
          '<button type="button" class="shelf-outline" data-do="briefs">' +
          T("停止") +
          "</button>";
      box.hidden = false;
    } else {
      const papers = withoutBrief().length;
      // The next connection has nothing to do with what went wrong before.
      if (!aiEnabled) problem = "";
      const news = papers ? problem : whoIsLeft(),
        close = news ? T("關閉") : T("不再顯示這則提示");
      box.hidden =
        !news && (!papers || readPreference("margin.briefHint") === "off");
      if (box.hidden) return (box.innerHTML = "");
      box.innerHTML =
        I("sparkles") +
        "<span>" +
        (!papers
          ? E(news)
          : !aiEnabled
            ? T("連接 Gemini 後，每篇論文下面會有一句中文摘要")
            : news
              ? T("還有 {0} 篇論文沒有一句話摘要。{1}", count(papers), E(news))
              : T("{0} 篇論文還沒有一句話摘要", count(papers))) +
        "</span>" +
        (papers
          ? '<button type="button" class="shelf-outline" data-do="briefs" title="' +
            T("會把論文開頭的標題和摘要傳給 Google") +
            '">' +
            (!aiEnabled
              ? T("連接 Gemini")
              : news
                ? T("接著寫")
                : T("AI 寫摘要")) +
            "</button>"
          : "") +
        '<button type="button" data-do="hideHint" title="' +
        close +
        '" aria-label="' +
        close +
        '">' +
        I("x") +
        "</button>";
    }
    if (focused) box.querySelector("button").focus({ preventScroll: true });
  }
  function hideHint() {
    const papers = withoutBrief().length;
    // A message is closed first. The offer behind it stays.
    if (papers && problem) problem = "";
    else if (!papers) for (const reason of without.values()) reason.told = true;
    else {
      savePreference("margin.briefHint", "off");
      toast(T("之後可以按論文的「⋯」→「一句話摘要」"));
    }
    drawHint();
  }
  // One click is enough for all papers: a busy moment is waited for, and a paper
  // that Gemini cannot do costs the others nothing.
  async function writeBriefs() {
    if (writing) return halt(writing);
    if (!aiEnabled) return settingsAI(() => writeBriefs());
    const ids = withoutBrief().map((p) => p.id),
      total = ids.length,
      left = new Set(ids),
      alone = new Set(),
      groups = [];
    if (!total) return;
    while (ids.length) groups.push(ids.splice(0, 6));
    const { signal } = (writing = begin()),
      show = (note) => {
        const done = total - left.size;
        writing.value = done / total;
        writing.label = note
          ? note + " · " + done + " / " + total
          : T("寫一句話摘要 · {0} / {1}", done, total);
        drawHint();
      },
      giveUp = (id, scan) => {
        without.set(id, { scan, rev: one(id)?.rev });
        left.delete(id);
      };
    let written = 0;
    problem = "";
    show();
    try {
      while (groups.length) {
        const group = groups.shift(),
          // Opening a paper in the meantime may have brought its sentence.
          papers = (
            await Promise.all(group.map((id) => !briefOf(id) && stored(id)))
          ).filter(Boolean),
          readable = papers.filter((p) => Gemini.opening(p).length >= 40);
        for (const id of group)
          if (!papers.some((p) => p.id === id)) left.delete(id);
        for (const p of papers) if (!readable.includes(p)) giveUp(p.id, true);
        const lines = readable.length
          ? await Gemini.brief(readable, signal, show).catch((error) => {
              if (!onlyHere(error)) throw error;
              return [];
            })
          : [];
        for (const [n, { id }] of readable.entries()) {
          if (lines[n]) {
            await keepBrief(id, lines[n]);
            left.delete(id);
            written++;
          } else if (alone.has(id)) giveUp(id, false);
          else {
            // Asked about once more, without the others.
            alone.add(id);
            groups.push([id]);
          }
        }
        show();
        if (Shelf.isHome()) await Shelf.refresh();
      }
      if (written) toast(T("已寫好 {0} 篇摘要", written));
    } catch (error) {
      if (!signal.aborted) {
        // It stays above the list until the reader goes on or closes it.
        problem = plain(error, T("無法寫摘要，請稍後再試。"));
        toast(problem);
      }
    } finally {
      writing = null;
      drawHint();
    }
  }
  function editBrief(id) {
    const p = one(id);
    if (!p) return;
    const now = p.study.brief?.text || "";
    const form = Shelf.form(
      T("一句話摘要"),
      '<div class="assign-title">' +
        E(p.title) +
        '</div><label class="describe-label">' +
        T("這篇論文在說什麼？") +
        '<textarea name="line" rows="4" maxlength="600" placeholder="' +
        T("用一句話寫下這篇論文在研究什麼、發現了什麼…") +
        '"></textarea></label><small class="describe-help">' +
        T(
          "會顯示在論文名稱下面，也可以用關鍵字搜尋。AI 寫的摘要可能有錯，請核對原文。",
        ) +
        "</small>",
      T("儲存"),
      async (form) => {
        const text = form.elements.line.value.trim().replace(/\s+/g, " ");
        // An empty line means that the reader does not want one here.
        if (text !== now) await change(id, { brief: { text, by: "me" } });
        d.close();
        await Shelf.refresh();
        toast(text ? T("摘要已儲存") : T("摘要已刪除"));
      },
      {
        leading: button(
          "rewrite",
          "sparkles",
          now ? T("AI 重寫") : T("AI 寫一句"),
          "write-brief",
        ),
      },
    );
    const input = form.elements.line,
      write = form.querySelector('[data-study="rewrite"]');
    input.value = now;
    input.focus();
    write.onclick = async () => {
      if (!aiEnabled) return settingsAI(() => editBrief(id));
      write.disabled = true;
      write.querySelector("span").textContent = T("正在寫…");
      try {
        const paper = await stored(id);
        if (Gemini.opening(paper).length < 40)
          throw Error(T("讀不到這篇論文的文字。請先打開論文，再辨識掃描頁。"));
        const [text] = await Gemini.brief(
          [paper],
          new AbortController().signal,
        );
        if (!text)
          throw Error(T("Gemini 看不出這篇論文的內容，請自己寫一句。"));
        if (input.isConnected) input.value = text;
      } catch (error) {
        if (input.isConnected)
          form.querySelector(".shelf-error").textContent = plain(
            error,
            T("無法寫摘要，請稍後再試。"),
          );
      }
      write.disabled = false;
      write.querySelector("span").textContent = T("AI 重寫");
    };
  }

  // ---- A search in all notes and highlights
  let notes = null,
    reading = 0,
    query = "",
    hits = [],
    most = 20;
  // Notes are read again after a change, but only when somebody searches.
  function forgetNotes() {
    notes = null;
    reading++;
  }
  function search(q) {
    const next = q.trim();
    if (next !== query) most = 20;
    query = next;
    if (!query || !db) {
      hits = [];
      $("#noteHits").hidden = true;
      $("#noteHits").innerHTML = "";
      return;
    }
    if (notes) return drawHits();
    const turn = ++reading;
    Catalog.readNotes(db).then(
      (found) => {
        if (turn !== reading) return;
        notes = found;
        if (query) drawHits();
      },
      () => {},
    );
  }
  const marked = ({ pieces, cut }) =>
    (cut[0] ? "…" : "") +
    pieces
      .map((p) => (p.hit ? "<mark>" + E(p.text) + "</mark>" : E(p.text)))
      .join("") +
    (cut[1] ? "…" : "");
  function drawHits() {
    const { papers, folders } = Shelf.contents(),
      box = $("#noteHits"),
      none = $("#shelfRows .no-papers");
    hits = Catalog.findNotes(
      notes,
      Catalog.listing(papers, folders).rows,
      query,
    );
    box.hidden = !hits.length;
    if (none) none.hidden = !!hits.length;
    Shelf.feedback(hits.length ? T("，{0} 則筆記和畫線", hits.length) : "");
    if (!hits.length) return (box.innerHTML = "");
    box.innerHTML =
      "<h2>" +
      T("筆記和畫線") +
      "<span>" +
      count(hits.length) +
      "</span></h2><ul>" +
      hits
        .slice(0, most)
        .map(({ paper, note }, n) => {
          const quote = note.quote && Catalog.excerpt(note.quote, query);
          return (
            '<li><button type="button" data-do="note" data-id="' +
            n +
            '">' +
            I(note.kind === "note" ? "notebook-pen" : "highlighter") +
            '<span><span class="hit-text">' +
            marked(Catalog.excerpt(note.t, query)) +
            "</span>" +
            (quote
              ? '<span class="hit-quote">' + marked(quote) + "</span>"
              : "") +
            "<small>" +
            T("{0} · 第 {1} 頁", E(paper.title), note.i + 1) +
            "</small></span></button></li>"
          );
        })
        .join("") +
      "</ul>" +
      (hits.length > most
        ? '<button type="button" class="shelf-outline" data-do="moreNotes">' +
          T("再顯示 {0} 則", Math.min(20, hits.length - most)) +
          "</button>"
        : "");
  }
  function moreNotes() {
    const first = most;
    most += 20;
    drawHits();
    $('#noteHits [data-id="' + first + '"]')?.focus({ preventScroll: true });
  }
  function openHit(n) {
    const { paper, note } = hits[n] || {};
    if (!paper) return;
    loadDoc(paper.id, () => {
      const m = note.kind === "mark" ? 1 : 0,
        rows = m ? doc.marks : doc.notes,
        same = (row) => row?.t === note.t && row.i === note.i,
        k = same(rows[note.k]) ? note.k : rows.findIndex(same),
        linked = rows[k]?.ranges?.some((r) => Annotations.valid(doc, r));
      if (linked) showEntry(m, k);
      else jump(note.i);
      if (m || k < 0 || (mobile() && linked)) return;
      reveal(1);
      const card = $("#side").querySelectorAll(".note-card")[k];
      card?.scrollIntoView({ block: "center" });
      card?.classList.add("note-found");
    });
  }

  // ---- References
  // Which work a paper is. The choice of the reader is worth a backup, and what
  // is recognised never replaces it, no matter which of them is ready first.
  async function keepWork(id, work, chosen = false) {
    const study = await change(
      id,
      (now) => (now.work && !chosen ? null : Catalog.identity(work)),
      !chosen,
    );
    Shelf.changed();
    return study;
  }
  // Whether it is known which published work a paper is.
  const known = (id) => !!Catalog.workOf(one(id)?.study);
  // A file name is not a title. A paper that was recognised has a real one.
  function named(paper) {
    const work = one(paper.id)?.study.work;
    if (!work || paper.title !== paper.file?.name.replace(/\.pdf$/i, ""))
      return paper;
    paper.title = work.title;
    paper.author ||= Related.byline(work, 20);
    return paper;
  }
  const detailsOf = async (id) =>
    one(id)?.study.work || (await Finder.recognise(id));
  // For a paper whose citation still has gaps.
  async function citation({ id, cite }) {
    const work = unfinished(cite) && (await detailsOf(id));
    return work ? Related.citation(work) : "";
  }
  // Runs a few lookups at the same time. More would be impolite.
  async function each(items, work, step, going) {
    let next = 0,
      done = 0;
    const worker = async () => {
      while (next < items.length && going()) {
        const n = next++;
        await work(items[n], n);
        step(++done, items.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
  const unfinished = (cite) =>
    !cite?.trim() || /\[(?:Authors|Journal, volume)/.test(cite);
  function kindOf(w) {
    if (
      /^10\.48550\/arxiv/i.test(w.doi) ||
      /^arxiv/i.test(w.venue) ||
      (!w.venue && w.arxiv)
    )
      return "preprint";
    if (/\b(?:proceedings|proc|conference|symposium|workshop)\b/i.test(w.venue))
      return "conference";
    if (/\be?-?books?\b|\bhandbook\b|\blecture notes\b/i.test(w.venue))
      return "chapter";
    return w.venue ? "journal" : "other";
  }
  const flat = (text) =>
    String(text ?? "")
      .replace(/\s+/g, " ")
      .trim();
  // The file that Zotero, EndNote and Mendeley can all read.
  function ris(works) {
    const type = {
      journal: "JOUR",
      conference: "CPAPER",
      chapter: "CHAP",
      preprint: "GEN",
      other: "GEN",
    };
    return works
      .map((w) => {
        const [from, to] = flat(w.pages).split("–");
        return [
          ["TY", type[kindOf(w)]],
          ["TI", w.title],
          ...w.authors.map((name) => {
            const { last, first, more } = Related.nameParts(name);
            return ["AU", [last, first, more].filter(Boolean).join(", ")];
          }),
          ["PY", w.year || ""],
          ["T2", w.venue],
          ["VL", w.volume],
          ["IS", w.issue],
          ["SP", from],
          ["EP", to],
          ["DO", w.doi],
          [
            "UR",
            w.doi
              ? "https://doi.org/" + w.doi
              : w.arxiv
                ? "https://arxiv.org/abs/" + w.arxiv
                : w.page,
          ],
        ]
          .filter(([, value]) => flat(value))
          .map(([tag, value]) => tag + "  - " + flat(value))
          .concat("ER  - ", "")
          .join("\r\n");
      })
      .join("\r\n");
  }
  function bibtex(works) {
    const type = {
        journal: "article",
        conference: "inproceedings",
        chapter: "incollection",
        preprint: "misc",
        other: "misc",
      },
      taken = new Set(),
      safe = (text) =>
        flat(text).replace(
          /[\\{}&%$#_^~]/g,
          (c) =>
            ({
              "\\": "\\textbackslash{}",
              "^": "\\textasciicircum{}",
              "~": "\\textasciitilde{}",
            })[c] || "\\" + c,
        ),
      simple = (text) =>
        String(text ?? "")
          .normalize("NFKD")
          .toLowerCase()
          .replace(/[^a-z\d]/g, "");
    return works
      .map((w) => {
        const kind = kindOf(w),
          word =
            w.title
              .split(/[^\p{L}\p{N}]+/u)
              .map(simple)
              .find((t) => t.length > 3 && !/^(?:the|from|with)$/.test(t)) ||
            "",
          base =
            (simple(Related.nameParts(w.authors[0]).last) || "paper") +
            (w.year || "") +
            word;
        let key = base;
        for (let n = 98; taken.has(key); n++)
          key = base + String.fromCharCode(n);
        taken.add(key);
        const rows = [
          ["title", safe(w.title)],
          [
            "author",
            w.authors
              .map((name) => {
                const { last, first, more } = Related.nameParts(name);
                // A name in one piece must not be split at its spaces.
                return first
                  ? [last, more, first].filter(Boolean).map(safe).join(", ")
                  : "{" + safe(last) + "}";
              })
              .join(" and "),
          ],
          [
            kind === "journal"
              ? "journal"
              : kind === "conference" || kind === "chapter"
                ? "booktitle"
                : "howpublished",
            safe(w.venue),
          ],
          ["year", w.year || ""],
          ["volume", safe(w.volume)],
          ["number", safe(w.issue)],
          ["pages", safe(w.pages).replace("–", "--")],
          ["doi", flat(w.doi)],
          ["eprint", kind === "preprint" ? flat(w.arxiv) : ""],
          ["archiveprefix", kind === "preprint" && w.arxiv ? "arXiv" : ""],
          ["url", w.doi ? "https://doi.org/" + flat(w.doi) : flat(w.page)],
        ].filter(([, value]) => value);
        return (
          "@" +
          type[kind] +
          "{" +
          key +
          ",\n" +
          rows
            .map(([name, value]) => "  " + name + " = {" + value + "}")
            .join(",\n") +
          "\n}\n"
        );
      })
      .join("\n");
  }
  // APA sets the journal or the proceedings in italics, with the volume.
  function rich(text, w) {
    const part = w?.venue && w.venue + (w.volume ? ", " + w.volume : ""),
      at = part ? text.lastIndexOf(part) : -1;
    return at < 0
      ? E(text)
      : E(text.slice(0, at)) +
          "<i>" +
          E(part) +
          "</i>" +
          E(text.slice(at + part.length));
  }
  // How the paper is named inside the text of a report.
  function inText(w, page = 0) {
    const names = w.authors.map((name) => Related.nameParts(name).last),
      who =
        names.length > 2
          ? names[0] + " et al."
          : names.join(" & ") || "“" + w.title.slice(0, 60) + "”";
    return (
      "(" + who + ", " + (w.year || "n.d.") + (page ? ", p. " + page : "") + ")"
    );
  }
  // The number that is printed on a page, when the file has all the pages of
  // the article. Zero means that only the reader can tell.
  function printedPage(w, paper, i) {
    const [from, to] = (w.pages || "").split("–").map(Number);
    if (!(from > 1)) return i + 1;
    return to - from + 1 === paper.parts.length ? from + i : 0;
  }
  async function copyQuote(n) {
    const paper = doc,
      { i } = paper.insights.quotes[n],
      t = wording([paper.insights.quotes[n]]),
      work = one(paper.id)?.study.work,
      page = work ? printedPage(work, paper, i) : 0;
    try {
      await navigator.clipboard.writeText(
        "“" + flat(t) + "”" + (work ? " " + inText(work, page) : ""),
      );
      toast(
        !work
          ? T("已複製句子。先在首頁按「參考文獻」，之後就會附上出處。")
          : page
            ? T("已複製句子和出處，請核對頁碼")
            : T("已複製。請自己補上頁碼，這是 PDF 的第 {0} 頁", i + 1),
      );
    } catch {
      toast(T("瀏覽器不允許複製，請直接選取句子。"));
    }
  }
  async function noteQuote(n) {
    const { t, i, s } = doc.insights.quotes[n],
      ranges = [{ i, layer: 1, s, e: s + t.length, t }];
    if (!ranges.every((r) => Annotations.valid(doc, r)))
      return toast(T("文字已變動，請重新整理研究卡。"));
    if (doc.notes.some((note) => Annotations.same(note.ranges, ranges)))
      return toast(T("這句已經在筆記裡了"));
    doc.notes.unshift({
      i,
      ranges,
      color: "sky",
      quote: Annotations.quote(ranges),
      t: T("可以引用"),
    });
    Annotations.apply(doc, ranges, "sky");
    if (await inkChanged()) toast(T("已存入筆記，並標記原文"));
  }
  // The citation that the reader corrected comes first.
  async function referenceOf(p) {
    const paper = await stored(p.id).catch(() => null),
      own = unfinished(paper?.cite) ? "" : flat(paper.cite);
    let work = null,
      error = null;
    try {
      work = await detailsOf(p.id);
    } catch (e) {
      error = e;
    }
    const text =
      own ||
      (work
        ? Related.citation(work)
        : (p.author || T("［作者］")) + T(". (［年份］). {0}.", p.title));
    return { p, work, error, text, complete: !!(own || work) };
  }
  async function references(papers) {
    if (d.open) d.close();
    modal(T("參考文獻"), '<div class="study-box"></div>');
    d.className = "shelf-dialog study-refs";
    const box = d.querySelector(".study-box"),
      going = () => box.isConnected && d.open,
      rows = [];
    const step = (done, all) => {
      if (going())
        box.innerHTML = workMeter(
          T("整理論文資料 · {0} / {1}", done, all),
          Math.max(0.04, Math.min(0.98, done / all)),
        );
    };
    step(0, papers.length);
    await each(
      papers,
      async (p) => rows.push(await referenceOf(p)),
      step,
      going,
    );
    if (!going()) return;
    rows.sort((a, b) =>
      a.text.localeCompare(b.text, "en", { sensitivity: "base" }),
    );
    drawReferences(box, rows, papers);
  }
  function drawReferences(box, rows, papers) {
    const lost = rows.filter((r) => !r.complete),
      error = rows.find((r) => r.error?.code)?.error;
    box.innerHTML =
      "<p>" +
      T(
        "依 APA 第 7 版格式，按作者排序。交出去之前，請核對作者、年份和頁碼。",
      ) +
      "</p>" +
      (lost.length
        ? '<div class="study-note">' +
          I("triangle-alert") +
          "<span>" +
          T("有 {0} 篇查不到完整的出版資料。", lost.length) +
          (error ? E(error.message) : T("請選出正確的論文，或自己補上。")) +
          "</span>" +
          (error ? button("again", "", T("再試一次"), "shelf-outline") : "") +
          "</div>"
        : "") +
      '<ol class="ref-list">' +
      rows
        .map(
          ({ p, work, text, complete }, n) =>
            '<li><label><input type="checkbox" checked value="' +
            n +
            '"><span>' +
            rich(text, work) +
            "</span></label>" +
            (work
              ? button(
                  "within",
                  "copy",
                  T("文中寫 {0}", E(inText(work))),
                  "ref-within",
                  'data-n="' + n + '" title="' + T("複製文內引用") + '"',
                )
              : "") +
            (work?.retracted
              ? '<p class="ref-warn">' +
                T("這篇論文已撤稿，請不要直接引用。") +
                "</p>"
              : "") +
            (complete
              ? ""
              : button(
                  "pick",
                  "search",
                  T("選出正確的論文"),
                  "ref-pick",
                  'data-id="' + p.id + '"',
                )) +
            "</li>",
        )
        .join("") +
      '</ol><div class="shelf-dialog-actions">' +
      button("bib", "download", "BibTeX", "shelf-outline") +
      button("ris", "download", T("Zotero／EndNote"), "shelf-outline") +
      button("copy", "copy", T("複製清單"), "green") +
      "</div>";
    const chosen = () =>
        [...box.querySelectorAll("input:checked")].map((i) => rows[+i.value]),
      works = () =>
        chosen().map(
          ({ p, work }) =>
            work ||
            Catalog.cleanWork({
              title: p.title,
              authors: p.author
                ? p.author.split(/\s*[;，、]\s*|\s+and\s+/).filter(Boolean)
                : [],
            }),
        );
    box.onchange = () => {
      const n = chosen().length;
      for (const b of box.querySelectorAll(".shelf-dialog-actions button"))
        b.disabled = !n;
      box.querySelector('[data-study="copy"] span').textContent =
        n === rows.length ? T("複製清單") : T("複製 {0} 筆", n);
    };
    box.onclick = (e) => {
      const b = e.target.closest("[data-study]");
      switch (b?.dataset.study) {
        case "within":
          return navigator.clipboard
            .writeText(inText(rows[+b.dataset.n].work))
            .then(
              () => toast(T("已複製文內引用")),
              () => toast(T("瀏覽器不允許複製，請直接選取文字。")),
            );
        case "again":
          return references(papers.map((p) => one(p.id) || p));
        case "pick":
          d.close();
          return Finder.open("paper:" + b.dataset.id);
        case "copy":
          return copy(
            chosen()
              .map(
                (r) =>
                  '<p style="margin:0 0 8pt 36pt;text-indent:-36pt">' +
                  rich(r.text, r.work) +
                  "</p>",
              )
              .join(""),
            chosen()
              .map((r) => r.text)
              .join("\n"),
            T("已複製 {0} 筆參考文獻", chosen().length),
          );
        case "ris":
          return download(
            ris(works()),
            fileName(T("參考文獻"), ".ris"),
            "application/x-research-info-systems",
          );
        case "bib":
          return download(
            bibtex(works()),
            fileName(T("參考文獻"), ".bib"),
            "application/x-bibtex",
          );
      }
    };
  }

  // ---- The table
  const columns = [
    ["brief", T("一句話摘要")],
    ["f7", T("研究背景")],
    ["f0", T("研究問題")],
    ["f1", T("研究方法")],
    ["f4", T("參與者")],
    ["f5", T("研究變項")],
    ["f2", T("主要發現")],
    ["f8", T("主要貢獻")],
    ["f10", T("結論與應用")],
    ["f3", T("研究限制")],
    ["f6", T("未來研究")],
    ["f9", T("關鍵名詞")],
    ["notes", T("我的筆記")],
    ["use", T("用在我的專題")],
  ];
  // The table starts with what a review of the literature needs most.
  const extra = ["f4", "f5", "f6", "f7", "f9", "f10"];
  const nothing = { text: "", from: "", page: -1 };
  function found(paper, k) {
    const [text, page] = aiSummary(paper, k),
      ai = paper.insights?.fields?.[k];
    if ((ai && !ai.generated) || page < 0) return nothing;
    return { text, from: ai ? "AI" : T("原文"), page };
  }
  // What the table shows of a paper. The paper itself is let go: with its text,
  // its layout and its translations it is large, and there can be a hundred.
  const shownOf = (paper) => ({
    fields: Object.fromEntries(
      columns
        .filter(([name]) => /^f\d+$/.test(name))
        .map(([name]) => [name, found(paper, +name.slice(1))]),
    ),
    notes: paper.notes.filter((n) => n.t).map(({ t, i }) => ({ t, i })),
    cite: paper.cite,
    unread: !paper.insights?.complete && paper.parts.some(readable),
  });
  // What a cell shows until the reader writes something else in it.
  function suggestion({ p, shown }, name) {
    if (name !== "brief") return shown.fields[name] || nothing;
    const { text = "", by = "" } = p.study.brief || {};
    return { text, from: text && by !== "me" ? "AI" : "", page: -1 };
  }
  function cellOf(row, name) {
    const own = name === "brief" ? null : row.p.study.cells?.[name],
      auto = suggestion(row, name);
    return own == null
      ? { ...auto, own: false }
      : { ...auto, text: own, own: true, auto: auto.text };
  }
  const notesOf = ({ p, shown }) => [
    ...(p.description ? [{ t: p.description, i: -1 }] : []),
    ...shown.notes,
  ];
  const yearOf = ({ p }) => p.study.work?.year || "";
  const authorOf = ({ p }) =>
    p.study.work ? Related.byline(p.study.work, 2) : p.author;
  function cellHTML(row, name) {
    const { id } = row.p;
    if (name === "notes") {
      const all = notesOf(row);
      return (
        '<td data-col="notes"><ul class="cell-notes">' +
        all
          .slice(0, 8)
          .map(
            (n) =>
              "<li>" +
              E(n.t) +
              (n.i >= 0 ? " " + pageButton(id, n.i) : "") +
              "</li>",
          )
          .join("") +
        "</ul>" +
        (all.length > 8
          ? "<small>" +
            T("還有 {0} 則，請打開論文看。", all.length - 8) +
            "</small>"
          : all.length
            ? ""
            : '<small class="muted">' + T("還沒有筆記") + "</small>") +
        "</td>"
      );
    }
    const { text, from, page, own, auto } = cellOf(row, name),
      title = columns.find(([n]) => n === name)[1];
    return (
      '<td data-col="' +
      name +
      '"><textarea rows="1" data-cell="' +
      name +
      '" data-id="' +
      id +
      '" aria-label="' +
      T("{0}，{1}", E(row.p.title.slice(0, 80)), title) +
      '" placeholder="' +
      (name === "use" ? T("例如：支持哪個論點、用在哪一段") : T("尚未填寫")) +
      '">' +
      E(text) +
      '</textarea><div class="cell-foot">' +
      (own
        ? auto
          ? button(
              "revert",
              "",
              T("還原自動內容"),
              "",
              'data-id="' + id + '" data-name="' + name + '"',
            )
          : ""
        : (from ? '<span class="ai-tag">' + from + "</span>" : "") +
          (page >= 0 && text ? pageButton(id, page) : "")) +
      "</div></td>"
    );
  }
  const pageButton = (id, i) =>
    button(
      "page",
      "book-open",
      T("第 {0} 頁", i + 1),
      "ref",
      'data-id="' + id + '" data-page="' + i + '"',
    );
  const rowHTML = (row) =>
    '<tr data-row="' +
    row.p.id +
    '"><th scope="row">' +
    button(
      "open",
      "",
      E(row.p.title),
      "table-title",
      'data-id="' + row.p.id + '"',
    ) +
    "<small>" +
    E([authorOf(row), yearOf(row)].filter(Boolean).join(" · ")) +
    '</small><small class="table-state">' +
    Catalog.states[Catalog.stateOf(row.p)] +
    "</small></th>" +
    columns.map(([name]) => cellHTML(row, name)).join("") +
    "</tr>";
  // A cell is as high as its text.
  function fit(root) {
    const areas = [...root.querySelectorAll("textarea")];
    for (const el of areas) el.style.height = "auto";
    const heights = areas.map((el) => el.scrollHeight);
    areas.forEach((el, n) => (el.style.height = heights[n] + "px"));
  }
  async function table(papers, fill = false) {
    if (d.open) d.close();
    if (!papers.length || !Shelf.isHome()) return;
    modal(T("文獻整理表"), '<div class="study-box"></div>');
    d.className = "study-table";
    const box = d.querySelector(".study-box"),
      place = (n) => T("正在讀取第 {0} / {1} 篇論文", n + 1, papers.length),
      work = localTask("compare", place(0), box),
      rows = [];
    // One paper after the other, until the window is closed.
    try {
      for (const [n, p] of papers.entries()) {
        work.step(place(n), n / papers.length);
        const paper = await stored(p.id);
        if (!d.open || !box.isConnected) return;
        if (paper) rows.push({ p: one(p.id) || p, shown: shownOf(paper) });
      }
    } catch {
      if (!d.open || !box.isConnected) return;
      d.close();
      return toast(T("無法讀取論文，請再試一次。"));
    }
    if (!rows.length) return d.close();
    if (readPreference("margin.tableMore") === "on")
      box.classList.add("show-more");
    drawTable(box, rows);
    if (fill) fillCards(box, rows);
  }
  const unread = (rows) => rows.filter((row) => row.shown.unread);
  function drawTable(box, rows) {
    const more = box.classList.contains("show-more");
    box.innerHTML =
      '<div class="study-bar"><p>' +
      T(
        "點格子就能修改，會自動儲存。標示「AI」和「原文」的內容請先核對，再寫進報告。",
      ) +
      '</p><div class="study-actions"><span class="study-status" role="status"></span>' +
      button("fill", "sparkles", "", "shelf-outline") +
      button(
        "more",
        more ? "minus" : "plus",
        more ? T("較少欄位") : T("更多欄位"),
        "shelf-outline",
      ) +
      button("csv", "download", T("下載 Excel 用的 CSV"), "shelf-outline") +
      button("copy", "copy", T("複製表格"), "green") +
      '</div></div><div class="study-scroll" tabindex="0" role="region" aria-label="' +
      T("文獻整理表") +
      '"><table><thead><tr><th scope="col">' +
      T("論文") +
      "</th>" +
      columns
        .map(
          ([name, text]) =>
            '<th scope="col" data-col="' + name + '">' + text + "</th>",
        )
        .join("") +
      "</tr></thead><tbody>" +
      rows.map(rowHTML).join("") +
      "</tbody></table></div>";
    fit(box);
    // Letters take their real size when the font is there.
    document.fonts?.ready.then(() => box.isConnected && fit(box));
    const waiting = new Map();
    const save = async (el) => {
      clearTimeout(waiting.get(el));
      waiting.delete(el);
      const { cell, id } = el.dataset,
        row = rows.find((r) => r.p.id === +id),
        text = el.value.trim();
      if (text === cellOf(row, cell).text.trim()) return;
      try {
        row.p.study = await change(
          +id,
          cell === "brief"
            ? { brief: { text: flat(text), by: "me" } }
            : { cells: { [cell]: text } },
        );
        el.closest("td").classList.add("own");
        el.nextElementSibling.innerHTML = "<small>" + T("已儲存") + "</small>";
      } catch (error) {
        toast(error.message);
      }
    };
    box.oninput = ({ target: el }) => {
      if (!el.matches("[data-cell]")) return;
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
      clearTimeout(waiting.get(el));
      waiting.set(
        el,
        setTimeout(() => save(el), 600),
      );
    };
    box.onchange = ({ target: el }) => {
      if (el.matches("[data-cell]")) save(el);
    };
    // A closed window saves what is left and keeps nothing of the papers.
    d.addEventListener("close", function closed() {
      if (d.open && box.isConnected) return;
      d.removeEventListener("close", closed);
      for (const el of [...waiting.keys()]) save(el);
      box.stop?.abort();
      rows.length = 0;
      box.remove();
      if (Shelf.isHome()) Shelf.changed();
    });
    drawFill(box, rows);
    box.onclick = async (e) => {
      const b = e.target.closest("[data-study]");
      if (!b) return;
      const id = +b.dataset.id;
      switch (b.dataset.study) {
        case "open":
          return loadDoc(id);
        case "page":
          return loadDoc(id, +b.dataset.page);
        case "fill":
          return box.stop ? halt(box.stop) : fillCards(box, rows);
        case "more": {
          const on = box.classList.toggle("show-more");
          savePreference("margin.tableMore", on ? "on" : "off");
          b.innerHTML =
            I(on ? "minus" : "plus") +
            "<span>" +
            (on ? T("較少欄位") : T("更多欄位")) +
            "</span>";
          return fit(box);
        }
        case "revert": {
          const row = rows.find((r) => r.p.id === id);
          row.p.study = await change(id, { cells: { [b.dataset.name]: null } });
          return redrawRow(box, row);
        }
        case "copy":
          return copyTable(box, rows);
        case "csv":
          return download(
            csv(rows),
            fileName(T("文獻整理表"), ".csv"),
            "text/csv;charset=utf-8",
          );
      }
    };
  }
  function redrawRow(box, row) {
    const old = box.querySelector('[data-row="' + row.p.id + '"]');
    if (!old) return;
    old.outerHTML = rowHTML(row);
    fit(box.querySelector('[data-row="' + row.p.id + '"]'));
  }
  function drawFill(box, rows, status = "") {
    const b = box.querySelector('[data-study="fill"]'),
      left = unread(rows).length;
    b.hidden = !left && !box.stop;
    b.querySelector("span").textContent = box.stop
      ? T("停止")
      : T("AI 填寫 {0} 篇", left);
    b.title = box.stop
      ? ""
      : T("會把論文節錄傳給 Google，每篇用掉一次免費次數");
    box.querySelector(".study-status").textContent = status;
  }
  // The same card that opening a paper makes, one paper after the other.
  async function fillCards(box, rows) {
    if (!aiEnabled) {
      const papers = rows.map((row) => row.p);
      d.close();
      return settingsAI(() => table(papers, true));
    }
    const papers = unread(rows),
      stop = (box.stop = begin()),
      failed = [];
    let done = 0,
      problem = "";
    try {
      for (const [n, row] of papers.entries()) {
        const place = T("正在整理 {0} / {1}", n + 1, papers.length),
          report = (more) => {
            if (box.isConnected && box.stop === stop)
              box.querySelector(".study-status").textContent =
                place + (more ? " · " + more : "");
          };
        drawFill(box, rows, place);
        const read = await stored(row.p.id);
        stop.signal.throwIfAborted();
        if (!read) throw Error(T("這篇論文已經刪除。"));
        let found;
        try {
          found = await Gemini.research(
            read,
            [...fieldOrder].sort((a, b) => a - b),
            stop.signal,
            (n) => report(n && n + " / " + fieldOrder.length),
            report,
          );
        } catch (error) {
          if (!onlyHere(error)) throw error;
          failed.push(row.p);
          continue;
        }
        const { card, brief, quotes } = found,
          paper = await keepCard(row.p.id, card, quotes);
        row.shown = shownOf(paper);
        await keepBrief(row.p.id, brief || fromCard(paper.insights));
        row.p = one(row.p.id) || row.p;
        done++;
        // Somebody who is typing in this row keeps their place.
        const at = document.activeElement?.closest?.("tr[data-row]");
        if (box.isConnected && +at?.dataset.row !== row.p.id)
          redrawRow(box, row);
      }
    } catch (error) {
      if (!stop.signal.aborted)
        problem = plain(error, T("無法整理，請稍後再試。"));
    }
    box.stop = null;
    if (!box.isConnected || !d.open) return;
    drawFill(
      box,
      rows,
      problem ||
        [
          done && T("已整理 {0} 篇", done),
          failed.length &&
            T(
              "Gemini 沒有整理出{0}。可以再試一次，或自己填寫。",
              allOf(failed),
            ),
        ]
          .filter(Boolean)
          .join(" · "),
    );
  }
  async function keepCard(id, card, quotes) {
    // The paper that was read last is still open behind the home page.
    const paper = doc?.id === id ? doc : await Keeper.open(id);
    if (!paper) throw Error(T("這篇論文已經刪除。"));
    const data = (paper.insights ??= { fields: {}, chat: [] });
    Object.assign(data.fields, card);
    data.quotes = quotes;
    data.complete = fieldOrder.every((k) => data.fields[k]);
    if (!(await Keeper.save(paper))) throw Error(T("研究卡還沒存好。"));
    return paper;
  }
  const plainCell = (row, name) =>
    name === "notes"
      ? notesOf(row)
          .map(
            (n) => n.t.trim() + (n.i >= 0 ? T("（第 {0} 頁）", n.i + 1) : ""),
          )
          .join("\n")
      : cellOf(row, name).text.trim();
  function copyTable(box, rows) {
    const names = columns.filter(
        ([name]) =>
          box.classList.contains("show-more") || !extra.includes(name),
      ),
      who = (row) =>
        [authorOf(row), yearOf(row)].filter(Boolean).join(", ") || "",
      cell = (text, tag = "td") =>
        "<" +
        tag +
        ' style="border:1px solid #999;padding:4pt;vertical-align:top">' +
        E(text).replaceAll("\n", "<br>") +
        "</" +
        tag +
        ">",
      line = (text) => flat(text);
    return copy(
      '<table style="border-collapse:collapse"><tr>' +
        [T("論文"), ...names.map(([, text]) => text)]
          .map((text) => cell(text, "th"))
          .join("") +
        "</tr>" +
        rows
          .map(
            (row) =>
              "<tr>" +
              cell(row.p.title + (who(row) ? "\n" + who(row) : "")) +
              names.map(([name]) => cell(plainCell(row, name))).join("") +
              "</tr>",
          )
          .join("") +
        "</table>",
      [
        [T("論文"), T("作者與年份"), ...names.map(([, text]) => text)],
        ...rows.map((row) => [
          row.p.title,
          who(row),
          ...names.map(([name]) => plainCell(row, name)),
        ]),
      ]
        .map((cells) => cells.map(line).join("\t"))
        .join("\n"),
      T("已複製表格，可以貼到 Word 或 Google 文件"),
    );
  }
  // Excel runs text that starts like a formula, so that gets a mark in front.
  const csvCell = (text) => {
    text = String(text ?? "");
    if (/^(?:[=+@\t\r]|-(?!\s))/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const csv = (rows) =>
    "\ufeff" +
    [
      [
        T("論文"),
        T("作者"),
        T("年份"),
        T("閱讀狀態"),
        ...columns.map(([, t]) => t),
        T("引用"),
      ],
      ...rows.map((row) => [
        row.p.title,
        row.p.study.work ? row.p.study.work.authors.join("; ") : row.p.author,
        yearOf(row),
        Catalog.states[Catalog.stateOf(row.p)],
        ...columns.map(([name]) => plainCell(row, name)),
        unfinished(row.shown.cite)
          ? row.p.study.work
            ? Related.citation(row.p.study.work)
            : ""
          : row.shown.cite,
      ]),
    ]
      .map((cells) => cells.map(csvCell).join(","))
      .join("\r\n") +
    "\r\n";

  return {
    stateSelect,
    setState,
    opened,
    readerButton,
    toggleRead,
    keepBrief,
    briefOf,
    copyQuote,
    noteQuote,
    inText,
    printedPage,
    fromCard,
    fillBriefs,
    briefLine,
    drawHint,
    hideHint,
    writeBriefs,
    editBrief,
    forgetNotes,
    search,
    moreNotes,
    openHit,
    keepWork,
    known,
    named,
    citation,
    references,
    table,
    kindOf,
    ris,
    bibtex,
    rich,
    csv,
    csvCell,
  };
})();
