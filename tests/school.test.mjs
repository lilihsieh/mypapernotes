import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./language.mjs";
const load = (path, name, scope = {}) =>
  Function(
    ...Object.keys(scope),
    readFileSync(path, "utf8") + "\nreturn " + name,
  )(...Object.values(scope));
const Related = load("public/related.js", "Related");
const { through, readLink, find, current, ready, searchIEEE } = load(
  "public/school.js",
  "School",
  { Related, readPreference: () => saved },
);
let saved = null;
const list = JSON.parse(readFileSync("public/libraries.json", "utf8")).map(
  ([name, ...links]) => ({ name, links }),
);
const ieee = "https://ieeexplore.ieee.org/document/6064996/";

test("Every kind of school link leads to the chosen paper", () => {
  const work = {
    title: "D³ & Data",
    doi: "10.1109/tvcg.2011.185",
    authors: ["Michael Bostock"],
    venue: "IEEE TVCG",
    year: 2011,
    pages: "2301–2309",
  };
  assert.equal(
    through("https://proxy.school.edu/login?url=$@", ieee),
    "https://proxy.school.edu/login?url=" + ieee,
  );
  assert.equal(
    through("https://proxy.school.edu/login?qurl=$@", ieee),
    "https://proxy.school.edu/login?qurl=" + encodeURIComponent(ieee),
  );
  assert.equal(
    through("https://go.openathens.net/redirector/school.ac.uk?url=$@", ieee),
    "https://go.openathens.net/redirector/school.ac.uk?url=" +
      encodeURIComponent(ieee),
  );
  const strange = "https://x.example/a?b=$&c=$1";
  assert.ok(through("https://p.edu/login?url=$@", strange).endsWith(strange));
  const library = new URL(
    through("https://find.school.edu/openurl?vid=A:B", "", work),
  );
  assert.equal(library.searchParams.get("vid"), "A:B");
  assert.equal(library.searchParams.get("rft_id"), "info:doi/" + work.doi);
  assert.equal(library.searchParams.get("rft.atitle"), work.title);
  assert.equal(library.searchParams.get("rft.aulast"), "Bostock");
  assert.equal(library.searchParams.get("rft.spage"), "2301");
  assert.ok(!library.searchParams.has("rft.volume"), "nothing empty is sent");
  assert.equal(through("", ieee), ieee);
});
test("A pasted address from the library tells how the school signs in", () => {
  const links = (text) => readLink(text)?.links;
  assert.deepEqual(links("https://login.proxy.school.edu/login?url=" + ieee), [
    "https://login.proxy.school.edu/login?url=$@",
  ]);
  // Known to work for the reader, but without encryption. The same address with
  // encryption is offered as well.
  assert.deepEqual(links("http://proxy.school.edu.tw:81/login?url=" + ieee), [
    "http://proxy.school.edu.tw:81/login?url=$@",
    "https://proxy.school.edu.tw/login?url=$@",
  ]);
  assert.deepEqual(
    links("https://proxy.school.edu/login?qurl=" + encodeURIComponent(ieee)),
    ["https://proxy.school.edu/login?qurl=$@"],
  );
  // IEEE as it looks after signing in, in both spellings that EZproxy uses.
  assert.deepEqual(
    links("https://ieeexplore-ieee-org.proxy.school.edu/document/6064996"),
    [
      "https://login.proxy.school.edu/login?url=$@",
      "https://proxy.school.edu/login?url=$@",
    ],
  );
  assert.deepEqual(
    links("http://ieeexplore.ieee.org.ezproxy.school.edu.tw:2048/document/1"),
    [
      "http://ezproxy.school.edu.tw:2048/login?url=$@",
      "https://ezproxy.school.edu.tw/login?url=$@",
      "http://login.ezproxy.school.edu.tw:2048/login?url=$@",
      "https://login.ezproxy.school.edu.tw/login?url=$@",
    ],
  );
  assert.equal(
    links("ieeexplore-ieee-org.school.idm.oclc.org/document/6064996")[0],
    "https://school.idm.oclc.org/login?url=$@",
  );
  assert.deepEqual(
    links(
      "https://go.openathens.net/redirector/school.ac.uk?url=https%3A%2F%2Fieeexplore.ieee.org",
    ),
    ["https://go.openathens.net/redirector/school.ac.uk?url=$@"],
  );
  assert.deepEqual(
    links(
      "https://school.primo.exlibrisgroup.com/discovery/search?query=any,contains,cats&vid=44SCH_INST:VU1&lang=en",
    ),
    [
      "https://school.primo.exlibrisgroup.com/discovery/openurl?institution=44SCH_INST&vid=44SCH_INST%3AVU1",
    ],
  );
  assert.deepEqual(readLink(ieee), { direct: true });
  for (const text of [
    "",
    "my school",
    "https://www.school.edu/library/",
    "javascript:alert(1)",
  ])
    assert.equal(readLink(text), null, text);
});
test("Schools are found by name, by part of it, in Chinese or by the library's address", () => {
  const names = (text) => find(list, text).map((s) => s.name);
  assert.ok(names("清華").some((n) => n.includes("National Tsing Hua")));
  assert.equal(
    names("university college london")[0],
    "University College London",
  );
  assert.ok(names("tsing").length > 0);
  assert.equal(
    names("oxford")[0].startsWith("University of Oxford") ||
      names("oxford")[0].startsWith("Oxford"),
    true,
  );
  assert.deepEqual(names("nthulib-oc.nthu.edu.tw/some/page"), names("清華"));
  assert.ok(
    names("https://libproxy.ucl.ac.uk/login?url=x").includes(
      "University College London",
    ),
  );
  // Hundreds of libraries share this company, which says nothing about one.
  assert.deepEqual(names("https://unknown-school.idm.oclc.org/login"), []);
  assert.deepEqual(names("x"), []);
  assert.deepEqual(names("no such school anywhere"), []);
  assert.ok(find(list, "university").length <= 8);
});
test("The school list only holds complete web links", () => {
  assert.ok(list.length > 1400);
  assert.equal(new Set(list.map((s) => s.name)).size, list.length);
  for (const { name, links } of list) {
    assert.ok(name.trim());
    assert.ok(links.length > 0 && new Set(links).size === links.length, name);
    for (const link of links) {
      assert.match(link, /^https?:\/\/[^\s"<>]+$/, name);
      assert.ok(link.split("$@").length <= 2, name);
      const target = through(link, ieee, { doi: "10.1109/x", title: "T" });
      assert.ok(new URL(target).hostname.includes("."), name);
    }
  }
});
test("A school's encrypted link comes first, and what has one is not listed without it", () => {
  const plain = (link) => link.startsWith("http:"),
    // The port of an address without encryption never speaks https.
    place = (link) =>
      link.replace(/^https?:\/\//, "").replace(/^([^/:]+):\d+/, "$1");
  for (const { name, links } of list) {
    const first = links.findIndex(plain),
      sure = links.filter((link) => !plain(link)).map(place);
    if (first >= 0) assert.ok(links.slice(first).every(plain), name);
    for (const link of links.filter(plain))
      assert.ok(!sure.includes(place(link)), name + " " + link);
    for (const link of links)
      assert.doesNotMatch(link.slice(8), /http:/, name + " leads to http");
    for (const link of links)
      if (link.includes("$@")) assert.match(link, /[=/]\$@/, name);
  }
  // Checked on 2026-12-28: these did not answer over https, or only with a
  // certificate that browsers refuse. The number may only become smaller.
  assert.ok(list.flatMap((s) => s.links).filter(plain).length <= 277);
  assert.ok(list.filter((s) => plain(s.links[0])).length <= 253);
});
test("Tickets, names and passwords in a pasted address are never kept", () => {
  const read = (text) => {
    const result = readLink(text);
    return [result?.links?.[0] ?? null, !!result?.cut];
  };
  const login = "https://proxy.school.edu/login?";
  // Made-up values that look like the ones in a real address.
  for (const [pasted, kept, cut] of [
    [login + "url=" + ieee, login + "url=$@", false],
    [login + "ticket=ST-EXAMPLE&url=" + ieee, login + "url=$@", true],
    [
      login + "session=sEXAMPLE&auth=shibboleth&url=" + ieee,
      login + "auth=shibboleth&url=$@",
      true,
    ],
    [
      login + "groupid=staff&profile=main&url=" + ieee,
      login + "groupid=staff&profile=main&url=$@",
      false,
    ],
    // A lasting name with a value that cannot be a name of a school's service.
    [login + "auth=" + "x".repeat(41) + "&url=" + ieee, login + "url=$@", true],
    [login + "auth=a%26b%3D1&url=" + ieee, login + "url=$@", true],
    [
      "https://reader:secret@proxy.school.edu/login?url=" + ieee,
      login + "url=$@",
      true,
    ],
    [
      "https://proxy.school.edu/login;jsessionid=EXAMPLE?url=" + ieee,
      login + "url=$@",
      true,
    ],
    [
      "https://proxy.school.edu/" + "a1b2".repeat(11) + "/login?url=" + ieee,
      null,
      false,
    ],
    [
      "https://user:secret@go.openathens.net/redirector/school.edu?url=" + ieee,
      "https://go.openathens.net/redirector/school.edu?url=$@",
      true,
    ],
    [
      "http://go.openathens.net/redirector/school.edu?url=" + ieee,
      "https://go.openathens.net/redirector/school.edu?url=$@",
      false,
    ],
    // The library's own search: only the names of the school's service count.
    [
      "https://find.school.edu/openurl?institution=44S&vid=44S:VU1&sid=EXAMPLE",
      "https://find.school.edu/discovery/openurl?institution=44S&vid=44S%3AVU1",
      false,
    ],
    [
      "https://sfx.school.edu/sfx_local?sid=EXAMPLE&institution=44S&title=Cats",
      "https://sfx.school.edu/sfx_local?institution=44S",
      false,
    ],
  ])
    assert.deepEqual(read(pasted), [kept, cut], pasted);
  // Whatever follows the paper's address is not part of the way to sign in.
  assert.equal(
    read(login + "url=" + ieee + "&ticket=ST-EXAMPLE")[0],
    login + "url=$@",
  );
});
test("A link without encryption is only used after the reader agreed", () => {
  const keep = (school) => (saved = JSON.stringify(school)),
    open = "http://p.edu:2048/login?url=$@",
    safe = "https://p.edu/login?url=$@",
    plain =
      "https://ieeexplore.ieee.org/search/searchresult.jsp?queryText=eye+tracking";
  saved = null;
  assert.equal(ready(), false, "no school yet");
  keep({ direct: true });
  assert.equal(ready(), true);
  keep({ name: "S", links: [safe] });
  assert.equal(ready(), true);
  // As version 2 of the website stored it, with a link that was in use.
  keep({ name: "S", links: [open] });
  assert.deepEqual(current(), { name: "S", links: [open, safe], at: 0 });
  assert.equal(ready(), false);
  assert.equal(searchIEEE("eye tracking"), plain, "not even for a search");
  keep({ ...current(), agreed: true });
  assert.equal(ready(), true);
  assert.equal(searchIEEE("eye tracking"), through(open, plain));
  for (const agreed of ["yes", 1, {}]) {
    keep({ name: "S", links: [open, safe], agreed });
    assert.equal(ready(), false);
  }
  keep({ name: "S", links: [open, safe], at: 1 });
  assert.equal(ready(), true, "the encrypted one needs no answer");
  // An encrypted link that was in use stays in use, wherever it stood.
  const [a, b] = ["https://a.edu/openurl", "https://b.edu/login?url=$@"];
  keep({ name: "S", links: [open, a, b], at: 2 });
  assert.deepEqual(current(), { name: "S", links: [a, b, open, safe], at: 1 });
  assert.equal(ready(), true);
});
test("A search on IEEE goes through the school only when it signs in that way", () => {
  const plain =
    "https://ieeexplore.ieee.org/search/searchresult.jsp?queryText=eye+tracking";
  saved = null;
  assert.equal(current(), null);
  assert.equal(searchIEEE("eye tracking"), plain);
  saved = JSON.stringify({
    name: "S",
    links: ["https://a.edu/openurl", "https://p.edu/login?url=$@"],
    at: 1,
  });
  assert.equal(searchIEEE("eye tracking"), "https://p.edu/login?url=" + plain);
  saved = JSON.stringify({ name: "S", links: ["https://a.edu/openurl"] });
  assert.equal(searchIEEE("eye tracking"), plain);
  for (const broken of ["{", "{}", '{"links":[]}', "null"]) {
    saved = broken;
    assert.equal(current(), null, broken);
  }
});

// The window with the chosen school, as far as its buttons need it.
function desk(school, list = []) {
  const seen = {
      saved: school && JSON.stringify(school),
      opened: [],
      html: "",
    },
    box = {
      isConnected: true,
      querySelector: (name) => (name === "input" ? null : { focus() {} }),
    },
    d = {
      open: false,
      close: () => (d.open = false),
      querySelector: () => box,
    },
    tab = {
      document: { body: {} },
      location: { replace: (address) => seen.opened.push(address) },
    },
    School = load("public/school.js", "School", {
      Related: { ...Related, publisher: async () => ieee },
      d,
      E: String,
      I: () => "",
      T,
      Finder: {
        changed() {},
        openAtSchool: (work) => School.open(work),
      },
      modal(_, html) {
        seen.html = html;
        d.open = true;
      },
      toast() {},
      readPreference: () => seen.saved,
      savePreference: (_, value) => ((seen.saved = value), true),
      fetch: async () => ({ ok: true, json: async () => list }),
      window: { open: () => tab },
    });
  return {
    School,
    seen,
    d,
    kept: () => JSON.parse(seen.saved),
    // Presses a button of the window, if it is there.
    async press(name) {
      assert.ok(seen.html.includes('data-school="' + name + '"'), name);
      box.onclick({
        target: { closest: () => ({ dataset: { school: name } }) },
      });
      await settled();
    },
  };
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 5)),
  paper = { title: "Cats", doi: "10.1109/1" },
  open = "http://p.edu/login?url=$@",
  safe = "https://p.edu/login?url=$@";
test("Opening a paper asks first when the school's link has no encryption", async () => {
  const { School, seen, press, kept, d } = desk({ name: "S", links: [open] });
  await School.open(paper);
  assert.deepEqual(seen.opened, [], "nothing was sent anywhere");
  assert.match(seen.html, /class="school-plain"/);
  assert.ok(!seen.html.includes('data-school="open"'));
  await press("agree");
  assert.deepEqual(seen.opened, [open.replace("$@", ieee)]);
  assert.equal(kept().agreed, true);
  assert.equal(d.open, false);
  await School.open(paper);
  assert.equal(seen.opened.length, 2, "one answer is enough");
  // Another link is another question.
  School.dialog(paper);
  await press("next");
  assert.deepEqual([kept().at, kept().agreed], [1, false]);
  assert.doesNotMatch(seen.html, /school-plain/);
  await press("open");
  assert.equal(seen.opened.at(-1), safe.replace("$@", ieee));
  School.dialog(paper);
  await press("next");
  assert.match(seen.html, /class="school-plain"/);
  await School.open(paper);
  assert.equal(seen.opened.length, 3, "the first link needs an answer again");
});
test("A school that was chosen earlier gets its encrypted link from the list", async () => {
  const known = desk({ name: "S", links: [open] }, [
    ["Another", "https://other.edu/login?url=$@"],
    ["S", "https://login.p.edu/login?url=$@"],
  ]);
  await known.School.open(paper);
  await settled();
  assert.deepEqual(known.kept(), {
    name: "S",
    links: ["https://login.p.edu/login?url=$@"],
  });
  assert.doesNotMatch(known.seen.html, /school-plain/);
  // The list knows nothing better for this one.
  const plain = desk({ name: "S", links: [open] }, [["S", open]]);
  await plain.School.open(paper);
  await settled();
  assert.deepEqual(plain.kept(), { name: "S", links: [open] });
  assert.match(plain.seen.html, /school-plain/);
});
