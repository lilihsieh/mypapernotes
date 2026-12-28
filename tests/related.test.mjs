import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
// A small world of papers, and a stand-in that answers questions about it the
// way OpenAlex does.
const world = [
  {
    id: "W1",
    doi: "10.1234/start",
    title: "Reading Papers With Notes",
    year: 2015,
    refs: ["W10", "W11", "W12"],
    cites: 40,
  },
  {
    id: "W2",
    doi: "10.1234/second",
    title: "Highlighting While Reading",
    year: 2016,
    refs: ["W10", "W11", "W13"],
    cites: 9,
  },
  {
    id: "W10",
    doi: "10.1234/margins",
    title: "Notes in the Margins of Books",
    year: 1997,
    refs: [],
    cites: 300,
  },
  {
    id: "W11",
    doi: "10.1234/recall",
    title: "Recall After Active Reading",
    year: 2004,
    refs: ["W10"],
    cites: 25,
  },
  {
    id: "W12",
    doi: "10.1234/famous",
    title: "A Famous Statistics Method",
    year: 1980,
    refs: [],
    cites: 90000,
  },
  {
    id: "W13",
    doi: "10.1234/screens",
    title: "Paper Against Screens",
    year: 2009,
    refs: [],
    cites: 60,
  },
  {
    id: "W20",
    doi: "10.1234/later",
    title: "Digital Notes for Students",
    year: 2019,
    refs: ["W1", "W10", "W12", "W21"],
    cites: 12,
  },
  {
    id: "W21",
    doi: "10.1234/twin",
    title: "Companion Study of Note Taking",
    year: 2016,
    refs: ["W10", "W11"],
    cites: 14,
  },
  {
    id: "W22",
    doi: "10.1234/newer",
    title: "Note Taking on Tablets",
    year: 2021,
    refs: ["W1", "W21", "W12"],
    cites: 3,
  },
  {
    id: "W23",
    doi: "10.48550/arxiv.2101.00001",
    title: "Companion Study of Note-Taking",
    year: 2015,
    refs: ["W10", "W11"],
    cites: 2,
  },
];
const record = (w) => ({
  id: "https://openalex.org/" + w.id,
  doi: "https://doi.org/" + w.doi,
  title: w.title,
  publication_year: w.year,
  publication_date: w.year + "-07-01",
  cited_by_count: w.cites,
  authorships: (w.authors || ["Ada Reader"]).map((name) => ({
    author: { display_name: name },
  })),
  referenced_works: w.refs.map((id) => "https://openalex.org/" + id),
  primary_location: { landing_page_url: "https://doi.org/" + w.doi },
  open_access: { oa_url: w.free || null },
  ...w.more,
});
const reply = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
function openAlex(url) {
  const single = decodeURIComponent(url.pathname).match(/^\/works\/(.+)$/)?.[1];
  if (single) {
    const w = world.find((w) => "doi:" + w.doi === single || w.id === single);
    return w ? reply(record(w)) : reply({}, 404);
  }
  const title = url.searchParams
    .get("filter")
    ?.match(/^title\.search:(.+)/)?.[1];
  if (title) {
    const hits = world.filter((w) => {
      const words = w.title.toLowerCase().split(/\W+/);
      return title.split(" ").every((word) => words.includes(word));
    });
    return reply({ meta: { count: hits.length }, results: hits.map(record) });
  }
  const [kind, ids] = (url.searchParams.get("filter") || "").split(/[:,]/),
    named = (ids || "").split("|"),
    found = world.filter((w) =>
      kind === "cites"
        ? w.refs.some((id) => named.includes(id))
        : kind === "cited_by"
          ? world.some((s) => named.includes(s.id) && s.refs.includes(w.id))
          : named.includes(w.id),
    );
  if (url.searchParams.get("group_by")) {
    const count = {};
    for (const w of found)
      for (const id of w.refs) count[id] = (count[id] || 0) + 1;
    return reply({
      meta: { count: found.length },
      group_by: Object.entries(count).map(([id, n]) => ({
        key: "https://openalex.org/" + id,
        count: n,
      })),
    });
  }
  const [by, way] = (url.searchParams.get("sort") || "").split(":"),
    value = (w) => (by === "publication_date" ? w.year : w.cites),
    size = Number(url.searchParams.get("per-page") || 25),
    page = Number(url.searchParams.get("page") || 1);
  if (by)
    found.sort((a, b) => (value(a) - value(b)) * (way === "desc" ? -1 : 1));
  return reply({
    meta: { count: found.length },
    results: found.slice((page - 1) * size, page * size).map(record),
  });
}
function start(answers = {}) {
  const asked = [];
  const fetch = async (address, options = {}) => {
    const url = new URL(address);
    asked.push({ url, options });
    const answer = answers[url.hostname];
    if (answer) return answer(url, options);
    if (url.hostname === "api.openalex.org") return openAlex(url);
    return reply({}, 404);
  };
  const Related = Function(
    "fetch",
    readFileSync("public/related.js", "utf8") + "\nreturn Related",
  )(fetch);
  Object.assign(Related.pace, { heavy: 0, again: 1 });
  return { Related, asked };
}
const usedUp = () => reply({}, 429, { "retry-after": "40000" });
const paper = (first, more = {}) => ({
  title: "scan0042",
  author: "",
  cite: "",
  parts: [
    ["Page 1", first, ""],
    ["Page 2", more.second || "", ""],
  ],
  ...more,
});
const found =
  (...rows) =>
  () =>
    reply({
      message: {
        items: rows.map(([title, DOI, name = "Ada Reader", subtitle]) => ({
          title: [title],
          subtitle: subtitle ? [subtitle] : [],
          author: name
            ? [{ given: name.split(" ")[0], family: name.split(" ")[1] }]
            : undefined,
          DOI,
          "is-referenced-by-count": 1,
        })),
      },
    });

