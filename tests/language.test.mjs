import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { load } from "./language.mjs";

const { T: en, englishText } = load("en"),
  { T: zh } = load("zh");
const read = (name) => readFileSync("public/" + name, "utf8");
const html = read("index.html");
const han = /[\u3400-\u9fff]/;
// Files whose Chinese is not text for the reader: what papers look like, and the
// two languages themselves.
const others = [
  "english.js",
  "language.js",
  "outline.js",
  "page-parts.js",
  "evidence.js",
  "sw.js",
];
const scripts = readdirSync("public").filter(
  (name) => name.endsWith(".js") && !others.includes(name),
);
const literal = /\bT\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g;
const used = new Set();
for (const name of scripts)
  for (const [, text] of read(name).matchAll(literal))
    used.add(
      JSON.parse(
        text.startsWith("'")
          ? '"' + text.slice(1, -1).replaceAll('"', '\\"') + '"'
          : text,
      ),
    );
for (const [, text] of html.matchAll(
  /\b(?:title|aria-label|placeholder)="([^"]*)"/g,
))
  if (han.test(text)) used.add(text);
for (const [, text] of html.matchAll(/>([^<]+)</g))
  if (han.test(text)) used.add(text.trim());

test("Every text of the site has an English version, and nothing in the list is left over", () => {
  assert.ok(used.size > 800);
  const known = Object.keys(englishText);
  assert.deepEqual(
    [...used].filter((text) => !known.includes(text)),
    [],
  );
  assert.deepEqual(
    known.filter((text) => !used.has(text)),
    [],
  );
});
test("Both versions take the same values, and an English text cannot break the page", () => {
  const places = (text) =>
    [...new Set([...text.matchAll(/\{(\d)/g)].map((m) => m[1]))].sort().join();
  for (const [text, translated] of Object.entries(englishText)) {
    assert.equal(places(translated), places(text), text);
    assert.doesNotMatch(translated, /["'<>&\u3000-\u303f\uff00-\uffef]/, text);
    assert.doesNotMatch(translated, han, text);
    assert.ok(translated.trim(), text);
  }
});
test("No Chinese is left in the scripts without a translation", () => {
  // The browser's own buttons, words that readers type or papers contain.
  const allowed = {
    "app.js":
      "預設模式 背側注意 磁振 問題 目的 方法 結果 發現 限制 受試 變項 未來 中文",
    "assistant.js":
      "那 這 個 些 點 是 代表 樣 上 述一 剛才 他們 再解釋 為什麼 怎麼說",
    "auto-backup.js": "每次造訪時允許 設定 網站 下載項目 允許",
    "flow.js": "圖 表 關鍵詞 關鍵字",
    "gemini.js": "摘 要",
    "paper-map.js": "萬",
    "related.js":
      "摘 要 摘要 前言 緒論 绪论 目錄 目录 大學 大学 學院 学院 研究所 學系 学系 論文 论文",
  };
  for (const name of scripts) {
    const rest = read(name)
      .replace(literal, "")
      .replace(/^\s*\/\/.*$/gm, "")
      .match(/[\u3400-\u9fff]+/g);
    const fine = (allowed[name] || "").split(" ");
    assert.deepEqual(
      (rest || []).filter((text) => !fine.includes(text)),
      [],
      name,
    );
  }
});
test("Texts take values and count in both languages", () => {
  assert.equal(zh("已匯入 {0} 篇論文", 1), "已匯入 1 篇論文");
  assert.equal(en("已匯入 {0} 篇論文", 1), "Imported 1 paper");
  assert.equal(en("已匯入 {0} 篇論文", 3), "Imported 3 papers");
  assert.equal(en("· 共 {0} 篇", "1,204"), "· 1,204 papers");
  // Values are never read as places for other values.
  assert.equal(
    en("「{0}」有 {1} 篇論文", "{1} $& {0}", 2),
    "“{1} $& {0}” has 2 papers",
  );
  assert.equal(zh("{0}，{1}", "a", "b"), "a，b");
  assert.equal(en("沒有這句話"), "沒有這句話");
  assert.deepEqual([zh.locale, en.locale], ["zh-TW", "en-US"]);
});
test("Only messages of the site itself are shown to the reader", () => {
  const code = "[KEY] ";
  const texts = [
    "連線已失效，請重新連接 Gemini。",
    "「{0}」的 PDF 檔案讀不到或不完整。",
  ];
  for (const T of [zh, en])
    for (const text of texts) {
      assert.ok(T.known(T(text, "我的論文")));
      assert.ok(T.known(code + T(text, "Paper")));
    }
  for (const text of [
    "Failed to fetch",
    "Unexpected token < in JSON",
    "",
    null,
  ])
    assert.ok(!zh.known(text) && !en.known(text));
  // A message that was stored in the other language is not shown either.
  assert.ok(!en.known(zh(texts[0])));
  assert.ok(!zh.known(en(texts[0])));
});
test("The page says which language it is in, and waits for the English texts", () => {
  const english = load("en"),
    chinese = load("zh"),
    first = load(null);
  assert.equal(english.page.documentElement.lang, "en");
  assert.ok(english.classes.has("translating"));
  for (const { page, classes, english } of [chinese, first]) {
    assert.equal(page.documentElement.lang, "zh-Hant");
    assert.equal(classes.size, 0);
    assert.equal(english, false);
  }
  // The privacy policy and the terms open in the same language.
  for (const name of ["privacy.html", "terms.html"]) {
    assert.equal(chinese.T.place(name), name);
    assert.equal(english.T.place(name), name + "#english");
    assert.match(read(name), /<article id="english" lang="en">/);
  }
  // The texts have to be there before the page and before every other script.
  const order = [
    "english.js",
    "language.js",
    "<body",
    "T.page()",
    "icons.js",
    "app.js",
  ];
  const at = order.map((name) => html.indexOf(name));
  assert.ok(at.every((n, k) => n > 0 && (!k || n > at[k - 1])));
});
