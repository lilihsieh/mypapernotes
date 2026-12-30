// A single long paragraph or manually selected passage may need multiple requests. Save only finished segments.
// Jobs run serially and a manual resume starts at the first unconfirmed segment.
const Translation = (() => {
  const languages = {
    "zh-TW": T("繁體中文（台灣）"),
    "zh-CN": T("簡體中文"),
    en: T("英文"),
    ja: T("日文"),
    ko: T("韓文"),
    fr: T("法文"),
    de: T("德文"),
    es: T("西班牙文"),
    it: T("義大利文"),
    pt: T("葡萄牙文"),
    ru: T("俄文"),
    ar: T("阿拉伯文"),
    hi: T("印地文"),
    th: T("泰文"),
    vi: T("越南文"),
    id: T("印尼文"),
  };
  const defaultLanguage = "zh-TW";
  const language = (code) =>
    typeof code === "string" && Object.hasOwn(languages, code)
      ? code
      : defaultLanguage;
  const maxChars = 2200;
  function split(text, max = maxChars) {
    let rest = text.trim();
    const chunks = [];
    while (rest.length > max) {
      const sample = rest.slice(0, max);
      // Prefer a paragraph break. Fall back to a sentence, space or codepoint.
      let cut = sample.lastIndexOf("\n");
      if (cut < max * 0.55) {
        cut = 0;
        for (const m of sample.matchAll(/[。！？]|[.!?]["'”’)]?(?=\s)/gu))
          cut = m.index + m[0].length;
      }
      if (cut < max * 0.48) cut = sample.lastIndexOf(" ");
      if (cut < max * 0.4) cut = max;
      if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut--;
      chunks.push(rest.slice(0, cut).trimEnd());
      rest = rest.slice(cut).trimStart();
    }
    if (rest) chunks.push(rest);
    return chunks;
  }
  const separator = (code) => (/^(zh-|ja$|th$)/.test(code) ? "" : " ");
  function prepare(
    source,
    prior,
    paragraph = false,
    targetLanguage = defaultLanguage,
  ) {
    if (
      prior &&
      (paragraph
        ? ReadingFlow.alike(prior.source, source)
        : prior.source === source) &&
      (prior.targetLanguage ?? defaultLanguage) === targetLanguage
    )
      return prior;
    // Break up oversized PDF paragraphs at sentence boundaries, but render
    // the validated pieces as one paragraph.
    return {
      source,
      targetLanguage,
      paragraph,
      chunks: split(source, paragraph ? 1500 : maxChars),
      outputs: [],
    };
  }
  async function run(draft, signal, { translate, checkpoint, report, wait }) {
    const { chunks, outputs, targetLanguage = defaultLanguage } = draft;
    let recovered = false;
    while (outputs.length < chunks.length) {
      signal.throwIfAborted();
      const index = outputs.length,
        part = chunks[index];
      const tick = (phase, count = 0) => {
        if (!signal.aborted)
          report({ phase, done: index, total: chunks.length, count });
      };
      tick("waiting");
      let result;
      try {
        result = await translate(
          part,
          signal,
          (n) => tick("receiving", n),
          targetLanguage,
        );
        signal.throwIfAborted();
        // A model sometimes echoes prose verbatim with a STOP marker. Don't
        // reject legitimate unchanged terms, citations, formulae or Chinese.
        if (
          targetLanguage !== "en" &&
          typeof result === "string" &&
          !/\p{Script=Han}/u.test(result) &&
          result.trim().replace(/\s+/g, " ") === part.replace(/\s+/g, " ") &&
          part.split(/\s+/).length >= 8 &&
          /\b(?:we|they|was|were|is|are|did|found|reported|showed|suggests?)\b/i.test(
            part,
          )
        )
          throw Object.assign(Error(T("Gemini 只回傳英文原文，請重試翻譯。")), {
            code: "RESPONSE",
          });
        if (typeof result !== "string" || !result.trim())
          throw Object.assign(Error(T("沒有收到完整譯文。")), {
            code: "RESPONSE",
          });
      } catch (error) {
        signal.throwIfAborted();
        // Retry at most once until a segment succeeds. A quota, permission or
        // safety response must never trigger another automatic request.
        const smaller =
          ["TIMEOUT", "TRUNCATED"].includes(error.code) && part.length > 520;
        const transient = [
          "TIMEOUT",
          "BUSY",
          "GOOGLE_SERVER",
          "NETWORK",
          "BROWSER",
          "RESPONSE",
        ].includes(error.code);
        if (recovered || !(smaller || transient)) throw error;
        recovered = true;
        if (smaller) {
          chunks.splice(
            index,
            1,
            ...split(part, Math.ceil(part.length * 0.56)),
          );
          checkpoint();
        }
        tick(smaller ? "smaller" : "retrying");
        await wait(signal);
        continue;
      }
      recovered = false;
      outputs.push(result.trim());
      checkpoint();
    }
    return outputs.join(draft.paragraph ? separator(targetLanguage) : "\n\n");
  }
  return { languages, defaultLanguage, language, separator, prepare, run };
})();

let translationLanguage = Translation.defaultLanguage;
