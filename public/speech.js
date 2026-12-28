// Same Lucide controls as the rest of the reader.
Object.assign(icons, {
  speaker:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-volume2 lucide-volume-2" aria-hidden="true"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"></path><path d="M16 9a5 5 0 0 1 0 6"></path><path d="M19.364 18.364a9 9 0 0 0 0-12.728"></path></svg>',
  pause:
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-pause" aria-hidden="true"><rect x="14" y="3" width="5" height="18" rx="1"></rect><rect x="5" y="3" width="5" height="18" rx="1"></rect></svg>',
  play: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-play" aria-hidden="true"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"></path></svg>',
});

// Playback owns just one immutable paragraph. Nothing here uses Gemini, the
// article's marked-up HTML, or text from adjacent paragraphs.
const ParagraphSpeech = (() => {
  const rates = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
  // The bundled worker only provides Mandarin and British English.
  const bundledVoices = { "zh-TW": "zh-TW", "zh-CN": "zh-TW", "en-GB": "en-GB" };
  const clean = (text) =>
    text
      .replace(/\u00ad\s*/gu, "")
      .replace(/(\p{Ll})-[ \t]*\r?\n\s*(?=\p{Ll})/gu, "$1")
      .replace(/\s+/gu, " ")
      .trim();
  function language(text, translated, targetLanguage = "zh-TW") {
    if (translated) return targetLanguage === "en" ? "en-GB" : targetLanguage;
    const han = text.match(/\p{Script=Han}/gu)?.length || 0;
    const words = text.match(/[a-z]+/gi)?.length || 0;
    return han > 0 && han >= words ? "zh-TW" : "en-GB";
  }
  function pickVoice(voices, lang) {
    const tag = (v) => v.lang.replaceAll("_", "-").toLowerCase();
    const base = lang.split("-")[0];
    const matching = voices.filter(
      (v) =>
        v.localService &&
        (base === "zh"
          ? /^(?:zh|cmn)(?:-|$)/.test(tag(v)) &&
            !/(?:yue|hk|mo)(?:-|$)/.test(tag(v))
          : tag(v).split("-")[0] === base),
    );
    return (
      matching.find(
        (v) =>
          tag(v) === lang.toLowerCase() ||
          (lang === "zh-TW" && /-(tw|hant)(?:-|$)/.test(tag(v))) ||
          (lang === "zh-CN" && /-(cn|hans)(?:-|$)/.test(tag(v))),
      ) ||
      matching.find((v) => v.default) ||
      matching[0]
    );
  }
  // Short utterances avoid engines stalling halfway through a long paper.
  // Offsets always refer to the same normalized string, even on rate changes.
  function chunks(text, lang) {
    const limit = /^(zh|ja|ko)(-|$)/.test(lang) ? 68 : 170;
    const sentences =
      typeof Intl.Segmenter === "function"
        ? Array.from(
            new Intl.Segmenter(lang, { granularity: "sentence" }).segment(text),
            (p) => p.segment,
          )
        : [text];
    const out = [];
    let offset = 0;
    for (let piece of sentences) {
      while (piece.length) {
        let cut = piece.length;
        if (cut > limit) {
          const sample = piece.slice(0, limit);
          const punctuation = [
            ...sample.matchAll(/[.!?;,:](?=\s)|[，。！？、；：]/gu),
          ].at(-1);
          cut =
            punctuation && punctuation.index > limit * 0.45
              ? punctuation.index + 1
              : sample.lastIndexOf(" ") + 1;
          if (cut < limit * 0.36) cut = limit;
          if (/[\uD800-\uDBFF]/.test(piece[cut - 1])) cut--;
        }
        const raw = piece.slice(0, cut);
        const value = raw.trim();
        const start = offset + raw.length - raw.trimStart().length;
        if (value) out.push({ start, end: start + value.length });
        offset += cut;
        piece = piece.slice(cut);
      }
    }
    return out;
  }

  function create({
    engine,
    Utterance,
    initialRate,
    changed,
    failed,
    fallback,
  }) {
    let output = engine;
    let active = null,
      utterance = null,
      timer = null;
    let rate = rates.includes(initialRate) ? initialRate : 1;
    function publish() {
      if (!active) return changed(null);
      const { key, translated, state, cursor, text } = active;
      changed({
        key,
        translated,
        rate,
        state,
        offline: !!fallback && output === fallback,
        percent:
          state === "ended"
            ? 100
            : Math.min(99, Math.floor((cursor * 100) / text.length)),
      });
    }
    function detach() {
      clearTimeout(timer);
      // WebKit can deliver end/error after cancellation. Invalidate first.
      const previous = utterance;
      utterance = null;
      if (previous) {
        previous.onstart =
          previous.onboundary =
          previous.onend =
          previous.onerror =
            null;
        try {
          output.cancel();
        } catch {}
      }
    }
    function stop() {
      if (!active) return;
      active = null;
      detach();
      publish();
    }
    function fail(message) {
      stop();
      failed(message);
    }
    function readChunk() {
      const session = active;
      const piece = session.parts[session.index];
      if (!piece) {
        session.state = "ended";
        session.cursor = session.text.length;
        publish();
        timer = setTimeout(() => {
          if (active === session) stop();
        }, 2100);
        return;
      }
      const start = Math.max(piece.start, session.cursor);
      const part = session.text.slice(start, piece.end);
      const u = (utterance =
        output === engine ? new Utterance(part) : { text: part });
      if (output === engine) u.voice = session.voice;
      u.lang =
        output === engine
          ? session.voice.lang.replaceAll("_", "-")
          : session.fallbackLang;
      u.rate = rate;
      const current = () => active === session && utterance === u;
      function arrived() {
        if (!current()) return;
        clearTimeout(timer);
        if (session.state === "loading") {
          session.state = "playing";
          publish();
        }
      }
      u.onstart = arrived;
      u.onboundary = (event) => {
        if (!current() || session.state === "paused") return;
        arrived();
        const at = event.charIndex;
        if (
          Number.isInteger(at) &&
          at >= 0 &&
          at < part.length &&
          !/[\uDC00-\uDFFF]/.test(part[at])
        ) {
          session.cursor = Math.max(session.cursor, start + at);
          publish();
        }
      };
      u.onend = () => {
        if (!current()) return;
        clearTimeout(timer);
        utterance = null;
        session.index++;
        session.cursor = piece.end;
        if (session.state === "paused") return;
        publish();
        play();
      };
      u.onerror = (event) => {
        if (!current()) return;
        // The device cannot read this paragraph, so the bundled voice will.
        if (
          output === engine &&
          session.fallbackLang &&
          !["not-allowed", "canceled", "interrupted"].includes(event.error)
        )
          session.bundled = true;
        // An error can arrive late. Nothing is heard until the reader goes on.
        if (session.state === "paused") return detach();
        if (session.bundled && output === engine) {
          detach();
          output = fallback;
          session.state = "loading";
          publish();
          return play();
        }
        fail(
          event.error === "not-allowed"
            ? T("瀏覽器尚未允許播放，請按喇叭再試一次。")
            : T("無法朗讀這一段，請檢查裝置的語音與音訊設定。"),
        );
      };
      timer = setTimeout(() => {
        if (!current() || session.state === "paused") return;
        if (output === engine && session.fallbackLang)
          u.onerror({ error: "synthesis-failed" });
        else fail(T("朗讀沒有啟動，請檢查裝置的語音設定後再試。"));
      }, 12000);
      if (output.paused) output.resume();
      output.speak(u);
    }
    function play() {
      try {
        readChunk();
      } catch {
        fail(T("無法啟動朗讀，請確認裝置的語音設定。"));
      }
    }
    function begin(session, attempt = 0) {
      if (active !== session || session.state === "paused") return;
      if (session.bundled) {
        output = fallback;
        return play();
      }
      let voices = [];
      try {
        if (engine && Utterance) voices = engine.getVoices();
      } catch {}
      session.voice = pickVoice(voices, session.lang);
      output = engine;
      if (!session.voice) {
        if (attempt === 0 && session.fallbackLang) fallback.warm();
        // Some browsers populate their voice list only after the first call.
        if (engine && attempt < 3) {
          timer = setTimeout(() => begin(session, attempt + 1), 150);
          return;
        }
        if (session.fallbackLang) {
          output = fallback;
          return play();
        }
        const label =
          typeof Intl.DisplayNames === "function"
            ? new Intl.DisplayNames([T.locale], { type: "language" }).of(
                session.lang,
              )
            : session.lang;
        return fail(
          T("找不到「{0}」朗讀語音，請在裝置的語音設定中安裝後再試。", label),
        );
      }
      play();
    }
    function toggle() {
      const session = active;
      if (!session) return;
      if (session.state === "ended")
        return start(session.key, session.text, session.translated, session.lang);
      if (session.state === "paused") {
        session.state = utterance ? "playing" : "loading";
        publish();
        if (utterance) {
          try {
            output.resume();
            return;
          } catch {
            detach();
          }
        }
        return begin(session);
      }
      clearTimeout(timer);
      const playing = session.state === "playing";
      session.state = "paused";
      if (playing && utterance) {
        try {
          output.pause();
          if (output === engine && !output.paused) detach();
        } catch {
          detach();
        }
      } else detach();
      publish();
    }
    function start(key, raw, translated = false, targetLanguage) {
      const text = clean(raw);
      if (!text) return failed(T("這一段沒有可朗讀的文字。"));
      if (
        !fallback &&
        (!engine || !Utterance || typeof engine.speak !== "function")
      )
        return failed(T("這個瀏覽器沒有朗讀功能，請用支援語音朗讀的瀏覽器開啟。"));
      const lang = language(text, translated, targetLanguage);
      detach();
      active = {
        key,
        translated,
        text,
        lang,
        fallbackLang: fallback && bundledVoices[lang],
        parts: chunks(text, lang),
        cursor: 0,
        index: 0,
        state: "loading",
      };
      publish();
      begin(active);
    }
    function setRate(next) {
      if (!rates.includes(next) || next === rate) return;
      rate = next;
      if (!active || active.state === "ended") return;
      detach();
      if (active.state !== "paused") {
        active.state = "loading";
        publish();
        begin(active);
      } else publish();
    }
    return {
      start,
      stop,
      toggle,
      setRate,
      get current() {
        return active;
      },
    };
  }
  return { create, clean, chunks, language, pickVoice, rates };
})();

