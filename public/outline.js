// A section points into the original page string. Page ids and character offsets are also
// used by notes, saved quotes and Gemini citations, so indexing never rewrites that string.
const PaperOutline = (() => {
  const version = 4;
  const tidy = (s) => s.replace(/\s+/g, " ").trim();
  const compact = (s) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\p{P}\p{Z}\s]/gu, "");
  const common =
    /^(?:abstract|summary|introduction|overview|background(?: and motivation)?|context|motivation|theoretical (?:background|framework)|related (?:work|research|literature)|literature review|prior work|previous (?:work|research)|previous studies|aims?|objectives?|purpose|hypothes[ie]s|research (?:questions?|design|methods?|methodology|objectives?)|methods?(?: and materials)?|methodology|materials? and methods?|materials?|data and methods|participants?(?: and (?:design|procedure|methods))?|subjects?|sample|data collection|data analysis|statistical analys[ei]s|apparatus|design(?: and procedure)?|experimental (?:design|setup|procedure|methods?)|stimuli|tasks?|measures?|procedure|protocol|implementation|approach|analysis|results?(?: and discussion)?|findings|experiments?|study [1-9]|evaluation|qualitative results|quantitative results|(?:general )?discussion|design implications|implications|limitations?(?: and future (?:work|research|directions))?|future (?:work|directions|research)|conclusions?(?: and future work)?|acknowledg[e]?ments?|funding|data availability|conflicts? of interest|references|bibliography|appendi(?:x|ces)(?: [a-z0-9])?|摘要|前言|緒論|引言|研究背景|研究動機|研究目的|研究問題|文獻(?:探討|回顧)|相關(?:研究|工作)|方法|研究方法|實驗(?:設計|方法|流程)|研究設計|受試者|參與者|資料分析|結果|研究結果|實驗結果|討論|結果與討論|結論(?:與建議)?|研究限制|未來研究|致謝|參考文獻|附錄|绪论|研究动机|研究问题|文献(?:探讨|回顾)|相关(?:研究|工作)|实验(?:设计|方法|流程)|研究设计|受试者|参与者|资料分析|结果|研究结果|实验结果|讨论|结果与讨论|结论|研究限制|未来研究|致谢|参考文献|附录)$/iu;
  const inline =
    /^(abstract|summary|introduction|background|methods?|methodology|results|discussion|conclusions?|references|摘\s*要|前言|研究方法|結論|結論與建議|參考文獻)(?:\s*[:：—–−.．。-]\s*|\s+(?=[A-Z“(]))/iu;
  const prefix =
    /^((?:\d{1,2}(?:\.\d{1,2}){0,4}|[IVXLCDM]{1,7}(?=[.)、．\s])|[A-Z](?=[.)]))[.)、．]?(?:\s+|(?=[A-Z\u3400-\u9fff]))|第[一二三四五六七八九十百零0-9]+[章節节]\s*|[一二三四五六七八九十]+、\s*|[（(][一二三四五六七八九十]+[）)]\s*)/u;
  const strip = (s) => s.replace(prefix, "").trim();
  const key = (s) => compact(strip(s));
  function level(title) {
    const pre = title.match(prefix)?.[1] || "";
    if (/^\d/.test(pre))
      return Math.min(4, pre.replace(/\D+$/, "").split(".").length - 1);
    return /^(?:[A-Z][.)]|[（(]|第.+[節节])/.test(pre) ? 1 : 0;
  }
  function locate(lines, text) {
    let cursor = 0;
    for (const l of lines) {
      const part = l.t.replace(/-$/, "");
      if (!part) continue;
      const start = text.indexOf(part, cursor);
      if (start < 0) continue;
      l.s = start;
      cursor = start + part.length;
    }
    return { text, lines: lines.filter((l) => l.s != null) };
  }
  function pageData(items, box = [0, 0, 0, 0], existing) {
    const text =
      existing ??
      tidy(
        items
          .map((x) => (x.str || "") + (x.hasEOL ? "\n" : " "))
          .join("")
          .replace(/-\n/g, ""),
      );
    let line = null;
    const lines = [];
    const push = () => {
      if (line && (line.t = tidy(line.t))) lines.push(line);
      line = null;
    };
    for (const item of items) {
      const word = item.str?.trim();
      if (word) {
        const m = item.transform,
          size = Math.abs(item.height || m?.[3] || 0),
          y = m?.[5],
          x = m?.[4];
        if (
          line &&
          y != null &&
          (Math.abs(y - line.baseline) > Math.max(2, size * 0.52) ||
            x < line.x - 6 ||
            x - line.end > Math.max(32, size * 4))
        )
          push();
        if (!line)
          line = {
            t: "",
            size,
            font: item.fontName,
            x,
            baseline: y,
            y:
              box[3] > box[1] && y != null
                ? Math.max(
                    0,
                    Math.min(1, (box[3] - y - size) / (box[3] - box[1])),
                  )
                : null,
          };
        if (
          line.t &&
          !line.change &&
          line.font !== item.fontName &&
          word.length > 2
        )
          line.change = line.t.length;
        line.t += (line.t ? " " : "") + word;
        line.end = x + (item.width || 0);
      }
      if (item.hasEOL) push();
    }
    push();
    return locate(lines, text);
  }
  function plain(raw, saved = tidy(raw)) {
    const lines = [];
    let blank = false;
    for (const line of raw.split(/\r?\n/)) {
      const t = tidy(line);
      if (!t) {
        blank = true;
        continue;
      }
      lines.push({ t, y: null, size: 0, blankBefore: blank });
      blank = false;
    }
    return locate(lines, saved);
  }
  function stats(pages) {
    const sizes = new Map(),
      fonts = new Map(),
      edges = new Map();
    const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
    for (const { lines } of pages) {
      const edge = new Set();
      for (const l of lines) {
        add(sizes, Math.round(l.size * 2) / 2, l.t.length);
        add(fonts, l.font, l.t.length);
        if (l.y != null && (l.y < 0.086 || l.y > 0.91))
          edge.add(compact(l.t.replace(/\d+/g, "")));
      }
      for (const k of edge) add(edges, k, 1);
    }
    const most = (m) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { size: most(sizes) || 0, font: most(fonts), edges };
  }
  function detect(pages) {
    const body = stats(pages);
    const found = [];
    let references = false;
    pages.forEach(({ lines, text }, i) => {
      const contents =
        lines.filter((l) => /[.…·]{2,}\s*\d+$/.test(l.t)).length >= 3;
      if (contents) return;
      for (const [n, l] of lines.entries()) {
        let title = l.t;
        if (
          l.y != null &&
          (l.y < 0.086 || l.y > 0.91) &&
          body.edges.get(compact(title.replace(/\d+/g, ""))) > 1
        )
          continue;
        if (
          /\.{2,}|…{2,}/.test(title.slice(0, 80)) ||
          /^(\[?\d{4}\]?[\s.])|(?:^doi\b|^https?:|@|©)/i.test(
            title.slice(0, 70),
          )
        )
          continue;
        const number = title.match(prefix)?.[0] || "";
        let name = strip(title);
        const front = name.match(inline);
        const first = front?.[1];
        const rest = first && name.substring(first.length);
        // Inline abstracts and run-in headings usually have a dash, colon or a font change.
        if (
          first &&
          (/^\s*[:：.—–−．。-]/.test(rest) ||
            l.change === number.length + first.length ||
            (/^(abstract|summary|摘\s*要)$/i.test(first) &&
              i < 2 &&
              /^\s+[\p{Lu}“(\u3400-\u9fff]/u.test(rest)))
        ) {
          title = number + first;
          name = first;
        } else if (
          l.change &&
          l.change <= 82 &&
          /[.:：]$/.test(title.slice(0, l.change)) &&
          l.font !== body.font
        ) {
          title = title.slice(0, l.change);
          name = strip(title);
        }
        name = name.replace(/[:：.。]$/, "").trim();
        const norm = name.replace(
          /([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/gu,
          "$1",
        );
        const known = common.test(norm);
        const big = body.size > 0 && l.size >= body.size * 1.1;
        const styled =
          (l.font && l.font !== body.font && l.size >= body.size * 0.97) || big;
        const caps =
          /^[\p{Lu}\s&:,/\d’'()\-]{4,}$/u.test(name) && /\p{Lu}{2}/u.test(name);
        const terse =
          name.length <= 88 &&
          name.split(/\s+/).length <= 12 &&
          /[\p{L}]{2}/u.test(name);
        if (
          (!known && !terse) ||
          /^(?:fig(?:ure)?\.?|table|scheme|algorithm|equation|box|圖|表)\s*\d/i.test(
            name,
          )
        )
          continue;
        if (!known) {
          if (
            references ||
            (!i && !number && !found.length && n < 5) ||
            /[.?!。;；,，]$|[,;]\s|\(\d{4}\)|\b(?:et al|pp|vol)\.|^www\./i.test(
              title,
            ) ||
            /^(?:and|or|of|as|from|with|to|for|in|by|at|using|on|we|the)\s/.test(
              name,
            ) ||
            !/^[\p{Lu}\p{Lt}\u3400-\u9fff]/u.test(name) ||
            (l.size && body.size && l.size < body.size * 0.94)
          )
            continue;
          if (number) {
            if (
              !styled &&
              !caps &&
              ((/^\d+[.)]\s/.test(number) && name.split(" ").length > 7) ||
                /^(\d+\s+)(?:Hz|ms|cm|mm|participants|seconds|min|years)\b/i.test(
                  title,
                ))
            )
              continue;
          } else if (!caps && !styled) continue;
          if (
            !number &&
            !big &&
            !caps &&
            !l.change &&
            /[.?:]\s|\d{3,}|\b(?:university|college|institute|copyright|department)\b/i.test(
              name,
            )
          )
            continue;
          if (!number && l.y != null && (l.y > 0.94 || l.y < 0.035)) continue;
        }
        if (/^(references|bibliography|參考文獻|参考文献)$/i.test(norm))
          references = true;
        if (/^(appendix|appendices|附錄|附录)/i.test(norm)) references = false;
        const s = l.s;
        if (text.slice(s, s + title.length) !== title) continue;
        const depth = number
          ? level(title)
          : /^(?:participants|materials|procedure|stimuli|measures|apparatus|data (?:analysis|collection)|statistical analysis|受試者|參與者|資料分析)$/i.test(
                norm,
              )
            ? 1
            : 0;
        found.push({ title, i, s, e: s + title.length, depth, y: l.y });
      }
    });
    return frontHeading(pages, found).sort((a, b) => a.i - b.i || a.s - b.s);
  }
  // Some publishers position the end of the byline and ABSTRACT on the same
  // baseline. PDF.js can deliver both (even the first sentence) as one item.
  function frontHeading(pages, rows) {
    for (const [i, p] of pages.slice(0, 2).entries()) {
      const maybe = rows.find(
        (r) => r.i === i && /^(?:abstract|摘要)$/i.test(key(r.title)),
      );
      if (maybe?.s >= 0 && maybe.e > maybe.s) break;
      const re =
        /(?:\babstract\b|\ba(?:\s+b\s+s\s+t\s+r\s+a\s+c\s+t)\b|摘\s*要|(?<=[\p{Ll}\d])Abstract(?=\s*[:：—.–-]))/giu;
      const text = p.text.slice(0, 4800);
      for (const m of text.matchAll(re)) {
        const s = m.index,
          e = s + m[0].length,
          after = text.slice(e);
        const line = p.lines.find((l) => l.s <= s && s < l.s + l.t.length);
        const startsLine = s === line?.s;
        const byline =
          /(@|university|college|department|institute|laboratory|[A-Z][\p{Ll}]+\s+[A-Z][\p{Ll}]+|大學|研究所)/u.test(
            text.slice(Math.max(0, s - 450), s),
          );
        const punct = /^\s*[:：—–.。-]/.test(after);
        const separated = /\s/.test(m[0]) || m[0].startsWith("摘");
        if (
          !startsLine &&
          !punct &&
          !separated &&
          !(
            byline &&
            /^(?:Abstract|ABSTRACT)$/.test(m[0]) &&
            /^\s+[\p{Lu}“(\u3400-\u9fff]/u.test(after)
          )
        )
          continue;
        if (
          !punct &&
          !separated &&
          !byline &&
          line?.t.length > m[0].length &&
          /^\s+\p{Ll}/u.test(after)
        )
          continue;
        if (i > 0 && !startsLine && !punct) continue;
        const title = separated
          ? m[0].startsWith("摘")
            ? "摘要"
            : "Abstract"
          : m[0];
        rows = rows.filter(
          (r) => r !== maybe && !(r.i === i && r.s < e && r.e > s),
        );
        rows.push({ title, i, s, e, y: line?.y ?? null, depth: 0 });
        return rows;
      }
    }
    return rows;
  }

  // Find publisher boxes in PDF coordinates. A bare word such as "funding"
  // inside a sentence is not enough. Require a field label or a printed heading.
  const publicationLabel =
    /(?:special (?:collection|issue) editors?|(?:action|handling|academic|associate|guest|review) editors?|edited by|orcid(?:\s+i[dD]s?)?|acknowledg(?:e)?ments?|funding(?: sources?| information| statement)?|financial support|(?:open science |financial |author )?disclosures?(?: statement)?|(?:open access |creative commons )?licen[cs]e|open access statement|contact information|(?:author )?correspondence(?: information)?|corresponding authors?|authors?['’]? (?:notes?|contributions?|declarations?)|declaration of (?:competing|conflicting) interests?|conflicts? of interests?(?: statement)?|competing interests?|(?:research )?data (?:and (?:materials|code) )?availability(?: statement)?|致謝|致谢|利益衝突(?:聲明)?|利益冲突(?:声明)?|經費來源|資助聲明|通訊作者|聯絡資訊|開放取用授權)/iu;
  function publicationRanges(
    page,
    sections,
    i,
    breaks,
    from = 0,
    to = page.text.length,
  ) {
    const { text, lines } = page;
    const starts = new Map(lines.map((l) => [l.s, l]));
    const fields = [];
    const markers = new RegExp(
      "(?<![\\p{L}\\p{N}])(" + publicationLabel.source + ")(?=\\s|[:：—–]|$)",
      "giu",
    );
    for (const match of text.matchAll(markers)) {
      const s = match.index,
        after = s + match[0].length;
      if (s < from || s >= to) continue;
      const line = starts.get(s);
      const colon = text.slice(after, after + 8).match(/^\s*[:：—–]\s*/)?.[0];
      const alone =
        line &&
        line.t.replace(/[\s:：.。—–]+$/u, "").toLowerCase() ===
          match[0].toLowerCase();
      const before = text.slice(0, s).trimEnd();
      const addressed =
        /^correspondence$/i.test(match[0]) &&
        /^\s+(?:concerning (?:this|the) (?:article|paper|study|work) )?should be (?:addressed|sent) to\b/iu.test(
          text.slice(after, after + 120),
        ) &&
        /@/.test(text.slice(after, after + 640));
      if (!alone && !colon && !addressed) continue;
      if (
        !line &&
        before &&
        !/[.。!！?？;；/)\]\d]$/u.test(before) &&
        !/^(?:special |orcid|action editor|open (?:access|science)|contact information)/iu.test(
          match[0],
        )
      )
        continue;
      if (
        !alone &&
        /^(?:funding|licen[cs]e|disclosure|correspondence)$/iu.test(match[0]) &&
        !/^\p{Lu}/u.test(match[0]) &&
        before &&
        !/[.?!]$/u.test(before)
      )
        continue;
      fields.push({
        s,
        body: after + (colon?.length || 0),
        label: match[0],
        line,
      });
    }
    if (!fields.length) return [];
    const bounds = new Set(breaks);
    const chapters = sections.filter(
      (r) =>
        r.i === i &&
        r.s >= 0 &&
        !fields.some((f) => r.s >= f.s && r.s < f.body),
    );
    const result = [];
    for (const [n, f] of fields.entries()) {
      const next = fields[n + 1]?.s ?? to;
      let e = Math.min(next, to);
      for (const row of chapters) {
        if (
          row.s >= f.body &&
          row.s < e &&
          !/^(?:email|e-mail|the (?:study|data|preregistered))\b/i.test(
            row.title,
          )
        )
          e = row.s;
      }
      const raw = text.slice(f.body, e);
      // These often terminate a floating first-page box, even if the next
      // line is in another column, in the middle of a body sentence.
      const contact = /contact|correspond|通訊|聯絡/i.test(f.label);
      const mail =
        contact &&
        raw.match(
          /[\w.+-]+@\s*[\w-]+(?:\s*\.[\w-]+)*\s*\.[A-Za-z]{2,12}\b[.)]?/,
        );
      const identifiers = /^orcid/i.test(f.label);
      const links = /open science|availability/i.test(f.label);
      const license = /licen[cs]e|open access/i.test(f.label);
      const endings = identifiers
        ? [...raw.matchAll(/\d{4}[-–]\d{4}[-–]\d{4}[-–]\d{3}[\dX][.)]*/gi)]
        : links
          ? [...raw.matchAll(/https?:\/\/[^\s]+/gi)]
          : [];
      const last = endings.at(-1);
      const knownEnd =
        mail ||
        (last && (identifiers || /\b(?:available|osf\.io)\b/i.test(raw))
          ? last
          : null);
      if (knownEnd) e = f.body + knownEnd.index + knownEnd[0].length;
      else {
        // Stop at completed statements, not initials, wrapped addresses,
        // or individual lines of a licence. Never sweep up the rest of a page.
        for (const stop of raw.matchAll(
          /[。！？]|[.!?](?:[”’"')\]]*)(?=\s|$)/gu,
        )) {
          const end = stop.index + stop[0].length;
          const left = raw.slice(0, end),
            right = raw.slice(end).trimStart();
          if (
            !right ||
            /(?:\b[A-Z]|\bet al|\be\.g|\bi\.e|\bDr|\bProf|\bSt|\bNo|\bMr|\bMs|\bJr)\.$/.test(
              left,
            )
          )
            continue;
          if (contact && /^(?:e-?mail|tel|fax)\b/i.test(right)) continue;
          if (
            license &&
            /^(?:this (?:licen[cs]e|article|work)|the (?:licen[cs]e|author|images|original)|no derivative|you (?:may|must|are)|to view|https?:|creative commons|use,|any (?:use|reproduction)|if (?:you|material)|provided )/i.test(
              right,
            )
          )
            continue;
          if (
            /^(?:(?:the )?(?:funders? (?:had|did|were)|authors? (?:declare|disclose|thank|report|acknowledge)|(?:data|materials|study materials|preregistered design|code|datasets?) (?:are|is) (?:publicly )?available)\b|we (?:also )?(?:thank|acknowledge)|this (?:study|research|work) was (?:funded|supported))/i.test(
              right,
            )
          )
            continue;
          e = f.body + end;
          break;
        }
        // When an unpunctuated block has no reliable end, use typography
        // and blank lines. Preserve lowercase continuations within a field.
        for (const l of lines) {
          if (l.s <= f.body || l.s >= e || !bounds.has(l.s)) continue;
          const prefix = text.slice(f.body, l.s).trimEnd();
          if (!prefix || /[,;:，；：-]$/u.test(prefix)) continue;
          if (
            (f.line?.size && l.size > f.line.size * 1.16) ||
            (l.blankBefore &&
              /^(?:we |our |in (?:this|the) |these |participants? |results? |the present )/i.test(
                l.t,
              ))
          ) {
            e = l.s;
            break;
          }
        }
      }
      e = f.s + text.slice(f.s, e).trimEnd().length;
      if (e > f.s) result.push({ s: f.s, e });
    }
    return result;
  }
  function bodySections(sections, layouts) {
    return sections.filter(
      (h) =>
        [h.i, h.s, h.e].every(Number.isInteger) &&
        !layouts?.[h.i]?.publication?.some((r) => r.s <= h.s && h.s < r.e),
    );
  }

  function layoutFor(p, i, sections) {
    const { lines, text } = p;
    const front =
      i === 0
        ? sections.find(
            (r) =>
              r.i === 0 &&
              r.s >= 0 &&
              /^(abstract|摘要|summary)$/i.test(key(r.title)),
          )?.s || 0
        : 0;
    const breaks = new Set();
    const gaps = [];
    const widths = [];
    for (let n = 1; n < lines.length; n++) {
      const a = lines[n - 1],
        b = lines[n],
        dy = a.baseline - b.baseline;
      if (a.s < front || !a.size || !b.size) continue;
      if (dy > a.size * 0.65 && dy < a.size * 2.3) gaps.push(dy / a.size);
      if (a.end > a.x) widths.push(a.end - a.x);
    }
    const quant = (a, f) => a.sort((x, y) => x - y)[Math.floor(a.length * f)];
    const gap = Math.min(1.65, quant(gaps, 0.4) || 1.22),
      width = quant(widths, 0.8) || 0;
    for (let n = 1; n < lines.length; n++) {
      const prev = lines[n - 1],
        line = lines[n],
        s = line.s;
      if (!s || !/\s/.test(text[s - 1])) continue;
      if (s < front) {
        // Keep title, author and affiliation lines distinct, without retyping them.
        breaks.add(s);
        continue;
      }
      if (line.blankBefore) {
        breaks.add(s);
        continue;
      }
      const dy = prev.baseline - line.baseline;
      const em = Math.max(1, line.size || prev.size || 0);
      const dx = line.x - prev.x;
      const end = /[.!?。！？:：][”’"')\]）\d]*$/u.test(prev.t);
      const short = width > em * 10 && prev.end - prev.x < width * 0.79;
      const indent = dx > em * 0.65 && dx < em * 4.6 && dy > 0;
      const largeGap = dy > Math.max(gap * 1.28, 1.52) * em;
      const list = /^(?:[●•▪◦‣]|[(（]\d{1,2}[)）]|\[\d+\])\s*/.test(line.t);
      const keyLine =
        /^(?:key\s*words?|index terms|關鍵字|關鍵詞|关键词|作者簡介|corresponding author)(?:\s*[:：—–-]|\s*$)/i.test(
          line.t,
        );
      if (
        largeGap ||
        (indent && (end || dx > 1.2 * em)) ||
        (end && (short || dy < 0 || Math.abs(dx) > em * 6)) ||
        list ||
        keyLine ||
        (line.size &&
          prev.size &&
          Math.abs(line.size - prev.size) > em * 0.2 &&
          prev.t.length > 3)
      )
        breaks.add(s);
    }
    for (const m of text.matchAll(
      /(?:^|\s)(?:Keywords?|Key words|Index Terms|關鍵詞|關鍵字|关键词)\s*[:：—–-]/g,
    )) {
      const start = m.index + m[0].length - m[0].trimStart().length;
      if (start > 0) breaks.add(start);
    }
    const publication = publicationRanges(p, sections, i, breaks);
    return {
      front,
      breaks: [...breaks].sort((a, b) => a - b),
      ...(publication.length ? { publication } : {}),
    };
  }

  // Use the PDF's own title as the visible h1 when the metadata repeats it.
  // No source characters are dropped, even for a title spanning two lines.
  function frontTitleEnd(paper) {
    const page = paper.parts[0]?.[1],
      layout = paper.layouts?.[0];
    if (!layout?.front || !page || !paper.title) return 0;
    const title = compact(paper.title);
    if (!title) return 0;
    for (const cut of [...layout.breaks, layout.front]) {
      if (cut > layout.front) break;
      const prefix = compact(page.slice(0, cut));
      if (prefix === title) {
        if (paper.sections?.some((r) => r.i === 0 && r.s >= 0 && r.s < cut))
          return 0;
        return cut;
      }
      if (prefix.length > title.length) break;
    }
    return 0;
  }

  function combine(rows) {
    const result = [];
    const seen = new Set();
    for (const row of rows.sort(
      (a, b) => a.i - b.i || a.s - b.s || (a.y || 0) - (b.y || 0),
    )) {
      const id = row.i + "|" + row.s + "|" + key(row.title);
      const last = result.at(-1);
      if (
        seen.has(id) ||
        (last && row.i === last.i && row.s >= 0 && row.s < last.e)
      )
        continue;
      seen.add(id);
      result.push(row);
    }
    return result;
  }
  async function index(reader, pages) {
    let found = detect(pages);
    let tree;
    try {
      tree = await reader?.getOutline();
    } catch {}
    // Use the PDF's hierarchy and explicit destinations, including named destinations.
    const native = [];
    let visited = 0;
    async function walk(items, depth = 0) {
      if (!Array.isArray(items) || depth > 8) return;
      for (const item of items) {
        if (++visited > 1200) return;
        try {
          const title = tidy(item.title || "").slice(0, 180);
          const dest =
            typeof item.dest === "string"
              ? await reader.getDestination(item.dest)
              : item.dest;
          if (
            title &&
            dest?.[0] != null &&
            !item.url &&
            !/^(page\s*)?\d+$/i.test(title)
          ) {
            const i = Number.isInteger(dest[0])
              ? dest[0]
              : await reader.getPageIndex(dest[0]);
            const p = pages[i];
            if (p) {
              const match = found.find(
                (x) => x.i === i && key(x.title) === key(title),
              );
              if (match) match.depth = depth;
              else {
                const line = p.lines.find((l) => key(l.t) === key(title));
                let s = line?.s ?? -1,
                  e = s < 0 ? -1 : s + line.t.length,
                  y = line?.y ?? null;
                if (
                  y === null &&
                  ["XYZ", "FitH", "FitBH"].includes(dest[1]?.name)
                ) {
                  const top = dest[dest[1].name === "XYZ" ? 3 : 2];
                  const box = p.box;
                  if (Number.isFinite(top) && box?.[3] > box[1])
                    y = Math.max(
                      0,
                      Math.min(1, (box[3] - top) / (box[3] - box[1])),
                    );
                }
                if (s < 0 && y != null) {
                  const close = p.lines
                    .filter((l) => l.y != null)
                    .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
                  if (close) s = e = close.s;
                }
                native.push({ title, i, s, e, depth: Math.min(depth, 4), y });
              }
            }
          }
        } catch {}
        await walk(item.items, depth + 1);
      }
    }
    await walk(tree);
    return combine([...native, ...found]);
  }
  // Keep printed folios and running heads out of the paragraph stream without
  // changing the source strings used for citations, highlights or search.
  function pageLayouts(pages, sections) {
    const { edges } = stats(pages);
    return pages.map((p, i) => {
      const result = layoutFor(p, i, sections);
      const lines = p.lines;
      const running = (l) => {
        if (l.y == null || (l.y > 0.092 && l.y < 0.9) || l.t.length > 155)
          return false;
        if (sections.some((h) => h.i === i && h.s === l.s && h.e > h.s))
          return false;
        const label = compact(l.t.replace(/\d+/g, ""));
        const folio =
          /^(?:page\s*)?[–—-]?\s*\d{1,4}(?:\s*(?:of|\/)\s*\d+)?\s*[–—-]?$/i.test(
            l.t,
          );
        return folio || (!!label && edges.get(label) > 1);
      };
      let a = 0,
        b = lines.length - 1;
      while (a <= b && running(lines[a])) a++;
      while (a <= b && running(lines[b])) b--;
      if (a > b) return result;
      if (a && !p.text.slice(0, lines[0].s).trim()) result.start = lines[a].s;
      if (
        b + 1 < lines.length &&
        !p.text.slice(lines.at(-1).s + lines.at(-1).t.length).trim()
      )
        result.end = lines[b + 1].s;
      const first = lines[a],
        last = lines[b];
      const body = lines
        .slice(a, b + 1)
        .filter((l) => l.end - l.x > l.size * 10);
      if (body.length >= 4) {
        const widths = body.map((l) => l.end - l.x).sort((x, y) => x - y);
        const width = widths[Math.floor(widths.length * 0.8)];
        const dx = first.x - lines[a + 1].x;
        result.indented = dx > first.size * 0.72 && dx < first.size * 4;
        result.fullLast = last.end - last.x > width * 0.91;
        result.shortLast = last.end - last.x < width * 0.58;
      }
      return result;
    });
  }

  async function read(reader, parts, progress) {
    const pages = [];
    for (let i = 0; i < reader.numPages; i++) {
      progress?.(i);
      const p = await reader.getPage(i + 1);
      const data = pageData(
        (await p.getTextContent()).items,
        p.view,
        parts?.[i]?.[1],
      );
      data.box = p.view;
      pages.push(data);
    }
    progress?.(reader.numPages);
    const sections = await index(reader, pages);
    const layouts = pageLayouts(pages, sections);
    return {
      sections: bodySections(sections, layouts),
      layouts,
      parts: parts ?? pages.map((p, i) => ["Page " + (i + 1), p.text, ""]),
    };
  }
  function ocr(prior, i, raw) {
    const fresh = detect([plain(raw)]).map((row) => ({ ...row, i }));
    return combine([
      ...(prior || []).filter(
        (r) => r.i !== i || !fresh.some((x) => key(r.title) === key(x.title)),
      ),
      ...fresh,
    ]);
  }
  return {
    version,
    pageData,
    plain,
    detect,
    index,
    read,
    ocr,
    layoutFor,
    pageLayouts,
    bodySections,
    frontTitleEnd,
  };
})();
