import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (name) => readFileSync("public/" + name + ".js", "utf8");
function reader(translate) {
  const app = src("app");
  const doc = {
    id: 8,
    parts: [
      ["Page 1", "First sentence.\n\nThey read", ""],
      ["Page 2", "on the bus.\n\nThey read at home.\n\nFourth.", ""],
    ],
    marks: [],
    notes: [],
  };
  return Function(
    "doc",
    "Gemini",
    "setTimeout",
    ["translation", "annotations", "outline", "flow", "assistant"]
      .map(src)
      .join("\n") +
      "\n" +
      app.slice(app.indexOf("let flow ="), app.indexOf("function bookmark()")) +
      '\nfunction readPreference(){} const header={insertAdjacentHTML(_,s){this.innerHTML+=s}};const $=name=>name==="#enableAI"?header:null,tab=1,I=()=>"",B=(i,t,a,c,title)=>"<button>"+(t||title)+"</button>",E=x=>x,toast=()=>{},save=()=>{},d={open:false},document={querySelectorAll:()=>[]};let mode=1,byPage=false,raw=false;flow=ReadingFlow.build(doc);return {doc,A:Annotations,blocks:[...flow.blocks.values()],queue:translationQueue,job:()=>aiJob,clear:clearTranslationQueue,show:toggleParagraph,redo:redoParagraph,resume:resumeTranslation,cancel:cancelQueued,html:pages=>{byPage=pages;return renderFlow()},header,meter:workMeter};',
  )(
    doc,
    { active: () => true, translate, retryDelay: async () => {} },
    () => {},
  );
}
const next = () => new Promise((resolve) => setImmediate(resolve));
test("Every visible paragraph has a control. Either half of a page-spanning paragraph can show its one translation", async () => {
  const sent = [];
  const r = reader(async (text) => {
    sent.push(text);
    return "他們在公車上看書。";
  });
  assert.equal(r.blocks.length, 4);
  assert.equal(r.html(false).match(/aria-label="翻譯此段"/g).length, 4);
  assert.equal(r.html(true).match(/aria-label="翻譯此段"/g).length, 5);
  assert.equal(r.html(false).match(/aria-label="朗讀原文"/g).length, 4);
  assert.equal(r.html(true).match(/aria-label="朗讀原文"/g).length, 5);
  const key = r.blocks[1].key;
  await r.show(key, 0);
  let html = r.html(true);
  assert.ok(html.includes('data-speak="' + key + '" data-layer="2"'));
  assert.equal(html.match(/aria-label="朗讀譯文"/g).length, 1);
  assert.equal(
    html.split('data-speak="' + key + '" data-layer="1"').length - 1,
    2,
  );
  assert.equal(html.match(/他們在公車上看書。/g).length, 1);
  assert.ok(html.indexOf("他們在公車上看書。") < html.indexOf("Page 2"));
  await r.show(key, 1);
  html = r.html(true);
  assert.ok(html.indexOf("他們在公車上看書。") > html.indexOf("Page 2"));
  assert.equal(r.html(false).match(/他們在公車上看書。/g).length, 1);
  for (const b of r.blocks.filter((b) => b.key !== key)) await r.show(b.key);
  assert.deepEqual(sent, [
    "They read on the bus.",
    "First sentence.",
    "They read at home.",
    "Fourth.",
  ]);
});
test("A queued click is never dropped or sent twice. Cancel skips just its target and meters remain monotone", async () => {
  const sent = [],
    jobs = [];
  const r = reader(
    (text, signal, progress) =>
      new Promise((resolve) => {
        sent.push(text);
        jobs.push({ resolve, progress });
      }),
  );
  const [a, b, c, d] = r.blocks.map((x) => x.key);
  const task = r.show(a);
  const observed = [r.job().value];
  jobs[0].progress(6);
  observed.push(r.job().value);
  jobs[0].progress(1);
  observed.push(r.job().value);
  assert.equal(observed[1], observed[2]);
  assert.ok(observed[0] > 0 && observed[1] > observed[0] && observed[1] < 1);
  r.show(b);
  r.show(b);
  r.show(c);
  r.show(d);
  assert.equal(r.queue.size, 3);
  assert.match(r.html(false), /等待翻譯.*0%/s);
  assert.match(r.html(true), /查看翻譯進度/);
  r.cancel(c);
  assert.equal(r.queue.size, 2);
  assert.deepEqual(sent, ["First sentence."]);
  jobs[0].resolve("第一句。");
  await task;
  await next();
  assert.equal(r.job().translationKey, b);
  jobs[1].resolve("他們在公車上看書。");
  await next();
  jobs[2].resolve("第四句。");
  await next();
  assert.equal(r.job(), null);
  assert.equal(r.queue.size, 0);
  assert.deepEqual(sent, [
    "First sentence.",
    "They read on the bus.",
    "Fourth.",
  ]);
  assert.match(r.header.innerHTML, /100%/);
  assert.equal(Object.keys(r.doc.paragraphTranslations).length, 3);
});
test("A quota response suspends outstanding paragraphs without attempting them, and manual resume works", async () => {
  let calls = 0;
  const r = reader(async () => {
    if (!calls++) throw Object.assign(Error("額度不足"), { code: "QUOTA" });
    return "第二段。";
  });
  const [a, b] = r.blocks.map((x) => x.key);
  const task = r.show(a);
  r.show(b);
  await task;
  await next();
  assert.equal(calls, 1);
  assert.equal(r.queue.size, 0);
  assert.equal(r.doc.translationDrafts[b].issue, "額度不足");
  assert.doesNotMatch(r.html(false), /aria-valuenow="100"/);
  await r.resume(b);
  assert.equal(r.doc.paragraphTranslations[b].text, "第二段。");
  assert.equal(calls, 2);
});
test("A failed retranslation leaves the existing text intact. Successful rewording keeps marked older text separately", async () => {
  let n = 0;
  const r = reader(async () => {
    if (!n++) throw Object.assign(Error("無回應"), { code: "BLOCKED" });
    return "這是第一句話。";
  });
  const key = r.blocks[0].key;
  r.doc.paragraphTranslations = {
    [key]: { source: r.blocks[0].source, i: 0, text: "第一個句子。" },
  };
  const range = { i: 0, layer: 2, block: key, s: 3, e: 5, t: "句子" };
  r.A.toggleFormat(r.doc, [range], "bold");
  r.A.toggleFormat(r.doc, [range], "underline");
  r.A.apply(r.doc, [range], "mint");
  r.doc.notes = [
    { i: 0, t: "筆記", quote: range.t, ranges: [structuredClone(range)] },
  ];
  await r.show(key);
  await r.redo(key);
  assert.ok(r.A.valid(r.doc, range));
  assert.match(r.html(false), /重試翻譯/);
  await r.resume(key);
  assert.equal(r.doc.paragraphTranslations[key].text, "這是第一句話。");
  assert.equal(r.doc.paragraphTranslations[range.block].owner, key);
  assert.ok(r.A.valid(r.doc, range));
  assert.ok(r.A.valid(r.doc, r.doc.notes[0].ranges[0]));
  assert.match(r.html(false), /ink mint ink-bold ink-underline has-note/);
  assert.match(r.html(false), /保有標記的先前譯文/);
});
test("Shared processing bar presents both endpoints and identifies estimates with accessible values", () => {
  const { meter } = reader(async () => "");
  for (const n of [0, 0.15, 0.5, 0.99999, 1]) {
    const v = n === 1 ? 100 : Math.min(99, Math.round(100 * n));
    const html = meter("處理中", n, { estimated: true });
    assert.ok(html.includes('aria-valuenow="' + v + '"'));
    assert.ok(html.includes("width:" + v + "%"));
    assert.ok(html.includes(">" + (v > 0 && v < 100 ? "約 " : "") + v + "%<"));
    assert.doesNotMatch(html, /indeterminate/);
  }
});
