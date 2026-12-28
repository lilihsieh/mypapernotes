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
const { through, readLink, find, current, searchIEEE } = load(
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
  assert.deepEqual(links("http://proxy.school.edu.tw:81/login?url=" + ieee), [
    "http://proxy.school.edu.tw:81/login?url=$@",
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
      "http://login.ezproxy.school.edu.tw:2048/login?url=$@",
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
