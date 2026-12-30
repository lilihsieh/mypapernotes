// Paper-specific state stays with the existing IndexedDB document.
let aiEnabled = Gemini.active(),
  aiAuto = readPreference("margin.geminiAuto") !== "off",
  autoKept = true;
// Another tab may have moved the switch. When this browser cannot store it, the
// choice still counts in this tab.
function autoOn() {
  const stored = autoKept && readPreference("margin.geminiAuto");
  if (stored) aiAuto = stored !== "off";
  return aiAuto;
}
function setAuto(on) {
  aiAuto = on;
  autoKept = savePreference("margin.geminiAuto", on ? "on" : "off");
  if (!autoKept) toast(T("瀏覽器無法儲存這項設定，只在這個分頁有效。"));
}
let aiJob = null,
  aiError = "",
  aiDraft = "",
  aiPending = null,
  aiSetupError = "",
  aiShowAsk = true;
const settingsButton = () =>
  B("settings-2", "", "settingsAI()", "", T("AI 設定"));
const aiLegend = T("AI 依節錄整理，點頁碼查看所用段落。");
const aiSuggestions = [
  T("研究方法是什麼？"),
  T("這篇研究的主要發現是什麼？"),
  T("研究有哪些限制？"),
];
// A page of a scan has no text, or only a few letters such as its number.
const readable = (part) => part[1].trim().length >= 8;
const hasText = () => doc.parts.some(readable);
const missingPages = () =>
  doc.parts.flatMap((p, i) => (readable(p) ? [] : [i]));
function aiModeSwitch() {
  return (
    '<div class="row ai-switch">' +
    B("sparkles", T("AI 問答"), "switchAsk(true)", aiShowAsk ? "active" : "") +
    B("search", T("原文搜尋"), "switchAsk(false)", !aiShowAsk ? "active" : "") +
    "</div>"
  );
}
function switchAsk(value) {
  aiShowAsk = value;
  side(2);
}
const percentOf = (value) =>
  value >= 1 ? 100 : Math.min(99, Math.max(0, Math.round(100 * (value || 0))));
function meterText(value, estimated) {
  const n = percentOf(value);
  return (estimated && n && n < 100 ? T("約") + " " : "") + n + "%";
}
// Every meter is determinate. Unknown model work is shown as a stage estimate,
// never as an elapsed-time timer and never as 100 until the result validates.
function workMeter(
  label,
  value,
  { live = false, estimated = false, action = "" } = {},
) {
  const n = percentOf(value),
    caption = meterText(value, estimated),
    text = E(label);
  return (
    '<div class="ai-status card-progress"><div class="row spread">' +
    '<span class="work-label" role="status"' +
    (live ? " data-ai-status" : "") +
    ">" +
    text +
    '</span><strong class="work-percent"' +
    (live ? " data-ai-percent" : "") +
    ">" +
    caption +
    "</strong>" +
    action +
    '</div><div class="ai-track" role="progressbar" aria-label="' +
    text +
    '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
    n +
    '" aria-valuetext="' +
    caption +
    '"><div' +
    (live ? " data-ai-progress" : "") +
    ' style="width:' +
    n +
    '%"></div></div></div>'
  );
}
let lastFinished = null;
function aiLabel() {
  const b = $("#enableAI");
  const j = aiJob || lastFinished;
  b.className =
    "ai-btn " +
    (aiEnabled ? "enabled" : "") +
    (aiJob ? " busy" : j ? " done" : "");
  b.title = j ? j.status : T("Gemini 設定");
  b.innerHTML =
    I(j && !aiJob ? "check" : "sparkles") +
    (j
      ? "<span data-ai-percent>" + meterText(j.value, j.estimated) + "</span>"
      : "<span>" +
        (aiEnabled ? "" : '<span class="ai-verb">' + T("連接") + " </span>") +
        "Gemini</span>");
  if (j) {
    b.insertAdjacentHTML(
      "beforeend",
      '<span class="mini-track" aria-hidden="true"><span data-ai-progress style="width:' +
        percentOf(j.value) +
        '%"></span></span>',
    );
  }
}
function aiProgress(label, value = aiJob?.value || 0, estimated = false) {
  if (!aiJob || aiJob.paper !== doc) return;
  value = Math.max(aiJob.value || 0, Math.min(1, value));
  aiJob.status = label;
  aiJob.since = Date.now();
  aiJob.value = value;
  aiJob.estimated = estimated;
  $("#enableAI").title = label;
  const caption = meterText(value, estimated);
  for (const el of document.querySelectorAll("[data-ai-status]"))
    el.textContent = label;
  for (const el of document.querySelectorAll("[data-ai-percent]"))
    el.textContent = caption;
  for (const el of document.querySelectorAll("[data-ai-progress]")) {
    const track = el.parentElement;
    track.setAttribute("aria-valuenow", percentOf(value));
    track.setAttribute("aria-valuetext", caption);
    track.setAttribute("aria-label", label);
    el.style.width = percentOf(value) + "%";
  }
}
function aiActivity() {
  const j = aiJob;
  if (!j || j.paper !== doc) return "";
  return workMeter(j.status, j.value, {
    live: true,
    estimated: j.estimated,
    action: B("x", "", "stopAI()", "", T("停止處理")),
  });
}
function showFinished(job) {
  const done = (lastFinished = { status: job.status, value: 1 });
  aiLabel();
  if (
    job.kind === "translate" &&
    job.translationKey !== "selection" &&
    job.targetLanguage === translationLanguage
  ) {
    const button = $(
      '[data-panel="' +
        job.translationKey +
        '"] .para-translate[aria-expanded="true"]',
    );
    if (button) {
      button.classList.add("just-done");
      setTimeout(() => button.classList.remove("just-done"), 1800);
    }
  }
  const box = $("#aiActivity");
  if (box) box.innerHTML = workMeter(done.status, 1);
  const finished = box?.firstElementChild;
  setTimeout(() => {
    finished?.remove();
    if (lastFinished === done) {
      lastFinished = null;
      aiLabel();
    }
  }, 1900);
}
function aiUpdate() {
  aiLabel();
  if ($("#aiActivity"))
    $("#aiActivity").innerHTML = aiActivity() + aiErrorBox();
  if ($("#setupActions"))
    $("#setupActions").innerHTML = aiJob ? aiActivity() : aiActions();
}
function aiOpen() {
  lastFinished = null;
  aiEnabled = Gemini.active();
  aiDraft = "";
  aiError = "";
  aiPending = null;
  aiSetupError = "";
  aiLabel();
  autoPaper();
}
// Tells whether the open paper may be sent although nobody asked for it now.
const mayStart = () =>
  !Shelf.isHome() &&
  autoOn() &&
  aiEnabled &&
  Gemini.active() &&
  !Gemini.paused() &&
  !aiJob &&
  !!doc &&
  !doc.insights?.complete;