test("A paper without a DOI is recognised by the title that is printed on it", async () => {
  const { Related, asked } = start({
    "api.crossref.org": found(
      ["Reading Papers", "10.1234/shorter"],
      ["Something Else About Reading Papers", "10.1234/other"],
      ["Reading Papers With Notes", "10.1234/start"],
    ),
  });
  const secret = "PRIVATE-THOUGHT";
  const work = await Related.identify(
    paper(
      "Reading Papers With Notes Ada Reader ada@school.example Abstract We asked people to read. " +
        secret.repeat(200),
      { notes: [{ t: secret }] },
    ),
    async () => ["Reading Papers With Notes in Print"],
  );
  assert.equal(work.id, "W1");
  assert.ok(asked.some(({ url }) => url.hostname === "api.crossref.org"));
  for (const { url, options } of asked) {
    const sent = decodeURIComponent(url.href) + (options.body || "");
    assert.ok(!sent.includes(secret), "text after the title stays here");
    assert.ok(!sent.includes("ada@"), "no email addresses");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
  }
});
test("An everyday phrase is only taken for the title when an author follows it", async () => {
  const known = async (row, text, more) => {
    const { Related } = start({ "api.crossref.org": found(row) });
    // The large letters only decide what is asked, not which answer is right.
    const large = async () => ["Some Large Letters"];
    return (await Related.identify(paper(text, more), large))?.id || "";
  };
  const row = ["Deep Reading", "10.1234/start"];
  assert.equal(
    await known(row, "Deep Reading Ada Reader1,2, Ben Writer"),
    "W1",
  );
  assert.equal(
    await known(row, "DEEP READING * 1 By A. Reader Abstract"),
    "W1",
  );
  assert.equal(
    await known(row, "Vol. 3 Deep Reading Reader A, Writer B"),
    "W1",
  );
  // Another paper about the same subject, and one by the same author.
  for (const text of [
    "A Survey of Deep Reading for Schools Ben Writer Abstract Deep reading (Reader et al., 2015) helps",
    "Deep Reading for Schools Ada Reader Abstract",
    "Sleep Reading Ada Reader Abstract",
  ])
    assert.equal(await known(row, text), "", text);
  assert.equal(
    await known(row, "Tea in Schools Ben Writer", {
      title: "Deep Reading",
      second: "Deep reading (Reader, 2015) helps",
    }),
    "",
  );
  // A longer title only needs an author nearby, a very long one none at all.
  const long = "Reading Papers With Notes in Schools";
  const twice = [long, "10.1234/start", "Ada Reader"];
  assert.equal(
    await known(twice, long + " A Study From Two Towns Ada Reader"),
    "W1",
  );
  assert.equal(
    await known(twice, "On " + long + " Ben Writer (Reader 2015)"),
    "",
  );
  assert.equal(
    await known(
      [long, "10.1234/start", "", "Two Studies"],
      long + ": Two studies",
    ),
    "W1",
  );
  // Chinese titles are short, and their authors have no first and last name.
  const chinese = start({
    "api.crossref.org": () =>
      reply({
        message: {
          items: [
            {
              DOI: "10.1234/start",
              title: ["數位閱讀與筆記"],
              author: [{ name: "王小明" }],
            },
          ],
        },
      }),
  });
  assert.equal(
    (
      await chinese.Related.identify(
        paper("數位閱讀與筆記 王小明 1 摘要 本研究"),
        async () => ["數位閱讀與筆記"],
      )
    )?.id,
    "W1",
  );
  assert.equal(
    await chinese.Related.identify(
      paper("數位閱讀與筆記之比較 李大華 摘要"),
      async () => ["數位閱讀與筆記之比較"],
    ),
    null,
  );
});
// A piece of text the way PDF.js finds it on a page.
const put = (str, size, y, more = {}) => ({
  str,
  height: size,
  transform: [size, 0, 0, size, 72, y],
  ...more,
});
const end = { hasEOL: true };
// Lines of ten point text, from this height downwards.
const body = (text, y, size = 10) =>
  text
    .match(/.{1,60}(?:\s|$)/g)
    .map((line, i) => put(line.trim(), size, y - i * 12, end));
