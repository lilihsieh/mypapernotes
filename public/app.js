const $ = (q) => document.querySelector(q),
  I = (n) => icons[n] || "",
  E = (s) =>
    String(s ?? "")
      // HTML has no place for this one, and the text would get shorter.
      .replaceAll("\0", "\u2060")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;"),
  B = (i, t, f, c = "", title = t.replace(/<[^>]+>/g, " ")) =>
    '<button class="' +
    c +
    '" title="' +
    E(title) +
    '" onclick="' +
    f +
    '">' +
    I(i) +
    t +
    "</button>";
document
  .querySelectorAll("[data-i]")
  .forEach((e) => e.insertAdjacentHTML("afterbegin", I(e.dataset.i)));
const d = $("dialog"),
  area = $("#scroll"),
  art = $("article"),
  pop = $("#pop"),
  upload = $("#upload");
let doc = null,
  db,
  tab = 0,
  size = 100,
  mode = 0,
  page = 0,
  selected = "",
  anchor = 0,
  timer,
  topic = readPreference("topic") || "",
  raw = false;
const narrow = () => innerWidth <= 1120,
  mobile = () => innerWidth <= 840,
  hidden = (s) => document.body.classList.contains("hide" + s);
function toggle(s) {
  const where = visiblePosition();
  document.body.classList.toggle("hide" + s);
  tools();
  restorePosition(where);
}
function layout() {
  beside = null;
  document.body.classList.remove("focus");
  document.body.classList.toggle("hideleft", narrow());
  document.body.classList.toggle("hideright", mobile());
  tools();
}
// Only the paper stays: the header and the panels go away until the reader
// wants them back. "beside" are the panels that were open before.
let beside = null;
function focusReading() {
  const where = visiblePosition(),
    { classList } = document.body,
    panels = ["hideleft", "hideright"];
  if (beside) {
    // A window that is narrow now has no room for them.
    const room = { hideleft: !narrow(), hideright: !mobile() };
    classList.remove("focus", ...beside.filter((name) => room[name]));
    beside = null;
  } else {
    beside = panels.filter((name) => !classList.contains(name));
    classList.add("focus", ...panels);
  }
  tools();
  restorePosition(where);
}
// An open window covers the whole page, so messages have to appear inside it.
const toastBox = $("#toast");
function toast(s) {
  clearTimeout(timer);
  (d.open ? d : document.body).append(toastBox);
  // Screen readers only read what changes in a box that is there.
  toastBox.hidden = false;
  toastBox.textContent = s;
  timer = setTimeout(() => (toastBox.hidden = true), 3000);
}
d.addEventListener("close", () => document.body.append(toastBox));
// Local file work can run alongside a model request. Each operation owns its
// node so an older page finishing cannot change the new page's percentage.
function localTask(id, label, host = $("#paperTasks")) {
  const node = document.createElement("div");
  const slot = "task-" + id;
  $("#" + slot)?.remove();
  node.id = slot;
  host.appendChild(node);
  const step = (text, value) => {
    if (!node.isConnected) return;
    node.innerHTML = workMeter(text, value, {
      estimated: value > 0 && value < 1,
    });
  };
  step(label, 0);
  return {
    step,
    stop: () => node.remove(),
    done(text) {
      if (!node.isConnected) return;
      step(text, 1);
      if (host !== $("#paperTasks")) $("#paperTasks").appendChild(node);
      setTimeout(() => node.remove(), 1550);
    },
  };
}
function modal(t, h) {
  d.className = "";
  d.innerHTML =
    '<div class="row spread"><h3>' +
    t +
    "</h3>" +
    B("x", "", "d.close()", "", T("關閉")) +
    "</div>" +
    h;
  d.showModal();
  // Browsers choose the first button, which closes the window.
  d.focus();
}
function store() {
  return db.transaction("docs").objectStore("docs");
}
// Tells whether the paper is stored. If not, Keeper shows what can be done.
const save = () => (db && doc ? Keeper.save(doc) : Promise.resolve(false));
// Another tab saved the same paper. Shows what came from there. The buttons in
// the notes count the entries, so they have to be drawn again as well.
function showJoined() {
  if (Shelf.isHome()) return;
  toast(T("另一個分頁也改過這篇論文，兩邊的內容已經合併。"));
  const where = visiblePosition();
  pop.hidden = true;
  if (raw) {
    tools();
    outline();
  } else {
    draw();
    restorePosition(where);
  }
  if (tab === 1) refreshNotes();
  else if (tab === 0 || aiShowAsk) refreshAssistant();
}
async function connect(blocked = () => {}) {
  const last = readPreference("current"),
    next = await Catalog.open(last === null ? null : Number(last), () => {
      blocked();
      Shelf.message(T("請先關閉其他開著舊版網站的分頁，論文會自動載入。"));
    });
  next.onversionchange = () => {
    next.close();
    toast(T("網站已更新，請重新整理這個分頁。"));
  };
  db?.close();
  db = next;
}
async function startLibrary() {
  // The papers wait for the scripts after this one, which are needed at once.
  // The database is often faster than they are.
  const scripts = new Promise((ready) =>
    document.addEventListener("DOMContentLoaded", ready),
  );
  Shelf.init();
  translationLanguage = Translation.language(
    readPreference("margin.translationLanguage"),
  );
  updateProfileTitle();
  aiLabel();
  let work;
  const loading = setTimeout(() => {
    work = localTask("startup", T("載入我的論文"));
  }, 180);
  try {
    await scripts;
    // Nothing is being loaded while another tab has to be closed first.
    await connect(() => {
      clearTimeout(loading);
      work?.stop();
    });
    if (readPreference("current") === "0") savePreference("current", "");
    await adoptWorks();
    await Shelf.refresh();
    clearTimeout(loading);
    work?.done(T("論文已就緒"));
    // The paper that was open when the language changed.
    const reading = Number(readPreference("margin.reopen", "sessionStorage"));
    if (reading) {
      sessionStorage.removeItem("margin.reopen");
      loadDoc(reading);
    }
    repairLibrary();
  } catch {
    clearTimeout(loading);
    work?.stop();
    Shelf.message(
      T("無法開啟存在這台裝置的論文。請使用一般瀏覽器分頁並允許網站儲存資料。"),
      true,
    );
  }
  if (new URLSearchParams(location.search).get("gemini") === "1" && !d.open)
    settingsAI();
}
queueMicrotask(startLibrary);
// Until the second version, this setting told which published work a PDF is. It
// was in no backup, and stayed when a paper was removed.
async function adoptWorks() {
  const works = readPreference("margin.works");
  if (!works) return;
  try {
    await Catalog.adopt(db, JSON.parse(works));
  } catch (error) {
    // Without space in the database, it is tried again next time.
    if (!(error instanceof SyntaxError)) return;
  }
  savePreference("margin.works", "");
}
// Only Safari stored wrong PDFs, and only until this version.
async function repairLibrary() {
  if (!/^Apple/.test(navigator.vendor) || readPreference("margin.filesChecked"))
    return;
  try {
    const count = await navigator.locks.request("margin-repair", () =>
      MarginBackup.repair(db),
    );
    savePreference("margin.filesChecked", "1");
    if (count) toast(T("已修復 {0} 篇論文的 PDF 檔案。", count));
  } catch {}
}

const speaker = ParagraphSpeech.create({
  engine: window.speechSynthesis,
  fallback: localAudio(),
  Utterance: window.SpeechSynthesisUtterance,
  initialRate: Number(readPreference("margin.speechRate")),
  changed: showPlayback,
  failed: toast,
});
function listenTo(button) {
  const key = button.dataset.speak;
  const translated = button.dataset.layer === "2";
  const block = flow.blocks.get(key);
  if (!block) return;
  const current = speaker.current;
  if (current?.key === key && current.translated === translated)
    return speaker.toggle();
  const text = translated ? translatedParagraph(block) : block.source;
  speaker.start(key, text, translated, translationLanguage);
}
function changeSpeechRate(value) {
  speaker.setRate(Number(value));
  savePreference("margin.speechRate", value);
}
const playState = (state) =>
  ({
    playing: ["pause", T("暫停朗讀")],
    loading: ["pause", T("暫停朗讀")],
    paused: ["play", T("繼續朗讀")],
    ended: ["play", T("重新朗讀")],
  })[state];
function updateSpeechButtons() {
  const current = speaker.current;
  const enabled = current && current.state !== "ended";
  const selected = enabled
    ? '[data-speak="' +
      current.key +
      '"][data-layer="' +
      (current.translated ? 2 : 1) +
      '"]'
    : "";
  for (const b of art.querySelectorAll(
    "[data-speaking]" + (selected ? ", " + selected : ""),
  )) {
    const on = enabled && b.matches(selected);
    const [icon, label] = on
      ? playState(current.state)
      : ["speaker", b.dataset.layer === "2" ? T("朗讀譯文") : T("朗讀原文")];
    b.toggleAttribute("data-speaking", !!on);
    b.title = label;
    b.setAttribute("aria-label", label);
    b.innerHTML = I(icon);
  }
}
function syncSpeech() {
  const current = speaker.current;
  if (!current) return;
  const block = flow?.blocks.get(current.key);
  if (
    raw ||
    !block ||
    (current.translated &&
      !art.querySelector(
        '[data-speak="' + current.key + '"][data-layer="2"]',
      )) ||
    ParagraphSpeech.clean(
      current.translated ? translatedParagraph(block) : block.source,
    ) !== current.text
  )
    return speaker.stop();
  updateSpeechButtons();
}
function showPlayback(state) {
  const panel = $("#readPlayer");
  if (!state) {
    panel.hidden = true;
    delete panel.dataset.status;
    updateSpeechButtons();
    return;
  }
  const { key, translated, rate, percent } = state;
  const id = key + "-" + translated + "-" + state.state;
  if (panel.dataset.status !== id) {
    panel.dataset.status = id;
    const label = {
      playing: translated ? T("正在朗讀譯文") : T("正在朗讀原文"),
      loading: T("準備朗讀"),
      paused: T("已暫停"),
      ended: T("朗讀完成"),
    }[state.state];
    const [icon, action] = playState(state.state);
    const button = $("#readToggle");
    button.innerHTML = I(icon);
    button.title = action;
    button.setAttribute("aria-label", action);
    $("#readStatus").textContent = label;
    $("#readStatus").title = state.offline
      ? T("使用本機備用語音")
      : T("使用裝置內建語音");
    $("#readTrack").setAttribute("aria-label", label);
    $("#readRate").value = String(rate);
    panel.hidden = false;
    updateSpeechButtons();
  }
  $("#readProgress").textContent = percent + "%";
  $("#readTrack").setAttribute("aria-valuenow", percent);
  $("#readFill").style.width = percent + "%";
}
$("#readRate").innerHTML = ParagraphSpeech.rates
  .map((v) => '<option value="' + v + '">' + v + "×</option>")
  .join("");
window.addEventListener("pagehide", () => {
  speaker.stop();
  if (!Shelf.isHome()) Notebook.stash();
});
// The browser asks before it closes a page with something that is not saved.
window.addEventListener("beforeunload", (e) => {
  if (!Keeper.unsaved()) return;
  e.preventDefault();
  e.returnValue = true;
});

