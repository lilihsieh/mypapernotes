// The website has no server, so this browser keeps the reader's own key: until they
// disconnect if they choose to be remembered, otherwise in this tab for 8 hours.
// The Mac reader has a local server, so there the tab only holds an encrypted session.
// The key never enters the document database or a backup.
const Gemini = (() => {
  const id = "margin.gemini.session.1";
  const direct = location.hostname !== "127.0.0.1";
  // Answers come in the language of the site.
  const language = english ? "en" : "zh";
  // Google counts the free requests per day in California.
  function nextDay() {
    const now = Date.now(),
      clock = new Date(now)
        .toLocaleTimeString("en-US", {
          timeZone: "America/Los_Angeles",
          hourCycle: "h23",
        })
        .match(/\d+/g),
      [hours, minutes, seconds] = clock.map(Number);
    return new Date(
      now + 86400000 - ((hours * 60 + minutes) * 60 + seconds) * 1000,
    ).toLocaleString(T.locale, {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  const errors = {
    LOGIN: T("請重新開啟網站，再連接 Gemini。"),
    INPUT: T("請檢查輸入的文字或縮短選取範圍。"),
    ORIGIN: T("請直接從原始網址開啟網站，再試一次。"),
    FREE: T("請先確認專案是 Free tier，且沒有綁定帳單。"),
    KEY_FORMAT: T(
      "請從 Google AI Studio 複製完整的 API Key，確認沒有省略號或星號。",
    ),
    KEY: T(
      "Google 判定這把金鑰無效。請從 AI Studio 的 API Keys 複製有效的完整金鑰。",
    ),
    ACTIVATING: T("Google 尚未接受金鑰。剛建立的金鑰請等約 1 分鐘再試。"),
    VERIFY: T(
      "請到 AI Studio 的 Projects，選取金鑰所屬的專案，點 Verify project 完成驗證後再試。",
    ),
    FREE_UNAVAILABLE: T(
      "Google 未開放此專案使用免費額度。請查看 Projects 的方案狀態，先不要開通付費。",
    ),
    RESTRICTIONS: direct
      ? T(
          "金鑰的使用限制擋住了請求。請在 AI Studio 確認此金鑰允許從這個網站呼叫 Gemini API。",
        )
      : T(
          "金鑰的使用限制擋住了請求。請在 AI Studio 確認此金鑰允許由伺服器呼叫 Gemini API。",
        ),
    API_DISABLED: T(
      "此專案尚未啟用 Gemini API。請至 AI Studio 檢查專案與 API 權限。",
    ),
    BILLING: T(
      "Google 要求處理帳單設定。為了維持免費使用，請停止設定並檢查專案方案。",
    ),
    LOCATION: T("Google 回報此連線所在區域不支援 Gemini API。"),
    DENIED: T(
      "Google 拒絕存取。請在 AI Studio 的 Projects 檢查專案狀態與使用權限。",
    ),
    MODEL: T("目前無法使用 Gemini 3.5 Flash-Lite，已停止請求。"),
    EXPIRED: T("連線已失效，請重新連接 Gemini。"),
    ENDED: T("Gemini 連線已中斷或換了金鑰，進行中的工作已停止。"),
    BAD_REQUEST: T(
      "Gemini 未接受這次請求。請確認專案可用免費方案，或縮短選取的內容。",
    ),
    QUOTA: T(
      "已達 Gemini 用量或速度限制。已暫停自動分析，不會切換付費方案。請查詢 Google AI Studio 的使用量，稍後再手動重試。",
    ),
    get QUOTA_DAY() {
      return T(
        "今天的 Gemini 免費次數用完了，大約 {0} 會重新計算。已暫停自動分析，不會切換付費方案。",
        nextDay(),
      );
    },
    BLOCKED: T("Gemini 沒有提供這次的回答，請核對原文。"),
    FORMAT: T("Gemini 未提供可核對的答案，原有資料已保留。"),
    TRUNCATED: T("回答未完整產生，請縮短段落或分開提問。"),
    BROWSER: T("瀏覽器無法連上網站。請檢查網路，再用新分頁開啟。"),
    NETWORK: T("網站未能連上 Google。請稍後重試，不必更換金鑰。"),
    TIMEOUT: T("Google 回應逾時，請稍後重試。"),
    REDIRECT: T("Google 的回應要求轉址。網站已停止請求，沒有轉送金鑰。"),
    BUSY: T("Gemini 服務目前忙碌，請稍後重試。原本的連線仍有效。"),
    GOOGLE_SERVER: T("Google 服務發生錯誤，請稍後再試。無須重新連接。"),
    GOOGLE: T("Google 未接受這次請求，請稍後再試。"),
    RESPONSE: T("Google 傳回的格式無法讀取，請稍後重試。"),
    SESSION: T("網站未能建立加密連線。請重新整理後再試。"),
    UPSTREAM: T("網站未收到預期的回應。請重新整理後再連接。"),
  };
  // ---- The connection. All tabs share a remembered key. Without that, a key
  // belongs to one tab and has a time limit. Disconnecting in any tab starts a
  // new "round", and keys from another round do not count any more.
  const tab = () => sessionStorage,
    browser = () => localStorage,
    roundName = id + ".round";
  const running = new Set();
  let auth = null,
    paused = false,
    timer = 0,
    changed = null,
    told = true; // the page is not there yet
  // Undefined means that this browser does not let the site store anything.
  function read(store, name = id) {
    let text;
    try {
      text = store().getItem(name);
    } catch {
      return;
    }
    try {
      return JSON.parse(text);
    } catch {
      return {}; // a damaged entry
    }
  }
  // Tells whether the entry really is stored, or really is gone.
  function write(store, value, name = id) {
    const text = value ? JSON.stringify(value) : null;
    try {
      if (text) store().setItem(name, text);
      else store().removeItem(name);
      return store().getItem(name) === text;
    } catch {
      return false;
    }
  }
  function round() {
    const now = read(browser, roundName);
    return typeof now === "string" ? now : "";
  }
  function use(next) {
    auth = next;
    clearTimeout(timer);
    // The key is removed on time, even when nobody touches this tab.
    if (auth?.expires)
      timer = setTimeout(check, auth.expires - Date.now() + 1000);
  }
  function stopWork() {
    for (const work of running) work.abort(failure("ENDED"));
    pause(false);
  }
  // Whoever asked for the connection may be drawing the page right now.
  function tell() {
    if (told) return;
    told = true;
    queueMicrotask(() => {
      told = false;
      changed?.();
    });
  }
  // Follows what happened in other tabs, and removes every copy of a key that
  // does not count any more.
  function check() {
    const now = round(),
      good = (a) =>
        !!a?.session &&
        (a.round || "") === now &&
        (a.remembered === true || a.expires > Date.now()),
      own = auth && !auth.remembered ? auth : read(tab),
      shared = read(browser),
      kept = good(shared) && shared.remembered === true;
    if (own && !good(own)) write(tab, null);
    if (shared && !kept) write(browser, null);
    const next = good(own) ? own : kept ? shared : null,
      same = next?.session === auth?.session;
    if (auth && !same) stopWork();
    if (next !== auth) use(next);
    if (!same) tell();
  }
  function active() {
    check();
    return !!auth;
  }
  function pause(flag) {
    paused = flag;
    try {
      sessionStorage.setItem(id + ".pause", flag ? "yes" : "no");
    } catch {}
  }
  // The reader disconnects. That counts for all tabs of this browser.
  function forget() {
    write(browser, crypto.randomUUID(), roundName);
    write(browser, null);
    write(tab, null);
    stopWork();
    use(null);
  }
  // This key was refused. Another tab may have connected with a new one by now.
  function drop(session) {
    if (!session) return;
    for (const store of [tab, browser])
      if (read(store)?.session === session) write(store, null);
    if (auth?.session !== session) return;
    stopWork();
    use(null);
    check();
    tell();
  }
  check();
  told = false;
  try {
    paused = sessionStorage.getItem(id + ".pause") === "yes";
  } catch {}
  // Other tabs, a page that comes back from the history, and one that slept.
  globalThis.addEventListener?.("storage", ({ key }) => {
    if (!key || key.startsWith(id)) check();
  });
  for (const name of ["pageshow", "visibilitychange"])
    globalThis.addEventListener?.(name, check);
  function failure(code, wait = 0) {
    if (typeof code !== "string" || !Object.hasOwn(errors, code))
      code = "UPSTREAM";
    const e = new Error("[" + code + "] " + errors[code]);
    e.code = code;
    e.wait = wait;
    return e;
  }
  async function readStream(response, progress, signal) {
    const reader = response.body.getReader(),
      decoder = new TextDecoder();
    let rest = "",
      result = null;
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        rest += decoder.decode(value, { stream: !done });
        const lines = rest.split("\n");
        rest = done ? "" : lines.pop();
        for (const line of lines) {
          if (!line) continue;
          const row = JSON.parse(line);
          if (Number.isInteger(row.progress)) progress?.(row.progress);
          else result = row;
        }
        if (done) break;
      }
    } finally {
      reader.releaseLock();
    }
    return result || { error: "RESPONSE" };
  }
  // The same request checks as the server, with the key going straight to Google.
  async function askInTab(data, signal) {
    const { askGemini, ttl } = await import("./gemini-core.mjs?v=24");
    const connecting = data.action === "connect";
    // The last moment before the key and the text leave this browser.
    if (!connecting) check();
    signal.throwIfAborted();
    const response = await askGemini(
      data,
      connecting ? data.key : data.session,
      signal,
    );
    signal.throwIfAborted();
    return connecting && response.ok
      ? Response.json({ session: data.key, expires: Date.now() + ttl })
      : response;
  }
  // A request also stops when the connection ends, whichever tab ended it.
  async function request(data, signal, progress) {
    const connecting = data.action === "connect";
    signal.throwIfAborted();
    if (!connecting) {
      if (!active()) throw failure("EXPIRED");
      data.session = auth.session;
    }
    const work = new AbortController(),
      stop = () => work.abort(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    if (!connecting) running.add(work);
    try {
      return await send(data, work.signal, progress);
    } catch (error) {
      // Not every browser passes the reason on.
      if (work.signal.aborted && typeof error.code !== "string")
        throw work.signal.reason;
      throw error;
    } finally {
      running.delete(work);
      signal.removeEventListener("abort", stop);
    }
  }
  async function send(data, signal, progress) {
    let response;
    try {
      response = direct
        ? await askInTab(data, signal)
        : await fetch("/api/gemini", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            redirect: "manual",
            referrerPolicy: "strict-origin-when-cross-origin",
            signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          });
    } catch (e) {
      if (signal.aborted) throw e;
      throw failure("BROWSER");
    }
    if (
      response.type === "opaqueredirect" ||
      response.redirected ||
      (response.status >= 300 && response.status < 400)
    ) {
      drop(data.session);
      throw failure("LOGIN");
    }
    let result;
    try {
      result = response.headers
        .get("content-type")
        ?.includes("application/x-ndjson")
        ? await readStream(response, progress, signal)
        : await response.json();
    } catch {
      if (signal.aborted) throw signal.reason;
      if (
        [401, 403].includes(response.status) ||
        (response.ok &&
          response.headers.get("content-type")?.includes("text/html"))
      ) {
        drop(data.session);
        throw failure("LOGIN");
      }
      if ([408, 504, 524].includes(response.status)) throw failure("TIMEOUT");
      if (response.status === 429) {
        pause(true);
        throw failure("QUOTA");
      }
      if (response.status === 503) throw failure("BUSY");
      if (response.status >= 500) throw failure("GOOGLE_SERVER");
      if (
        data.stream &&
        response.headers.get("content-type")?.includes("application/x-ndjson")
      )
        throw failure("RESPONSE");
      throw failure("UPSTREAM");
    }
    if (!result || typeof result !== "object") throw failure("UPSTREAM");
    if (!response.ok || result.error) {
      if (["LOGIN", "EXPIRED", "KEY"].includes(result.error))
        drop(data.session);
      if (["QUOTA", "QUOTA_DAY"].includes(result.error)) pause(true);
      throw failure(result.error, result.wait);
    }
    if (paused && data.action !== "connect") pause(false);
    return result;
  }
  // Tells whether the key is remembered. Some browsers refuse to store it.
  async function connect(key, confirmFree, signal, remember) {
    if (!confirmFree) throw failure("FREE");
    key = key
      .trim()
      .replace(/^(?:export\s+)?(?:GEMINI_API_KEY|GOOGLE_API_KEY)\s*=\s*/i, "")
      .replace(/^(['"])(.*)\1$/, "$2")
      .trim();
    if (!/^[A-Za-z0-9_.-]{20,512}$/.test(key) || key.includes("..."))
      throw failure("KEY_FORMAT");
    const result = await request(
      { action: "connect", key, confirmFree: true },
      signal,
    );
    signal.throwIfAborted();
    if (!result.session || !(result.expires > Date.now()))
      throw failure("EXPIRED");
    const { session, expires } = result,
      shared = { session, round: round(), remembered: true };
    // No copy of an earlier key stays behind.
    write(tab, null);
    write(browser, null);
    stopWork();
    const kept = !!(direct && remember) && write(browser, shared);
    if (!kept) write(browser, null);
    use(kept ? shared : { session, round: shared.round, expires });
    if (!kept) write(tab, auth);
    return kept;
  }
  function examples(paper, keys) {
    const byField = keys.map((field) =>
      Evidence.pick(paper, { field, count: 7 }),
    );
    // The abstract says the most, so there is always room for the beginning.
    let parts = [];
    for (let i = 0; i < Math.min(paper.parts.length, 2); i++) {
      for (const range of Evidence.bodyRanges(paper, i, 900))
        parts.push({ i, ...range });
    }
    for (let n = 0; n < 7; n++)
      for (let list of byField) if (list[n]) parts.push(list[n]);
    return unique(parts);
  }
  // The service reads at most this much in one passage. Longer ones become
  // several, and each keeps its own place in the paper.
  const longest = 2200;
  const pieces = (p) =>
    p.t.length <= longest
      ? [p]
      : Evidence.split(p.t, longest).map(({ s, t }) => ({
          ...p,
          s: p.s + s,
          t,
        }));
  function unique(parts) {
    const kept = [];
    let length = 0;
    for (let p of parts.flatMap(pieces)) {
      const again = kept.some(
        (x) => p.i === x.i && p.s === x.s && p.t.length <= x.t.length,
      );
      if (!p.t.trim() || again) continue;
      if (length + p.t.length > 32000 || kept.length >= 65) break;
      kept.push(p);
      length += p.t.length;
    }
    if (!kept.length)
      throw Object.assign(Error(T("未取得可讀文字，請先辨識掃描頁。")), {
        code: "NO_TEXT",
      });
    return kept;
  }
  function answer(row, refs) {
    if (!row?.text || !Array.isArray(row.sources)) throw failure("FORMAT");
    const cited = row.sources.map((i) => refs[i]).filter(Boolean);
    return {
      text: row.text,
      refs: cited,
      generated: !!cited.length,
      provider: "gemini",
    };
  }
  function retryDelay(signal, ms = 1600) {
    return new Promise((resolve, reject) => {
      const stop = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(
        () => {
          signal.removeEventListener("abort", stop);
          resolve();
        },
        ms * (1 + Math.random() / 4),
      );
      signal.addEventListener("abort", stop, { once: true });
    });
  }
  // Google wants longer and longer pauses between attempts. After the last one
  // the limit per minute is over as well.
  const pauses = [5, 15, 30, 60];
  // Work on many papers does not end because Google is busy for a moment.
  // "waiting" shows the reader what is going on, and gets "" before the next try.
  async function patiently(ask, signal, waiting) {
    for (let turn = 0; ; turn++) {
      try {
        return await ask();
      } catch (error) {
        const { code } = error,
          // Each of these takes more than a minute before it fails.
          most = code === "TIMEOUT" ? 2 : pauses.length;
        if (
          signal.aborted ||
          turn >= most ||
          ![
            "BUSY",
            "GOOGLE_SERVER",
            "TIMEOUT",
            "NETWORK",
            "RESPONSE",
            "QUOTA",
          ].includes(code)
        )
          throw error;
        const seconds = Math.max(pauses[turn], error.wait);
        waiting(
          code === "QUOTA"
            ? T("已達免費版的速度上限，約 {0} 秒後自動再試", seconds)
            : code === "NETWORK"
              ? T("連不上 Google，約 {0} 秒後自動再試", seconds)
              : T("Gemini 忙碌中，約 {0} 秒後自動再試", seconds),
        );
        await retryDelay(signal, seconds * 1000);
        signal.throwIfAborted();
        waiting("");
      }
    }
  }
  // With "waiting", the request belongs to work on many papers.
  async function research(paper, keys, signal, progress, waiting) {
    const refs = examples(paper, keys);
    const data = {
      action: "card",
      language,
      fields: keys,
      excerpts: refs.map((r) => r.t),
    };
    // More than one field at a time is a card for the whole paper.
    if (keys.length > 1) data.whole = true;
    if (progress && typeof ReadableStream !== "undefined") data.stream = true;
    let result,
      completed = 0;
    const tick = (n) => {
      if (n <= completed || n >= keys.length || signal.aborted) return;
      completed = n;
      progress?.(n, "reading");
    };
    const ask = () => request(data, signal, tick);
    try {
      progress?.(0, "waiting");
      result = await (waiting ? patiently(ask, signal, waiting) : ask());
    } catch (error) {
      // At most one retry before the first field. Never retry rejected credentials,
      // quota, invalid requests, or a cancellation. Stick with the selected model.
      if (
        waiting ||
        !progress ||
        signal.aborted ||
        completed ||
        !["BUSY", "GOOGLE_SERVER", "TIMEOUT"].includes(error.code)
      )
        throw error;
      progress(0, "retrying");
      await retryDelay(signal);
      signal.throwIfAborted();
      progress(0, "retry");
      result = await ask();
    }
    signal.throwIfAborted();
    const card = Object.fromEntries(
      keys.map((k) => [
        k,
        answer(
          result.fields?.find((r) => r.field === k),
          refs,
        ),
      ]),
    );
    const quotes = (Array.isArray(result.quotes) ? result.quotes : [])
      .map(({ id, at, text }) => {
        const from = refs[id];
        return (
          from?.t.slice(at, at + text.length) === text && {
            i: from.i,
            s: from.s + at,
            t: text,
          }
        );
      })
      .filter(Boolean);
    return {
      card,
      quotes,
      brief: typeof result.brief === "string" ? result.brief : "",
    };
  }
  // The beginning of a paper is enough to say what it is about.
  function opening(paper) {
    const pages = paper.parts
        .slice(0, 2)
        .map((p) => (p[1] || "").replace(/\s+/g, " ").trim()),
      text = pages.join(" "),
      at = text.search(/\babstract\b|摘\s*要/i),
      start = at > 500 ? at : 0,
      title = start ? paper.title.slice(0, 300) + "\n" : "";
    return (title + text.slice(start, start + 1800)).trim();
  }
  // One request for up to twelve papers. Answers with a line for each of them.
  async function brief(papers, signal, waiting) {
    const excerpts = papers.map(opening);
    if (excerpts.some((t) => t.length < 40)) throw failure("INPUT");
    const ask = () => request({ action: "brief", language, excerpts }, signal),
      result = await (waiting ? patiently(ask, signal, waiting) : ask());
    signal.throwIfAborted();
    if (!Array.isArray(result.briefs)) throw failure("FORMAT");
    return papers.map((_, n) =>
      typeof result.briefs[n] === "string" ? result.briefs[n] : "",
    );
  }
  async function respond(kind, settings, parts, signal) {
    const refs = unique(parts);
    const result = await request(
      { action: kind, language, ...settings, excerpts: refs.map((r) => r.t) },
      signal,
    );
    return answer(result, refs);
  }
  async function translate(text, signal, progress, targetLanguage) {
    signal.throwIfAborted();
    // The server handles an idle upstream. This extra ceiling covers a lost
    // browser connection, including a proxy that never closes its response.
    const ctrl = new AbortController();
    const cancel = () => ctrl.abort();
    signal.addEventListener("abort", cancel, { once: true });
    const deadline = setTimeout(cancel, 165000);
    try {
      const result = await request(
        { action: "translate", text, stream: true, targetLanguage },
        ctrl.signal,
        progress,
      );
      signal.throwIfAborted();
      if (ctrl.signal.aborted) throw failure("TIMEOUT");
      if (typeof result.text !== "string" || !result.text.trim())
        throw failure("FORMAT");
      return result.text;
    } catch (error) {
      signal.throwIfAborted();
      if (ctrl.signal.aborted) throw failure("TIMEOUT");
      throw error;
    } finally {
      clearTimeout(deadline);
      signal.removeEventListener("abort", cancel);
    }
  }
  return {
    direct,
    connect,
    active,
    forget,
    respond,
    research,
    opening,
    brief,
    translate,
    retryDelay,
    watch: (fn) => (changed = fn),
    paused: () => paused,
    expires: () => auth?.expires,
    remembered: () => Boolean(auth?.remembered),
  };
})();

function readPreference(name, scope = "localStorage") {
  try {
    return window[scope].getItem(name);
  } catch {
    return null;
  }
}
// Tells whether the browser stored it.
function savePreference(name, value) {
  try {
    window.localStorage.setItem(name, value);
    return true;
  } catch {
    return false;
  }
}

function aiActions() {
  const error = aiSetupError
    ? '<div class="ai-alert" role="alert">' + E(aiSetupError) + "</div>"
    : "";
  if (aiEnabled)
    return (
      error +
      (Shelf.isHome()
        ? ""
        : B(
            "sparkles",
            T("分析目前論文"),
            "d.close();analyzePaper(true)",
            "green",
          )) +
      B("x", T("中斷連線"), "disableAI()", "outline")
    );
  return error + B("link-2", T("驗證並連接 Gemini"), "activateAI()", "green");
}
function settingsAI(pending = null) {
  try {
    sessionStorage.setItem("margin.seenSetup", "yes");
  } catch {}
  aiPending = pending;
  aiSetupError = "";
  if (!Gemini.active()) aiEnabled = false;
  const usage =
    '<a target="_blank" rel="noopener noreferrer" href="https://aistudio.google.com/rate-limit">' +
    T("查看額度") +
    " " +
    I("arrow-up-right") +
    "</a>";
  const toggle =
    '<div class="ai-option"><div><b>' +
    T("自動整理研究卡") +
    "</b><small>" +
    T(
      "連接後，為目前及之後開啟的未分析論文傳送節錄。一次整理十一個欄位、一句話摘要和可以引用的句子，服務忙碌或逾時時最多重試一次。",
    ) +
    '</small></div><input aria-label="' +
    T("自動整理研究卡") +
    '" type=checkbox role=switch ' +
    (autoOn() ? "checked" : "") +
    ' onchange="setAuto(this.checked)"></div>';
  const intro =
    '<div class="ai-intro"><div class="row spread"><b>' +
    I("sparkles") +
    " Gemini 3.5 Flash-Lite</b><span class=tag>" +
    (aiEnabled ? T("已連接") : "Free tier") +
    "</span></div>" +
    T(
      "網站會將分析所需的論文節錄、提問、研究方向或待翻譯文字傳給 Google。PDF 原檔與筆記留在這台裝置。",
    ) +
    "</div>";
  // What Google does with the text, from its terms for the unpaid service. Also
  // shown to those who connected before this was here.
  const use =
    '<p class="gem-use"><b>' +
    T("Google 會用免費版收到的內容改進產品") +
    "</b>" +
    T(
      "（歐洲經濟區、瑞士和英國的使用者除外）。分析、翻譯和提問時，論文的文字會傳給 Google。還沒公開或需要保密的論文，請不要使用 AI 功能。",
    ) +
    "</p>";
  const form = aiEnabled
    ? '<div class="row spread gem-links"><small>' +
      (Gemini.remembered()
        ? T("已在這個瀏覽器記住金鑰")
        : T(
            "本分頁連線至 {0}",
            new Date(Gemini.expires()).toLocaleString(T.locale, {
              month: "numeric",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            }),
          )) +
      "</small>" +
      usage +
      "</div>" +
      use
    : '<div class="row spread gem-links"><a target="_blank" rel="noopener noreferrer" href="https://aistudio.google.com/apikey">' +
      T("取得 API Key") +
      " " +
      I("arrow-up-right") +
      '</a><a target="_blank" rel="noopener noreferrer" href="https://aistudio.google.com/projects">' +
      T("檢查專案") +
      " " +
      I("arrow-up-right") +
      "</a>" +
      usage +
      '</div><label class="gem-input">Gemini API Key<input type=password maxlength="512" id="gemKey" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="' +
      T("貼上 Free tier 專案的金鑰") +
      '"></label><small>' +
      T(
        "只使用未綁定帳單的免費專案。網站無法從金鑰驗證計費層級，付費專案可能產生費用。若 Google 要求升級，請停止設定。",
      ) +
      "</small>" +
      use +
      '<label class="gem-check"><input id="freeCheck" type="checkbox"><span>' +
      T(
        "我已確認專案是 Free tier、未啟用帳單，也了解上面的資料用途，並同意將所需文字傳給 Google。",
      ) +
      "</span></label>" +
      (Gemini.direct
        ? '<label class="gem-check"><input id="rememberKey" type="checkbox"' +
          (readPreference("margin.geminiRemember") === "on" ? " checked" : "") +
          "><span>" +
          T("在這個瀏覽器記住金鑰，下次不用再貼。公用電腦請不要勾選。") +
          "</span></label>"
        : "");
  modal(
    T("Gemini 設定"),
    intro +
      form +
      translationLanguageField() +
      toggle +
      "<div id=setupActions>" +
      (aiJob ? aiActivity() : aiActions()) +
      "</div><small class=gem-note>" +
      (Gemini.direct
        ? T(
            "金鑰由瀏覽器直接傳給 Google。記住的金鑰會保留到你按「中斷連線」，沒有記住則只留在這個分頁，最長 8 小時。中斷連線後，其他分頁也會停止使用。",
          )
        : T("金鑰經由後端驗證。此分頁只保留加密的連線資訊，最長 8 小時。")) +
      T("請勿提交機密或個人資料。") +
      '<a href="https://ai.google.dev/gemini-api/terms" rel="noopener noreferrer" target="_blank">' +
      T("Google 條款") +
      '</a></small><div id="oldCache"></div>',
  );
  d.className = "gemini-settings";
  const input = $("#gemKey");
  d.addEventListener(
    "close",
    () => {
      if (input) input.value = "";
      if (aiJob?.kind === "setup") stopAI();
      aiPending = null;
    },
    { once: true },
  );
  oldModelCache(false);
  if (!aiEnabled)
    $("#gemKey").onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) activateAI();
    };
}
async function oldModelCache(remove) {
  if (remove && !confirm(T("只移除舊版 Qwen 模型？論文和筆記會保留。"))) return;
  const work = remove && localTask("cache", T("清除舊版模型快取"), d);
  const cache = "margin-qwen3-v1",
    filename =
      "margin-ac2d97712095a558e31573f62f466a3f9d93990898b0ec79d7c974c1780d524a.gguf";
  let found = false;
  try {
    const root = await navigator.storage.getDirectory();
    const file = await root.getFileHandle(filename);
    if (remove) await root.removeEntry(filename);
    else found = (await file.getFile()).size > 0;
  } catch (e) {
    if (remove && e.name !== "NotFoundError") {
      work.stop();
      return toast(T("無法移除舊版快取，請檢查儲存權限。"));
    }
  }
  try {
    if (remove) {
      work.step(T("清理瀏覽器快取"), 0.65);
      await caches.delete(cache);
    } else found = found || !!(await (await caches.keys()).includes(cache));
  } catch {
    if (remove) {
      work.stop();
      return toast(T("無法清理瀏覽器快取。"));
    }
  }
  if ($("#oldCache"))
    $("#oldCache").innerHTML = found
      ? B(
          "trash-2",
          T("移除舊版 Qwen 模型快取"),
          "oldModelCache(true)",
          "muted",
        )
      : "";
  if (remove) work.done(T("已移除舊版模型快取"));
}
// The connection ended or changed without a click here: in another tab, or
// because its time was up. Running work has stopped with a message of its own.
Gemini.watch(() => {
  aiEnabled = Gemini.active();
  if (!aiEnabled && doc)
    clearTranslationQueue(T("翻譯已暫停，請確認 Gemini 連線和額度後重試。"));
  if (Shelf.isHome() || !doc) {
    aiLabel();
    Shelf.changed();
  } else {
    refreshAssistant();
    if (!mode && !raw) {
      const where = visiblePosition();
      draw();
      restorePosition(where);
    }
  }
  // Nobody loses a key that is being typed.
  if (d.open && d.className === "gemini-settings" && !$("#gemKey")?.value)
    settingsAI(aiPending);
});
function disableAI() {
  if (aiJob) return toast(T("請先停止目前的工作。"));
  Gemini.forget();
  aiEnabled = false;
  aiPending = null;
  aiError = "";
  aiSetupError = "";
  d.close();
  aiLabel();
  if (doc && !Shelf.isHome()) {
    side();
    if (!mode && !raw) draw();
  }
  toast(T("已中斷 Gemini 連線。"));
}
async function activateAI() {
  if (aiJob || !$("#gemKey")) return;
  const pending = aiPending,
    field = $("#gemKey");
  if (!field.value.trim()) {
    field.focus();
    aiSetupError = T("請填入 Google AI Studio 的 API Key。");
    aiUpdate();
    return;
  }
  if (!$("#freeCheck").checked) {
    aiSetupError = T("請先確認免費專案和資料傳送選項。");
    aiUpdate();
    return;
  }
  let key = field.value.trim();
  const remember = $("#rememberKey")?.checked;
  let kept = false;
  field.disabled = true;
  const ok = await aiRun(
    "setup",
    async (job) => {
      aiProgress(T("驗證金鑰與模型權限…"), 0.15, true);
      kept = await Gemini.connect(key, true, job.signal, remember);
      aiEnabled = true;
    },
    false,
  );
  key = "";
  field.disabled = false;
  if (!d.open || !field.isConnected || ok) field.value = "";
  if (!ok || !d.open || !field.isConnected) {
    if (d.open && field.isConnected && aiSetupError)
      $("#setupActions")?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (doc && !Shelf.isHome() && !mode && !raw) draw();
  aiPending = null;
  if ($("#setupActions")) d.close();
  // The next form starts with the same choice.
  if (Gemini.direct)
    savePreference("margin.geminiRemember", remember ? "on" : "off");
  toast(
    remember && !kept
      ? T("已連接。這個瀏覽器無法記住金鑰，所以只在這個分頁有效。")
      : T("已連接 Gemini 3.5 Flash-Lite。"),
  );
  if (typeof pending === "function") pending();
  else if (!Shelf.isHome()) autoPaper();
}