function autoPaper() {
  if (mayStart()) analyzePaper();
}
function aiErrorBox() {
  return aiError
    ? '<div class="ai-alert">' +
        E(aiError) +
        B("settings-2", T("AI 設定"), "settingsAI()") +
        "</div>"
    : "";
}
function stopAI() {
  if (!aiJob) return;
  aiJob.ctrl.abort();
  aiProgress(T("正在停止…"), aiJob.value, aiJob.estimated);
}
function refreshAssistant() {
  if (!doc || tab === 1) {
    aiUpdate();
    return;
  }
  let view = $("#side"),
    scroll = view.scrollTop;
  const expanded = [...view.querySelectorAll("details[data-field][open]")].map(
    (el) => el.dataset.field,
  );
  const focus = $("#query") === document.activeElement;
  side();
  if (expanded.length)
    for (let el of view.querySelectorAll("details[data-field]"))
      el.open = expanded.includes(el.dataset.field);
  view.scrollTop = scroll;
  if (focus) $("#query")?.focus({ preventScroll: true });
  aiUpdate();
}
async function aiRun(kind, work, needsModel = true) {
  if (aiJob) {
    toast(T("一次處理一項工作。可先停止目前的工作。"));
    return false;
  }
  let ctrl = new AbortController(),
    paper = doc;
  lastFinished = null;
  let job = (aiJob = {
    kind,
    ctrl,
    signal: ctrl.signal,
    status: T("準備中…"),
    value: 0,
    paper,
    live: "",
  });
  aiError = "";
  aiSetupError = "";
  aiUpdate();
  // When Google is quiet, tell readers how long they have been waiting.
  // Clock time alone never advances the percentage.
  const waiting = setInterval(() => {
    if (
      job !== aiJob ||
      paper !== doc ||
      ctrl.signal.aborted ||
      !job.since ||
      job.value >= 1
    )
      return;
    const elapsed = Math.floor((Date.now() - job.since) / 1000);
    if (elapsed < 10) return;
    const status = T("{0} · 已等 {1} 秒", job.status, elapsed);
    $("#enableAI").title = status;
    for (const el of document.querySelectorAll("[data-ai-status]"))
      el.textContent = status;
  }, 5000);
  let ok = false;
  try {
    if (needsModel && !Gemini.active())
      throw Error(T("連線已過期，請重新連接 Gemini。"));
    ctrl.signal.throwIfAborted();
    await work(job);
    ctrl.signal.throwIfAborted();
    if (job.value < 1)
      aiProgress(
        {
          setup: T("Gemini 已連接"),
          ask: T("回答已完成"),
          relation: T("關聯分析已完成"),
          ocr: T("文字辨識已完成"),
        }[kind] || T("處理完成"),
        1,
      );
    ok = true;
  } catch (err) {
    if (ctrl.signal.aborted) toast(T("已停止，已完成的內容會保留。"));
    else {
      const msg = String(err.message || "");
      let notice = T.known(msg)
        ? msg
        : T("暫時無法處理這次請求，請檢查連線或縮短選取的段落。");
      if (kind === "ask" && paper === doc && !aiDraft)
        aiDraft = job.question || "";
      if (
        kind === "card" &&
        ["TIMEOUT", "GOOGLE_SERVER", "BUSY", "GOOGLE"].includes(err.code)
      )
        notice += " " + T("可稍後再分析，或在下方選擇單一欄位整理。");
      if (kind === "translate" && job.draft && paper === doc) {
        if (err.code === "TIMEOUT")
          notice =
            T("Gemini 這次未能及時回應。") +
            (job.draft.outputs.length
              ? T("已翻好的段落會保留。")
              : T("請稍後點「重試翻譯」。"));
        job.draft.issue = notice;
        save();
      }
      if (kind === "setup") aiSetupError = notice;
      if (kind !== "translate" && (kind !== "setup" || !d.open))
        aiError = notice;
      if (!Gemini.active()) aiEnabled = false;
      if (
        paper === doc &&
        translationQueue.size &&
        (!aiEnabled ||
          ![
            "BUSY",
            "TIMEOUT",
            "NETWORK",
            "GOOGLE_SERVER",
            "RESPONSE",
            "TRUNCATED",
            "BLOCKED",
            "FORMAT",
          ].includes(err.code))
      )
        clearTranslationQueue(notice);
      if (!d.open) toast(notice);
    }
  } finally {
    clearInterval(waiting);
    aiJob = null;
    if (paper === doc) {
      if (kind === "translate")
        updateTranslation(
          job.translationKey === "selection" ? undefined : job.translationKey,
        );
      refreshAssistant();
      if (ok) showFinished(job);
    } else {
      aiUpdate();
      autoPaper();
    }
  }
  if (translationQueue.size) queueMicrotask(drainTranslations);
  return ok;
}
function aiRoute(fn) {
  if (aiJob) {
    if (aiJob.kind === "card") {
      stopAI();
      let old = doc,
        wait = () => {
          if (old === doc) {
            if (aiJob) setTimeout(wait, 100);
            else fn();
          }
        };
      setTimeout(wait, 100);
    } else toast(T("請等待目前的工作結束，或按 × 停止。"));
    return;
  }
  if (!aiEnabled || !Gemini.active()) return settingsAI(fn);
  return fn();
}
function verifyPaper(job) {
  job.signal.throwIfAborted();
  if (job.paper !== doc) throw new DOMException("Paper changed", "AbortError");
}
function aiData() {
  return (doc.insights ??= { fields: {}, chat: [] });
}
function aiSummary(paper, k) {
  let a = paper.insights?.fields?.[k];
  if (a) return [a.text, a.refs[0]?.i ?? -1];
  return extract(fields[k][2], paper);
}
// "asked" tells whether the reader pressed a button for this.
async function analyzePaper(asked = false, only = -1) {
  if (!aiEnabled) return settingsAI(() => analyzePaper(asked, only));
  if (aiJob) return toast(T("請先停止進行中的工作。"));
  const paper = doc;
  if (
    missingPages().length &&
    !doc.ocrDone &&
    (!hasText() || missingPages().length > doc.parts.length / 2)
  ) {
    let ok = await scanPages();
    // Reading a scan takes minutes, and the reader may have changed a setting.
    if (!ok || paper !== doc || (!asked && !mayStart())) return;
  }
  if (!hasText()) return toast(T("未讀到本文，請先辨識掃描頁。"));
  if (tab !== 0) side(0);
  const data = aiData();
  const some = Array.isArray(only),
    keys = some
      ? only
      : only >= 0
        ? [only]
        : [...fieldOrder].sort((a, b) => a - b);
  await aiRun("card", async (job) => {
    const label = !some && only >= 0 ? fields[only][1] : T("研究卡");
    const report = (n, state) => {
      if (aiJob !== job || job.signal.aborted) return;
      const status =
        state === "retrying"
          ? T("服務暫時無法回應，準備重試")
          : state === "retry"
            ? T("正在重試 · 1 / 1")
            : state === "waiting"
              ? T("正在整理{0} · 0 / {1}", label, keys.length)
              : T("已收到 {0} / {1} 個欄位", n, keys.length);
      aiProgress(status, n > 0 ? n / keys.length : 0.08, !n);
    };
    job.field = some ? -1 : only;
    aiProgress(T("正在挑選論文段落…"));
    refreshAssistant();
    if (tab === 0) $("#side").scrollTop = 0;
    const { card, brief, quotes } = await Gemini.research(
      paper,
      keys,
      job.signal,
      report,
    );
    verifyPaper(job);
    Object.assign(data.fields, card);
    if (keys.length > 1) data.quotes = quotes;
    Study.keepBrief(paper.id, brief);
    // Cards from before there were eleven fields stay complete.
    data.complete ||= fieldOrder.every((k) => data.fields[k]);
    save();
    aiProgress(T("{0}已完成 · {1} / {2}", label, keys.length, keys.length), 1);
    if (hidden("right") || tab !== 0)
      toast(T("{0}已完成 · {1} / {2}", label, keys.length, keys.length));
  });
}
// Gemini gets at most this much of the research interest. The answer is kept
// with exactly the part that was sent, so that it is found again.
const topicLimit = 400;
function topicSent(text = topic) {
  const part = text.slice(0, topicLimit);
  // Never cut a character in two.
  return /[\uD800-\uDBFF]$/.test(part) ? part.slice(0, -1) : part;
}
async function relatePaper() {
  const focus = topicSent();
  aiRoute(() =>
    aiRun("relation", async (job) => {
      aiProgress(T("挑選相關段落…"), 0.05, true);
      const refs = [
        ...Evidence.pick(doc, { q: focus, count: 10 }),
        ...Evidence.pick(doc, { field: 2, count: 4 }),
        ...Evidence.pick(doc, { field: 0, count: 3 }),
      ];
      aiProgress(T("分析與研究方向的關聯…"), 0.2, true);
      const r = await Gemini.respond("relation", { focus }, refs, job.signal);
      verifyPaper(job);
      aiData().relation = { ...r, focus };
      save();
    }),
  );
}
function aiSources(refs) {
  refs = (refs || []).filter((c) => Records.source(doc, c));
  if (!refs.length) return "";
  return (
    '<div class="ai-sources">' +
    refs
      .map((c, index) =>
        B(
          "book-open",
          T("第 {0} 頁", c.i + 1) +
            (refs.filter((f) => f.i === c.i).length > 1
              ? " · " + (index + 1)
              : ""),
          "aiJump(" + c.i + "," + c.s + "," + c.t.length + ")",
          "ref",
          wording([c]).slice(0, 140),
        ),
      )
      .join("") +
    "</div>"
  );
}
function aiJump(i, s, len) {
  raw = false;
  draw();
  jump(i, false);
  const roots = art.querySelectorAll('[data-text="1"][data-p="' + i + '"]');
  for (const root of roots) {
    if (+root.dataset.end <= s || +root.dataset.start >= s + len) continue;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let start = +root.dataset.start,
      node;
    const nodes = [];
    while ((node = walker.nextNode())) {
      nodes.push([node, start, start + node.length]);
      start += node.length;
    }
    for (const [n, a, b] of nodes) {
      if (b <= s || a >= s + len) continue;
      const range = document.createRange();
      range.setStart(n, Math.max(0, s - a));
      range.setEnd(n, Math.min(b - a, s + len - a));
      const match = document.createElement("span");
      match.className = "ai-match";
      range.surroundContents(match);
    }
  }
  const first = art.querySelector(".ai-match");
  openAround(first);
  if (first)
    area.scrollTop +=
      first.getBoundingClientRect().top - area.getBoundingClientRect().top - 80;
}