// "reader" is the PDF of the paper, when it was opened to import it.
function openDoc(obj, reader) {
  if (doc && !Shelf.isHome()) Notebook.stash();
  Shelf.enterReader(obj.id);
  obj.lastOpened = Date.now();
  if (db)
    Catalog.place(db, obj.id, { lastOpened: obj.lastOpened }).catch(() =>
      toast(T("無法更新最近閱讀的紀錄。")),
    );
  speaker.stop();
  $("#task-index")?.remove();
  $("#task-render")?.remove();
  clearTranslationQueue();
  panelPage.clear();
  if (aiJob) stopAI();
  aiEnabled = Gemini.active();
  aiDraft = "";
  aiError = "";
  aiShowAsk = true;
  area.scrollTop = 0;
  doc = obj;
  Notebook.open();
  clearSelection();
  const migrated = Annotations.migrate(doc);
  if (migrated.changed) save();
  if (migrated.ambiguous)
    toast(T("有重複的舊標記，請到「筆記」點「選擇位置」。"));
  byPage = false;
  openedTranslations.clear();
  foldedTranslations.clear();
  pinnedHeading = null;
  activeHeading = doc.sections?.length ? 0 : -1;
  rawPosition = null;
  size = typeSettings.size;
  PaperFile.open(doc, reader);
  Figures.open(doc);
  savePreference("current", doc.id);
  Study.opened(doc.id);
  page = doc.pos || 0;
  mode = !Object.keys(doc.paragraphTranslations || {}).length ? 1 : 0;
  raw = false;
  tab = 0;
  d.close();
  layout();
  $("#crumb").textContent = doc.title;
  draw();
  side();
  if (page) jump(page, false);
  else rest();
  indexOlderPaper(doc);
  aiOpen();
}
function readingNavigation() {
  if (raw || byPage) {
    return (
      "<div class=row>" +
      B("chevron-left", "", "jump(page-1)", "", T("上一頁")) +
      '<input aria-label="' +
      T("頁碼") +
      '" value="' +
      (page + 1) +
      '" onchange="jump(+this.value-1)"> &nbsp;/ ' +
      doc.parts.length +
      B("chevron-right", "", "jump(page+1)", "", T("下一頁")) +
      "</div>"
    );
  }
  if (!sections().length)
    return '<div class="section-current">' + T("全文") + "</div>";
  const k = Math.max(0, activeHeading);
  const title = E(sections()[k]?.title || T("全文"));
  return (
    '<div class="row section-nav">' +
    B("chevron-left", "", "stepSection(-1)", "", T("上一節")) +
    '<button class="section-current" title="' +
    title +
    '" aria-label="' +
    T("章節目錄") +
    '" onclick="sectionList()"><span>' +
    title +
    "</span>" +
    I("chevron-down") +
    '</button><button title="' +
    T("下一節") +
    '" aria-label="' +
    T("下一節") +
    '" onclick="stepSection(1)" ' +
    (k >= sections().length - 1 ? "disabled" : "") +
    ">" +
    I("chevron-right") +
    "</button></div>"
  );
}
function stepSection(dir) {
  const next = activeHeading + dir;
  if (next < 0) jump(0, false);
  else goSection(next);
}
function sectionList() {
  modal(
    T("章節"),
    '<div class="section-list">' +
      sections()
        .map((r, k) =>
          B(
            "",
            E(r.title),
            "goSection(" + k + ")",
            k === activeHeading ? "active" : "",
          ),
        )
        .join("") +
      "</div>",
  );
}

function tools() {
  $("#tools").innerHTML =
    (hidden("left")
      ? B("panel-left", "", "toggle(&quot;left&quot;)", "", T("大綱"))
      : "") +
    readingNavigation() +
    '<span class="divider wide"></span><div class="row wide">' +
    B("minus", "", "zoom(-10)", "", T("縮小")) +
    B("", size + "%", "zoom(100-size)") +
    B("plus", "", "zoom(10)", "", T("放大")) +
    '</div><button id=typeButton class=type-button title="' +
    T("閱讀排版 · 行距與字距") +
    '" aria-label="' +
    T("閱讀排版 · 行距與字距") +
    '" aria-haspopup=dialog onclick="typePanel()">Aa</button><div class=push></div>' +
    B(
      "languages",
      raw ? "PDF" : mode ? T("原文") : T("雙語"),
      "modes()",
      mode && !raw ? "" : "active",
    ) +
    B("search", "", "findText()", "", T("搜尋")) +
    B(
      "bookmark",
      "",
      "bookmark()",
      doc.saved.includes(page) ? "active" : "",
      T("加入書籤"),
    ) +
    B(
      "focus",
      "",
      "focusReading()",
      "focus-button" + (beside ? " active" : ""),
      beside ? T("結束專心閱讀") : T("專心閱讀"),
    ) +
    B("panel-right", "", "toggle(&quot;right&quot;)", "", T("研究工具"));
}
const papers = { white: T("白色"), cream: T("米色"), night: T("夜間") };
const defaults = { size: 100, lines: 1.9, tracking: 2, paper: "white" };
const typeSettings = { ...defaults };
const limits = {
  size: [80, 160, 10],
  lines: [1.3, 2.6, 0.1],
  tracking: [0, 18, 1],
};
try {
  const saved = JSON.parse(readPreference("margin.appearance"));
  for (const [key, [min, max]] of Object.entries(limits)) {
    if (Number.isFinite(saved?.[key]) && saved[key] >= min && saved[key] <= max)
      typeSettings[key] = saved[key];
  }
  if (Object.hasOwn(papers, saved?.paper ?? ""))
    typeSettings.paper = saved.paper;
} catch {}
size = typeSettings.size;
function applyType() {
  art.style.fontSize = size * 0.17 + "px";
  art.style.width = raw ? size + "%" : "";
  art.style.setProperty("--leading", String(typeSettings.lines));
  art.style.setProperty("--tracking", typeSettings.tracking / 100 + "em");
  document.body.dataset.paper = typeSettings.paper;
}
function measure(key) {
  const n = typeSettings[key];
  return key === "lines" ? T("{0} 倍", n.toFixed(1)) : n + "%";
}
function setType(key, value) {
  const [min, max] = limits[key];
  if (raw) return;
  // The same words stay on screen when all of the text above them moves.
  const where = visiblePosition();
  typeSettings[key] = Math.min(max, Math.max(min, +value));
  size = typeSettings.size;
  applyType();
  restorePosition(where);
  savePreference("margin.appearance", JSON.stringify(typeSettings));
  if ($("#reading-" + key)) {
    $("#reading-" + key).value = typeSettings[key];
    $("#output-" + key).textContent = measure(key);
    $("#reading-" + key).setAttribute("aria-valuetext", measure(key));
  }
  if (key === "size") tools();
}
function setPaper(name) {
  typeSettings.paper = name;
  applyType();
  savePreference("margin.appearance", JSON.stringify(typeSettings));
  for (const button of d.querySelectorAll(".paper-choice"))
    button.setAttribute("aria-pressed", button.dataset.paper === name);
}
function resetType() {
  for (const key of Object.keys(limits)) setType(key, defaults[key]);
  setPaper(defaults.paper);
}
function typePanel() {
  const pos = $("#typeButton").getBoundingClientRect();
  const rows = Object.entries({
    size: T("字級"),
    lines: T("行距"),
    tracking: T("字距"),
  })
    .map(([key, label]) => {
      const [min, max, step] = limits[key];
      return (
        '<label class="type-row" for="reading-' +
        key +
        '"><span>' +
        label +
        '</span><input type="range" id="reading-' +
        key +
        '" min="' +
        min +
        '" max="' +
        max +
        '" step="' +
        step +
        '" value="' +
        typeSettings[key] +
        '" aria-label="' +
        label +
        '" aria-valuetext="' +
        measure(key) +
        '" oninput="setType(&quot;' +
        key +
        '&quot;,this.value)"><output id="output-' +
        key +
        '" for="reading-' +
        key +
        '">' +
        measure(key) +
        "</output></label>"
      );
    })
    .join("");
  const look =
    '<div class="type-row paper-row"><span id="paperLabel">' +
    T("紙張") +
    '</span><div role="group" aria-labelledby="paperLabel">' +
    Object.entries(papers)
      .map(
        ([name, label]) =>
          '<button type="button" class="paper-choice" data-paper="' +
          name +
          '" aria-pressed="' +
          (name === typeSettings.paper) +
          '" onclick="setPaper(this.dataset.paper)"><i>Aa</i>' +
          label +
          "</button>",
      )
      .join("") +
    "</div></div>" +
    B(
      "focus",
      beside ? T("結束專心閱讀") : T("專心閱讀"),
      "d.close();focusReading()",
      "focus-choice",
      T("只留下文章，按 Esc 就會結束"),
    );
  modal(
    T("閱讀排版"),
    raw
      ? '<p class="fixed-note">' +
          T("PDF 保留原始排版。切換到原文即可調整行距和字距。") +
          "</p>" +
          B(
            "book-open",
            T("切換到原文"),
            "switchMode(1);typePanel()",
            "green",
          ) +
          look
      : rows +
          look +
          '<div class="row spread type-footer">' +
          B("", T("恢復預設"), "resetType()", "muted") +
          B("check", T("完成"), "d.close()", "green") +
          "</div>",
  );
  d.className = "type-settings";
  const width = d.offsetWidth;
  d.style.setProperty(
    "--type-x",
    Math.max(8, Math.min(pos.right - width + 20, innerWidth - width - 8)) +
      "px",
  );
  d.style.setProperty(
    "--type-y",
    Math.max(8, Math.min(pos.bottom + 8, innerHeight - d.offsetHeight - 8)) +
      "px",
  );
}
d.addEventListener("click", (e) => {
  if (e.target !== d || !d.classList.contains("type-settings")) return;
  const r = d.getBoundingClientRect();
  if (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  )
    d.close();
});
function zoom(n) {
  if (raw) {
    size = Math.min(160, Math.max(80, size + n));
    applyType();
    tools();
  } else setType("size", size + n);
}

let activeHeading = -1,
  byPage = false,
  indexing = null,
  rawPosition = null,
  pinnedHeading = null;
// The names in an abstract stand in the text, and not in the outline.
const sections = () =>
  PaperOutline.bodySections(doc.sections || [], doc.layouts).filter(
    (h) => !h.quiet,
  );