const prose =
  "People read papers with a pen in their hand and write notes into the " +
  "margins of the page. We asked students from two towns what they remember " +
  "a week later, and compared them with those who only read the text.";
test("The largest letters on page one are the title, wherever they stand", () => {
  const { Related } = start();
  const page = [
    // The preprint stamp runs up the side in large letters.
    {
      ...put("arXiv:2401.01234v1 [cs.HC] 2 Jan 2024", 20, 300, end),
      transform: [0, 20, -20, 0, 30, 300],
    },
    put("4171", 10, 40),
    // Small capitals: every word starts with a larger letter.
    put("R", 17, 700),
    put("EADING", 13.7, 700),
    put(" ", 13.7, 700),
    put("P", 17, 700),
    put("APERS", 13.7, 700, end),
    put("W", 17, 682),
    put("ITH", 13.7, 682),
    put(" ", 13.7, 682),
    put("N", 17, 682),
    put("OTES", 13.7, 682),
    put("1", 13.7, 682, end),
    put("Ada Reader and Ben Writer", 11, 650, end),
    // The first letter of the text is huge.
    put("P", 40, 600),
    put("eople read papers with a pen in their hand", 10, 612, end),
    put("and write notes into the margins of the page.", 10, 600, end),
  ];
  assert.deepEqual(Related.headlines(page), ["READING PAPERS WITH NOTES"]);
  assert.deepEqual(
    Related.headlines([
      put("Journal of Something Large", 20, 760, end),
      put("Notes in the Margins 559", 16, 700, end),
      ...body(prose, 600),
      put("12", 20, 30, end),
    ]),
    ["Journal of Something Large", "Notes in the Margins"],
  );
  assert.deepEqual(Related.headlines([]), []);
});
test("Text of the paper is never taken for its title, however large it is printed", () => {
  const { Related } = start(),
    heads = (...lines) => Related.headlines(lines.flat());
  // Everything has one size: a scan with its text, or a plain draft.
  assert.deepEqual(
    heads(put("My Report", 12, 740, end), body(prose, 700, 12)),
    [],
  );
  assert.deepEqual(heads(put("My Report About Tea", 12, 740, end)), []);
  // The text is larger than the title, or a paragraph is larger than the rest.
  assert.deepEqual(
    heads(put("My Report About Tea", 14, 740, end), body(prose, 700, 18)),
    [],
  );
  assert.deepEqual(heads(body(prose, 700, 14), body(prose, 500)), []);
  const lead =
    "This draft shows for the first time how students in two small towns " +
    "take notes while they read long papers on a screen at home.";
  assert.deepEqual(heads(body(lead, 700, 14), body(prose, 500)), []);
  // One line in the middle of a sentence came out larger in a scan.
  assert.deepEqual(
    heads(body(prose, 700), put("their hand and write notes", 14, 500, end)),
    [],
  );
  // Names are a little larger than the text. A title is clearly larger.
  assert.deepEqual(
    heads(
      put("Reading Papers With Notes", 13, 740, end),
      put("Ada Reader and Ben Writer", 12, 710, end),
      body(prose, 600),
    ),
    ["Reading Papers With Notes"],
  );
  // Whatever stands below the abstract belongs to the text.
  for (const [heading, size] of [
    ["Abstract", 14],
    ["A B S T R A C T", 14],
    ["摘 要", 14],
    ["Abstract—We read", 10],
  ])
    assert.deepEqual(
      heads(
        put("Reading Papers With Notes", 18, 740, end),
        put(heading, size, 700, end),
        body(prose, 680),
        put("Secret Results in Large Letters", 16, 500, end),
      ),
      ["Reading Papers With Notes"],
      heading,
    );
  assert.deepEqual(
    heads(
      put("Abstract Interpretation of Programs", 18, 740, end),
      body(prose, 600),
    ),
    ["Abstract Interpretation of Programs"],
  );
  // A school, a chapter and an address are no titles.
  for (const text of [
    "國立臺灣大學電機資訊學院",
    "碩士論文 教育研究所",
    "Department of Reading and Writing",
    "National Taiwan University",
    "1. Introduction",
    "ada@school.example Ada Reader",
  ])
    assert.deepEqual(
      heads(put(text, 20, 740, end), body(prose, 600)),
      [],
      text,
    );
  assert.deepEqual(
    heads(
      put("國立臺灣大學教育研究所", 20, 760, end),
      put("大學生使用數位筆記之研究", 18, 700, end),
      body(prose, 500),
    ),
    ["大學生使用數位筆記之研究"],
  );
  assert.deepEqual(
    heads(
      put("Do Notes Help? A Study of Students in Two Towns", 18, 700, end),
      body(prose, 500),
    ),
    ["Do Notes Help? A Study of Students in Two Towns"],
  );
});
test("The printed title is asked for first, and only the title is sent", async () => {
  const { Related, asked } = start({ "api.crossref.org": found() });
  const text = "Vol. 3 Reading Papers With Notes Ada Reader Abstract PRIVATE";
  const work = await Related.identify(paper(text), async () => [
    "Journal of Large Letters",
    "Reading Papers With Notes",
  ]);
  assert.equal(work.id, "W1");
  assert.deepEqual(
    asked.map(({ url }) => url.searchParams.get("filter")),
    [
      "title.search:journal of large letters",
      "title.search:reading papers with notes",
    ],
  );
  // The largest letters may prove a title whose author is spelled differently,
  // but an everyday phrase stays unknown, and a printed author decides first.
  const same = (title, first) =>
    start({
      "api.crossref.org": found(),
      "api.openalex.org": () =>
        reply({
          results: [
            record({ ...world[0], title, cites: 900, authors: ["Xiao Ming"] }),
            ...(first
              ? [record({ ...world[1], title, authors: [first] })]
              : []),
          ],
        }),
    }).Related.identify(
      paper(title + " 王小明 Ben Writer Abstract"),
      async () => [title],
    );
  assert.equal((await same("Reading Papers With Notes in Class")).id, "W1");
  assert.equal(
    (await same("Reading Papers With Notes in Class", "Ben Writer")).id,
    "W2",
  );
  assert.equal(await same("Deep Reading"), null);
  // Neither a missing PDF nor a busy database stops the other way.
  const other = start({
    "api.openalex.org": (url) =>
      /title\.search/.test(url.href) ? usedUp() : openAlex(url),
    "api.crossref.org": found(["Reading Papers With Notes", "10.1234/start"]),
  });
  assert.equal(
    (await other.Related.identify(paper(text), async () => ["Reading Papers"]))
      .id,
    "W1",
  );
  const noFile = async () => {
    throw new Error("no file");
  };
  const named = { title: "Reading Papers With Notes" };
  assert.equal(
    (await other.Related.identify(paper(text, named), noFile)).id,
    "W1",
  );
  assert.equal(await other.Related.identify(paper(text), noFile), null);
});
test("One slow answer does not matter when the other one knows the paper", async () => {
  // Safari reports a request that took too long as "aborted".
  const silent = (url, { signal }) =>
    new Promise((resolve, reject) =>
      signal.addEventListener("abort", () =>
        reject(new DOMException("Fetch is aborted", "AbortError")),
      ),
    );
  const text =
      "Reading Papers With Notes Ada Reader Ben Writer Eve Other " +
      "University of Notes, Department of Margins, Town. ".repeat(4),
    large = async () => ["Journal of Large Letters", "Papers and Notes"];
  let turn = 0;
  const { Related } = start({
    "api.crossref.org": (...question) =>
      turn++
        ? found(["Reading Papers With Notes", "10.1234/start"])()
        : silent(...question),
  });
  assert.equal((await Related.identify(paper(text), large)).id, "W1");
  const slow = start({ "api.crossref.org": silent }).Related;
  slow.pace.timeout = 20;
  // Such a timer alone does not keep the test running.
  const awake = setTimeout(() => {}, 5000);
  await assert.rejects(slow.identify(paper(text), large), { code: "down" });
  clearTimeout(awake);
});
test("With several known papers on the page, the one at the top is meant", async () => {
  const { Related } = start(),
    text =
      "Reading Papers With Notes Ada Reader doi.org/10.1234/start " +
      "References: Notes in the Margins of Books. doi.org/10.1234/margins";
  assert.equal((await Related.identify(paper(text))).id, "W1");
});
test("Without a DOI or a clear title nothing leaves the device, and the reader is asked", async () => {
  const { Related, asked } = start({ "api.crossref.org": found() });
  const secret = "PRIVATE finding about tea in schools. ".repeat(40);
  for (const [text, guess] of [
    // A short title, no heading above the text, only the text, and a scan.
    ["My Report Abstract " + secret, "My Report"],
    ["My Report 摘 要 " + secret, "My Report"],
    ["Abstract " + secret, "scan0042"],
    ["", "scan0042"],
  ]) {
    assert.equal(await Related.identify(paper(text)), null);
    assert.equal(Related.clues(paper(text)).guess, guess);
  }
  assert.equal(await Related.identify(paper(secret)), null);
  // Not even when a program took the first paragraph for the title.
  const draft = { title: secret.slice(0, 180).trim() };
  assert.equal(await Related.identify(paper(secret, draft)), null);
  assert.equal(
    await Related.identify(paper(secret), async () => [secret, draft.title]),
    null,
  );
  assert.deepEqual(asked, []);
  // The name in the file can belong to the computer, not to the paper.
  for (const [author, sent] of [
    ["Lili at Home", "Reading of Tea Leaves"],
    ["Ada Reader, Ben Writer", "Reading of Tea Leaves Ada Reader"],
  ]) {
    asked.length = 0;
    await Related.identify(
      paper("Reading of Tea Leaves Ada Reader Abstract " + secret, {
        title: "Reading of Tea Leaves",
        author,
      }),
    );
    assert.deepEqual(
      asked.map(
        ({ url }) =>
          url.searchParams.get("query.bibliographic") ??
          url.searchParams.get("filter"),
      ),
      ["title.search:reading of tea leaves", sent],
    );
  }
});
test("A printed DOI is enough, even when a line break splits it, but not the DOI of a cited paper", async () => {
  const { Related, asked } = start();
  const own = await Related.identify(
    paper("Reading Papers With Notes. https://doi.org/10.1234/start"),
  );
  assert.equal(own.id, "W1");
  assert.ok(asked.every(({ url }) => url.hostname === "api.openalex.org"));
  world.push({ ...world[0], id: "W99", doi: "10.1145/3313831.3376234" });
  try {
    const split = await Related.identify(
      paper("Reading Papers With Notes doi.org/10.1145/3313831. 3376234 CHI"),
    );
    assert.equal(split.id, "W99");
    asked.length = 0;
    const cited = await Related.identify(
      paper(
        "A Different Study Of Tea. See https://doi.org/10.1145/3313831.3376234",
      ),
    );
    assert.equal(cited, null);
  } finally {
    world.pop();
  }
});
test("Similar papers are those cited together or with the same references, without copies or the start itself", async () => {
  const { Related } = start(),
    seed = await Related.one("doi:10.1234/start"),
    steps = [];
  const { works } = await Related.similar([seed], (text, part) =>
    steps.push(part),
  );
  const ids = works.map((w) => w.id);
  assert.equal(
    ids[0],
    "W21",
    "both later papers cite it together with the start",
  );
  assert.ok(!ids.includes("W1"));
  assert.ok(!ids.includes("W23"), "the preprint of the same study is left out");
  assert.ok(
    ids.indexOf("W21") < ids.indexOf("W12"),
    "a famous method does not come first",
  );
  assert.equal(works[0].co, 2);
  assert.equal(works.find((w) => w.id === "W12").citedBy, 1);
  assert.equal(works.find((w) => w.id === "W20").citing, 1);
  assert.deepEqual(
    [...steps].sort((a, b) => a - b),
    steps,
  );
});
test("Several starting papers share one list, and references that more of them use come first", async () => {
  const { Related } = start(),
    seeds = await Promise.all(
      ["start", "second"].map((d) => Related.one("doi:10.1234/" + d)),
    );
  const refs = await Related.references(seeds);
  assert.deepEqual(
    refs.works.map((w) => [w.id, w.citedBy]),
    [
      ["W10", 2],
      ["W11", 2],
      ["W12", 1],
      ["W13", 1],
    ],
  );
  assert.equal(refs.total, 4);
  const newest = await Related.references(seeds, 1, true);
  assert.deepEqual(
    newest.works.map((w) => w.year),
    [2009, 2004, 1997, 1980],
  );
  const none = await Related.references([
    { ...seeds[0], refs: [] },
    { ...seeds[1], refs: [] },
  ]);
  assert.deepEqual(none.works, []);
});
test("Later work can be asked for by citations or by date, page by page", async () => {
  const { Related, asked } = start(),
    seed = await Related.one("doi:10.1234/start");
  assert.deepEqual(
    (await Related.citations([seed])).works.map((w) => w.id),
    ["W20", "W22"],
  );
  const list = await Related.citations([seed], 1, true);
  assert.deepEqual(
    list.works.map((w) => w.id),
    ["W22", "W20"],
  );
  assert.match(
    asked.at(-1).url.searchParams.get("filter"),
    /publication_year:<\d{4}$/,
  );
  assert.equal(list.more, 0);
});
test("When the free lookups are used up, Semantic Scholar answers instead", async () => {
  const { Related } = start({
    "api.openalex.org": usedUp,
    "api.semanticscholar.org": (url) =>
      url.pathname.startsWith("/recommendations")
        ? reply({
            recommendedPapers: [
              {
                paperId: "abc",
                title: "Companion Study of Note Taking",
                year: 2016,
                authors: [{ name: "Ben Writer" }],
                externalIds: { DOI: "10.1234/TWIN" },
                citationCount: 14,
              },
            ],
          })
        : reply({
            paperId: "x1",
            title: "Reading Papers With Notes",
            year: 2015,
            externalIds: { DOI: "10.1234/start" },
          }),
  });
  const seed = await Related.one("doi:10.1234/start");
  assert.equal(seed.s2, "x1");
  const { works } = await Related.similar([seed]);
  assert.equal(works[0].title, "Companion Study of Note Taking");
  assert.equal(works[0].cites, 14);
});
test("An empty answer from the fallback is not shown as the truth", async () => {
  const { Related } = start({
    "api.openalex.org": usedUp,
    "api.semanticscholar.org": () => reply({ data: null }),
  });
  const known = { id: "W1", doi: "10.1234/start", refs: ["W10"], cites: 40 };
  await assert.rejects(Related.references([known]), { code: "limit" });
  await assert.rejects(Related.citations([known]), { code: "limit" });
  const uncited = { ...known, cites: 0 };
  assert.equal((await Related.citations([uncited])).works.length, 0);
});
test("Similar papers that a database could not name are not reported as none", async () => {
  const only = { id: "", s2: "x1", doi: "", refs: [], cites: 3, title: "New" },
    some = {
      recommendedPapers: [
        { paperId: "a", title: "One Companion Study", year: 2020 },
      ],
    };
  const similar = (answers, seed = only) => {
    const { Related } = start(answers);
    return Related.similar([seed]);
  };
  // The paper is only known to Semantic Scholar, which does not answer.
  const wait = () => reply({}, 429, { "retry-after": "100" });
  await assert.rejects(
    similar({ "api.semanticscholar.org": wait }),
    (error) => {
      assert.equal(error.code, "limit");
      assert.match(error.message, /大約 2 分鐘後恢復/);
      return true;
    },
  );
  const gone = async () => {
    throw new TypeError("Load failed");
  };
  await assert.rejects(similar({ "api.semanticscholar.org": gone }), {
    code: "network",
  });
  // A true answer without papers stays one.
  const none = await similar({
    "api.semanticscholar.org": () => reply({ recommendedPapers: [] }),
  });
  assert.deepEqual([none.works, none.gap], [[], false]);
  const found = await similar({ "api.semanticscholar.org": () => reply(some) });
  assert.deepEqual([found.works.length, found.gap], [1, false]);
  // One of two databases answers: its papers are shown, and so is the gap.
  const seed = {
    ...only,
    id: "W1",
    doi: "10.1234/start",
    refs: ["W10", "W11"],
  };
  const half = await similar(
    {
      "api.openalex.org": usedUp,
      "api.semanticscholar.org": () => reply(some),
    },
    seed,
  );
  assert.deepEqual([half.works.length, half.gap], [1, true]);
  const few = await similar(
    { "api.semanticscholar.org": wait },
    { ...only, id: "W22", refs: ["W1", "W21", "W12"] },
  );
  assert.deepEqual([few.works.length, few.gap], [2, true]);
  // The other one finding nothing does not hide the failure of the first.
  await assert.rejects(
    similar(
      {
        "api.openalex.org": usedUp,
        "api.semanticscholar.org": () => reply({ recommendedPapers: [] }),
      },
      seed,
    ),
    { code: "limit" },
  );
});
test("A search or a DOI without an answer is not reported as unknown either", async () => {
  const { Related } = start({
    "api.openalex.org": usedUp,
    "api.semanticscholar.org": (url) =>
      url.pathname.endsWith("/search") ? reply({ data: [] }) : reply({}, 404),
  });
  await assert.rejects(Related.search("notes"), { code: "limit" });
  await assert.rejects(Related.one("doi:10.1234/start"), { code: "limit" });
  // OpenAlex does not have it, and nobody knows about the other one.
  const quiet = start({
    "api.semanticscholar.org": () => reply({}, 500),
  }).Related;
  await assert.rejects(quiet.one("doi:10.1234/unknown"), { code: "down" });
  // The title can still tell which paper it is. If not, the silence is told.
  const printed = "Reading Papers With Notes Ada Reader doi.org/10.1234/lost";
  for (const rows of [[["Reading Papers With Notes", "10.1234/start"]], []]) {
    const { Related } = start({
        "api.semanticscholar.org": () => reply({}, 500),
        "api.crossref.org": found(...rows),
      }),
      heads = async () => ["Reading Papers With Notes in Print"],
      work = Related.identify(paper(printed, { title: "Tea" }), heads);
    if (rows.length) assert.equal((await work).id, "W1");
    else await assert.rejects(work, { code: "down" });
  }
});
test("Lists from Semantic Scholar are in order as a whole, by date or by citations", async () => {
  const asked = [];
  // A thousand and twenty works, in no useful order.
  const all = Array.from({ length: 1020 }, (_, n) => {
    const year = 1990 + ((n * 7) % 36);
    return {
      paperId: "p" + n,
      title: "Work number " + n,
      year,
      publicationDate: year + "-0" + (1 + (n % 9)) + "-01",
      citationCount: (n * 13) % 997,
      authors: [{ name: "Ada Writer" + n }],
    };
  });
  const list = (rows) => (url) => {
    asked.push(url);
    const at = Number(url.searchParams.get("offset")),
      limit = Number(url.searchParams.get("limit")),
      part = rows.slice(at, at + limit),
      kind = url.pathname.endsWith("references") ? "citedPaper" : "citingPaper";
    return reply({
      offset: at,
      ...(at + limit < rows.length && { next: at + limit }),
      data: part.map((row) => ({ [kind]: row })),
    });
  };
  const alone = { id: "", s2: "x1", doi: "", refs: [], cites: 9, title: "New" },
    both = { ...alone, id: "W1", doi: "10.1234/start", refs: ["W10"] };
  const falling = (values) =>
    assert.deepEqual(
      values,
      [...values].sort((a, b) => b - a),
    );
  // Asked directly, and as the stand-in for OpenAlex.
  for (const [seed, more] of [
    [alone, {}],
    [both, { "api.openalex.org": usedUp }],
  ])
    for (const kind of ["references", "citations"]) {
      const { Related } = start({
        ...more,
        "api.semanticscholar.org": list(all.slice(0, 120)),
      });
      asked.length = 0;
      for (const [newest, value] of [
        [true, (w) => w.when],
        [false, (w) => w.cites],
      ]) {
        const pages = [];
        let page = 1;
        while (page) {
          const got = await Related[kind]([seed], page, newest);
          assert.equal(got.total, 120);
          assert.equal(got.within, undefined);
          pages.push(got.works);
          page = got.more;
        }
        assert.deepEqual(
          pages.map((works) => works.length),
          [50, 50, 20],
        );
        falling(pages.flat().map(value));
      }
      assert.equal(asked.length, 1, "one question is enough for every page");
    }
  // The two works of the review: the newer one is first when asked for.
  const two = [
    { paperId: "o", title: "Older work", year: 2000, citationCount: 20 },
    { paperId: "n", title: "Newer work", year: 2025, citationCount: 1 },
  ];
  const { Related } = start({ "api.semanticscholar.org": list(two) }),
    years = async (newest) =>
      (await Related.citations([alone], 1, newest)).works.map((w) => w.year);
  assert.deepEqual(await years(true), [2025, 2000]);
  assert.deepEqual(await years(false), [2000, 2025]);
  // A longer list comes in parts, and the reader is told so.
  const long = start({ "api.semanticscholar.org": list(all) }).Related,
    first = await long.citations([alone], 1, true),
    last = await long.citations([alone], 21, true);
  assert.deepEqual([first.within, first.total, first.more], [1000, 0, 2]);
  assert.deepEqual([last.works.length, last.more], [20, 0]);
  const pages = [];
  for (let page = 1; page;) {
    const got = await long.citations([alone], page, true);
    pages.push(...got.works.map((w) => w.s2));
    page = got.more;
  }
  assert.equal(new Set(pages).size, 1020, "every work is shown once");
});
test("The reader learns why nothing was found, and a missing paper is not an error", async () => {
  const code = (answers) => {
    const { Related } = start(answers);
    return Related.search("notes").then(
      () => "none",
      (e) =>
        e.code +
        (e.code === "limit" ? " " + e.message.match(/\d+ \S+(?=後)/) : ""),
    );
  };
  const gone = async () => {
    throw new TypeError("Load failed");
  };
  const busy = () => reply({}, 429);
  assert.equal(
    await code({ "api.openalex.org": usedUp, "api.semanticscholar.org": busy }),
    "limit 11 小時",
  );
  assert.equal(
    await code({ "api.openalex.org": gone, "api.semanticscholar.org": gone }),
    "network",
  );
  assert.equal(
    await code({
      "api.openalex.org": () => reply({}, 500),
      "api.semanticscholar.org": gone,
    }),
    "down",
  );
  const soon = () => reply({}, 429, { "retry-after": "1500" });
  assert.equal(
    await code({ "api.openalex.org": soon, "api.semanticscholar.org": busy }),
    "limit 25 分鐘",
  );
  assert.equal(
    await code({ "api.openalex.org": busy, "api.semanticscholar.org": busy }),
    "down",
  );
  assert.equal(await start().Related.one("doi:10.1234/unknown"), null);
});
test("A short pause of the database is waited out", async () => {
  let turn = 0;
  const { Related } = start({
    "api.openalex.org": (url) => (turn++ ? openAlex(url) : reply({}, 429)),
  });
  assert.equal((await Related.one("doi:10.1234/start")).id, "W1");
  assert.equal(turn, 2);
});
test("A busy fallback looks like a broken connection and is asked again, but not when everything is out of reach", async () => {
  const gone = async () => {
    throw new TypeError("Load failed");
  };
  let turn = 0;
  const some = start({
    "api.openalex.org": usedUp,
    "api.semanticscholar.org": async () =>
      ++turn < 3
        ? gone()
        : reply({ total: 1, data: [{ paperId: "abc", title: "Notes" }] }),
  });
  assert.equal((await some.Related.search("notes")).works[0].s2, "abc");
  assert.equal(turn, 3);
  const none = start({
    "api.openalex.org": gone,
    "api.semanticscholar.org": gone,
  });
  await assert.rejects(none.Related.search("notes"), { code: "network" });
  assert.equal(none.asked.length, 2);
});
test("Text from the databases never brings markup or a script address along", () => {
  const { Related } = start();
  const work = Related.fromOpenAlex({
    ...record(world[0]),
    title: "<i>Notes</i> &amp; <script>Margins</script>",
    open_access: { oa_url: "javascript:alert(1)" },
    primary_location: { landing_page_url: 'https://x.example/"onclick="' },
    abstract_inverted_index: {
      Abstract: [0],
      We: [1, 3],
      read: [2],
      write: [4],
    },
  });
  assert.equal(work.title, "Notes & Margins");
  assert.equal(work.free, "");
  assert.equal(work.page, "");
  assert.equal(work.abstract, "We read We write");
});
test("Papers with one name in common are one paper", () => {
  const { Related } = start(),
    base = { id: "", s2: "", doi: "", arxiv: "", title: "" };
  const kept = Related.distinct(
    [
      {
        ...base,
        id: "W1",
        title: "D³: Data-Driven Documents",
        doi: "10.1234/a",
      },
      { ...base, id: "W2", title: "D3 data driven documents" },
      { ...base, id: "W3", title: "Editorial" },
      { ...base, id: "W4", title: "Editorial" },
      { ...base, id: "W5", title: "Another Name Entirely", doi: "10.1234/a" },
      { ...base, id: "W6", title: "" },
      { ...base, id: "W7", title: "Deep Learning", authors: ["Yann LeCun"] },
      { ...base, id: "W8", title: "Deep Learning", authors: ["I. Goodfellow"] },
      { ...base, id: "W9", title: "Deep learning.", authors: ["Y. Lecun"] },
    ],
    [{ ...base, id: "W4", title: "x" }],
  );
  assert.deepEqual(
    kept.map((w) => w.id),
    ["W1", "W3", "W7", "W8"],
  );
});
test("Citations follow APA 7 and names are cut sensibly", () => {
  const { Related } = start();
  const work = {
    title: "D³: Data-Driven Documents",
    authors: ["Michael Bostock", "Vadim Ogievetsky", "Jeffrey Heer"],
    year: 2011,
    venue: "IEEE Transactions on Visualization and Computer Graphics",
    volume: "17",
    issue: "12",
    pages: "2301–2309",
    doi: "10.1109/tvcg.2011.185",
  };
  assert.equal(
    Related.citation(work),
    "Bostock, M., Ogievetsky, V., & Heer, J. (2011). D³: Data-Driven Documents. IEEE Transactions on Visualization and Computer Graphics, 17(12), 2301–2309. https://doi.org/10.1109/tvcg.2011.185",
  );
  const last = (name) => Related.surname(name);
  assert.equal(last("王小明"), "王小明");
  assert.equal(last("Laurens van der Maaten"), "van der Maaten");
  assert.equal(last("danah boyd"), "boyd");
  assert.equal(last("Frederick P. Brooks Jr."), "Brooks");
  const cited = (...authors) =>
    Related.citation({ title: "T", year: 2020, authors }).split(" (2020)")[0];
  assert.equal(
    cited(
      "Ming-Wei Chang",
      "Laurens van der Maaten",
      "Frederick P. Brooks Jr.",
    ),
    "Chang, M.-W., van der Maaten, L., & Brooks, F. P., Jr.",
  );
  assert.equal(cited("王小明", "李大華"), "王小明, & 李大華.");
  assert.equal(cited("OpenAI"), "OpenAI.");
  const many = Array.from({ length: 24 }, (_, i) => "Ada Name" + (i + 1));
  assert.match(cited(...many), /Name19, A\., \. \. \. Name24, A\.$/);
  assert.ok(!cited(...many).includes("Name20"));
  assert.match(cited(...many.slice(0, 20)), /Name19, A\., & Name20, A\.$/);
  assert.deepEqual(
    Related.fromOpenAlex(
      record({ ...world[0], authors: ["Brown, Tom B.", "Sammy Davis, Jr."] }),
    ).authors,
    ["Tom B. Brown", "Sammy Davis, Jr."],
  );
  assert.equal(
    Related.byline({ authors: ["A", "B", "C", "D"] }),
    "A, B, C 等 4 人",
  );
  assert.match(
    Related.citation({ title: "T?", authors: [], doi: "" }),
    /^\[Authors\]\. \(n\.d\.\)\. T\?$/,
  );
});
test("A downloaded PDF is matched to the paper that was opened, also behind a cover page", () => {
  const { Related } = start(),
    work = {
      title: "Reading Papers With Notes",
      authors: ["Ada Reader", "Ben Writer"],
    },
    short = { title: "Deep Reading", authors: ["Ada Reader"] },
    top = "IEEE VOL 1 Reading Papers With Notes Ada Reader and Ben Writer ",
    body = "Something long about cats. ".repeat(80),
    pages = (...texts) => texts.map((text, i) => [String(i + 1), text]);
  assert.ok(Related.startsWith(pages(top + body), work));
  assert.ok(Related.startsWith(pages("Copy for study only", top + body), work));
  assert.ok(
    !Related.startsWith(pages(body + top), work),
    "only mentioned later on",
  );
  assert.ok(
    !Related.startsWith(pages(body, top + body), work),
    "page two of another paper",
  );
  assert.ok(
    !Related.startsWith(
      pages("Reading Papers With Notes: A Reply Eve Other"),
      work,
    ),
    "another author",
  );
  assert.ok(Related.startsWith(pages("Deep Reading A. Reader " + body), short));
  assert.ok(
    !Related.startsWith(
      pages("Deep Reading for All Ada Reader " + body),
      short,
    ),
    "a longer title by the same author",
  );
  assert.ok(!Related.startsWith([], work));
});