function aiResearch() {
  let data = doc.insights,
    fieldsMade = data?.fields || {};
  const missing = fieldOrder.filter((k) => !fieldsMade[k]),
    brief = Study.briefOf(doc.id);
  let scan =
    !aiJob && missingPages().length
      ? '<div class="ai-alert">' +
        T("{0} 頁沒有可讀文字。", missingPages().length) +
        B("scan-text", T("辨識掃描頁"), "readScans()") +
        "</div>"
      : "";
  let top =
    '<div class="row spread"><h3>' +
    T("研究卡") +
    "</h3>" +
    B("download", "", "exportNotes()", "", T("匯出筆記")) +
    "</div><div id=aiActivity>" +
    aiActivity() +
    aiErrorBox() +
    "</div>" +
    scan;
  if (!aiEnabled && aiJob?.kind !== "setup")
    top +=
      '<div class="ai-start"><div class="row spread"><b>' +
      I("sparkles") +
      " Gemini</b>" +
      B("", T("連接"), "settingsAI()", "green") +
      "</div><small>" +
      T(
        "一次整理研究卡、核對出處，或用繁體中文提問。使用自己的免費專案金鑰。",
      ) +
      "</small></div>";
  if (aiEnabled && Gemini.paused() && !aiError)
    top +=
      '<div class="ai-alert">' +
      T("額度受限，已暫停自動分析。可稍後手動重試。") +
      "</div>";
  if (aiEnabled && !aiJob)
    top +=
      '<div class="row ai-run">' +
      B(
        "sparkles",
        data?.complete ? T("重新分析") : T("分析這篇論文"),
        "analyzePaper(true)",
        "active",
      ) +
      settingsButton() +
      "</div>";
  const names = missing.map((k) => fields[k][1]).join(T("、"));
  if (aiEnabled && !aiJob && data?.complete && names)
    top +=
      '<div class="ai-alert">' +
      T("研究卡現在還會整理{0}，以及可以引用的句子。", names) +
      B("sparkles", T("補上"), "analyzePaper(true,[" + missing + "])") +
      "</div>";
  if (brief) top += '<p class="card-brief">' + E(brief) + "</p>";
  top +=
    "<small>" +
    (Object.keys(fieldsMade).length
      ? aiLegend
      : T("原文關鍵句擷取 · 尚未以 AI 整理")) +
    "</small>";
  return (
    top +
    fieldOrder
      .map((k) => {
        const [icon, title, re, bg, ink] = fields[k];
        let result = fieldsMade[k],
          processing = aiJob?.field === k;
        const [t, i] = result ? ["", -1] : extract(re);
        return (
          '<details data-field="' +
          k +
          '" ' +
          (k < 3 || processing ? "open" : "") +
          "><summary><span class=badge" +
          (bg && ink ? ' style="--bg:' + bg + ";--ink:" + ink + '"' : "") +
          ">" +
          I(icon) +
          "</span>" +
          "<span>" +
          title +
          "</span>" +
          I("chevron-down") +
          "</summary>" +
          (processing
            ? '<div class="row ai-running">' +
              I("sparkles") +
              " " +
              T("閱讀相關段落中…") +
              "</div>"
            : "") +
          "<div class=answer>" +
          (result?.generated
            ? "<span class=ai-tag>" +
              (result.provider === "gemini" ? "Gemini" : T("本機 AI")) +
              "</span>"
            : !result
              ? "<span class=plain-tag>" + T("原文") + "</span>"
              : "") +
          E(result?.text || t) +
          '</div><div class="row ai-links">' +
          (result ? aiSources(result.refs) : i >= 0 ? ref(i) : "") +
          (aiEnabled && !aiJob
            ? B(
                "sparkles",
                result ? T("重新整理") : T("AI 整理"),
                "analyzePaper(true," + k + ")",
                "ai-mini",
              )
            : "") +
          "</div></details>"
        );
      })
      .join("") +
    quoteCard() +
    relation()
  );
}
// Sentences that were found in the paper word for word.
function quoteCard() {
  const rows = (doc.insights?.quotes || [])
    .map((q, n) => [q, n])
    .filter(([q]) => Records.source(doc, q));
  if (!rows.length) return "";
  return (
    '<details data-field="quotes" open><summary><span class=badge>' +
    I("quote") +
    "</span><span>" +
    T("可以引用的句子") +
    "</span>" +
    I("chevron-down") +
    "</summary>" +
    rows
      .map(
        ([q, n]) =>
          '<div class="card-quote"><blockquote>' +
          E(wording([q])) +
          '</blockquote><div class="row ai-links">' +
          B(
            "book-open",
            T("第 {0} 頁", q.i + 1),
            "aiJump(" + q.i + "," + q.s + "," + q.t.length + ")",
            "ref",
          ) +
          B("copy", T("複製和出處"), "Study.copyQuote(" + n + ")", "ai-mini") +
          B(
            "notebook-pen",
            T("存入筆記"),
            "Study.noteQuote(" + n + ")",
            "ai-mini",
          ) +
          "</div></div>",
      )
      .join("") +
    "</details>"
  );
}
function aiConnection() {
  let r = doc.insights?.relation;
  if (r?.focus === topicSent())
    return (
      "<div class=ai-relation><b>" +
      T("延伸想法 · 待驗證") +
      "</b><div class=break>" +
      E(r.text) +
      "</div>" +
      (topic.length > topicLimit
        ? "<small>" +
          T("研究方向太長，這裡只用了前 {0} 字。", topicLimit) +
          "</small>"
        : "") +
      aiSources(r.refs) +
      B("sparkles", T("重新分析"), "relatePaper()", "ai-mini") +
      "</div>"
    );
  return aiEnabled
    ? B("sparkles", T("分析與論文的關聯"), "relatePaper()", "ai-relation")
    : "";
}
function aiChat() {
  const history = doc.insights?.chat || [],
    working = aiJob?.kind === "ask" && aiJob.paper === doc;
  return (
    '<div class="row spread"><h3>' +
    T("問這篇論文") +
    "</h3>" +
    settingsButton() +
    "</div>" +
    aiModeSwitch() +
    "<div id=aiActivity>" +
    aiActivity() +
    aiErrorBox() +
    '</div><div id="translation-selection">' +
    draftPanel() +
    "</div><small>" +
    (aiEnabled
      ? T("只傳本篇論文節錄、問題與必要的追問脈絡。問答保存在本機。")
      : T("連接 Gemini 後可針對論文提問，也可以直接搜尋原文。")) +
    '</small><textarea id=query maxlength=640 placeholder="' +
    T("想了解這篇論文的哪一部分？") +
    '" oninput="aiDraft=this.value" onkeydown="if(event.key===&quot;Enter&quot;&&!event.shiftKey&&!event.isComposing){event.preventDefault();askAI()}">' +
    E(aiDraft) +
    '</textarea><div class="row spread">' +
    B(
      "send",
      aiEnabled ? T("提問") : T("連接 Gemini 並提問"),
      "askAI()",
      "green",
    ) +
    (history.length
      ? B("trash-2", T("清除問答"), "clearChat()", "muted")
      : "") +
    "</div>" +
    (working
      ? "<div class=card><b>" +
        E(aiJob.question || "") +
        '</b><div class="answer break" id=aiLive>' +
        E(aiJob.live || T("正在閱讀相關段落…")) +
        "</div></div>"
      : "") +
    (history.length
      ? "<div class=chatlog>" +
        history
          .map(
            (h, i) =>
              "<div class=card><b class=break>" +
              E(h.q) +
              '</b><div class="answer break"><span class=ai-tag>' +
              (h.provider === "gemini" ? "Gemini" : T("本機 AI")) +
              "</span>" +
              (h.targetLanguage
                ? '<span dir="auto" lang="' +
                  Translation.language(h.targetLanguage) +
                  '">'
                : "") +
              E(h.a) +
              (h.targetLanguage ? "</span>" : "") +
              "</div>" +
              (h.loose
                ? '<small class="ai-loose">' +
                  (h.refs?.length
                    ? T(
                        "無法確定選取的文字對應哪一段原文，下面是相關的段落，請自行核對。",
                      )
                    : T("無法確定選取的文字對應哪一段原文，所以沒有標出處。")) +
                  "</small>"
                : "") +
              aiSources(h.refs) +
              '<div class="row ai-tools">' +
              B("copy", T("複製"), "copyAnswer(" + i + ")") +
              B("notebook-pen", T("存入筆記"), "noteAnswer(" + i + ")") +
              "</div></div>",
          )
          .join("") +
        "</div>"
      : "<hr><small>" +
        T("試著問問") +
        "</small>" +
        aiSuggestions
          .map((s, i) =>
            B(
              "messages-square",
              s,
              "askAI(aiSuggestions[" + i + "])",
              "starter",
            ),
          )
          .join("")) +
    relation()
  );
}
function clearChat() {
  if (aiJob) return toast(T("請先停止處理。"));
  if (confirm(T("只清除這篇論文的問答？已儲存的筆記會保留。"))) {
    aiData().chat = [];
    if (doc.translationDrafts)
      for (const code of Object.keys(Translation.languages))
        delete doc.translationDrafts[translationKey(undefined, code)];
    save();
    side(2);
  }
}
async function noteAnswer(i) {
  const h = aiData().chat[i];
  const places = h.refs
    .map((c) => ({ i: c.i, layer: 1, s: c.s, e: c.s + c.t.length, t: c.t }))
    .filter((r) => Annotations.valid(doc, r));
  // A passage that is only related must not look like the source of the note.
  const ranges = h.loose ? [] : places;
  doc.notes.unshift({
    i: places[0]?.i ?? page,
    ranges,
    color: "sky",
    quote: Annotations.quote(ranges),
    t:
      (h.loose
        ? T("[AI] {0}\n{1}\n相關段落，不一定是出處：", h.q, h.a)
        : T("[AI] {0}\n{1}\n依據：", h.q, h.a)) +
      (h.refs.map((c) => pageName(c.i)).join(T("、")) || T("無")),
  });
  if (await inkChanged()) toast(T("已加入這篇論文的筆記。"));
}
async function copyAnswer(i) {
  const h = aiData().chat[i];
  try {
    await navigator.clipboard.writeText(h.a);
    toast(T("已複製"));
  } catch {
    modal(T("複製答案"), "<textarea readonly>" + E(h.a) + "</textarea>");
  }
}
function askAI(q = $("#query")?.value.trim() || "", selectedInfo = null) {
  q = q.trim().slice(0, 640);
  if (!q) {
    if (!aiEnabled) return settingsAI();
    $("#query")?.focus();
    return;
  }
  if (!hasText()) {
    reveal(0);
    return toast(T("這篇論文需要先辨識掃描頁。"));
  }
  aiRoute(() =>
    aiRun("ask", async (job) => {
      aiShowAsk = true;
      aiDraft = "";
      job.question = q;
      reveal(2);
      aiProgress(T("比對這篇論文的段落…"), 0.05, true);
      const data = aiData(),
        prior = data.chat[0];
      let question = q,
        refs,
        history,
        loose = false;
      if (selectedInfo) {
        const place = Evidence.selection(doc, selectedInfo, flow.blocks);
        refs = place.refs;
        loose = !place.exact;
        question = T(
          "請用白話繁體中文解釋「{0}」在論文中的意思，保留英文術語。",
          selectedInfo.t.slice(0, 1300),
        );
      } else {
        const follow =
          prior &&
          /那|這(個|些|點|是|代表|樣)|上[述一]|剛才|他們|再解釋|為什麼|怎麼說|more about|why is|what about|explain that/i.test(
            q,
          );
        if (follow)
          history = prior.q.slice(0, 270) + "\n" + prior.a.slice(0, 560);
        // An earlier selection can be long. It must not push out what belongs
        // to this question, so it comes last.
        refs = [
          ...Evidence.pick(doc, { q, current: page, count: 12 }),
          ...Evidence.pick(doc, { field: 0, count: 2 }),
          ...Evidence.pick(doc, { field: 2, count: 2 }),
          ...(follow
            ? prior.refs.filter((r) => Records.source(doc, r)).slice(0, 3)
            : []),
        ];
      }
      aiProgress(T("Gemini 正在閱讀相關段落…"), 0.2, true);
      const result = await Gemini.respond(
        "ask",
        { question, prior: history },
        refs,
        job.signal,
      );
      verifyPaper(job);
      data.chat.unshift({
        q,
        a: result.text,
        refs: result.refs,
        ...(loose && { loose }),
        provider: "gemini",
      });
      save();
      if (tab === 2) $("#side").scrollTop = 0;
    }),
  );
}
function aiExplain() {
  const info = { i: anchor, t: selected, ranges: picked };
  const askSelection = () =>
    askAI(
      T("解釋「{0}{1}」", info.t.slice(0, 150), info.t.length > 150 ? "…" : ""),
      info,
    );
  if (!aiEnabled) return settingsAI(askSelection);
  askSelection();
}
// Old translations and their annotations use the bare paragraph key.
// Keep that address for Traditional Chinese, even after changing preferences.
function translationKey(blockKey, language = translationLanguage) {
  const key = blockKey ?? "selection";
  return language === Translation.defaultLanguage ? key : key + "_" + language;
}
function draftPanel(i) {
  const key = translationKey(i),
    draft = doc.translationDrafts?.[key];
  if (!draft) return "";
  const working = aiJob?.paper === doc && aiJob.draft === draft;
  const { outputs, chunks } = draft;
  const title =
    i === undefined
      ? '<div class="translate-source">' +
        E(draft.source.slice(0, 115)) +
        (draft.source.length > 115 ? "…" : "") +
        "</div>"
      : "";
  const text = outputs.length
    ? '<div class="zh translate-preview"><span class="ai-tag">' +
      T("部分譯文") +
      "</span>" +
      E(outputs.join("\n\n")) +
      "</div>"
    : "";
  let action = "";
  if (working) {
    // Selected text already has a live progress bar at the top of Ask.
    if (i !== undefined) action = aiActivity();
  } else {
    const msg = T.known(draft.issue) ? draft.issue : T("翻譯已暫停");
    action =
      '<div class="translate-paused"><span>' +
      E(msg) +
      "</span>" +
      workMeter(
        T("已保留的翻譯進度"),
        Math.min(0.99, outputs.length / chunks.length),
      ) +
      '<div class="row spread"><small>' +
      T("已完成 {0} / {1} 段", outputs.length, chunks.length) +
      "</small>" +
      B(
        "languages",
        outputs.length ? T("繼續翻譯") : T("重試翻譯"),
        i === undefined
          ? "resumeTranslation()"
          : "resumeTranslation('" + i + "')",
        "active",
      ) +
      "</div></div>";
  }
  return '<div class="translation-draft">' + title + action + text + "</div>";
}
// A key represents a whole paragraph, even in Pages where it has two controls.
// Hold the queue in memory. Reopening a paper never sends queued text by itself.
const translationQueue = new Map();
const panelPage = new Map();
function clearTranslationQueue(notice) {
  for (const [key, item] of translationQueue) {
    translationQueue.delete(key);
    if (item.paper !== doc) continue;
    if (notice) {
      const drafts = (doc.translationDrafts ??= {});
      const draft = (drafts[key] = Translation.prepare(
        item.source,
        drafts[key],
        true,
        item.targetLanguage,
      ));
      draft.i = item.i;
      draft.issue = notice;
    }
    updateTranslation(item.blockKey);
  }
  if (notice) save();
}
function cancelQueued(key) {
  translationQueue.delete(translationKey(key));
  updateTranslation(key);
}
function drainTranslations() {
  if (aiJob) return;
  if (!aiEnabled || !Gemini.active() || Gemini.paused?.()) {
    clearTranslationQueue(T("翻譯已暫停，請確認 Gemini 連線和額度後重試。"));
    return;
  }
  for (const [key, item] of translationQueue) {
    translationQueue.delete(key);
    if (
      item.paper !== doc ||
      !ReadingFlow.alike(flow.blocks.get(item.blockKey)?.source, item.source)
    ) {
      updateTranslation(item.blockKey);
      continue;
    }
    return translateWithAI(
      item.i,
      null,
      null,
      item.blockKey,
      item.targetLanguage,
    );
  }
}
// What is saved for a paragraph in the chosen language. It is looked up again
// only when the text or one of the translations is another one.
let savedNow = null;
function savedTranslations(key) {
  const all = doc.paragraphTranslations || {},
    items = Object.values(all);
  if (
    savedNow?.blocks !== flow.blocks ||
    savedNow.language !== translationLanguage ||
    savedNow.items.length !== items.length ||
    !items.every((item, n) => item === savedNow.items[n])
  )
    savedNow = {
      blocks: flow.blocks,
      language: translationLanguage,
      items,
      found: ReadingFlow.translations(
        flow.blocks,
        all,
        (item) =>
          Translation.language(item.targetLanguage) === translationLanguage,
      ),
    };
  return (
    savedNow.found.get(key) || {
      names: [],
      whole: false,
      others: [],
      earlier: [],
    }
  );
}
function translatedParagraph(block) {
  return savedTranslations(block.key)
    .names.map((name) => doc.paragraphTranslations[name].text)
    .join(Translation.separator(translationLanguage));
}
function storeParagraph(block, text, targetLanguage) {
  const { i, source } = block,
    key = translationKey(block.key, targetLanguage),
    all = (doc.paragraphTranslations ??= {}),
    old = all[key],
    history = old?.history || [];
  if (old && old.text !== text) {
    // A new wording changes character offsets. Keep a tagged copy of the
    // previous text with its own anchors, including muted notes and formats.
    const ranges = rangesIn(key);
    if (ranges.length) {
      const archive = key + "_old" + history.length;
      all[archive] = {
        i,
        source: old.source,
        text: old.text,
        owner: block.key,
        targetLanguage,
      };
      for (const r of ranges) r.block = archive;
      history.push(archive);
    }
  }
  all[key] = { source, text, i, history, owner: block.key, targetLanguage };
}
// Highlights, notes and formats in a translation, and those being written.
function rangesIn(name) {
  return [
    ...doc.marks,
    ...doc.notes,
    ...(doc.formats || []),
    ...Notebook.linkedDrafts(),
  ]
    .flatMap((row) => row.ranges || [])
    .filter((r) => r.block === name && r.layer === 2);
}
function paragraphPanel(key, pageIndex) {
  const block = flow.blocks.get(key);
  if (!block) return "";
  const storageKey = translationKey(key);
  const draft = doc.translationDrafts?.[storageKey];
  const pending = ReadingFlow.alike(draft?.source, block.source);
  const queued = translationQueue.has(storageKey);
  const { names, whole, others, earlier } = savedTranslations(key);
  const text = names.length > 0;
  const expanded =
    text &&
    (mode === 0 ? !foldedTranslations.has(key) : openedTranslations.has(key));
  const here =
    !byPage ||
    pageIndex === undefined ||
    (panelPage.get(key) ?? block.spans.at(-1).i) === pageIndex;
  const open = here && expanded;
  const label =
    pending || queued
      ? T("查看翻譯進度")
      : text
        ? open
          ? T("收起譯文")
          : T("顯示譯文")
        : T("翻譯此段");
  const across = byPage && block.spans[0].i !== block.spans.at(-1).i;
  const button =
    '<button type="button" class="para-translate ' +
    (text || pending || queued ? "saved" : "") +
    '" title="' +
    label +
    " · " +
    Translation.languages[translationLanguage] +
    (across ? T("（完整跨頁段落）") : "") +
    '" aria-label="' +
    label +
    '" ' +
    (text ? 'aria-expanded="' + !!open + '" ' : "") +
    "onclick=\"toggleParagraph('" +
    key +
    "'," +
    (pageIndex ?? block.i) +
    ')">' +
    I(open ? "chevron-down" : "languages") +
    "</button>";
  if (!here) return button;
  const waiting = queued
    ? workMeter(T("等待翻譯"), 0, {
        action: B("x", "", "cancelQueued('" + key + "')", "", T("取消排隊")),
      })
    : pending
      ? draftPanel(key)
      : "";
  let body = waiting ? "" : button;
  if (open) {
    const all = doc.paragraphTranslations;
    // Highlights in a translation name the page that it was stored for.
    const show = (name, voiceKey) => {
      const { i, text } = all[name];
      return translatedText(
        Number.isInteger(i) && doc.parts[i] ? i : block.i,
        text,
        name,
        voiceKey,
      );
    };
    const prior = (label, names) =>
      '<details class="prior-translation" id="prior-' +
      E(names[0]) +
      '"><summary>' +
      label +
      "</summary>" +
      names.map((name) => show(name)).join("") +
      "</details>";
    body += names.map((name, n) => show(name, n ? undefined : key)).join("");
    if (others.length) body += prior(T("先前的譯文"), others);
    // Earlier wordings stay as long as the reader has marked something there.
    for (const oldKey of [
      ...earlier.filter((name) => rangesIn(name).length),
      ...[...names, ...others, ...earlier].flatMap(
        (name) => all[name].history || [],
      ),
    ])
      if (all[oldKey]) body += prior(T("保有標記的先前譯文"), [oldKey]);
    if (!waiting)
      body += B(
        "languages",
        whole ? T("重新翻譯") : T("翻譯整段"),
        "redoParagraph('" + key + "')",
        "redo-translation",
        whole
          ? T("重新翻成{0}", Translation.languages[translationLanguage])
          : T("目前的譯文只有這一段的一部分"),
      );
  }
  return body + waiting;
}
function redoParagraph(key) {
  const block = flow.blocks.get(key);
  if (block) return translateWithAI(block.i, null, null, key);
}
function toggleParagraph(key, pageIndex) {
  const block = flow.blocks.get(key);
  if (!block) return;
  const moved =
    byPage &&
    pageIndex !== undefined &&
    pageIndex !== (panelPage.get(key) ?? block.spans.at(-1).i);
  if (byPage && pageIndex !== undefined) panelPage.set(key, pageIndex);
  if (
    translationQueue.has(translationKey(key)) ||
    ReadingFlow.alike(
      doc.translationDrafts?.[translationKey(key)]?.source,
      block.source,
    )
  )
    return updateTranslation(key);
  if (!savedTranslations(key).names.length) return redoParagraph(key);
  if (moved) {
    foldedTranslations.delete(key);
    openedTranslations.add(key);
  } else {
    const set = mode === 0 ? foldedTranslations : openedTranslations;
    if (set.has(key)) set.delete(key);
    else set.add(key);
  }
  updateTranslation(key);
}
function updateTranslation(target) {
  if (target === undefined) {
    const el = $("#translation-selection");
    if (el) el.innerHTML = draftPanel();
    return;
  }
  const panels = document.querySelectorAll('[data-panel="' + target + '"]');
  for (const el of panels) {
    const before = el.getBoundingClientRect();
    el.innerHTML = paragraphPanel(target, Number(el.dataset.piece));
    // A translation that arrives further up does not move what is being read.
    if (before.bottom < area.getBoundingClientRect().top)
      keepReading(el.getBoundingClientRect().height - before.height);
  }
  if (panels.length) syncSpeech();
}
function resumeTranslation(key) {
  const draft = doc.translationDrafts?.[translationKey(key)];
  if (!draft) return;
  if (key === undefined)
    return translateWithAI(
      draft.i,
      draft.source,
      draft.ranges || (draft.range && [draft.range]),
    );
  return redoParagraph(key);
}
async function translateWithAI(i, selection, ranges, target, queuedLanguage) {
  const paper = doc,
    isSelection = target === undefined;
  const key = target ?? "selection";
  const source = isSelection ? selection : flow.blocks.get(target)?.source;
  if (!source) return;
  if (!source.trim()) return toast(T("沒有可翻譯的文字。"));
  if (!isSelection && aiJob && aiEnabled && Gemini.active()) {
    const targetLanguage = queuedLanguage ?? translationLanguage;
    if (
      aiJob.paper === doc &&
      aiJob.translationKey === key &&
      aiJob.targetLanguage === targetLanguage
    )
      return;
    translationQueue.set(translationKey(key, targetLanguage), {
      paper,
      i,
      source,
      blockKey: key,
      targetLanguage,
    });
    updateTranslation(key);
    return;
  }
  return aiRoute(async () => {
    if (
      doc !== paper ||
      (!isSelection && !ReadingFlow.alike(flow.blocks.get(key)?.source, source))
    )
      return;
    // The user can still change the language in the connection dialog.
    // Once started, all segments and retries must keep the same language.
    const targetLanguage = queuedLanguage ?? translationLanguage;
    const storageKey = translationKey(key, targetLanguage);
    const languageName = Translation.languages[targetLanguage];
    const drafts = (paper.translationDrafts ??= {});
    const draft = Translation.prepare(
      source,
      drafts[storageKey],
      !isSelection,
      targetLanguage,
    );
    draft.paragraph = !isSelection;
    draft.i = i;
    draft.ranges = ranges || undefined;
    delete draft.issue;
    drafts[storageKey] = draft;
    save();
    await aiRun("translate", async (job) => {
      job.translationKey = key;
      job.targetLanguage = targetLanguage;
      job.draft = draft;
      if (isSelection) {
        aiShowAsk = true;
        reveal(2);
      }
      updateTranslation(target);
      const checkpoint = () => {
        verifyPaper(job);
        save();
        updateTranslation(target);
      };
      const report = ({ phase, done, total, count }) => {
        if (job !== aiJob || paper !== doc || job.signal.aborted) return;
        const part =
          total === 1 ? T("此段") : T("第 {0} / {1} 部分", done + 1, total);
        const label =
          phase === "smaller"
            ? T("正在分成短段重試 · {0}", part)
            : phase === "retrying"
              ? T("尚未收到完整譯文，準備重試一次")
              : T("正在翻譯{0}", part) +
                (count ? " " + T("· 已收到 {0} 字", count) : "");
        // Count confirmed source characters plus a bounded estimate for
        // output in flight. The final length is unknown until Gemini stops.
        const size = draft.chunks.reduce((n, c) => n + c.length, 0) || 1;
        const confirmed = draft.chunks
          .slice(0, done)
          .reduce((n, c) => n + c.length, 0);
        const current = draft.chunks[done]?.length || 0;
        const fraction = count
          ? Math.min(0.94, 0.18 + (0.76 * count) / Math.max(1, current * 0.55))
          : 0.08;
        aiProgress(
          label + " · " + languageName,
          Math.min(0.98, (confirmed + current * fraction) / size),
          true,
        );
      };
      const text = await Translation.run(draft, job.signal, {
        translate: Gemini.translate,
        wait: Gemini.retryDelay,
        checkpoint,
        report,
      });
      verifyPaper(job);
      if (
        !isSelection &&
        !ReadingFlow.alike(flow.blocks.get(key)?.source, source)
      )
        throw Error(T("段落已重新整理，請再選一次。"));
      delete drafts[storageKey];
      let notice = "";
      if (isSelection) {
        const { refs, exact } = Evidence.origin(
          doc,
          { i, t: source, ranges },
          flow.blocks,
        );
        aiData().chat.unshift({
          q: T(
            "{0}翻譯「{1}{2}」",
            languageName,
            source.slice(0, 150),
            source.length > 150 ? "…" : "",
          ),
          a: text,
          targetLanguage,
          provider: "gemini",
          refs,
          ...(!exact && { loose: true }),
        });
        if (tab === 2) $("#side").scrollTop = 0;
        if (tab !== 2 || hidden("right")) notice = T("譯文已存入「提問」。");
      } else {
        // Page coordinates remain immutable. One translation belongs to one
        // complete paragraph, regardless of the active reading mode.
        storeParagraph(flow.blocks.get(key), text, targetLanguage);
        if (targetLanguage === translationLanguage) {
          foldedTranslations.delete(key);
          openedTranslations.add(key);
        }
        if (
          targetLanguage !== translationLanguage ||
          raw ||
          !$("#translation-" + key)
        )
          notice = T("已儲存{0}譯文。", languageName);
      }
      aiProgress(T("{0}翻譯完成", languageName), 1);
      if ((await save()) && notice) toast(notice);
    });
  });
}