async function indexOlderPaper(paper) {
  if (!paper.id || paper.sectionVersion === PaperOutline.version) return;
  indexing = paper;
  const work = localTask("index", T("準備辨識章節"));
  outline();
  try {
    const read = async (reader, pdf) => {
      const found = await PaperOutline.read(
        reader,
        paper.parts,
        (i) => {
          if (paper !== doc) throw new Error("Paper changed");
          work.step(
            i === reader.numPages
              ? T("整理段落與小標")
              : T("辨識章節 · {0} / {1}", i + 1, reader.numPages),
            0.06 + (0.86 * i) / reader.numPages,
          );
        },
        pdf.signs,
      );
      if (pdf.incomplete) throw new Error("Signs are missing");
      return found;
    };
    const result = paper.file
      ? await PaperFile.use(paper, read)
      : { sections: [], parts: [] };
    if (paper !== doc) return;
    // Pages that lacked signs have their whole text now.
    let fuller = false;
    for (const [i, part] of result.parts.entries()) {
      if (part[1] === paper.parts[i][1] || paper.ocrPages?.[i]) continue;
      const before = paper.parts[i][1];
      paper.parts[i][1] = part[1];
      Annotations.follow(paper, i, before);
      fuller = true;
    }
    if (fuller) Records.clean(paper);
    if (!Study.known(paper.id)) {
      Object.assign(paper, PaperOutline.renamed(paper, result));
      $("#crumb").textContent = paper.title;
    }
    // Keep OCR lines that may have completed while the file was being indexed.
    const recognized =
      paper.sections?.filter((x) => paper.ocrPages?.[x.i]) || [];
    paper.sections = [
      ...result.sections.filter((x) => !recognized.some((y) => y.i === x.i)),
      ...recognized,
    ].sort((a, b) => a.i - b.i || a.s - b.s);
    paper.layouts = paper.parts.map(
      (part, i) =>
        (paper.ocrPages?.[i] && {
          ...(paper.layouts?.[i] || {}),
          publication: PaperOutline.layoutFor(
            PaperOutline.plain(part[1]),
            i,
            paper.sections,
          ).publication,
        }) ||
        result.layouts?.[i] ||
        PaperOutline.layoutFor(PaperOutline.plain(part[1]), i, paper.sections),
    );
    paper.sections = PaperOutline.bodySections(paper.sections, paper.layouts);
    paper.sectionVersion = PaperOutline.version;
    save();
    work.done(T("章節整理完成"));
  } catch {
    work.stop();
    if (paper === doc)
      paper.sections = paper.parts.flatMap((p, i) =>
        PaperOutline.ocr([], i, p[1]),
      );
  } finally {
    if (indexing === paper) indexing = null;
    if (paper === doc) {
      if (!raw) {
        const where = visiblePosition();
        draw();
        restorePosition(where);
      }
      activeHeading = currentHeading();
      tools();
      outline();
    }
  }
}
function chooseOutline(pages) {
  const where = visiblePosition(),
    wasRaw = raw;
  if (raw && !pages) {
    raw = false;
    size = typeSettings.size;
  }
  byPage = pages;
  pinnedHeading = null;
  clearSelection();
  if (!raw) {
    draw();
    if (wasRaw) jump(page, false);
    else restorePosition(where);
    activeHeading = currentHeading();
  }
  tools();
  outline();
  $("nav .nav-switch .selected")?.focus({ preventScroll: true });
}
function currentHeading() {
  let best = -1;
  const edge = area.getBoundingClientRect().top + 52;
  if (
    pinnedHeading &&
    pinnedHeading.i === page &&
    Math.abs(area.scrollTop - pinnedHeading.offset) < 2
  )
    return pinnedHeading.k;
  pinnedHeading = null;
  const canvas = raw && art.querySelector("canvas")?.getBoundingClientRect();
  for (const [k, row] of sections().entries()) {
    if (row.i > page) break;
    if (row.i < page) {
      best = k;
      continue;
    }
    const marker = raw ? null : $("#section" + k);
    const top =
      raw && canvas
        ? canvas.top + (row.y ?? 0) * canvas.height
        : marker?.getBoundingClientRect().top;
    if (
      (top != null && top <= edge) ||
      (top == null && (best < 0 || sections()[best].i < page))
    )
      best = k;
  }
  if (best < 0 && sections()[0]?.i === page) best = 0;
  return best;
}
function trackHeading() {
  if (!sections().length) return;
  const next = currentHeading();
  if (next === activeHeading) return;
  activeHeading = next;
  if (!byPage && !raw) {
    tools();
    const prev = $("nav .chapter.active");
    prev?.classList.remove("active");
    prev?.removeAttribute("aria-current");
    const now = $("#chapter" + next);
    now?.classList.add("active");
    now?.setAttribute("aria-current", "location");
    keepVisible(now);
  }
}
function keepVisible(el) {
  if (!el || hidden("left")) return;
  const nav = $("nav"),
    r = nav.getBoundingClientRect(),
    t = el.getBoundingClientRect();
  const top = r.top + ($(".nav-switch")?.offsetHeight || 0);
  if (t.top < top) nav.scrollTop -= top - t.top + 4;
  if (t.bottom > r.bottom) nav.scrollTop += t.bottom - r.bottom + 6;
}
function goSection(k) {
  const row = sections()[k];
  if (!row) return;
  jump(row.i, false);
  activeHeading = k;
  if (raw) rawPosition = { i: row.i, y: row.y || 0, k };
  else {
    const el = $("#section" + k);
    if (el) {
      area.scrollTop +=
        el.getBoundingClientRect().top - area.getBoundingClientRect().top - 22;
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
    }
  }
  if (!raw) pinnedHeading = { k, i: row.i, offset: area.scrollTop };
  tools();
  outline();
}
function outline() {
  const nav = $("nav"),
    scroll = nav.scrollTop;
  const chapters = sections().length,
    pages = byPage || raw;
  const tabs =
    '<div class="nav-switch"><button onclick="chooseOutline(false)" aria-pressed="' +
    !pages +
    '" class="' +
    (!pages ? "selected" : "") +
    '">' +
    T("章節") +
    '</button><button onclick="chooseOutline(true)" aria-pressed="' +
    pages +
    '" class="' +
    (pages ? "selected" : "") +
    '">' +
    T("頁面") +
    "</button></div>";
  const entries = !pages
    ? chapters
      ? sections()
          .map(
            (row, k) =>
              '<button class="chapter ' +
              (k === activeHeading ? "active" : "") +
              '" id="chapter' +
              k +
              '" style="--depth:' +
              Math.min(3, row.depth) +
              '" onclick="goSection(' +
              k +
              ')" title="' +
              E(row.title) +
              '" ' +
              (k === activeHeading ? 'aria-current="location"' : "") +
              '><span class="chapter-title">' +
              E(row.title) +
              "</span></button>",
          )
          .join("")
      : B("book-open", T("全文"), "jump(0,false)", "active")
    : doc.parts
        .map((_, i) =>
          B("", E(pageName(i)), "jump(" + i + ")", i === page ? "active" : ""),
        )
        .join("");
  nav.innerHTML =
    tabs +
    (!chapters && !pages
      ? '<small class="toc-hint">' +
        (indexing === doc
          ? T("正在辨識章節…")
          : T("未辨識到章節小標，已連續顯示全文。")) +
        "</small>"
      : "") +
    entries +
    (!pages && doc.layouts?.some((l) => l?.pieces?.some((p) => p.k === "note"))
      ? B("list", T("註腳"), "openNotes()", "show-publication")
      : "") +
    (!raw && doc.layouts?.some((l) => l?.publication?.length)
      ? B("file-text", T("出版資訊"), "openPublication()", "show-publication")
      : "") +
    "<hr>" +
    B(
      "bookmark",
      T("書籤") + "<span>" + doc.saved.length + "</span>",
      "bookmarks()",
    ) +
    (db ? Study.readerButton() : "") +
    (db ? B("folder-plus", T("管理資料夾"), "Shelf.manageCurrent()") : "") +
    B("network", T("找相關論文"), "Finder.open('paper:' + doc.id)") +
    B("quote", T("引用這篇論文"), "cite()") +
    B("settings-2", T("研究方向"), "profileSettings('topic')");
  nav.scrollTop = scroll;
  keepVisible(nav.querySelector("button.active"));
  $("#bottom").innerHTML =
    '<div class="row spread"><small>' +
    T("閱讀進度") +
    "</small><b class=accent id=readingPercent></b></div><div class=progress><div id=readingBar></div></div>";
  readingProgress();
}
// Keep a page coordinate on every source slice without making it a visual
// boundary. This also lets notes and Research Card citations use PDF offsets.
let flow = null;
const openedTranslations = new Set(),
  foldedTranslations = new Set();
