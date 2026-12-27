// Paper-specific state stays with the existing IndexedDB document.
let aiEnabled = Gemini.active(),
  aiAuto = readPreference("margin.geminiAuto") !== "off";
let aiJob = null,
  aiError = "",
  aiDraft = "",
  aiPending = null,
  aiSetupError = "",
  aiShowAsk = true;
const settingsButton = () => B("settings-2", "", "settingsAI()", "", "AI 設定");
const aiLegend = "AI 依節錄整理，點頁碼查看所用段落。";
const aiSuggestions = [
  "研究方法是什麼？",
  "這篇研究的主要發現是什麼？",
  "研究有哪些限制？",
];
const hasText = () => doc.parts.some((p) => p[1].trim().length > 8);
const missingPages = () =>
  doc.parts.flatMap((p, i) => (p[1].trim().length < 8 ? [i] : []));
function aiModeSwitch() {
  return (
    '<div class="row ai-switch">' +
    B("sparkles", "AI 問答", "switchAsk(true)", aiShowAsk ? "active" : "") +
    B("search", "原文搜尋", "switchAsk(false)", !aiShowAsk ? "active" : "") +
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
  return (estimated && n && n < 100 ? "約 " : "") + n + "%";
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
  b.title = j ? j.status : "Gemini 設定";
  b.innerHTML =
    I(j && !aiJob ? "check" : "sparkles") +
    (j
      ? "<span data-ai-percent>" + meterText(j.value, j.estimated) + "</span>"
      : "<span>" + (aiEnabled ? "Gemini" : "連接 Gemini") + "</span>");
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
    action: B("x", "", "stopAI()", "", "停止處理"),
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
function autoPaper() {
  if (
    !Shelf.isHome() &&
    aiAuto &&
    aiEnabled &&
    !Gemini.paused() &&
    !aiJob &&
    doc &&
    !doc.insights?.complete
  )
    analyzePaper();
}
function aiErrorBox() {
  return aiError
    ? '<div class="ai-alert">' +
        E(aiError) +
        B("settings-2", "AI 設定", "settingsAI()") +
        "</div>"
    : "";
}
function stopAI() {
  if (!aiJob) return;
  aiJob.ctrl.abort();
  aiProgress("正在停止…", aiJob.value, aiJob.estimated);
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
    toast("一次處理一項工作。可先停止目前的工作。");
    return false;
  }
  let ctrl = new AbortController(),
    paper = doc;
  lastFinished = null;
  let job = (aiJob = {
    kind,
    ctrl,
    signal: ctrl.signal,
    status: "準備中…",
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
    const status = job.status + " · 已等 " + elapsed + " 秒";
    $("#enableAI").title = status;
    for (const el of document.querySelectorAll("[data-ai-status]"))
      el.textContent = status;
  }, 5000);
  let ok = false;
  try {
    if (needsModel && !Gemini.active())
      throw Error("連線已過期，請重新連接 Gemini。");
    ctrl.signal.throwIfAborted();
    await work(job);
    ctrl.signal.throwIfAborted();
    if (job.value < 1)
      aiProgress(
        {
          setup: "Gemini 已連接",
          ask: "回答已完成",
          relation: "關聯分析已完成",
          ocr: "文字辨識已完成",
        }[kind] || "處理完成",
        1,
      );
    ok = true;
  } catch (err) {
    if (ctrl.signal.aborted) toast("已停止，已完成的內容會保留。");
    else {
      const msg = String(err.message || "");
      let notice = /[\u3400-\u9fff]/.test(msg)
        ? msg
        : "暫時無法處理這次請求，請檢查連線或縮短選取的段落。";
      if (kind === "ask" && paper === doc && !aiDraft)
        aiDraft = job.question || "";
      if (
        kind === "card" &&
        ["TIMEOUT", "GOOGLE_SERVER", "BUSY", "GOOGLE"].includes(err.code)
      )
        notice += " 可稍後再分析，或在下方選擇單一欄位整理。";
      if (kind === "translate" && job.draft && paper === doc) {
        if (err.code === "TIMEOUT")
          notice =
            "Gemini 這次未能及時回應。" +
            (job.draft.outputs.length
              ? "已翻好的段落會保留。"
              : "請稍後點「重試翻譯」。");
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
    } else toast("請等待目前的工作結束，或按 × 停止。");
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
async function analyzePaper(reset = false, only = -1) {
  if (!aiEnabled) return settingsAI(() => analyzePaper(reset, only));
  if (aiJob) return toast("請先停止進行中的工作。");
  const paper = doc;
  if (
    missingPages().length &&
    !doc.ocrDone &&
    (!hasText() || missingPages().length > doc.parts.length / 2)
  ) {
    let ok = await scanPages();
    if (!ok || paper !== doc) return;
  }
  if (!hasText()) return toast("未讀到本文，請先辨識掃描頁。");
  if (tab !== 0) side(0);
  const data = aiData();
  const keys = only >= 0 ? [only] : [0, 1, 2, 3, 4, 5, 6];
  await aiRun("card", async (job) => {
    const label = only >= 0 ? fields[only][1] : "研究卡";
    const report = (n, state) => {
      if (aiJob !== job || job.signal.aborted) return;
      const status =
        state === "retrying"
          ? "服務暫時無法回應，準備重試"
          : state === "retry"
            ? "正在重試 · 1 / 1"
            : state === "waiting"
              ? "正在整理" + label + " · 0 / " + keys.length
              : "已收到 " + n + " / " + keys.length + " 個欄位";
      aiProgress(status, n > 0 ? n / keys.length : 0.08, !n);
    };
    job.field = only;
    aiProgress("正在挑選論文段落…");
    refreshAssistant();
    if (tab === 0) $("#side").scrollTop = 0;
    const result = await Gemini.research(paper, keys, job.signal, report);
    verifyPaper(job);
    Object.assign(data.fields, result);
    data.complete = [0, 1, 2, 3, 4, 5, 6].every((k) => data.fields[k]);
    save();
    aiProgress(label + "已完成 · " + keys.length + " / " + keys.length, 1);
    if (hidden("right") || tab !== 0)
      toast(label + "已完成 · " + keys.length + " / " + keys.length);
  });
}
async function relatePaper() {
  const focus = topic.slice(0, 400);
  aiRoute(() =>
    aiRun("relation", async (job) => {
      aiProgress("挑選相關段落…", 0.05, true);
      const refs = [
        ...Evidence.pick(doc, { q: focus, count: 10 }),
        ...Evidence.pick(doc, { field: 2, count: 4 }),
        ...Evidence.pick(doc, { field: 0, count: 3 }),
      ];
      aiProgress("分析與研究方向的關聯…", 0.2, true);
      const r = await Gemini.respond("relation", { focus }, refs, job.signal);
      verifyPaper(job);
      aiData().relation = { ...r, focus };
      save();
    }),
  );
}
function aiSources(refs) {
  if (!refs?.length) return "";
  return (
    '<div class="ai-sources">' +
    refs
      .map((c, index) =>
        B(
          "book-open",
          "p. " +
            (c.i + 1) +
            (refs.filter((f) => f.i === c.i).length > 1
              ? " · " + (index + 1)
              : ""),
          "aiJump(" + c.i + "," + c.s + "," + c.t.length + ")",
          "ref",
          c.t.slice(0, 140),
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
  revealPublication(first);
  if (first)
    area.scrollTop +=
      first.getBoundingClientRect().top - area.getBoundingClientRect().top - 80;
}

function aiResearch() {
  let data = doc.insights,
    fieldsMade = data?.fields || {};
  let scan =
    !aiJob && missingPages().length
      ? '<div class="ai-alert">' +
        missingPages().length +
        " 頁沒有可讀文字。" +
        B("scan-text", "辨識掃描頁", "scanPages(true)") +
        "</div>"
      : "";
  let top =
    '<div class="row spread"><h3>Research Card</h3>' +
    B("download", "", "exportNotes()", "", "Export Markdown") +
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
      B("", "連接", "settingsAI()", "green") +
      "</div><small>一次整理研究卡、核對出處，或用繁體中文提問。使用自己的免費專案金鑰。</small></div>";
  if (aiEnabled && Gemini.paused() && !aiError)
    top +=
      '<div class="ai-alert">額度受限，已暫停自動分析。可稍後手動重試。</div>';
  if (aiEnabled && !aiJob)
    top +=
      '<div class="row ai-run">' +
      B(
        "sparkles",
        data?.complete ? "重新分析" : "分析這篇論文",
        "analyzePaper(true)",
        "active",
      ) +
      settingsButton() +
      "</div>";
  top +=
    "<small>" +
    (Object.keys(fieldsMade).length
      ? aiLegend
      : "原文關鍵句擷取 · 尚未以 AI 整理") +
    "</small>";
  return (
    top +
    fields
      .map(([icon, title, re, bg, ink], k) => {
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
          title +
          I("chevron-down") +
          "</summary>" +
          (processing
            ? '<div class="row ai-running">' +
              I("sparkles") +
              " 閱讀相關段落中…</div>"
            : "") +
          "<div class=answer>" +
          (result?.generated
            ? "<span class=ai-tag>" +
              (result.provider === "gemini" ? "Gemini" : "本機 AI") +
              "</span>"
            : !result
              ? "<span class=plain-tag>原文</span>"
              : "") +
          E(result?.text || t) +
          '</div><div class="row ai-links">' +
          (result ? aiSources(result.refs) : i >= 0 ? ref(i) : "") +
          (aiEnabled && !aiJob
            ? B(
                "sparkles",
                result ? "重新整理" : "AI 整理",
                "analyzePaper(true," + k + ")",
                "ai-mini",
              )
            : "") +
          "</div></details>"
        );
      })
      .join("") +
    relation()
  );
}
function aiConnection() {
  let r = doc.insights?.relation;
  if (r?.focus === topic)
    return (
      "<div class=ai-relation><b>延伸想法 · 待驗證</b><div class=break>" +
      E(r.text) +
      "</div>" +
      aiSources(r.refs) +
      B("sparkles", "重新分析", "relatePaper()", "ai-mini") +
      "</div>"
    );
  return aiEnabled
    ? B("sparkles", "分析與論文的關聯", "relatePaper()", "ai-relation")
    : "";
}
function aiChat() {
  const history = doc.insights?.chat || [],
    working = aiJob?.kind === "ask" && aiJob.paper === doc;
  return (
    '<div class="row spread"><h3>Ask this paper</h3>' +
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
      ? "只傳本篇論文節錄、問題與必要的追問脈絡。問答保存在本機。"
      : "連接 Gemini 後可針對論文提問，也可以直接搜尋原文。") +
    "</small>" +
    '<textarea id=query maxlength=640 placeholder="想了解這篇論文的哪一部分？" oninput="aiDraft=this.value" onkeydown="if(event.key===&quot;Enter&quot;&&!event.shiftKey&&!event.isComposing){event.preventDefault();askAI()}">' +
    E(aiDraft) +
    "</textarea>" +
    '<div class="row spread">' +
    B("send", aiEnabled ? "提問" : "連接 Gemini 並提問", "askAI()", "green") +
    (history.length ? B("trash-2", "清除問答", "clearChat()", "muted") : "") +
    "</div>" +
    (working
      ? "<div class=card><b>" +
        E(aiJob.question || "") +
        '</b><div class="answer break" id=aiLive>' +
        E(aiJob.live || "正在閱讀相關段落…") +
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
              (h.provider === "gemini" ? "Gemini" : "本機 AI") +
              "</span>" +
              (h.targetLanguage
                ? '<span dir="auto" lang="' +
                  Translation.language(h.targetLanguage) +
                  '">'
                : "") +
              E(h.a) +
              (h.targetLanguage ? "</span>" : "") +
              "</div>" +
              aiSources(h.refs) +
              '<div class="row ai-tools">' +
              B("copy", "複製", "copyAnswer(" + i + ")") +
              B("notebook-pen", "存入筆記", "noteAnswer(" + i + ")") +
              "</div></div>",
          )
          .join("") +
        "</div>"
      : "<hr><small>試著問問</small>" +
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
  if (aiJob) return toast("請先停止處理。");
  if (confirm("只清除這篇論文的問答？已儲存的筆記會保留。")) {
    aiData().chat = [];
    if (doc.translationDrafts)
      for (const code of Object.keys(Translation.languages))
        delete doc.translationDrafts[translationKey(undefined, code)];
    save();
    side(2);
  }
}
function noteAnswer(i) {
  const h = aiData().chat[i];
  const ranges = h.refs
    .map((c) => ({ i: c.i, layer: 1, s: c.s, e: c.s + c.t.length, t: c.t }))
    .filter((r) => Annotations.valid(doc, r));
  doc.notes.unshift({
    i: ranges[0]?.i ?? page,
    ranges,
    color: "sky",
    quote: Annotations.quote(ranges),
    t:
      "[AI] " +
      h.q +
      "\n" +
      h.a +
      "\n依據：" +
      h.refs.map((c) => doc.parts[c.i][0]).join("、"),
  });
  save();
  refreshInk();
  toast("已加入這篇論文的筆記。");
}
async function copyAnswer(i) {
  const h = aiData().chat[i];
  try {
    await navigator.clipboard.writeText(h.a);
    toast("已複製");
  } catch {
    modal("複製答案", "<textarea readonly>" + E(h.a) + "</textarea>");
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
    return toast("這篇論文需要先辨識掃描頁。");
  }
  aiRoute(() =>
    aiRun("ask", async (job) => {
      aiShowAsk = true;
      aiDraft = "";
      job.question = q;
      reveal(2);
      aiProgress("比對這篇論文的段落…", 0.05, true);
      const data = aiData(),
        prior = data.chat[0];
      let question = q,
        refs,
        history;
      if (selectedInfo) {
        refs = Evidence.selection(
          doc,
          selectedInfo.i,
          selectedInfo.t,
          selectedInfo.range,
        );
        question =
          "請用白話繁體中文解釋「" +
          selectedInfo.t.slice(0, 1300) +
          "」在論文中的意思，保留英文術語。";
      } else {
        const follow =
          prior &&
          /那|這(個|些|點|是|代表|樣)|上[述一]|剛才|他們|再解釋|為什麼|怎麼說|more about|why is|what about|explain that/i.test(
            q,
          );
        if (follow)
          history = prior.q.slice(0, 270) + "\n" + prior.a.slice(0, 560);
        refs = [
          ...(follow ? prior.refs.slice(0, 3) : []),
          ...Evidence.pick(doc, { q, current: page, count: 12 }),
          ...Evidence.pick(doc, { field: 0, count: 2 }),
          ...Evidence.pick(doc, { field: 2, count: 2 }),
        ];
      }
      aiProgress("Gemini 正在閱讀相關段落…", 0.2, true);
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
        provider: "gemini",
      });
      save();
      if (tab === 2) $("#side").scrollTop = 0;
    }),
  );
}
function aiExplain() {
  const info = { i: anchor, t: selected, range: picked[0] };
  const askSelection = () =>
    askAI(
      "解釋「" + info.t.slice(0, 150) + (info.t.length > 150 ? "…" : "") + "」",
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
    ? '<div class="zh translate-preview"><span class="ai-tag">部分譯文</span>' +
      E(outputs.join("\n\n")) +
      "</div>"
    : "";
  let action = "";
  if (working) {
    // Selected text already has a live progress bar at the top of Ask.
    if (i !== undefined) action = aiActivity();
  } else {
    const msg = draft.issue || "翻譯已暫停";
    action =
      '<div class="translate-paused"><span>' +
      E(msg) +
      "</span>" +
      workMeter(
        "已保留的翻譯進度",
        Math.min(0.99, outputs.length / chunks.length),
      ) +
      '<div class="row spread"><small>已完成 ' +
      outputs.length +
      " / " +
      chunks.length +
      " 段</small>" +
      B(
        "languages",
        outputs.length ? "繼續翻譯" : "重試翻譯",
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
    clearTranslationQueue("翻譯已暫停，請確認 Gemini 連線和額度後重試。");
    return;
  }
  for (const [key, item] of translationQueue) {
    translationQueue.delete(key);
    if (
      item.paper !== doc ||
      flow.blocks.get(item.blockKey)?.source !== item.source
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
function translatedParagraph(block) {
  const item = doc.paragraphTranslations?.[translationKey(block.key)];
  return item?.source === block.source ? item.text : "";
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
    const ranges = [
      ...doc.marks,
      ...doc.notes,
      ...(doc.formats || []),
      ...Notebook.linkedDrafts(),
    ]
      .flatMap((row) => row.ranges || [])
      .filter((r) => r.block === key && r.layer === 2);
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
function paragraphPanel(key, pageIndex) {
  const block = flow.blocks.get(key);
  if (!block) return "";
  const storageKey = translationKey(key);
  const draft = doc.translationDrafts?.[storageKey];
  const pending = draft?.source === block.source;
  const queued = translationQueue.has(storageKey);
  const text = translatedParagraph(block);
  const expanded =
    !!text &&
    (mode === 0 ? !foldedTranslations.has(key) : openedTranslations.has(key));
  const here =
    !byPage ||
    pageIndex === undefined ||
    (panelPage.get(key) ?? block.spans.at(-1).i) === pageIndex;
  const open = here && expanded;
  const label =
    pending || queued
      ? "查看翻譯進度"
      : text
        ? open
          ? "收起譯文"
          : "顯示譯文"
        : "翻譯此段";
  const across = byPage && block.spans[0].i !== block.spans.at(-1).i;
  const button =
    '<button type="button" class="para-translate ' +
    (text || pending || queued ? "saved" : "") +
    '" title="' +
    label +
    " · " +
    Translation.languages[translationLanguage] +
    (across ? "（完整跨頁段落）" : "") +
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
    ? workMeter("等待翻譯", 0, {
        action: B("x", "", "cancelQueued('" + key + "')", "", "取消排隊"),
      })
    : pending
      ? draftPanel(key)
      : "";
  let body = waiting ? "" : button;
  if (open) {
    body += translatedText(block.i, text, storageKey, key);
    const archive = doc.paragraphTranslations[storageKey].history || [];
    for (const oldKey of archive) {
      const old = doc.paragraphTranslations[oldKey];
      if (old)
        body +=
          '<details class="prior-translation" id="prior-' +
          E(oldKey) +
          '"><summary>保有標記的先前譯文</summary>' +
          translatedText(block.i, old.text, oldKey) +
          "</details>";
    }
    if (!waiting)
      body += B(
        "languages",
        "重新翻譯",
        "redoParagraph('" + key + "')",
        "redo-translation",
        "重新翻成" + Translation.languages[translationLanguage],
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
    doc.translationDrafts?.[translationKey(key)]?.source === block.source
  )
    return updateTranslation(key);
  if (!translatedParagraph(block)) return redoParagraph(key);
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
  for (const el of panels)
    el.innerHTML = paragraphPanel(target, Number(el.dataset.piece));
  if (panels.length) syncSpeech();
}
function resumeTranslation(key) {
  const draft = doc.translationDrafts?.[translationKey(key)];
  if (!draft) return;
  if (key === undefined)
    return translateWithAI(draft.i, draft.source, draft.range);
  return redoParagraph(key);
}
async function translateWithAI(i, selection, range, target, queuedLanguage) {
  const paper = doc,
    isSelection = target === undefined;
  const key = target ?? "selection";
  const source = isSelection ? selection : flow.blocks.get(target)?.source;
  if (!source) return;
  if (!source.trim()) return toast("沒有可翻譯的文字。");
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
      (!isSelection && flow.blocks.get(key)?.source !== source)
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
    draft.range = range;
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
          total === 1 ? "此段" : "第 " + (done + 1) + " / " + total + " 部分";
        const label =
          phase === "smaller"
            ? "正在分成短段重試 · " + part
            : phase === "retrying"
              ? "尚未收到完整譯文，準備重試一次"
              : "正在翻譯" + part + (count ? " · 已收到 " + count + " 字" : "");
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
      if (!isSelection && flow.blocks.get(key)?.source !== source)
        throw Error("段落已重新整理，請再選一次。");
      delete drafts[storageKey];
      if (isSelection) {
        const refs =
          range?.layer === 1 &&
          range.t === source &&
          Annotations.valid(doc, range)
            ? [{ i: range.i, s: range.s, t: range.t }]
            : Evidence.selection(doc, i, source, range);
        aiData().chat.unshift({
          q:
            languageName +
            "翻譯「" +
            source.slice(0, 150) +
            (source.length > 150 ? "…" : "") +
            "」",
          a: text,
          targetLanguage,
          provider: "gemini",
          refs,
        });
        if (tab === 2) $("#side").scrollTop = 0;
        if (tab !== 2 || hidden("right")) toast("反白譯文已存入 Ask。");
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
          toast("已儲存" + languageName + "譯文。");
      }
      save();
      aiProgress(languageName + "翻譯完成", 1);
    });
  });
}

async function scanPages(manual = false) {
  if (aiJob) return toast("請先停止進行中的工作。");
  const missing = missingPages();
  if (!missing.length) return true;
  let ok = await aiRun(
    "ocr",
    async (job) => {
      aiProgress("載入英中辨識工具…", 0.03, true);
      const t = (await import("./ocr/tesseract.esm.min.js")).default;
      const base = new URL("./ocr/", location.href).href;
      let worker,
        recognizing = -1;
      function scanProgress(n, fraction) {
        if (job === aiJob && !job.signal.aborted)
          aiProgress(
            "辨識掃描頁 " + (n + 1) + " / " + missing.length,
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
        const reader = pdf || (await parse(job.paper.file));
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
          job.signal.throwIfAborted();
          if (job.paper !== doc) return;
          doc.parts[i][1] = data.text.replace(/\s+/g, " ").trim();
          doc.sections = PaperOutline.ocr(doc.sections, i, data.text);
          (doc.layouts ??= [])[i] = PaperOutline.layoutFor(
            PaperOutline.plain(data.text, doc.parts[i][1]),
            i,
            doc.sections,
          );
          (doc.ocrPages ??= {})[i] = true;
          save();
          scanProgress(n, 1);
        }
        job.signal.throwIfAborted();
        doc.ocrDone = true;
      } finally {
        if (worker) await worker.terminate();
        if (job.paper === doc) {
          save();
          raw = false;
          draw();
          jump(page, false);
        }
      }
    },
    false,
  );
  if (ok && manual && aiEnabled && hasText()) analyzePaper(true);
  return ok;
}