// No speech data leaves the page. Only open an audio device when needed.
// The small speech worker is fetched lazily if an installed voice is missing.
function localAudio() {
  let context,
    worker,
    source,
    job,
    interval,
    id = 0;
  const warm = () => {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      context ??= new Audio();
      if (context.state !== "running") context.resume().catch(() => {});
    } catch {}
  };
  function cancel() {
    id++;
    job = null;
    clearInterval(interval);
    if (source) {
      source.onended = null;
      try {
        source.stop();
        source.disconnect();
      } catch {}
      source = null;
    }
  }
  function failure() {
    const u = job;
    cancel();
    if (worker) {
      worker.terminate();
      worker = null;
    }
    u?.onerror?.({ error: "unavailable" });
  }
  function receive({ data }) {
    if (data.id !== id || !job) return;
    if (data.error || !context) return failure();
    const current = job;
    try {
      const buf = context.createBuffer(1, data.samples.length, data.sampleRate);
      buf.copyToChannel(data.samples, 0);
      source = context.createBufferSource();
      source.buffer = buf;
      source.connect(context.destination);
      source.onended = () => {
        if (current !== job) return;
        clearInterval(interval);
        source.disconnect();
        source = job = null;
        current.onend?.();
      };
      const began = context.currentTime;
      let mark = 0;
      source.start();
      current.onstart?.();
      interval = setInterval(() => {
        if (job !== current || context.state !== "running") return;
        const ms = (context.currentTime - began) * 1000;
        let index;
        while (mark < data.marks.length && data.marks[mark][0] <= ms)
          index = data.marks[mark++][1];
        if (index !== undefined) current.onboundary?.({ charIndex: index });
      }, 70);
    } catch {
      failure();
    }
  }
  function speak(u) {
    cancel();
    job = u;
    try {
      warm();
      if (!context) return failure();
      if (!worker) {
        worker = new Worker("./voice/worker.mjs?v=10", { type: "module" });
        worker.onmessage = receive;
        worker.onerror = failure;
      }
      const { text, lang, rate } = u;
      worker.postMessage({ id, text, lang, rate });
    } catch {
      failure();
    }
  }
  return {
    warm,
    cancel,
    speak,
    pause() {
      context.suspend().catch(failure);
    },
    resume() {
      context.resume().catch(failure);
    },
    get paused() {
      return context?.state === "suspended";
    },
  };
}