// While many pieces of text are drawn, the marks are looked up only once.
let inkPlaces = null;
function drawingInk(draw) {
  inkPlaces = Annotations.places(doc);
  try {
    return draw();
  } finally {
    inkPlaces = null;
  }
}
// How the letters of a page are shown: raised signs, spaces that are none, and
// hyphens where a word went on in the next line. The letters themselves stay
// those of the page, because notes, marks and quotes count them.
const looks = new WeakMap();
function dressing(i) {
  const layout = doc.layouts?.[i],
    text = doc.parts[i][1];
  if (!layout?.pieces) return;
  let spots = looks.get(layout);
  if (!spots) {
    const notes = noteSigns(i);
    spots = [
      ...(layout.strong || []).map(([s, e]) => ({ s, e, tag: "b" })),
      ...(layout.glue || []).map((s) => ({ s, e: s + 1, tag: "gone" })),
      ...(layout.hyphens || []).map((s) => ({ s, e: s, tag: "hyphen" })),
      ...(layout.signs || []).map(([s, e, way]) => ({
        s,
        e,
        tag: way > 0 ? "sup" : "sub",
        note: way > 0 && notes(s, e),
      })),
    ].sort((a, b) => a.s - b.s || a.e - b.e);
    looks.set(layout, spots);
  }
  if (!spots.length) return;
  return (a, b) => {
    const near = spots.filter(({ s, e }) => s <= b && e >= a),
      edges = [...new Set([a, b, ...near.flatMap(({ s, e }) => [s, e])])]
        .filter((n) => n >= a && n <= b)
        .sort((x, y) => x - y);
    let html = "";
    for (const [n, from] of edges.entries()) {
      // A hyphen stands behind the last letter of its line.
      if (n && near.some((p) => p.tag === "hyphen" && p.s === from))
        html += '<span class="hyphen"></span>';
      if (from === b) break;
      const to = edges[n + 1],
        here = (...tags) =>
          near.find((p) => tags.includes(p.tag) && p.s <= from && p.e >= to);
      let words = E(text.slice(from, to));
      if (here("gone")) {
        html += '<span class="gone">' + words + "</span>";
        continue;
      }
      const sign = here("sup", "sub");
      if (sign?.note)
        words =
          '<sup class="note-sign" role="button" tabindex="0" data-note="' +
          sign.note +
          '" title="' +
          T("看註腳") +
          '">' +
          words +
          "</sup>";
      else if (sign)
        words = "<" + sign.tag + ">" + words + "</" + sign.tag + ">";
      html += here("b") ? "<b>" + words + "</b>" : words;
    }
    return html;
  };
}
// Which raised numbers of a page lead to its footnotes. An exponent does not.
const noteMark = /^\s*(?:\d{1,3}|[*∗⋆†‡§¶]+)/;
function noteSigns(i) {
  const own = flow?.notes.filter((r) => r.i === i) || [],
    text = doc.parts[i][1],
    keys = new Map();
  for (const r of own) {
    const sign = r.text.match(noteMark)?.[0];
    if (sign && r.join === undefined && !keys.has(sign)) keys.set(sign, r.key);
  }
  return (s, e) => {
    const key = keys.get(text.slice(s, e).trim());
    if (!key || own.some((r) => r.s <= s && s < r.e)) return;
    const before = text.slice(Math.max(0, s - 4), s).trimEnd();
    return /(?:\d|(?<!\p{L})\p{L})$/u.test(before) ? undefined : key;
  };
}
function inkFor(i, layer, block, s = 0, e) {
  const text = Annotations.textOf(doc, { i, layer, block }),
    placesOf = inkPlaces || Annotations.places(doc);
  return Annotations.paint(
    text,
    placesOf(i, layer, block),
    E,
    layer === 1 ? dressing(i) : undefined,
  )(s, e ?? text.length);
}
function rootText(i, layer, s, e, attributes = "", block) {
  return (
    '<span data-p="' +
    i +
    '" data-text="' +
    layer +
    '" data-start="' +
    s +
    '" data-end="' +
    e +
    '" ' +
    (block ? 'data-block="' + E(block) + '" ' : "") +
    attributes +
    ">" +
    inkFor(i, layer, block, s, e) +
    "</span>"
  );
}
function listenButton(key, translation = false) {
  const label = translation ? T("朗讀譯文") : T("朗讀原文");
  return (
    '<button class="para-speak" type="button" data-speak="' +
    key +
    '" data-layer="' +
    (translation ? 2 : 1) +
    '" title="' +
    label +
    '" aria-label="' +
    label +
    '" onclick="listenTo(this)">' +
    I("speaker") +
    "</button>"
  );
}
function translatedText(i, text, key, voiceKey) {
  const language = Translation.language(
    doc.paragraphTranslations?.[key]?.targetLanguage,
  );
  return (
    '<div class="zh"><div class="paper-text translation" lang="' +
    language +
    '" dir="auto">' +
    rootText(i, 2, 0, text.length, "", key) +
    "</div>" +
    (voiceKey ? listenButton(voiceKey, true) : "") +
    "</div>"
  );
}
function legacyTranslation(i) {
  const text = doc.parts[i][2];
  const old = doc.translationDrafts?.["p" + i]?.outputs?.join("\n\n");
  if (!byPage || (!text && !old)) return "";
  return (
    '<details class="prior-translation" id="prior-' +
    i +
    '"><summary>' +
    I("languages") +
    T("舊版譯文") +
    "</summary>" +
    (text ? translatedText(i, text) : "") +
    (old
      ? '<div class="zh">' + T("先前完成的部分譯文\n{0}", E(old)) + "</div>"
      : "") +
    "</details>"
  );
}
// The names of pages are stored in English.
function pageName(i, paper = doc) {
  const name = paper.parts[i]?.[0] || "",
    n = name.match(/^Page (\d+)$/)?.[1];
  return n && !english ? T("第 {0} 頁", n) : name;
}
function openNotes() {
  if (narrow()) document.body.classList.add("hideleft");
  $("#footnotes")?.scrollIntoView({ block: "start" });
}
function openPublication() {
  const details = $("#publication");
  if (!details) return;
  if (narrow()) document.body.classList.add("hideleft");
  details.open = true;
  details.scrollIntoView({ block: "start" });
  details.querySelector("summary").focus({ preventScroll: true });
}
// Opens the closed parts of the article that something stands in.
function openAround(node) {
  let part = node?.closest("details");
  while (part) {
    part.open = true;
    part = part.parentElement.closest("details");
  }
}
function paragraphControls(r) {
  return (
    listenButton(r.key) +
    '<div class="para-panel" data-panel="' +
    r.key +
    '" data-piece="' +
    r.i +
    '" id="translation-' +
    r.key +
    (r.last ? "" : "-part-" + r.i) +
    '">' +
    paragraphPanel(r.key, r.i) +
    "</div>"
  );
}
function publicationHTML() {
  if (!flow.publication.length) return "";
  return (
    '<details id="publication"><summary>' +
    I("file-text") +
    T("出版資訊") +
    "<span>" +
    T("{0} 項", flow.publication.length) +
    "</span>" +
    I("chevron-down") +
    '</summary><div class="publication-body">' +
    flow.publication
      .map(
        (r) =>
          '<div class="reader-paragraph" data-paragraph="' +
          r.key +
          '"><p class="body-copy">' +
          rootText(r.i, 1, r.s, r.e) +
          "</p>" +
          paragraphControls(r) +
          "</div>",
      )
      .join("") +
    "</div></details>"
  );
}
// A paragraph, title or note with what belongs to it at the side.
function paragraphHTML(rows, atom, look = "") {
  let html =
    '<div class="reader-paragraph' +
    look +
    '" data-paragraph="' +
    rows[0].key +
    '"><p class="body-copy">';
  for (const [n, r] of rows.entries())
    html += (n && r.join ? r.join : "") + atom(r);
  return html + "</p>" + paragraphControls(rows.at(-1)) + "</div>";
}
function figureHTML({ i, f, captions, labels }, atom, marker) {
  const { k } = doc.layouts[i].figures?.[f] || {},
    words = labels.map(atom).join(" "),
    name = (captions[0] || labels[0])?.text.slice(0, 90) || "",
    picture = Figures.place(i, f, name);
  if (k === "formula")
    return (
      '<div class="paper-formula' +
      (picture ? "" : " no-picture") +
      '" ' +
      marker +
      ">" +
      picture +
      '<span class="formula-words">' +
      words +
      "</span></div>"
    );
  return (
    '<figure class="paper-figure' +
    (picture ? "" : " no-picture") +
    '" ' +
    marker +
    ">" +
    picture +
    (captions.length
      ? "<figcaption>" +
        captions.map((r) => paragraphHTML([r], atom)).join("") +
        "</figcaption>"
      : "") +
    (words
      ? '<details class="figure-text"' +
        (picture ? "" : " open") +
        "><summary>" +
        T("圖表裡的文字") +
        I("chevron-down") +
        "</summary><p>" +
        words +
        "</p></details>"
      : "") +
    "</figure>"
  );
}
function notesHTML(rows, atom) {
  const notes = [];
  for (const r of rows)
    if (r.join === undefined || !notes.length) notes.push([r]);
    else notes.at(-1).push(r);
  return notes
    .map((rows) => {
      const back = B(
        "arrow-up-right",
        "",
        "leaveNote('" + rows[0].key + "')",
        "note-back",
        T("回到內文"),
      );
      return paragraphHTML(
        rows,
        (r) => atom(r) + (r === rows.at(-1) ? back : ""),
        " note",
      );
    })
    .join("");
}
function renderFlow() {
  const pageAttrs = (i) => 'id="p' + i + '" data-page-start="' + i + '"';
  let html = '<div class="paper-text paper-flow">',
    next = 0,
    at = -1;
  // Every page has a mark where it begins, in the order of the pages. A page
  // with nothing of the article in it shares the place of the next one.
  const passed = (to) => {
    let marks = "";
    while (!byPage && next < to)
      marks += '<span class="paper-anchor" ' + pageAttrs(next++) + "></span>";
    return marks;
  };
  const begin = (i) => {
    if (byPage || i < next) return ["", ""];
    const before = passed(i);
    next = i + 1;
    return [before, pageAttrs(i)];
  };
  const atom = (r) => {
    const [before, marker] = begin(r.i);
    return before + rootText(r.i, 1, r.s, r.e, marker);
  };
  const running = (i, s, e) =>
    s < e ? '<div class="running-copy">' + rootText(i, 1, s, e) + "</div>" : "";
  const leave = () => {
    if (at < 0) return;
    const layout = doc.layouts?.[at];
    if (layout?.end && !layout.pieces)
      html += running(at, layout.end, doc.parts[at][1].length);
    html += legacyTranslation(at);
  };
  const draw = (unit) => {
    const { kind, i, row, rows } = unit;
    if (kind === "page") {
      leave();
      at = i;
      html +=
        "<h2 " +
        pageAttrs(i) +
        ' class="page-label">' +
        E(pageName(i)) +
        (doc.ocrPages?.[i]
          ? "<span class=tag>" + T("OCR · 請核對掃描原圖") + "</span>"
          : "") +
        "</h2>";
      const layout = doc.layouts?.[i];
      if (layout?.start && !layout.pieces) html += running(i, 0, layout.start);
    } else if (kind === "running") html += running(i, row.s, row.e);
    else if (kind === "title")
      html += "<h1>" + rows.map(atom).join(" ") + "</h1>";
    else if (kind === "byline")
      html +=
        '<div class="paper-authors">' +
        unit.groups
          .map(
            (rows) =>
              "<div>" +
              rows
                .map((r) => '<p class="paper-byline">' + atom(r) + "</p>")
                .join("") +
              "</div>",
          )
          .join("") +
        "</div>";
    else if (kind === "heading" || (kind === "anchor" && row.k >= 0))
      html +=
        "<span " +
        (row.k >= 0 ? 'id="section' + row.k + '" ' : "") +
        (kind === "heading"
          ? 'class="paper-heading" role="heading" aria-level="' +
            (2 + Math.min(4, row.depth ?? (row.box === undefined ? 0 : 2))) +
            '"'
          : 'class="paper-anchor"') +
        ">" +
        atom(row) +
        "</span>";
    else if (kind === "anchor" || kind === "info-anchor") {
      const [before, marker] = begin(i);
      if (marker)
        html += before + '<span class="info-anchor" ' + marker + "></span>";
    } else if (kind === "empty") {
      const [before, marker] = begin(i);
      html +=
        before +
        "<div " +
        marker +
        ">" +
        (doc.parts[i][1].trim()
          ? ""
          : B("eye", T("無文字層 · 查看 PDF"), "page=" + i + ";showPDF()")) +
        "</div>";
    } else if (kind === "figure") {
      const [before, marker] = begin(i);
      html += before + figureHTML(unit, atom, marker);
    } else if (kind === "box") {
      html += '<div class="paper-box" role="note">';
      unit.units.forEach(draw);
      html += "</div>";
    } else if (kind === "notes")
      html +=
        passed(doc.parts.length) +
        (byPage
          ? '<div class="paper-notes">'
          : '<section class="paper-notes" id="footnotes"><h2>' +
            T("註腳") +
            "</h2>") +
        notesHTML(rows, atom) +
        (byPage ? "</div>" : "</section>");
    else {
      const text = rows.filter((r) => r.kind !== "anchor"),
        [first] = text;
      html += paragraphHTML(
        text,
        (r) =>
          // The beginning of a chapter that has no printed heading.
          rows
            .slice(
              r === first ? 0 : rows.indexOf(text[text.indexOf(r) - 1]) + 1,
              rows.indexOf(r),
            )
            .map(
              (a) =>
                '<span class="paper-anchor" ' +
                (a.k >= 0 ? 'id="section' + a.k + '"' : "") +
                "></span>",
            )
            .join("") + atom(r),
        (first.item ? " item" : "") + (first.ref ? " reference" : ""),
      );
    }
  };
  ReadingFlow.article(flow, byPage).forEach(draw);
  leave();
  return html + passed(doc.parts.length) + publicationHTML() + "</div>";
}
function refreshInk() {
  if (raw) return;
  drawingInk(() => {
    for (const root of art.querySelectorAll("[data-text]")) {
      const { p, text, block, start, end } = root.dataset,
        html = inkFor(+p, +text, block, +start, +end);
      // Most pieces have no marks, neither before nor now.
      if (root.firstElementChild || html.includes("<mark"))
        root.innerHTML = html;
    }
  });
}
function visiblePosition() {
  if (raw || area.scrollTop < 3) return null;
  const edge = area.getBoundingClientRect().top + 26;
  let over = null;
  for (const node of art.querySelectorAll(
    '[data-text="1"], .paper-figure, .paper-formula',
  )) {
    const rect = node.getBoundingClientRect(),
      rel = rect.top - edge;
    if (rect.bottom < edge || !rect.height) continue;
    // What is folded away has a place in newer browsers, but nobody reads it.
    if (node.closest("details:not([open])")) continue;
    // A picture that begins here, above the first words. It can still get
    // another height.
    if (!node.dataset.text) {
      if (rel > -26) over ||= { node, rel };
      continue;
    }
    return {
      i: +node.dataset.p,
      start: +node.dataset.start,
      rel,
      height: rect.height,
      over,
    };
  }
  return null;
}
// The piece of the article that shows a place in the text of a page.
function rootAt(i, s, layer = 1, block) {
  return [
    ...art.querySelectorAll('[data-p="' + i + '"][data-text="' + layer + '"]'),
  ].find(
    (el) =>
      el.dataset.block === block &&
      +el.dataset.start <= s &&
      +el.dataset.end > s,
  );
}
function restorePosition(where) {
  if (!where || raw) return;
  const over = where.over?.node.isConnected && where.over,
    el = over ? over.node : rootAt(where.i, where.start) || $("#p" + where.i);
  openAround(el);
  if (!el) return;
  const rect = el.getBoundingClientRect(),
    { rel: before } = over || where,
    // In the middle of a paragraph the same words stand further down when it
    // has more lines now.
    rel = before < 0 && !over ? (before * rect.height) / where.height : before,
    more = rect.top - area.getBoundingClientRect().top - 26 - rel;
  if (Math.abs(more) >= 1) keepReading(more);
}
// Something above the visible text has another height now.
function keepReading(more) {
  if (!more) return;
  const pinned =
    pinnedHeading && Math.abs(area.scrollTop - pinnedHeading.offset) < 2;
  area.scrollTop += more;
  if (pinned) pinnedHeading.offset = area.scrollTop;
}
function readingProgress() {
  const total = area.scrollHeight - area.clientHeight;
  const amount =
    !byPage && !raw
      ? total > 0
        ? Math.max(0, Math.min(1, area.scrollTop / total))
        : 1
      : (page + 1) / doc.parts.length;
  const label = Math.round(amount * 100) + "%";
  document.body.style.setProperty("--read", label);
  if ($("#readingPercent")) {
    $("#readingPercent").textContent = label;
    $("#readingBar").style.width = label;
  }
}

