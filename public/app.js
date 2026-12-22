const $ = (q) => document.querySelector(q),
  I = (n) => icons[n] || "",
  E = (s) =>
    String(s ?? "")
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
  pdf,
  raw = false;
const narrow = () => innerWidth <= 1120,
  mobile = () => innerWidth <= 840,
  hidden = (s) => document.body.classList.contains("hide" + s);
function toggle(s) {
  document.body.classList.toggle("hide" + s);
  tools();
}
function layout() {
  document.body.classList.toggle("hideleft", narrow());
  document.body.classList.toggle("hideright", mobile());
  tools();
}
function toast(s) {
  clearTimeout(timer);
  $("#toast").textContent = s;
  $("#toast").hidden = false;
  timer = setTimeout(() => ($("#toast").hidden = true), 3000);
}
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
    B("x", "", "d.close()", "", "Close") +
    "</div>" +
    h;
  d.showModal();
}
function store() {
  return db.transaction("docs").objectStore("docs");
}
function save() {
  if (!db || !doc) return;
  Catalog.write(db, doc)
    .then(() => Shelf.changed())
    .catch(() => toast("儲存失敗，請檢查瀏覽器空間或重新整理書庫。"));
}
async function startLibrary() {
  Shelf.init();
  updateProfileTitle();
  aiLabel();
  let work;
  const loading = setTimeout(() => {
    work = localTask("startup", "載入論文庫");
  }, 180);
  try {
    const last = readPreference("current");
    db = await Catalog.open(last === null ? null : Number(last), () => {
      clearTimeout(loading);
      work?.stop();
      Shelf.message("請先關閉其他開著舊版 Margin 的分頁，書庫會自動載入。");
    });
    db.onversionchange = () => {
      db.close();
      toast("書庫已更新，請重新整理這個分頁。");
    };
    if (last === "0") savePreference("current", "");
    await Shelf.refresh();
    clearTimeout(loading);
    work?.done("論文庫已就緒");
  } catch {
    clearTimeout(loading);
    work?.stop();
    Shelf.message(
      "無法開啟本機書庫。請使用一般瀏覽器分頁並允許網站儲存資料。",
      true,
    );
  }
  if (new URLSearchParams(location.search).get("gemini") === "1" && !d.open)
    settingsAI();
}
queueMicrotask(startLibrary);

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
  speaker.start(key, text, translated);
}
function changeSpeechRate(value) {
  speaker.setRate(Number(value));
  savePreference("margin.speechRate", value);
}
const playState = (state) =>
  ({
    playing: ["pause", "暫停朗讀"],
    loading: ["pause", "暫停朗讀"],
    paused: ["play", "繼續朗讀"],
    ended: ["play", "重新朗讀"],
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
      : ["speaker", b.dataset.layer === "2" ? "朗讀譯文" : "朗讀原文"];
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
      playing: translated ? "正在朗讀譯文" : "正在朗讀原文",
      loading: "準備朗讀",
      paused: "已暫停",
      ended: "朗讀完成",
    }[state.state];
    const [icon, action] = playState(state.state);
    const button = $("#readToggle");
    button.innerHTML = I(icon);
    button.title = action;
    button.setAttribute("aria-label", action);
    $("#readStatus").textContent = label;
    $("#readStatus").title = state.offline
      ? "使用本機備用語音"
      : "使用裝置內建語音";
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
window.addEventListener("pagehide", () => speaker.stop());

function openDoc(obj) {
  Shelf.enterReader(obj.id);
  obj.lastOpened = Date.now();
  if (db)
    Catalog.write(db, obj, { opened: true }).catch(() =>
      toast("無法更新最近閱讀的紀錄。"),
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
  memoBinding = null;
  clearSelection();
  const migrated = Annotations.migrate(doc);
  if (migrated.changed) save();
  if (migrated.ambiguous) toast("有重複的舊標記，請到 Notes 點「選擇位置」。");
  byPage = false;
  openedTranslations.clear();
  foldedTranslations.clear();
  pinnedHeading = null;
  activeHeading = doc.sections?.length ? 0 : -1;
  rawPosition = null;
  size = typeSettings.size;
  pdf = null;
  savePreference("current", doc.id);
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
  indexOlderPaper(doc);
  aiOpen();
}
function readingNavigation() {
  if (raw || byPage) {
    return (
      "<div class=row>" +
      B("chevron-left", "", "jump(page-1)", "", "Previous") +
      '<input aria-label="Page" value="' +
      (page + 1) +
      '" onchange="jump(+this.value-1)"> &nbsp;/ ' +
      doc.parts.length +
      B("chevron-right", "", "jump(page+1)", "", "Next") +
      "</div>"
    );
  }
  if (!sections().length) return '<div class="section-current">全文</div>';
  const k = Math.max(0, activeHeading);
  const title = E(sections()[k]?.title || "全文");
  return (
    '<div class="row section-nav">' +
    B("chevron-left", "", "stepSection(-1)", "", "上一節") +
    '<button class="section-current" title="' +
    title +
    '" aria-label="章節目錄" onclick="sectionList()">' +
    "<span>" +
    title +
    "</span>" +
    I("chevron-down") +
    "</button>" +
    '<button title="下一節" aria-label="下一節" onclick="stepSection(1)" ' +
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
    "Sections",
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
      ? B("panel-left", "", "toggle(&quot;left&quot;)", "", "Outline")
      : "") +
    readingNavigation() +
    '<span class="divider wide"></span><div class="row wide">' +
    B("minus", "", "zoom(-10)", "", "Zoom out") +
    B("", size + "%", "zoom(100-size)") +
    B("plus", "", "zoom(10)", "", "Zoom in") +
    "</div><button id=typeButton class=type-button title='閱讀排版 · 行距與字距' aria-label='閱讀排版 · 行距與字距' aria-haspopup=dialog onclick='typePanel()'>Aa</button><div class=push></div>" +
    B(
      "languages",
      raw ? "PDF" : mode ? "Original" : "Bilingual",
      "modes()",
      mode && !raw ? "" : "active",
    ) +
    B("search", "", "findText()", "", "Search") +
    B(
      "bookmark",
      "",
      "bookmark()",
      doc.saved.includes(page) ? "active" : "",
      "Bookmark",
    ) +
    B("panel-right", "", "toggle(&quot;right&quot;)", "", "Research tools");
}
const defaults = { size: 100, lines: 1.9, tracking: 2 };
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
} catch {}
size = typeSettings.size;
function applyType() {
  art.style.fontSize = size * 0.17 + "px";
  art.style.width = raw ? size + "%" : "";
  art.style.setProperty("--leading", String(typeSettings.lines));
  art.style.setProperty("--tracking", typeSettings.tracking / 100 + "em");
}
function measure(key) {
  const n = typeSettings[key];
  return key === "lines" ? n.toFixed(1) + " 倍" : n + "%";
}
function setType(key, value) {
  const [min, max] = limits[key];
  if (raw) return;
  // Keep the current section on screen when reflow changes earlier pages.
  const start = area.getBoundingClientRect().top;
  const current =
    activeHeading >= 0 && sections()[activeHeading]?.i === page
      ? $("#section" + activeHeading)
      : null;
  const target = current || $("#p" + page);
  const rel = target ? target.getBoundingClientRect().top - start : 0;
  const ratio = target && rel < 0 ? -rel / Math.max(1, target.offsetHeight) : 0;
  typeSettings[key] = Math.min(max, Math.max(min, +value));
  size = typeSettings.size;
  applyType();
  if (target && area.scrollTop > 0)
    area.scrollTop +=
      target.getBoundingClientRect().top -
      start +
      (ratio ? ratio * target.offsetHeight : -rel);
  savePreference("margin.appearance", JSON.stringify(typeSettings));
  if ($("#reading-" + key)) {
    $("#reading-" + key).value = typeSettings[key];
    $("#output-" + key).textContent = measure(key);
    $("#reading-" + key).setAttribute("aria-valuetext", measure(key));
  }
  if (key === "size") tools();
}
function resetType() {
  for (const key of Object.keys(defaults)) setType(key, defaults[key]);
}
function typePanel() {
  const pos = $("#typeButton").getBoundingClientRect();
  const rows = Object.entries({ size: "字級", lines: "行距", tracking: "字距" })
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
  modal(
    "閱讀排版",
    raw
      ? '<p class="fixed-note">PDF 保留原始排版。切換到原文即可調整行距和字距。</p>' +
          B("book-open", "切換到原文", "switchMode(1);typePanel()", "green")
      : rows +
          '<div class="row spread type-footer">' +
          B("", "恢復預設", "resetType()", "muted") +
          B("check", "完成", "d.close()", "green") +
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
const sections = () =>
  PaperOutline.bodySections(doc.sections || [], doc.layouts);
async function indexOlderPaper(paper) {
  if (!paper.id || paper.sectionVersion === PaperOutline.version) return;
  indexing = paper;
  const work = localTask("index", "準備辨識章節");
  outline();
  try {
    const reader = paper.file && (pdf || (await parse(paper.file)));
    if (paper !== doc) return;
    if (reader) pdf = reader;
    const result = reader
      ? await PaperOutline.read(reader, paper.parts, (i) => {
          if (paper !== doc) throw new Error("Paper changed");
          work.step(
            i === reader.numPages
              ? "整理段落與小標"
              : "辨識章節 · " + (i + 1) + " / " + reader.numPages,
            0.06 + (0.86 * i) / reader.numPages,
          );
        })
      : { sections: [] };
    if (paper !== doc) return;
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
    work.done("章節整理完成");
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
        const prev = $("#p" + page)?.getBoundingClientRect().top;
        draw();
        if (prev != null)
          area.scrollTop += $("#p" + page).getBoundingClientRect().top - prev;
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
    '<div class="nav-switch">' +
    '<button onclick="chooseOutline(false)" aria-pressed="' +
    !pages +
    '" class="' +
    (!pages ? "selected" : "") +
    '">Sections</button>' +
    '<button onclick="chooseOutline(true)" aria-pressed="' +
    pages +
    '" class="' +
    (pages ? "selected" : "") +
    '">Pages</button></div>';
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
      : B("book-open", "全文", "jump(0,false)", "active")
    : doc.parts
        .map((p, i) =>
          B("", E(p[0]), "jump(" + i + ")", i === page ? "active" : ""),
        )
        .join("");
  nav.innerHTML =
    tabs +
    (!chapters && !pages
      ? '<small class="toc-hint">' +
        (indexing === doc
          ? "正在辨識章節…"
          : "未辨識到章節小標，已連續顯示全文。") +
        "</small>"
      : "") +
    entries +
    (!raw && doc.layouts?.some((l) => l?.publication?.length)
      ? B("file-text", "出版資訊", "openPublication()", "show-publication")
      : "") +
    "<hr>" +
    B(
      "bookmark",
      "Bookmarks<span>" + doc.saved.length + "</span>",
      "bookmarks()",
    ) +
    (db ? B("folder-plus", "管理資料夾", "Shelf.manageCurrent()") : "") +
    B("quote", "Cite paper", "cite()") +
    B("settings-2", "Research focus", "profileSettings('topic')");
  nav.scrollTop = scroll;
  keepVisible(nav.querySelector("button.active"));
  $("#bottom").innerHTML =
    '<div class="row spread"><small>Reading progress</small><b class=accent id=readingPercent></b></div><div class=progress><div id=readingBar></div></div>';
  readingProgress();
}
// Keep a page coordinate on every source slice without making it a visual
// boundary. This also lets notes and Research Card citations use PDF offsets.
let flow = null;
const openedTranslations = new Set(),
  foldedTranslations = new Set();
function inkFor(i, layer, block, s = 0, e) {
  const text = Annotations.textOf(doc, { i, layer, block });
  return Annotations.paint(
    text,
    Annotations.links(doc, i, layer, false, block),
    E,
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
    (block ? 'data-block="' + block + '" ' : "") +
    attributes +
    ">" +
    inkFor(i, layer, block, s, e) +
    "</span>"
  );
}
function listenButton(key, translation = false) {
  const label = translation ? "朗讀譯文" : "朗讀原文";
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
  return (
    '<div class="zh"><div class="paper-text translation">' +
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
    "舊版譯文</summary>" +
    (text ? translatedText(i, text) : "") +
    (old ? '<div class="zh">先前完成的部分譯文\n' + E(old) + "</div>" : "") +
    "</details>"
  );
}
function openPublication() {
  const details = $("#publication");
  if (!details) return;
  if (narrow()) document.body.classList.add("hideleft");
  details.open = true;
  details.scrollIntoView({ block: "start" });
  details.querySelector("summary").focus({ preventScroll: true });
}
function revealPublication(node) {
  const info = node?.closest("#publication");
  if (info) info.open = true;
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
    "出版資訊<span>" +
    flow.publication.length +
    " 項</span>" +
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
function renderFlow() {
  let html = '<div class="paper-text paper-flow">';
  for (const [i, rows] of flow.pages.entries()) {
    const [label, t] = doc.parts[i],
      layout = doc.layouts?.[i];
    const pageAttrs = 'id="p' + i + '" data-page-start="' + i + '"';
    if (byPage)
      html +=
        "<h2 " +
        pageAttrs +
        ' class="page-label"' +
        ">" +
        E(label) +
        (doc.ocrPages?.[i]
          ? "<span class=tag>OCR · 請核對掃描原圖</span>"
          : "") +
        "</h2>";
    if (byPage && layout?.start)
      html +=
        '<div class="running-copy">' +
        rootText(i, 1, 0, layout.start) +
        "</div>";
    for (const [n, r] of rows.entries()) {
      const marker = n === 0 && !byPage ? pageAttrs : "";
      const atom = rootText(i, 1, r.s, r.e, marker);
      if (r.kind === "title") html += "<h1>" + atom + "</h1>";
      else if (r.kind === "byline")
        html += '<p class="paper-byline">' + atom + "</p>";
      else if (r.kind === "heading" || r.kind === "anchor") {
        html +=
          '<span id="section' +
          r.k +
          '" ' +
          (r.kind === "heading"
            ? 'class="paper-heading" role="heading" aria-level="' +
              (2 + Math.min(4, r.depth)) +
              '"'
            : 'class="paper-anchor"') +
          ">" +
          atom +
          "</span>";
      } else if (r.kind === "info-anchor") {
        if (marker) html += '<span class="info-anchor" ' + marker + "></span>";
      } else if (r.kind === "empty") {
        html +=
          "<div " +
          marker +
          ">" +
          (t.trim()
            ? ""
            : B("eye", "無文字層 · 查看 PDF", "page=" + i + ";showPDF()")) +
          "</div>";
      } else {
        if (r.join === undefined || (byPage && n === 0)) {
          html +=
            '<div class="reader-paragraph" data-paragraph="' +
            r.key +
            '"><p class="body-copy">';
        } else html += r.join;
        html += atom;
        if (r.last || (byPage && n === rows.length - 1)) {
          html += "</p>" + paragraphControls(r) + "</div>";
        }
      }
    }
    if (byPage && layout?.end < t.length)
      html +=
        '<div class="running-copy">' +
        rootText(i, 1, layout.end, t.length) +
        "</div>";
    html += legacyTranslation(i);
  }
  return html + publicationHTML() + "</div>";
}
function refreshInk() {
  if (raw) return;
  for (const root of art.querySelectorAll("[data-text]")) {
    const { p, text, block, start, end } = root.dataset;
    root.innerHTML = inkFor(+p, +text, block, +start, +end);
  }
}
function visiblePosition() {
  if (raw || area.scrollTop < 3) return null;
  const edge = area.getBoundingClientRect().top + 26;
  for (const node of art.querySelectorAll('[data-text="1"]')) {
    const rect = node.getBoundingClientRect();
    if (rect.bottom < edge || !rect.height) continue;
    return {
      i: +node.dataset.p,
      start: +node.dataset.start,
      rel: rect.top - edge,
    };
  }
  return null;
}
function restorePosition(where) {
  if (!where || raw) return;
  const el =
    art.querySelector(
      '[data-p="' +
        where.i +
        '"][data-text="1"][data-start="' +
        where.start +
        '"]',
    ) || $("#p" + where.i);
  revealPublication(el);
  if (el)
    area.scrollTop +=
      el.getBoundingClientRect().top -
      area.getBoundingClientRect().top -
      26 -
      where.rel;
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
    "Bookmarks",
    doc.saved
      .map((i) => B("bookmark", E(doc.parts[i][0]), "jump(" + i + ")"))
      .join("") || "點選閱讀工具列的書籤圖示，即可收藏目前章節。",
  );
}
function jump(i, glow = true) {
  d.close();
  rawPosition = null;
  pinnedHeading = null;
  page = Math.max(0, Math.min(doc.parts.length - 1, Math.floor(i) || 0));
  if (narrow()) document.body.classList.add("hideleft");
  if (mobile()) document.body.classList.add("hideright");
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
}
function update() {
  if (doc.pos !== page) {
    doc.pos = page;
    save();
  }
  activeHeading = currentHeading();
  tools();
  outline();
}
area.onscroll = () => {
  if (Shelf.isHome()) return;
  pop.hidden = true;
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
  if (raw) {
    speaker.stop();
    art.innerHTML = "<canvas></canvas>";
    renderPDF($("canvas"), page);
    return;
  }
  flow = ReadingFlow.build(doc);
  const titleEnd = flow.titleEnd;
  const front =
    doc.parts[0]?.[1]?.slice(titleEnd, doc.layouts?.[0]?.front || 0) || "";
  const byline =
    doc.author && front.toLowerCase().includes(doc.author.toLowerCase())
      ? ""
      : doc.author;
  art.innerHTML =
    '<div class="row spread meta">' +
    "<span class=tag>PDF</span>" +
    B("file-text", "View PDF", "showPDF()") +
    "</div>" +
    (titleEnd ? "" : "<h1>" + E(doc.title) + "</h1>") +
    '<div class="meta article-author">' +
    E(byline) +
    "</div>" +
    (titleEnd ? "" : "<hr>") +
    renderFlow();
  Shelf.attachDescription();
  syncSpeech();
  readingProgress();
}
function modes() {
  modal(
    "Reading mode",
    B("book-open", "Original · 原文", "switchMode(1)") +
      B("languages", "Bilingual · 中英對照", "switchMode(0)") +
      '<small class="paragraph-hint">點段落旁的翻譯圖示，就能翻譯該段。中英對照會展開已儲存的譯文。</small>' +
      B("file-text", "PDF · 保留圖表排版", "showPDF()") +
      "<hr>" +
      B("", "Aa　閱讀排版 · 字級、行距與字距", "d.close();typePanel()"),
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
    "Search paper",
    '<input id=q placeholder="搜尋關鍵字…" oninput="results(this.value)"><div id=results></div>',
  );
  $("#q").focus();
}
function results(q) {
  const query = q.trim().toLowerCase();
  const translated = [];
  if (query) {
    for (const block of flow.blocks.values()) {
      const text = translatedParagraph(block);
      const j = text.toLowerCase().indexOf(query);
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
            "段落譯文",
            "goTranslation('" + block.key + "')",
            "ref",
          ) +
          "</div>",
      );
    }
  }
  $("#results").innerHTML =
    translated.join("") +
      matches(q)
        .map((i) => hit(i, q))
        .join("") || "沒有符合的段落";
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
    revealPublication(el);
    area.scrollTop +=
      el.getBoundingClientRect().top - area.getBoundingClientRect().top - 90;
    el.classList.add("flash");
  }
}
function matches(q) {
  return doc.parts.flatMap((a, i) =>
    a.join(" ").toLowerCase().includes(q.trim().toLowerCase()) ? [i] : [],
  );
}
function hit(i, q) {
  let s = doc.parts[i].join(" "),
    j = s.toLowerCase().indexOf(q.toLowerCase());
  return (
    "<div class=card>" +
    E(s.slice(Math.max(0, j - 45), j + 120)) +
    ref(i) +
    "</div>"
  );
}
function ref(i) {
  return B(
    "book-open",
    E(doc.parts[i][0]) + " · " + (i + 1),
    "jump(" + i + ")",
    "ref",
  );
}

const fields = [
  [
    "crosshair",
    "Research Question",
    /hypothes|aim of|we investigate|we examine|we explor|research question/i,
  ],
  [
    "flask-conical",
    "Methodology",
    /participants|we recruited|we conducted|subjects were|experiment involved/i,
    "#ede9fc",
    "#7854be",
  ],
  [
    "lightbulb",
    "Key Findings",
    /we found|results (show|indicat|suggest)|findings (show|suggest)|significant (effect|difference)/i,
    "#fff1d5",
    "#b88012",
  ],
  [
    "triangle-alert",
    "Limitations",
    /limitation|limited by|caution should|cannot rule out/i,
    "#ffebe4",
    "#b95f42",
  ],
  ["users", "Participants", /participants|volunteers|subjects were/i],
  [
    "network",
    "Variables",
    /dependent variable|independent variable|measured|outcome measure/i,
  ],
  ["brain", "Future Research", /future (work|stud|research)|further research/i],
];
function extract(re, paper = doc) {
  for (let i = 0; i < paper.parts.length; i++) {
    let s = Evidence.bodyRanges(paper, i)
      .map((r) => r.t.trim())
      .join(" ")
      .split(/(?<=[.!?。])\s+/)
      .find((t) => t.length > 22 && re.test(t));
    if (s) return [s.slice(0, 420) + (s.length > 420 ? "…" : ""), i];
  }
  return ["未找到明確敘述，請核對原文。", -1];
}
function relation() {
  let terms = topic.toLowerCase().match(/[a-z]{3,}|[\u4e00-\u9fff]{2,}/g) || [],
    hits = terms.filter((t) => matches(t).length);
  return (
    '<div class=project><div class="row spread"><b>' +
    I("link-2") +
    " Research focus</b>" +
    B("pencil", "", "profileSettings('topic')", "", "Edit") +
    '</div><div style="margin:7px 0">' +
    (topic ? E(topic) : "設定研究方向後，就能找出論文裡相關的段落。") +
    "</div>" +
    (topic ? aiConnection() : "") +
    (!topic
      ? ""
      : hits.length
        ? "相關關鍵字" +
          hits
            .map((t) =>
              B(
                "search",
                E(t),
                "findText();$(&quot;#q&quot;).value=this.textContent.trim();results(this.textContent.trim())",
              ),
            )
            .join("")
        : "尚無相符關鍵字，試試英文同義詞。") +
    "</div>"
  );
}
function side(n = tab) {
  if (!doc) return;
  if (n !== 1) memoBinding = null;
  tab = n;
  $("#tabs").innerHTML =
    ["Research", "Notes", "Ask"]
      .map((t, i) =>
        B(
          ["sparkles", "notebook-pen", "messages-square"][i],
          t,
          "side(" + i + ")",
          i === n ? "on" : "",
        ),
      )
      .join("") + B("x", "", "toggle(&quot;right&quot;)", "mobile", "Close");
  $("#side").innerHTML =
    n === 0
      ? aiResearch()
      : n === 1
        ? '<div class="row spread"><h3>Notes & highlights</h3>' +
          B("download", "", "exportNotes()", "", "Export") +
          '</div><div class="reader-description"></div><div id="memoContext"></div><textarea id=memo aria-label="頁面或選取段落的筆記" placeholder="寫下這一頁的想法，或先反白內文來連結筆記…"></textarea>' +
          B("plus", "Add note", "addNote()", "green") +
          doc.notes
            .map(
              (a, i) =>
                '<div class="card entry note-card">' +
                (a.quote
                  ? '<button class="note-quote" onclick="' +
                    (a.ranges?.some((r) => Annotations.valid(doc, r))
                      ? "showEntry(0," + i + ")"
                      : "pickPosition(0," + i + ")") +
                    '"><mark class="' +
                    Annotations.color(a.color) +
                    '">' +
                    E(a.quote) +
                    "</mark></button>"
                  : "") +
                '<div class="break">' +
                E(a.t) +
                "</div>" +
                '<div class="row entry-actions">' +
                notePosition(0, i) +
                (a.muted
                  ? B(
                      "highlighter",
                      "",
                      "restoreInk(" + i + ")",
                      "",
                      "恢復畫線",
                    )
                  : "") +
                B("pencil", "", "editNote(" + i + ")", "", "編輯筆記") +
                B("trash-2", "", "removeItem(0," + i + ")", "", "刪除筆記") +
                "</div></div>",
            )
            .join("") +
          "<hr><small>點選引文可回到標記位置。點內文的畫線能換色或移除。</small>" +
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
                E(a.t) +
                "</mark></button>" +
                '<div class="row entry-actions">' +
                notePosition(1, i) +
                B("trash-2", "", "removeItem(1," + i + ")", "", "刪除畫線") +
                "</div></div>",
            )
            .join("")
        : aiShowAsk
          ? aiChat()
          : "<h3>Ask this paper</h3>" +
            aiModeSwitch() +
            '<small>本機搜尋相關段落與研究重點，不會上傳全文。</small><textarea id=query placeholder="輸入問題或原文關鍵字…"></textarea>' +
            B("search", "查找依據", "ask()", "green") +
            "<div id=answers></div><hr>" +
            ["研究方法是什麼？", "有哪些研究限制？", "研究結果是什麼？"]
              .map((t) =>
                B("messages-square", t, "ask(this.textContent.trim())"),
              )
              .join("") +
            relation();
  if (n === 1) {
    showMemoContext();
    Shelf.updateDescription();
  }
  $("#side").scrollTop = 0;
}
function updateProfileTitle() {
  const name = readPreference("margin.profileName");
  $(".profile-btn").title = name ? name + " · Profile 設定" : "Profile 設定";
}
function profileSettings(section = "profile") {
  const focusOnly = section === "topic";
  const form = Shelf.form(
    focusOnly ? "研究方向" : "Profile 設定",
    (focusOnly
      ? ""
      : '<label class="shelf-field">顯示名稱<input name="profileName" maxlength="40" placeholder="輸入暱稱" value="' +
        E(readPreference("margin.profileName")) +
        '"></label>') +
      '<label class="describe-label">研究方向<textarea name="topic" aria-describedby="topicHelp" placeholder="輸入研究方向或英文關鍵字">' +
      E(topic) +
      '</textarea></label><small class="describe-help" id="topicHelp">啟用 AI 後，可分析論文與研究方向的關聯。</small>',
    "儲存",
    ({ elements }) => {
      if (!focusOnly) {
        const name = elements.profileName.value.trim();
        savePreference("margin.profileName", name);
        if (readPreference("margin.profileName") !== name)
          throw Error("無法儲存顯示名稱，請檢查瀏覽器的儲存空間與權限。");
        updateProfileTitle();
      }
      const nextTopic = elements.topic.value.trim();
      const changed = nextTopic !== topic;
      if (changed) {
        savePreference("topic", nextTopic);
        if (readPreference("topic") !== nextTopic)
          throw Error("無法儲存研究方向，請檢查瀏覽器的儲存空間與權限。");
        topic = nextTopic;
      }
      d.close();
      if (!Shelf.isHome() && (focusOnly || changed)) {
        side();
        if (hidden("right")) toggle("right");
        $("#side").scrollTop = $("#side").scrollHeight;
      }
      toast(focusOnly ? "已儲存研究方向。" : "已儲存 Profile 設定。");
    },
  );
  (form.elements.profileName || form.elements.topic).focus();
}
const glossary = [
  [
    /default.mode|預設模式|dmn/i,
    "預設模式網路（DMN）常與回憶、思考自己等內在活動有關。活動增加本身不能證明一個人在放空。",
  ],
  [
    /dorsal attention|背側注意/i,
    "背側注意力網路（DAN）幫助你根據目標選擇要注意的事物，例如追蹤影片中的角色。",
  ],
  [/fmri|磁振/i, "功能性磁振造影透過血氧變化間接推估腦部活動。"],
  [/anova/i, "變異數分析用組間與組內變異來檢驗多組平均數是否有差異。"],
  [/within.subject/i, "受試者內設計讓同一位受試者經歷各種實驗條件。"],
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
    out = g ? "<div class=card>術語解釋<br>" + g[1] + "</div>" : "";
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
  $("#answers").innerHTML = out || "找不到對應內容，請試試論文中的英文關鍵字。";
}
let picked = [],
  memoBinding = null,
  editing = null,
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
function palette(shade, inEditor = false) {
  return (
    '<div class="swatches" role="group" aria-label="畫線顏色">' +
    shadeList
      .map((c, n) => {
        const label = Annotations.colors[c];
        return (
          '<button type="button" class="swatch ' +
          c +
          '" title="' +
          label +
          '" aria-label="' +
          label +
          '畫線" aria-pressed="' +
          (shade === c) +
          '" onclick="' +
          (inEditor ? "noteShade" : "highlight") +
          "(" +
          n +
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
    return toast("文字已變動，請重新選取。");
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
  if (!target && !$("#memo")?.value.trim()) {
    memoBinding = { ranges, color: chosenShade() };
    showMemoContext();
  }
  const preview = note
    ? '<button class="inline-note" onclick="editNote(' +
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
        "刪除",
        "eraseInk()",
        "erase-ink",
        note ? "刪除畫線，保留筆記" : "刪除畫線",
      )
    : "";
  pop.innerHTML =
    preview +
    '<div class="row ink-row">' +
    '<div class="format-tools">' +
    formatButton("bold", "粗體", "B", ranges) +
    formatButton("underline", "底線", "U", ranges) +
    "</div>" +
    B("highlighter", "", "highlight()", "quick-ink", "使用目前顏色畫線") +
    palette(chosenShade()) +
    '</div><div class="row ink-tools">' +
    B(
      "pencil",
      note ? "編輯筆記" : "筆記",
      "editNote(" + doc.notes.indexOf(note) + ")",
    ) +
    B("sparkles", "解釋", "aiExplain()") +
    B("languages", "翻譯", "translateSelection()") +
    remove +
    "</div>";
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
art.addEventListener("click", (ev) => {
  const button = ev.target.closest("mark[data-main]");
  if (!button || !getSelection().isCollapsed) return;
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
document.addEventListener("pointerdown", (e) => {
  if (!pop.contains(e.target)) {
    const writing =
      e.target.closest("#memo,#memoContext,#tabs") ||
      e.target.closest('button[onclick="addNote()"]');
    if (!writing && !$("#memo")?.value.trim()) detachMemo();
    pop.hidden = true;
    clearTimeout(selectionTimer);
  }
});
pop.addEventListener("mousedown", (e) => e.preventDefault());
pop.addEventListener("click", (e) => {
  if (e.target.closest("[data-format]")) return;
  if (e.target.closest("button")) {
    pop.hidden = true;
    if (!$("#memo")?.value.trim()) detachMemo();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !pop.hidden) {
    clearSelection();
    if (!$("#memo")?.value.trim()) detachMemo();
    e.preventDefault();
  }
});
function refreshNotes() {
  if (tab !== 1) return;
  const memo = $("#memo")?.value || "",
    top = $("#side").scrollTop;
  side(1);
  $("#memo").value = memo;
  $("#side").scrollTop = top;
}
function inkChanged() {
  clearSelection();
  save();
  refreshInk();
  refreshNotes();
}
function highlight(n) {
  const c = shadeList[n] || chosenShade();
  if (!Annotations.apply(doc, picked, c))
    return toast("文字已變動，請重新選取。");
  rememberShade(c);
  inkChanged();
}
function eraseInk() {
  const hadNote = doc.notes.some((n) => Annotations.same(n.ranges, picked));
  Annotations.erase(doc, picked);
  inkChanged();
  toast(hadNote ? "已刪除畫線，筆記保留在 Notes。" : "已刪除畫線");
}
function detachMemo() {
  memoBinding = null;
  showMemoContext();
}
function showMemoContext() {
  const el = $("#memoContext");
  if (!el) return;
  if (!memoBinding) {
    el.replaceChildren();
    return;
  }
  const { ranges, color } = memoBinding;
  el.innerHTML =
    '<div class="row spread"><span><mark class="' +
    color +
    '">' +
    E(Annotations.quote(ranges)) +
    "</mark></span>" +
    B("x", "", "detachMemo()", "", "取消連結引文") +
    "</div>";
}
function addNote() {
  const t = $("#memo").value.trim();
  if (!t) return;
  if (memoBinding) {
    const { ranges, color } = memoBinding;
    if (!ranges.every((r) => Annotations.valid(doc, r)))
      return toast("文字已變動，請重新選取。");
    doc.notes.unshift({
      t,
      quote: Annotations.quote(ranges),
      i: ranges[0].i,
      ranges,
      color,
    });
    Annotations.apply(doc, ranges, color);
    detachMemo();
    toast("已儲存筆記並標記選取文字");
  } else doc.notes.unshift({ t, i: page });
  $("#memo").value = "";
  inkChanged();
  $("#side").scrollTop = 0;
}
function editNote(i = -1) {
  const old = doc.notes[i],
    ranges = old ? old.ranges || [] : picked;
  if (!old && !ranges.length) return;
  editing = {
    paper: doc,
    old,
    ranges,
    color: old ? Annotations.color(old.color) : chosenShade(),
  };
  const q = old?.quote || Annotations.quote(ranges);
  clearSelection();
  modal(
    old ? "編輯筆記" : "新增筆記",
    (q
      ? '<blockquote><mark id="noteQuote" class="' +
        editing.color +
        '">' +
        E(q) +
        "</mark></blockquote>"
      : "") +
      '<textarea id="edit" aria-label="筆記內容" placeholder="寫下你的想法…">' +
      E(old?.t || "") +
      "</textarea>" +
      '<div class="row spread">' +
      (ranges.length ? palette(editing.color, true) : "<span></span>") +
      B("check", "儲存筆記", "finishNote()", "green") +
      "</div>",
  );
  d.className = "note-editor";
  $("#edit").focus();
}
function noteShade(n) {
  editing.color = shadeList[n];
  editing.restore = true;
  $("#noteQuote").className = editing.color;
  d.querySelectorAll(".swatch").forEach((el, k) =>
    el.setAttribute("aria-pressed", k === n),
  );
}
function finishNote() {
  const t = $("#edit").value.trim();
  if (!t) {
    $("#edit").focus();
    return;
  }
  if (!editing || editing.paper !== doc) return;
  const { old, ranges, color } = editing;
  if (old) {
    old.t = t;
    old.color = color;
    if (editing.restore) Annotations.apply(doc, ranges, color);
  } else {
    doc.notes.unshift({
      t,
      quote: Annotations.quote(ranges),
      i: ranges[0].i,
      ranges,
      color,
    });
    Annotations.apply(doc, ranges, color);
  }
  editing = null;
  d.close();
  inkChanged();
  if (!old && tab === 1) $("#side").scrollTop = 0;
  toast(
    ranges.length && !old?.muted ? "已儲存筆記並標記選取文字" : "已儲存筆記",
  );
}
function reveal(i) {
  if (hidden("right")) toggle("right");
  side(i);
}
function removeItem(m, i) {
  (m ? doc.marks : doc.notes).splice(i, 1);
  inkChanged();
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
      "選擇位置",
      "pickPosition(" + m + "," + i + ")",
      "ref",
    );
  if (!linked) return ref(entry.i);
  const r = entry.ranges.find((r) => Annotations.valid(doc, r));
  return B(
    "book-open",
    "p. " + (r.i + 1) + (r.layer === 2 ? " · 譯文" : ""),
    "showEntry(" + m + "," + i + ")",
    "ref",
    "查看標記位置",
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
        doc.paragraphTranslations?.[r.block]?.owner || r.block,
      );
    else byPage = true;
  }
  const layout = doc.layouts?.[r.i];
  if (r.layer === 1 && (r.s < layout?.start || r.s >= layout?.end))
    byPage = true;
  draw();
  if (r.block && $("#prior-" + r.block)) $("#prior-" + r.block).open = true;
  if (!r.block && r.layer === 2 && $("#prior-" + r.i))
    $("#prior-" + r.i).open = true;
  jump(r.i, false);
  const el = art.querySelector('[data-ink~="' + (m ? "m" : "n") + i + '"]');
  if (el) {
    revealPublication(el);
    area.scrollTop +=
      el.getBoundingClientRect().top - area.getBoundingClientRect().top - 90;
    el.classList.add("ink-focus");
  } else if (entry.muted) {
    focusTextRange(r);
  }
}
function focusTextRange(r) {
  const root = [
    ...art.querySelectorAll(
      '[data-p="' + r.i + '"][data-text="' + r.layer + '"]',
    ),
  ].find(
    (el) =>
      el.dataset.block === r.block &&
      +el.dataset.start <= r.s &&
      +el.dataset.end > r.s,
  );
  if (!root) return;
  revealPublication(root);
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
function pickPosition(m, i) {
  const entry = storedEntry(m, i);
  const matches = Annotations.occurrences(
    doc,
    entry.i,
    m ? entry.t : entry.quote,
  );
  modal(
    "選擇標記位置",
    matches.length
      ? "<small>第 " +
          (entry.i + 1) +
          " 頁 · 請選擇你要標記的那一處。</small>" +
          matches
            .map((r, k) => {
              const text = Annotations.textOf(doc, r);
              return (
                '<button class="context-match" onclick="placeEntry(' +
                m +
                "," +
                i +
                "," +
                k +
                ')"><small>' +
                (r.layer === 1 ? "原文" : "譯文") +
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
      : "目前找不到相同的文字，筆記和引文仍保留在 Notes。",
  );
}
function placeEntry(m, i, k) {
  const entry = storedEntry(m, i);
  const r = Annotations.occurrences(doc, entry.i, m ? entry.t : entry.quote)[k];
  if (!r) return;
  entry.ranges = [r];
  delete entry.muted;
  d.close();
  inkChanged();
  showEntry(m, i);
}

function cite() {
  modal(
    "Citation · APA 7",
    "<small>" +
      "請依原文補上作者、年份、期刊與 DOI。" +
      '</small><textarea id=citation style="height:165px">' +
      E(doc.cite) +
      "</textarea>" +
      B("copy", "Save & copy", "copyCite()", "green"),
  );
}
async function copyCite() {
  doc.cite = $("#citation").value;
  save();
  try {
    await navigator.clipboard.writeText(doc.cite);
    d.close();
    toast("已複製");
  } catch {
    $("#citation").select();
  }
}
function exportNotes() {
  const work = localTask("export", "整理筆記與畫線");
  let text = [
      "# " + doc.title,
      doc.cite,
      ...(topic ? ["Research focus: " + topic] : []),
      ...(Shelf.description(doc.id)
        ? ["## 內容註記", Shelf.description(doc.id)]
        : []),
      ...fields.map(
        (f, k) =>
          "## " +
          f[1] +
          "\n" +
          (doc.insights?.fields?.[k]?.generated ? "[AI] " : "") +
          aiSummary(doc, k)[0] +
          "\n" +
          (doc.insights?.fields?.[k]?.refs || [])
            .map((c) => doc.parts[c.i][0] + ": " + c.t)
            .join("\n"),
      ),
      "## AI Q&A",
      ...(doc.insights?.chat || []).map(
        (h) =>
          h.q +
          "\n" +
          h.a +
          "\n" +
          h.refs.map((c) => doc.parts[c.i][0] + ": " + c.t).join("\n"),
      ),
      "## Notes",
      ...[...doc.notes, ...doc.marks].map(
        (a) =>
          "[" +
          doc.parts[a.i][0] +
          "] " +
          (a.quote ? "> " + a.quote + "\n" : "") +
          a.t,
      ),
    ].join("\n\n"),
    a = document.createElement("a");
  work.step("建立筆記檔案", 0.75);
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = "Margin-notes.md";
  a.click();
  work.done("筆記檔案已建立");
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function library() {
  return Shelf.home();
}
function loadDoc(id, at = null) {
  if (!db || !id) return Shelf.home();
  const work = localTask("load", "開啟論文", d.open ? d : $("#paperTasks"));
  const r = store().get(id);
  r.onerror = () => {
    work.stop();
    toast("無法讀取論文");
  };
  r.onsuccess = () => {
    if (!r.result) {
      work.stop();
      toast("這篇論文已不在書庫。");
      return Shelf.refresh();
    }
    work.done("論文已開啟");
    openDoc(r.result);
    if (at !== null) jump(at);
  };
}
async function parse(file) {
  let lib = await import("./pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";
  return lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;
}
upload.onchange = () => {
  const files = Array.from(upload.files);
  upload.value = "";
  if (files.length) importPapers(files, Shelf.activeFolder());
};

async function importPapers(files, folderId = 0) {
  if (!db) return toast("請先允許網站儲存資料，再匯入 PDF。");
  files = files.filter(
    (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name),
  );
  if (!files.length) return toast("請選擇 PDF 檔案。");
  const count = files.length;
  modal("匯入 PDF", '<div id="status"></div>');
  const host = $("#status"),
    work = localTask("import", "正在開啟 PDF", host);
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
    let p,
      writing = false;
    try {
      step("開啟 PDF", 0);
      p = await parse(file);
      if (cancelled()) break;
      step("讀取論文資料", 0.06);
      const m = (await p.getMetadata()).info || {},
        { parts, sections, layouts } = await PaperOutline.read(p, null, (i) => {
          if (cancelled()) throw new DOMException("Cancelled", "AbortError");
          step(
            i === p.numPages
              ? "整理章節與段落"
              : "讀取文字層 · " + (i + 1) + " / " + p.numPages,
            0.1 + (0.8 * i) / p.numPages,
          );
        });
      if (cancelled()) break;
      const title =
          String(m.Title || "").trim() || file.name.replace(/\.pdf$/i, ""),
        author = m.Author || "";
      const paper = {
        id: Date.now(),
        file,
        title,
        author,
        parts,
        sections,
        layouts,
        sectionVersion: PaperOutline.version,
        cite:
          (author || "[Authors]") +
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
      step("儲存至書庫", 0.95);
      writing = true;
      const result = await Catalog.write(db, paper, {
        insert: true,
        folder: folderId,
      });
      imported++;
      if (result.unfiled) unfiled = true;
      if (cancelled()) break;
      if (count === 1) {
        Shelf.imported(folderId);
        openDoc(paper);
        pdf = p;
        p = null;
        work.done(unfiled ? "資料夾已移除，PDF 已存入未分類" : "PDF 匯入完成");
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
            ? "儲存失敗，請檢查瀏覽器空間。"
            : "無法讀取，請確認是未加密的 PDF。"),
      );
    } finally {
      if (p) p.destroy().catch(() => {});
    }
  }
  if (imported && Shelf.isHome()) {
    Shelf.imported(folderId);
    await Shelf.refresh();
  }
  if (cancelled()) return work.stop();
  if (imported)
    work.done(
      "已匯入 " + imported + " 篇論文" + (unfiled ? "，資料夾已移除" : ""),
    );
  else work.stop();
  d.close();
  if (failures.length)
    modal(
      "有 " + failures.length + " 個檔案無法匯入",
      failures.map(E).join("<br>"),
    );
}
async function renderPDF(canvas, i) {
  const work = localTask("render", "載入 PDF");
  try {
    const reader = pdf || (await parse(doc.file));
    if (!canvas.isConnected) return work.stop();
    pdf = reader;
    work.step("載入第 " + (i + 1) + " 頁", 0.28);
    let p = await reader.getPage(i + 1),
      v = p.getViewport({ scale: (2 * size) / 100 });
    canvas.width = v.width;
    canvas.height = v.height;
    if (!canvas.isConnected) return work.stop();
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
    work.step("繪製第 " + (i + 1) + " 頁", 0.56);
    await p.render({ canvasContext: canvas.getContext("2d"), viewport: v })
      .promise;
    if (!canvas.isConnected) return work.stop();
    work.done("第 " + (i + 1) + " 頁已載入");
  } catch {
    work.stop();
    if (!canvas.isConnected) return;
    toast("無法顯示此頁");
  }
}
function translateSelection() {
  const i = anchor,
    t = selected;
  return translateWithAI(i, t, picked[0]);
}
window.onresize = () => {
  if (Shelf.isHome()) return;
  if (narrow()) document.body.classList.add("hideleft");
  if (mobile()) document.body.classList.add("hideright");
  tools();
};

let libraryDocs = [];
function compare() {
  modal(
    "Compare papers",
    '<small>優先比較 AI 已整理的內容，其餘欄位顯示原文關鍵句。請核對出處。</small><div style="overflow:auto;margin:15px 0"><table><tr><th>Research Card</th>' +
      libraryDocs.map((o) => "<th>" + E(o.title) + "</th>").join("") +
      "</tr>" +
      fields
        .map(
          (f, k) =>
            "<tr><td>" +
            f[1] +
            "</td>" +
            libraryDocs
              .map((o) => {
                let [t, i] = aiSummary(o, k);
                return (
                  "<td>" +
                  (o.insights?.fields?.[k]?.generated
                    ? "<span class=ai-tag>AI</span>"
                    : "") +
                  E(t) +
                  (i >= 0
                    ? B(
                        "book-open",
                        E(o.parts[i][0]),
                        "fromTable(" + o.id + "," + i + ")",
                        "ref",
                      )
                    : "") +
                  "</td>"
                );
              })
              .join("") +
            "</tr>",
        )
        .join("") +
      "</table></div>" +
      B("library", "Library", "library()"),
  );
  d.className = "compare";
}
function fromTable(id, i) {
  loadDoc(id, i);
}
