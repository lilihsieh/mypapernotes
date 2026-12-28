// Saves the papers that are open in this tab. Nothing counts as saved before the
// database has confirmed it. What could not be saved stays here, with a message
// that does not go away, and can be tried again or downloaded.
const Keeper = (() => {
  const lines = new Map(),
    waiting = new WeakMap(),
    unsaved = new Map();
  // Saves of the same paper wait for each other.
  function queue(id, work) {
    const job = (lines.get(id) || Promise.resolve()).then(work),
      end = job
        .catch(() => {})
        .then(() => {
          if (lines.get(id) === end) lines.delete(id);
        });
    lines.set(id, end);
    return job;
  }
  // The paper as it can be read and changed here, or undefined when it is gone.
  async function open(id) {
    await lines.get(id);
    if (unsaved.has(id)) return unsaved.get(id).paper;
    const stored = await Catalog.read(db, id);
    if (!stored) return;
    // Without its PDF, a paper still has its text and notes.
    const paper = await MarginBackup.load(stored).catch(() => stored);
    Records.clean(paper);
    Versions.remember(paper);
    return paper;
  }
  async function joinOther(paper) {
    const stored = await Catalog.read(db, paper.id);
    if (!stored || stored.rev === paper.rev) return;
    Records.clean(stored);
    if (Versions.combine(paper, stored, Notebook.holds) && paper === doc)
      showJoined();
  }
  async function store(paper, change) {
    for (let round = 0; ; round++) {
      // Only what "change" does to a copy goes to the database first.
      const next = change
          ? {
              ...paper,
              notes: structuredClone(paper.notes),
              marks: structuredClone(paper.marks),
            }
          : paper,
        state = (change?.(next), Versions.picture(next));
      try {
        await Catalog.write(db, next);
        change?.(paper);
        paper.rev = next.rev;
        Versions.remember(paper, state);
        break;
      } catch (error) {
        if (error.code !== "CHANGED" || round > 4) throw error;
        await joinOther(paper);
      }
    }
    unsaved.delete(paper.id);
    show();
    Shelf.changed();
  }
  // Saves what was already changed in the paper. Tells whether that worked.
  function save(paper) {
    // A save that has not started yet takes this change along.
    if (waiting.has(paper)) return waiting.get(paper);
    const job = queue(paper.id, () => {
      waiting.delete(paper);
      return store(paper);
    }).then(
      () => true,
      (error) => {
        unsaved.set(paper.id, { paper, error });
        show();
        return false;
      },
    );
    waiting.set(paper, job);
    return job;
  }
  // For what a reader writes: the change only shows up in the paper once it is
  // stored. Otherwise this fails, and the text is still where it was written.
  const change = (paper, work) =>
    queue(paper.id, () => store(paper, work)).catch((error) => {
      throw Error(reason(error));
    });
  // Another tab saved this paper.
  const sync = (paper) =>
    queue(paper.id, () => joinOther(paper)).catch(() => {});

  const reason = ({ message }) =>
    T.known(message) ? message : T("無法完成儲存，請檢查瀏覽器空間。");
  function show() {
    $("#unsaved")?.remove();
    const [{ paper, error } = {}] = unsaved.values();
    if (!paper) return;
    const box = document.createElement("div"),
      gone = error.code === "DELETED";
    box.id = "unsaved";
    box.setAttribute("role", "alert");
    box.innerHTML =
      "<p><b>" +
      T("「{0}」有內容還沒存好", E(paper.title)) +
      "</b>" +
      E(reason(error)) +
      " " +
      (gone ? T("你剛才寫的內容可以先下載。") : T("請先不要關閉這個分頁。")) +
      '</p><div class="row">' +
      (gone ? "" : B("check", T("再試一次"), "Keeper.retry()", "green")) +
      B("download", T("下載筆記"), "Keeper.download()") +
      (gone ? B("x", "", "Keeper.drop()", "", T("關閉")) : "") +
      "</div>";
    document.body.append(box);
  }
  async function retry() {
    const [{ paper } = {}] = unsaved.values();
    if (!paper) return;
    // Browsers can lose the connection to their database.
    await connect().catch(() => {});
    if (await save(paper)) toast(T("已經存好了"));
  }
  const first = () => unsaved.values().next().value?.paper;
  function drop() {
    unsaved.delete(first()?.id);
    show();
  }
  return {
    open,
    save,
    change,
    sync,
    retry,
    drop,
    download: () => first() && exportNotes(first()),
    unsaved: () => unsaved.size,
  };
})();