function bookmark() {
  doc.saved.includes(page)
    ? doc.saved.splice(doc.saved.indexOf(page), 1)
    : doc.saved.push(page);
  save();
  outline();
  tools();
}
function bookmarks() {
  modal(
    T("書籤"),
    doc.saved
      .filter((i) => Number.isInteger(i) && doc.parts[i])
      .map((i) => B("bookmark", E(pageName(i)), "jump(" + i + ")"))
      .join("") || T("點選閱讀工具列的書籤圖示，即可收藏目前章節。"),
  );
}
function jump(i, glow = true) {
  d.close();
  if (narrow()) document.body.classList.add("hideleft");
  if (mobile()) document.body.classList.add("hideright");
  showPage(i, glow);
}
// Moves the text only. Windows and panels stay as they are.
function showPage(i, glow = true) {
  rawPosition = null;
  pinnedHeading = null;
  page = Math.max(0, Math.min(doc.parts.length - 1, Math.floor(i) || 0));
  if (raw) {
    draw();
    area.scrollTop = 0;
  } else {
    let el = $("#p" + page);
    area.scrollTop = page
      ? el.getBoundingClientRect().top -
        area.getBoundingClientRect().top +
        area.scrollTop -
        20
      : 0;
    if (glow) {
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
    }
  }
  update();
  rest();
}
function update() {
  if (doc.pos !== page) {
    doc.pos = page;
    if (db)
      Catalog.place(db, doc.id, { pos: page }).then(Shelf.changed, () =>
        toast(T("無法更新最近閱讀的紀錄。")),
      );
  }
  activeHeading = currentHeading();
  tools();
  outline();
}
area.onscroll = () => {
  if (Shelf.isHome()) return;
  pop.hidden = true;
  // Nobody has scrolled. The text above can have another height already, and
  // then this would be another page.
  if (resting && Math.abs(area.scrollTop - resting.top) < 2) stay();
  else {
    resting = null;
    clearTimeout(restTimer);
    restTimer = setTimeout(rest, 150);
  }
  readingProgress();
  if (raw) {
    trackHeading();
    return;
  }
  if (pinnedHeading && Math.abs(area.scrollTop - pinnedHeading.offset) < 2)
    return;
  let i = 0;
  art.querySelectorAll("[data-page-start]").forEach((el) => {
    if (el.getBoundingClientRect().top < area.getBoundingClientRect().top + 64)
      i = +el.dataset.pageStart;
  });
  if (
    area.scrollTop > 0 &&
    area.scrollTop + area.clientHeight >= area.scrollHeight - 2
  )
    i = doc.parts.length - 1;
  if (i !== page) {
    page = i;
    update();
  } else trackHeading();
};
function draw() {
  tools();
  outline();
  applyType();
  stopPainting();
  if (raw) {
    speaker.stop();
    art.innerHTML = "<canvas></canvas>";
    renderPDF($("canvas"), page);
    return;
  }
  flow = ReadingFlow.build(doc);
  const has = (kind) =>
      flow.pages.some((rows) => rows.some((r) => r.kind === kind)),
    titled = has("title"),
    front =
      doc.parts[0]?.[1]?.slice(flow.titleEnd, doc.layouts?.[0]?.front || 0) ||
      "",
    byline =
      (doc.layouts?.some((l) => l?.pieces) && has("byline")) ||
      (doc.author &&
        PaperOutline.folded(front).includes(PaperOutline.folded(doc.author)))
        ? ""
        : doc.author;
  art.innerHTML =
    '<div class="row spread meta">' +
    "<span class=tag>PDF</span>" +
    B("file-text", T("看 PDF"), "showPDF()") +
    "</div>" +
    (titled ? "" : "<h1>" + E(doc.title) + "</h1>") +
    '<div class="meta article-author">' +
    E(byline) +
    "</div>" +
    (titled ? "" : "<hr>") +
    drawingInk(renderFlow);
  Figures.watch(art, area);
  Shelf.attachDescription();
  syncSpeech();
  readingProgress();
}
function translationLanguageField(autoSave = true) {
  return (
    '<label class="translation-language">' +
    T("AI 翻譯語言") +
    '<select name="translationLanguage"' +
    (autoSave ? ' onchange="setTranslationLanguage(this.value)"' : "") +
    ">" +
    Object.entries(Translation.languages)
      .map(
        ([code, label]) =>
          '<option value="' +
          code +
          '"' +
          (code === translationLanguage ? " selected" : "") +
          ">" +
          label +
          "</option>",
      )
      .join("") +
    "</select></label>"
  );
}
function setTranslationLanguage(code) {
  const next = Translation.language(code);
  if (next === translationLanguage) return;
  savePreference("margin.translationLanguage", next);
  translationLanguage = next;
  if (!doc || Shelf.isHome()) return;
  if (speaker.current?.translated) speaker.stop();
  if (!raw) {
    const where = visiblePosition();
    draw();
    restorePosition(where);
  }
  updateTranslation();
}
function modes() {
  modal(
    T("閱讀模式"),
    B("book-open", T("原文"), "switchMode(1)") +
      B("languages", T("雙語對照"), "switchMode(0)") +
      translationLanguageField() +
      '<small class="paragraph-hint">' +
      T(
        "點段落旁的翻譯圖示，或反白文字後選「翻譯」。雙語對照會展開所選語言的已存譯文。",
      ) +
      "</small>" +
      B("file-text", T("PDF · 保留圖表排版"), "showPDF()") +
      "<hr>" +
      B(
        "",
        "<b>Aa</b>" + T("閱讀排版 · 字級、行距與字距"),
        "d.close();typePanel()",
      ),
  );
}
function switchMode(n) {
  const where = visiblePosition();
  size = typeSettings.size;
  mode = n;
  raw = false;
  openedTranslations.clear();
  foldedTranslations.clear();
  d.close();
  draw();
  if (where) restorePosition(where);
  else jump(page, false);
}
function showPDF() {
  raw = true;
  jump(page);
}
function findText() {
  modal(
    T("搜尋這篇論文"),
    '<input id=q placeholder="' +
      T("搜尋關鍵字…") +
      '" oninput="results(this.value)"><div id=results></div>',
  );
  $("#q").focus();
}
function results(q) {
  const query = PaperOutline.folded(q.trim());
  const translated = [];
  if (query) {
    for (const block of flow.blocks.values()) {
      const text = translatedParagraph(block);
      const j = PaperOutline.folded(text).indexOf(query);
      if (j < 0) continue;
      translated.push(
        '<div class="card">' +
          E(text.slice(Math.max(0, j - 45), j)) +
          "<mark>" +
          E(text.slice(j, j + query.length)) +
          "</mark>" +
          E(text.slice(j + query.length, j + query.length + 95)) +
          B(
            "languages",
            T("段落譯文"),
            "goTranslation('" + block.key + "')",
            "ref",
          ) +
          "</div>",
      );
    }
  }
  const found = query ? findPassages(query) : [];
  $("#results").innerHTML =
    translated.join("") +
      found
        .slice(0, 60)
        .map(
          ({ i, s, e, words, at }) =>
            '<div class="card">' +
            (at > 45 ? "…" : "") +
            E(words.slice(Math.max(0, at - 45), at)) +
            "<mark>" +
            E(words.slice(at, at + query.length)) +
            "</mark>" +
            E(words.slice(at + query.length, at + query.length + 95)) +
            B(
              "book-open",
              E(pageName(i)),
              "aiJump(" + i + "," + s + "," + (e - s) + ")",
              "ref",
            ) +
            "</div>",
        )
        .join("") +
      (found.length > 60
        ? "<small>" +
          T("還有 {0} 段，請輸入更多字。", found.length - 60) +
          "</small>"
        : "") || T("沒有符合的段落");
}
// The paragraphs, headings and captions with these words, as they are read, and
// the first place in each of them.
function findPassages(query) {
  const found = [],
    seen = new Set();
  for (const r of [...flow.pages.flat(), ...flow.publication]) {
    if (!r.text || r.kind === "running" || (r.key && seen.has(r.key))) continue;
    seen.add(r.key);
    const from = [];
    let words = "";
    for (const row of r.key ? flow.blocks.get(r.key).spans : [r]) {
      const { i, join = "" } = row,
        places = [];
      for (const _ of join) from.push(null);
      words += join + ReadingFlow.words(doc, row, places);
      for (const s of places) from.push({ i, s });
    }
    const at = PaperOutline.folded(words).indexOf(query);
    if (at < 0) continue;
    const hits = from.slice(at, at + query.length).filter(Boolean),
      { i, s } = hits[0] || r,
      last = hits.filter((h) => h.i === i).at(-1);
    found.push({ i, s, e: (last?.s ?? s) + 1, words, at });
  }
  return found;
}
function goTranslation(key) {
  const block = flow.blocks.get(key);
  if (!block || !translatedParagraph(block)) return;
  if (raw) size = typeSettings.size;
  raw = false;
  openedTranslations.add(key);
  foldedTranslations.delete(key);
  draw();
  jump(block.i, false);
  const el = $('[data-panel="' + key + '"] .translation');
  if (el) {
    openAround(el);
    area.scrollTop +=
      el.getBoundingClientRect().top - area.getBoundingClientRect().top - 90;
    el.classList.add("flash");
  }
}
function matches(q) {
  const { folded } = PaperOutline,
    query = folded(q.trim());
  return doc.parts.flatMap((a, i) =>
    folded(a.join(" ")).includes(query) ? [i] : [],
  );
}
function hit(i, q) {
  let s = doc.parts[i].join(" "),
    j = PaperOutline.folded(s).indexOf(PaperOutline.folded(q));
  return (
    "<div class=card>" +
    E(s.slice(Math.max(0, j - 45), j + 120)) +
    ref(i) +
    "</div>"
  );
}
function ref(i) {
  return B("book-open", E(pageName(i)), "jump(" + Number(i) + ")", "ref");
}

const fields = [
  [
    "crosshair",
    T("研究問題"),
    Evidence.cue(
      0,
      /hypothes|aim of|we investigate|we examine|we explor|research question/i,
    ),
  ],
  [
    "flask-conical",
    T("研究方法"),
    Evidence.cue(
      1,
      /participants|we recruited|we conducted|subjects were|experiment involved/i,
    ),
    "#ede9fc",
    "#7854be",
  ],
  [
    "lightbulb",
    T("主要發現"),
    Evidence.cue(
      2,
      /we found|results (show|indicat|suggest)|findings (show|suggest)|significant (effect|difference)/i,
    ),
    "#fff1d5",
    "#b88012",
  ],
  [
    "triangle-alert",
    T("研究限制"),
    Evidence.cue(3, /limitation|limited by|caution should|cannot rule out/i),
    "#ffebe4",
    "#b95f42",
  ],
  [
    "users",
    T("參與者"),
    Evidence.cue(4, /participants|volunteers|subjects were/i),
  ],
  [
    "network",
    T("研究變項"),
    Evidence.cue(
      5,
      /dependent variable|independent variable|measured|outcome measure/i,
    ),
  ],
  [
    "brain",
    T("未來研究"),
    Evidence.cue(6, /future (work|stud|research)|further research/i),
  ],
  [
    "scroll-text",
    T("研究背景"),
    Evidence.cue(
      7,
      /little is known|previous (work|research|studies)|prior (work|research|studies)|however,|motivated by/i,
    ),
  ],
  [
    "award",
    T("主要貢獻"),
    Evidence.cue(
      8,
      /contribut|we (present|introduce|propose)|novel (approach|method|system)/i,
    ),
    "#e4f3ec",
    "#2f7d5b",
  ],
  [
    "book-marked",
    T("關鍵名詞"),
    Evidence.cue(9, /(is|are) defined as|refers? to|we (define|term)/i),
  ],
  [
    "circle-check",
    T("結論與應用"),
    Evidence.cue(
      10,
      /we conclude|in conclusion|implications? (of|for)|in summary/i,
    ),
  ],
];
// The numbers above are stored with the papers. This is the order to read in.
const fieldOrder = [7, 0, 8, 1, 4, 5, 2, 10, 3, 6, 9];
// The paragraphs of a paper. One that is not open is divided only once.
const flows = new WeakMap();
function flowOf(paper) {
  if (paper === doc && flow) return flow;
  if (!flows.has(paper)) flows.set(paper, ReadingFlow.build(paper));
  return flows.get(paper);
}
function extract(re, paper = doc) {
  const { pages, blocks } = flowOf(paper);
  for (const r of pages.flat()) {
    if (r.kind !== "paragraph" || r.ref || r.join !== undefined) continue;
    const s = blocks
      .get(r.key)
      .source.split(/(?<=[.!?])\s+|(?<=[。！？])/)
      .find((t) => PaperOutline.weight(t) > 22 && re.test(t));
    if (s) return [s.slice(0, 420) + (s.length > 420 ? "…" : ""), r.i];
  }
  return [T("未找到明確敘述，請核對原文。"), -1];
}
// What was marked, in the words that the reader sees.
const wording = (ranges, paper = doc) =>
  ranges
    .map((r) =>
      r.layer !== 2 && Records.source(paper, r)
        ? ReadingFlow.words(paper, { ...r, e: r.s + r.t.length })
        : r.t,
    )
    .join("\n");
