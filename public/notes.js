// Keep unfinished text out of the saved notes, exports and AI context. While
// reading, use the note itself as the key: saving an AI answer prepends a row.
const Notebook = (() => {
  let memo = {},
    pending = [],
    top = 0,
    lastDraft,
    anchor;
  const edits = new Map(),
    fields = new Map(),
    saving = new WeakSet();
  const storageKey = (id) => "margin.noteDrafts." + id;
  function forget(id) {
    try {
      sessionStorage.removeItem(storageKey(id));
    } catch {}
    if (doc?.id === id) reset();
  }
  function reset() {
    memo = {};
    pending = [];
    top = 0;
    anchor = lastDraft = null;
    edits.clear();
    fields.clear();
  }
  function open() {
    reset();
    try {
      const state = JSON.parse(sessionStorage.getItem(storageKey(doc.id)));
      if (!state) return;
      // A page can close right after its note was stored. That is no draft then.
      const stored = ({ value, ranges }) =>
        doc.notes.some(
          (note) =>
            note.t === value?.trim() &&
            (ranges ? Annotations.same(note.ranges, ranges) : !note.ranges),
        );
      memo = stored(state.memo) ? {} : state.memo;
      pending = state.pending.filter((draft) => !stored(draft));
      top = state.top;
      for (const { index, original, draft } of state.edits) {
        const note = doc.notes[index];
        if (note && note.t === original && note.i === draft.i)
          edits.set(note, draft);
      }
    } catch {
      reset();
    }
  }
  // Only serialize when leaving the paper. Typing doesn't rewrite the PDF.
  function stash() {
    if (!doc) return;
    if (tab === 1) capture();
    try {
      const key = storageKey(doc.id);
      if (!memo.value && !pending.length && !edits.size)
        return sessionStorage.removeItem(key);
      sessionStorage.setItem(
        key,
        JSON.stringify({
          memo: memo.value ? memo : {},
          pending,
          top,
          edits: Array.from(edits, ([note, draft]) => ({
            index: doc.notes.indexOf(note),
            original: note.t,
            draft,
          })),
        }),
      );
    } catch {
      // The active reader still retains drafts if storage is unavailable.
    }
  }

  function capture() {
    const panel = $("#side"),
      bounds = panel.getBoundingClientRect();
    top = panel.scrollTop;
    anchor = null;
    for (const [input, draft] of fields) {
      draft.start = input.selectionStart;
      draft.end = input.selectionEnd;
      draft.scroll = input.scrollTop;
      const rect = input.getBoundingClientRect();
      if (
        rect.top < bounds.bottom &&
        rect.bottom > bounds.top &&
        (!anchor || draft === lastDraft)
      )
        anchor = { draft, offset: rect.top - bounds.top };
    }
  }
  function connect(input, draft) {
    fields.set(input, draft);
    input.value = draft.value || "";
    if (draft.start != null) input.setSelectionRange(draft.start, draft.end);
    input.scrollTop = draft.scroll || 0;
    input.readOnly = saving.has(draft);
    input.onfocus = () => {
      lastDraft = draft;
    };
    input.oninput = () => {
      lastDraft = draft;
      if (draft === memo && !draft.value) draft.i = page;
      draft.value = input.value;
    };
  }
  function restore(resume) {
    fields.clear();
    showContext();
    connect($("#memo"), memo);
    pending.forEach((draft, k) => connect($("#note-edit-" + (-k - 1)), draft));
    doc.notes.forEach((note, i) => {
      if (edits.has(note)) connect($("#note-edit-" + i), edits.get(note));
    });
    const panel = $("#side");
    panel.scrollTop = top;
    for (const [input, draft] of fields) {
      if (draft !== anchor?.draft) continue;
      panel.scrollTop +=
        input.getBoundingClientRect().top -
        panel.getBoundingClientRect().top -
        anchor.offset;
      // On a phone, let the reader choose when to reopen the keyboard.
      if (resume && draft === lastDraft && !mobile())
        input.focus({ preventScroll: true });
    }
  }
  function focus(input) {
    input.focus({ preventScroll: true });
    const panel = $("#side"),
      bounds = panel.getBoundingClientRect(),
      box = input.closest(".note-card")?.getBoundingClientRect(),
      target =
        box && box.height <= bounds.height - 16
          ? box
          : input.getBoundingClientRect();
    if (target.top < bounds.top) panel.scrollTop += target.top - bounds.top - 8;
    else if (target.bottom > bounds.bottom)
      panel.scrollTop += target.bottom - bounds.bottom + 8;
  }
  function showContext() {
    const el = $("#memoContext");
    if (!el) return;
    el.innerHTML = memo.ranges
      ? '<div class="row spread"><span><mark class="' +
        Annotations.color(memo.color) +
        '">' +
        E(wording(memo.ranges)) +
        "</mark></span>" +
        B("x", "", "Notebook.detach()", "", T("取消連結引文")) +
        "</div>"
      : "";
  }
  function suggest(ranges, color) {
    if (memo.value) return;
    memo.ranges = ranges;
    memo.color = color;
    showContext();
  }
  function detach() {
    delete memo.ranges;
    delete memo.color;
    showContext();
  }
  function clearSuggestion() {
    if (!memo.value && memo.ranges) detach();
  }
  // Non-negative indices address saved notes. Negative ones are new quoted
  // notes, kept separate so they can never overwrite the page draft.
  function draftAt(i) {
    return i < 0 ? pending[-i - 1] : edits.get(doc.notes[i]);
  }
  function card(note, i) {
    const draft = draftAt(i),
      ranges = note.ranges || [],
      color = Annotations.color(draft?.color || note.color),
      excerpt = quoteOf(note);
    let quote = "";
    if (excerpt) {
      const text = '<mark class="' + color + '">' + E(excerpt) + "</mark>";
      const action = ranges.some((r) => Annotations.valid(doc, r))
        ? "showEntry"
        : "pickPosition";
      quote =
        i < 0
          ? "<blockquote>" + text + "</blockquote>"
          : '<button class="note-quote" onclick="' +
            action +
            "(0," +
            i +
            ')">' +
            text +
            "</button>";
    }
    if (draft)
      return (
        '<div class="card entry note-card note-editor" id="note-card-' +
        i +
        '">' +
        quote +
        '<textarea id="note-edit-' +
        i +
        '" aria-label="' +
        T("筆記內容") +
        '" placeholder="' +
        T("寫下你的想法…") +
        '"></textarea>' +
        '<div class="row">' +
        (ranges.length ? palette(color, i) : "") +
        '<div class="row note-actions">' +
        B("", T("取消"), "Notebook.cancel(" + i + ")") +
        B("check", T("儲存筆記"), "Notebook.finish(" + i + ")", "green") +
        "</div></div></div>"
      );
    return (
      '<div class="card entry note-card">' +
      quote +
      '<div class="break">' +
      E(note.t) +
      '</div><div class="row entry-actions">' +
      notePosition(0, i) +
      (note.muted
        ? B("highlighter", "", "restoreInk(" + i + ")", "", T("恢復畫線"))
        : "") +
      B("pencil", "", "Notebook.edit(" + i + ")", "", T("編輯筆記")) +
      B("trash-2", "", "removeItem(0," + i + ")", "", T("刪除筆記")) +
      "</div></div>"
    );
  }
  function html() {
    return (
      '<div id="noteComposer"><div id="memoContext"></div>' +
      '<textarea id="memo" aria-label="' +
      T("頁面或選取段落的筆記") +
      '" placeholder="' +
      T("寫下這一頁的想法，或先反白內文來連結筆記…") +
      '"></textarea>' +
      B("plus", T("新增筆記"), "Notebook.finish()", "green") +
      "</div>" +
      pending.map((draft, k) => card(draft, -k - 1)).join("") +
      doc.notes.map(card).join("")
    );
  }
  function edit(i) {
    clearSuggestion();
    const note = doc.notes[i];
    if (note) {
      if (!edits.has(note)) edits.set(note, { value: note.t, i: note.i });
    } else {
      if (!picked.length) return;
      if (memo.value && Annotations.same(memo.ranges, picked)) {
        clearSelection();
        reveal(1);
        return focus($("#memo"));
      }
      let k = pending.findIndex((item) =>
        Annotations.same(item.ranges, picked),
      );
      if (k < 0) {
        pending.unshift({
          ranges: picked,
          color: chosenShade(),
        });
        k = 0;
      }
      i = -k - 1;
    }
    clearSelection();
    reveal(1);
    focus($("#note-edit-" + i));
  }
  function shade(i, n) {
    const draft = draftAt(i),
      el = $("#note-card-" + i);
    draft.color = shadeList[n];
    const mark = el.querySelector("mark");
    if (mark) mark.className = draft.color;
    el.querySelectorAll(".swatch").forEach((button, k) =>
      button.setAttribute("aria-pressed", k === n),
    );
  }
  function cancel(i) {
    if (i < 0) pending.splice(-i - 1, 1);
    else edits.delete(doc.notes[i]);
    refreshNotes();
  }
  // The draft stays until the note is stored. When that fails, the reader still
  // has the text in front of them, and saving again does not make a second note.
  async function finish(i) {
    const paper = doc,
      draft = i === undefined ? memo : draftAt(i),
      input = i === undefined ? $("#memo") : $("#note-edit-" + i),
      t = input.value.trim();
    if (!t) return focus(input);
    if (saving.has(draft)) return;
    const note = paper.notes[i],
      { ranges, color } = draft;
    if (ranges && !ranges.every((r) => Annotations.valid(paper, r)))
      return toast(T("文字已變動，請重新選取。"));
    const added = ranges
      ? { t, quote: Annotations.quote(ranges), i: ranges[0].i, ranges, color }
      : { t, i: draft.i ?? page };
    draft.value = input.value;
    saving.add(draft);
    input.readOnly = true;
    clearSelection();
    try {
      await Keeper.change(paper, (target) => {
        const row = note && target.notes[paper.notes.indexOf(note)];
        if (row) row.t = t;
        else target.notes.unshift({ ...added });
        if (color) Annotations.apply(target, ranges || row?.ranges, color);
      });
    } catch (error) {
      return toast(T("筆記還沒存好，內容留在編輯框裡。") + " " + error.message);
    } finally {
      saving.delete(draft);
      for (const [box, other] of fields)
        if (other === draft) box.readOnly = false;
    }
    if (paper === doc) {
      if (draft === memo) memo = {};
      pending = pending.filter((other) => other !== draft);
      if (edits.get(note) === draft) edits.delete(note);
      refreshInk();
      refreshNotes();
      if (!note && tab === 1) $("#side").scrollTop = 0;
    }
    toast(ranges ? T("已儲存筆記並標記選取文字") : T("已儲存筆記"));
  }
  return {
    open,
    stash,
    forget,
    capture,
    restore,
    html,
    suggest,
    detach,
    clearSuggestion,
    edit,
    shade,
    cancel,
    finish,
    // An open editor belongs to this entry, so it must not be replaced.
    holds: (note) => edits.has(note),
    linkedDrafts: () => (memo.value ? [memo, ...pending] : pending),
  };
})();