// The button only reads the pages on this device. Nothing goes to Gemini until
// the reader asks for that as well.
async function readScans() {
  const paper = doc,
    before = missingPages().length;
  if (!(await scanPages()) || paper !== doc || Shelf.isHome()) return;
  const read = before - missingPages().length;
  toast(
    !read
      ? T("這些頁面沒有辨識出文字，原本的內容沒有改變。")
      : T("已辨識 {0} 頁文字。", read) +
          (aiEnabled && !doc.insights?.complete
            ? T("要整理研究卡，請按「分析這篇論文」。")
            : ""),
  );
}
// The new text appears where the reader is. Windows and panels stay open,
// because the reader may be writing in one of them.
function showNewText() {
  if (Shelf.isHome() || (raw && d.open)) return;
  const where = visiblePosition();
  if (raw) size = typeSettings.size;
  raw = false;
  draw();
  if (where) restorePosition(where);
  else showPage(page, false);
}
async function scanPages() {
  if (aiJob) return toast(T("請先停止進行中的工作。"));
  const missing = missingPages();
  if (!missing.length) return true;
  let ok = await aiRun(
    "ocr",
    async (job) => {
      aiProgress(T("載入英中辨識工具…"), 0.03, true);
      const t = (await import("./ocr/tesseract.esm.min.js")).default;
      const base = new URL("./ocr/", location.href).href;
      let worker,
        recognizing = -1;
      function scanProgress(n, fraction) {
        if (job === aiJob && !job.signal.aborted)
          aiProgress(
            T("辨識掃描頁 {0} / {1}", n + 1, missing.length),
            0.1 + (0.88 * (n + fraction)) / missing.length,
            true,
          );
      }
      try {
        worker = await t.createWorker(["eng", "chi_tra"], 1, {
          logger: ({ status, progress }) => {
            if (
              recognizing >= 0 &&
              status === "recognizing text" &&
              Number.isFinite(progress)
            )
              scanProgress(recognizing, 0.12 + 0.86 * progress);
          },
          workerPath: base + "worker.min.js",
          langPath: base,
          corePath: base + "core.js",
          gzip: false,
          workerBlobURL: false,
        });
        const readPages = async (reader) => {
          for (const [n, i] of missing.entries()) {
            job.signal.throwIfAborted();
            scanProgress(n, 0);
            const p = await reader.getPage(i + 1),
              vp = p.getViewport({ scale: 1 }),
              v = p.getViewport({
                scale: Math.min(2.5, 2100 / Math.max(vp.width, vp.height)),
              });
            const canvas = document.createElement("canvas");
            canvas.width = Math.ceil(v.width);
            canvas.height = Math.ceil(v.height);
            await p.render({
              canvasContext: canvas.getContext("2d"),
              viewport: v,
            }).promise;
            job.signal.throwIfAborted();
            recognizing = n;
            const { data } = await worker.recognize(canvas);
            recognizing = -1;
            verifyPaper(job);
            const text = data.text.replace(/\s+/g, " ").trim();
            // What little text a page has is kept when nothing better was read.
            if (readable(["", text])) {
              doc.parts[i][1] = text;
              Annotations.follow(doc, i);
              doc.sections = PaperOutline.ocr(doc.sections, i, data.text);
              (doc.layouts ??= [])[i] = PaperOutline.layoutFor(
                PaperOutline.plain(data.text, text),
                i,
                doc.sections,
              );
              (doc.ocrPages ??= {})[i] = true;
              save();
            }
            scanProgress(n, 1);
          }
        };
        await PaperFile.use(job.paper, readPages);
        verifyPaper(job);
        doc.ocrDone = true;
      } finally {
        if (worker) await worker.terminate();
        if (job.paper === doc) {
          save();
          showNewText();
        }
      }
    },
    false,
  );
  return ok;
}