const quoteOf = (entry, paper) =>
  entry.ranges?.length ? wording(entry.ranges, paper) : entry.quote;
function relation() {
  let terms =
      PaperOutline.folded(topic).match(/[a-z]{3,}|[\u4e00-\u9fff]{2,}/g) || [],
    hits = terms.filter((t) => matches(t).length);
  return (
    '<div class=project><div class="row spread"><b>' +
    I("link-2") +
    " " +
    T("研究方向") +
    "</b>" +
    B("pencil", "", "profileSettings('topic')", "", T("編輯")) +
    '</div><div style="margin:7px 0">' +
    (topic ? E(topic) : T("設定研究方向後，就能找出論文裡相關的段落。")) +
    "</div>" +
    (topic ? aiConnection() : "") +
    (!topic
      ? ""
      : hits.length
        ? T("相關關鍵字") +
          hits
            .map((t) =>
              B(
                "search",
                E(t),
                "findText();$(&quot;#q&quot;).value=this.textContent.trim();results(this.textContent.trim())",
              ),
            )
            .join("")
        : T("尚無相符關鍵字，試試英文同義詞。")) +
    "</div>"
  );
}
function side(n = tab) {
  if (!doc) return;
  const returningToNotes = n === 1 && tab !== 1;
  if (tab === 1) Notebook.capture();
  tab = n;
  $("#tabs").innerHTML =
    [T("研究卡"), T("筆記"), T("提問")]
      .map((t, i) =>
        B(
          ["sparkles", "notebook-pen", "messages-square"][i],
          t,
          "side(" + i + ")",
          i === n ? "on" : "",
        ),
      )
      .join("") + B("x", "", "toggle(&quot;right&quot;)", "mobile", T("關閉"));
  $("#side").innerHTML =
    n === 0
      ? aiResearch()
      : n === 1
        ? '<div class="row spread"><h3>' +
          T("筆記和畫線") +
          "</h3>" +
          B("download", "", "exportNotes()", "", T("匯出筆記")) +
          '</div><div class="reader-description"></div>' +
          Notebook.html() +
          "<hr><small>" +
          T("點選引文可回到標記位置。點內文的畫線能換色或移除。") +
          "</small>" +
          doc.marks
            .map(
              (a, i) =>
                '<div class="card entry"><button class="note-quote" onclick="' +
                (a.ranges?.some((r) => Annotations.valid(doc, r))
                  ? "showEntry(1," + i + ")"
                  : "pickPosition(1," + i + ")") +
                '"><mark class="' +
                Annotations.color(a.color) +
                '">' +
                E(quoteOf(a) || a.t) +
                "</mark></button>" +
                '<div class="row entry-actions">' +
                notePosition(1, i) +
                B("trash-2", "", "removeItem(1," + i + ")", "", T("刪除畫線")) +
                "</div></div>",
            )
            .join("")
        : aiShowAsk
          ? aiChat()
          : "<h3>" +
            T("問這篇論文") +
            "</h3>" +
            aiModeSwitch() +
            "<small>" +
            T("本機搜尋相關段落與研究重點，不會上傳全文。") +
            '</small><textarea id=query placeholder="' +
            T("輸入問題或原文關鍵字…") +
            '"></textarea>' +
            B("search", T("查找依據"), "ask()", "green") +
            "<div id=answers></div><hr>" +
            [
              T("研究方法是什麼？"),
              T("有哪些研究限制？"),
              T("研究結果是什麼？"),
            ]
              .map((t) =>
                B("messages-square", t, "ask(this.textContent.trim())"),
              )
              .join("") +
            relation();
  if (n === 1) {
    Shelf.updateDescription();
    Notebook.restore(returningToNotes);
  } else $("#side").scrollTop = 0;
}
function updateProfileTitle() {
  const name = readPreference("margin.profileName");
  $(".profile-btn").title = name ? T("{0} · 個人設定", name) : T("個人設定");
}
// "section" is one of the parts of this window, or only the research topic.
function profileSettings(section = "profile") {
  const focusOnly = section === "topic";
  const form = Shelf.form(
    focusOnly ? T("研究方向") : T("個人設定"),
    (focusOnly
      ? ""
      : '<label class="shelf-field">' +
        T("顯示名稱") +
        '<input name="profileName" maxlength="40" placeholder="' +
        T("輸入暱稱") +
        '" value="' +
        E(readPreference("margin.profileName")) +
        '"></label><label class="translation-language">' +
        T("網站語言") +
        '<select name="language"><option value="zh" lang="zh-Hant">中文</option><option value="en" lang="en"' +
        (english ? " selected" : "") +
        ">English</option></select></label>" +
        translationLanguageField(false)) +
      '<label class="describe-label">' +
      T("研究方向") +
      '<textarea name="topic" aria-describedby="topicHelp" placeholder="' +
      T("輸入研究方向或英文關鍵字") +
      '">' +
      E(topic) +
      '</textarea></label><small class="describe-help" id="topicHelp">' +
      T("啟用 AI 後，可分析論文與研究方向的關聯。") +
      ' <span id="topicCount"></span></small>',
    T("儲存"),
    ({ elements }) => {
      if (!focusOnly) {
        const name = elements.profileName.value.trim();
        savePreference("margin.profileName", name);
        if (readPreference("margin.profileName") !== name)
          throw Error(T("無法儲存顯示名稱，請檢查瀏覽器的儲存空間與權限。"));
        updateProfileTitle();
      }
      const nextTopic = elements.topic.value.trim();
      const changed = nextTopic !== topic;
      if (changed && nextTopic.length > topicLimit)
        throw Error(topicCount(nextTopic));
      if (changed) {
        savePreference("topic", nextTopic);
        if (readPreference("topic") !== nextTopic)
          throw Error(T("無法儲存研究方向，請檢查瀏覽器的儲存空間與權限。"));
        topic = nextTopic;
      }
      if (!focusOnly)
        setTranslationLanguage(elements.translationLanguage.value);
      d.close();
      if (!focusOnly && (elements.language.value === "en") !== english)
        return T.use(elements.language.value);
      if (!Shelf.isHome() && (focusOnly || changed)) {
        side();
        if (hidden("right")) toggle("right");
        if (tab !== 1) $("#side").scrollTop = $("#side").scrollHeight;
      }
      toast(focusOnly ? T("已儲存研究方向。") : T("已儲存個人設定。"));
    },
  );
  const field = form.elements.topic;
  field.oninput = () => {
    const count = form.querySelector("#topicCount");
    count.textContent = topicCount(field.value.trim());
    count.classList.toggle("too-long", field.value.trim().length > topicLimit);
  };
  field.oninput();
  if (!focusOnly) LibraryTools.addParts(form, section);
  if (!form.hidden) (form.elements.profileName || field).focus();
}
function topicCount(text) {
  return text.length > topicLimit
    ? T(
        "研究方向最多 {0} 字，現在有 {1} 字。請縮短後再儲存。",
        topicLimit,
        text.length,
      )
    : T("還可以輸入 {0} 字。", topicLimit - text.length);
}
const glossary = [
  [
    /default.mode|預設模式|dmn/i,
    T(
      "預設模式網路（DMN）常與回憶、思考自己等內在活動有關。活動增加本身不能證明一個人在放空。",
    ),
  ],
  [
    /dorsal attention|背側注意/i,
    T(
      "背側注意力網路（DAN）幫助你根據目標選擇要注意的事物，例如追蹤影片中的角色。",
    ),
  ],
  [/fmri|磁振/i, T("功能性磁振造影透過血氧變化間接推估腦部活動。")],
  [/anova/i, T("變異數分析用組間與組內變異來檢驗多組平均數是否有差異。")],
  [/within.subject/i, T("受試者內設計讓同一位受試者經歷各種實驗條件。")],
];
function ask(q = $("#query").value.trim()) {
  if (!q) return;
  $("#query").value = q;
  let k = [
      /問題|目的|question/i,
      /方法|method/i,
      /結果|發現|finding/i,
      /限制|limitation/i,
      /受試|participant/i,
      /變項|variable/i,
      /未來|future/i,
    ].findIndex((r) => r.test(q)),
    g = glossary.find((a) => a[0].test(q)),
    out = g
      ? "<div class=card>" + T("術語解釋") + "<br>" + g[1] + "</div>"
      : "";
  if (k >= 0) {
    let f = fields[k],
      [t, i] = extract(f[2]);
    out += "<div class=card>" + E(t) + (i >= 0 ? ref(i) : "") + "</div>";
  }
  let terms = [
      q,
      ...q
        .split(/\W+/)
        .filter(
          (x) =>
            x.length > 3 &&
            !/^(what|does|this|that|have|from|with|about)$/i.test(x),
        ),
    ],
    seen = new Set();
  for (let t of terms)
    for (let i of matches(t))
      if (!seen.has(i) && seen.size < 5) {
        out += hit(i, t);
        seen.add(i);
      }
  $("#answers").innerHTML =
    out || T("找不到對應內容，請試試論文中的英文關鍵字。");
}
let picked = [],
  annotationTarget = null,
  selectionTimer,
  draggingText = false;
