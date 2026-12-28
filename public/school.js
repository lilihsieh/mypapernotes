// Opens papers through the reader's own school library. Signing in happens on
// the school's page, so this website never sees an account or a password.
const School = (() => {
  const setting = "margin.school";
  // Any paper that needs an account will do. This one is well known.
  const sample = {
    doi: "10.1109/tvcg.2011.185",
    title: "D³: Data-Driven Documents",
    authors: ["Michael Bostock"],
    year: 2011,
    venue: "IEEE Transactions on Visualization and Computer Graphics",
    volume: "17",
    issue: "12",
    pages: "2301–2309",
  };
  let schools = null;

  // "$@" marks where the paper's address goes. A link without it is the
  // library's own full-text search, which takes the paper's details.
  const publishers =
    /^(?:ieeexplore\.ieee\.org|dl\.acm\.org|www\.sciencedirect\.com|link\.springer\.com|onlinelibrary\.wiley\.com|www\.tandfonline\.com|journals\.sagepub\.com|www\.jstor\.org|www\.nature\.com|psycnet\.apa\.org|www\.emerald\.com|academic\.oup\.com|www\.cambridge\.org|muse\.jhu\.edu)$/i;
  function through(link, target, work = {}) {
    if (!link) return target;
    if (!link.includes("$@"))
      return link + (link.includes("?") ? "&" : "?") + openUrl(work);
    const encoded = /[?&]qurl=\$@|\/\/go\.openathens\.net\//i.test(link);
    return link.replace("$@", () =>
      encoded ? encodeURIComponent(target) : target,
    );
  }
  function openUrl(w) {
    const details = {
      url_ver: "Z39.88-2004",
      ctx_ver: "Z39.88-2004",
      rft_val_fmt: "info:ofi/fmt:kev:mtx:journal",
      "rft.genre": "article",
      rft_id: w.doi && "info:doi/" + w.doi,
      "rft.atitle": w.title,
      "rft.jtitle": w.venue,
      "rft.date": w.year,
      "rft.aulast": w.authors?.[0] && Related.surname(w.authors[0]),
      "rft.volume": w.volume,
      "rft.issue": w.issue,
      "rft.spage": w.pages?.split("–")[0],
    };
    return new URLSearchParams(
      Object.entries(details).filter(([, value]) => value),
    ).toString();
  }
  // A link that starts with http has no encryption: others on the network could
  // see which paper is opened, or show a false sign-in page. Such a link is
  // only used after the reader agreed to it.
  const isPlain = (link) => /^http:/i.test(link || "");
  // The same address with encryption. Nobody knows whether the school offers
  // it, so it is never taken for granted.
  function encrypted(link) {
    const [before, after] = link.split("$@"),
      url = new URL(before);
    url.protocol = "https:";
    // The port of an address without encryption never speaks https.
    url.port = "";
    return url.href + (after === undefined ? "" : "$@" + after);
  }
  // Encrypted links come first. One without encryption is followed by the same
  // address with it, for the reader to try.
  function arrange(links) {
    const twins = links.filter(isPlain).map(encrypted),
      sure = links.filter((link) => !isPlain(link) && !twins.includes(link));
    return [
      ...new Set([
        ...sure,
        ...links.filter(isPlain).flatMap((link) => [link, encrypted(link)]),
      ]),
    ];
  }
  // Parameters that name the library or its way to sign in. Anything else in a
  // pasted address may be a ticket or belong to one visit, and is left out.
  const lasting =
    /^(?:auth|authtype|custid|groupid|profile|profid|institution|inst|vid|domain|tenant)$/i;
  function kept(search) {
    const all = [...new URLSearchParams(search)],
      some = all.filter(
        ([name, value]) => lasting.test(name) && /^[\w.,:-]{1,40}$/.test(value),
      );
    return {
      text: some.map(([name, value]) => name + "=" + value).join("&"),
      cut: some.length < all.length,
    };
  }
  // People can paste a sign-in link, or the address of any paper or search
  // that they opened through their library. The link is put together again from
  // its known parts. "cut" tells that something else was left out.
  function readLink(text) {
    let url;
    try {
      const typed = text.trim();
      url = new URL(/^https?:\/\//i.test(typed) ? typed : "https://" + typed);
    } catch {
      return null;
    }
    const { hostname: host, origin, search } = url,
      port = url.port ? ":" + url.port : "",
      // Some servers write the number of a visit into the path: /login;id=123
      path = url.pathname.replace(/;[^/]*/g, ""),
      personal = !!(url.username || url.password) || path !== url.pathname;
    if (!host.includes(".")) return null;
    const athens =
      /^go\.openathens\.net$/i.test(host) &&
      path.match(/^\/redirector\/([\w.-]+)/i);
    if (athens)
      return {
        links: ["https://" + host + "/redirector/" + athens[1] + "?url=$@"],
        cut: personal,
      };
    const target = search.match(/[?&](q?url)=(?:https?(?::|%3a)|$)/i);
    if (target && !publishers.test(host)) {
      // Known sign-in pages have short names. A long part is a ticket.
      if (path.split("/").some((part) => part.length > 40)) return null;
      const { text, cut } = kept(search.slice(0, target.index));
      return {
        links: arrange([
          origin + path + "?" + (text && text + "&") + target[1] + "=$@",
        ]),
        cut: cut || personal,
      };
    }
    // ieeexplore-ieee-org.ezproxy.school.edu is IEEE seen through the school.
    const inside =
      host.match(
        /^[a-z\d]+(?:-+[a-z\d]+)*-(?:com|org|net|edu|gov|int|io|info|uk|de|jp|cn|eu|au|nl|fr|ch)\.(.+\.[a-z]{2,})$/i,
      )?.[1] ||
      host.match(
        /^(?:[a-z\d-]+\.)+(?:com|org)\.((?:[a-z\d-]+\.)+(?:edu|ac|idm|lib|library)\b.*)$/i,
      )?.[1];
    if (inside) {
      const plainHost = url.protocol + "//" + inside + port + "/login?url=$@",
        ownHost = url.protocol + "//login." + inside + port + "/login?url=$@";
      return {
        links: arrange(
          url.protocol === "https:" && !/\.idm\.oclc\.org$/i.test(inside)
            ? [ownHost, plainHost]
            : [plainHost, ownHost],
        ),
      };
    }
    if (publishers.test(host)) return { direct: true };
    const { text: names, cut } = kept(search),
      view = new URLSearchParams(names).get("vid");
    if (view && /\/(?:discovery|openurl|primo-explore)\b/i.test(path)) {
      const place =
        new URLSearchParams(names).get("institution") ||
        view.split(":")[0].split("-")[0];
      return {
        links: arrange([
          origin +
            (/primo-explore/i.test(path) ? "/primo-explore" : "/discovery") +
            "/openurl?" +
            new URLSearchParams({ institution: place, vid: view }),
        ]),
      };
    }
    if (/\.on\.worldcat\.org$/i.test(host))
      return { links: arrange([origin + "/atoztitles/link"]) };
    if (
      /\/openurl(?:\/|$)|\/uresolver\/|\/sfx|^\/resolver$/i.test(path) ||
      /\.search\.serialssolutions\.com$|^sfx[\w-]*\./i.test(host)
    )
      return {
        links: arrange([origin + path + (names && "?" + names)]),
        cut: personal,
      };
    return null;
  }
  // The part of an address that belongs to one school alone. Many libraries are
  // hosted by the same few companies, so there the whole host name counts.
  function siteOf(address) {
    try {
      const url = new URL(address.replace("$@", "https://example.org/")),
        host = url.hostname.toLowerCase();
      if (
        /(?:oclc|worldcat|serialssolutions|exlibrisgroup|ebsco|ebscohost|libkey)\.(?:org|com|io)$/.test(
          host,
        )
      )
        return host;
      const parts = (
        /openathens\.net$/.test(host)
          ? url.pathname.match(/redirector\/([^/]+)/)?.[1] || host
          : host
      ).split(".");
      const n = /^(?:ac|co|com|edu|gov|net|org|sch)$/.test(parts.at(-2))
        ? 3
        : 2;
      return parts.slice(-n).join(".");
    } catch {
      return "";
    }
  }
  const isAddress = (text) =>
    /^https?:\/\/|^[\w-]+(?:\.[\w-]+)+(?:[/:?]|$)/i.test(text.trim());
  function find(list, text, most = 8) {
    const typed = text.trim();
    if (isAddress(typed)) {
      const site = siteOf(/^https?:/i.test(typed) ? typed : "https://" + typed);
      return site
        ? list
            .filter((s) => s.links.some((link) => siteOf(link) === site))
            .slice(0, most)
        : [];
    }
    const simple = (s) =>
        s
          .normalize("NFKD")
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim(),
      words = simple(typed).split(" ").filter(Boolean);
    if (words.join("").length < 2) return [];
    return list
      .map((s) => [s, simple(s.name)])
      .filter(([, name]) => words.every((w) => name.includes(w)))
      .sort(
        ([a, x], [b, y]) =>
          Number(y.startsWith(words[0])) - Number(x.startsWith(words[0])) ||
          a.name.length - b.name.length,
      )
      .slice(0, most)
      .map(([s]) => s);
  }

  const linkOf = (school) =>
    school?.links ? school.links[school.at || 0] || school.links[0] : "";
  function current() {
    try {
      const school = JSON.parse(readPreference(setting));
      if (school?.direct) return school;
      if (!school?.links?.length) return null;
      const link = linkOf(school),
        links = arrange(school.links);
      if (links.join() === school.links.join()) return school;
      // Chosen in an earlier version, which also used links without encryption.
      return { ...school, links, at: isPlain(link) ? 0 : links.indexOf(link) };
    } catch {
      return null;
    }
  }
  // Whether papers may be opened with the chosen link without asking first.
  function ready() {
    const school = current();
    return !!school && (!isPlain(linkOf(school)) || school.agreed === true);
  }
  function hostOf(link) {
    try {
      return new URL(link.replace("$@", "")).hostname;
    } catch {
      return "";
    }
  }
  function choose(school) {
    savePreference(setting, school ? JSON.stringify(school) : "");
    if (
      (readPreference(setting) || "") !== (school ? JSON.stringify(school) : "")
    )
      toast(T("無法儲存學校設定，請檢查瀏覽器的儲存空間與權限。"));
    Finder.changed();
  }

  // A browser only lets a click open a new tab. The tab therefore opens at once
  // and gets its address when that is known.
  function waitingTab() {
    const tab = window.open("", "_blank");
    if (!tab) return null;
    try {
      tab.opener = null;
      tab.document.title = "My Paper Notes";
      tab.document.body.textContent = T("正在前往論文頁面…");
    } catch {}
    return tab;
  }
  function send(tab, address, name) {
    if (tab?.closed) return;
    if (tab) return tab.location.replace(address);
    modal(
      T("瀏覽器擋住了新分頁"),
      "<p>" +
        T("請按下面的連結打開「{0}」。", E(name)) +
        '</p><a class="find-link green" target="_blank" rel="noopener noreferrer" href="' +
        E(address) +
        '">' +
        I("external-link") +
        T("打開論文頁面") +
        "</a>",
    );
  }
  async function open(work, name = work.title) {
    if (!ready()) return dialog(work);
    const tab = waitingTab(),
      link = linkOf(current());
    // Only a sign-in page has to know the publisher's own address.
    const target = link.includes("$@")
      ? await Related.publisher(work)
      : work.doi
        ? "https://doi.org/" + work.doi
        : work.page || work.free;
    send(tab, through(link, target, work), name);
  }
  // Searching the publisher's site as a member of the school.
  function searchIEEE(text) {
    const link = ready() ? linkOf(current()) : "",
      address =
        "https://ieeexplore.ieee.org/search/searchresult.jsp?" +
        new URLSearchParams({ queryText: text });
    return link.includes("$@") ? through(link, address) : address;
  }

  async function load() {
    if (!schools) {
      const reply = await fetch("libraries.json");
      if (!reply.ok) throw Error(T("無法載入學校清單。"));
      schools = (await reply.json()).map(([name, ...links]) => ({
        name,
        links: arrange(links),
      }));
    }
    return schools;
  }
  const button = (action, icon, text, className = "shelf-outline", n = "") =>
    '<button type="button" class="' +
    className +
    '" data-school="' +
    action +
    '" data-n="' +
    n +
    '">' +
    I(icon) +
    "<span>" +
    text +
    "</span></button>";
  // "work" is the paper that the reader wanted to open when no school was set.
  function dialog(work = null, changing = false) {
    if (d.open) d.close();
    const school = changing ? null : current();
    modal(
      T("學校圖書館"),
      '<div class="school">' +
        (school ? chosen(school, work) : search()) +
        "</div>",
    );
    d.className = "shelf-dialog school-dialog";
    const box = d.querySelector(".school");
    let offers = [];
    box.onclick = (e) => {
      const b = e.target.closest("[data-school]");
      if (!b) return;
      switch (b.dataset.school) {
        case "pick":
          choose(offers[Number(b.dataset.n)]);
          return dialog(work);
        case "direct":
          choose({ direct: true });
          return dialog(work);
        case "agree":
          choose({ ...school, agreed: true });
        // falls through
        case "open":
          d.close();
          if (work) Finder.openAtSchool(work);
          else open(sample);
          return;
        case "next":
          choose({
            ...school,
            at: ((school.at || 0) + 1) % school.links.length,
            agreed: false,
          });
          return dialog(work);
        case "change":
          return dialog(work, true);
        case "remove":
          choose(null);
          d.close();
          return toast(T("已移除學校設定"));
      }
    };
    const input = box.querySelector("input");
    if (!input) {
      box.querySelector(".school-actions button").focus();
      // The list may have an encrypted link by now for a school that was
      // chosen with one that is not.
      if (isPlain(school.links?.[0]))
        load().then(
          (list) => {
            const known = list.find((s) => s.name === school.name);
            if (!known || isPlain(known.links[0]) || !box.isConnected) return;
            choose(known);
            dialog(work);
          },
          () => {},
        );
      return;
    }
    const results = box.querySelector(".school-results");
    let turn = 0;
    input.oninput = async () => {
      const text = input.value.trim(),
        mine = ++turn;
      if (text.length < 2) return results.replaceChildren();
      const list = await load().catch(() => null);
      if (mine !== turn || !results.isConnected) return;
      offers = list ? find(list, text) : [];
      const pasted = isAddress(text) ? readLink(text) : null;
      if (pasted?.links)
        offers.unshift({ name: hostOf(pasted.links[0]), links: pasted.links });
      results.innerHTML =
        offers
          .map((s, n) =>
            button(
              "pick",
              "library",
              "<strong>" +
                E(s.name) +
                "</strong><small>" +
                (pasted?.links && !n
                  ? T("使用你貼上的網址：{0}", E(s.links[0].replace("$@", "…")))
                  : E(hostOf(s.links[0]))) +
                "</small>",
              "school-offer",
              n,
            ),
          )
          .join("") +
          (pasted?.cut
            ? "<small>" +
              T("網址裡可能只在這次登入有效的部分已經去掉，不會儲存。") +
              "</small>"
            : "") ||
        "<p>" +
          (!list
            ? T("目前無法載入學校清單，請確認網路。")
            : pasted?.direct
              ? T(
                  "這是出版社本身的網址。如果你就是這樣看到全文的，請按下面的「直接到出版社網站」。",
                )
              : isAddress(text)
                ? T(
                    "這個網址看不出登入方式。請先從圖書館網站打開一篇 IEEE 論文，登入後再複製那一頁的網址。",
                  )
                : T(
                    "清單裡找不到這間學校。請從圖書館網站打開一篇 IEEE 論文，登入後把那一頁的網址貼到上面。",
                  )) +
          "</p>";
    };
    input.focus();
    load().catch(() => {});
  }
  function search() {
    return (
      "<p>" +
      T(
        "IEEE 等出版社的論文，常常要用學校帳號登入才能看全文。設定一次後，按論文旁的「學校圖書館」，就會先帶你到學校的登入頁，再打開那篇論文。",
      ) +
      '</p><label class="shelf-field">' +
      T("學校的英文名稱，或圖書館的網址") +
      '<input type="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' +
      T("例如 Stanford University") +
      '"></label><div class="school-results" aria-live="polite"></div><div class="school-other"><p>' +
      T("學校不用另外登入，或想在 IEEE 網站自己選學校，也可以：") +
      "</p>" +
      button("direct", "external-link", T("直接到出版社網站")) +
      "</div><small>" +
      T("帳號和密碼只在學校或出版社的網頁輸入，這個網站看不到，也不會儲存。") +
      "</small>"
    );
  }
  function chosen(school, work) {
    const many = school.links?.length > 1,
      plain = isPlain(linkOf(school)),
      next = many && school.links[((school.at || 0) + 1) % school.links.length],
      another = button(
        "next",
        "link-2",
        plain && !isPlain(next) ? T("改用加密連結試試") : T("改用另一個連結"),
      );
    return (
      '<div class="school-now">' +
      I("library") +
      "<div><strong>" +
      (school.direct ? T("直接到出版社網站") : E(school.name)) +
      "</strong><small>" +
      (school.direct
        ? T(
            "在 IEEE 網站可以按「Institutional Sign In」（機構登入），再選學校。",
          )
        : E(hostOf(linkOf(school)))) +
      "</small></div></div>" +
      (plain
        ? '<p class="school-plain">' +
          T(
            "這個學校連結沒有加密（網址是 http 開頭）。同一個網路上的人可能看得到你要讀哪篇論文，也可能換成假的登入頁。輸入密碼前，請確認登入頁的網址是 https 開頭。",
          ) +
          "</p>"
        : "") +
      '<div class="school-actions">' +
      (plain && !school.agreed
        ? button("agree", "external-link", T("仍要打開"))
        : button(
            "open",
            "external-link",
            work ? T("打開這篇論文") : T("打開一篇 IEEE 論文試試"),
            "green",
          )) +
      button("change", "search", T("更換學校")) +
      button("remove", "x", T("移除"), "danger-text") +
      "</div>" +
      (many
        ? '<div class="school-other"><p>' +
          T(
            "打不開登入頁嗎？這間學校有 {0} 個連結，目前用第 {1} 個。都打不開時，請按「更換學校」，貼上你從圖書館網站打開 IEEE 論文後的網址。",
            school.links.length,
            (school.at || 0) + 1,
          ) +
          "</p>" +
          another +
          "</div>"
        : school.direct
          ? ""
          : '<div class="school-other"><p>' +
            T(
              "打不開登入頁嗎？請按「更換學校」，貼上你從圖書館網站打開 IEEE 論文後的網址。",
            ) +
            "</p></div>") +
      "<small>" +
      T("看到論文後，請先在出版社網站下載 PDF，再回到這裡按「匯入 PDF」。") +
      "</small>"
    );
  }

  return {
    through,
    readLink,
    find,
    current,
    ready,
    open,
    searchIEEE,
    dialog,
  };
})();
