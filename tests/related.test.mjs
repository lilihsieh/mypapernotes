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
  );
  assert.equal(work.id, "W1");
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
    return (await Related.identify(paper(text, more)))?.id || "";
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
      )
    )?.id,
    "W1",
  );
  assert.equal(
    await chinese.Related.identify(paper("數位閱讀與筆記之比較 李大華 摘要")),
    null,
  );
});
test("The largest letters on page one are the title, wherever they stand", () => {
  const { Related } = start();
  const put = (str, size, y, more = {}) => ({
    str,
    height: size,
    transform: [size, 0, 0, size, 72, y],
    ...more,
  });
  const end = { hasEOL: true };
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
  assert.deepEqual(Related.headlines(page), [
    "READING PAPERS WITH NOTES",
    "Ada Reader and Ben Writer",
  ]);
  assert.deepEqual(
    Related.headlines([
      put("Journal of Something Large", 20, 760, end),
      put("Notes in the Margins 559", 16, 700, end),
      put("12", 20, 30, end),
    ]),
    ["Journal of Something Large", "Notes in the Margins"],
  );
  assert.deepEqual(Related.headlines([]), []);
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
  assert.equal(
    (
      await other.Related.identify(paper(text), async () => {
        throw new Error("no file");
      })
    ).id,
    "W1",
  );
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
    "University of Notes, Department of Margins, Town. ".repeat(4);
  let turn = 0;
  const { Related } = start({
    "api.crossref.org": (...question) =>
      turn++
        ? found(["Reading Papers With Notes", "10.1234/start"])()
        : silent(...question),
  });
  assert.equal((await Related.identify(paper(text))).id, "W1");
  const slow = start({ "api.crossref.org": silent }).Related;
  slow.pace.timeout = 20;
  // Such a timer alone does not keep the test running.
  const awake = setTimeout(() => {}, 5000);
  await assert.rejects(slow.identify(paper(text)), { code: "down" });
  clearTimeout(awake);
});
test("With several known papers on the page, the one at the top is meant", async () => {
  const { Related } = start(),
    text =
      "Reading Papers With Notes Ada Reader doi.org/10.1234/start " +
      "References: Notes in the Margins of Books. doi.org/10.1234/margins";
  assert.equal((await Related.identify(paper(text))).id, "W1");
});
test("Only the beginning of the first page is ever sent", async () => {
  const { Related, asked } = start({ "api.crossref.org": found() });
  const text = Array.from({ length: 400 }, (_, i) => "word" + i).join(" ");
  assert.equal(await Related.identify(paper(text)), null);
  const pieces = asked.map(({ url }) =>
    url.searchParams.get("query.bibliographic"),
  );
  assert.ok(pieces.length > 0 && pieces.every((p) => p.length <= 220));
  assert.ok(pieces.every((p) => text.startsWith(p)));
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