let lastShade = Annotations.color(readPreference("margin.ink"));
const shadeList = Object.keys(Annotations.colors);
function clearSelection() {
  clearTimeout(selectionTimer);
  picked = [];
  selected = "";
  annotationTarget = null;
  pop.hidden = true;
  if (getSelection()?.rangeCount) getSelection().removeAllRanges();
}
function palette(shade, editorIndex) {
  return (
    '<div class="swatches" role="group" aria-label="' +
    T("畫線顏色") +
    '">' +
    shadeList
      .map((c, n) => {
        const label = Annotations.colors[c];
        return (
          '<button type="button" class="swatch ' +
          c +
          '" title="' +
          label +
          '" aria-label="' +
          T("{0}畫線", label) +
          '" aria-pressed="' +
          (shade === c) +
          '" onclick="' +
          (editorIndex === undefined
            ? "highlight(" + n
            : "Notebook.shade(" + editorIndex + "," + n) +
          ')"><span>' +
          I("check") +
          "</span></button>"
        );
      })
      .join("") +
    "</div>"
  );
}
function rememberShade(value) {
  lastShade = Annotations.color(value);
  savePreference("margin.ink", lastShade);
}
function chosenShade() {
  return Annotations.color(annotationTarget?.color ?? lastShade);
}
function formatButton(kind, name, letter, ranges) {
  return (
    '<button class="format-button" type="button" data-format="' +
    kind +
    '" aria-pressed="' +
    Annotations.styled(doc, ranges, kind) +
    '" title="' +
    name +
    '" aria-label="' +
    name +
    '" onclick="formatPicked(this)">' +
    letter +
    "</button>"
  );
}
function formatPicked(button) {
  const kind = button.dataset.format;
  if (!Annotations.toggleFormat(doc, picked, kind))
    return toast(T("文字已變動，請重新選取。"));
  // Keep the same ranges and the menu so B, U and colour can be combined.
  clearTimeout(selectionTimer);
  getSelection()?.removeAllRanges();
  save();
  refreshInk();
  button.setAttribute(
    "aria-pressed",
    String(Annotations.styled(doc, picked, kind)),
  );
}
function showPicker(ranges, rect, target = null) {
  clearTimeout(selectionTimer);
  if (!ranges?.length || d.open || raw) return;
  picked = ranges;
  anchor = ranges[0].i;
  selected = Annotations.quote(ranges);
  const note = doc.notes.find((n) => Annotations.same(n.ranges, ranges));
  const mark = doc.marks.find((m) => Annotations.same(m.ranges, ranges));
  annotationTarget = target || note || mark || null;
  const active = mark || (note && !note.muted);
  if (!target) Notebook.suggest(ranges, chosenShade());
  const preview = note
    ? '<button class="inline-note" onclick="Notebook.edit(' +
      doc.notes.indexOf(note) +
      ')">' +
      I("notebook-pen") +
      "<span>" +
      E(note.t.slice(0, 220)) +
      "</span></button>"
    : "";
  const remove = active
    ? B(
        "trash-2",
        T("刪除"),
        "eraseInk()",
        "erase-ink",
        note ? T("刪除畫線，保留筆記") : T("刪除畫線"),
      )
    : "";
  pop.innerHTML =
    preview +
    '<div class="row ink-row">' +
    '<div class="format-tools">' +
    formatButton("bold", T("粗體"), "B", ranges) +
    formatButton("underline", T("底線"), "U", ranges) +
    "</div>" +
    B("highlighter", "", "highlight()", "quick-ink", T("使用目前顏色畫線")) +
    palette(chosenShade()) +
    '</div><div class="row ink-tools">' +
    B(
      "pencil",
      note ? T("編輯筆記") : T("寫筆記"),
      "Notebook.edit(" + doc.notes.indexOf(note) + ")",
    ) +
    B("sparkles", T("解釋"), "aiExplain()") +
    B(
      "languages",
      T("翻譯"),
      "translateSelection()",
      "",
      T("翻成{0}", Translation.languages[translationLanguage]),
    ) +
    remove +
    "</div>";
  pop.className = "";
  openPop(rect);
}
// The small window stands above what it is about, or below at the upper edge.
function openPop(rect) {
  pop.hidden = false;
  const w = pop.offsetWidth,
    h = pop.offsetHeight;
  const x = (rect.left + rect.right) / 2 - w / 2;
  const y = rect.top - h - 10;
  pop.style.top =
    Math.max(8, Math.min(innerHeight - h - 8, y >= 8 ? y : rect.bottom + 10)) +
    "px";
  pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + "px";
}
// A footnote opens beside its sign. Nobody has to leave the sentence for it.
let noteSign = null;
function showNote(sign) {
  const key = sign.dataset.note,
    note = flow.blocks.get(key);
  if (!note) return;
  clearSelection();
  noteSign = sign;
  pop.className = "footnote";
  pop.innerHTML =
    "<p>" +
    E(note.source.replace(noteMark, "").trim()).replace(
      /https?:\/\/[^\s<>"']*[\w/]/g,
      (url) =>
        '<a href="' +
        url +
        '" target="_blank" rel="noopener noreferrer">' +
        url +
        "</a>",
    ) +
    "</p>" +
    B("file-text", T("移到註腳"), "goNote('" + key + "')");
  openPop(sign.getBoundingClientRect());
}
function showPlace(el, above) {
  if (!el) return;
  openAround(el);
  area.scrollTop +=
    el.getBoundingClientRect().top - area.getBoundingClientRect().top - above;
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
}
function goNote(key) {
  showPlace($('[data-paragraph="' + key + '"]'), 90);
}
// Back to where the note belongs. A sign can stand at several places.
function leaveNote(key) {
  const all = '[data-note="' + key + '"]',
    sign = noteSign?.isConnected && noteSign.matches(all) ? noteSign : $(all);
  if (sign) showPlace(sign, area.clientHeight / 3);
  else jump(flow.blocks.get(key).i);
}
function readSelection() {
  clearTimeout(selectionTimer);
  if (d.open || raw) return;
  const sel = getSelection();
  if (!sel?.rangeCount || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  if (!art.contains(range.commonAncestorContainer)) return;
  const ranges = Annotations.capture(doc, art, range);
  if (!ranges.length) {
    pop.hidden = true;
    return;
  }
  const box = range.getBoundingClientRect();
  showPicker(ranges, box);
}
art.addEventListener("pointerdown", () => {
  draggingText = true;
});
document.addEventListener("pointerup", (e) => {
  if (!draggingText) return;
  draggingText = false;
  clearTimeout(selectionTimer);
  selectionTimer = setTimeout(
    readSelection,
    e.pointerType === "touch" ? 110 : 0,
  );
});
document.addEventListener("pointercancel", () => {
  draggingText = false;
});
document.addEventListener("selectionchange", () => {
  clearTimeout(selectionTimer);
  const sel = getSelection();
  if (
    !d.open &&
    !draggingText &&
    sel?.rangeCount &&
    !sel.isCollapsed &&
    art.contains(sel.anchorNode)
  )
    selectionTimer = setTimeout(readSelection, 125);
});
// The hyphens that the PDF leaves out are only drawn. They belong to the text
// that is copied.
art.addEventListener("copy", (e) => {
  const words = getSelection(),
    signs = [...art.querySelectorAll(".hyphen")].filter((el) =>
      words.containsNode(el, true),
    );
  if (!signs.length) return;
  for (const el of signs) el.textContent = "-";
  e.clipboardData.setData("text/plain", words.toString());
  for (const el of signs) el.textContent = "";
  e.preventDefault();
});
art.addEventListener("click", (ev) => {
  if (!getSelection().isCollapsed) return;
  const sign = ev.target.closest(".note-sign");
  if (sign) return showNote(sign);
  const button = ev.target.closest("mark[data-main]");
  if (!button) return;
  clearTimeout(selectionTimer);
  const key = button.dataset.main;
  const entry = { n: doc.notes, m: doc.marks, f: doc.formats }[key[0]]?.[
    Number(key.slice(1))
  ];
  if (!entry) return;
  const boxes = Array.from(button.getClientRects());
  const rect =
    boxes.find((b) => b.top <= ev.clientY && ev.clientY <= b.bottom) ||
    button.getBoundingClientRect();
  showPicker(entry.ranges, rect, entry);
});
art.addEventListener("keydown", (e) => {
  if (!["Enter", " "].includes(e.key) || !e.target.matches(".note-sign"))
    return;
  e.preventDefault();
  showNote(e.target);
  pop.querySelector("button").focus({ preventScroll: true });
});
document.addEventListener("pointerdown", (e) => {
  if (!pop.contains(e.target)) {
    if (!e.target.closest("#noteComposer,#tabs,#readerResize"))
      Notebook.clearSuggestion();
    pop.hidden = true;
    clearTimeout(selectionTimer);
  }
});
// Buttons must not end the selection. The words of a footnote can be selected.
pop.addEventListener("mousedown", (e) => {
  if (!e.target.closest(".footnote p")) e.preventDefault();
});
pop.addEventListener("click", (e) => {
  if (e.target.closest("[data-format]")) return;
  if (e.target.closest("button")) {
    pop.hidden = true;
    Notebook.clearSuggestion();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !pop.hidden) {
    if (pop.contains(document.activeElement))
      noteSign?.focus({ preventScroll: true });
    clearSelection();
    Notebook.clearSuggestion();
    e.preventDefault();
  } else if (
    e.key === "Escape" &&
    beside &&
    !d.open &&
    !Finder.isOpen() &&
    !e.defaultPrevented &&
    !e.target.matches("input,textarea,select")
  ) {
    e.preventDefault();
    focusReading();
  }
});
function refreshNotes() {
  if (tab === 1) side(1);
}
function inkChanged() {
  clearSelection();
  const saved = save();
  refreshInk();
  refreshNotes();
  return saved;
}
function highlight(n) {
  const c = shadeList[n] || chosenShade();
  if (!Annotations.apply(doc, picked, c))
    return toast(T("文字已變動，請重新選取。"));
  rememberShade(c);
  return inkChanged();
}
async function eraseInk() {
  const hadNote = doc.notes.some((n) => Annotations.same(n.ranges, picked));
  Annotations.erase(doc, picked);
  if (await inkChanged())
    toast(hadNote ? T("已刪除畫線，筆記還留著。") : T("已刪除畫線"));
}
function reveal(i) {
  if (hidden("right")) toggle("right");
  side(i);
}
function removeItem(m, i) {
  (m ? doc.marks : doc.notes).splice(i, 1);
  return inkChanged();
}
function storedEntry(m, i) {
  return (m ? doc.marks : doc.notes)[i];
}
function notePosition(m, i) {
  const entry = storedEntry(m, i);
  const linked = entry.ranges?.some((r) => Annotations.valid(doc, r));
  if (!linked && (m || entry.quote))
    return B(
      "text-select",
      T("選擇位置"),
      "pickPosition(" + m + "," + i + ")",
      "ref",
    );
  if (!linked) return ref(entry.i);
  const r = entry.ranges.find((r) => Annotations.valid(doc, r));
  return B(
    "book-open",
    T("第 {0} 頁", r.i + 1) + (r.layer === 2 ? " " + T("· 譯文") : ""),
    "showEntry(" + m + "," + i + ")",
    "ref",
    T("查看標記位置"),
  );
}
function revealTranslationMark(r) {
  const prior = document.getElementById("prior-" + (r.block || r.i));
  if (prior) {
    prior.open = true;
    return;
  }
  const item = doc.paragraphTranslations?.[r.block];
  const language = Translation.language(item?.targetLanguage);
  if (!item || language === translationLanguage) return;
  // A note can point into another language. Show that text just for this
  // visit without changing the reader's preferred target for future requests.
  const panel = document.getElementById(
    "translation-" + ReadingFlow.home(flow.blocks, item.owner || r.block),
  );
  panel?.insertAdjacentHTML(
    "beforeend",
    '<details class="prior-translation" open><summary>' +
      T("{0}譯文中的標記", Translation.languages[language]) +
      "</summary>" +
      translatedText(r.i, item.text, r.block) +
      "</details>",
  );
}
function showEntry(m, i) {
  const entry = storedEntry(m, i),
    r = entry?.ranges?.find((r) => Annotations.valid(doc, r));
  if (!r) return;
  if (raw) size = typeSettings.size;
  raw = false;
  if (r.layer === 2) {
    mode = 0;
    if (r.block)
      foldedTranslations.delete(
        ReadingFlow.home(
          flow.blocks,
          doc.paragraphTranslations?.[r.block]?.owner || r.block,
        ),
      );
    else byPage = true;
  }
  // The lines at the edge of the pages are only shown page by page.
  const layout = doc.layouts?.[r.i];
  if (
    r.layer === 1 &&
    (layout?.pieces
      ? layout.pieces.some((p) => p.k === "running" && p.s <= r.s && r.s < p.e)
      : r.s < layout?.start || r.s >= layout?.end)
  )
    byPage = true;
  draw();
  if (r.layer === 2) revealTranslationMark(r);
  jump(r.i, false);
  const el = art.querySelector('[data-ink~="' + (m ? "m" : "n") + i + '"]');
  if (el) {
    openAround(el);
    area.scrollTop +=
      el.getBoundingClientRect().top - area.getBoundingClientRect().top - 90;
    el.classList.add("ink-focus");
  } else if (entry.muted) {
    focusTextRange(r);
  }
}
function focusTextRange(r) {
  const root = rootAt(r.i, r.s, r.layer, r.block);
  if (!root) return;
  openAround(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let cursor = +root.dataset.start,
    node;
  while ((node = walker.nextNode())) {
    if (cursor + node.length > r.s) {
      const range = document.createRange();
      range.setStart(node, r.s - cursor);
      range.setEnd(node, Math.min(node.length, r.e - cursor));
      area.scrollTop +=
        range.getBoundingClientRect().top -
        area.getBoundingClientRect().top -
        90;
      return;
    }
    cursor += node.length;
  }
}
function restoreInk(i) {
  const note = doc.notes[i];
  delete note.muted;
  inkChanged();
  showEntry(0, i);
}
// The entry itself, because its number can change while the window is open.
let placing = null;
function pickPosition(m, i) {
  const entry = (placing = storedEntry(m, i));
  const matches = Annotations.occurrences(
    doc,
    entry.i,
    m ? entry.t : entry.quote,
  );
  modal(
    T("選擇標記位置"),
    matches.length
      ? "<small>" +
          T("第 {0} 頁 · 請選擇你要標記的那一處。", entry.i + 1) +
          "</small>" +
          matches
            .map((r, k) => {
              const text = Annotations.textOf(doc, r);
              return (
                '<button class="context-match" onclick="placeEntry(' +
                m +
                "," +
                k +
                ')"><small>' +
                (r.layer === 1 ? T("原文") : T("譯文")) +
                " · " +
                (k + 1) +
                "</small><span>" +
                E(text.slice(Math.max(0, r.s - 52), r.s)) +
                '<mark class="' +
                Annotations.color(entry.color) +
                '">' +
                E(r.t) +
                "</mark>" +
                E(text.slice(r.e, r.e + 52)) +
                "</span></button>"
              );
            })
            .join("")
      : T("目前找不到相同的文字，筆記和引文都還留著。"),
  );
}
function placeEntry(m, k) {
  const entry = placing,
    i = (m ? doc.marks : doc.notes).indexOf(entry);
  if (i < 0) return d.close();
  const r = Annotations.occurrences(doc, entry.i, m ? entry.t : entry.quote)[k];
  if (!r) return;
  entry.ranges = [r];
  delete entry.muted;
  d.close();
  inkChanged();
  showEntry(m, i);
}

function cite() {
  const before = doc.cite;
  modal(
    T("引用 · APA 第 7 版"),
    '<small id="citeHelp">' +
      T("請依原文補上作者、年份、期刊與 DOI。") +
      '</small><textarea id=citation style="height:165px">' +
      E(before) +
      "</textarea>" +
      B("copy", T("儲存並複製"), "copyCite()", "green"),
  );
  // What the databases know is better than a form to fill in.
  Study.citation(doc).then(
    (text) => {
      const box = $("#citation");
      if (!text || box?.value !== before) return;
      box.value = text;
      $("#citeHelp").textContent = T(
        "已從論文資料庫填入。請核對作者、年份、期刊與 DOI。",
      );
    },
    () => {},
  );
}
async function copyCite() {
  doc.cite = $("#citation").value;
  save();
  try {
    await navigator.clipboard.writeText(doc.cite);
    d.close();
    toast(T("已複製"));
  } catch {
    $("#citation").select();
  }
}
function exportNotes(paper = doc) {
  const work = localTask("export", T("整理筆記與畫線"));
  const pageOf = (item) => pageName(item.i, paper),
    said = (item) => wording([item], paper);
  let text = [
      "# " + paper.title,
      paper.cite,
      ...(topic ? [T("研究方向：{0}", topic)] : []),
      ...(Shelf.description(paper.id)
        ? [T("## 內容註記"), Shelf.description(paper.id)]
        : []),
      ...(Study.briefOf(paper.id)
        ? [T("## 一句話摘要"), Study.briefOf(paper.id)]
        : []),
      ...fieldOrder.map(
        (k) =>
          "## " +
          fields[k][1] +
          "\n" +
          (paper.insights?.fields?.[k]?.generated ? "[AI] " : "") +
          aiSummary(paper, k)[0] +
          "\n" +
          (paper.insights?.fields?.[k]?.refs || [])
            .map((c) => pageOf(c) + ": " + said(c))
            .join("\n"),
      ),
      ...(paper.insights?.quotes?.length
        ? [
            T("## 可以引用的句子"),
            ...paper.insights.quotes.map(
              (q) => "> " + said(q) + "\n> " + pageOf(q),
            ),
          ]
        : []),
      T("## AI 問答"),
      ...(paper.insights?.chat || []).map(
        (h) =>
          h.q +
          "\n" +
          h.a +
          "\n" +
          h.refs.map((c) => pageOf(c) + ": " + said(c)).join("\n"),
      ),
      T("## 筆記和畫線"),
      ...paper.notes.map((a) => {
        const quote = quoteOf(a, paper);
        return (
          "[" + pageOf(a) + "] " + (quote ? "> " + quote + "\n" : "") + a.t
        );
      }),
      ...paper.marks.map(
        (a) => "[" + pageOf(a) + "] " + (quoteOf(a, paper) || a.t),
      ),
    ].join("\n\n"),
    a = document.createElement("a");
  work.step(T("建立筆記檔案"), 0.75);
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = "MyPaperNotes.md";
  a.click();
  work.done(T("筆記檔案已建立"));
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function library() {
  return Shelf.home();
}
let loads = 0;
// "at" is a page, or something to do as soon as the paper is open.
async function loadDoc(id, at = null) {
  if (!db || !id) return Shelf.home();
  const turn = ++loads;
  const work = localTask("load", T("開啟論文"), d.open ? d : $("#paperTasks"));
  let paper;
  try {
    paper = await Keeper.open(id);
  } catch {
    work.stop();
    return toast(T("無法讀取論文"));
  }
  if (!paper) {
    work.stop();
    toast(T("找不到這篇論文，可能已經刪除。"));
    return Shelf.refresh();
  }
  // The reader may have opened another paper or gone home in the meantime.
  if (turn !== loads) return work.stop();
  work.done(T("論文已開啟"));
  openDoc(Study.named(paper));
  if (typeof at === "function") at();
  else if (at !== null) jump(at);
}
const parse = (file) => PaperFile.load(file).promise;
upload.onchange = () => {
  const files = Array.from(upload.files);
  upload.value = "";
  if (files.length) importPapers(files, Shelf.activeFolder());
};

// "source" is what the databases know about a paper that was found through them.
async function importPapers(files, folderId = 0, source = null) {
  if (!db) return toast(T("請先允許網站儲存資料，再匯入 PDF。"));
  files = files.filter(
    (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name),
  );
  if (!files.length) return toast(T("請選擇 PDF 檔案。"));
  const count = files.length;
  modal(T("匯入 PDF"), '<div id="status"></div>');
  const host = $("#status"),
    work = localTask("import", T("正在開啟 PDF"), host);
  const cancelled = () => !d.open || !host.isConnected;
  const failures = [];
  let imported = 0,
    unfiled = false;
  for (const [n, file] of files.entries()) {
    if (cancelled()) break;
    const step = (text, value) =>
      work.step(
        (count > 1 ? n + 1 + " / " + count + " · " : "") + text,
        (n + value) / count,
      );
    const pdf = PaperFile.load(file);
    let p,
      writing = false;
    try {
      step(T("開啟 PDF"), 0);
      p = await pdf.promise;
      if (cancelled()) break;
      step(T("讀取論文資料"), 0.06);
      const m = (await p.getMetadata()).info || {},
        found = await PaperOutline.read(
          p,
          null,
          (i) => {
            if (cancelled()) throw new DOMException("Cancelled", "AbortError");
            step(
              i === p.numPages
                ? T("整理章節與段落")
                : T("讀取文字層 · {0} / {1}", i + 1, p.numPages),
              0.1 + (0.8 * i) / p.numPages,
            );
          },
          pdf.signs,
        ),
        { parts, sections, layouts } = found;
      if (cancelled()) break;
      // It would be stored with gaps in its text.
      if (pdf.incomplete) throw new Error("Signs are missing");
      const known = source || Finder.expected(parts),
        title =
          known?.title ||
          PaperOutline.titleOf(m.Title, found) ||
          file.name.replace(/\.pdf$/i, ""),
        author = known
          ? Related.byline(known, 20)
          : PaperOutline.authorOf(m.Author, found);
      const paper = {
        id: Date.now(),
        file: await Catalog.copyFile(file),
        title,
        author,
        parts,
        sections,
        layouts,
        sectionVersion: PaperOutline.version,
        cite: known
          ? known.cite || Related.citation(known)
          : (author || "[Authors]") +
            " (" +
            (m.CreationDate?.slice(2, 6) || "n.d.") +
            "). " +
            title +
            ". [Journal, volume, pages, DOI]",
        notes: [],
        marks: [],
        saved: [],
        pos: 0,
      };
      step(T("儲存論文"), 0.95);
      writing = true;
      const result = await Catalog.add(db, paper, folderId, known);
      Versions.remember(paper);
      imported++;
      if (known) Finder.arrived(known);
      if (result.unfiled) unfiled = true;
      if (cancelled()) break;
      if (count === 1) {
        Shelf.imported(folderId);
        openDoc(paper, p);
        p = null;
        work.done(
          unfiled ? T("資料夾已移除，PDF 已存入未分類") : T("PDF 匯入完成"),
        );
        if (!parts[0][1] && !aiJob) showPDF();
        if (
          !aiEnabled &&
          !aiJob &&
          !readPreference("margin.seenSetup", "sessionStorage")
        )
          settingsAI();
        return;
      }
    } catch (error) {
      if (cancelled()) break;
      failures.push(
        file.name +
          " · " +
          (writing
            ? T("儲存失敗，請檢查瀏覽器空間。")
            : pdf.incomplete
              ? T("有些文字的資料無法載入，請檢查網路連線，再匯入一次。")
              : T("無法讀取，請確認是未加密的 PDF。")),
      );
    } finally {
      if (p) p.destroy().catch(() => {});
    }
  }
  if (imported && (Shelf.isHome() || Finder.isOpen())) {
    Shelf.imported(folderId);
    await Shelf.refresh();
    Finder.changed();
  }
  if (cancelled()) return work.stop();
  if (imported)
    work.done(
      T("已匯入 {0} 篇論文", imported) + (unfiled ? T("，資料夾已移除") : ""),
    );
  else work.stop();
  d.close();
  if (failures.length)
    modal(
      T("有 {0} 個檔案無法匯入", failures.length),
      failures.map(E).join("<br>"),
    );
}
// Only the page in view is drawn. A page that the reader has left stops.
let painting = null;
function stopPainting() {
  painting?.cancel();
  painting = null;
}
async function renderPDF(canvas, i) {
  const work = localTask("render", T("載入 PDF"));
  try {
    await PaperFile.use(doc, (reader) => paintPage(reader, canvas, i, work));
  } catch {
    work.stop();
    if (!canvas.isConnected) return;
    toast(T("無法顯示此頁"));
  }
}
async function paintPage(reader, canvas, i, work) {
  if (!canvas.isConnected) return work.stop();
  work.step(T("載入第 {0} 頁", i + 1), 0.28);
  const p = await reader.getPage(i + 1),
    v = p.getViewport({ scale: (2 * size) / 100 });
  if (!canvas.isConnected) return work.stop();
  canvas.width = v.width;
  canvas.height = v.height;
  if (rawPosition?.i === i) {
    const rect = canvas.getBoundingClientRect();
    area.scrollTop +=
      rect.top -
      area.getBoundingClientRect().top +
      rawPosition.y * rect.height -
      20;
    activeHeading = rawPosition.k;
    pinnedHeading = { k: rawPosition.k, i, offset: area.scrollTop };
    rawPosition = null;
    outline();
  }
  work.step(T("繪製第 {0} 頁", i + 1), 0.56);
  const mine = (painting = p.render({
    canvasContext: canvas.getContext("2d"),
    viewport: v,
  }));
  try {
    await mine.promise;
  } finally {
    if (painting === mine) painting = null;
  }
  if (!canvas.isConnected) return work.stop();
  work.done(T("第 {0} 頁已載入", i + 1));
}
function translateSelection() {
  const i = anchor,
    t = selected;
  return translateWithAI(i, t, picked);
}
// The words at the top of the window. They stay there when the letters of the
// article arrive after it was drawn, or when the window gets another width.
let resting = null,
  restTimer;
function rest() {
  clearTimeout(restTimer);
  resting = { where: visiblePosition(), top: area.scrollTop };
}
function stay() {
  if (!resting || Shelf.isHome()) return;
  restorePosition(resting.where);
  resting.top = area.scrollTop;
}
new ResizeObserver(stay).observe(art);
let readerWidth = innerWidth;
window.onresize = () => {
  const previous = readerWidth;
  readerWidth = innerWidth;
  if (Shelf.isHome() || previous === readerWidth) return;
  // A phone keyboard changes the viewport height while editing in Notes.
  if (previous > 1120 && narrow()) document.body.classList.add("hideleft");
  if (previous > 840 && mobile()) document.body.classList.add("hideright");
  tools();
  stay();
};
