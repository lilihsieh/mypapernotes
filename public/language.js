// The site is in Chinese or in English. The texts in the scripts are Chinese, and
// english.js has the English for each of them.
const english = (() => {
  try {
    return (
      typeof englishText === "object" &&
      localStorage.getItem("margin.language") === "en"
    );
  } catch {
    return false;
  }
})();
// {0} stands for the first value, and {0:paper|papers} for a number with its word.
const T = (text, ...values) =>
  ((english && englishText[text]) || text).replace(
    /\{(\d)(?::([^|}]*)\|([^}]*))?\}/g,
    (_, n, one, many) =>
      many
        ? values[n] + " " + (String(values[n]) === "1" ? one : many)
        : values[n],
  );
T.locale = english ? "en-US" : "zh-TW";
// The privacy policy and the terms have both languages on one page.
T.place = (page) => page + (english ? "#english" : "");
// Browsers and stored papers have messages of their own, in any language. Only a
// text from here, in the language of the page, is fit to be shown.
T.known = (message) => {
  const text = String(message || "").replace(/^\[\w+\] /, "");
  if (!english) return /[\u3400-\u9fff]/.test(text);
  return Object.values(englishText).some((known) => {
    const start = known.split("{")[0];
    return start.length > 7 && text.startsWith(start);
  });
};
// The page itself is also written in Chinese.
T.page = () => {
  if (english) {
    document.title = T(document.title);
    for (const el of document.body.querySelectorAll("*")) {
      for (const name of ["title", "aria-label", "placeholder"])
        if (el.hasAttribute(name))
          el.setAttribute(name, T(el.getAttribute(name)));
      for (const node of el.childNodes) {
        const known = node.nodeType === 3 && englishText[node.data.trim()];
        if (known) node.data = known;
      }
    }
    // This one button speaks the other language.
    const other = document.querySelector("#otherLanguage");
    other.lang = "zh-Hant";
    other.title = "切換成中文";
    other.textContent = "中文";
    for (const link of document.querySelectorAll(".shelf-footer a"))
      link.setAttribute("href", T.place(link.getAttribute("href")));
  }
  document.documentElement.classList.remove("translating");
};
// Every text is made when the page loads, so another language needs a new page.
T.use = (language) => {
  savePreference("margin.language", language);
  if (!Shelf.isHome() && doc?.id)
    try {
      sessionStorage.setItem("margin.reopen", doc.id);
    } catch {}
  location.reload();
};
document.documentElement.lang = english ? "en" : "zh-Hant";
// Hides the Chinese page until its English texts are in place.
if (english) document.documentElement.classList.add("translating");
