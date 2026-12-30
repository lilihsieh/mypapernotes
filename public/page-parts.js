// Tells what the lines of a page are. The text of an article runs on through
// columns and pages, while figures, tables, footnotes and publication details
// only stand where there was room for them on the paper.
const PageParts = (() => {
  const close = (a, b, d) => Math.abs(a - b) <= d;
  // The value that carries the most weight.
  function most(pairs) {
    const all = new Map();
    for (const [key, n] of pairs) all.set(key, (all.get(key) || 0) + n);
    return [...all].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  const at = (list, share) =>
    [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * share)];
  const bare = (s) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\p{P}\p{Z}\p{N}\s]/gu, "");
  const low = /^[\p{Ll},;)）、，；]/u;
  const spoken = (t) => t.match(/\p{L}{3,}/gu)?.join("").length || 0;
  // Words, and not only signs with single letters.
  const wordy = (t) => {
    const signs = t.replace(/\s/g, "");
    return (
      (t.match(/(?<!\p{L})\p{Ll}{3,}/gu)?.length > 1 &&
        spoken(t) > signs.length * 0.5) ||
      t.match(/\p{Script=Han}/gu)?.length > 5
    );
  };
  const named =
    /\b(?:exp|log|max|min|arg|argmax|argmin|softmax|sigmoid|tanh|diag|rank|with|where|such|that|otherwise|if|for|and|sin|cos|var|cov|attention|concat|multihead|head|relu|loss|total|error|effect|subjects|between|within|treatment|model)\b/gi;
  // "¼" is what some publishers' fonts give for "=".
  const equals = /[=≠∝≈≃≤≥≪≫∼≡←→↦⇒⇔∑∏∫√¼]|:=/u;
  const numbered = /[(（]\s*[A-Z]?\.?\d{1,3}(?:\.\d+)?[a-z]?\s*[)）]\s*$/u;
  const rootBar = /(?:ffi|ﬃ){2,}/gu;
  const maths = (t) => {
    const rest = t
      .replace(named, "")
      .replace(/\p{L}+(?=\s?\()/gu, "")
      // "PPMI = …" and the bar of a root, which some fonts draw with letters.
      .replace(/^\s*\p{Lu}{2,6}(?!\p{L})/u, "")
      .replace(rootBar, "");
    return equals.test(t)
      ? !/\p{L}{4}|\p{Script=Han}/u.test(rest)
      : /[[\](){}|+−·×]/u.test(t) &&
          t.length > 9 &&
          !/\p{L}{3}|\p{Script=Han}/u.test(rest) &&
          rest.match(/\p{L}/gu)?.length > 2;
  };
  const han = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u;
  // The number of a note can stand behind the full stop, but "0.5" has none. An
  // address such as "doi.org/10.1016/j.cell.2014.10.058" is an end as well.
  const ended =
    /(?:[!?。！？:：]|\.(?!\d)|(?<=[\p{L})\]”’"'%])\.)[”’"')\]）\d\s]*(?:[”’"]\s*[(（[][^()（）[\]]{1,60}[)）\]][.。]?\s*)?$|(?:https?\s?:|\bdoi\b|www\.|[$€£]\d|\b10\.\d{4,}\/|\borg\/)\S*(?:\s\S+)?\.\d+\s*$|\d{4}[./-]\d{1,2}[./-]\d{1,2}[)\]]?\s*$/iu;

  // "Dodson et al." above "demonstrate that …" is no end.
  const shortened =
    /(?:^|[\s(（[])(?:et al|e\.\s?g|i\.\s?e|vs|cf|figs?|eqs?|refs?|dr|prof|approx|ca)\.\s*$/i;

  // Wiley prints "F I G U R E 1" and "T A B L E 1" with wide letters.
  const caption =
    /^(?:(?:supplementary|extended data|appendix|online)\s+)?(?:(?:fig(?:ure)?s?\.?|f ?i ?g ?u ?r ?e|table|t ?a ?b ?l ?e|tab\.|scheme|algorithm|alg\.|listing|exhibit|plate)\s*(?:[A-Z]{1,2}[-.]?)?(?:\d{1,3}(?:[-–.]\d{1,2})*[a-z]?|[IVX]{1,5})(?![\p{L}\d])|(?:附[錄录]?)?[圖图表][表]?\s*(?:[\d一二三四五六七八九十]{1,3}(?:[-–.]\d{1,2})*|[(（][\d一二三四五六七八九十]{1,3}[)）])|(?:figure|table)(?=:\s+\p{L}))/iu;
  const tabular =
    /^(?:table|t ?a ?b ?l ?e|tab\.|algorithm|alg\.|listing|(?:附[錄录]?)?[圖图]?表)/i;
  const attached =
    /^(?:source (?:data|code)|(?:figure|table) supplement|the online version of this article includes|supplementary (?:file|figure|table|data)|additional file|video \d|doi\b|https?:\/\/)/i;
  // Where a figure comes from, below its title.
  const origin =
    /^[（(]?\s*(?:[資资]料[來来]源|[資资]料出[處处]|[圖图]片[來来]源|出[處处]|[來来]源|[資资]料整理|附?[註注]|[說说]明|sources?|notes?)\s*[:：]/iu;
  const about =
    /^\s*(?:[,;)），；]|、\s*[圖图表]|(?:and|or|to|in|of|on|for|we|is|are|was|were|has|have|can|also|below|above|shows?|showed|presents?|illustrates?|depicts?|gives?|lists?|reports?|summari[sz]es?|compares?|displays?|describes?|provides?|contains?|plots?|demonstrates?|indicates?|reveals?|suggests?)\b|(?:顯示|显示|說明|说明|所|呈現|呈现|為|为|是|即|則|则|中|的|之|可|列出|整理|及|與|与|和|至|到|或|也|亦))/iu;
  const marker =
    /^(?:\d{1,3}(?![\d:%,/–-]|\.\d|(?:st|nd|rd|th|ff?)\b)|[*∗⋆†‡§¶#]+|[(（]\d{1,2}[)）]|[①-⑳]|附?[註注]\s?\d{1,3}(?!\d|\s*[:：]))[.)]?\s*\S/u;
  const details =
    /permission to make|personal or classroom use|©|\(c\)\s*\d{4}|\bcopyright\b|licen[cs]ed under|creative commons|all rights reserved|manuscript received|\b(?:received|accepted|revised|published)(?: online)?:?\s+(?:on\s+)?(?:\d|[A-Z][a-z]+\.? \d)|proceedings of|\bconference on\b|\bissn\b|\bisbn\b|\bdoi\b|corresponding author|correspondence|e-?mail|@|equal contribution|contributed equally|work (?:was )?(?:done|performed|carried out) (?:while|during|at)|\b(?:is|are) with\b|arxiv:|preprint|obtaining reprints|open access|peer review|作者簡介|作者简介|通訊作者|通讯作者|收稿|接受日期|基金/iu;
  const provided =
    /included in the proceedings|open access to the proceedings|terms (?:and|&) conditions|terms of use|downloaded (?:from|by|on)|to cite this|full terms|repository|jstor|this content downloaded|see discussions, stats|researchgate|hal is a|author manuscript|published version|accepted version|resource cent(?:re|er) (?:is|remains)|hereby grants permission/iu;
  const boxed =
    /^[(（]?(?:edited by|reviewed by|review (?:began|ended)|\*?\s*correspondence|\*?\s*corresponding authors?|specialty section|citation|editor|received|accepted|published|copyright|open access|handling editor|academic editor|article history|article ?info|check for updates|to cite(?: this|(?=:))|how to cite)\b/i;
  // "A R T I C L E I N F O"
  const spaced = (t) =>
    /^(?:\S\s+){5,}\S$/u.test(t) ? t.replace(/\s/g, "") : t;
  // Dates, licences and offers of the publisher, wherever they stand.
  const notice =
    /^(?:[n■□▪●]\s)?(?:(?:©|\(c\)(?=\s*(?:\d{4}|the authors?\b|copyright\b)))\s*(?:\d{4}|\p{Lu}|the authors?|copyright|by )|copyright\s*(?:©|\(c\)|[:：]|\d{4}|the authors?)|(?:open access[.:]?\s+)?this (?:is an open[- ]access|(?:open[- ]access )?(?:article|work|paper) is (?:an open[- ]access|licen[cs]ed|distributed|made available|published (?:open access|with|under)))|springer nature (?:or its licensor|remains neutral)|publisher['’]s note|disclaimer\/publisher|reprints and permissions?|correspondence and requests for materials|content licen[cs]e\b|article history\b|(?:(?:accepted )?revision received|(?:original )?manuscript (?:received|accepted)|received|revised|submitted|accepted|(?:first )?published(?: online)?|available online)\s*[:：]?\s*(?:on\s+)?(?:\d{1,2}[\s./-]|\p{Lu}\p{L}+\.?\s+\d)|edited by [^.;]{3,80};\s*submitted|(?:citation|(?:please )?cite as|to cite|how to cite(?: this article)?)\s*[:：]|orcid(?:\s+i[dD]s?)?\b[^.]{0,60}https?:|(?:x|twitter)\s+\p{Lu}[^.@]{2,60}@\w|\((?:\p{L}+\.?\s){1,8}\d{4};\s*\d+(?:\([^)]*\))?[^)]{0,20}\)\s*doi\b|creative commons (?:cc\b|attribution|licen[cs]e)|(?:(?:submission|acceptance|publication) date|date (?:received|submitted|accepted|published))\s*[:：]|.{0,140}\barticle reuse guidelines\s*[:：]|[*∗※]?\s*[（(【［]?(?:(?:收稿|投稿|修回|修[訂订改]|接受|[錄录]用|刊登|出版|[網网][絡络路](?:出版|首發|首发))(?:日期|[時时][間间])|(?:基金|[資资]助)[項项]目|中[圖图]分[類类][號号]|文[獻献][標标][識识誌志][碼码]|文章[編编][號号]|(?:[論论]文|本文|[請请]|建[議议])?引用(?:格式|本文|方式)?|通[訊讯信](?:作者|地址)|[聯联][絡络系繫](?:人|作者|地址|方式)|[電电]子(?:[郵邮]件|信箱)|版[權权]所有)\s*[）)】］]?\s*[:：])/iu;
  const updates = /^\s*check for updates\s*$/i;
  // In some old files "ª" stands for "©".
  const publisher = /[©ª]\s*(?:19|20)\d\d|\bcopyright\b|\bpublished by\b/i;
  const offer =
    /publish your (?:work|research) (?:in|with) (?:this journal|us)|submit your (?:next )?(?:manuscript|article|paper|research)|ready to submit your|choose bmc and benefit/iu;
  // The address of a university or another institution: nearly all of its words
  // begin with a capital letter.
  const institution =
    /\b(?:universit\w*|universid\w*|department|institut\w*|school|facult\w*|hospital|college|cent(?:re|er)|laborator\w*|academy|clinic|ministry|polytechnic|politecnico)\b/iu;
  const postal = (t) => {
    const words = t.match(/\p{L}{4,}/gu) || [];
    return (
      institution.test(t) &&
      words.filter((w) => /^\p{Lu}/u.test(w)).length > words.length * 0.6
    );
  };
  // Papers in PubMed Central can be the manuscripts of their authors. They say so
  // in large letters above the title and along the side of every page.
  const manuscript = /^(?:(?:[\p{L}'-]+\s){0,4})?author manuscripts?$/iu;
  // The kind of an article stands above many titles.
  const genre =
    /^(?:(?:original|research|review|short|brief|technical|clinical|case|data|invited|regular|full|feature|empirical|systematic|scoping|mini|rapid|special|archival|priority)[\s-]*)*(?:articles?|papers?|reports?|communications?|stud(?:y|ies)|reviews?|notes?|letters?(?: to the editors?)?|trials?|commentar(?:y|ies)|editorials?|perspectives?|viewpoints?|opinions?|debate|protocol|correspondence|research)\s*[:：]?$/iu;

  // The school, the kind of the work and lines like "計畫編號：PMN11" stand on the
  // covers of theses and reports, often as large as the title.
  const covering = (t) => {
    const words = t.replace(/\s+/g, " ").trim(),
      signs = words.replace(/\s/g, "");
    return (
      /^(?:(?:the )?(?:department|college|school|institute|faculty|graduate (?:school|institute|program))\s+(?:of|for)\s.*|(?:\p{L}+\s){1,5}university(?: of \p{L}+(?:\s\p{L}+)?)?|(?:[\p{L}.]+\s){0,4}(?:thesis|dissertation|working paper|technical report)(?: (?:series|no\.?).*)?)$/iu.test(
        words,
      ) ||
      /^\p{Script=Han}{2,24}(?:大[學学]|[學学]院|研究院|研究所|[學学]系|[學学]程|[學学][會会]|研究中心|研究室|系|所|班)(?:[（(][^（()）]*[)）])?$/u.test(
        signs,
      ) ||
      /(?:[碩硕博學学]士(?:在[職职][專专]班)?(?:[學学]位)?[論论]文|(?:成果|研究|[結结][案項项题題]|期[末中]|[專专][題题]|[實实][驗验]|技[術术])[報报]告[書书]?|研[討讨][論论]文|工作[論论]文|[計计][畫划][書书])(?:[（(][^（()）]*[)）])?$/u.test(
        signs,
      ) ||
      (/^[\p{Script=Han}/／\s]{2,14}(?:[/／]\s?[\p{L}\s]{2,30})?[:：]/u.test(
        words,
      ) &&
        /(?:[計计][畫划]|[執执]行|[學学][門门號号]|研究生|[學学]生|指[導导]|教授|作者|[編编][號号]|日期|期[間间]|年度|主持人|[機机][構构]|[單单]位|系所)[^:：]{0,24}[:：]/u.test(
          words,
        )) ||
      /^中[華华]民[國国]\s?.{1,8}年/u.test(words)
    );
  };

  // The printed table of contents and the lists of figures and tables. The
  // outline beside the text does the same, so they go to the end of the paper.
  const index =
      /^(?:(?:[圖图表]|附[錄录]|章[節节])*目[錄录次]|[圖图表]{1,2}次|(?:tableof)?contents|listof(?:figures|tables|illustrations|abbreviations|figuresandtables))$/iu,
    leader = /(?:[.．·‧・∙⋅⋯…]\s?){4,}|(?:[⋯…]\s?){2,}/u,
    counted = /(?:(?:\D|^)\d{1,3}|(?:[\s.．·…]|^)[ivxl]{1,7})\s*$/iu;
  function guides(rows, before) {
    const own = rows.filter((r) => !r.edge && !r.hidden && !r.turned && r.t),
      dotted = (r) =>
        leader.test(r.t) &&
        /^\s*(?:\d{1,4}|[ivxlc]{1,7}|[壹貳贰參叁参肆伍陸陆柒捌玖拾]{1,3})?\s*$/iu.test(
          r.t.slice(r.t.search(leader)).replace(/^[.．·‧・∙⋅⋯…\s]+/u, ""),
        ),
      name = own.findIndex((r) => index.test(r.t.replace(/\s/g, ""))),
      right = Math.max(...own.map((r) => r.end)),
      // "7 Related Work" without dots, and its page number far away at the edge.
      page = (r) =>
        r &&
        /^(?:\d{1,4}|[ivxlc]{1,7})$/i.test(r.t.trim()) &&
        r.end > right - r.size * 1.5,
      far = (r, o) => r && page(o) && close(r.y, o.y, 2);
    let entry = dotted,
      all = own.filter(entry);
    if (all.length < (before || name >= 0 ? 2 : 4)) {
      if (name < 0 && !before) return false;
      entry = (r) =>
        dotted(r) || (counted.test(r.t) && r.end > right - r.size * 1.5);
      // The first chapter can begin right below them.
      const below = own.slice(name + 1),
        fits = below.map(
          (r, k) => entry(r) || far(r, below[k + 1]) || far(below[k - 1], r),
        ),
        end = fits.findIndex((_, k) => !fits.slice(k, k + 3).includes(true)),
        rest = end < 0 ? below : below.slice(0, end);
      all = rest.filter((_, k) => fits[k]);
      if (all.length < 3 || all.length < rest.length * 0.6) return false;
    }
    let last = own.indexOf(all.at(-1));
    while (far(own[last + 1], own[last + 2])) last += 2;
    const first = own.indexOf(all[0]),
      from = name >= 0 && name < first ? name : before ? 0 : first,
      whole = own.slice(from, last + 1);
    // A form with dots to write on is none.
    if (
      whole.filter((r, k) => entry(r) || page(r) || far(r, whole[k + 1]))
        .length <
      whole.length * 0.4
    )
      return false;
    whole.forEach((r, k) => {
      const p = whole[k - 1];
      r.kind = "info";
      r.guide =
        !p || entry(p) || page(p) || index.test(p.t.replace(/\s/g, ""))
          ? "new"
          : "more";
    });
    return own.length - last < 4;
  }

  const plainly =
    /^(?:\d{1,2}(?:\.\d{1,2})*\.?\s|[IVX]{1,5}\.\s|[A-Z]\.\s|第\s*.{1,4}?\s*[章節节編编篇]|[一二三四五六七八九十壹貳贰參叁参肆伍陸陆柒捌玖拾]{1,3}\s*[、.．]|(?:abstract|introduction|related work|background|methods?|results?|discussion|conclusions?|references|acknowledg\w*|appendi\w+|abbreviations?)\b|(?:摘\s*要|前\s*言|引\s*言|[緒绪]\s*[論论]|[結结]\s*[論论語语]|[參参]考文[獻献]|附\s*[錄录]\s*(?:[一二三四五六七八九十]{1,3}|\d{1,2}|[A-Z])?)(?=[\s:：(（]|$))/iu;

  // The number in front of a heading.
  const counting =
    /^(?:(?:\d[\d.]*|[A-Z](?:\.\d+)*\.?|[IVXLC]{1,6}\.?)\s+|第\s*.{1,4}?\s*[章節节編编篇]\s*|[一二三四五六七八九十壹貳贰參叁参肆伍陸陆柒捌玖拾]{1,3}\s*[、.．]\s*|[（(]\s*[一二三四五六七八九十]{1,3}\s*[）)]\s*|[\d０-９]{1,2}[、．.]?\s*(?=\p{Script=Han}))/u;
  // Small capitals come in pieces, as in "7 R EFERENCES".
  const called = (title, names) =>
    [title, title.replace(counting, "")]
      .flatMap(PaperOutline.namesOf)
      .map((t) => t.replace(/^[*∗]\s*/u, ""))
      .some((t) => names.test(t) || names.test(t.replace(/\s/g, "")));

  const { sources } = PaperOutline;

  // Large signs hang from above their line: sums, roots and tall brackets.
  const hanging = /^[∑∏∫√⋃⋂⨁()[\]{}|‖⟨⟩⌈⌉⌊⌋]/u;
  // One printed row. PDF.js also starts a new line at raised or lowered signs.
  function rowsOf(page) {
    const rows = [];
    for (const [k, line] of page.lines.entries()) {
      if (!line.runs?.length || line.baseline == null) return null;
      const { runs } = line,
        size = most(runs.map((r) => [Math.round(r.size * 5) / 5, r.n])),
        words = runs.filter(
          (r) => !/^(?:ffi|ﬃ|\s)+$/u.test(line.t.slice(r.at, r.at + r.n)),
        ),
        main = (words.length ? words : runs).filter((r) =>
          close(r.size, size, 0.11),
        ),
        turned = runs[0].turned,
        // The text has no hyphen where a word goes on in the next line.
        broken =
          /[-\u00ad\u2010\u2043]$/.test(line.t) &&
          page.text[line.s + line.t.length - 1] !== line.t.at(-1),
        piece = {
          s: line.s,
          e: line.s + line.t.length - broken,
          broken,
          x: turned
            ? runs[0].x - (turned === 3 ? 0 : size)
            : Math.min(...runs.map((r) => r.x)),
          end: turned
            ? runs[0].x + (turned === 3 ? size : 0)
            : Math.max(...runs.map((r) => r.end)),
          y: most((main.length ? main : runs).map((r) => [r.y, r.n])),
          size,
          font: most(runs.map((r) => [r.font, r.n])),
          turned,
          n: line.t.length,
          hangs: hanging.test(line.t),
          sum: /^[∑∏∫√⋃⋂⨁]/u.test(line.t),
          big: size,
          last: line.x,
          runs: runs.map((r) => ({ ...r, s: line.s + r.at })),
        };
      const long = runs.at(-1).end - runs[0].x;
      piece.top = turned
        ? piece.y + (turned === 3 ? 0 : long)
        : Math.max(...runs.map((r) => r.y + r.size * 0.85));
      piece.low = turned
        ? piece.y - (turned === 3 ? long : 0)
        : Math.min(...runs.map((r) => r.y - r.size * 0.25));
      const row = rows.at(-1),
        em = Math.max(size, row?.big || 0),
        // A high bracket of a formula reaches up to the line of text above it.
        under =
          row &&
          piece.y < row.y - em * 0.5 &&
          row.runs.some(
            (r) =>
              r.x < piece.x - em &&
              r.end > piece.end + em &&
              wordy(page.text.slice(r.s, r.s + r.n)),
          ),
        // The first word of a table can stand close to the end of its title, a
        // little lower. The next words of the table stand beside it.
        lower =
          row &&
          piece.y < row.y - em * 0.6 &&
          size > row.size * 0.8 &&
          /^\p{L}{4,}$/u.test(line.t) &&
          /\p{L}{2}/u.test(page.text.slice(row.s, row.e)) &&
          close(page.lines[k + 1]?.baseline ?? NaN, piece.y, 0.5) &&
          /\p{L}{3}/u.test(page.lines[k + 1].t);
      if (
        row &&
        !turned &&
        !row.turned &&
        !under &&
        !lower &&
        (Math.abs(piece.y - row.y) < em * 0.95 ||
          (Math.abs(piece.y - row.y) < em * 1.35 &&
            (piece.y > row.y
              ? piece.hangs || (size < row.size * 0.7 && piece.n < 9)
              : row.sum && row.n < 5))) &&
        piece.x > row.x + 1 &&
        piece.x > row.last - em &&
        piece.x - row.end < em * 2.2
      ) {
        // The large first letter of a chapter reaches down beside several lines.
        const initial = row.n === 1 && row.size > size * 1.7;
        if (piece.n > row.n) {
          row.sum = piece.sum;
          row.size = piece.size;
          row.y = piece.y;
          row.font = piece.font;
        }
        row.n += piece.n;
        row.e = piece.e;
        row.broken = piece.broken;
        row.end = Math.max(row.end, piece.end);
        row.top = Math.max(row.top, piece.top);
        row.low = Math.min(row.low, piece.low);
        row.last = piece.last;
        row.big = em;
        if (initial) {
          const { x, top, low } = piece;
          Object.assign(row, { x, top, low, big: size });
        }
        row.runs.push(...piece.runs);
      } else if (
        turned &&
        row?.turned === turned &&
        close(row.x, piece.x, em * 0.2) &&
        close(row.size, size, 0.3) &&
        (turned === 3 ? piece.top < row.low + 1 : piece.low > row.top - 1) &&
        (turned === 3 ? row.low - piece.top : piece.low - row.top) < em * 1.5
      ) {
        row.n += piece.n;
        row.e = piece.e;
        row.broken = piece.broken;
        row.top = Math.max(row.top, piece.top);
        row.low = Math.min(row.low, piece.low);
        row.runs.push(...piece.runs);
      } else rows.push(piece);
    }
    // In formulas made with Word, raised and lowered signs can come before the
    // line that they stand in.
    for (let k = rows.length - 1; k > 0; k--) {
      const r = rows[k];
      let from = k;
      while (
        !r.turned &&
        k - from < 5 &&
        rows[from - 1] &&
        !rows[from - 1].turned &&
        rows[from - 1].n < 7 &&
        rows[from - 1].size < r.size * 0.85 &&
        rows[from - 1].y > r.y - r.size * 0.6 &&
        rows[from - 1].y < r.y + r.size * 0.9 &&
        rows[from - 1].x > r.x - 1 &&
        rows[from - 1].x < r.x + r.size * 4 &&
        rows[from - 1].end < r.end
      )
        from--;
      if (from === k) continue;
      const own = rows.splice(from, k - from);
      r.s = own[0].s;
      r.runs.unshift(...own.flatMap((o) => o.runs));
      r.n += own.reduce((n, o) => n + o.n, 0);
      r.top = Math.max(r.top, ...own.map((o) => o.top));
      r.low = Math.min(r.low, ...own.map((o) => o.low));
      k = from;
    }
    for (const r of rows) {
      r.t = page.text.slice(r.s, r.e);
      // "JAK2R683G or JAK2T875N": most of its signs stand on the line itself, but
      // the raised ones divide it into short pieces.
      const sizes = r.runs.map((b) => [Math.round(b.size * 5) / 5, b.n]),
        [begin] = r.runs,
        large = r.runs.filter((b) => close(b.size, begin.size, 0.11)),
        // "BF10 rank-based = 0.08).": more small letters than large ones.
        lowered =
          /(?<!\p{L})\p{Ll}{3}/u.test(r.t) &&
          begin.size > r.size * 1.3 &&
          large.reduce((n, b) => n + b.n, 0) > r.n * 0.3 &&
          r.runs.every(
            (b) =>
              large.includes(b) || Math.abs(b.y - begin.y) > begin.size * 0.08,
          ),
        size = lowered ? Math.round(begin.size * 5) / 5 : most(sizes);
      if (!r.turned && size > r.size * 1.2) {
        const main = r.runs.filter((b) => close(b.size, size, 0.11));
        r.size = size;
        r.y = most(main.map((b) => [b.y, b.n]));
        r.font = most(main.map((b) => [b.font, b.n]));
      }
      r.gaps = r.runs.filter(
        (b, k) => k && b.x - r.runs[k - 1].end > r.size * 1.3,
      ).length;
    }
    return rows;
  }

  // A figure can be a whole page of an earlier version, with only the drawing in
  // sight. PDF.js gives all of its text, on top of the text of this page. It has
  // fonts of its own, and only the gap for the figure shows some of it.
  function hide(all) {
    const used = new Map();
    for (const rows of all)
      for (const font of new Set(rows.map((r) => r.font)))
        used.set(font, (used.get(font) || 0) + 1);
    const common = (r) => used.get(r.font) > all.length / 2;
    for (const [i, rows] of all.entries()) {
      const over = new Set(),
        words = rows.filter((r) => !r.turned && wordy(r.t));
      for (const r of words)
        if (
          !common(r) &&
          words.some(
            (o) =>
              common(o) &&
              Math.abs(o.y - r.y) < r.size * 0.7 &&
              Math.min(o.end, r.end) - Math.max(o.x, r.x) > (r.end - r.x) * 0.5,
          )
        )
          over.add(r.font);
      const under = (r) => over.has(r.font);
      if (words.filter(under).length < 4) continue;
      const first = rows.findIndex(under),
        last = rows.findLastIndex(under),
        // Signs inside of its lines have other fonts again.
        layer = rows.filter((r, n) => n >= first && n <= last && !common(r)),
        own = rows
          .filter((r) => !layer.includes(r) && !r.turned)
          .sort((a, b) => b.y - a.y),
        // The same words are in the text that can be seen.
        text = all
          .slice(Math.max(0, i - 1), i + 2)
          .flat()
          .filter((r) => !layer.includes(r))
          .map((r) => bare(r.t))
          .join(""),
        lines = layer.filter((r) => wordy(r.t)),
        twice = lines.filter((r) => text.includes(bare(r.t).slice(4, 28)));
      if (twice.length < lines.length / 2) continue;
      for (const r of layer) {
        const n = own.findIndex((o) => o.y < r.y),
          [up, down] = [own[n - 1], own[n]];
        r.hidden = !(
          up &&
          down &&
          up.y - down.y > r.size * 6 &&
          up.y - r.y > r.size &&
          r.y - down.y > r.size
        );
      }
    }
    // A long formula can go on from one page to the next. Both pages have all of
    // its signs, also those out of sight. They lie on top of the text.
    for (const rows of all) {
      const free = rows.filter((r) => !r.turned && !r.hidden),
        words = free.filter((r) => common(r) && wordy(r.t)),
        above = free.filter(
          (r) =>
            !common(r) &&
            r.n < 16 &&
            words.some(
              (o) =>
                Math.abs(o.y - r.y) < o.size * 0.7 &&
                o.runs.some(
                  (b) =>
                    b.font === o.font && b.x < r.x + 0.5 && b.end > r.end - 0.5,
                ),
            ),
        );
      if (above.length < 8) continue;
      const fonts = new Set(above.map((r) => r.font)),
        layer = free.filter((r) => fonts.has(r.font)),
        own = words.filter((r) => !layer.includes(r)),
        // The room between two lines of the text where most of them are.
        rooms = new Map();
      for (const r of layer) {
        const by = own.filter((o) => o.x < r.end && o.end > r.x),
          up = Math.min(...by.map((o) => o.y).filter((y) => y >= r.y)),
          down = Math.max(...by.map((o) => o.y).filter((y) => y < r.y));
        if (up - r.y > r.size * 0.9 && r.y - down > r.size * 0.4)
          rooms.set(r, [up, down].map(Math.round));
      }
      const best = most([...rooms.values()].map((o) => [o.join(" "), 1]))
        ?.split(" ")
        .map(Number);
      for (const r of layer)
        r.hidden = !(
          r.y < best?.[0] &&
          r.y > best[1] &&
          rooms.get(r)?.some((y, k) => y === best[k])
        );
    }
  }

  // A sentence of the article that is printed once more beside the text, in
  // large letters. It is no part of the text.
  function pulled(all, { size }) {
    for (const [i, rows] of all.entries()) {
      const usual = rows.filter(
        (r) => !r.edge && !r.turned && close(r.size, size, size * 0.05),
      );
      let own = [];
      const quote = () => {
        const lines = own.filter((r) => bare(r.t).length > 6);
        if (
          lines.length > 2 &&
          usual.some((r) => r.y > own[0].y - size * 2 && r.n > 15)
        ) {
          const text = all
              .slice(Math.max(0, i - 1), i + 2)
              .flat()
              .filter((r) => !r.hidden && close(r.size, size, size * 0.05))
              .map((r) => bare(r.t))
              .join(""),
            twice = lines.filter((r) => text.includes(bare(r.t)));
          if (twice.length >= lines.length * 0.7)
            for (const r of own) r.edge = r.hidden = true;
        }
        own = [];
      };
      for (const r of rows) {
        const p = own.at(-1),
          large = !r.edge && !r.turned && r.size > size * 1.08;
        if (
          p &&
          !(
            large &&
            r.font === p.font &&
            close(r.size, p.size, 0.3) &&
            p.y > r.y &&
            p.y - r.y < r.size * 1.9
          )
        )
          quote();
        if (large) own.push(r);
      }
      quote();
    }
  }

  // The title and the name of the journal stand on the next pages again. In a
  // short paper nothing else tells that they are no part of the text.
  function repeated(sheets, cover, plain) {
    const page = sheets[cover],
      outer = (r) => r.place < 0.11 || r.place > 0.895,
      title = bare((page?.head?.title || []).map((r) => r.t).join("")),
      // All addresses have the same letters, but not the same numbers.
      sign = (r) =>
        /\b10\.\d{4}/.test(r.t) ? r.t.replace(/\s/g, "") : bare(r.t),
      signs = new Set(
        (page?.rows || [])
          .filter((r) => outer(r) && (r.edge || r.kind === "info"))
          .map(sign)
          .filter((t) => t.length > 5),
      );
    // A thesis or a report can have a second title page behind its cover.
    const letters = (r) => bare(r.t).replace(/[^\p{L}]/gu, ""),
      lines = new Set((page?.rows || []).map(letters)),
      drop = (r, i) => {
        plain(r, i);
        r.edge = true;
        r.text = r.solid = r.stop = false;
      };
    for (const { rows, i } of sheets.slice(cover + 1, cover + 4)) {
      const own = rows.filter((r) => !r.edge && !r.turned),
        at = own.findIndex((r) => !r.kind && title.startsWith(bare(r.t)));
      if (
        at < 0 ||
        at > 8 ||
        title.length < 6 ||
        counting.test(own[at].t) ||
        (own.filter((r) => r.solid && r.block.rows.length > 3).length > 8 &&
          own[at].size < page.head.title[0].size * 0.9)
      )
        continue;
      let k = at,
        words = "";
      while (own[k] && title.startsWith(words + bare(own[k].t)))
        words += bare(own[k++].t);
      if (words !== title) continue;
      for (const r of own.slice(at, k)) drop(r, i);
      for (const r of [...own.slice(0, at), ...own.slice(k)]) {
        if (keyed(r) || r.kind || (r.solid && r.block.rows.length > 2)) break;
        if (lines.has(letters(r))) drop(r, i);
      }
    }
    for (const { rows, i } of sheets) {
      if (i <= cover) continue;
      // Nothing of the text stands further out than a running head.
      const last = (r) =>
        !rows.some(
          (o) =>
            !o.edge &&
            !o.turned &&
            (!o.kind || o.kind === "caption") &&
            (r.place < 0.5 ? o.place < r.place : o.place > r.place) &&
            Math.abs(o.y - r.y) > r.size * 0.6,
        );
      const far = (r) => Math.abs(r.place - 0.5),
        // "2.4. Precision mapping" can have words of the title, and so can a
        // heading below the running head of its page.
        named = (r) =>
          r.head &&
          bare(r.t).length < title.length * 0.6 &&
          (/^\d{1,2}(?:\.\d{1,2})*\.\s|^\d{1,2}(?:\.\d{1,2})+\s/.test(r.t) ||
            rows.some((o) => o.edge && !o.turned && far(o) > far(r) + 0.012));
      for (const r of [...rows].sort((a, b) => far(b) - far(a))) {
        if (r.edge || r.turned || r.kind || !outer(r)) continue;
        const t = bare(r.t);
        if (
          signs.has(sign(r)) ||
          // A line of the text can speak of it, too.
          (t.length > 14 &&
            title &&
            r.block.rows.length < 3 &&
            last(r) &&
            !named(r) &&
            (title.includes(t) ||
              (t.includes(title) && title.length > t.length * 0.25))) ||
          // "July 2025 Vol 145 No 4 Perspectives in Public Health 191"
          (r.t.length < 160 &&
            !r.listed &&
            r.block.rows.length < 3 &&
            /\bvol(?:ume)?[.\s]*\d+.{0,12}\b(?:no|iss(?:ue)?|nr)[.\s]*\d+/i.test(
              r.t,
            ))
        )
          drop(r, i);
      }
    }
  }

  function columnsOf(rows, size) {
    const long = rows.filter(
        (r) =>
          !r.hidden &&
          !r.turned &&
          close(r.size, size, size * 0.04) &&
          r.end - r.x > size * 11,
      ),
      edges = new Map();
    for (const r of long) {
      const x = Math.round(r.x / 2) * 2;
      edges.set(x, (edges.get(x) || 0) + 1);
    }
    const found = [];
    for (const [x, n] of [...edges].sort((a, b) => b[1] - a[1])) {
      if (n < Math.max(3, long.length * 0.08)) break;
      const near = found.find((c) => Math.abs(c.x - x) < size * 8);
      // An indented first line or list belongs to the same column.
      if (near) {
        if (x < near.x && n > near.n * 0.1) near.x = x;
      } else found.push({ x, n });
    }
    // The columns of a table are none when lines of text run across them.
    for (const c of [...found]) {
      const across = long.filter(
        (r) => r.x < c.x - size * 8 && r.end > c.x + size * 2,
      ).length;
      if (across > c.n * 0.6) found.splice(found.indexOf(c), 1);
    }
    found.sort((a, b) => a.x - b.x);
    for (const [k, c] of found.entries()) {
      const next = found[k + 1]?.x ?? Infinity,
        ends = long
          .filter((r) => r.x > c.x - size && r.x < c.x + size * 8)
          .map((r) => r.end)
          .filter((end) => end < next);
      if (!ends.length) return [];
      // Text beside a figure is narrower. The widest usual line counts.
      const usual = new Map();
      for (const end of ends) {
        const key = Math.round(end / 3) * 3;
        usual.set(key, (usual.get(key) || 0) + 1);
      }
      const widest = Math.max(
        ...[...usual]
          .filter(([, n]) => n >= Math.max(2, ends.length * 0.14))
          .map(([end]) => end),
      );
      c.even = ends.filter((end) => close(end, widest, 3)).length / ends.length;
      c.end = c.even > 0.14 ? widest + 1.5 : at(ends, 0.92);
    }
    return found;
  }

  function measure(all, sections, pages = []) {
    const lists = sections.filter((h) => h.s >= 0 && called(h.title, sources)),
      // The first page can have a list of the chapters.
      refs = lists.find((h) => h.i) || lists[0],
      text = all.flatMap((rows, i) =>
        rows.filter(
          (r) =>
            !r.turned &&
            !(refs && (i > refs.i || (i === refs.i && r.s > refs.s))),
        ),
      );
    const pool = text.length > 20 ? text : all.flat().filter((r) => !r.turned),
      // The titles of figures go across both columns. Their small letters can be
      // more than those of the text, but not their lines.
      frequent =
        most(
          pool.map((r) => [r.size, Math.min(PaperOutline.weight(r.t), 64)]),
        ) || 0,
      // The methods can have a smaller type and more lines than all other
      // chapters, but not more pages.
      sheets = all.slice(0, refs ? refs.i + 1 : all.length).map((rows) => {
        const own = rows.filter((r) => !r.turned && !r.hidden && !r.edge),
          type = most(own.map((r) => [r.size, r.n]));
        return own.reduce((sum, r) => sum + r.n, 0) > 1500 ? type : 0;
      }),
      pagesOf = (size) =>
        sheets.filter((type) => close(type, size, size * 0.04)).length,
      larger = most(
        sheets.filter((type) => type > frequent * 1.1).map((type) => [type, 1]),
      ),
      size =
        larger && pagesOf(larger) > Math.max(3, pagesOf(frequent))
          ? larger
          : frequent,
      columns = all.map((rows) => columnsOf(rows, size));
    // An appendix can have a smaller type for its text. What little there is in
    // the usual one, such as a program, has other margins.
    const types = all.map((rows, i) => {
      const own = rows.filter((r) => !r.turned && !r.hidden && !r.edge),
        type = most(own.map((r) => [r.size, r.n])),
        letters = (size) =>
          own.reduce(
            (sum, r) => sum + (close(r.size, size, size * 0.04) ? r.n : 0),
            0,
          ),
        whole = own.reduce((sum, r) => sum + r.n, 0);
      // The methods in a smaller type, with headings of the same size, or with
      // many lines above the titles of all figures. A page with a drawing and its
      // long title has neither.
      const first = Math.max(
          ...own.filter((r) => caption.test(r.t)).map((r) => r.y),
          -Infinity,
        ),
        above = own.filter(
          (r) =>
            r.y > first + type &&
            close(r.size, type, type * 0.04) &&
            wordy(r.t),
        ),
        // They have the margins of other pages. The cells of a table don't.
        usual = (margins) =>
          margins.length > 0 &&
          margins.every(
            (c) =>
              columns.filter((own) =>
                own.some(
                  (o) =>
                    close(o.x, c.x, size * 0.6) && close(o.end, c.end, size),
                ),
              ).length > 1,
          ),
        filled = above.length > 30 && usual(columnsOf(above, type)),
        // A table can fill the page, also in the type of the methods.
        cells =
          above.length < 5 &&
          own.some((r) => r.y === first && tabular.test(r.t)) &&
          !usual(columnsOf(own, type));
      if (
        letters(type) > whole * 0.6 &&
        letters(size) < whole * 0.1 &&
        (size > frequent
          ? close(type, frequent, frequent * 0.04) && !cells
          : i > 1 &&
            (!refs || i < refs.i) &&
            type < size * 0.95 &&
            type > size * 0.75 &&
            (filled ||
              sections.filter(
                (h) =>
                  h.i === i &&
                  own.some(
                    (r) =>
                      r.s <= h.s &&
                      h.s < r.e &&
                      close(r.runs[0].size, type, type * 0.04),
                  ),
              ).length > 1))
      ) {
        columns[i] = columnsOf(own, type);
        return type;
      }
      if (
        !refs ||
        i < refs.i ||
        type < size * 0.8 ||
        close(type, size, size * 0.05) ||
        letters(type) < whole * 0.6 ||
        letters(size) > whole * 0.25 ||
        // The last lines of the text above the references are still text.
        own.filter(
          (r) =>
            close(r.size, size, size * 0.04) &&
            wordy(r.t) &&
            (i > refs.i || r.s < refs.s),
        ).length > (i > refs.i ? 2 : 0)
      )
        return size;
      const found = columnsOf(own, type);
      if (found.length >= columns[i].length) columns[i] = found;
      return type;
    });
    // Pages of it that are full of figures have only a few lines of text.
    const next = refs && sections[sections.indexOf(refs) + 1],
      later = next
        ? types.filter((type, i) => i >= next.i && type !== size)
        : [],
      small = most(later.map((type) => [type, 1])),
      like = (i) =>
        columns
          .map((own, k) => ({ own, k }))
          .filter(({ own, k }) => own.length && k > next.i)
          .sort(
            (a, b) =>
              (types[b.k] === small) - (types[a.k] === small) ||
              Math.abs(a.k - i) - Math.abs(b.k - i),
          )[0]?.own || [];
    if (later.length > 1)
      types.forEach((type, i) => {
        if (i <= next.i || type !== size) return;
        const margins = columns[i].length ? columns[i] : like(i),
          lines = (size) =>
            all[i].reduce(
              (sum, r) =>
                sum +
                (close(r.size, size, size * 0.04) &&
                !r.turned &&
                !r.edge &&
                wordy(r.t) &&
                !caption.test(r.t) &&
                margins.some((c) => close(r.x, c.x, size * 0.6))
                  ? r.n
                  : 0),
              0,
            );
        if (lines(small) > lines(size)) types[i] = small;
      });
    // Pages with nothing but references can have margins of their own.
    all.forEach((rows, i) => {
      if (columns[i].length || !refs || i < refs.i) return;
      const own = rows.filter(
          (r) => !r.turned && !r.hidden && (i > refs.i || r.s > refs.s),
        ),
        type = most(own.map((r) => [r.size, r.n]));
      if (type) columns[i] = columnsOf(own, type);
    });
    const name = (list) => list.map((c) => Math.round(c.x / 6)).join(" "),
      typical = (list) => {
        const usual = most(list.map((c) => [name(c), 1]));
        return list.filter((c) => name(c) === usual);
      },
      every = typical(columns.filter((c) => c.length))[0] || [],
      // The pages on the left can have other margins than those on the right.
      models = [0, 1].map((side) => {
        const own = typical(
          columns.filter((c, i) => c.length && i % 2 === side),
        );
        return own.length > 2 && own[0].length === every.length
          ? own[0]
          : every;
      });
    // A page that is wider than high, for a large table, has its own margins.
    const lies = pages.map(
        ({ box: [a, b, c, d] = [] }) => c - a > (d - b) * 1.1,
      ),
      wider = lies.map(
        (lie) => lie && lies.filter(Boolean).length < lies.length / 2,
      );
    for (const [i, own] of columns.entries()) {
      const model = models[i % 2];
      if (wider[i]) {
        const rows = all[i].filter((r) => !r.turned && !r.hidden && !r.edge);
        if (!own.length && rows.length)
          columns[i] = [
            {
              x: Math.min(...rows.map((r) => r.x)),
              end: Math.max(...rows.map((r) => r.end)) + 1.5,
              n: rows.length,
              even: 1,
            },
          ];
      } else if (
        own.length < model.length &&
        own.every((c) =>
          model.some(
            (m) =>
              close(c.x, m.x, size) ||
              // The items of a list are the only lines of the usual size.
              (c.n < 15 && c.x > m.x && c.end < m.end + size),
          ),
        )
      )
        columns[i] = model.map(
          (m) => own.find((c) => close(c.x, m.x, size)) || m,
        );
    }
    // A report can have a part with margins of its own.
    const margins = columns.map((own) =>
        // Only where the lines end at the same place, as those of a text do.
        own.length === 1 && own[0].even > 0.4 ? name(own) : "",
      ),
      settled = (i) => {
        const near = margins.slice(Math.max(0, i - 3), i + 4),
          same = near.filter((m) => m === margins[i]).length;
        return margins[i] && same > 2 && same > near.length * 0.4;
      };
    for (const [i, own] of columns.entries())
      own.forEach((c, k) => {
        const model = models[i % 2],
          m = !wider[i] && own.length === model.length && model[k];
        if (
          m &&
          c.x > m.x - size * 0.5 &&
          c.end <= m.end &&
          c.x - m.x < size * 6 &&
          !(c.x - m.x > size * 1.2 && settled(i))
        )
          own[k] = { ...c, x: Math.min(c.x, m.x), end: m.end };
      });
    // References can have three columns below a text that has two.
    const first =
      refs && all[refs.i].find((r) => r.s <= refs.s && refs.s < r.e);
    if (first) {
      const { i } = refs,
        free = all[i].filter((r) => !r.turned && !r.hidden && !r.edge),
        above = free.filter((r) => r.s < first.s),
        below = free.filter((r) => r.s > first.s && r.y < first.y - 1),
        type = most(below.map((r) => [r.size, r.n])),
        own = type ? columnsOf(below, type) : [],
        text = columnsOf(above, size),
        model = models[i % 2];
      if (
        own.length > 1 &&
        own.length !== model.length &&
        above.some((r) => r.end - r.x > size * 11) &&
        above.every((r) => r.y > first.y)
      )
        columns[i] = [
          ...(text.length === model.length ? text : model),
          ...own.map((c) => ({ ...c, below: first })),
        ];
    }
    // The numbers of the entries stand to the left of their words. On a page with
    // the end of the list there are only a few of them.
    if (refs)
      for (let i = refs.i + 1; i < all.length; i++)
        columns[i] = columns[i].map((c) => ({
          ...c,
          x: Math.min(
            c.x,
            ...all[i]
              .filter(
                (r) =>
                  !r.turned &&
                  !r.hidden &&
                  !r.edge &&
                  r.x > c.x - size * 2.5 &&
                  r.x < c.x - 1 &&
                  r.end > c.x + size * 4 &&
                  /^\[?\d{1,3}(?:[.)\]]\s|\s\p{Lu})/u.test(r.t),
              )
              .map((r) => r.x),
          ),
        }));
    const steps = [],
      // The lines of a thesis can stand far from each other.
      wide = [],
      each = all.map(() => []);
    for (const [i, rows] of all.entries())
      for (let k = 1; k < rows.length; k++) {
        const [a, b] = [rows[k - 1], rows[k]],
          dy = a.y - b.y;
        if (
          close(a.size, types[i], 0.3) &&
          close(b.size, types[i], 0.3) &&
          dy > types[i] * 0.9 &&
          dy < types[i] * 3.4 &&
          close(a.x, b.x, size * 0.3)
        ) {
          each[i].push(dy);
          if (types[i] === size && dy < size * 3)
            (dy < size * 2.2 ? steps : wide).push(dy);
        }
      }
    const lead =
      at(wide.length > steps.length ? wide : steps, 0.4) || size * 1.2;
    return {
      size,
      types,
      columns,
      lead,
      // Some pages, such as an abstract, have more space between their lines.
      leads: each.map((own, i) => {
        if (types[i] !== size) {
          // Between short paragraphs there is often more space than between
          // their lines.
          const close = own.filter((dy) => dy < types[i] * 1.45);
          return own.length < 6
            ? (lead * types[i]) / size
            : close.length > own.length * 0.1
              ? at(close, 0.4)
              : at(own, 0.4);
        }
        const more = at(
          own.filter((dy) => dy > lead * 1.25),
          0.4,
        );
        return own.length > 5 &&
          own.filter((dy) => close(dy, more, size * 0.06)).length >
            own.length * 0.6
          ? more
          : lead;
      }),
      font: most(
        pool
          .filter((r) => close(r.size, size, 0.3))
          .map((r) => [r.font, PaperOutline.weight(r.t)]),
      ),
    };
  }

  // In some files the lines of a page come in another order than they are printed.
  // Where the text has a single column, their place on the paper tells the right
  // one. Parts of the same printed line then stand beside each other.
  function arrange(rows, columns, { size, lead }) {
    const [c] = columns;
    if (columns.length !== 1) return false;
    const free = (r) => !r.edge && !r.hidden && !r.turned,
      lines = rows.filter(
        (r) =>
          free(r) &&
          close(r.size, size, size * 0.06) &&
          r.x > c.x - size &&
          r.x < c.x + size * 3 &&
          r.end < c.end + size * 2 &&
          r.end - r.x > size * 8,
      );
    // They fill a gap between lines that come earlier. The title of a figure can
    // come at the end of the file, too, but there is more room around it.
    const fills = (r, n) => {
      if (!n || r.y < lines[n - 1].y + lead * 0.8) return false;
      const earlier = lines.slice(0, n).map((o) => o.y);
      let to = n;
      while (
        lines[to + 1]?.y < lines[to].y &&
        !earlier.some((y) => y < lines[to].y && y > lines[to + 1].y)
      )
        to++;
      const others = lines.filter((_, k) => k < n || k > to).map((o) => o.y),
        last = lines[to].y,
        reach = lead * 1.7;
      return (
        others.some((y) => y > r.y && y - r.y < reach) &&
        others.some((y) => y < last && last - y < reach)
      );
    };
    if (!lines.some(fills)) return false;
    const own = rows.filter(free).sort((a, b) => b.y - a.y),
      printed = [];
    for (const r of own) {
      // The number of a footnote stands a little higher than its line.
      const line = printed.find(
        (l) =>
          Math.abs(l.y - r.y) <
          size * (Math.min(l.rows[0].size, r.size) < size * 0.8 ? 0.7 : 0.35),
      );
      if (!line) printed.push({ y: r.y, rows: [r] });
      else {
        line.rows.push(r);
        if (r.size > size * 0.8) line.y = r.y;
      }
    }
    printed.sort((a, b) => b.y - a.y);
    const sorted = printed.flatMap(({ rows }) => {
      rows.sort((a, b) => a.x - b.x);
      rows.forEach((r, k) => {
        const p = rows[k - 1];
        if (
          p &&
          r.x - p.end < size * 1.5 &&
          r.x > p.end - size * 0.5 &&
          (p.beside || lines.includes(p))
        )
          r.beside = p.beside || p;
      });
      return rows;
    });
    let n = 0;
    for (const [k, r] of rows.entries()) if (free(r)) rows[k] = sorted[n++];
    return true;
  }

  // The signs of a formula made with Word are parts of their own, also when it
  // stands in the middle of a line of the text. The sentence goes on behind it.
  function united(rows, columns, { size, lead }) {
    const free = (r) => r && !r.edge && !r.hidden && !r.turned,
      // Without the names of functions.
      said =
        /(?<!\p{L})(?!(?:arg|cos|det|dim|exp|inf|lim|log|max|min|mod|sin|sup|tan)(?!\p{L}))\p{Ll}{3,}(?!\p{L})/gu;
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k],
        c =
          free(r) &&
          close(r.size, size, size * 0.06) &&
          (wordy(r.t) || r.t.match(said)) &&
          columns.find((c) => r.x > c.x - size && r.end < c.end + size * 2);
      if (!c) continue;
      const on = (o) =>
        free(o) &&
        o.x > c.x - size &&
        o.end < c.end + size * 2 &&
        o.size < size * 1.2 &&
        // A tall bracket hangs from above the line.
        (/^[()[\]{}|\s]+$/.test(o.t)
          ? o.y > r.y - size * 0.35 && o.y < r.y + size * 1.4
          : Math.abs(o.y - r.y) < size * (o.size < size * 0.8 ? 0.75 : 0.35));
      let from = k,
        to = k;
      while (on(rows[from - 1])) from--;
      while (on(rows[to + 1])) to++;
      if (from === to) continue;
      const own = rows.slice(from, to + 1),
        line = [...own].sort((a, b) => a.x - b.x),
        words = own.map((o) => o.t).join(""),
        chinese = words.match(/\p{Script=Han}/gu)?.length || 0,
        // The last line of a paragraph can be a short one.
        p = rows[from - 1],
        goes =
          free(p) &&
          close(p.size, size, size * 0.06) &&
          p.end > c.end - size * 2 &&
          p.y - r.y > size &&
          p.y - r.y < lead * 1.5 &&
          line[0].x < c.x + size * 0.5 &&
          /[\p{L}，、（「《]\s*$/u.test(p.t);
      let end = line[0].x;
      const whole = line.every((o) => {
        const near = o.x - end < size * 2;
        end = Math.max(end, o.end);
        return near;
      });
      // From one margin to the other, with several words: no formula of its own.
      const full =
        close(line[0].x, c.x, size * 0.3) &&
        close(end, c.end, size * 0.4) &&
        words.match(said)?.length > 2;
      if (
        !whole ||
        (!full &&
          (!wordy(words) ||
            chinese + (words.match(/[a-z]{3,}/gi)?.join("").length || 0) <
              words.replace(/\s/g, "").length * (chinese < 5 ? 0.6 : 0.4))) ||
        line[0].x > c.x + size * 3 ||
        (end < c.end - size * 3 &&
          !goes &&
          // "其中 R 為市場指數自 t+k 時間點累計 n 日的報酬率。"
          !(chinese > 7 && /[。：]\s*$/u.test(line.at(-1).t)))
      )
        continue;
      rows.splice(from, own.length, {
        ...r,
        s: own[0].s,
        e: own.at(-1).e,
        t: words,
        n: own.reduce((n, o) => n + o.n, 0),
        x: line[0].x,
        end,
        // The brackets around a fraction are higher than what can be seen.
        top: Math.min(r.y + size * 1.6, Math.max(...own.map((o) => o.top))),
        low: Math.max(r.y - size * 0.9, Math.min(...own.map((o) => o.low))),
        broken: own.at(-1).broken,
        runs: own.flatMap((o) => o.runs),
        gaps: 0,
      });
      k = from;
    }
  }

  // The numbers of notes can come together, in front of all their texts: "註 5",
  // "註 6", "de Faria et al. …". Each of them belongs to the line beside it.
  const mark = /^(?:附?[註注]\s*)?(?:\d{1,3}|[①-⑳]|[*†‡§]{1,3})\s*[.、:：)]?$/u;
  function marks(rows, { size }) {
    const own = rows.filter((r) => !r.edge && !r.hidden && !r.turned);
    let moved = false;
    for (let k = 0; k < own.length; k++) {
      let to = k;
      while (
        mark.test(own[to]?.t.trim() || "") &&
        (to === k ||
          (own[to - 1].y > own[to].y && close(own[k].x, own[to].x, size)))
      )
        to++;
      if (to - k < 2) continue;
      const found = own.slice(k, to).map((m) => {
        // The number can be a raised one.
        const y = Math.min(...m.runs.map((r) => r.y)),
          all = own.slice(to).filter((r) => close(r.y, y, size * 0.2)),
          by = all.find(
            (r) => r.n > 3 && r.x > m.end - 1 && r.x - m.end < size * 3,
          );
        // Signs that cannot be seen lie on top of it now and then.
        return [
          m,
          all.every((r) => r === by || (r.x < by?.end && r.end > by?.x)) && by,
        ];
      });
      if (
        found.every(([, r]) => r) &&
        found.some(([, r]) => r.end - r.x > size * 12)
      ) {
        for (const [m, r] of found) {
          rows.splice(rows.indexOf(m), 1);
          rows.splice(rows.indexOf(r), 0, m);
          r.beside = m;
          m.mark = true;
        }
        moved = true;
      }
      k = to - 1;
    }
    return moved;
  }

  // Page numbers and running heads, wherever they come in the text of the page.
  // They stand at the same height on several pages, outside of everything else.
  function edges(all, pages) {
    const seen = new Map();
    const share = (r, i) => {
      const [, low = 0, , high = 0] = pages[i].box || [];
      return high > low ? (high - r.y) / (high - low) : 0.5;
    };
    // The pages of a small journal can stand in the middle of larger sheets. The
    // numbers in their first or last lines show where such margins are.
    const margin = (outermost) => {
      const found = all.flatMap((rows, i) => {
          const [r] = rows
            .filter((r) => !r.hidden && !r.turned)
            .sort(outermost);
          return [...new Set(r?.t.match(/(?<!\d)\d{1,4}(?!\d)/g))].map((n) => ({
            step: n - i,
            at: share(r, i),
          }));
        }),
        step = most(found.map((f) => [f.step, 1])),
        same = found.filter((f) => f.step === step).map((f) => f.at);
      return same.length > 2 && same.length > all.length / 2
        ? at(same, 0.5)
        : 0;
    };
    const top = margin((a, b) => b.y - a.y),
      foot = margin((a, b) => a.y - b.y) || 1,
      shape = ({ box }) => box?.map(Math.round).join(" "),
      usual = most(pages.map((page) => [shape(page), 1]));
    const place = (r, i) => {
      const n = share(r, i);
      if (shape(pages[i]) !== usual) return n;
      return n < 0.5
        ? n - (top > 0.13 && top < 0.4 ? top - 0.06 : 0)
        : n + (foot < 0.88 && foot > 0.6 ? 0.94 - foot : 0);
    };
    const folio =
      /^(?:page\s*)?(?:\d{4,7}[-–]|\d{1,4}:)?[–—-]?\s*[A-Z]?(\d{1,4}|(?<![A-Z])[ivx]{2,6})(?:\s*(?:of|\/)\s*\d+)?\s*[–—-]?$/i;
    // The number of an article is no page number, but it can stand there too. So
    // can a publisher's sign, such as "1 3".
    const label = (r) =>
      bare(r.t) ||
      (/\d{4}/.test(r.t) || !folio.test(r.t) ? r.t.replace(/\s/g, "") : "");
    const marginal = all.map((rows, i) => {
      // On a page that was turned they stand above its text.
      const side = rows.filter((r) => !r.turned && manuscript.test(r.t));
      return rows.filter((r) => {
        r.place = place(r, i);
        r.edge = !!r.hidden || (side.length > 1 && side.includes(r));
        return !r.edge && !r.turned && (r.place <= 0.13 || r.place >= 0.88);
      });
    });
    // The name of a journal can also run down the side of every page.
    const sides = new Map();
    all.forEach((rows, i) => {
      const [left = 0, , right = 0] = pages[i].box || [];
      for (const r of rows) {
        const x = (r.x - left) / (right - left);
        if (!r.turned || r.hidden || (x > 0.09 && x < 0.91)) continue;
        const name = bare(r.t) + Math.round(r.x / 3);
        sides.set(name, [...(sides.get(name) || []), { r, i }]);
      }
    });
    for (const list of sides.values())
      if (list[0].r.t.length > 9 && new Set(list.map(({ i }) => i)).size > 2)
        for (const { r } of list) r.edge = true;
    // "Preprint" in large letters can lie across most of the pages.
    const stamps = new Map();
    all.forEach((rows, i) => {
      const usual = most(rows.map((r) => [r.size, r.n]));
      for (const r of rows) {
        if (r.hidden || r.edge || bare(r.t).length < 5) continue;
        if (r.size < usual * 1.3) continue;
        if (i && r.size > 30 && /^journal pre-proof$/i.test(r.t.trim())) {
          r.edge = true;
          continue;
        }
        const name = [bare(r.t), Math.round(r.x), Math.round(r.y)].join(" ");
        stamps.set(name, [...(stamps.get(name) || []), { r, i }]);
      }
    });
    for (const list of stamps.values())
      if (new Set(list.map(({ i }) => i)).size > Math.max(2, all.length * 0.6))
        for (const { r } of list) r.edge = true;
    marginal.forEach((rows, i) => {
      for (const r of rows) {
        const name = label(r);
        if (!seen.has(name)) seen.set(name, []);
        seen.get(name).push({ i, at: r.place, n: r.t.match(/\d+/g) || [] });
      }
    });
    // What is on many pages several times is part of a drawing or a table. The
    // first page can also have the name of the journal in large letters.
    for (const [name, all] of seen) {
      const once = all.filter((o) => all.every((p) => p === o || p.i !== o.i)),
        rest = all.length - once.length;
      if (rest)
        seen.set(
          name,
          once.length >= Math.min(3, pages.length - 1) && once.length > rest
            ? once
            : [],
        );
    }
    const again = (r, i) => {
      const all = (seen.get(label(r)) || []).filter(
        (o) => o.i === i || close(o.at, r.place, 0.006),
      );
      if (all.length > 3) return all.length;
      // "ILSVRC 2010" and "ILSVRC 2013" on two pages stand above their tables.
      // The numbers of a running head stay the same or go on with the pages.
      const own = r.t.match(/\d+/g) || [];
      return all.filter(
        ({ i: k, n }) =>
          n.length !== own.length ||
          n.every(
            (x, j) =>
              x === own[j] ||
              (x - own[j] === k - i && !/^(?:19|20)\d\d$/.test(x)),
          ),
      ).length;
    };
    const outer = (r) => r.place < 0.105 || r.place > 0.895;
    // The numbers of the pages follow each other. Those of a drawing do not. All
    // of them have the same letter in front, if they have one: "E428".
    const steps = new Map(),
      stepOf = (r, i) => {
        const [all, n] = r.t.match(folio) || [];
        return /\d/.test(n || "")
          ? (all.match(/[A-Z](?=\d)/i)?.[0] || "") + (n - i)
          : null;
      };
    marginal.forEach((rows, i) => {
      for (const r of rows) {
        const n = stepOf(r, i);
        if (n === null) continue;
        if (!steps.has(n)) steps.set(n, []);
        steps.get(n).push({ i, at: r.place, outer: outer(r) });
      }
    });
    const pagesOf = (list = []) => new Set(list.map((o) => o.i)).size,
      [first, folios = []] =
        [...steps].sort((a, b) => pagesOf(b[1]) - pagesOf(a[1]))[0] || [],
      times = pagesOf(folios),
      counted = (r, i) => {
        const n = stepOf(r, i),
          same = steps
            .get(n)
            .filter((o) => o.i !== i && close(o.at, r.place, 0.006));
        return outer(r)
          ? // An appendix can begin with page 1 again.
            n === first || same.some((o) => Math.abs(o.i - i) === 1)
          : // With wide margins they stand closer to the text.
            pagesOf(same) > 1;
      };
    // Something else stands close to it, as in a table or a drawing.
    const near = (r, rows, reach, other) =>
      rows.some((o) => {
        const dy = r.place < 0.5 ? r.y - o.y : o.y - r.y;
        return (
          dy > r.size * 0.5 && dy < reach && !o.turned && !o.hidden && other(o)
        );
      });
    // Two figures can have the same name at the top of their pages: "Fig. 1 Mean
    // scores" and "Fig. 3 Mean scores". So can two columns of tables.
    const entitled = (r, rows) =>
      rows.some(
        (o) =>
          (close(o.x, r.x, 3) ||
            (o.y > r.y + 1 && tabular.test(o.t.match(caption)?.[0]))) &&
          o.y > r.y - 1 &&
          o.y - r.y < r.size * 4 &&
          (caption.test(o.t) || tabular.test(o.t)),
      );
    // A line of a table: other words, or several of them, stand beside it.
    const inTable = (r, rows, i) => {
      const others = rows.filter(
        (o) => o !== r && !o.hidden && close(o.y, r.y, 1) && !folio.test(o.t),
      );
      return others.length > 1 || others.some((o) => again(o, i) < 2);
    };
    // The sign of a publisher, "1 3", can be stored as "123" on every page.
    const fixed = (r) =>
      marginal.filter((list) =>
        list.some((o) => o.t === r.t && close(o.place, r.place, 0.006)),
      ).length > Math.max(3, all.length * 0.4);
    marginal.forEach((list, i) => {
      const rows = all[i],
        numbers = list.filter((r) => folio.test(r.t));
      for (const r of numbers)
        r.edge =
          times > 1 && /\d/.test(r.t.match(folio)[1])
            ? counted(r, i) || (outer(r) && fixed(r))
            : outer(r) &&
              // "E428" needs others like it. "P0" can be a part of a drawing.
              !/^[A-Z]\d/i.test(r.t) &&
              !near(
                r,
                rows,
                Math.max(r.size * 1.55, 20),
                (o) => again(o, i) < 2,
              );
      // "4" on page 4 can also belong to a drawing. The other pages show where
      // their numbers stand.
      const twice = numbers.filter((r) => r.edge && stepOf(r, i) === first),
        usual = twice.filter((r) =>
          folios.some((o) => o.i !== i && close(o.at, r.place, 0.006)),
        );
      if (usual.length)
        for (const r of numbers) {
          if (!r.edge || usual.includes(r) || fixed(r)) continue;
          const same = (steps.get(stepOf(r, i)) || []).filter((o) =>
            close(o.at, r.place, 0.006),
          );
          if (
            twice.includes(r) ||
            pagesOf(same) < Math.max(3, all.length * 0.3)
          )
            r.edge = false;
        }
      for (const r of list)
        if (!numbers.includes(r)) {
          const far = outer(r),
            sign = !bare(r.t) && !/\d{4}/.test(r.t);
          r.edge = sign
            ? far &&
              again(r, i) >= Math.min(3, Math.max(2, all.length)) &&
              !near(r, rows, r.size * 1.55, (o) => !o.edge)
            : // The mark of a publisher can have two letters: "ll".
              label(r).length > (far ? (again(r, i) > 3 ? 1 : 2) : 5) &&
              r.t.length < (far ? 200 : 160) &&
              again(r, i) >
                (entitled(r, rows)
                  ? Math.max(3, all.length * 0.35)
                  : far
                    ? 1
                    : 2) &&
              // The first word of a table can be the same on some pages.
              !(again(r, i) < all.length * 0.2 && inTable(r, rows, i)) &&
              !near(
                r,
                rows,
                r.size * 1.55,
                (o) => !o.edge && again(o, i) < (bare(o.t) ? 2 : 3),
              );
        }
    });
    // Something else can stand close to it on one page only.
    marginal.forEach((list, i) => {
      for (const r of i ? list : []) {
        if (r.edge || label(r).length < 5 || folio.test(r.t)) continue;
        const same = marginal.flatMap((list, k) =>
          k === i
            ? []
            : list.filter(
                (o) =>
                  label(o) === label(r) &&
                  close(o.place, r.place, 0.006) &&
                  close(o.x, r.x, 3),
              ),
        );
        if (
          same.length > 2 &&
          same.filter((o) => o.edge).length > same.length * 0.6
        )
          r.edge = true;
      }
    });
    // "2 of 3 https://doi.org/…" has the words of the other pages in another
    // order. On its first page the publisher's own lines go on behind them.
    const spokenIn = (r) => r.t.toLowerCase().match(/\p{L}{3,}/gu) || [],
      feet = marginal.flatMap((list, i) =>
        list
          .filter((r) => r.edge && again(r, i) > 1)
          .map((r) => ({ i, r, words: [...new Set(spokenIn(r))] }))
          .filter(({ words }) => words.length > 1 && words.join("").length > 8),
      ),
      moved = new Set();
    marginal.forEach((list, i) => {
      for (const r of list) {
        if (r.edge || !outer(r) || r.t.length > 200) continue;
        const words = new Set(spokenIn(r));
        if (
          feet.some(
            (o) =>
              o.i !== i &&
              o.r.place < 0.5 === r.place < 0.5 &&
              close(o.r.size, r.size, 0.6) &&
              o.words.every((w) => words.has(w)) &&
              (publisher.test(r.t) ||
                (words.size === o.words.length &&
                  o.words.join("").length > 11)),
          ) &&
          !near(r, all[i], r.size * 1.8, (o) => !o.edge)
        ) {
          moved.add(r);
          if (i && !publisher.test(r.t)) r.edge = true;
          else r.kind = "info";
        }
      }
    });
    // What stands beside a page number, away from the text, is no text either.
    marginal.forEach((list, i) => {
      const numbers = list.filter(
        (r) => (r.edge && folio.test(r.t)) || moved.has(r),
      );
      // The licence, below everything else.
      for (const r of list)
        if (
          i &&
          !r.edge &&
          r.place > 0.93 &&
          notice.test(r.t) &&
          !near(r, all[i], r.size * 1.8, (o) => !o.edge && !moved.has(o))
        )
          r.kind = "info";
      for (const r of list)
        if (
          !r.edge &&
          !r.kind &&
          outer(r) &&
          r.t.length < 160 &&
          !near(r, all[i], r.size * 1.8, (o) => !o.edge)
        ) {
          const by = numbers.filter((o) => close(o.y, r.y, 1.5));
          if (!i && by.some((o) => moved.has(o))) r.kind = "info";
          else if (by.length) r.edge = true;
        }
    });
    // The pages in front of the text have numbers of their own: "i", "v", "壹".
    const early = marginal.flat().filter((r) => r.edge && folio.test(r.t));
    for (const r of marginal.flat())
      if (
        outer(r) &&
        /^[–—-]?\s*(?:[ivxlc]{1,6}|[壹貳贰參叁参肆伍陸陆柒捌玖拾]{1,3}|[一二三四五六七八九十]{1,3})\s*[–—-]?$/i.test(
          r.t,
        ) &&
        early.some(
          (o) =>
            close(o.place, r.place, 0.006) &&
            close(o.x + o.end, r.x + r.end, r.size * 2),
        )
      )
        r.edge = true;
    // What Springer prints on every first page, and MDPI on its proofs. A figure
    // can be a copy of such a proof.
    for (const r of all.flat())
      if (
        /^Vol\.:\(\d{10}\)$/.test(r.t.replace(/\s/g, "")) ||
        (r.t.length < 120 && /, x for peer review$/i.test(r.t.trim()))
      )
        r.edge = true;
    // Beside a table that was printed sideways they stand the other way round.
    const names = new Set(
      marginal
        .flat()
        .filter((r) => r.edge)
        .map(label),
    );
    all.forEach((rows, i) => {
      const [left = 0, , right = 0] = pages[i].box || [];
      for (const r of rows) {
        const x = (r.x - left) / (right - left);
        if (r.turned && (x < 0.13 || x > 0.87))
          r.edge ||=
            ((bare(r.t).length > 5 || !bare(r.t)) && names.has(label(r))) ||
            (times > 1 && stepOf(r, i) === first);
      }
    });
  }

  // Rows that stand below each other in the same type.
  // "4.60±0.73" and "-0.16 (-0.45~0.13)***"
  const figure = /^[\s\d.,*()±~%＋+–−-]*\d[\s\d.,*()±~%＋+–−-]*$/u;
  function blocksOf(rows, columns, { size, lead }) {
    const levels = new Map(),
      list = columns.find((c) => c.below)?.below;
    for (const [n, r] of rows.entries()) {
      r.at = n;
      r.col = columns.findIndex(
        (c) =>
          (!list || !c.below === !(r.s > list.s && r.y < list.y - 1)) &&
          r.x > c.x - size * 1.1 &&
          r.x < c.end - size * 2 &&
          r.end < c.end + size * 1.6,
      );
      if (r.turned || r.hidden) continue;
      const key = Math.round(r.y / 3);
      if (!levels.has(key)) levels.set(key, []);
      levels.get(key).push(r);
    }
    for (const r of rows) {
      const key = Math.round(r.y / 3),
        c = columns[r.col],
        [from, to] = c ? [c.x - size, c.end + size] : [-Infinity, Infinity];
      // Cells of a table stand next to each other.
      r.cell =
        !r.turned &&
        [key - 1, key, key + 1]
          .flatMap((k) => levels.get(k) || [])
          .some(
            (o) =>
              o !== r &&
              !o.beside &&
              !r.beside &&
              close(o.y, r.y, size * 0.35) &&
              (close(o.size, r.size, size * 0.06) ||
                Math.abs(o.at - r.at) < 3) &&
              o.x >= from &&
              o.end <= to &&
              (o.x > r.end || o.end < r.x),
          );
    }
    // On a page with a wide table the names of its rows look like a column of
    // text. The numbers beside them tell what they are.
    if (columns.length === 1)
      for (const r of rows) {
        const key = Math.round(r.y / 3);
        r.cell ||=
          !r.turned &&
          !r.edge &&
          [key - 1, key, key + 1]
            .flatMap((k) => levels.get(k) || [])
            .filter(
              (o) =>
                o.x > r.end &&
                close(o.y, r.y, size * 0.35) &&
                close(o.size, r.size, size * 0.2) &&
                figure.test(o.t),
            ).length > 1;
      }
    const blocks = [];
    for (const r of rows) {
      if (r.beside) {
        r.block = r.beside.block;
        r.block.end = Math.max(r.block.end, r.end);
        continue;
      }
      const b = blocks.at(-1),
        p = b?.rows.at(-1),
        dy = p ? p.y - r.y : 0,
        usual = b?.step || Math.max(lead * (r.size / size), r.size * 1.2);
      if (
        b &&
        !r.edge === !p.edge &&
        !r.turned &&
        !p.turned &&
        close(r.size, b.size, b.size * 0.06) &&
        dy > r.size * 0.8 &&
        dy < usual * 1.3 &&
        close(r.x, b.x, r.size * 5) &&
        r.x < b.end &&
        r.end > b.x
      ) {
        b.rows.push(r);
        b.step = Math.min(b.step || dy, dy);
        b.x = Math.min(b.x, r.x);
        b.end = Math.max(b.end, r.end);
      } else blocks.push({ rows: [r], size: r.size, x: r.x, end: r.end });
      r.block = blocks.at(-1);
    }
    for (const b of blocks) {
      const wide = b.end - b.x,
        filled = b.rows.filter((r) => r.end - r.x > wide * 0.7).length,
        loose = b.rows.filter((r) => r.cell || r.gaps > 1).length,
        // Lines of text end below each other, also where a figure takes away
        // some of their width. They begin below each other in any case.
        straight = b.rows.filter((r, n) =>
          [b.rows[n - 1], b.rows[n + 1]].some(
            (o) => o && close(o.end, r.end, 2),
          ),
        ).length,
        edge = most(b.rows.map((r) => [Math.round(r.x / 2), 1])),
        flush = b.rows.filter((r) => close(r.x / 2, edge, 1.2)).length,
        split = b.rows.filter((r) => r.gaps > 1).length,
        signs = b.rows
          .map((r) => r.t)
          .join("")
          .replace(/\s/g, ""),
        words = signs.match(/\p{L}/gu)?.length / signs.length || 0,
        c = columns[b.rows[0].col],
        [top, low] = [b.rows[0].y, b.rows.at(-1).y],
        // Below a narrow figure the text has the whole width again.
        next = rows[b.rows.at(-1).at + 1],
        onward =
          !!next &&
          !next.edge &&
          next.font === b.rows[0].font &&
          close(next.size, b.size, b.size * 0.02) &&
          close(next.end, b.end, 2) &&
          next.x < b.x - size * 5 &&
          low - next.y > 0 &&
          low - next.y < (b.step || lead) * 1.1,
        // A number beside the middle of some lines: a cell of a table.
        beside =
          c &&
          !onward &&
          b.rows.length < 13 &&
          b.x > c.x + size * 1.5 &&
          rows.some(
            (o) =>
              !o.edge &&
              !o.turned &&
              o.n < 14 &&
              o.x > c.x - size * 1.6 &&
              o.end < b.x - size * 0.5 &&
              close(o.size, b.size, b.size * 0.3) &&
              o.y < top - size * 0.25 &&
              o.y > low + size * 0.25 &&
              b.rows.every((r) => Math.abs(r.y - o.y) > size * 0.25),
          );
      // A name and what it means on every line, one below the other: a table.
      const seconds = b.rows
          .filter((r) => r.gaps === 1 && !number.test(r.t) && !bullet.test(r.t))
          .map((r) => {
            const k = r.runs.findIndex(
              (o, k) => k && o.x - r.runs[k - 1].end > r.size * 1.3,
            );
            return Math.round(r.runs[k].x);
          }),
        second = most(seconds.map((x) => [x, 1])),
        paired =
          b.rows.length > 3 &&
          seconds.filter((x) => close(x, second, 1)).length >=
            b.rows.length * 0.8;
      if (paired) for (const r of b.rows) r.cell = true;
      // The items of a list begin below each other and end where they like.
      const items = b.rows.filter((r) => number.test(r.t) && wordy(r.t)),
        listed =
          items.length > 1 &&
          !loose &&
          b.rows.every((r) => r.x > items[0].x - 2) &&
          items.every((r) => close(r.x, items[0].x, 2));
      b.text =
        !b.rows[0].edge &&
        // The next lines of a formula.
        !b.rows.every((r) => /^[=≠≈≃≅∼≤≥≡]/u.test(r.t)) &&
        !beside &&
        !paired &&
        words > 0.55 &&
        (b.rows.length < 3 || flush >= b.rows.length * 0.5) &&
        (listed ||
          (b.rows.length > 2 &&
            wide > b.size * 14 &&
            split <= b.rows.length * 0.3 &&
            straight >= (b.rows.length - 1) * 0.6) ||
          (b.rows.length > 1 &&
            wide >
              b.size * (b.rows[0].col < 0 && columns.length > 1 ? 24 : 11) &&
            filled >= (b.rows.length - 1) * 0.6 &&
            loose <= b.rows.length * 0.25));
      // Its first line can be a heading in larger letters.
      const type = most(b.rows.map((r) => [r.size, r.n]));
      if (b.text)
        for (const r of b.rows) {
          r.text = true;
          r.solid = close(type, size, size * 0.05);
        }
    }
    for (const r of rows)
      if (r.beside)
        Object.assign(r, { text: r.beside.text, solid: r.beside.solid });
    return blocks;
  }
  // A table without a title is often set in small type. Its cells can have several
  // lines, which look like a paragraph, but most of them have others beside them.
  function grids(rows, blocks, titles, { size, lead }) {
    const free = rows.filter((r) => !r.edge && !r.hidden && !r.turned),
      small = (r) =>
        r && !r.kind && !r.mark && !r.beside && r.size < size * 0.95,
      cell = (r) => r.cell || r.gaps;
    for (let k = 0; k < free.length; k++) {
      if (!small(free[k])) continue;
      const first = k;
      while (small(free[k + 1])) k++;
      // Notes below it are sentences.
      let own = free.slice(first, k + 1);
      const note = own.findIndex(
        (r) => origin.test(r.t) || /^[註注]/u.test(r.t),
      );
      if (note > 0) own = own.slice(0, note);
      while (own.length && !cell(own.at(-1)) && wordy(own.at(-1).t)) own.pop();
      while (own.length && !cell(own[0])) own.shift();
      // The rules for titles know where a table with a title ends.
      const top = Math.max(...own.map((r) => r.top)),
        low = Math.min(...own.map((r) => r.low));
      if (titles.some((o) => o.low < top + lead * 4 && o.top > low - lead * 4))
        continue;
      const parted = own.filter(cell),
        lines = new Set(parted.map((r) => Math.round(r.y / 4)));
      if (
        own.length < 5 ||
        lines.size < 4 ||
        parted.length < own.length * 0.6 ||
        own.filter((r) => number.test(r.t)).length > own.length * 0.3 ||
        !own.some((r) => /\p{L}{3}|\p{Script=Han}{2}/u.test(r.t))
      )
        continue;
      for (const r of own) {
        r.text = r.solid = false;
        r.cell = r.grid = true;
      }
      for (const b of blocks) if (own.includes(b.rows[0])) b.text = false;
    }
  }

  function singles(rows, blocks, columns, titles, { size, lead, font }) {
    // A formula can stand so close to the text that it looks like one of its
    // lines.
    for (const b of blocks) {
      if (!b.text) continue;
      b.rows.forEach((r, n) => {
        const p = b.rows[n - 1];
        if (
          maths(r.t) &&
          r.x > b.x + size * 0.5 &&
          (!p || p.end < b.end - size * 2 || numbered.test(r.t) || maths(p.t))
        )
          r.text = r.solid = false;
      });
    }
    // "工資率＝{主要工作月收入÷…]}, (13)": a formula in words, with its number.
    for (const r of rows) {
      if (r.edge || r.turned || !/^\s*[(（]\d{1,3}[a-z]?[)）]\s*$/u.test(r.t))
        continue;
      const by = rows.find(
          (o) =>
            o !== r &&
            !o.edge &&
            !o.turned &&
            close(o.y, r.y, size * 0.4) &&
            o.end < r.x &&
            o.col === r.col,
        ),
        own = by?.block.rows || [];
      if (
        own.length < 4 &&
        own.at(-1) === by &&
        /^[^，。；：]{1,16}[=＝]/u.test(own[0]?.t || "") &&
        own.every((o) => !ended.test(o.t))
      )
        for (const o of own) {
          o.text = o.solid = false;
          o.worded = true;
        }
    }
    // The end of a formula can stand right above a paragraph.
    for (const { text, rows } of blocks)
      if (text && rows.length > 1 && !/[\p{L}\p{N}]/u.test(rows[0].t))
        rows[0].text = rows[0].solid = false;
    // "optimizer RMSprop" between the cells of a table.
    const tabled = (r, c) => {
      const near = rows.filter(
          (o) =>
            o !== r &&
            !o.edge &&
            Math.abs(o.y - r.y) < lead * 1.5 &&
            o.x < c.end &&
            o.end > c.x,
        ),
        // Between Chinese names of rows there are often nothing but numbers.
        cells = near.filter(
          (o) =>
            (o.cell || o.gaps) &&
            close(o.size, r.size, size * 0.1) &&
            (/\p{L}{3}/u.test(o.t) || (han.test(r.t) && figure.test(o.t))),
        );
      return (
        near.some((o) => o.y > r.y + size * 0.4) &&
        near.some((o) => o.y < r.y - size * 0.4) &&
        near.every((o) => !o.text && !equals.test(o.t)) &&
        cells.length > near.length * 0.5
      );
    };
    // The name of a drawing stands above its small letters, in a font that the
    // text does not have.
    const fonts = new Set([
        font,
        ...blocks
          .filter((b) => b.text && b.rows.length > 2)
          .flatMap((b) => b.rows.map((r) => r.font)),
      ]),
      drawn = (r, c) =>
        r.block.rows.length === 1 &&
        !fonts.has(r.font) &&
        titles.some((o) => o.x < c.end && o.end > c.x) &&
        rows.some(
          (o) =>
            !o.edge &&
            !o.turned &&
            !o.text &&
            o.size < r.size * 0.9 &&
            r.y - o.y > size * 0.4 &&
            r.y - o.y < lead * 2.2 &&
            o.x < c.end &&
            o.end > c.x,
        );
    // The name of a column of a wide table, whose title stands in the other half of
    // the page.
    const heads = (r) =>
      titles.some(
        (t) =>
          t.table &&
          t.low > r.top - 1 &&
          t.low - r.top < lead * 2 &&
          rows.some(
            (o) =>
              o.col !== r.col &&
              !o.edge &&
              close(o.y, r.y, 1) &&
              close(o.size, r.size, 0.2) &&
              o.runs[0].font === r.runs[0].font &&
              o.x < t.end &&
              o.end > t.x,
          ),
      );
    // "Subject Gender Age …" between the title of a table and its first cells.
    const columned = (r) =>
      !ended.test(r.t) &&
      titles.some(
        (t) =>
          t.table &&
          t.low > r.top - 1 &&
          t.low - r.top < lead * 2 &&
          t.x < r.end &&
          t.end > r.x,
      ) &&
      rows
        .slice(r.at + 1, r.at + 4)
        .some(
          (o) =>
            (o.cell || o.gaps) &&
            !o.edge &&
            o.y < r.y &&
            r.y - o.y < lead * 2.5 &&
            o.x < r.end &&
            o.end > r.x,
        );
    for (const b of blocks) {
      const [r, ...more] = b.rows.filter((r) => !r.kind);
      if (!r || more.some((o) => !o.cell) || !columned(r)) continue;
      r.cell = true;
      r.text = r.solid = b.text = false;
    }
    // A line on its own belongs to the text when it starts like the lines
    // around it.
    blocks.forEach((b, k) => {
      if (b.text) return;
      const near = [blocks[k - 1], blocks[k + 1]].filter(
        (o) => o?.text && !o.rows[0].kind,
      );
      for (const r of b.rows) {
        if (
          r.edge ||
          r.kind ||
          r.turned ||
          r.cell ||
          r.gaps > 1 ||
          r.part ||
          r.drawn ||
          r.worded
        )
          continue;
        if (maths(r.t) || heads(r)) continue;
        const c = columns[r.col],
          p = rows[r.at - 1];
        // The next line of a sentence, also when most of it has another size.
        const goes =
          p?.text &&
          !p.kind &&
          !ended.test(p.t) &&
          p.y - r.y > size * 0.8 &&
          p.y - r.y < lead * 1.35 &&
          (Math.abs(r.x - p.x) < size * 2.3 ||
            // It can stand below the words behind "Keywords:" or "SIZE =".
            (r.x > p.x &&
              r.x < p.x + size * 10 &&
              (keyed(p) ||
                (/[\p{Script=Han}，、；]\s*$/u.test(p.t) &&
                  han.test(r.t) &&
                  !!c &&
                  p.end > c.end - size * 1.5)))) &&
          r.size > size * 0.75 &&
          r.size < size * 1.1 &&
          p.end > p.block.end - size * 2.5;
        if (
          goes ||
          (c &&
            close(r.size, size, size * 0.05) &&
            !tabled(r, c) &&
            !drawn(r, c) &&
            ((r.x < c.x + size * 0.6 && wordy(r.t)) ||
              // The first line of a short paragraph.
              (!r.gaps &&
                r.x < c.x + size * 2.3 &&
                r.end > c.end - size * 1.5 &&
                r.t.match(/\p{Script=Han}/gu)?.length > 14) ||
              // "SIZE = 總資產取對數。" below a formula.
              (!r.gaps &&
                r.x < c.x + size * 3 &&
                /^\s*[\p{L}\d_&. ]{1,24}\s*[=＝].*\p{Script=Han}{4}.*。\s*$/u.test(
                  r.t,
                )) ||
              // Short lines too, and "Proof. We know that", where there is no
              // figure they could belong to.
              (!r.gaps &&
                !titles.some((o) => o.x < c.end && o.end > c.x) &&
                (r.x < c.x + size * 0.6
                  ? /\p{L}{3}/u.test(r.t)
                  : r.x < c.x + size * 2.2 &&
                    wordy(r.t) &&
                    /^\p{Lu}\p{Ll}/u.test(r.t)))))
        ) {
          r.text = r.solid = true;
          continue;
        }
        const beside = near.find(
          (o) =>
            close(o.size, r.size, size * 0.05) &&
            r.x > o.x - size * 0.5 &&
            r.x < o.x + size * 5 &&
            r.end < o.end + size * 1.5 &&
            Math.min(
              Math.abs(o.rows.at(-1).y - r.y),
              Math.abs(r.y - o.rows[0].y),
            ) <
              lead * 2.6,
        );
        if (!beside || !/\p{L}{2}|\p{Script=Han}|\d{2}/u.test(r.t)) continue;
        r.text = true;
        r.solid = close(r.size, size, size * 0.05);
      }
    });
    // Signs that PDF.js gives apart, behind the words of their line.
    for (let k = 1; k < rows.length; k++) {
      const r = rows[k],
        p = rows[k - 1],
        base = p.inline || p;
      if (r.text || r.kind || r.edge || r.turned || !p.solid || p.kind)
        continue;
      if (
        Math.abs(r.y - base.y) < size * 1.2 &&
        r.x > p.end - size * 0.5 &&
        r.x < p.end + size * 1.6 &&
        r.end < (columns[base.col]?.end ?? r.end) + size
      ) {
        r.text = r.solid = true;
        r.inline = base;
      }
    }
  }

  // The lines of the title that begins in row k.
  function linesOf(rows, k, { name, wide, other, size, lead }) {
    const r = rows[k];
    const own = [r];
    let step = 0;
    for (let n = k + 1; n < rows.length; n++) {
      const a = own.at(-1),
        b = rows[n],
        dy = a.y - b.y;
      // Raised and lowered signs can divide a line of the title.
      if (
        close(dy, 0, 0.5) &&
        close(b.size, r.size, r.size * 0.06) &&
        b.x > a.x + size &&
        b.x < a.end + size &&
        b.end > a.end &&
        !b.turned &&
        !caption.test(b.t)
      ) {
        own.push(b);
        continue;
      }
      // The upper half of a fraction has a line of its own.
      const after = rows[n + 1];
      if (
        step &&
        dy > 0 &&
        dy < step &&
        b.size < r.size * 0.8 &&
        b.end - b.x < (r.end - r.x) * 0.5 &&
        !b.turned &&
        !b.edge &&
        after &&
        close(after.size, r.size, r.size * 0.06) &&
        a.y - after.y < step * 1.35 &&
        after.x < b.end
      ) {
        own.push(b);
        continue;
      }
      // "Algorithm 1 UMAP", and "function UMAP(X, n)" right below it.
      if (
        /^alg/i.test(name) &&
        ((wide && a.end < wide.end - size * 4) || b.x > r.x + size * 0.6) &&
        stepped.test(b.t)
      )
        break;
      // "(A) …" stands a little apart from the name of the figure, and wide spaces
      // in "(C) …" don't make it a row of a table.
      const straight =
          !tabular.test(name) && close(b.x, a.x, 1) && close(a.x, r.x, 1),
        part = straight && /^\([A-Z](?:\s?[,–-]\s?[A-Z])*\)\s\S/.test(b.t),
        // Nor do they in a narrow legend with straight margins.
        full = straight && close(b.end, a.end, 1) && dy < step * 1.1;
      if (
        b.turned ||
        b.edge ||
        dy <= 0 ||
        !close(b.size, r.size, r.size * 0.06) ||
        b.x < r.x - r.size * 6 ||
        b.x > r.end ||
        (b.gaps > 1 && !part && !full) ||
        // The text can stand beside a small figure and its title.
        (b.cell && !(b.text && b.block === r.block)) ||
        (tabular.test(name) &&
          rows[n + 1]?.cell &&
          close(rows[n + 1].y, b.y, 1)) ||
        // "… no clusters, as in" above "Figure 2 (left)." is still the same title.
        (caption.test(b.t) &&
          !(
            step &&
            dy < step * 1.1 &&
            joining.test(a.t) &&
            b.runs[0].font === a.runs.at(-1).font
          )) ||
        dy >
          (step
            ? step * (part ? 1.6 : 1.22)
            : other
              ? Math.max(
                  r.size *
                    (b.font === r.font && !ended.test(r.t) ? 1.55 : 1.42),
                  lead * 1.05,
                )
              : lead * 1.2)
      )
        break;
      step ||= dy;
      own.push(b);
    }
    return own;
  }

  // Program steps are set in the type of the text. They belong to the title
  // of the algorithm right above or below them.
  const stepped =
    /^(?:[(（]?\d{1,2}[:.)）]|(?:for|while|if|else|end|return|require|ensure|input|output|repeat|until|procedure|function|initiali[sz]e)\b)/iu;
  const assigned = /←|:=|▷|\/\/|\+\+|\b(?:then|do)$/u;
  const joining =
    /(?:\b(?:and|at|by|cf\.|for|from|in|of|on|or|per|see|than|the|to|with)|[(,])\s*$/i;
  // "The rates are shown in", and "Figure 6. As above, …" on the next page.
  const naming =
    /\b(?:shown|displayed|presented|depicted|illustrated|plotted|reported|listed|summari[sz]ed|seen|given|provided) in\s*$|(?:\b|[(])see(?: also)?\s*$/i;
  // "Supplementary Figures S1–S3 show …"
  const several = /^\s*(?:[–—-]|and|&|,)\s*\p{L}?\d+[a-z]?(?=\s)/iu;
  // Titles below or above figures and tables, with all of their lines.
  function captions(rows, columns, { size, lead, font }, text) {
    const found = [];
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k],
        // The Lancet prints the title of a table below its last part.
        above = /^\s*[(（]table \S+ continue[sd] on (?:the )?next page\b/i.test(
          r.t,
        );
      if (
        (above ||
          /^(?:graphical|visual) ?abstract$/i.test(spaced(r.t.trim()))) &&
        !r.edge &&
        !r.turned &&
        !r.kind
      ) {
        r.kind = "caption";
        found.push({
          rows: [r],
          files: [],
          table: above,
          above,
          below: !above,
          x: r.x,
          end: r.end,
          top: r.top,
          low: r.low,
          s: r.s,
          e: r.e,
        });
        continue;
      }
      const name = !r.turned && !r.kind && r.t.match(caption)?.[0];
      if (!name || r.edge) continue;
      const rest = r.t.slice(name.length),
        prev = rows[k - 1],
        c = columns[r.col],
        // It can begin a little to the left of the text.
        wide =
          c || columns.find((o) => close(o.x, r.x, size * 3) && r.end < o.end),
        other = !close(r.size, size, size * 0.04),
        separate = /^\s*(?:[.:：|｜。．、—–-]|$)/u.test(rest),
        under =
          prev?.col === r.col &&
          prev.solid &&
          prev.y - r.y > 0 &&
          prev.y - r.y < lead * 1.3 &&
          // "(b) Cost without loading" above it belongs to the figure.
          !(separate && prev.font !== r.font),
        middle =
          c && r.x - c.x > size * 2.5 && c.end - r.end > size * 2.5 && !under,
        // "Fig. 11 For each object": only the name is bold.
        mixed = r.runs[0].font !== r.runs.at(-1).font,
        apart = mixed && /^\s+\p{Lu}/u.test(rest),
        // "表 1 課程進度表" has the type of the text, but a line of its own.
        alone =
          wide &&
          /^(?:附[錄录]?)?[圖图表]/u.test(name) &&
          /^[\s.:：．、]*[\p{L}「《（(]/u.test(rest) &&
          !/[。；，,;]\s*$/u.test(r.t) &&
          wide.end - r.end > size * 1.5 &&
          (!under || ended.test(prev.t));
      if (about.test(rest) && !separate && !apart) continue;
      if (several.test(rest) && about.test(rest.replace(several, ""))) continue;
      if (under && !other && !alone) continue;
      const strong =
        mixed ||
        r.runs[0].font !== font ||
        r.runs[0].font !== (rows[k + 1]?.font ?? r.font);
      if (!separate && !other && !middle && !strong && !alone) continue;
      // The name of the last drawing stands right above it, in the middle.
      if (
        c &&
        prev?.col === r.col &&
        /^[(（][a-h][)）]\s?\p{L}/u.test(prev.t) &&
        prev.y - r.y > 0 &&
        prev.y - r.y < lead * 2.5 &&
        prev.x - c.x > size * 1.2 &&
        c.end - prev.end > size * 1.2
      ) {
        prev.text = prev.solid = false;
        prev.part = true;
      }
      const type = { name, wide, other, size, lead },
        own = linesOf(rows, k, type),
        long = own.length,
        // Below a wide figure the title can have two columns, like the text.
        next = columns[r.col + 1],
        beside = c && other && !under && !next?.below && next,
        { t: end, y: low, size: em } = own.at(-1),
        goes = !ended.test(end),
        // The line right above another one.
        over = (b) =>
          rows
            .filter(
              (o) => o.col === b.col && !o.edge && !o.turned && o.y > b.y + 1,
            )
            .reduce((a, o) => (a && a.y <= o.y ? a : o), null),
        // Where the figure is narrow, the second one begins below the text. It can
        // also begin with the next part, "(B) …".
        further = (b) =>
          long > 2 &&
          b.y > low - 1 &&
          !marker.test(b.t) &&
          !notice.test(b.t) &&
          (goes ||
            (/^\([B-Z](?:[),–-]|\s(?:and|to)\s)/.test(b.t) &&
              own.some((o) => /^\(A(?:[),–-]|\s(?:and|to)\s)/.test(o.t)))) &&
          !(over(b)?.y - b.y < b.size * 1.8),
        second = beside
          ? rows.findIndex(
              (b) =>
                b.col === r.col + 1 &&
                ((goes && close(b.y, r.y, 1)) || further(b)) &&
                close(b.x, beside.x, size) &&
                close(b.size, em, 0.2) &&
                !b.edge &&
                !b.turned &&
                !b.kind &&
                !b.cell &&
                !caption.test(b.t),
            )
          : -1;
      if (second > k) {
        const more = linesOf(rows, second, type);
        if (close(own.at(-1).y, more.at(-1).y, r.size * 2)) own.push(...more);
      }
      // Beside a figure and then below it: "… at" above "four positions, …", which
      // takes all of the room up to the same edge.
      const below = [],
        margin = Math.max(...own.map((o) => o.end));
      if (own.length === long && long > 2 && goes)
        for (const b of rows.slice(k + long)) {
          const a = below.at(-1) || own.at(-1);
          if (
            b.edge ||
            b.kind ||
            b.turned ||
            b.cell ||
            b.x > r.x - size * 6 ||
            (below[0]
              ? !close(b.x, below[0].x, 1)
              : !close(b.end, margin, 3)) ||
            !close(b.size, a.size, 0.2) ||
            a.y <= b.y ||
            a.y - b.y > (own.at(-2).y - own.at(-1).y) * 1.2
          )
            break;
          below.push(b);
        }
      const half = own.length > long,
        // Beside text the figure is as wide as the first half of its title.
        last = half && over(own[long]),
        narrow = last?.text && last.y - own[long].y < lead * 6,
        across = narrow || below.length ? own.slice(0, long) : own;
      own.push(...below);
      // "… are available in" above "Supplementary Table S2. The result …", which
      // goes on like any other paragraph.
      if (!other && !mixed && !r.block?.formula) {
        const last =
          prev?.col !== r.col &&
          own.length > 2 &&
          (rows
            .slice(0, k)
            .findLast((o) => o.solid && !o.kind && !o.edge && !o.turned) ||
            text);
        if (
          (last &&
            (naming.test(last.t) ||
              (joining.test(last.t) && /^\s*suppl/i.test(r.t)))) ||
          own.some(
            (o, n) =>
              n &&
              o.x > r.x + size * 0.8 &&
              ended.test(own[n - 1].t) &&
              own[n + 1] &&
              close(own[n + 1].x, r.x, 1),
          )
        )
          continue;
      }
      // Below "Table 1:" the title can have the type of the text. It is no part of
      // the text when that doesn't go on right behind it.
      if (own.length === 1 && /^[\s.:]*$/.test(rest)) {
        const more = [];
        for (const b of rows.slice(k + 1)) {
          const a = more.at(-1) || r,
            [first] = more,
            dy = a.y - b.y;
          if (
            b.turned ||
            b.edge ||
            b.cell ||
            b.gaps > 1 ||
            dy <= 0 ||
            dy > Math.max(a.size, b.size) * 1.45 ||
            caption.test(b.t) ||
            (first
              ? !close(b.x, first.x, 1) ||
                !close(b.size, first.size, first.size * 0.08)
              : b.size < r.size * 0.9 ||
                b.size > r.size * 1.3 ||
                b.x > r.end ||
                b.end < r.x)
          )
            break;
          more.push(b);
        }
        const a = more.at(-1),
          b = rows[k + 1 + more.length];
        if (
          a &&
          (tabular.test(name) || ended.test(a.t)) &&
          !(
            b &&
            !b.edge &&
            close(a.size, b.size, a.size * 0.08) &&
            a.y > b.y &&
            a.y - b.y < a.size * 1.8
          )
        )
          own.push(...more);
      }
      // What the signs in a figure mean can stand below its title in small type.
      for (
        let n = k + own.length;
        !tabular.test(name) && !half && n < rows.length;
        n++
      ) {
        const a = own.at(-1),
          b = rows[n],
          dy = a.y - b.y,
          first = a.size > b.size * 1.05,
          // "PRE: pre-intervention; POST: post-intervention"
          signs = /^\p{Lu}[\p{L}\d-]{0,11}:\s\p{L}/u.test(b.t),
          // Its name in the other language, and "資料來源：…", in the middle.
          middle =
            close(b.x + b.end, r.x + r.end, size * 2) &&
            (origin.test(b.t) ||
              (han.test(r.t) &&
                !/\p{Script=Han}/u.test(b.t) &&
                a === r &&
                /^[（(]?\p{Lu}/u.test(b.t))),
          // The next line of such a note.
          goes =
            (a.second || a.noted) &&
            b.block === a.block &&
            b.x < a.x + size * 3;
        if (
          b.turned ||
          b.edge ||
          b.cell ||
          b.gaps > 1 ||
          dy <= 0 ||
          dy > b.size * (signs ? 3.6 : first ? 2.4 : 1.6) ||
          b.size > size * 0.955 ||
          b.size > r.size * 0.95 ||
          !(first || close(a.size, b.size, 0.2)) ||
          !(close(b.x, r.x, 2) || middle || goes) ||
          attached.test(b.t)
        )
          break;
        if (middle) b.second = true;
        else if (goes) b.noted = true;
        own.push(b);
      }
      // Some journals list the files that belong to a figure below its title.
      const files = [];
      for (let n = k + own.length; other && !half && n < rows.length; n++) {
        const a = files.at(-1) || own.at(-1),
          b = rows[n],
          dy = a.y - b.y,
          first = attached.test(b.t);
        if (
          b.turned ||
          b.edge ||
          dy <= 0 ||
          dy > r.size * (first ? 2.2 : 1.6) ||
          !close(b.size, r.size, r.size * 0.06) ||
          !close(b.x, r.x, r.size) ||
          !(first || files.length)
        )
          break;
        files.push(b);
      }
      for (const row of own) row.kind = "caption";
      for (const row of files) row.kind = "label";
      // "表 1 …" with "Table 1 …" below it is one title in two languages.
      const twin = found.at(-1),
        numberOf = (t) =>
          t.match(caption)?.[0].match(/\d+(?:[-–.]\d+)*/)?.[0] || NaN;
      if (
        twin &&
        !twin.files.length &&
        twin.table === tabular.test(name) &&
        han.test(name) !== han.test(twin.rows[0].t.match(caption)[0]) &&
        numberOf(r.t) === numberOf(twin.rows[0].t) &&
        close(twin.low, r.top, size * 1.5) &&
        r.x < twin.end &&
        r.end > twin.x
      ) {
        r.second = true;
        twin.rows.push(...own);
        twin.files.push(...files);
        twin.x = Math.min(twin.x, ...own.map((o) => o.x));
        twin.end = Math.max(twin.end, ...own.map((o) => o.end));
        twin.low = Math.min(...own.map((o) => o.low));
        twin.e = own.at(-1).e;
        k += (half ? long : own.length) + files.length - 1;
        continue;
      }
      found.push({
        rows: own,
        files,
        table: tabular.test(name),
        ...(below.length && { below: false, under: below }),
        x: Math.min(...across.map((o) => o.x)),
        end: Math.max(...across.map((o) => o.end)),
        top: Math.max(...across.map((o) => o.top)),
        low: Math.min(...(below.length ? across : own).map((o) => o.low)),
        s: r.s,
        e: own.at(-1).e,
      });
      k += (half ? long : own.length) + files.length - 1;
    }
    return found;
  }

  // Footnotes and the small print of the first page stand at the foot of their
  // column, in a smaller type than the text.
  const unfinished = ({ rows }) =>
    rows.at(-1).broken || !ended.test(rows.at(-1).t);
  function feet(rows, columns, { size, lead }, cover, last) {
    const found = [],
      texts = cover
        ? rows.filter((r) => r.text && r.block.rows.length > 3)
        : [],
      // The abstract can be small itself, and all the text of a title page.
      usual = texts.some((r) => close(r.size, size, size * 0.05))
        ? size
        : Math.min(size, most(texts.map((r) => [r.size, r.n])) ?? size);
    let parts = columns.map((c, k) => ({ c, has: (r) => r.col === k }));
    // The notes can go on below both columns.
    if (columns.length > 1) {
      const free = rows.filter((r) => !r.edge && !r.turned && !r.kind),
        floor = Math.min(
          ...free
            .filter((r) => r.text && r.size > usual * 0.955)
            .map((r) => r.y),
        ),
        low = new Set(
          free.filter((r) => r.y < floor && r.size <= usual * 0.955),
        ),
        [a, b] = [columns[0], columns.at(-1)],
        top = [...low].sort((p, q) => q.y - p.y)[0];
      if (
        [...low].some(
          (r) => r.x < a.x + size * 3.5 && r.end > b.x + size * 2,
        ) &&
        (cover || marker.test(top.t))
      )
        parts = [
          { c: { x: a.x, end: b.end }, has: (r) => low.has(r), wide: cover },
          ...parts.map(({ c, has }) => ({
            c,
            has: (r) => has(r) && !low.has(r),
          })),
        ];
    }
    // Notes can also begin a little left of the text.
    if (columns.length === 1) {
      const [c] = columns,
        floor = Math.min(
          ...rows
            .filter((r) => !r.col && r.size > usual * 0.955 && !r.edge)
            .map((r) => r.y),
        ),
        left = new Set(
          rows.filter(
            (r) =>
              r.col < 0 &&
              r.y < floor &&
              r.size <= usual * 0.955 &&
              r.x > c.x - size * 3,
          ),
        );
      if (left.size) parts = [{ c, has: (r) => r.col === 0 || left.has(r) }];
    }
    // The words beside a number belong to its line.
    const beside = rows.filter((r) => r.beside),
      line = (r) =>
        [r, ...beside.filter((o) => o.beside === r)].map((o) => o.t).join(" "),
      left = (r) => (r.block?.rows[0].mark ? r.block.x : r.x);
    for (const { c, has, wide } of parts) {
      const own = rows
        .filter(
          (r) => has(r) && !r.edge && !r.turned && !r.kind && !r.beside?.mark,
        )
        .sort((a, b) => a.y - b.y);
      // The address of the journal and the number of the page stand to the right
      // of its name.
      const apart = (r) =>
        !!wide &&
        own.some(
          (o) => close(o.y, r.y, 2) && o.end < r.x && o.x < c.x + size * 3.5,
        );
      // Some journals print their notes as large as the text, but closer together
      // and with some room above the first one.
      const packed = new Set(),
        before = found.at(-1) || last,
        signed = (r) =>
          marker.test(r.t) &&
          r.runs[0].size < r.size * 0.86 &&
          r.runs[0].y > r.y + r.size * 0.12;
      for (const [n, r] of own.entries()) {
        // The licence can stand below them, in still smaller letters.
        if (!packed.size && r.size <= usual * 0.955) continue;
        packed.add(r);
        const up = own[n + 1],
          dy = up ? up.y - r.y : 0,
          more = packed.size > 1;
        if (up && dy < lead * (signed(r) ? 1.1 : 0.93)) continue;
        if (
          dy < lead * (more ? 1.25 : 1.4) ||
          // The first line can also go on from the column before.
          !(
            signed(r) ||
            (more && before?.kind === "note" && unfinished(before))
          )
        )
          packed.clear();
        break;
      }
      const group = [],
        tiny = (r) =>
          !r.listed &&
          !r.given &&
          (packed.has(r) || r.size <= usual * 0.955) &&
          (apart(r) || (!r.cell && left(r) <= c.x + size * 3.5));
      for (const [n, r] of own.entries()) {
        const under = group.at(-1);
        if (!tiny(r)) break;
        if (under && r.y - under.y > lead * 2.4) {
          // On a title page the line with the name of the conference can stand
          // further below the notes on the authors.
          if (!cover || r.y - under.y > lead * 5) break;
          let top = r;
          for (const o of own.slice(n + 1)) {
            if (!tiny(o) || o.y - top.y > lead * 2.4) break;
            top = o;
          }
          if (!marker.test(top.t)) break;
        }
        group.push(r);
      }
      if (!group.length || group.at(-1).y - group[0].y > size * 36) continue;
      // On a title page the abstract itself can be all the text there is.
      if (
        cover &&
        !packed.has(group[0]) &&
        !rows.some(
          (r) => r.text && !r.edge && !r.kind && r.size > group[0].size * 1.04,
        )
      )
        continue;
      const foot = group[0].y,
        signs = group
          .map((r) => r.t)
          .join("")
          .replace(/\s/g, "");
      group.reverse();
      // Nothing stands below them, and they are no lines of a table.
      if (
        rows.some(
          (r) =>
            has(r) &&
            !r.edge &&
            !r.turned &&
            r.kind !== "info" &&
            r.y < foot - 1,
        ) ||
        group.filter((r) => r.gaps > 1).length > group.length * 0.4 ||
        signs.match(/\p{L}/gu)?.length < signs.length * 0.45
      )
        continue;
      const items = [];
      let step = 0;
      for (const [n, r] of group.entries()) {
        const p = group[n - 1],
          dy = p ? p.y - r.y : 0,
          sign = line(r).match(marker)?.[0],
          named =
            !!sign &&
            // "… (4 female, mean age 26) took part": inside of a sentence.
            !(
              /^\d/.test(sign) &&
              p &&
              r.runs[0].size > r.size * 0.86 &&
              close(r.x, p.x, 1) &&
              p.end > c.end - size * 1.5 &&
              !ended.test(p.t) &&
              dy < lead * 1.2
            ) &&
            r.x < c.x + size * 2.2 &&
            // "6><|endofreply|>" is a part of a program.
            !/^\d+\s*[<>=|+]/u.test(sign) &&
            (/^[^\d]|^\d+[.)]/u.test(sign) ||
              r.runs[0].size < r.size * 0.86 ||
              r.x > c.x + size * 0.5 ||
              !p ||
              p.end < c.end - size * 3);
        if (
          !p ||
          named ||
          // Chinese papers leave more room between all of their lines.
          dy > (step || r.size * Math.max(1.25, lead / size)) * 1.35 ||
          (r.x < p.x - size * 0.8 && items.at(-1).rows.length > 1)
        )
          items.push({ rows: [], named });
        else step = step ? Math.min(step, dy) : dy;
        items.at(-1).rows.push(r);
      }
      let first = items.findIndex((o) => o.named || cover);
      // A note can go on in the next column or on the next page.
      const open = found.at(-1) || last;
      if (
        first &&
        open?.kind === "note" &&
        close(open.rows.at(-1).size, group[0].size, 0.3) &&
        unfinished(open)
      ) {
        items[0].goes = open;
        first = 0;
      }
      if (first < 0) continue;
      for (const item of items.slice(first)) {
        item.rows = item.rows.flatMap((r) => [
          r,
          ...beside.filter((o) => o.beside === r && r.mark),
        ]);
        const text = item.rows.map((r) => r.t).join(" ");
        if (text.length < 12 && !item.named && !item.goes) continue;
        const kind =
          cover &&
          !item.goes &&
          (postal(text) || !(item.named && /^[\d(（①-⑳]/u.test(text)))
            ? "info"
            : "note";
        for (const r of item.rows)
          // "| 1493" is the number of the page.
          if (wide && /^\W{0,3}\d{1,5}\W{0,3}$/.test(r.t)) r.edge = true;
          else r.kind = kind;
        item.rows = item.rows.filter((r) => !r.edge);
        if (!item.rows.length) continue;
        found.push({ kind, rows: item.rows, goes: item.goes || null });
      }
    }
    return found;
  }

  // The first page of Cell Press has the title, a drawing, the main results and,
  // beside them, the names and a summary. The paper itself begins on the next
  // page, with its title again.
  function leaflet(sheet, start, sections, heads, plain) {
    // A long list of authors can fill the page between them.
    if (!sheet || !(start?.i > sheet.i && start.i < sheet.i + 3)) return false;
    // "Correspondence" alone on its line is the name of a kind of article, too.
    const free = sheet.rows.filter(
        (r) => !r.edge && !r.turned && (!r.kind || r.kind === "label"),
      ),
      named = (name) => free.find((r) => name.test(r.t.trim())),
      who = named(/^authors$/i),
      mail = named(/^correspondence$/i),
      brief = named(/^in brief$/i),
      news = named(/^highlights$/i);
    // Older covers of iScience have the names and the highlights in the margin,
    // beside a drawing.
    if (!who && !mail && news?.x > (sheet.box[0] + sheet.box[2]) * 0.65) {
      let last = news;
      for (const r of free
        .filter((r) => close(r.x, news.x, 1) && r.y < news.y)
        .sort((a, b) => b.y - a.y)) {
        if (r.size > news.size || last.y - r.y > news.size * 3.5) break;
        r.leaf = true;
        last = r;
      }
      news.leaf = last !== news;
      if (news.leaf && !news.head) enter([news], sheet.i, sections, heads);
      sections.sort((a, b) => a.i - b.i || a.s - b.s);
      return news.leaf;
    }
    if (!who || !mail || !(brief || news)) return false;
    const right = Math.min(who.x, mail.x) - 2;
    for (const r of free) {
      if (r.place > 0.88 && (publisher.test(r.t) || r.y < mail.y))
        r.kind = "info";
      else if (r.y > who.y + who.size && !(news && r.y <= news.y)) continue;
      else if (r.x < right) r.leaf = !!news && r.y <= news.y;
      else if (brief && r.y <= brief.y) r.leaf = true;
      else r.kind = r === who || r.y <= mail.y ? "info" : "byline";
    }
    for (const r of free)
      if (r.leaf && r !== news && r !== brief && (r.head || r.opens))
        plain(r, sheet.i);
    for (const r of [news, brief])
      if (r && !r.head) enter([r], sheet.i, sections, heads);
    sections.sort((a, b) => a.i - b.i || a.s - b.s);
    return true;
  }

  // Title, authors and the journal's own lines at the top of the first page.
  const mainly = /^\s*(?:key (?:points|messages?|findings)|highlights)\s*$/iu;
  const opener =
    /^\s*(?:(?:research )?highlights|graphical abstract|key (?:points|messages?|findings)|abstract|summary|introduction)\s*[:：.]?\s*$/iu;
  const labelled =
    /^(?:background|context|importance|purpose|aims?|objectives?|methods?|results?|findings|conclusions?|applications?)\s*[:：]\s+\p{L}/iu;
  const preproof =
    /^\s*(?:journal pre-?\s?proofs?|accepted manuscript|uncorrected proofs?)\s*$/iu;
  // The publisher's sheet in front of an accepted manuscript has its title and
  // the authors in small letters, above "PII: S2352-250X(23)00085-4".
  function proofed(rows) {
    const own = rows
        .filter((r) => !r.edge && !r.turned && !r.hidden)
        .sort((a, b) => b.y - a.y),
      from = own.findIndex((r) => preproof.test(r.t)),
      to = own.findIndex((r) => /^\s*PII\s*:/i.test(r.t));
    if (from < 0 || to < from + 2) return null;
    const lines = own.slice(from + 1, to),
      n = lines.findIndex(
        (r, k) => k && lines[k - 1].y - r.y > lines[k - 1].size * 1.7,
      ),
      title = lines.slice(0, n < 0 ? 1 : n);
    for (const r of own)
      r.kind = title.includes(r)
        ? "title"
        : lines.includes(r)
          ? "byline"
          : "info";
    return { title, body: null, proof: true };
  }
  function front(rows, blocks, columns, m, start, i, heads) {
    const sheet = proofed(rows);
    if (sheet) return sheet;
    const { size, lead, font } = m;
    // The name of the library, that of the journal, and "Published in final edited
    // form as: …" stand above the title of a manuscript.
    const above = rows
        .filter((r) => !r.edge && !r.turned && !r.kind && r.place < 0.25)
        .sort((a, b) => b.y - a.y),
      ends = above.findIndex(
        (r, k) =>
          k && above[k - 1].y - r.y > Math.max(above[k - 1].size * 1.9, 20),
      ),
      banner = above.slice(0, ends < 0 ? 0 : ends);
    if (banner.some((r) => manuscript.test(r.t)))
      for (const r of banner) r.kind = "info";
    const free = rows.filter((r) => !r.edge && !r.turned && !r.kind && !r.leaf),
      // The name of the journal can be larger than the title.
      journal = (r) =>
        heads.some(
          (t) =>
            bare(t) === bare(r.t) &&
            (/\d{4}/.test(t) ||
              // "iScience" stands alone above the title, and on the next pages.
              (r.place < 0.14 &&
                r.t.length < 40 &&
                free.filter(
                  (o) => o.y < r.y && o.size < r.size && o.size > size * 1.5,
                ).length > 1)),
        ) ||
        free.some(
          (o) =>
            Math.abs(o.y - r.y) < r.size * 3 &&
            /^(?:journal homepage|contents lists? available)/i.test(o.t),
        ),
      // A page without a title begins with a heading: what comes behind it is
      // only one in still larger letters.
      opening = rows.find((r) => r.head && called(r.t, common)),
      long = (r) => PaperOutline.weight(r.t),
      larger = (share) =>
        free.filter(
          (r) =>
            r.size > size * share &&
            r.place < 0.6 &&
            /\p{L}{2}/u.test(r.t) &&
            !covering(r.t) &&
            !(opening && r.s >= opening.s && r.size < opening.size * 1.04),
        ),
      clear = larger(1.18),
      // Some journals print it hardly larger than the text, but in bold.
      bold = larger(1.08).filter((r) => r.font !== font && long(r) > 15),
      strong = clear.some((r) => long(r) > 7)
        ? clear
        : bold.some((r) => r.place < 0.3)
          ? bold.filter((r) => r.place < 0.3)
          : free.some((r) => covering(r.t))
            ? bold
            : clear,
      real = strong.filter((r) => !genre.test(r.t) && !journal(r)),
      large = real.some((r) => long(r) > 7) ? real : strong,
      top = most(
        large.map((r) => [r.size, 1]).length
          ? large.map((r) => [r.size, r.size * (long(r) > 7 ? 100 : 1)])
          : [],
      );
    const sizes = [
        ...new Set(large.filter((r) => long(r) > 7).map((r) => r.size)),
      ].sort((a, b) => b - a),
      big = sizes[0] ?? top;
    if (!big) return null;
    const first = rows.findIndex(
        (r) => large.includes(r) && close(r.size, big, big * 0.04),
      ),
      title = [];
    let series = null;
    for (const r of rows.slice(first)) {
      const p = title.at(-1),
        // "…的延續和交融—" goes on with the line below it, and so does what has
        // brackets around it.
        more =
          p &&
          title.length < 4 &&
          (/[—–－─:：]\s*$/u.test(p.t) || /^[—–－─（(]/u.test(r.t)) &&
          r.size > big * 0.6 &&
          p.y - r.y < big * 3.2 &&
          !covering(r.t),
        // The name of a course or a series, in smaller letters of another type.
        // It would have had its place in the line above it.
        apart =
          p &&
          r.font !== p.font &&
          r.size < p.size * 0.97 &&
          p.end - p.x + r.end - r.x < Math.max(...rows.map((o) => o.end - o.x));
      if (
        p &&
        ((!more &&
          (apart ||
            // Names can be nearly as large, but they have raised numbers.
            (r.size < big * 0.97 && raised([r]).length > 1) ||
            !close(r.size, big, big * 0.12) ||
            p.y - r.y > big * 1.9)) ||
          p.y - r.y < 0 ||
          r.kind)
      ) {
        if (apart) series = r;
        break;
      }
      title.push(r);
    }
    const last = title.at(-1),
      // The lines of a text, without the dates that can stand right above it.
      own = (b) =>
        b.rows.slice(
          b.rows.slice(0, 3).findLastIndex((r) => boxed.test(r.t)) + 1,
        ),
      told = free.filter((r) => r.y < last.y && labelled.test(r.t)),
      // An abstract can do without a name: "Background: …", "Method: …".
      opens =
        start?.i === i
          ? rows.find((r) => r.s <= start.s && start.s < r.e)
          : told.length > 2 && told[0],
      // In some files the title comes after the text that stands below it.
      follows = (r) => r.s > last.s || r.top < last.low,
      prose = (rows) => {
        const text = rows.map((r) => r.t).join(" ");
        return rows.length > 3 && !details.test(text) && !postal(text);
      },
      texts = blocks
        .filter(
          (b) =>
            b.text &&
            follows(b.rows[0]) &&
            b.size > size * 0.78 &&
            !b.rows[0].kind &&
            !b.rows[0].leaf,
        )
        .map(own)
        .filter(prose)
        .map((rows) => rows[0]),
      found =
        opens && follows(opens)
          ? opens
          : texts.find((r) => r.s > last.s) || texts[0] || null,
      // "Introduction" ends the lines of the authors, too.
      main =
        found && opening && opening.s > last.s && opening.s < found.s
          ? opening
          : found,
      // Some journals print the main results in front of the abstract.
      points =
        main &&
        free.find(
          (r, n) =>
            mainly.test(r.t) &&
            follows(r) &&
            r.s < main.s &&
            r.n < 30 &&
            close(r.x, main.x, size) &&
            free.slice(n + 1, n + 3).every((o) => o.text && o.y < r.y),
        ),
      body = points || main;
    for (const r of title) r.kind = "title";
    const left = Math.min(...title.map((r) => r.x)),
      right = Math.max(...title.map((r) => r.end)),
      aside = [];
    for (const r of free) {
      if (r.kind) continue;
      // Small print beside the title can go on further down.
      const over = aside.at(-1),
        beside =
          (r.low > last.low && (r.x > right || r.end < left)) ||
          (over &&
            over.at === r.at - 1 &&
            close(over.size, r.size, 0.3) &&
            over.y - r.y > 0 &&
            over.y - r.y < r.size * 3.5 &&
            over.x < r.end &&
            r.x < over.end);
      if (beside) aside.push(r);
      if (beside || r.low > title[0].top - 2) r.kind = "info";
    }
    // Without any text all of the page is a list of authors, but not when it is the
    // cover of a report.
    const alone =
      !body &&
      m.types.length > 3 &&
      !free.some((r) => r.text && !r.kind && long(r) > 40);
    if (!body && !(start?.i > i) && !alone) return { title, body: null };
    let low = last.low,
      reach = lead * 8,
      box = null;
    const within = (r) => columns.some((c) => r.x < c.end && r.end > c.x),
      zone = free
        .filter(
          (r) =>
            !r.kind &&
            (!body ||
              (r.s < body.s
                ? // The text below the abstract can come first in the file.
                  r.y > body.y || !r.solid || !prose(r.block.rows)
                : r.low > body.top &&
                  within(r) &&
                  !(r.text && prose(r.block.rows)))),
        )
        .sort((a, b) => b.y - a.y);
    for (const r of zone) {
      if (low - r.top > reach || r.size < size * 0.6) continue;
      // A paragraph of Chinese between the authors and the abstract.
      if (
        r.block.rows.length > 1 &&
        r.block.rows
          .map((o) => o.t)
          .join("")
          .match(/[。；]/gu)?.length > 1
      )
        continue;
      if (r !== series) reach = lead * 4;
      low = Math.min(low, r.low);
      r.kind = "byline";
    }
    // Small print beside the title and the authors.
    for (const r of zone)
      if (!r.kind && !r.text && r.low > low - 2) r.kind = "info";
    // Boxes such as "Edited by" stand among the lines of the authors.
    for (const r of rows) {
      if (r.kind !== "byline") {
        if (r.kind !== "info") box = null;
        continue;
      }
      if (
        boxed.test(spaced(r.t)) ||
        notice.test(r.t) ||
        (box &&
          close(r.x, box.x, size * 0.6) &&
          close(r.size, box.size, box.size * 0.12))
      ) {
        box = r;
        r.kind = "info";
      } else {
        box = null;
        if (
          /^(?:doi\b|https?:|©|copyright)/i.test(r.t) ||
          /^[^:：]{0,12}(?:日期|[編编][號号]|年度|期[間间])[^:：]{0,6}[:：]/u.test(
            r.t,
          )
        )
          r.kind = "info";
        // The raised numbers behind the names, on lines of their own.
        else if (!/\p{L}/u.test(r.t)) {
          r.edge = r.n < 4;
          r.kind = r.edge ? undefined : "info";
        }
      }
    }
    // The dates and key words below "ARTICLE INFO" can come after the name of the
    // abstract that they stand beside.
    const about = rows.find((r) => /^article ?info/i.test(spaced(r.t)));
    if (about && body && about.end < body.x) {
      let { y } = about;
      about.kind ||= "info";
      for (const r of rows
        .filter(
          (o) =>
            o.y < y &&
            close(o.x, about.x, size) &&
            o.end < body.x &&
            !o.edge &&
            !o.turned,
        )
        .sort((a, b) => b.y - a.y)) {
        if (r.head || y - r.y > lead * 3) break;
        r.kind ||= "info";
        if (r.kind === "info") r.text = r.solid = false;
        y = r.y;
      }
    }
    if (alone) for (const r of free) r.kind ||= "info";
    return { title, body, points, told: told.includes(opens) ? told : [] };
  }
  // "* Jane Doe" with the address of this author on the next line.
  const contactOf =
    /^(?:[*∗⁎✉&]\s*)?(?:\p{Lu}[\p{L}.'’–-]*\s+){2,6}(?:[^\s@]+@[^\s@]+\.\p{L}{2,}[;,]?\s*){1,3}$/u;
  // Such small print can also stand above the text of the second page, or at the
  // end of the paper.
  const beyond =
    /^(?:[*∗⁎]\s*)?(?:address (?:all )?correspondence to\b|correspond(?:ence|ing authors?)(?:\s*[:.(]| \p{Lu}| (?:to|concerning|should)\b)|\(?received:? .{4,50}\baccepted\b|abbreviations?:? (?=\S*\p{Lu}\S*[,:=] |\p{Lu})|(?:electronic )?supplementary (?:material|information) the online version\b)/iu;
  const questions =
    /^\s*nature (?:portfolio|research)\s*\|\s*reporting (?:summary|checklist)\s*$/iu;
  const addressee = /^\s*address correspondence to\s*[:：]\s*$/i;
  // "See Online for appendix" and "For the study protocol see …" in the margin.
  const pointer =
    /^(?:see (?:online|(?:comment|articles?|editorial) pages?)\b|for [^.;]{3,120}? see (?:online\b|appendix\b|https?:|www\.))/i;
  function outside(blocks, columns, { size }, early, addresses) {
    let above = null;
    for (const b of blocks) {
      if (b.size > size * 0.965) continue;
      const rows = b.rows.filter((r) => !r.kind),
        beside = columns.every((c) => b.end < c.x || b.x > c.end),
        // The addresses stand in the margin of the page behind a cover.
        whole = beside && addresses,
        // Key words can stand above the list of abbreviations, and thanks above
        // the address.
        from = rows.findIndex((r, n) => {
          const t = n ? r.t : rows.map((o) => o.t).join(" ");
          return n
            ? /^(?:abbreviations?: |correspondence should be addressed )/i.test(
                t,
              )
            : whole ||
                beyond.test(t) ||
                (beside &&
                  (pointer.test(t) ||
                    // Its last line can stand further to the right.
                    (above?.y > r.y && above.y - r.y < r.size * 1.6)));
        });
      above = null;
      if (
        from >= 0 &&
        // Below a table they belong to it.
        (early(rows[from]) || !/^abbreviation/i.test(rows[from].t)) &&
        rows.every((r) => !r.edge && !r.turned && !r.head && !r.listed)
      ) {
        for (const r of rows.slice(from)) r.kind = "info";
        if (beside) above = rows.at(-1);
      }
    }
  }
  // Addresses, dates and licences also stand below the text of a title page, or
  // beside it.
  function margins(blocks, { size }) {
    let box = null;
    const parts = [];
    for (const b of blocks)
      for (const [n, r] of b.rows.entries()) {
        const free =
          !r.edge && !r.turned && !r.kind && !r.head && !r.opens && !r.leaf;
        if (free && n && parts.at(-1)) parts.at(-1).push(r);
        else parts.push(free ? [r] : null);
      }
    for (const rows of parts) {
      const text = rows?.map((r) => r.t).join(" ");
      if (!rows || (keys.test(text) && !boxed.test(text))) {
        box = null;
        continue;
      }
      const [r] = rows,
        small = r.size < size * 0.955;
      if (
        notice.test(text) ||
        postal(text) ||
        (small && rows.length < 5 && contactOf.test(text)) ||
        (small && boxed.test(spaced(text))) ||
        (small &&
          box &&
          close(r.x, box.x, size * 0.6) &&
          close(r.size, box.size, box.size * 0.12) &&
          rows.length < 4)
      ) {
        box = r;
        for (const o of rows) o.kind = "info";
      } else box = null;
    }
  }

  const upper = (t) => /\p{Lu}{3}/u.test(t) && !/\p{Ll}{2}/u.test(t);
  // "Table 1" with a line of "_____" below it and another one at its end: all that
  // stands between them belongs to the table.
  const ruled =
    /^\s*(?:[_＿]\s*){20,}$|^\s*(?:[‗─━—═]\s*){20,}$|^\s*(?:[-=]\s*){30,}$/u;
  function between(rows, titles) {
    for (const cap of titles) {
      const from = rows.indexOf(cap.rows.at(-1)) + 1,
        first = rows.findIndex((r, k) => k >= from && !r.edge);
      if (!cap.table || first < from || !ruled.test(rows[first].t)) continue;
      const next = rows.findIndex((r, k) => k > from && r.kind === "caption"),
        last = rows
          .slice(0, next < 0 ? rows.length : next)
          .findLastIndex((r) => ruled.test(r.t));
      if (last === first) continue;
      for (const r of rows.slice(first, last + 1)) {
        if (r.edge || r.kind) continue;
        r.text = r.solid = r.head = r.opens = false;
        r.cell = r.ruled = true;
      }
    }
  }

  // Lines that are headings, with all of their lines. Whatever only looks like
  // one stands in the middle of a paragraph, a formula or a drawing.
  function headings(rows, columns, page, heads, m) {
    const { size, lead, font, styles, counts, late } = m;
    const behind = new RegExp(
      `^(?:${PaperOutline.publicationLabel.source})\\s*$`,
      "iu",
    );
    const style = (r) => r.font + " " + r.size;
    // An appendix can have a type of its own for its text.
    const texts = rows.filter(
        (r) => r.text && close(r.size, size, size * 0.05),
      ),
      own = most(texts.map((r) => [r.font, r.n])),
      usual = new Set([font, ...(texts.length > 20 ? [own] : [])]);
    // "1. Biology" with "2. Physics" right below it is a list. So is "C) the
    // same" with "D) none of them".
    const count = (r) => {
        const [, n, letter] =
          r?.t.match(/^(?:(\d{1,2})[.)]|([A-Z])\))\s/) || [];
        return letter ? letter.charCodeAt(0) : Number(n);
      },
      listed = (a, b) =>
        count(b) === count(a) + 1 &&
        close(a.x, b.x, size * 1.2) &&
        Math.abs(a.y - b.y) < lead * 1.7,
      // Between two items there can be a smaller list, further to the right.
      item = (n) =>
        [-1, 1].some((d) => {
          for (let k = n + d; rows[k] && Math.abs(k - n) < 7; k += d) {
            const o = rows[k];
            if (o.edge || o.kind) return false;
            if (count(o) === count(rows[n]) + d && close(o.x, rows[n].x, size))
              return true;
            if (
              o.x < rows[n].x + size ||
              !/^[(（]?[a-z\d]{1,3}[)）.]\s/.test(o.t)
            )
              return false;
          }
          return false;
        });
    for (const h of heads) {
      const n = rows.findIndex((r) => r.s <= h.s && h.s < r.e),
        r = rows[n];
      if (!r || r.kind || r.edge || r.turned || r.drawn) continue;
      if (h.e <= h.s) {
        h.kept = true;
        continue;
      }
      // A button of the publisher.
      if (updates.test(r.t)) {
        r.kind = "info";
        continue;
      }
      if (r.more) continue;
      // "J. Neurophysiol. 103, 1988–2001" in the narrow columns of a list.
      if (columns[r.col]?.below && !called(h.title, common)) continue;
      // "• Graph Construction 1. Construct a graph" is an item with a list.
      if (
        /\p{L}{2}/u.test(page.text.slice(r.s, h.s)) &&
        !heads.some((o) => o !== h && o.kept && o.s < r.s + 2 && o.e <= h.s)
      )
        continue;
      // "二. 參考文獻 (References)"
      if (
        han.test(h.title) &&
        h.e < r.e &&
        /^\s*[(（]\s*\p{Script=Latin}[^()（）.。]{2,60}[)）]\s*$/u.test(
          page.text.slice(h.e, r.e),
        )
      ) {
        h.e = r.e;
        h.title = page.text.slice(h.s, h.e);
      }
      // Key words are no chapter.
      if (keyWords.test(h.title)) continue;
      // The name of an author can look like one, but not with a raised number.
      if (
        /^\p{Lu}[^\d.:]{3,40}$/u.test(h.title.replace(/[\d\s*,∗†‡]+$/u, "")) &&
        raised([r]).some(([, e]) => e >= h.e - 1) &&
        h.title.split(/\s+/).length < 6
      )
        continue;
      // "(1) A short line" is only one with a paragraph of its own below it.
      if (/^[（(]\s*\d/.test(h.title)) {
        const own = rows[n + 1],
          after = rows[n + 2];
        if (
          !own?.text ||
          !after ||
          own.x - Math.min(r.x, after.x) < size * 0.8 ||
          own.end < own.block.end - size * 3 ||
          r.end > r.block.end - size * 3
        )
          continue;
      }
      const c = columns[r.col],
        known = plainly.test(h.title),
        whole =
          h.e >= r.e - 2 ||
          // The sign of a footnote behind it.
          (/^\s*(?:\d{1,3}|[*∗†‡§]{1,2})\s*$/.test(page.text.slice(h.e, r.e)) &&
            r.runs.at(-1).size < r.runs[0].size * 0.85),
        way = PaperOutline.wayOf(h.title),
        full = (o) => o.end > o.block.end - size * 2.2,
        // "ﬁ" can have a font of its own.
        begins = (o) =>
          (
            o.runs.find(
              ({ s, n }) =>
                !/^(?:ff?[il]?|[ﬀ-ﬄ])$/.test(page.text.slice(s, s + n).trim()),
            ) || o.runs[0]
          ).font,
        // The next or last line of the same block in the same type.
        with_ = (o, p) =>
          !!o &&
          !!p &&
          o.block === p.block &&
          !o.kind &&
          !p.kind &&
          o.font === p.font &&
          begins(o) === begins(p) &&
          (!/\s/.test(p.t) || upper(o.t) === upper(p.t)),
        plain = usual.has(r.font) && close(r.size, size, size * 0.05);
      if (
        !/\p{L}{3}|\p{Script=Han}|\d\s*\.?\s+\p{Lu}{2}/u.test(h.title) &&
        // "7.1 A DA M AX" is a name in small capitals.
        !/^[\dA-Z]{1,2}(?:\.\d+)+\.?\s+(?:\p{Lu}+\s){2,}\p{Lu}+$/u.test(h.title)
      )
        continue;
      if (!h.sure && !known && equals.test(h.title)) continue;
      if (
        plain &&
        (listed(rows[n - 1], r) || listed(r, rows[n + 1]) || item(n))
      )
        continue;
      // "Religion    Most favoured words" is the first line of a table.
      const room = r.runs.findIndex(
        (o, k) => k && o.x - r.runs[k - 1].end > r.size * 1.3,
      );
      if (
        !h.sure &&
        whole &&
        room > 0 &&
        /\p{Ll}{3}/u.test(page.text.slice(r.s, r.runs[room].s)) &&
        !/[:：.]\s*$/u.test(page.text.slice(r.s, r.runs[room].s))
      ) {
        for (const o of r.block.rows)
          if (o.gaps) {
            o.text = o.solid = false;
            o.cell = true;
          }
        continue;
      }
      // "Answer:" above an answer.
      if (plain && !h.sure && !known && whole && /^\S+\s*:$/.test(r.t))
        continue;
      // "1. 您覺得自己是美食家嗎？您是如何定位的？" is a question of a survey.
      if (
        plain &&
        way >= 0 &&
        han.test(h.title) &&
        /[。；！？](?=.*\p{L})|，.*？\s*$/u.test(h.title)
      )
        continue;
      // "1. Too small. Many are": only the first words of an item are bold.
      if (
        whole &&
        !h.sure &&
        !usual.has(r.font) &&
        usual.has(r.runs[0].font) &&
        usual.has(r.runs.at(-1).font) &&
        full(r) &&
        rows[n + 1]?.block === r.block
      )
        continue;
      // "3. 功能無法分出主從、…；" in bold goes on in the next line, and the rest of
      // the item has the usual type.
      const following = rows[n + 1];
      if (
        whole &&
        !plain &&
        way >= 0 &&
        han.test(h.title) &&
        /[。；！？]|，[^，]+，/u.test(h.title) &&
        full(r) &&
        following?.block === r.block &&
        following.runs[0].font === r.runs.at(-1).font &&
        following.runs.some((o) => usual.has(o.font))
      )
        continue;
      const p = rows[n - 1];
      // "Appendix I." or "task." is the end of a sentence that began above it.
      if (
        whole &&
        /[.。]\s*$/u.test(r.t) &&
        (/^\p{Ll}+(?:\s\p{Ll}+){0,2}\W*$/u.test(r.t) ||
          (p?.block === r.block &&
            !p.kind &&
            !p.head &&
            close(p.size, r.size, 0.3) &&
            p.y - r.y < lead * 1.3 &&
            full(p) &&
            !ended.test(p.t)))
      )
        continue;
      if (
        usual.has(r.font) &&
        r.size < size * 1.05 &&
        p?.block === r.block &&
        !p.kind &&
        p.font === r.font &&
        (whole || p.runs[0].font === r.runs[0].font) &&
        full(p) &&
        // Chinese headings with a number often have the type of the text.
        !(
          way >= 0 &&
          han.test(h.title) &&
          (ended.test(p.t) ||
            (!full(r) &&
              !ended.test(r.t) &&
              rows[n + 1]?.text &&
              rows[n + 1].x > r.x + size * 1.5 &&
              r.x < r.block.x + size * 0.3))
        )
      )
        continue;
      // "1. 本研究模式經驗證後，發現": an item of a list that fills its line.
      if (
        way > 1 &&
        plain &&
        c &&
        whole &&
        han.test(h.title) &&
        r.end > c.end - size * 2 &&
        (rows[n + 1]?.text
          ? r.y - rows[n + 1].y < lead * 2.6
          : !rows.slice(n + 1).some((o) => !o.edge))
      )
        continue;
      // Words in another type can also open a line in mid-sentence.
      if (!whole && p?.block === r.block && !ended.test(p.t) && full(p))
        continue;
      // The last one of the key words, on a line of its own.
      if (
        !h.sure &&
        !known &&
        p?.block === r.block &&
        /[,;，；、]\s*$/u.test(p.t) &&
        r.block.rows.slice(0, 5).some(keyed)
      )
        continue;
      // A line of a paragraph in a larger type, or the first line of one whose
      // sentence goes on below it.
      if (
        whole &&
        !h.sure &&
        !known &&
        way < 0 &&
        (r.size > size * 1.05
          ? r.block.rows.length > 6 &&
            r.block.rows.every((o) => close(o.size, r.size, 0.3)) &&
            p?.block === r.block &&
            full(p) &&
            !ended.test(p.t)
          : plain &&
            following?.block === r.block &&
            following.font === r.font &&
            /^\p{Ll}/u.test(following.t))
      )
        continue;
      let from = n,
        to = n;
      if (whole) {
        const hangs = (a, b) =>
            !plain &&
            counting.test(r.t) &&
            !counting.test(b.t) &&
            b.x > r.x + size &&
            b.x < r.x + size * 5 &&
            a.y - b.y < r.size * 1.6,
          // The first word of the next line had no room on this one.
          cramped = (a, b) =>
            !plain &&
            !han.test(a.t) &&
            close(a.x, b.x, 1) &&
            !counting.test(b.t) &&
            a.y - b.y < r.size * 1.6 &&
            a.end +
              ((a.end - a.x) / a.t.length) * (b.t.split(/\s/)[0].length + 1) >
              a.block.end;
        // The bookmark has the words of the next line, too.
        const known = (o) =>
          h.sure && !!o && o.s < h.e && o.s > r.s && !o.kind && !o.edge;
        while (
          to - n < 4 &&
          (known(rows[to + 1]) ||
            (with_(rows[to], rows[to + 1]) &&
              (full(rows[to]) ||
                rows[to].broken ||
                hangs(rows[to], rows[to + 1]) ||
                cramped(rows[to], rows[to + 1]))))
        )
          to++;
        // The sentence is not over yet.
        if (
          with_(rows[to], rows[to + 1]) &&
          /^\p{Ll}/u.test(rows[to + 1].t) &&
          rows.slice(n, to + 1).some((o) => o.broken)
        )
          continue;
        // One with a number of its own begins right here.
        const own =
          (way >= 0 && han.test(h.title)) ||
          /^(?:\d{1,2}(?:\.\d{1,2})+\.?|[IVX]{1,5}\.)\s/.test(h.title);
        while (
          !plain &&
          !own &&
          with_(rows[from - 1], rows[from]) &&
          n - from < 4
        )
          from--;
        // A paragraph in the same type is no heading.
        if (to > n && plain) continue;
        if (to - from > 3) continue;
        if (from < n && rows.slice(from, n).some((o) => o.head)) continue;
      }
      if ((plain || !known) && !called(h.title, common)) {
        const by = [rows[from - 1], rows[to + 1]].some(
          (o) =>
            o &&
            !o.text &&
            !o.kind &&
            Math.abs(o.y - r.y) < lead * 1.7 &&
            (o.cell || equals.test(o.t)),
        );
        if (by || (whole && equals.test(r.t))) continue;
      }
      const below = (o, y = r.y, room = lead * 5) =>
          (o.text || o.kind === "caption") &&
          y - o.y > 0 &&
          y - o.y < room &&
          r.x < o.end,
        next = rows.slice(to + 1, to + 4),
        // "Participants" and "Patient demographics" can stand between "Methods"
        // and the text.
        smaller = (o) =>
          o.size > size * 1.05 &&
          o.size < r.size &&
          !o.gaps &&
          o.col === r.col &&
          close(o.x, r.x, 1),
        above =
          next.some(
            (o, k) =>
              below(o) ||
              (k &&
                next.slice(0, k).every(smaller) &&
                below(o, next[k - 1].y) &&
                below(o, r.y, lead * 9)),
          ) ||
          // The key words beside an abstract can come between its name and its text.
          (called(h.title, summary) &&
            rows.some((o) => close(o.x, r.x, size * 0.6) && below(o)));
      if (
        // The abstract can begin beside a column with dates and key words.
        (r.cell && !called(h.title, summary)) ||
        !(
          r.text ||
          above ||
          // The list of references can be wider than the text above it.
          ((c ? r.x < c.x + size * 0.6 : called(h.title, sources)) &&
            r.size >= size * 0.95 &&
            r.gaps < 2 &&
            known) ||
          // Only a figure stands below it, but it looks like the other headings.
          (c &&
            whole &&
            !r.gaps &&
            r.size > size * 1.1 &&
            close(r.x, c.x, size * 0.3) &&
            styles.get(style(r)) > 2) ||
          // "附錄二 …" in the middle of its line, with a table below it.
          (known && han.test(h.title) && r.size > size * 1.2 && r.gaps < 2)
        )
      )
        continue;
      // The words of a drawing have the type of a heading, too. What follows them
      // is another one of these words, or the title of the drawing. "12 Blocks" is
      // one of them where no chapter has the number 11.
      const count = /^\d+\s/.test(h.title) ? parseInt(h.title, 10) : 0;
      if (
        whole &&
        !h.sure &&
        (count > 1
          ? !counts.has(count - 1) && !styles.has(style(r))
          : !known) &&
        !(styles.get(style(r)) > 2) &&
        !behind.test(h.title)
      ) {
        const { y, size: em } = rows[to],
          next = rows
            .filter(
              (o) =>
                !o.edge && o.y < y - em * 0.3 && o.x < r.end && o.end > r.x,
            )
            .reduce((a, b) => (a && a.y >= b.y ? a : b), null),
          title = rows.find(
            (o) =>
              o.kind === "caption" &&
              o.y < y &&
              o.x < r.end &&
              o.end > r.x &&
              !tabular.test(o.t),
          );
        if (
          next &&
          (next.kind === "caption"
            ? next === title && y - next.y < lead * 2.6
            : !next.kind &&
              y - next.y < lead * 5 &&
              // A drawing can have whole lines, in a smaller type.
              ((!next.text &&
                !heads.some((o) => o.s >= next.s && o.s < next.e)) ||
                (!!title &&
                  !rows.some(
                    (o) =>
                      o.solid &&
                      !o.edge &&
                      !o.kind &&
                      o.y < y &&
                      o.y > title.y &&
                      o.x < r.end &&
                      o.end > r.x,
                  ))))
        )
          continue;
      }
      // "Background: From the …" in an example set in typewriter letters.
      if (
        late &&
        !whole &&
        !h.sure &&
        way < 0 &&
        !usual.has(r.font) &&
        r.size < size * 0.95 &&
        r.runs.every((o) => o.font === r.font)
      )
        continue;
      h.kept = true;
      if (!whole) {
        r.opens = true;
        continue;
      }
      // The first words of a paragraph can be a heading of more than one line. It
      // ends where the type changes, and the bookmark knows it, too.
      if (h.sure && to > from && h.e > rows[to].s && h.e < rows[to].e - 2) {
        rows[from].opens = true;
        continue;
      }
      const type = new Set(rows[from].runs.map((o) => o.font)),
        rest = rows
          .slice(from + 1, to + 2)
          .find((o) => o.runs.some(({ font }) => !type.has(font))),
        ends = rest?.runs.findIndex(({ font }) => !type.has(font)),
        before = rows[rows.indexOf(rest) - 1];
      if (
        !plain &&
        ends > 0 &&
        rest.block === before.block &&
        !rest.kind &&
        full(before) &&
        ![...type].some((font) => usual.has(font))
      ) {
        const end = rest.runs[ends - 1],
          words = page.text.slice(rest.s, end.s + end.n),
          mark = /[.:]$/.test(words)
            ? ""
            : page.text.slice(end.s + end.n).match(/^\s*[.:](?=\s)/)?.[0];
        if (
          !/[.:?!]\s*$/.test(before.t) &&
          mark !== undefined &&
          words.length < 90
        ) {
          h.s = rows[from].s;
          h.e = end.s + end.n + mark.length;
          h.title = page.text.slice(h.s, h.e).replace(/\s*[.:]$/, "");
          rows[from].opens = true;
          continue;
        }
      }
      // Sentences set in another type, such as a quotation, are no headings. A
      // bookmark can name a long one.
      if (
        to > from &&
        !(h.sure && h.s <= rows[from].s && h.e >= rows[to].e - 2)
      ) {
        const joined = page.text.slice(rows[from].s, rows[to].e);
        if (
          joined.length > 170 ||
          /[。！？；]|，[^，]*，|[.!?]\s+\p{Lu}[^.]*[.!?]\s|[,;，、]$/u.test(
            joined,
          )
        ) {
          h.kept = false;
          continue;
        }
      }
      if (from < n || to > n) {
        h.s = rows[from].s;
        h.e = rows[to].e;
        h.title = page.text.slice(h.s, h.e);
      }
      // "二. 參考文獻" can have "(References)" on the line below it.
      const other = rows[to + 1];
      if (
        han.test(h.title) &&
        other &&
        !other.kind &&
        !other.edge &&
        /^[(（]\s*\p{Script=Latin}[^()（）.。]{2,60}[)）]\s*$/u.test(other.t) &&
        rows[to].y > other.y &&
        rows[to].y - other.y < r.size * 2.6
      )
        to++;
      rows.slice(from, to + 1).forEach((o, k) => {
        o.head = true;
        o.more = k > 0;
      });
      styles.set(style(r), (styles.get(style(r)) || 0) + 1);
    }
  }
  // Numbers also count the items of a list, and the chapters where a thesis tells
  // how it is built. The boxes of a drawing can repeat the names of chapters.
  function lists(sheets, heads, plain) {
    const own = [];
    for (const { rows, i } of sheets)
      for (const r of rows) {
        if (r.edge || r.kind || r.more) continue;
        const h =
          r.head && heads[i].find((h) => h.kept && h.s >= r.s && h.s < r.e);
        if (!h) {
          if (own.length) own.at(-1).last = false;
        } else if (han.test(h.title))
          own.push({
            r,
            i,
            way: PaperOutline.wayOf(h.title),
            n: PaperOutline.countOf(h.title),
            name: bare(h.title.replace(counting, "")),
            last: true,
          });
      }
    const drop = (rows) => {
      for (const { r, i } of rows) plain(r, i);
    };
    for (const { i } of sheets) {
      const chapters = own.filter((o) => o.i === i && o.way === 0);
      if (chapters.length > 2) drop(chapters);
    }
    let run = [];
    for (const o of [...own, null]) {
      const p = run.at(-1);
      if (o && p?.last && o.way > 1 && o.way === p.way && o.n === p.n + 1)
        run.push(o);
      else {
        if (run.length > 2) drop(run);
        run = o ? [o] : [];
      }
    }
    // "5. 您認為…的差別在哪裡？" stands between "4. 您覺得…" and "6. 在您的…", which
    // are sentences in the same type.
    const lines = sheets.flatMap(({ rows }) =>
      rows.filter((r) => !r.edge && !r.kind),
    );
    drop(
      own.filter(
        ({ r, way, n }) =>
          way > 1 &&
          n > 0 &&
          r.head &&
          lines.some((o, k) => {
            if (
              o.head ||
              !close(o.x, r.x, 3) ||
              !close(o.size, r.size, 0.2) ||
              o.font !== r.font ||
              o.runs[0].font !== r.runs[0].font ||
              Math.abs(k - lines.indexOf(r)) > 12
            )
              return false;
            const next = lines[k + 1];
            return (
              PaperOutline.wayOf(o.t) === way &&
              Math.abs(PaperOutline.countOf(o.t) - n) === 1 &&
              (/[。？！；]/u.test(o.t) ||
                (next?.block === o.block && next.x > o.x))
            );
          }),
      ),
    );
    const names = new Set(own.filter((o) => o.way >= 0).map((o) => o.name));
    drop(own.filter((o) => o.way < 0 && names.has(o.name)));
  }
  // The parts of an abstract, such as "Methods and analysis". They either all
  // begin a paragraph of their own, or all of them stand inside of one.
  const portion =
    /^(?:background|context|rationale|(?:study )?(?:objectives?|aims?|purposes?|designs?|hypothes[ei]s)|introduction|(?:materials and )?methods?(?: and (?:materials|results|findings|analys[ei]s))?|patients and methods|settings?|participants|interventions?|(?:main |key |principal )?(?:results?|findings|outcomes?(?: measures?)?)|(?:main )?conclusions?|interpretation|significance|discussion|limitations)$/i;
  function parts(sheets, sections, heads, pages, start) {
    if (!start) return;
    const own = [];
    for (const { rows, i } of sheets) {
      if (i < start.i || i > start.i + 1) continue;
      for (const r of rows) {
        if (r.edge || r.kind || (i === start.i && r.s < start.s)) continue;
        const first = i === start.i && r.s < start.e;
        if ((r.head && !first) || keyed(r)) {
          own.push(null);
          break;
        }
        if (!first) own.push({ r, i });
      }
      if (own.at(-1) === null) break;
    }
    const all = own.filter(Boolean),
      known = all.filter(({ r }) => r.opens),
      text = ({ i }, b) => pages[i].text.slice(b.s, b.s + b.n).trim(),
      usual = (o) => {
        const to = o.r.runs.findIndex((b) => b.font !== o.r.runs[0].font);
        return (
          to > 0 &&
          portion.test(
            pages[o.i].text
              .slice(o.r.s, o.r.runs[to].s)
              .trim()
              .replace(/\s*[:：.]$/, ""),
          )
        );
      },
      // "Rationale", "Objective", "Methods": only their type tells what they are.
      named = known.length ? [] : all.filter(usual),
      // Names of genes can have the same type.
      strict = known.every(usual),
      font = (known[0] || named[0])?.r.runs[0].font;
    if (
      (!known.length && named.length < 3) ||
      [...known, ...named].some(({ r }) => r.runs[0].font !== font)
    )
      return;
    const drop = ({ r, i }) => {
      r.opens = false;
      for (const h of heads[i]) if (h.s >= r.s && h.s < r.e) h.kept = false;
    };
    if (
      all.some((o) =>
        o.r.runs.some(
          (b, k) =>
            k > 0 &&
            b.font === font &&
            o.r.runs[k - 1].font !== font &&
            (strict
              ? portion.test(text(o, b).replace(/[:.]$/, ""))
              : /^\p{Lu}[\p{L}\s/&,-]{2,50}[:.]?$/u.test(text(o, b))) &&
            /[.!?)]$/.test(text(o, o.r.runs[k - 1])),
        ),
      )
    ) {
      known.forEach(drop);
      return;
    }
    for (const [n, o] of all.entries()) {
      const { r, i } = o,
        p = all[n - 1]?.r,
        to = r.runs.findIndex((b) => b.font !== font);
      if (r.opens || to < 1 || (p && !ended.test(p.t))) continue;
      const title = pages[i].text
        .slice(r.s, r.runs[to].s)
        .trimEnd()
        .replace(/\s*[:：.]$/, "");
      if (!/^\p{Lu}[\p{L}\s/&,-]{2,60}$/u.test(title)) continue;
      const h = {
        title,
        i,
        s: r.s,
        e: r.s + title.length,
        depth: 1,
        y: null,
        kept: true,
      };
      r.opens = true;
      sections.push(h);
      heads[i].push(h);
    }
    sections.sort((a, b) => a.i - b.i || a.s - b.s);
  }
  // Some papers print the important words of their sentences in bold. "Shallow"
  // at the beginning of "Shallow networks have been around" is one of them.
  function stressed(sheets, heads, pages, plain) {
    const inside = new Map(),
      add = (font, n) => inside.set(font, (inside.get(font) || 0) + n),
      doubtful = [];
    for (const { rows, i } of sheets) {
      const { text } = pages[i];
      for (const r of rows) {
        if (!r.text || r.kind || r.head) continue;
        for (const [k, b] of r.runs.entries()) {
          const a = r.runs[k - 1];
          if (
            a &&
            a.font !== b.font &&
            b.n > 3 &&
            /[\p{L},(]\s*$/u.test(text.slice(a.s, a.s + a.n))
          )
            add(b.font, 1);
        }
        const h =
          r.opens && heads[i].find((h) => h.kept && h.s >= r.s && h.s < r.e);
        if (!h) continue;
        // Real ones end with a full stop or a colon, at least most of them.
        if (
          /[.:：。—–-]\s*$/u.test(text.slice(h.s, h.e)) ||
          /^\s*[.:：。—–-]/u.test(text.slice(h.e, h.e + 3))
        )
          add(r.runs[0].font, -50);
        else if (
          !h.sure &&
          PaperOutline.wayOf(h.title) < 0 &&
          !called(h.title, common)
        )
          doubtful.push([r, i]);
      }
    }
    for (const [r, i] of doubtful)
      if (inside.get(r.runs[0].font) > 12) plain(r, i);
  }
  // Takes some lines as a heading that nobody has found yet.
  function enter(own, i, sections, heads) {
    const h = {
      title: own.map((o) => o.t).join(" "),
      i,
      s: own[0].s,
      e: own.at(-1).e,
      depth: 0,
      y: null,
      kept: true,
    };
    own.forEach((o, k) => {
      o.head = true;
      o.more = k > 0;
    });
    sections.push(h);
    heads[i].push(h);
  }
  // Headings with words that are found in sentences too, such as "Regulation:
  // Can it work?". They are printed like the others, on lines of their own.
  function others(sheets, sections, heads, m, about) {
    const { from, to, cover, start, after } = about,
      { size, lead, font } = m;
    const name = (r) => r.runs[0].font + " " + Math.round(r.runs[0].size * 2),
      same = (r) => r.runs.every((b) => b.font === r.runs[0].font),
      types = new Map();
    for (const { rows } of sheets)
      for (const r of rows)
        if (r.head && !r.more && same(r) && r.font !== font)
          types.set(name(r), (types.get(name(r)) || 0) + 1);
    const heading = (t) =>
        t.length > 5 &&
        t.length < 170 &&
        // "fMRI data acquisition"
        /^\p{Ll}?[\p{Lu}\p{Lt}]/u.test(t) &&
        /\p{L}{4}/u.test(t) &&
        !/[.,;:，。；：-]$|@|https?:|\b(?:university|department|institute|copyright)\b/iu.test(
          t,
        ),
      // "Direct and Indirect Health Effects"
      titled = (t) => {
        const words = t.match(/\p{L}{4,}/gu) || [];
        return (
          words.length > 2 &&
          words.every((w) => /^\p{Lu}/u.test(w)) &&
          !/[.,;:?!)\d]$/u.test(t)
        );
      };
    // Lines in a type of their own, each at the edge of its column with some text
    // right below it, are headings as well. Nothing else has this type then.
    const alone = new Map(),
      told = new Map();
    for (const { rows, columns, i } of sheets) {
      if (i < cover || i === start?.i || (from && i > from.i)) continue;
      for (let n = 0; n < rows.length; n++) {
        const r = rows[n],
          c = columns[r.col];
        if (r.edge || r.kind || r.head || r.turned || r.drawn || !same(r))
          continue;
        if (r.runs[0].font === font || !c || r.cell) continue;
        const own = [r];
        while (
          own.length < 3 &&
          rows[n + own.length]?.block === r.block &&
          !rows[n + own.length].head &&
          same(rows[n + own.length]) &&
          name(rows[n + own.length]) === name(r)
        )
          own.push(rows[n + own.length]);
        const last = own.at(-1),
          next = rows[n + own.length],
          p = rows[n - 1],
          fits =
            !r.opens &&
            !r.gaps &&
            close(r.x, c.x, size * 0.6) &&
            last.end < c.end - size * 2 &&
            heading(own.map((o) => o.t).join(" ")) &&
            !!next?.text &&
            !next.head &&
            // It can begin with the name of a smaller part: "Preprocessing. We …"
            !(same(next) && next.runs[0].font === r.runs[0].font) &&
            next.col === r.col &&
            next.end > c.x + (c.end - c.x) * 0.6 &&
            last.y - next.y > 0 &&
            last.y - next.y < lead * 2.6 &&
            (!p ||
              p.head ||
              !!p.kind ||
              p.edge ||
              p.y < r.y ||
              (p.y - r.y > lead * 1.2 && (ended.test(p.t) || p.short)));
        const list = fits ? alone : told;
        list.set(name(r), [...(list.get(name(r)) || []), { own, i }]);
        n += own.length - 1;
      }
    }
    for (const [key, list] of alone) {
      const known = types.get(key) || 0,
        other = told.get(key)?.length || 0;
      if (
        known
          ? list.length > 1 && other <= list.length * 0.5
          : list.length > 3 && other <= list.length * 0.25
      )
        for (const { own, i } of list) enter(own, i, sections, heads);
    }
    for (const sheet of sheets) {
      const { rows, columns, titles, i } = sheet,
        found = (own) => enter(own, i, sections, heads);
      for (const [n, r] of rows.entries()) {
        const p = rows[n - 1],
          late = after(r, i, from);
        if (late && !after(r, i, to)) continue;
        // Nature's sign beside the title.
        if (updates.test(r.t)) {
          r.kind ||= "info";
          continue;
        }
        // The names above the abstract are no headings.
        if (i < cover || (i === cover && start?.i === i && r.s < start.s))
          continue;
        // Alone above a figure, or in an appendix with a smaller type.
        const c = columns[r.col];
        if (
          !r.text &&
          c &&
          !(r.kind || r.head || r.opens || r.edge || r.cell || r.turned) &&
          !r.gaps &&
          types.get(name(r)) > 1 &&
          r.size > size * 1.05 &&
          same(r) &&
          (titles.length || late) &&
          heading(r.t) &&
          (r.x < c.x + size * 0.6 ||
            close(r.x + r.end, c.x + c.end, size * 2)) &&
          !rows.some(
            (o) =>
              o !== r &&
              !o.edge &&
              !o.turned &&
              Math.abs(o.y - r.y) < lead * 1.2 &&
              o.x < c.end &&
              o.end > c.x,
          )
        ) {
          found([r]);
          continue;
        }
        if (
          !p ||
          !r.text ||
          r.kind ||
          r.head ||
          r.opens ||
          r.edge ||
          r.cell ||
          r.inline ||
          !same(r)
        )
          continue;
        const own = [r],
          like = types.get(name(r)) > 1,
          plain = !like && !late && (i > cover || start?.i === i),
          above = p.head || p.kind || ended.test(p.t),
          room = p.y - r.y > lead * 1.5 || p.y < r.y,
          apart = p.block !== r.block && p.y - r.y > lead * 1.75;
        while (
          like &&
          own.length < 4 &&
          rows[n + own.length]?.block === r.block &&
          name(rows[n + own.length]) === name(r) &&
          same(rows[n + own.length])
        )
          own.push(rows[n + own.length]);
        const next = rows[n + own.length],
          t = own.map((o) => o.t).join(" "),
          last = own.at(-1),
          // The next word had room on this line, so it ends here on purpose.
          wide = (o) => (o.end - o.x) / Math.max(1, o.t.length),
          ends =
            !!next?.text &&
            last.end + wide(last) * (next.t.split(/\s/)[0].length + 2) <
              Math.max(columns[r.col]?.end || 0, last.block.end);
        if (
          own.length > 3 ||
          !next?.text ||
          next.head ||
          // "The questions are:" has the first of them right below it.
          (p.block === r.block &&
            /[:：]\s*$/u.test(p.t) &&
            p.y - r.y < lead * 1.25) ||
          // "Ada Example, Ben Sample, and": the first line of a paragraph.
          (plain &&
            !ends &&
            next.block === last.block &&
            r.x > next.x + size * 0.6) ||
          name(next) === (like ? name(r) : "") ||
          // The names of some authors in bold, and then what they have done.
          (next.block === last.block &&
            last.end > last.block.end - size * 3 &&
            /^\p{Ll}/u.test(next.t)) ||
          next.col !== r.col ||
          r.y - next.y > lead * 4 ||
          next.y > r.y ||
          !heading(t) ||
          !(like
            ? above || room
            : plain &&
              above &&
              (ends
                ? p.head || room
                : apart && /^[^\d(;]{25,}\s\p{Lu}[\p{L}’'-]*$/u.test(t)) &&
              titled(t) &&
              r.font === font)
        )
          continue;
        found(own);
      }
    }
    sections.sort((a, b) => a.i - b.i || a.s - b.s);
  }
  const summary =
    /^(?:abstract|summary|(?:中文|英文|論文|论文|內容|内容)?摘要)$/i;
  const common = new RegExp(
    /^(?:abstract|summary|introduction|background|related work|methods?|methodology|materials|participants|procedure|results?|findings|experiments?|evaluation|(?:general )?discussion|limitations|conclusions?|references|acknowledge?ments?|appendix.*)$/
      .source +
      "|" +
      PaperOutline.chapters.source,
    "iu",
  );

  // The height at which the text begins on pages as large as each of these, the
  // same on two of them at least. Above it stands the name of the journal, often
  // as a drawing without any words.
  function crowns(sheets, size) {
    const tops = sheets.map(({ rows }) =>
      Math.max(...rows.filter((r) => r.solid && !r.edge).map((r) => r.top)),
    );
    return sheets.map(({ box }) => {
      const alike = tops
        .filter(
          (y, n) =>
            Number.isFinite(y) &&
            sheets[n].box.every((v, k) => close(v, box[k], 1)),
        )
        .sort((a, b) => b - a);
      return alike.find((y, n) => close(alike[n + 1], y, size * 0.5));
    });
  }
  // The room that a figure or table takes, above or below its title.
  function room(cap, rows, columns, box, { size, lead }) {
    const col = columns.find(
        (c) => cap.x > c.x - size * 1.6 && cap.end < c.end + size * 1.6,
      ),
      left = Math.min(...columns.map((c) => c.x), cap.x),
      right = Math.max(...columns.map((c) => c.end), cap.end),
      stops = rows.filter(
        (r) => r.stop && (!cap.rows.includes(r) || cap.under?.includes(r)),
      ),
      // The number of the page can stand beside the text.
      heads = rows.filter(
        (r) =>
          r.edge &&
          !r.hidden &&
          !r.turned &&
          r.end > left - size &&
          r.x < right + size,
      ),
      look = (x, end) => {
        const over = stops.filter((r) => r.x < end - 2 && r.end > x + 2),
          above = over.filter((r) => (r.top + r.low) / 2 > cap.top),
          below = over.filter((r) => (r.top + r.low) / 2 < cap.low);
        const up = Math.min(
            box[3] - size * 1.2,
            ...heads.filter((r) => r.low > cap.top).map((r) => r.low),
            ...above.map((r) => r.low),
          ),
          down = Math.max(
            box[1] + size * 1.2,
            ...heads.filter((r) => r.top < cap.low).map((r) => r.top),
            ...below.map((r) => r.top),
          ),
          inside = (r, low, top) => {
            const y = (r.top + r.low) / 2,
              middle = (r.x + r.end) / 2;
            return (
              !r.edge &&
              !r.stop &&
              !cap.rows.includes(r) &&
              y > low &&
              y < top &&
              middle > x - size &&
              middle < end + size
            );
          };
        return [
          { x, end, low: cap.top, top: up, up: true },
          { x, end, low: down, top: cap.low, up: false },
        ].map((o) => ({
          ...o,
          rows: rows.filter((r) => inside(r, o.low, o.top)),
        }));
      };
    // The name of a graphical abstract doesn't tell how wide its drawing is. The
    // words beside the drawing do.
    if (cap.below) {
      const [, { low }] = look(cap.x, cap.end);
      return look(
        Math.min(left, cap.x),
        Math.min(
          box[2] - Math.max(0, cap.x - box[0]),
          ...stops
            .filter((r) => r.x > cap.end && r.low < cap.low && r.top > low)
            .map((r) => r.x - size * 1.5),
        ),
      );
    }
    const beside = stops.some(
      (r) =>
        r.top > cap.low + 2 &&
        r.low < cap.top - 2 &&
        (r.end < cap.x || r.x > cap.end) &&
        (!col || (r.end > col.x && r.x < col.end)),
    );
    if (beside && (!col || cap.end - cap.x < (col.end - col.x) * 0.75))
      return look(cap.x - size * 0.5, cap.end + size * 0.5);
    if (!col || columns.length < 2) return look(left, right);
    return look(col.x, col.end).map((o, k) => ({
      ...o,
      // A figure can be wider than its title, when nothing stands beside it.
      wide: () => {
        const all = look(left, right)[k],
          high = all.top - all.low;
        return high > lead * 2 &&
          high > o.top - o.low - lead * 1.5 &&
          o.rows.every((r) => all.rows.includes(r))
          ? all
          : null;
      },
    }));
  }
  // Springer prints narrow titles beside figures that go on into the other column,
  // Cell Press to the right of them. No text stands there, although the words of
  // the figure can be as large.
  function flanked(titles, rows, columns, { size, font }) {
    const last = columns.findLast((c) => !c.below),
      middle = (r) => (r.top + r.low) / 2;
    for (const cap of titles) {
      const own = cap.end - cap.x,
        left = columns.find((c) => close(cap.x, c.x, 3)),
        col =
          left ||
          (cap.x > last?.x + size * 3 && close(cap.end, last.end, size * 2)
            ? last
            : null);
      if (
        !col ||
        (cap.table && !left) ||
        (left && col === last) ||
        cap.rows.length < 3 ||
        own > (col.end - col.x) * (left ? 0.6 : 0.75) ||
        !even(cap, 0.5)
      )
        continue;
      const others = rows.filter(
          (r) => !r.edge && !r.turned && !cap.rows.includes(r),
        ),
        // The text, or another title, and all that stands below this one.
        foreign = (r) => {
          const c = columns[r.col] || col;
          return (
            r.kind ||
            (left ? r.x < cap.end + size * 0.5 : r.end > cap.x - size * 0.5) ||
            (r.text &&
              wordy(r.t) &&
              (r.end - r.x > (c.end - c.x) * 0.6 ||
                // Text can also go around a narrow figure.
                (r.block.rows.length > 2 &&
                  r.font === font &&
                  close(r.size, size, size * 0.05))))
          );
        },
        // A heading below the figure stands alone at the edge of its column.
        alone = (r) => {
          const c = columns[r.col];
          return (
            !!c &&
            close(r.x, c.x, size * 0.6) &&
            /\p{L}{4}/u.test(r.t) &&
            !others.some(
              (o) =>
                o !== r && close(o.y, r.y, size) && o.x < c.end && o.end > c.x,
            )
          );
        },
        inside = others.filter(
          (r) => middle(r) < cap.top && middle(r) > cap.low,
        );
      if (
        inside.some(foreign) ||
        // A picture has no words. Then the other column is empty.
        (cap.rows.length < 5 &&
          inside.length < 3 &&
          others.some(
            (r) =>
              r.end > col.end &&
              middle(r) < cap.top + size * 3 &&
              middle(r) > cap.low - size * 3,
          ))
      )
        continue;
      for (const [d, edge] of [
        [1, cap.top],
        [-1, cap.low],
      ])
        for (const r of others
          .filter((o) => (middle(o) - edge) * d >= 0)
          .sort((a, b) => (a.y - b.y) * d)) {
          if (foreign(r) || alone(r)) break;
          inside.push(r);
        }
      for (const r of inside) {
        r.text = r.solid = false;
        r.drawn = true;
      }
      if (left) cap.over = last.end;
    }
  }
  // The lines of a title are as long as each other. Those of its parts, "(A) …"
  // and "(B) …", can end earlier.
  function even(cap, least) {
    const own = cap.end - cap.x,
      wide = (r, share) => r.end - cap.x >= own * share;
    return cap.rows.length > 8
      ? cap.rows.filter((r) => wide(r, 0.85)).length >= cap.rows.length * 0.6
      : cap.rows.slice(0, -1).every((r) => wide(r, least));
  }
  // Some journals print a narrow title beside its figure. The lines of the title
  // end long before the column does.
  function aside(cap, { rows, columns, box, titles }, { size, lead }) {
    const own = cap.end - cap.x;
    let col = columns.find((c) => cap.x > c.x - size && cap.end < c.end + size);
    if (cap.over && col) col = { x: col.x, end: cap.over };
    // The figure can have more than one column, and the title the rest of the
    // page. Then it begins where no column does.
    if (
      col &&
      columns.length > 1 &&
      cap.x > col.x + size * 3 &&
      close(cap.end, col.end, size * 2) &&
      !columns.some((c) => close(c.x, cap.x, size * 2))
    )
      col = { x: Math.min(...columns.map((c) => c.x)), end: col.end };
    if (
      !col ||
      cap.rows.length < 3 ||
      own > (col.end - col.x) * 0.45 ||
      !even(cap, 0.65)
    )
      return null;
    const first = close(cap.x, col.x, 3);
    if (!first && cap.x < col.x + (col.end - col.x) * 0.55) return null;
    const x = first ? cap.end + size * 1.4 : col.x,
      end = first ? col.end : cap.x - size * 1.4,
      over = rows.filter(
        (r) =>
          (r.stop || r.edge) &&
          !r.hidden &&
          !r.turned &&
          (!cap.rows.includes(r) || cap.under?.includes(r)) &&
          r.x < end &&
          // The next title can be as narrow as this one.
          r.end > (r.kind === "caption" ? Math.min(x, col.x) : x),
      ),
      middle = (r) => (r.top + r.low) / 2;
    if (over.some((r) => middle(r) < cap.top && middle(r) > cap.low))
      return null;
    const up = Math.min(
        box[3] - size * 1.2,
        ...over.filter((r) => middle(r) > cap.top).map((r) => r.low),
      ),
      // The figure or the table above goes on below its title, down to the top of
      // this one.
      top = titles.some(
        (t) =>
          t !== cap &&
          close(t.low, up, 1) &&
          (t.table
            ? rows.some(
                (r) => !r.edge && !r.stop && r.low > cap.top && r.top < t.low,
              )
            : cap.over && t.over),
      )
        ? Math.min(up, cap.top + size * 1.2)
        : up,
      low = Math.max(
        box[1] + size * 1.2,
        ...over.filter((r) => middle(r) < cap.low).map((r) => r.top),
      );
    return {
      x,
      end,
      low,
      top,
      rows: rows.filter(
        (r) =>
          !r.edge &&
          !r.stop &&
          !cap.rows.includes(r) &&
          middle(r) > low &&
          middle(r) < top &&
          r.x > x - size &&
          r.end < end + size,
      ),
    };
  }
  // A table below its title, and right below it a figure above its title: both
  // look into the same room. The lines of the table end where the gap is.
  function shared(a, b, { size, lead }) {
    const lines = [];
    for (const r of [...a.rows].sort((p, q) => q.y - p.y)) {
      const last = lines.at(-1);
      if (last && last.y - r.y < size * 0.6)
        last.low = Math.min(last.low, r.low);
      else lines.push({ y: r.y, low: r.low });
    }
    if (lines.length < 2) return;
    const steps = lines.slice(1).map((l, k) => lines[k].y - l.y),
      usual = [...steps.slice(0, 7)].sort((p, q) => p - q)[
        Math.min(steps.length, 7) >> 1
      ],
      n = steps.findIndex((d) => d > Math.max(usual * 1.9, lead * 1.7)),
      last = lines[n < 0 ? lines.length - 1 : n],
      next = n < 0 ? a.low : lines[n + 1].y + size;
    const cut = last.low - Math.min((last.low - next) / 2, lead * 0.8);
    if (last.low - a.low < lead * 3) {
      // The table has all of its room. The figure in one of the columns goes on
      // below it.
      if (a.low - b.low < lead * 3) return;
    } else a.low = cut;
    b.top = cut;
    a.rows = a.rows.filter((r) => r.y > cut);
    b.rows = b.rows.filter((r) => r.y < cut);
  }
  // The text behind a table in smaller type is no part of it.
  function only(cap, own, { font }) {
    if (!cap.table || !own || /^alg/i.test(cap.rows[0].t)) return own;
    if (own.filter((r) => !r.solid).length < own.length * 0.6) return own;
    let n = own.length;
    while (n && own[n - 1].solid && own[n - 1].font === font) n--;
    return n > 2 ? own.slice(0, n) : null;
  }
  function steps(cap, rows, { size, lead }) {
    const run = (d) => {
      const own = [];
      let last = d > 0 ? cap.rows.at(-1) : cap.rows[0];
      // All lines of an algorithm can stand a little further to the right than
      // its title and the text.
      const first = rows[last.at + 1],
        inside =
          d > 0 && /^alg/i.test(cap.rows[0].t) && first?.x > cap.x + size * 0.6;
      for (let n = last.at + d; rows[n]; n += d) {
        const r = rows[n],
          dy = Math.abs(last.y - r.y);
        if (r.edge || r.kind || r.head || r.turned || dy > lead * 3.2) break;
        // The first line of the text behind it can stand further to the right.
        const left = r.text && !stepped.test(r.t) ? r.block.x : r.x;
        if (inside && Math.min(r.x, left) < first.x - size * 0.3) break;
        const full =
          !inside &&
          r.text &&
          !stepped.test(r.t) &&
          !assigned.test(r.t) &&
          r.end > r.block.end - 3 &&
          r.block.rows.length > 2;
        if (full) break;
        own.push(r);
        last = r;
      }
      while (own.length && !stepped.test(own.at(-1).t) && d < 0) own.pop();
      const steps = own.filter(
        (r) => stepped.test(r.t) || assigned.test(r.t),
      ).length;
      return own.length > 2 && steps >= (inside ? 1 : own.length * 0.4)
        ? own
        : null;
    };
    return cap.table ? run(1) || run(-1) : run(-1) || run(1);
  }
  // Two texts side by side, such as answers that are compared. The title goes
  // across both.
  function paired(cap, rows, columns, { size, lead }) {
    const c = columns.find(
      (c) => cap.x > c.x - size * 1.6 && cap.end < c.end + size * 1.6,
    );
    if (!c || !cap.table) return null;
    const inside = rows.filter(
        (r) =>
          !r.edge &&
          !r.turned &&
          (!r.kind || r.kind === "caption") &&
          !cap.rows.includes(r) &&
          r.x > c.x - size &&
          r.end < c.end + size * 1.6,
      ),
      run = (d) => {
        const own = [];
        let last = d > 0 ? cap.low : cap.top;
        for (const r of inside
          .filter((r) => (d > 0 ? r.top < cap.low + 2 : r.low > cap.top - 2))
          .sort((a, b) => (b.y - a.y) * d)) {
          const gap = d > 0 ? last - r.top : r.low - last,
            full = r.x < c.x + size * 0.3 && !r.cell,
            // "Allowed Prompt:" above the first answer.
            head = r.head && (d > 0 || !own.some((o) => close(o.x, r.x, 2)));
          if (r.kind || full || head || gap > lead * 1.8) break;
          own.push(r);
          last = d > 0 ? Math.min(last, r.low) : Math.max(last, r.top);
        }
        const pairs = own.filter((r) =>
          own.some(
            (o) =>
              // Their lines do not always have the same height.
              close(o.y, r.y, lead * 0.55) &&
              o.x > r.end + size * 0.5 &&
              spoken(o.t) > 5 &&
              spoken(r.t) > 5 &&
              cap.x < r.end &&
              cap.end > o.x,
          ),
        );
        return pairs.length > 2 && own.some((r) => r.solid || r.head)
          ? own
          : null;
      };
    return run(-1) || run(1);
  }

  // The words of a drawing can be as large as the text, but in another type. They
  // stand beside each other above the title of the figure.
  function pictured(cap, rows, columns, { size, lead, font }) {
    if (cap.table || cap.below) return null;
    const c =
        columns.length > 1 &&
        columns.find(
          (c) => cap.x > c.x - size * 1.6 && cap.end < c.end + size * 1.6,
        ),
      x = c ? c.x : Math.min(...columns.map((c) => c.x), cap.x),
      end = c ? c.end : Math.max(...columns.map((c) => c.end), cap.end),
      own = [],
      usual = new Set([
        font,
        most(rows.filter((r) => r.solid && !r.kind).map((r) => [r.font, r.n])),
      ]),
      like = (r) =>
        rows.filter(
          (o) => !o.head && o.font === r.font && close(o.size, r.size, 0.3),
        ).length > 2;
    for (const r of rows
      .filter(
        (r) =>
          !r.edge &&
          !r.turned &&
          !r.hidden &&
          !cap.rows.includes(r) &&
          r.low > cap.top - 2 &&
          r.x < end &&
          r.end > x,
      )
      .sort((a, b) => a.y - b.y)) {
      const col = columns[r.col];
      if (
        r.kind ||
        usual.has(r.font) ||
        (r.head && !like(r)) ||
        (col &&
          r.block?.rows.length > 2 &&
          r.x < col.x + size * 2 &&
          r.end > col.end - size * 2)
      )
        break;
      own.push(r);
    }
    const next = (a, b) =>
        b.x > a.end + size * 0.5 &&
        Math.min(a.top, b.top) - Math.max(a.low, b.low) > size * 0.3,
      pairs = own.filter((r) => own.some((o) => next(r, o))),
      beside = own.filter((r) => own.some((o) => next(r, o) || next(o, r)));
    // Other words can stand above the drawing, such as the lines of a program.
    let n = own.length;
    for (let k = own.length - 1; k >= 0; k--) {
      if (beside.includes(own[k])) break;
      if (!k || own[k].low - own[k - 1].top > lead * 0.8) n = k;
    }
    const words = own.slice(0, n);
    return pairs.length > 2 && words.some((r) => r.stop) ? words : null;
  }
  // A table in the type of the text: most of its lines have several cells.
  function gridded(cap, rows, columns, { size, lead }) {
    if (!cap.table) return null;
    const c = columns.find(
        (c) => cap.x > c.x - size * 1.6 && cap.end < c.end + size * 1.6,
      ),
      free = rows
        .filter(
          (r) =>
            !r.edge && !r.turned && !r.hidden && !r.kind && r.top < cap.low + 2,
        )
        .sort((a, b) => b.y - a.y),
      // The words of a column that begin and end where its text does.
      full = (r) => {
        const own = columns[r.col];
        return (
          own &&
          r.text &&
          !r.gaps &&
          r.x < own.x + size * 2.5 &&
          r.end > own.end - size * 2
        );
      };
    const run = (x, end) => {
      const lines = [];
      for (const r of free) {
        if (r.x > end + size || r.end < x - size) continue;
        const line = lines.at(-1);
        if (line && line[0].y - r.y < size * 0.45) line.push(r);
        else lines.push([r]);
      }
      let last = -1,
        y = cap.low,
        n = 0;
      for (const [k, line] of lines.entries()) {
        if (y - line[0].top > lead * 3.6 || line.some(full)) break;
        const cells = line.filter((r) => /[\p{L}\p{N}]/u.test(r.t)),
          several =
            cells.length > 1 &&
            (cells.some((r) => r.col < 0 || r.gaps) ||
              cells.some((r, k) =>
                cells.some((o, i) => i > k && o.col === r.col),
              ));
        if (!several) continue;
        last = k;
        n++;
        y = Math.min(...line.map((r) => r.low));
      }
      const own = lines.slice(0, last + 1).flat();
      return n > 3 && n > last * 0.5 && own.some((r) => r.stop) ? own : null;
    };
    const left = Math.min(...columns.map((c) => c.x), cap.x),
      right = Math.max(...columns.map((c) => c.end), cap.end);
    return (c && run(c.x, c.end)) || run(left, right);
  }

  const fits = (o, { lead }) => o.rows.length > 0 || o.top - o.low > lead * 3.3;
  // A table can also be made of sentences. Its frame keeps them away from both
  // margins of the column.
  function framed(cap, rows, columns, { size, lead }) {
    const run = (d) => {
      const own = [];
      let last = d > 0 ? cap.rows.at(-1) : cap.rows[0];
      for (let n = last.at + d; rows[n]; n += d) {
        const r = rows[n],
          c = columns[r.col];
        if (
          !c ||
          r.edge ||
          r.kind ||
          r.turned ||
          r.x < c.x + size * 0.3 ||
          r.end > c.end - size * 0.3 ||
          Math.abs(last.y - r.y) > lead * 2.4
        )
          break;
        own.push(r);
        last = r;
      }
      const left = Math.min(...own.map((r) => r.x));
      return own.length > 4 &&
        own.filter((r) => close(r.x, left, 1)).length > own.length * 0.6
        ? own
        : null;
    };
    return cap.table ? run(-1) || run(1) : null;
  }

  // What every row of the paper is. The rows keep their places in the text.
  function sort(pages, sections) {
    const all = pages.map(rowsOf);
    if (all.some((rows) => !rows)) return null;
    hide(all);
    edges(all, pages);
    const m = measure(all, sections, pages);
    if (!m.size) return null;
    all.forEach((rows, i) => united(rows, m.columns[i], m));
    const mixed = all.map((rows, i) =>
      [arrange(rows, m.columns[i], m), marks(rows, m)].some(Boolean),
    );
    pulled(all, m);
    const heads = pages.map((_, i) =>
        sections.filter((h) => h.i === i && h.s >= 0),
      ),
      // What turned out to be a note, a title or a step is no heading.
      plain = (r, i) => {
        r.head = r.opens = r.more = false;
        for (const h of heads[i]) if (h.s >= r.s && h.s < r.e) h.kept = false;
      };
    // Headings first: they tell where the list of references ends.
    let guide = false,
      last = null;
    const styles = new Map(),
      counts = new Set(sections.map((h) => parseInt(h.title, 10)));
    const sheets = all.map((rows, i) => {
      guide = guides(rows, guide);
      const columns = m.columns[i],
        own = { ...m, size: m.types[i], lead: m.leads[i] },
        blocks = blocksOf(rows, columns, own),
        titles = captions(rows, columns, own, last);
      if (i) grids(rows, blocks, titles, own);
      flanked(titles, rows, columns, own);
      singles(rows, blocks, columns, titles, own);
      between(rows, titles);
      headings(rows, columns, pages[i], heads[i], {
        ...own,
        styles,
        counts,
        late: i > 2,
      });
      last =
        rows.findLast((r) => r.solid && !r.kind && !r.edge && !r.turned) ||
        last;
      return {
        rows,
        columns,
        blocks,
        titles,
        i,
        box: pages[i].box || [0, 0, 0, 0],
      };
    });
    lists(sheets, heads, plain);
    stressed(sheets, heads, pages, plain);
    // The outline has the order in which the headings are read, too.
    const moved = sheets.map(({ rows, i }) => i > 0 && sided(rows, m.types[i])),
      place = (h) => all[h.i].findIndex((r) => r.s <= h.s && h.s < r.e),
      inOrder = () => {
        const at = (h) => (mixed[h.i] && h.s >= 0 ? place(h) : h.s);
        sections.sort((a, b) => a.i - b.i || at(a) - at(b));
      },
      after = (r, i, h) =>
        !!h &&
        (i > h.i || (i === h.i && (moved[i] ? r.at >= place(h) : r.s >= h.s)));
    if (moved.some(Boolean)) {
      moved.forEach((is, i) => (mixed[i] ||= is));
      inOrder();
    }
    const start = sections.find((h) => called(h.title, summary)),
      // Some journals name them on the first page too, where they list the chapters.
      ends = sections.filter((h) => called(h.title, sources)),
      list = sections.indexOf(ends.find((h) => h.kept) || ends[0]),
      from = sections[list] || entries(sheets, sections, heads),
      // The journals called "Trends in …" print it beside the references.
      sidebar = (h) => /^outstanding questions$/i.test(h.title.trim()),
      // "英文部分" and "期刊論文" divide a Chinese list, in a smaller type.
      typeOf = (h) =>
        all[h.i].find((r) => r.s <= h.s && h.s < r.e)?.runs[0].size || 0,
      part = (h) =>
        han.test(from.title) &&
        han.test(h.title) &&
        !called(h.title, common) &&
        !/^附|[簡简]介|[聲声]明/u.test(h.title) &&
        (typeOf(h) < typeOf(from) * 0.96 ||
          /^(?:[（(]?[一二三四五六七八九十\d]{1,2}[）)、.．]*\s*)?(?:(?:中|英|外|西|日|[華华])文|[網网][路絡络站]|[專专][書书著]|[書书]籍|期刊|[報报][紙纸章]|其他|古籍)(?!章)/u.test(
            h.title,
          )),
      to =
        list < 0
          ? from?.to
          : sections
              .slice(list + 1)
              .find((h) => h.kept && h.e > h.s && !part(h) && !sidebar(h));
    // Before the title page there can be a sheet of the publisher or library.
    let cover = 0;
    const added = ({ rows, blocks }) =>
      provided.test(rows.map((r) => r.t).join(" ")) &&
      !blocks.some(
        (b) =>
          b.text &&
          b.rows.length > 5 &&
          !provided.test(b.rows.map((r) => r.t).join(" ")),
      );
    // Its text can also have a type of its own, when the paper has no abstract.
    const strange = ({ rows }) => !rows.some((r) => r.solid || r.head);
    while (
      cover < (start?.i ?? (sheets.length > 2 ? 1 : 0)) &&
      added(sheets[cover]) &&
      (start || strange(sheets[cover]))
    )
      cover++;
    parts(sheets, sections, heads, pages, start);
    others(sheets, sections, heads, m, { from, to, cover, start, after });
    // "Acknowledgments: We want to thank …" can follow the last reference.
    let thanks = null;
    const listing = (rows, i) => {
      const box = sections.find((h) => h.kept && h.i === i && sidebar(h));
      for (const r of rows) {
        r.listed =
          after(r, i, from) && !after(r, i, to) && !(box && r.s >= box.s);
        if (r.listed && /^acknowledge?ments?\s*[:：]\s*\S/i.test(r.t))
          thanks ||= { r, i };
        r.given =
          !!thanks && (i > thanks.i || (i === thanks.i && r.at >= thanks.r.at));
        if (r.given) r.listed = false;
      }
    };
    const leaf = leaflet(sheets[cover], start, sections, heads, plain);
    let open = null;
    for (const sheet of sheets) {
      const { rows, columns, blocks, i } = sheet;
      listing(rows, i);
      // The questions of the publisher, behind the article.
      if (i > cover && rows.some((r) => questions.test(r.t))) {
        for (const r of rows) if (!r.edge) r.kind = "info";
        sheet.titles.length = 0;
      }
      sheet.small = feet(
        rows,
        columns,
        { ...m, size: m.types[i] },
        i === cover,
        open,
      );
      open =
        sheet.small.at(-1) ||
        (rows.some((r) => r.solid && !r.kind) ? null : open);
      sheet.head = null;
      if (i === cover) {
        const running = all.flat().filter((r) => r.edge && !r.hidden);
        sheet.head = front(
          rows,
          blocks,
          columns,
          m,
          start,
          i,
          running.map((r) => r.t),
        );
        const { points, told = [] } = sheet.head || {};
        for (const r of told) plain(r, i);
        if (points && !points.head) {
          enter([points], i, sections, heads);
          sections.sort((a, b) => a.i - b.i || a.s - b.s);
        }
        margins(blocks, m);
      }
      const first =
        i === cover + 1 &&
        rows.find((r) => r.head && /^(?:\d\.?\s*)?introduction$/i.test(r.t));
      outside(
        blocks,
        columns,
        m,
        (r) => i === cover || r.at < first?.at,
        leaf && i === cover + 1,
      );
      // "Address correspondence to:" with a name and an address below it.
      const letter = rows.findIndex(
        (r) => !r.edge && !r.kind && !r.head && addressee.test(r.t),
      );
      if (letter >= 0)
        for (const r of rows.slice(letter)) {
          if (r.edge) continue;
          if (r.head || r.kind || r.col !== rows[letter].col) break;
          r.kind = "info";
        }
      // An address can go on at the top of the next page.
      if (first)
        margins(
          blocks.filter((b) => b.rows.at(-1).at < first.at),
          { size: m.size },
        );
      // A long list of authors goes on above the abstract on the next page.
      const names = sheets[cover]?.head;
      // The manuscript behind it has a title page of its own.
      if (names?.proof && i > cover && i <= start?.i && start.i < cover + 5)
        for (const r of rows) {
          if (i === start.i && r.e > start.s) break;
          if (r.head && opener.test(r.t)) break;
          if (!r.edge) r.kind ||= "info";
        }
      else if (
        i > cover &&
        i <= start?.i &&
        start.i <= cover + (leaf ? 2 : 1) &&
        names &&
        (!names.body || leaf)
      )
        for (const r of rows) {
          if (r.edge || r.kind) continue;
          // The title stands above them again, and the name of the journal.
          if (leaf && r.place < 0.08 && r.n < 40 && !r.text) r.edge = true;
          else if (
            (i < start.i || r.s < start.s) &&
            !(leaf && r.size > m.size * 1.3)
          )
            r.kind = "byline";
        }
      for (const r of rows) {
        if (r.kind && (r.head || r.opens)) plain(r, i);
        r.stop =
          !!r.kind ||
          r.head ||
          r.opens ||
          r.solid ||
          r.leaf ||
          (r.text && (r.listed || i === cover));
      }
    }
    second(sheets, heads, cover, plain, m);
    repeated(sheets, cover, plain);
    if (opened(sheets[cover])) mixed[cover] = true;
    for (const { rows, i } of sheets)
      if (sided(rows, m.types[i])) {
        mixed[i] = moved[i] = true;
        listing(rows, i);
      }
    // Key words above the text of a page, and "Box 1." above its words.
    for (const { rows, i } of sheets)
      for (const r of [...rows]) {
        if (i <= cover || r.edge || r.kind || r.turned || !r.block) continue;
        const own = keyed(r)
          ? r.block.rows.slice(r.block.rows.indexOf(r))
          : loneBox.test(r.t.trim())
            ? [r]
            : null;
        if (own && lifted(rows, own)) mixed[i] = true;
      }
    legends(sheets, plain, m);
    // Whether figures stand above or below their titles differs between papers,
    // and now and then between the paper and its appendix.
    const votes = { true: 0, false: 0 },
      wanted = [];
    for (const sheet of sheets) {
      sheet.votes = { true: 0, false: 0 };
      for (const cap of sheet.titles) {
        if (cap.goes) {
          wanted.push({ sheet, cap, choice: [false, false] });
          continue;
        }
        const look = (own) => {
          for (const r of own || []) {
            r.text = r.solid = r.stop = false;
            plain(r, sheet.i);
          }
          return room(cap, sheet.rows, sheet.columns, sheet.box, m);
        };
        let [up, down] = look(
          only(
            cap,
            paired(cap, sheet.rows, sheet.columns, m) ||
              steps(cap, sheet.rows, m) ||
              gridded(cap, sheet.rows, sheet.columns, m) ||
              pictured(cap, sheet.rows, sheet.columns, m),
            m,
          ),
        );
        const own =
          !fits(up, m) &&
          !fits(down, m) &&
          framed(cap, sheet.rows, sheet.columns, m);
        if (own) [up, down] = look(own);
        // A table has words in it. Empty paper beside its title is none.
        const full = [up, down].map((o) => o.rows.length > 5),
          choice =
            cap.table &&
            full[0] !== full[1] &&
            (up.rows.length < 1 || down.rows.length < 1)
              ? full
              : [fits(up, m), fits(down, m)];
        // Words beside it, much empty paper, or no room for it anywhere else.
        const side = aside(cap, sheet, m),
          by =
            side &&
            (cap.over ||
              side.rows.length ||
              cap.rows.length > 4 ||
              !fits(up, m))
              ? side
              : null;
        // A graphical abstract has its name above it.
        if (cap.below) choice[0] = false;
        if (cap.above) choice[1] = false;
        wanted.push({ sheet, cap, up, down, choice, by });
        if (by || cap.below || cap.above || choice[0] === choice[1]) continue;
        votes[cap.table] += choice[0] ? 1 : -1;
        sheet.votes[cap.table] += choice[0] ? 1 : -1;
      }
    }
    for (const w of wanted) {
      const [up, down] = w.choice,
        { table } = w.cap,
        usual = w.sheet.votes[table] || votes[table] || (table ? -1 : 1);
      w.pick =
        w.by || ((up && down ? usual > 0 : up) ? w.up : down ? w.down : null);
      if (w.pick || table || !w.up) continue;
      // "Figure 1. Continued", and the rest of its legend without a picture.
      if (continued.test(w.cap.rows[0].t)) {
        w.cap.goes = true;
        continue;
      }
      // A drawing can be as low as two lines, when there is no room elsewhere.
      const [over, under] = [w.up, w.down].map((o) => (o.top - o.low) / m.lead);
      if (Math.max(over, under) > 2.2 && Math.min(over, under) < 1.6)
        w.pick = over > under ? w.up : w.down;
    }
    for (const w of wanted) {
      const { pick } = w;
      if (!pick?.wide) continue;
      const other = wanted.some(
        (o) =>
          o !== w &&
          o.sheet === w.sheet &&
          o.pick &&
          (o.pick.x > pick.end || o.pick.end < pick.x) &&
          o.pick.low < pick.top &&
          o.pick.top > pick.low,
      );
      w.wider = other ? null : pick.wide();
    }
    for (const w of wanted) if (w.wider) w.pick = w.wider;
    for (const { sheet, pick: a } of wanted) {
      const b =
        a?.up === false &&
        wanted.find(
          ({ sheet: s, pick: p }) =>
            s === sheet &&
            p?.up &&
            close(p.top, a.top, m.lead) &&
            p.low < a.low + m.lead &&
            p.x < a.end &&
            p.end > a.x,
        );
      if (b) shared(a, b.pick, m);
    }
    m.insets = insetsOf(sheets, m);
    for (const sheet of sheets) {
      const own = { ...m, size: m.types[sheet.i], lead: m.leads[sheet.i] };
      rest(
        sheet,
        wanted.filter((w) => w.sheet === sheet),
        own,
        cover,
      );
      // A formula can come behind the text of its column.
      for (const f of sheet.figures)
        if (f.kind === "formula" && lifted(sheet.rows, f.rows))
          mixed[sheet.i] = true;
      paragraphs(sheet, own);
    }
    boxes(sheets, heads, m);
    connect(sheets, m);
    if (mixed.some(Boolean)) inOrder();
    return { ...m, sheets, wanted, cover, start, votes };
  }

  const continued =
    /^\s*(?:suppl\S*\s+)?fig(?:ure|\.)?\s*\S+\s*[(（]?continued\b/iu;
  // A large figure can take a whole page: its title stands on the next one, or
  // goes on there, below the text.
  const elsewhere =
    /^\s*[(（]?(?:figure )?legend (?:continue[sd]\b.*|on (?:the )?(?:next|following) page)\.?\s*[)）]?\s*$/iu;
  function legends(sheets, plain, { lead }) {
    const lowest = (titles) =>
      titles.filter((t) => !t.goes).sort((a, b) => a.low - b.low)[0];
    for (const [n, sheet] of sheets.entries()) {
      const next = sheets[n + 1],
        mark = sheet.rows.find((r) => !r.turned && elsewhere.test(r.t));
      if (!mark || !next) continue;
      if (!/continue/i.test(mark.t)) {
        const cap = lowest(next.titles);
        if (!cap) continue;
        cap.goes = true;
        mark.edge = mark.text = mark.solid = false;
        mark.kind = "label";
        const { top, low, s, e } = mark;
        sheet.titles.push({
          rows: [mark],
          files: [],
          table: false,
          lone: true,
          x: cap.x,
          end: cap.end,
          top,
          low,
          s,
          e,
        });
        continue;
      }
      const cap = lowest(sheet.titles),
        size = cap?.rows.at(-1).size,
        own = [];
      mark.edge = true;
      mark.kind = undefined;
      for (const r of next.rows
        .filter((r) => !r.edge && !r.turned && !r.hidden)
        .sort((a, b) => a.y - b.y)) {
        if (
          r.head ||
          (r.kind && r.kind !== "note") ||
          !close(r.size, size, 0.35) ||
          (own.length && r.low - own.at(-1).top > lead * 1.2)
        )
          break;
        own.push(r);
      }
      if (!own.length) continue;
      own.sort((a, b) => a.at - b.at);
      for (const r of own) {
        r.kind = "caption";
        r.text = r.solid = false;
        plain(r, next.i);
      }
      next.small = next.small.filter((o) => !own.includes(o.rows[0]));
      next.titles.push({
        rows: own,
        files: [],
        table: cap.table,
        goes: true,
        x: Math.min(...own.map((r) => r.x)),
        end: Math.max(...own.map((r) => r.end)),
        top: Math.max(...own.map((r) => r.top)),
        low: Math.min(...own.map((r) => r.low)),
        s: own[0].s,
        e: own.at(-1).e,
      });
    }
  }

  // What stands above the text of the title page can come later in the file, now
  // and then together with the title. It is read first.
  function opened({ rows, blocks, head } = {}) {
    const [title] = head?.title || [],
      top = rows?.find((r) => r.solid && !r.kind && !r.edge);
    if (!title || !top) return false;
    const early = new Set(),
      free = rows.filter((r) => !r.kind && !r.edge && !r.turned && !r.hidden);
    for (const b of blocks)
      if (
        b.text &&
        b.rows[0].at > top.at &&
        b.rows.every((r) => !r.solid && !r.kind && r.y > top.y + top.size)
      )
        for (const r of b.rows) early.add(r);
    if (title.at > top.at) {
      const text = free.filter((r) => r.solid || r.head),
        roof = Math.max(
          ...text.filter((r) => r.at < title.at).map((r) => r.y + r.size),
        );
      // Not where a column of the text is divided in the same way.
      if (text.every((r) => r.at < title.at || r.y > roof))
        for (const r of free) if (r.at > title.at && r.y > roof) early.add(r);
    }
    if (!early.size && title.at < top.at) return false;
    const rank = (r) =>
      r.kind === "title" ? 0 : r.kind === "byline" ? 1 : early.has(r) ? 2 : 3;
    rows.sort((a, b) => rank(a) - rank(b));
    rows.forEach((r, n) => (r.at = n));
    return true;
  }

  // Some files have the right column in front of the left one, or in the middle of
  // it. What stands beside a column on its left is read before it.
  function sided(rows, size) {
    const free = rows.filter(
        (r) => r.text && !r.edge && !r.kind && !r.turned && r.col >= 0,
      ),
      list = rows.find((r) => r.head && called(r.t, sources)),
      // Not the cells and notes of a table.
      plain = ({ rows }) =>
        rows.length > 3 &&
        rows.filter(
          (r) =>
            r.solid ||
            r.head ||
            r.listed ||
            // Listed items can have a larger type.
            (r.size > size * 0.98 && r.t.length > 30) ||
            (list && r.at > list.at && rows[0].at < list.at + 2),
        ).length >
          rows.length * 0.7,
      runs = [];
    for (const r of free) {
      const last = runs.at(-1);
      if (last?.col === r.col) {
        last.rows.push(r);
        last.top = Math.max(last.top, r.y);
        last.low = Math.min(last.low, r.y);
      } else runs.push({ col: r.col, rows: [r], top: r.y, low: r.y });
    }
    let moved = false;
    for (const [n, run] of runs.entries()) {
      const to = runs.findIndex(
        (o, k) =>
          k < n &&
          o.col > run.col &&
          plain(o) &&
          plain(run) &&
          Math.min(o.top, run.top) - Math.max(o.low, run.low) >
            Math.min(o.top - o.low, run.top - run.low) * 0.5,
      );
      if (to < 0) continue;
      // Notes at the foot of the left column, below a list in a smaller type.
      if (
        !run.rows.some((r) => r.solid) &&
        runs.some((o, k) => k < n && o.col === run.col && o.low > run.top)
      )
        continue;
      const own = new Set(run.rows);
      let from = rows.indexOf(run.rows[0]);
      // The heading at the top of the column.
      while (
        rows[from - 1]?.head &&
        rows[from - 1].col === run.col &&
        rows[from - 1].y > rows[from].y
      )
        from--;
      const end = rows.indexOf(run.rows.at(-1)) + 1,
        // Its titles, pictures and notes stay with it.
        part = rows.slice(from, end),
        others = rows.filter((r) => !part.includes(r)),
        at = others.indexOf(runs[to].rows[0]);
      if (part.some((r) => free.includes(r) && !own.has(r))) continue;
      rows.splice(
        0,
        rows.length,
        ...others.slice(0, at),
        ...part,
        ...others.slice(at),
      );
      runs.splice(n, 1);
      runs.splice(to, 0, run);
      moved = true;
    }
    if (moved) rows.forEach((r, n) => (r.at = n));
    return moved;
  }

  // Lines that come behind the text below them in the file are read before it.
  function lifted(rows, group) {
    const own = rows.filter((r) => group.includes(r));
    if (!own.length) return false;
    const from = rows.indexOf(own[0]),
      [x, end] = [
        Math.min(...own.map((r) => r.x)),
        Math.max(...own.map((r) => r.end)),
      ],
      [top, low] = [
        Math.max(...own.map((r) => r.y)),
        Math.min(...own.map((r) => r.y)),
      ],
      near = (r) =>
        !r.edge &&
        !r.kind &&
        !r.turned &&
        !own.includes(r) &&
        Math.min(r.end, end) > Math.max(r.x, x),
      to = rows.findIndex((r, n) => n < from && near(r) && r.y < low);
    if (to < 0 || rows.slice(to, from).some((r) => near(r) && r.y > top))
      return false;
    const others = rows.filter((r) => !own.includes(r));
    others.splice(to, 0, ...own);
    others.forEach((r, n) => {
      rows[n] = r;
      r.at = n;
    });
    return true;
  }

  // Papers in Chinese have their title, their authors and the abstract in English,
  // too, often behind the references. Those lines are no chapters.
  function second(sheets, heads, cover, plain, { size }) {
    const chinese = (t) =>
        (t.match(/\p{Script=Han}/gu)?.length || 0) >
        (t.match(/\p{Script=Latin}{2,}/gu)?.length || 0),
      name = sheets[cover]?.head?.title?.map((r) => r.t).join(" ");
    if (!name) return;
    const main = chinese(name),
      other = (r) => /\p{L}{2}/u.test(r.t) && chinese(r.t) !== main;
    for (const { rows, i } of sheets) {
      const at = rows.findIndex(
        (r) =>
          (r.head || r.opens) &&
          !r.kind &&
          chinese(r.t) !== main &&
          heads[i].some(
            (h) =>
              h.kept && h.s >= r.s && h.s < r.e && called(h.title, summary),
          ),
      );
      if (at < 0) continue;
      const before = (rows, to) => {
        const own = [];
        for (let k = to - 1; k >= 0; k--) {
          const r = rows[k];
          if (r.edge || r.hidden || r.kind === "info") continue;
          if (
            r.kind ||
            r.turned ||
            keyed(r) ||
            // A name with an address has hardly any words.
            !(other(r) || (own.length && !/\p{Script=Han}{2}/u.test(r.t))) ||
            (r.solid && r.block.rows.length > 3)
          )
            break;
          own.unshift(r);
        }
        // They can follow the last reference.
        const from = own.some((r) => r.listed)
          ? own.findIndex((r) => r.size > size * 1.2)
          : 0;
        return from < 0 ? [] : own.slice(from);
      };
      let own = before(rows, at),
        page = i;
      // They can have a page of their own in front of the abstract.
      if (!own.length && i > cover + 1) {
        const last = sheets[i - 1].rows,
          end = last.findIndex((r) => !r.edge && !r.kind && keyed(r)),
          all = last.filter((r) => !r.edge && !r.kind);
        if (all.length < 24 && !all.some((r) => r.solid && r.text && !other(r)))
          own = before(last, end < 0 ? last.length : end);
        page = i - 1;
      }
      const [first] = own;
      if (
        !first ||
        own.length > 18 ||
        !own.some((r) => r.size > size * 1.1 || r.head) ||
        first.size < Math.max(...own.map((r) => r.size)) * 0.8
      )
        continue;
      let title = 1;
      while (
        own[title] &&
        close(own[title].size, first.size, first.size * 0.05) &&
        own[title - 1].y - own[title].y > 0 &&
        own[title - 1].y - own[title].y <
          first.size *
            (own[title - 1].end - own[title - 1].x > size * 24 ? 2.6 : 1.9)
      )
        title++;
      own.forEach((r, k) => {
        plain(r, page);
        r.text = r.solid = false;
        r.stop = true;
        if (k >= title) r.kind = "byline";
        else {
          r.head = true;
          r.more = k > 0;
        }
      });
    }
  }

  // A list of references without a name of its own: many entries that count on,
  // nearly all of them with a year.
  function entries(sheets, sections, heads) {
    const entry = /^\[?(\d{1,3})(?:[.\])]+\s*|\s+)["“‘']?\p{L}/u,
      runs = [],
      all = [];
    for (const { rows, i } of sheets)
      for (const r of rows) {
        if (r.edge || r.turned || !r.t) continue;
        const at = all.push({ r, i, s: r.s }) - 1;
        if (r.head) continue;
        const n = Number(r.t.match(entry)?.[1]);
        for (const run of runs)
          if (
            n === run.count + 1 &&
            at - run.at < 16 &&
            close(r.size, run.size, 0.3)
          ) {
            run.count++;
            run.at = at;
          }
        if (n === 1)
          runs.push({
            i,
            s: r.s,
            size: r.size,
            count: 1,
            at,
            years: new Set(),
          });
        if (/\b(?:19|20)\d\d\b/.test(r.t))
          for (const run of runs)
            if (at - run.at < 16) run.years.add(run.count);
      }
    const run = runs
      .filter((run) => run.count > 7 && run.years.size > run.count * 0.6)
      .sort((a, b) => b.count - a.count)[0];
    if (!run) return null;
    // What comes behind the lines of the last entry is something else.
    const first = all[run.at].r;
    let to = run.at + 1;
    while (all[to]) {
      const { r } = all[to],
        p = all[to - 1].r,
        dy = p.y - r.y;
      if (
        r.head ||
        !close(r.size, run.size, 0.3) ||
        dy > r.size * 1.7 ||
        (ended.test(p.t) && (dy <= 0 || r.x < first.x + r.size * 0.5))
      )
        break;
      to++;
    }
    // "r eferences" was not found among the headings.
    const { r: name, i } =
      all[all.findIndex((o) => o.s === run.s && o.i === run.i) - 1] || {};
    if (name && i === run.i && !name.head && called(name.t, sources)) {
      name.head = name.stop = true;
      const h = {
        title: name.t,
        i,
        s: name.s,
        e: name.e,
        depth: 0,
        y: null,
        kept: true,
      };
      sections.push(h);
      sections.sort((a, b) => a.i - b.i || a.s - b.s);
      heads[i].push(h);
      return { ...run, s: name.s, to: all[to] };
    }
    return { ...run, to: all[to] };
  }

  // Where long quotations begin and end, seen from their column.
  function insetsOf(sheets, { size }) {
    const found = [];
    for (const { blocks, columns } of sheets)
      for (const b of blocks) {
        const c = columns[b.rows[0].col];
        if (
          !b.text ||
          b.rows.length < 3 ||
          !c ||
          b.x < c.x + size * 0.9 ||
          b.end > c.end - size * 0.9 ||
          b.rows.some((r) => r.kind) ||
          // Lines of the same width, and not a list or a drawing.
          b.rows.filter((r) => close(r.end, b.end, 2) && close(r.x, b.x, 2))
            .length < 2
        )
          continue;
        found.push({ x: b.x - c.x, end: b.end - c.x });
      }
    return found;
  }

  // Tables and figures that are printed sideways beside the text, together with
  // their titles.
  function sideways({ rows }) {
    const free = rows.filter((r) => r.turned && !r.edge && !r.kind),
      parts = [];
    for (const r of free) {
      const name = r.t.match(caption)?.[0];
      if (name && !about.test(r.t.slice(name.length)))
        parts.push({ name, turn: r.turned, title: [r], rows: [] });
      else if (parts.length) parts.at(-1).rows.push(r);
    }
    return parts
      .filter(({ rows }) => rows.length > 5)
      .map(({ name, turn, title, rows }) => {
        // How far a line stands below the first one, when the page is turned.
        const down = (r) => (r.x - title[0].x) * (turn === 3 ? -1 : 1);
        while (rows.length) {
          const [r] = rows,
            dy = down(r) - down(title.at(-1)),
            same = close(r.size, title[0].size, 0.3);
          if (
            !same ||
            !(close(dy, 0, 1) || (dy < r.size * 1.4 && wordy(r.t))) ||
            title.length > 5
          )
            break;
          title.push(rows.shift());
        }
        const all = [...title, ...rows],
          pad = title[0].size * 0.4;
        for (const r of title) r.kind = "caption";
        for (const r of rows) r.kind = "label";
        return {
          kind: tabular.test(name) ? "table" : "figure",
          turn,
          title,
          rows,
          box: [
            Math.min(...all.map((r) => r.x)) - pad,
            Math.min(...all.map((r) => r.low)) - pad,
            Math.max(...all.map((r) => r.end)) + pad,
            Math.max(...all.map((r) => r.top)) + pad,
          ],
        };
      });
  }

  // Everything on a page that no rule has named yet.
  function rest(sheet, wanted, { size, lead }, cover) {
    const { rows, columns, i, box } = sheet,
      figures = (sheet.figures = i < cover ? [] : sideways(sheet));
    for (const { cap, pick } of wanted) {
      const figure = {
        kind: cap.table ? "table" : "figure",
        title: cap.lone ? [] : cap.rows,
        rows: [...cap.files, ...(cap.lone ? cap.rows : [])],
        goes: cap.goes,
        box: pick && [pick.x - size, pick.low, pick.end + size, pick.top],
      };
      if (pick)
        for (const r of rows) {
          const y = (r.top + r.low) / 2,
            x = (r.x + r.end) / 2;
          if (
            r.edge ||
            r.stop ||
            r.kind ||
            y < pick.low ||
            y > pick.top ||
            x < pick.x - size ||
            x > pick.end + size
          )
            continue;
          r.kind = "label";
          figure.rows.push(r);
          // On a page with short lines its text can reach further to the right.
          if (columns.length === 1 && !r.turned) {
            figure.box[0] = Math.min(figure.box[0], r.x - size * 0.3);
            figure.box[2] = Math.max(figure.box[2], r.end + size * 0.3);
          }
        }
      figures.push(figure);
    }
    // The table of materials in the journals of Cell Press has no title. Only its
    // first line is always the same.
    const cell = (r) => !r.edge && !r.turned && (!r.kind || r.kind === "note"),
      stock = rows.findIndex(
        (r) => cell(r) && /^reagent or resource\b/i.test(r.t),
      );
    if (stock >= 0) {
      const first = rows[stock],
        under = rows.filter((r) => cell(r) && r.y < first.y + 1),
        end = Math.max(
          box[1],
          ...under
            .filter((r) => r.head || r.size > first.size * 1.05)
            .map((r) => r.top),
        ),
        own = under.filter((r) => r.y > end),
        name = rows[stock - 1],
        titled = /^key resources table$/i.test(name?.t) && !name.head;
      for (const r of own) {
        r.kind = "label";
        r.text = r.solid = false;
      }
      if (titled) name.kind = "caption";
      if (own.length > 5)
        figures.push({
          kind: "table",
          title: titled ? [name] : [],
          rows: own,
          box: [
            Math.min(...own.map((r) => r.x)) - size * 0.4,
            Math.max(end, Math.min(...own.map((r) => r.low)) - size * 0.7),
            Math.max(...own.map((r) => r.end)) + size * 0.4,
            first.top + size * 0.7,
          ],
        });
    }
    const sheetBefore = i < cover,
      left = Math.min(...columns.map((c) => c.x)),
      right = Math.max(...columns.map((c) => c.end));
    // "Box 1." stands alone above its frame. A drawing can follow the words in it.
    for (const [n, name] of rows.entries()) {
      if (i < cover || name.edge || name.kind || !loneBox.test(name.t.trim()))
        continue;
      let k = n + 1;
      const free = (r) => r && !r.edge && !r.kind && !r.turned && !r.head;
      while (free(rows[k]) && rows[k].text && rows[k].x > name.x + size * 0.5)
        k++;
      const last = rows[k - 1],
        own = [];
      while (free(rows[k]) && !rows[k].text && rows[k].y < last.y)
        own.push(rows[k++]);
      if (last === name || !own.length) continue;
      const under = rows.filter(
          (r) => !own.includes(r) && !r.edge && !r.turned && r.y < last.y - 1,
        ),
        foot = under.length
          ? Math.max(...under.map((r) => r.top)) + size * 0.4
          : Math.min(...own.map((r) => r.low)) - size * 0.7,
        inset = last.block.x - name.x;
      if (last.low - foot < lead * 7) continue;
      for (const r of own) r.kind = "label";
      figures.push({
        kind: "figure",
        title: [],
        rows: own,
        box: [
          left + inset - size * 0.5,
          foot,
          right - inset + size * 0.5,
          last.low - size * 0.2,
        ],
      });
    }
    for (const [n, r] of rows.entries()) {
      if (r.edge || r.kind) continue;
      const aside = r.end < left - size * 0.4 || r.x > right + size * 0.4;
      const near = (box[2] - box[0]) * 0.07;
      if (
        i !== cover &&
        r.turned &&
        r.n < 60 &&
        (r.end < box[0] + near || r.x > box[2] - near)
      ) {
        r.edge = true;
        continue;
      }
      if (sheetBefore || (i === cover && !r.leaf && (aside || r.turned)))
        r.kind = "info";
      // The address of a figure stands below its title.
      const over = figures.find((f) => f.title.at(-1) === rows[n - 1]);
      if (over && /^(?:https?:\/\/)?(?:dx\.)?doi\b/i.test(r.t)) {
        r.kind = "label";
        over.rows.push(r);
      }
    }
    // Signs that stand out beside the room of a figure. Where the text only has a
    // part of the width, a table can have all of it.
    const single = columns.length === 1 && i !== cover,
      out = (r) => r.x < left - size * 2 || r.end > right + size * 2,
      // What stands inside of the other column belongs to that one.
      other = (r, f) =>
        columns.some(
          (c) => f.box[0] > c.x - size * 2 && f.box[2] < c.end + size * 2,
        ) &&
        columns.some(
          (c) =>
            Math.min(r.end, c.end + 2) - Math.max(r.x, c.x - 2) >
              (r.end - r.x) * 0.9 &&
            (f.box[0] > c.end - size * 2 || f.box[2] < c.x + size * 2),
        );
    for (const r of rows) {
      if (r.edge || r.kind || r.text || r.stop) continue;
      const y = (r.top + r.low) / 2,
        by = figures.find(
          (f) =>
            f.box &&
            y > f.box[1] &&
            y < f.box[3] &&
            !other(r, f) &&
            ((single && out(r)) ||
              ((r.end < f.box[0] + size * 2 || r.x > f.box[2] - size * 2) &&
                r.end > f.box[0] - size * 6 &&
                r.x < f.box[2] + size * 6)),
        );
      if (!by) continue;
      r.kind = "label";
      by.rows.push(r);
      by.box[0] = Math.min(by.box[0], r.x - size * 0.3);
      by.box[2] = Math.max(by.box[2], r.end + size * 0.3);
    }
    // Text that a drawing covers or cuts off: PDF.js gives it all the same.
    for (const r of rows) {
      if (r.edge || r.kind || r.text || r.stop || !figures.length) continue;
      const y = (r.top + r.low) / 2;
      if (
        rows.some((o) => {
          const more = o.solid ? lead * 0.4 : 0;
          return (
            (o.solid || o.head || o.kind === "caption") &&
            y > o.low - more &&
            y < o.top + more &&
            Math.min(o.end, r.end) - Math.max(o.x, r.x) > (r.end - r.x) * 0.5
          );
        })
      ) {
        r.kind = "label";
        const far = (f) => Math.abs((f.title[0] || f.rows[0])?.at - r.at);
        figures.reduce((a, b) => (far(b) < far(a) ? b : a)).rows.push(r);
      }
    }
    // The picture of a web page goes on where nobody can see it.
    for (const [n, r] of rows.entries()) {
      const p = rows[n - 1];
      if (
        p?.kind === "label" &&
        !r.edge &&
        !r.kind &&
        !r.text &&
        !r.stop &&
        r.font === p.font &&
        r.size < size * 0.6 &&
        Math.abs(r.size - p.size) < 0.1
      ) {
        r.kind = "label";
        figures.find((f) => f.rows.includes(p))?.rows.push(r);
      }
    }
    if (i === cover) {
      const foot = Math.min(
        ...rows
          .filter((r) => (r.text || r.head || r.opens) && !r.kind)
          .map((r) => r.low),
      );
      for (const r of rows)
        if (
          Number.isFinite(foot) &&
          !r.edge &&
          !r.kind &&
          !r.text &&
          !r.leaf &&
          r.top < foot
        )
          // "| 1493" is the number of the page.
          if (/^\W{0,3}\d{1,5}\W{0,3}$/.test(r.t)) r.edge = true;
          else if (/\p{L}{3}/u.test(r.t)) r.kind = "info";
    }
    // A long table can fill whole pages. Then there is no text on them.
    // Only a heading can stand above it.
    const cells = rows.filter((r) => !r.edge && !r.kind && !r.turned);
    while (cells[0]?.head) cells.shift();
    const lines = cells.filter((r) => r.solid || r.head),
      parted = cells.filter((r) => r.cell || r.gaps > 1).length;
    if (
      i !== cover &&
      cells.length > 12 &&
      (lines.length
        ? // The second line of a name in the first column looks like text.
          parted > cells.length * 0.6 &&
          lines.length < cells.length * 0.12 &&
          lines.every(
            (r) => !r.head && r.end - r.x < (right - left) * 0.7 && !r.listed,
          )
        : parted > cells.length * 0.4)
    ) {
      for (const r of cells) r.kind = "label";
      figures.push({
        kind: "table",
        title: [],
        rows: cells,
        box: [
          Math.min(...cells.map((r) => r.x)) - size * 0.4,
          Math.min(...cells.map((r) => r.low)) - size * 0.4,
          Math.max(...cells.map((r) => r.end)) + size * 0.4,
          Math.max(...cells.map((r) => r.top)) + size * 0.4,
        ],
      });
    }
    // A line of the text with formulas in it can come in several parts.
    const loose = rows.filter(
      (r) =>
        !r.edge &&
        !r.kind &&
        !r.text &&
        !r.head &&
        !r.stop &&
        !r.turned &&
        !r.worded &&
        Math.abs(r.size - size) <= size * 0.12,
    );
    for (const r of loose) {
      const c = columns[r.col];
      if (!c || r.text || r.x > c.x + size * 3) continue;
      const line = loose
          .filter(
            (o) =>
              !o.text && Math.abs(o.y - r.y) <= size * 0.3 && o.col === r.col,
          )
          .sort((a, b) => a.x - b.x),
        words = line.map((o) => o.t).join(" "),
        chinese = words.match(/\p{Script=Han}/gu)?.length || 0;
      if (
        line[0] === r &&
        chinese > 8 &&
        chinese > words.replace(/\s/g, "").length * 0.45 &&
        Math.max(...line.map((o) => o.end)) > c.end - size * 3 &&
        line.every((o, k) => !k || o.x - line[k - 1].end < size * 2) &&
        line.every(
          (o, k) => !k || rows.indexOf(o) - rows.indexOf(line[k - 1]) === 1,
        )
      )
        for (const o of line) {
          o.text = true;
          if (o !== r) o.beside = r;
        }
    }
    // Formulas, tables and drawings without a title: shown as they are printed.
    let group = null;
    const close = () => {
      if (!group) return;
      const own = group,
        text = own.map((r) => r.t).join(" ");
      group = null;
      const signs = text.replace(/\s/g, ""),
        letters = signs.match(/\p{L}/gu)?.length || 0,
        cells = own.filter((r) => r.cell || r.gaps > 1).length,
        signed =
          /[=≤≥≈≃≪≫∑∏∫√∈∀∂∇±×÷→←↔↦⇒⇔∞∝≡⊂⊆∪∩∧∨¬⟨⟩‖∼≠∗·|]|\([A-Z]?\d{1,3}(?:\.\d+)?[a-z]?\)\s*$/u.test(
            text,
          ),
        // The signs of a drawing, and not small print with sentences.
        tiny =
          own.every((r) => r.size < size * 0.8 || r.n < 3) &&
          !(!cells && own.filter((r) => wordy(r.t)).length >= own.length / 2),
        table = own.length > 4 && cells > own.length * 0.5;
      const c = columns[own[0].col] || { x: left, end: right },
        // Some journals let their formulas begin where the lines do.
        middle = own.every(
          (r) =>
            r.x > c.x + size * 1.2 ||
            r.cell ||
            r.n < 9 ||
            maths(r.t) ||
            /[=≠≈≃≤≥∝]\s*$/u.test(r.t),
        );
      const listed = own.filter(
        (r) => r.x < c.x + size * 4 && (number.test(r.t) || bullet.test(r.t)),
      );
      // "It is just accuracy of the results.” (I10)" is what somebody said.
      const said = own.filter(
        (r) =>
          !equals.test(r.t) &&
          r.t.match(/(?<!\p{L})\p{Ll}{3,}/gu)?.length > 4 &&
          spoken(r.t) > r.t.replace(/\s/g, "").length * 0.6,
      );
      const formula =
        signed &&
        middle &&
        own.filter((r) => r.grid).length < own.length * 0.5 &&
        said.length < own.length * 0.4 &&
        (own.length < 60 ||
          !own.some((r) => /\p{L}{4}|\p{Script=Han}{2}/u.test(r.t))) &&
        letters < 400 &&
        listed.length < own.length * 0.4;
      // The number of a long formula stands beside it, but after it in the text.
      const host = figures.find(
        ({ kind, box }) =>
          kind === "formula" &&
          own.every(
            (r) =>
              r.y > box[1] && r.y < box[3] && r.x > box[0] && r.end < box[2],
          ),
      );
      if (host) {
        for (const r of own) {
          r.kind = "label";
          r.formula = true;
        }
        host.rows.push(...own);
        return;
      }
      // The last references in two columns, above text with the whole width.
      if (
        !formula &&
        own.length > 1 &&
        own[0].listed &&
        /^\[\d{1,3}\]\s/.test(own[0].t) &&
        own.every(
          (r) => /^\[\d{1,3}\]\s/.test(r.t) || r.x > own[0].x + size * 0.8,
        )
      ) {
        for (const r of own) r.text = true;
        return;
      }
      // "… regarding HVA (t = −1.389, p = 0.19) and DA turnover (t = …": it is a
      // line of the text.
      const last = rows[rows.indexOf(own[0]) - 1];
      if (
        formula &&
        own.length < 3 &&
        last?.text &&
        !last.kind &&
        last.col === own[0].col &&
        close(last.size, own[0].size, 0.3) &&
        last.y - own[0].y < lead * 1.3 &&
        last.end > c.end - size * 2 &&
        !ended.test(last.t) &&
        own.every(
          (r) =>
            close(r.x, c.x, size * 0.6) &&
            r.t.match(/(?<!\p{L})\p{Ll}{3,}/gu)?.length > 1,
        )
      ) {
        for (const r of own) r.text = true;
        return;
      }
      if (!formula && !table && !(tiny && own.length > 1)) return;
      // Nor is a long address with "=" in it.
      if (own.length < 5 && /^(?:https?:\/\/|www\.)\S/i.test(own[0].t)) return;
      const top = Math.max(...own.map((r) => r.top)),
        low = Math.min(...own.map((r) => r.low)),
        others = rows.filter(
          (r) =>
            !own.includes(r) &&
            !r.turned &&
            r.x < Math.max(c.end, ...own.map((o) => o.end)) &&
            r.end > Math.min(c.x, ...own.map((o) => o.x)),
        ),
        above = others.filter((r) => r.y > top - size * 0.3),
        below = others.filter((r) => r.y < low + size * 0.3);
      const kind = formula ? "formula" : "table";
      for (const r of own) {
        r.kind = "label";
        r.formula = formula;
      }
      const foot = Math.max(
          low - size * 0.7,
          ...below.map((r) => r.top - size * 0.05),
        ),
        head = Math.min(
          top + size * 0.7,
          ...above.map((r) => r.low + size * 0.05),
        ),
        x = Math.min(...own.map((r) => r.x)),
        end = Math.max(...own.map((r) => r.end)),
        // "Then," or the title of a figure stand beside a high formula.
        beside = others.filter(
          (r) =>
            !r.hidden &&
            r.top > foot + 1 &&
            r.low < head - 1 &&
            /\p{L}{3}|\p{Script=Han}/u.test(r.t),
        );
      figures.push({
        kind,
        title: [],
        rows: own,
        box: [
          Math.max(
            Math.min(c.x, x) - size * 0.4,
            ...beside.filter((r) => r.end < x).map((r) => r.end + size * 0.2),
          ),
          foot,
          Math.min(
            Math.max(c.end, end) + size * 0.4,
            ...beside.filter((r) => r.x > end).map((r) => r.x - size * 0.2),
          ),
          head,
        ],
      });
    };
    for (const r of rows) {
      if (r.edge) continue;
      const free = !r.kind && !r.text && !r.head && !r.stop,
        p = group?.at(-1);
      if (
        free &&
        p &&
        (Math.abs(p.y - r.y) > lead * 3.4 ||
          (columns.length > 1 && p.col !== r.col && p.col >= 0 && r.col >= 0))
      )
        close();
      if (free) (group ||= []).push(r);
      else close();
    }
    close();
    // Word gives the raised signs of a long formula first, then all the letters
    // and so on. Such parts lie on top of each other: they are one picture.
    const span = ({ rows }) => [
        Math.min(...rows.map((r) => r.low)),
        Math.max(...rows.map((r) => r.top)),
        Math.min(...rows.map((r) => r.x)),
        Math.max(...rows.map((r) => r.end)),
      ],
      over = (a, b) =>
        [0, 2].every(
          (k) =>
            Math.min(a[k + 1], b[k + 1]) - Math.max(a[k], b[k]) >
            Math.min(a[k + 1] - a[k], b[k + 1] - b[k]) * 0.5,
        ),
      // High brackets divide a formula into parts that stand side by side.
      wide = (f) => [...span(f).slice(0, 2), f.box[0], f.box[2]],
      abreast = (a, b) =>
        (a.kind === "formula" || b.kind === "formula") &&
        over(wide(a), wide(b));
    for (const f of [...figures]) {
      if (!figures.includes(f) || !f.box || f.turn || f.title.length) continue;
      let parts = 0;
      for (;;) {
        const o = figures.find(
          (o) =>
            o !== f &&
            o.box &&
            !o.turn &&
            !o.title.length &&
            (over(span(f), span(o)) || abreast(f, o)),
        );
        if (!o) break;
        figures.splice(figures.indexOf(o), 1);
        f.rows.push(...o.rows);
        parts++;
      }
      if (!parts) continue;
      const [low, top, x, end] = span(f);
      for (const r of rows)
        if (
          !r.edge &&
          !r.kind &&
          !r.text &&
          !r.head &&
          r.y > low &&
          r.y < top &&
          r.x > Math.min(x, f.box[0]) - size &&
          r.end < Math.max(end, f.box[2]) + size
        ) {
          r.kind = "label";
          f.rows.push(r);
        }
      const text = f.rows.map((r) => r.t).join(" "),
        // Some of its lines can be out of sight, behind the text of the page.
        lines = rows
          .filter(
            (r) =>
              !f.rows.includes(r) &&
              !r.hidden &&
              !r.turned &&
              r.low < top + size * 0.7 &&
              r.top > low - size * 0.7 &&
              r.x < end &&
              r.end > x,
          )
          .sort((a, b) => b.y - a.y),
        gaps = [{ low: top + size * 0.7 }, ...lines, { top: low - size * 0.7 }]
          .map((r, k, all) => ({
            top: r.low,
            low: Math.max(low - size * 0.7, all[k + 1]?.top ?? 0),
          }))
          .slice(0, -1),
        inside = (g) =>
          f.rows.filter((r) => r.y > g.low - 1 && r.y < g.top + 1).length,
        best = gaps.reduce((a, b) => (inside(b) > inside(a) ? b : a));
      if (/[=＝]/u.test(text) && /[+＋*∗×Σ∑∏∫]/u.test(text)) {
        f.kind = "formula";
        for (const r of f.rows) r.formula = true;
      }
      const whole = inside(best) < f.rows.length * 0.35;
      f.box = [
        Math.min(f.box[0], x - size * 0.4),
        whole ? low - size * 0.3 : best.low,
        Math.max(f.box[2], end + size * 0.4),
        whole ? top + size * 0.3 : best.top,
      ];
    }
    // A drawing or a table can be wider than its column. Here is how far it may
    // go on before it comes to something else.
    for (const f of figures) {
      if (!f.box || f.turn || f.kind === "formula") continue;
      const [x, low, end, top] = f.box,
        middle = (x + end) / 2,
        beside = (from, to) => from < top - 1 && to > low + 1,
        taken = [
          ...rows
            .filter(
              (r) => !r.hidden && !f.rows.includes(r) && beside(r.low, r.top),
            )
            .map((r) => [r.x - size * 0.4, r.end + size * 0.4]),
          ...figures
            .filter((o) => o !== f && o.box && beside(o.box[1], o.box[3]))
            .map((o) => [o.box[0] + size * 0.5, o.box[2] - size * 0.5]),
        ];
      f.room = [
        Math.min(
          x,
          Math.max(
            box[0],
            ...taken.filter(([a, b]) => a + b < middle * 2).map(([, b]) => b),
          ),
        ),
        Math.max(
          end,
          Math.min(
            box[2],
            ...taken.filter(([a, b]) => a + b > middle * 2).map(([a]) => a),
          ),
        ),
      ];
    }
  }

  // "(B) Another example …" in the text below a figure.
  const lettered =
    /^[(（]\p{Lu}(?:\s?[–-]\s?\p{Lu}|(?:,\s?\p{Lu})*,?(?:\sand\s|\s?&\s?)\p{Lu})?[)）]\s?\p{Lu}/u;
  // What stands in front of hypotheses, questions and abbreviations.
  const tag =
    /^(?:(?:H|RQ|Q|P)\s?\d{1,2}[a-z]?\s?[:：.]|(?:Hypothesis|Proposition|Question|Step|Phase|Aim|Objective|Theme)\s\d{1,2}[a-z]?\s?[:：.]|\p{Lu}[\p{Lu}\p{Ll}\d-]{0,9}\s?[:：])\s\S/u;
  const bullet =
    /^(?:[●•▪◦‣∙■□◆◇○❑❒❖◉➢➤➔✓✗☑☒☞★⇨–—]|⇒(?=\s*\p{Lu}\p{Ll}*\s\p{Ll})|[-](?=\s))\s*/u;
  const number =
    /^(?:\d{1,3}[.)](?=\s|$)|[(（]\s*\d{1,2}\s*[)）]|[(（]?[a-z][)）](?=\s|$)|\[\s*\d{1,3}\s*\](?=\s|$|\p{Script=Han}))/u;
  const keyWords =
    /^(?:key\s*words?(?: and phrases)?|index terms|關鍵[字詞]|关键[字词])\s*[:：]?$/iu;
  // "Keywords Doomscrolling, Depression": only its name is printed in bold.
  const keyed = (r) =>
    keys.test(r.t) ||
    (r.runs.length > 1 &&
      r.runs[1].font !== r.runs[0].font &&
      keyWords.test(r.t.slice(0, r.runs[0].n)));
  const keys =
    /^(?:(?:(?:additional )?key\s*words?(?: and phrases)?|index terms|general terms|categories and subject descriptors|acm (?:classification|reference format)|ccs concepts|[【［[]?\s*(?:關\s*鍵\s*[字詞]|关\s*键\s*[字词])\s*[】］\]]?|[【［[]\s*key\s*words?\s*[】］\]]|作者簡介|corresponding author)(?:\s*[:：—–-]|\s*$|(?<=[】］\]]))|key\s?words\s(?=[^.]*[;·•|]))/iu;

  const chapter = /^第\s*[一二三四五六七八九十\d]{1,3}\s*[章節节編编篇]/u;
  // Where a new paragraph starts, and where one only goes on after a gap.
  const mail = /^e\s*-?\s*mail\s*[:：]/iu,
    person = /^\p{Script=Han}(?:\s?\p{Script=Han}){1,3}\s*[，,（(]/u;
  // An entry of the references ends with an address, and one begins with a name.
  const located = (r) =>
      /(?:\bdoi:?\s?10\.\S+|https?:\S+|PMID:?\s?\d+)$/iu.test(
        (r.under?.t || "") + r.t,
      ),
    author = /^\p{Lu}[\p{L}'’-]+(?:\s\p{Lu}{1,3}\s?[,.]|,\s?\p{Lu}\.)/u;
  function paragraphs(sheet, { size, lead, insets }) {
    const { rows, columns } = sheet,
      flow = rows.filter((r) => !r.edge && !r.kind);
    sheet.flow = flow;
    for (const [n, r] of flow.entries()) {
      const p = flow[n - 1]?.inline || flow[n - 1];
      if (
        (p && r.beside === p) ||
        (r.listed && p?.col === r.col && close(p.y, r.y, 1) && r.x > p.end)
      )
        r.inline = p;
    }
    for (const [n, r] of flow.entries()) {
      const c =
          columns[r.col] || (columns.length === 1 ? columns[0] : undefined),
        b = r.block,
        // Two lines of a quotation can stand close to the text around them.
        inner =
          c &&
          !r.listed &&
          insets.find(
            (o) =>
              (close(b.x - c.x, o.x, 2) && close(b.end - c.x, o.end, 3)) ||
              (close(r.x - c.x, o.x, 2) &&
                r.end - c.x < o.end + 3 &&
                [r, b.rows[b.rows.indexOf(r) - 1]].some(
                  (a) =>
                    a && close(a.x, r.x, 2) && close(a.end - c.x, o.end, 3),
                )),
          );
      r.inset = !!inner;
      r.from = r.x - (c?.x ?? 0);
      r.left = inner ? r.x : c && Math.abs(c.x - b.x) < size * 5 ? c.x : b.x;
      r.right = inner
        ? c.x + inner.end
        : b.rows.length > 2
          ? b.end
          : Math.max(b.end, c?.end ?? 0);
      const near = [flow[n - 1], flow[n + 1]].some(
        (o) =>
          o &&
          o !== r &&
          close(o.end, r.end, 2) &&
          Math.abs(o.y - r.y) < lead * 1.5,
      );
      // Without straight margins every line has another length.
      const wide = r.right - r.left,
        less = c && c.even < 0.35 && !r.listed ? 0.2 : 0.06;
      r.short = !near && r.end < r.right - Math.max(size * 1.6, wide * less);
      r.under = null;
    }
    for (let n = 1; n < flow.length; n++) {
      const a = flow[n - 1].inline || flow[n - 1],
        b = flow[n],
        dy = a.y - b.y,
        usual = lead * Math.max(0.8, b.size / size);
      if (
        b.inline === a ||
        (dy > 0 &&
          dy < usual * 1.95 &&
          b.x < a.right &&
          b.end > a.left &&
          b.at - flow[n - 1].at < 2)
      )
        b.under = flow[n - 1];
    }
    // Where the lines of a reference go on, further to the right than it began.
    const hangs = new Map();
    for (const col of new Set(flow.map((r) => r.col))) {
      const own = flow.filter((r) => r.listed && r.col === col && !r.head),
        xs = own.map((r) => Math.round(r.x)),
        em = own[0]?.size,
        from = at(xs, 0.05),
        x = most(
          xs
            .filter((x) => x > from + em * 0.6 && x < from + em * 4.5)
            .map((x) => [x, 1]),
        );
      if (x && xs.filter((o) => close(o, x, 1)).length > xs.length * 0.15)
        hangs.set(col, x);
    }
    // Entries can stand apart from each other instead.
    const steps = flow
        .filter((r) => r.listed && r.under && !r.inline)
        .map((r) => (r.under.inline || r.under).y - r.y),
      tight = steps.length > 8 ? at(steps, 0.3) : NaN,
      between = steps.filter((dy) => dy > tight * 1.07 && dy < tight * 1.17),
      room = tight * (between.length < steps.length * 0.03 ? 1.17 : 1.25),
      wider = steps.filter((dy) => dy > room).length,
      loose = wider > 2,
      // All of them, so that a short line tells nothing.
      divided = flow.filter((r, n) => {
        const p = flow[n - 1];
        return (
          r.listed &&
          !r.under &&
          p?.listed &&
          p.col === r.col &&
          p.y > r.y &&
          p.y - r.y < tight * 4
        );
      }).length,
      parted = wider + divided > Math.max(4, steps.length * 0.08);
    // The number of an entry, also without a full stop.
    const order = (o) =>
      Number(
        o?.t.match(
          /^[[(（]?(\d{1,3})(?:\s?[.)）\]](?!\d)|\s(?=["“‘']?\p{Lu}))/u,
        )?.[1],
      );
    // "P4 …" below "P3 …"
    const named = (o) => o?.t.match(/^(\p{Lu}{1,2})(\d{1,2})[\s:：.、]/u);
    // The first line of the paragraph that each line belongs to.
    let first = null;
    for (const [n, r] of flow.entries()) {
      const p = r.under,
        next = flow[n + 1]?.under === r ? flow[n + 1] : null,
        em = r.size || size;
      if (r.head || r.opens) {
        // The second line of a heading belongs to its first.
        r.fresh = !r.more;
        first = r;
        continue;
      }
      if (!p) {
        first = r;
        continue;
      }
      if (r.inline) continue;
      const line = p.inline || p,
        dx = r.x - line.x,
        // A sum or a root in the text needs more room between two lines.
        dy =
          line.y -
          r.y -
          Math.max(0, r.top - r.y - r.size * 1.2) -
          Math.max(0, line.y - line.low - line.size * 0.6),
        usual = lead * Math.max(0.8, r.size / size),
        // A list item goes on further to the right than it starts.
        hung =
          !!first &&
          (bullet.test(first.t) ||
            number.test(first.t) ||
            // "I think" is none.
            /^(?:[IVX]{2,5}[.)]?|[VX])\s\S/.test(first.t)) &&
          r.x > first.x + em * 0.3,
        // "New York:" is not the end of an entry.
        done =
          ended.test(p.t) &&
          !(shortened.test(p.t) && /^[(\p{Ll}\d]/u.test(r.t)) &&
          !(
            r.listed &&
            /[:：]\s*$/u.test(p.t) &&
            (p !== first || p.n > 40) &&
            !bullet.test(r.t) &&
            !number.test(r.t)
          ),
        count = (o) => Number(o?.t.match(/^[(（]?(\d{1,3})[.)）]/)?.[1]),
        // "(1) this, (2) that and" in a sentence can go on with "(3)" below.
        inner =
          /^[(（]\d/.test(r.t) &&
          !done &&
          first !== p &&
          count(first) !== count(r) - 1,
        // "17 (4): 271-" with "291." below it
        pages =
          (/\d\s*[-‐–—]\s*$/u.test(p.t) || (p.broken && /\d$/.test(p.t))) &&
          /^\d/.test(r.t),
        item = (bullet.test(r.t) || number.test(r.t)) && !inner && !pages,
        // A Chinese sentence in the middle of a full line goes on below it,
        // also when that line stands further to the right.
        goes =
          !p.short &&
          !p.head &&
          !item &&
          /[\p{Script=Han}，、；：（《「]\s*$/u.test(p.t),
        onward =
          (count(r) === count(first) + 1 && close(r.x, first.x, em)) ||
          // "– Batch size 64" below another line with a dash in the same place.
          (/^[–—-]\s/.test(r.t) &&
            /^[–—-]\s/.test(first?.t || "") &&
            close(r.x, first.x, em * 0.3) &&
            (p === first || p.x > r.x + em * 0.3)),
        // Behind the last item the text begins further to the left again.
        after =
          !!first &&
          first !== p &&
          (bullet.test(first.t) || number.test(first.t)) &&
          p.short &&
          r.x < first.x - em * 0.8;
      // An entry can end with an address or with "[CrossRef]".
      const addressed = located(p),
        closed =
          done ||
          addressed ||
          /[\])]$|(?:19|20)\d\d[/.-]\d{1,2}[/.-]\d{1,2}$/.test(p.t),
        starts = r.x < hangs.get(r.col) - em * 0.5,
        // Below the line drawn for the names, the entry goes on in its place.
        underline =
          line === first &&
          /^[.,，．。]/u.test(line.t) &&
          close(r.x, hangs.get(r.col) ?? NaN, em * 0.3);
      // "https://doi." above "org/10.1016/j.joi". Behind a whole address the first
      // word below it, as in "de Vries, H.", would have had room.
      const divided =
        /(?:https?:\/\/|www\.|\bdoi:?\s?10\.)\S*[./_-]$/i.test(p.t) &&
        /^[a-z\d]/.test(r.t) &&
        (!number.test(r.t) || remainder.test(r.t)) &&
        p.end + (r.t.split(/\s/u)[0].length + 1) * em * 0.6 > p.right;
      if (
        r.listed
          ? pages || divided || remainder.test(r.t)
          : divided && remainder.test(r.t)
      )
        r.fresh = false;
      else if (r.listed)
        r.fresh =
          notice.test(r.t) ||
          // The same authors again: a line is drawn instead of their names.
          (closed &&
            /^[.,，．。]\s*(?:[(（]?(?:19|20)\d\d(?!\d)|[“"「〈《]|(?<=\s)\p{Lu})/u.test(
              r.t,
            )) ||
          (number.test(r.t) &&
            r.x < line.x + em * 0.6 &&
            (done || p.short || dx < -em * 0.5)) ||
          (r.x < line.x + em * 0.6 &&
            (order(r) === order(first) + 1 || (p.opens && order(r) === 2))) ||
          // "Peters HP, Dunwoody S" below the address of another entry.
          (addressed && Math.abs(dx) < em * 0.5 && author.test(r.t)) ||
          // An address belongs to the entry above it.
          (!/^(?:https?:|www\.|doi\s*:|10\.\d{4})/i.test(r.t) &&
            ((dx < -em * 0.6 && !underline && (done || !number.test(p.t))) ||
              (starts && closed) ||
              (loose && dy > room && (closed || p.short)) ||
              (dy > usual * 1.32 && done) ||
              (done &&
                p.short &&
                !(parted && dy < tight * 1.15) &&
                Math.abs(dx) < em * 0.5 &&
                r.x <= r.left + em * 0.5 &&
                !(
                  next &&
                  next.x > r.x + em * 0.6 &&
                  line.x > r.x + em * 0.6
                ))));
      else
        r.fresh =
          p.head ||
          keyed(r) ||
          notice.test(r.t) ||
          (!goes &&
            !close(r.size, line.size, em * 0.2) &&
            (done || p.short || !low.test(r.t))) ||
          (dy > usual * 1.28 && (done || p.short || dy > usual * 1.45)) ||
          (dx > em * 0.65 &&
            dx < em * 4.6 &&
            !goes &&
            (done || p.short || (dx > em * 1.2 && !low.test(r.t))) &&
            !(hung && !(done && p.short))) ||
          (done && p.short) ||
          (bullet.test(r.t) && !/^[–—-]/.test(r.t)) ||
          (item && (done || p.short)) ||
          // "第一章 …" above "第二章 …" where a thesis tells how it is built.
          (chapter.test(r.t) &&
            chapter.test(first.t) &&
            close(r.x, first.x, em * 0.3)) ||
          onward ||
          after ||
          (done &&
            close(r.x, first.x, em * 0.3) &&
            named(r)?.[1] === (named(first)?.[1] ?? "") &&
            +named(r)[2] === +named(first)[2] + 1) ||
          // "H1: …" above "H2: …"
          (tag.test(r.t) &&
            tag.test(first.t) &&
            !first.opens &&
            close(r.x, first.x, em * 0.5)) ||
          (done &&
            lettered.test(r.t) &&
            lettered.test(first.t) &&
            close(r.x, first.x, em * 0.5)) ||
          // Behind a quotation the text has its usual margins again.
          (line.inset && !r.inset && (done || p.short) && dx < -em * 0.5);
      // "E-mail: …" belongs to the person above it. Then comes the next one.
      if (!r.listed && !p.head)
        if (mail.test(r.t) && person.test(first.t) && dy < usual * 1.28)
          r.fresh = false;
        else if (/@[\w\s.-]+$/.test(p.t) && person.test(r.t)) r.fresh = true;
      // "Keywords" on a line of its own.
      if (p === first && p.t.match(keys)?.[0].length === p.t.length)
        r.fresh = false;
      // Some papers are printed with a new line in the middle of a sentence.
      if (
        r.fresh &&
        !r.listed &&
        !p.head &&
        p !== first &&
        p.short &&
        !done &&
        !r.short &&
        dy < usual * 1.28 &&
        close(r.size, line.size, em * 0.04) &&
        /^\p{Ll}{3,}/u.test(r.t) &&
        /[\p{Ll}/-]\s*$/u.test(p.t) &&
        next &&
        close(next.x, line.x, 1) &&
        !low.test(first.t)
      )
        r.fresh = false;
      // A short line without an end mark, with an indented line below it.
      if (
        !r.fresh &&
        !r.listed &&
        p.short &&
        p === first &&
        next &&
        !bullet.test(p.t) &&
        !number.test(p.t) &&
        line.x < r.x + em * 0.5 &&
        r.x - next.x > em * 0.8 &&
        r.x - next.x < em * 4.6
      )
        r.fresh = true;
      if (r.fresh) first = r;
    }
    for (const r of flow) {
      const x = hangs.get(r.col);
      r.hung = r.listed && x !== undefined && close(r.x, x, r.size * 0.3);
    }
    for (const r of flow)
      r.key = keyed(r) || (!r.fresh && !!r.under && !r.head && !!r.under.key);
  }

  // Text that stops at the end of a column or page, or in front of a figure,
  // goes on behind it. Only an indented line, or a last line that was not
  // full, tells that a new paragraph starts there.
  // What journals print in a frame, such as "Key points", can stand between two
  // columns or pages, in the middle of a sentence. It gets a number, and the
  // sentence goes on behind it.
  const journalBox =
    /^(?:(?:(?:text ?)?box|panel)\s*\d{1,2}\b|key (?:points|messages|findings|facts)\b|highlights$|strengths and limitations\b|what (?:is already|this (?:study|paper|article)|we (?:know|already)|are the new)\b|in brief$|at a glance$)/iu;
  const loneBox = /^(?:box|panel)\s*\d{1,2}[.:]?$/i;
  // A formula stands right behind this line, perhaps with notes below it.
  const solved = (sheet, r) =>
    !!sheet?.rows.slice(r.at + 1).find((o) => !o.edge && o.kind !== "note")
      ?.formula;

  function boxes(sheets, heads, { size, font }) {
    const all = sheets.flatMap((sheet) =>
        sheet.flow.map((r) => ({ r, sheet })),
      ),
      usual = ({ r }) => r.solid && !r.head && !r.opens && r.font === font,
      whole = (r) => (ended.test(r.t) && !r.broken) || keyed(r);
    for (let n = 0; n < all.length; n++) {
      if (usual(all[n])) continue;
      const from = n;
      while (n < all.length && !usual(all[n])) n++;
      // The words of a box can have the type of the text, but not its width.
      const inner = all[n]?.r.block,
        [opening] = inner?.rows || [];
      if (
        loneBox.test(all[from].r.t.trim()) &&
        n === from + 1 &&
        opening &&
        (opening.col < 0 ||
          opening.x > all[n].sheet.columns[opening.col].x + size * 0.6)
      )
        while (all[n]?.r.block === inner) n++;
      const run = all.slice(from, n),
        rows = run.map(({ r }) => r),
        [first] = rows,
        [before, behind] = [all[from - 1], all[n]],
        [a, c] = [before?.r, behind?.r];
      if (
        !a ||
        !c ||
        rows.length < 3 ||
        rows.some((r) => r.listed || r.formula) ||
        rows.filter((r) => !r.head && wordy(r.t)).length < rows.length * 0.5 ||
        rows.every((r) => r.head) ||
        // The abstract in the other language is part of the paper.
        rows.some((r) => r.head && called(r.t, summary)) ||
        (first.under === a && !first.fresh) ||
        // The text of the page before has the same small type.
        (!first.head && first.font === a.font && close(first.size, a.size, 0.2))
      )
        continue;
      const name = journalBox.test(first.t),
        // The text goes on in another column or on another page.
        cut =
          !whole(a) &&
          (before.sheet !== behind.sheet || a.col !== c.col) &&
          (a.broken ||
            low.test(c.t) ||
            (c.x - c.left < size * 0.65 && !solved(before.sheet, a)));
      // A quotation behind "He wrote:" belongs to the sentence.
      const quoted =
        rows.length < 14 && !rows.some((r) => r.head) && /[,:—–]$/u.test(a.t);
      if (!name && (!cut || quoted)) continue;
      // A chapter that begins with a theorem in italics.
      if (
        !name &&
        run.some(({ r, sheet }) =>
          heads[sheet.i].some(
            (h) =>
              h.kept &&
              h.s >= r.s &&
              h.s < r.e &&
              (h.sure || PaperOutline.wayOf(h.title) >= 0),
          ),
        )
      )
        continue;
      for (const { r, sheet } of run) {
        r.boxed = sheet.boxes ??= 0;
        for (const h of heads[sheet.i])
          if (h.s >= r.s && h.s < r.e) h.kept = false;
      }
      for (const sheet of new Set(run.map((o) => o.sheet))) sheet.boxes++;
      // Its title has a type of its own.
      const like = (r) =>
          r.font === first.font && close(r.size, first.size, 0.3) && !r.head,
        lines = first.head ? 0 : rows.findIndex((r, k) => k && !like(r));
      if (lines > 0 && lines < 4)
        rows.slice(0, lines).forEach((r, k) => {
          r.head = r.fresh = true;
          r.more = k > 0;
        });
    }
  }

  // "(12), 6917–6922." and "012." are the ends of an entry.
  const remainder =
    /^(?:[(（]\d{1,3}(?:[-–/]\d{1,3})?[)）]\s?[,:;]|0\d{1,6}[).]{0,2}$|\d{4,7}[).]{1,2}$)/;
  function connect(sheets, { size }, only = () => true) {
    let last = null;
    const entries = sheets.flatMap(({ flow }) =>
        flow.filter((r) => r.listed && r.fresh && !r.head),
      ),
      numbered =
        entries.filter((r) => number.test(r.t)).length > entries.length * 0.7;
    // The last line of the text, and that of the box.
    const lasts = new Map(),
      homes = new Map(),
      // The lines before it, which tell where the lines of a quotation begin.
      trail = [];
    for (const sheet of sheets) {
      const { flow } = sheet;
      lasts.clear();
      for (const [n, r] of flow.entries()) {
        const next = flow[n + 1]?.under === r ? flow[n + 1] : null,
          em = r.size || size,
          own = r.boxed !== undefined,
          p = own ? lasts.get(r.boxed) : last;
        homes.set(r, sheet);
        if (own) lasts.set(r.boxed, r.head ? null : r);
        else last = r.head ? null : r;
        const quoted =
          p &&
          !p.short &&
          /[\p{Script=Han}，、；：（《「]\s*$/u.test(p.t) &&
          trail
            .slice(0, -1)
            .some((o) =>
              [o.from - r.from, o.x - r.x].some((d) =>
                close(d, 0, r.size * 0.3),
              ),
            );
        trail.push(r);
        if (trail.length > 7) trail.shift();
        if (r.under || r.head || r.opens || !only(r)) continue;
        r.goes = null;
        // A sentence goes on behind a formula that stands on lines of its own.
        if (p && (sheet.rows[r.at - 1]?.formula || solved(homes.get(p), p))) {
          r.fresh = r.on = true;
          continue;
        }
        const line = p?.inline || p;
        if (
          !p ||
          !close(line.size, r.size, em * 0.12) ||
          // A list of key words ends without any mark.
          (p.key &&
            (p.short ||
              !close(line.size, r.size, em * 0.04) ||
              // The text begins further down.
              (sheet.rows.includes(p) &&
                r.y < p.y &&
                r.x < p.end &&
                r.end > p.x)))
        ) {
          r.fresh = true;
          continue;
        }
        const inset = r.x - (next ? next.x : r.left),
          depth = r.x - r.left - (line.x - line.left);
        const indented =
          inset > em * 0.65 &&
          inset < em * 4.6 &&
          !quoted &&
          !(p.block.rows.length > 1 && !next && Math.abs(depth) < em * 0.3);
        const lower = low.test(r.t),
          below = r.at - p.at === 1 && line.col === r.col && line.y > r.y;
        // The second line of an entry on the next page stands further to the right.
        const hung =
          (r.listed && p.listed && remainder.test(r.t)) ||
          (r.hung &&
            p.listed &&
            (numbered ||
              !(p.short && ended.test(p.t) && !/[:：]\s*$/u.test(p.t))) &&
            !number.test(r.t) &&
            !notice.test(r.t));
        r.fresh =
          !hung &&
          (keyed(r) ||
            bullet.test(r.t) ||
            (number.test(r.t) && (r.listed || ended.test(p.t))) ||
            // "RQ 3. How" at the top of a page.
            (tag.test(r.t) &&
              /\d/.test(r.t.split(/[:：.]/)[0]) &&
              ended.test(p.t)) ||
            // The words that belong to a figure can stand below its title.
            (lettered.test(r.t) &&
              (ended.test(p.t) || sheet.rows[r.at - 1]?.kind === "caption")) ||
            (indented && p.short && ended.test(p.t)) ||
            (below &&
              !lower &&
              (ended.test(p.t) ||
                r.leaf ||
                (p.short && [p, r].every((o) => /\p{L}{2}/u.test(o.t)))) &&
              sheet.rows.includes(p)) ||
            (!lower &&
              (indented ||
                (p.short && ended.test(p.t)) ||
                (r.listed && p.listed && located(p) && author.test(r.t)) ||
                (r.listed &&
                  inset < -em * 0.6 &&
                  (p.short || ended.test(p.t))))));
        // The line before, wherever it stands.
        r.goes = r.fresh ? null : p;
      }
    }
  }

  // Acknowledgments, funding and the like. The reader finds them at the end.
  const statement =
    /^(?:ccs concepts|acm (?:classification|reference format)|categories and subject descriptors|general terms|credit author\w* .*|author details|publisher['’]s note|contributors|patient (?:and public involvement|consent for publication)|(?:provenance|peer[- ]review)(?: and (?:externally )?peer[- ]review\w*)?|(?:authors?['’]? )?orc ?i ?ds?|open access|how to cite this article|to cite this article|ethics? (?:statement|approval).*|informed consent.*|consent (?:for|to) (?:publication|participat\w+).*|transparency|(?:declaration|statement|disclosure)s? (?:of|on|about|regarding)(?: the)?(?: use of)? (?:generative )?(?:ai|artificial intelligence)\b.*|(?:generative )?(?:ai|artificial intelligence)(?: tools?)?(?: use| usage)? (?:statement|disclosure|declaration))(?=\s*[:：.—–]|\s*$)/iu;
  const online = /^detailed methods are provided in the online version\b/i;
  function statements(sheets, pages, named, { font }) {
    const label = new RegExp(
      "^(?:" + PaperOutline.publicationLabel.source + ")(?=\\s*[:：.—–]|\\s*$)",
      "iu",
    );
    let open = null;
    const end = () => {
      // A long section is part of the article after all.
      if (open && open.rows.length < 70)
        for (const r of open.rows) r.kind = "info";
      open = null;
    };
    for (const { flow, i } of sheets) {
      // The advertisement of the publisher takes the rest of the page.
      const advert = flow.findIndex((r) =>
        /^e-?mail notification of your latest issue/i.test(r.t),
      );
      for (const [n, r] of flow.entries()) {
        if (advert >= 0 && n >= advert) {
          r.kind = "info";
          continue;
        }
        const h = named(r, i),
          title = h ? h.name : r.t,
          // "Funding The authors have …": its name is printed in bold.
          other = r.runs.findIndex((b) => b.font !== r.runs[0].font),
          name =
            !h && other > 0 && r.runs[0].font !== font
              ? pages[i].text.slice(r.s, r.runs[other].s).trim()
              : "",
          begins = (r) =>
            r.head ? !r.more : r.opens || r.fresh || !(r.under || r.goes);
        if (begins(r)) {
          const address =
              !r.listed &&
              /^(?:https?:\/\/)?(?:dx\.)?doi\b\s*[:：.]?\s*\S+(?:\s\d+)?$/i.test(
                title,
              ),
            found =
              // A list of the chapters that stand at the end of the paper.
              (h && online.test(flow[n + 1]?.t || "")) ||
              (name && (label.test(name) || statement.test(name))) ||
              (label.test(title) || statement.test(title)
                ? h
                  ? title.length < 120
                  : /^[^:：.—–]{4,60}[:：.—–]/u.test(title)
                : !!h && offer.test(title)),
            to = flow.findIndex((o, k) => k > n && begins(o)),
            words = flow
              .slice(n, to < 0 ? undefined : to)
              .map((o) => o.t)
              .join(" "),
            told =
              !h &&
              (notice.test(words) ||
                (!r.listed && words.length < 900 && offer.test(words)));
          // The name of the journal stands above its advertisement.
          if (h && offer.test(title))
            for (
              let k = n - 1;
              k > n - 4 &&
              flow[k] &&
              flow[k].t.length < 80 &&
              !/\d|[.!?。！？]$/u.test(flow[k].t);
              k--
            )
              flow[k].kind = "info";
          if (address || found || told) {
            end();
            open = {
              whole: !!r.head,
              // The words can also begin in the line below their name.
              bare: !address && !told && !h && /[:：]\s*$/.test(title),
              address,
              rows: [],
            };
          } else if (open?.bare && r.under === open.rows.at(-1))
            open.bare = false;
          else if (open && (!open.whole || r.head || keyed(r))) end();
        } else if (open?.address && r.under !== open.rows.at(-1)) end();
        open?.rows.push(r);
      }
    }
    end();
    // What stands on both sides of a statement can belong together.
    let last = null;
    for (const sheet of sheets) {
      const before = new Map();
      for (const r of sheet.flow) {
        before.set(r, last);
        last = r;
      }
      sheet.flow = sheet.flow.filter((r) => r.kind !== "info");
      for (const r of sheet.flow)
        if (before.get(r)?.kind === "info") {
          if (r.under?.kind === "info") r.under = null;
          r.apart = !r.under;
        }
    }
  }

  // A hyphen at the end of a line belongs to the word, or it was only put there
  // to break the line. The other words of the paper tell which.
  const hyphened = {
    // "End-to-end" and "state-of-the-art" are divided at a hyphen of their own.
    left: /-(?:of|to|the|by|in|on|and|a|for|per|or|at|up|as|is)$/,
    right: /^(?:of|to|the|by|in|on|and|a|for|per|or|at|up|as|is)-|^and$/,
    // Second parts that are never the rest of a divided word.
    sure: /^(?:based|driven|oriented|aware|specific|level|making|breaking|supervised|directed|equipped|optimized|powered|studied)$/,
    second: new RegExp(
      "^(?:" +
        [
          "aligned|wise|free|like|dependent|independent|trained|tuned|scale|scaled|dimensional|quality|related|only|ended|order|rate|class|purpose|time|type|size|shot|domain|language|world|centered|centric|connected|encoded|generated|defined|art|task|known|grained|term|source|end",
          "adapted|adjusted|administered|assisted|blind|blinded|centred|consuming|controlled|derived|enabled|enhanced|enhancing|established|evoked|facing|focused|friendly|guided|heavy|induced|informed|learning|matched|mediated|motivated|neutral|old|paced|processing|regulated|reported|rich|saving|seeking|sensitive|sharing|sided|solving|tailed|tracking|validated|weighted|year",
        ].join("|") +
        ")$",
    ),
    first:
      /^(?:well|cross|high|low|large|small|long|short|real|single|double|two|three|four|five|fine|coarse|open|\w{4,}ly)$/,
    ending:
      /^(?:e[rdn]\w*|est|ing\w*|ness|ly|ity|i[sz]\w*|age\w*|ton\w*|fold|th|teen|light\w*|lands?|ways?|roads?|over|cuts?|comings?|hand|falls?)$/,
  };
  // Parts of words that are written together, such as "overview" or "keyboard".
  const together = {
    first:
      /^(?:anti|any|back|counter|data|dis|down|every|for|fore|frame|hyper|inter|key|like|micro|mis|multi|never|non|not|out|over|per|photo|pre|pro|semi|some|sub|super|tele|there|through|trans|under|web|what|when|where|with|work)$/,
    second:
      /^(?:ability|abilities|able|age|all|back|base|board|body|book|books|bone|cast|come|comes|date|ever|flow|fore|ground|head|hold|holds|house|how|less|light|lights|line|lines|load|lying|man|map|mark|marks|master|men|neck|note|notes|one|out|over|page|pages|paper|phone|phones|point|points|put|puts|room|screen|script|self|set|sets|sheet|sheets|ship|shop|side|site|sites|spread|stamp|stand|standing|take|thing|ware|way|ways|what|where|while|wide|with|word|words|work|works)$/,
    whole: /^(?:otherwise|likewise|sometimes?|lifetimes?|runtimes?|weekend)$/,
  };
  function hyphens(pages, sheets, glue) {
    const count = new Map(),
      // The first parts of names with a capital inside, such as "AdaDelta".
      camel = new Map(),
      add = (word, n) => count.set(word, (count.get(word) || 0) + n),
      piece = /[\p{L}\d]+(?:-[\p{L}\d]+)*/gu;
    for (const { text } of pages)
      for (const [word] of text.toLowerCase().matchAll(piece)) {
        add(word, 1);
        if (word.includes("-"))
          for (const part of word.split("-")) add(part, 1);
      }
    const inside = (part, n) => camel.set(part, (camel.get(part) || 0) + n);
    for (const { text } of pages)
      for (const [part] of text.matchAll(
        /(?<!\p{L})\p{Lu}\p{Ll}+(?=\p{Lu}\p{Ll})/gu,
      ))
        inside(part.toLowerCase(), 1);
    const cuts = [];
    const side = (t, re) => t.toLowerCase().match(re)?.[0] || "";
    const pageOf = new Map();
    for (const { rows, i } of sheets) for (const r of rows) pageOf.set(r, i);
    // The line that each line goes on from, in the order of reading.
    const pairs = [];
    for (const { rows, flow, small = [] } of sheets) {
      const text = new Set(flow);
      for (const r of flow)
        if (r.under || r.goes) pairs.push([r.under || r.goes, r]);
      // A footnote that goes on in the next column or on the next page.
      for (const { goes, rows: own } of small)
        if (goes) pairs.push([goes.rows.at(-1), own[0]]);
      for (let k = 1; k < rows.length; k++) {
        const [p, r] = [rows[k - 1], rows[k]];
        if (
          !text.has(r) &&
          !r.edge &&
          r.kind !== "label" &&
          r.kind === p.kind &&
          r.block === p.block
        )
          pairs.push([p, r]);
      }
    }
    for (const [p, r] of pairs) {
      const { text } = pages[pageOf.get(p)];
      let before = text.slice(p.s, p.e);
      // Some files store the hyphen apart from the word that it stands behind.
      if (
        / [-\u00ad\u2010\u2043]$/.test(before) &&
        touches([p], text).includes(p.e - 2)
      )
        before = before.slice(0, -2) + before.at(-1);
      const kept = !p.broken && /[\p{L}\d][-\u00ad\u2010\u2043]$/u.test(before);
      if (!p.broken && !kept) continue;
      const after = pages[pageOf.get(r)].text.slice(r.s, r.s + 60),
        left = side(
          before.replace(/[-\u00ad\u2010\u2043]$/, ""),
          /[\p{L}\d]+(?:-[\p{L}\d]+)*$/u,
        ),
        right = side(after, /^[\p{L}\d]+(?:-[\p{L}\d]+)*/u);
      if (!left || !right) continue;
      const last = left.split("-").at(-1),
        name =
          /\p{Ll}[-\u00ad\u2010\u2043]?$/u.test(before) &&
          /^\p{Lu}\p{Ll}/u.test(after);
      cuts.push({
        r: p,
        kept,
        left,
        right,
        // Nobody divides a number, a word in front of a capital letter or the
        // address of a website.
        own: /\d$/.test(left) || /^\d/.test(after),
        address: /(?:https?:|www\.|\.\p{L}+\/)\S*$/iu.test(
          tidied(text, p.s, p.e, glue[pageOf.get(p)]),
        ),
        name,
      });
      // This place itself does not tell how the word is written.
      const [begin] = right.split("-");
      if (kept) for (const part of [last, begin]) add(part, -1);
      else
        for (const part of new Set([left + right, last + begin])) add(part, -1);
      if (name && !kept) inside(last, -1);
    }
    const has = (word) => count.get(word) > 0;
    const divided = ({ left, right, own, address, name }) => {
      const a = left.split("-").at(-1),
        b = right.split("-")[0];
      if (
        own ||
        (address && !(has(a + b) && !has(b))) ||
        has(left + "-" + right) ||
        has(a + "-" + b) ||
        hyphened.left.test(left) ||
        hyphened.right.test(right) ||
        // The name of a page, as it stands in its address.
        (left.split("-").length > 3 && (has(a) || has(b))) ||
        (a === "self" && !/^(?:ish|less)/.test(b))
      )
        return true;
      if (has(left + right) || has(a + b) || together.whole.test(a + b))
        return false;
      if (name) return !(camel.get(a) > 0);
      if (hyphened.first.test(a) && !hyphened.ending.test(b)) return true;
      const alone = !together.first.test(a);
      if (hyphened.sure.test(b) && a.length > 3 && alone) return true;
      if (a.length < 3 || !has(a)) return false;
      return (
        hyphened.sure.test(b) ||
        hyphened.second.test(b) ||
        (b.length > 2 && has(b) && alone && !together.second.test(b))
      );
    };
    for (const cut of cuts) {
      cut.r.hyphen = divided(cut);
      cut.r.kept = cut.kept;
    }
  }

  // Where a heading has no number, its type tells how high it stands.
  const apart =
    /^(?:abstract|summary|key\s*words|(?:end)?notes$|notes on contributors?|references|bibliography|literature cited|acknowledge?ments?|declarations?$|appendi\w+|supplement\w*(?: \w+)?|(?:中文|英文)?摘\s*要|關鍵[字詞]|关键[字词]|[致誌志]\s*[謝谢]|[謝谢]\s*[誌志辭辞]|[參参]考(?:文[獻献]|[書书]目|[資资]料)|(?:引用|[徵征]引)|附\s*[錄录註注]|[註注][釋释]|作者(?:[簡简]介|[貢贡][獻献])|目\s*[錄录次])/iu;
  const leading =
    /^(?:introduction|background|related work|(?:materials? and )?methods?(?: and materials?)?|methodology|results?(?: and discussion)?|(?:general )?discussion|conclusions?|references|前言|[緒绪][論论]|引言|方法|[結结]果|[討讨][論论]|[結结][論论])$/iu;
  function ranks(sections, sheets) {
    // Without the lines that were none the numbers tell the levels again.
    PaperOutline.levels(sections.filter((h) => h.kept));
    order(sections, sheets);
    // What begins a paragraph of the abstract belongs to it.
    let inside = null;
    const own = sections.filter((h) => h.kept && h.e > h.s),
      rowOf = (h) => sheets[h.i].rows.find((r) => r.s <= h.s && h.s < r.e);
    // An abstract without a name has "Methods: …" and "Results: …" in front of
    // the chapters of these names. The outline only needs the chapters.
    const first = own.findIndex((h) => !rowOf(h)?.opens),
      parts = own.slice(0, Math.max(0, first)),
      names = own.slice(first).map((h) => bare(h.name.replace(counting, "")));
    if (
      parts.length > 1 &&
      parts.every((h) => called(h.name, common)) &&
      parts.filter((h) => names.includes(bare(h.name))).length >
        parts.length / 2
    )
      for (const h of parts) h.quiet = true;
    for (const h of own) {
      const r = rowOf(h);
      if (called(h.name, summary)) inside = h;
      else if (inside && r?.opens) h.depth = inside.depth + 1;
      else inside = null;
    }
  }
  function order(sections, sheets) {
    const own = [];
    for (const h of sections) {
      if (!h.kept || h.e <= h.s) continue;
      const r = sheets[h.i].rows.find((r) => r.s <= h.s && h.s < r.e);
      if (!r || r.kind) continue;
      const name = h.name.replace(counting, "");
      own.push({
        h,
        name,
        counted:
          name !== h.name ||
          /^\d/.test(h.name) ||
          PaperOutline.wayOf(h.name) >= 0,
        run: !!r.opens,
        size: r.runs[0].size,
        // "MRI" is written like that in every type.
        caps: /^\P{L}*\p{Lu}{2,5}\P{L}*$/u.test(name)
          ? null
          : /\p{Lu}{2}/u.test(name) && !/\p{Ll}{2}/u.test(name),
        font: r.runs[0].font,
      });
    }
    const same = (a, b) =>
        close(a.size, b.size, a.size * 0.04) &&
        (a.caps === b.caps || [a.caps, b.caps].includes(null)) &&
        a.font === b.font,
      like = (a, b) => a.run === b.run && same(a, b);
    // A longer heading of the same kind can fill the whole line.
    for (const o of own)
      if (!o.run && !o.counted && !o.h.sure)
        o.run = own.some(
          (b) =>
            b.run && !b.counted && !b.h.sure && same(o, b) && o.caps === b.caps,
        );
    const sure = own.filter((o) => o.counted || o.h.sure),
      known = own.filter((o) => !o.run && leading.test(o.name)),
      // The bookmarks of some journals have a single level for all headings.
      flat =
        known.length > 1 &&
        sure.every((o) => !o.counted && o.h.depth === sure[0].h.depth) &&
        known.every((o) => like(o, known[0])) &&
        sure.some((o) => !apart.test(o.name) && !like(o, known[0]));
    if (sure.length > 2 && !flat) {
      let last = null,
        begun = false;
      for (const o of own) {
        if (o.counted || o.h.sure || apart.test(o.name)) {
          last = o;
          begun ||= !apart.test(o.name);
          continue;
        }
        const known = sure.filter((b) => like(o, b)).map((b) => b.h.depth);
        o.h.depth = Math.min(
          4,
          known.length && !(o.run && last && called(last.name, summary))
            ? Math.min(...known)
            : last
              ? last.h.depth + 1
              : o.h.depth,
        );
        // A preface in small type stands in front of the first chapter.
        if (last && !begun && !o.run && !leading.test(o.name))
          o.h.depth = Math.min(o.h.depth, last.h.depth);
      }
      return;
    }
    // Without any numbers the types themselves are put in order.
    const types = [];
    for (const o of [...own].sort(
      (a, b) => (a.caps === null) - (b.caps === null),
    )) {
      const t = types.find((t) => like(t, o));
      if (t) t.n += leading.test(o.name);
      else types.push({ ...o, n: +leading.test(o.name) });
    }
    // Capital letters look larger than the others.
    const tall = (t) => t.size * (t.caps ? 1.12 : 1);
    types.sort(
      (a, b) =>
        a.run - b.run ||
        (close(a.size, b.size, a.size * 0.04) ? 0 : tall(b) - tall(a)) ||
        b.caps - a.caps ||
        b.n - a.n,
    );
    const top = types.reduce(
      (best, t, k) => (t.n > (types[best]?.n || 0) ? k : best),
      0,
    );
    for (const o of own)
      if (!apart.test(o.name))
        o.h.depth = Math.min(
          3,
          Math.max(0, types.findIndex((t) => like(t, o)) - top),
        );
  }

  const visible = (r) => !r.edge && r.kind !== "label";
  // How many Chinese signs have a gap in front of the next one, and how many not.
  const drawn = (t) => {
    let gaps = 0,
      close = 0;
    for (let k = 1; k < t.length; k++)
      if (han.test(t[k]))
        if (han.test(t[k - 1])) close++;
        else if (/\s/.test(t[k - 1]) && han.test(t[k - 2] || "")) gaps++;
    return { gaps, close };
  };
  // Springer's files have a gap in an address wherever its line may end, behind
  // every fifth sign: "https:// doi. org/ 10. 1371/ journ al. pone. 02577 28".
  function gapped(rows, text) {
    const found = [],
      // Does the address go on behind the gap at this place in the line?
      goes = (at, r) => {
        const [last] = text
            .slice(at < r.s ? 0 : r.s, at)
            .match(/[^\s./_:()-]*[./_:()-]?$/),
          [next] = text.slice(at + 1, r.e).match(/^[^\s./_:()-]*/);
        return (
          (/[./_:()-]$/.test(last) || last.length === 5) &&
          next.length < 7 &&
          !/^(?:\p{Lu}\p{Ll}+|\D{6}|)$/u.test(next)
        );
      };
    const begins = rows.some((r) => /https?:\/\/ \S/.test(text.slice(r.s, r.e)))
      ? /(?<=https?:\/\/)(?: \S|$)/
      : /(?!)/;
    let open = null;
    for (const r of rows) {
      // "https://about. fb.com/news", "http://www. math. harvard. edu/"
      for (const m of text
        .slice(r.s, r.e)
        .matchAll(/https?:\/\/(?:[\w-]+\. ?)+[a-z]{2,6}(?=\/)/gi))
        for (let k = 0; k < m[0].length; k++)
          if (m[0][k] === " ") found.push(r.s + m.index + k);
      // Two halves of a word have no space between them.
      let from = open === r.s ? open : r.s - 1;
      if (open !== from || (from < r.s && !goes(from, r))) {
        const at = text.slice(r.s, r.e).search(begins);
        open = null;
        if (at < 0) continue;
        from = r.s + at;
      }
      open = r.e;
      for (let k = from; k < r.e; k++)
        if (/\s/.test(text[k]))
          if (k === from || goes(k, r)) found.push(k);
          else {
            open = null;
            break;
          }
    }
    return found;
  }
  // Spaces that are none: PDF.js gives small caps, raised signs and formulas
  // in pieces, and the text of the page has a space between all of them.
  function touches(rows, text, words) {
    const found = gapped(rows, text);
    for (const r of rows) {
      const line = text.slice(r.s, r.e);
      // "1 | I N T R O D U C T I O N"
      if (words)
        for (const k of PaperOutline.apart(line, words)) found.push(r.s + k);
      const label = line.match(/^(?:F ?I ?G ?U ?R ?E|T ?A ?B ?L ?E)(?= ?\d)/);
      if (label)
        for (const { index } of label[0].matchAll(/ /g))
          found.push(r.s + index);
      if (r.head || r.opens) {
        const bar = line.match(/^\d[\d.]*\s(?=\|\s)/);
        if (bar) found.push(r.s + bar[0].length, r.s + bar[0].length + 1);
      }
      // Three dots are enough between a chapter and the number of its page.
      if (r.guide && leader.test(r.t)) {
        const from = r.s + r.t.search(leader);
        for (let k = from, n = 0; k < r.e; k++) {
          if (!/[.．·‧・∙⋅⋯…\s]/u.test(text[k])) break;
          if (/\s/.test(text[k]) ? n > 0 && n < 3 : ++n > 3) found.push(k);
        }
      }
      // "A B S T R A C T", and lines of Chinese that are drawn out to their end.
      const { gaps, close } = r.kind === "byline" ? {} : drawn(r.t);
      if (
        (spaced(r.t) !== r.t && called(r.t, common)) ||
        (gaps === 1 && !close && r.t.length < 5 && called(r.t, common))
      )
        for (let k = r.s; k < r.e; k++) if (text[k] === " ") found.push(k);
      if (gaps > 2 && gaps > close)
        for (let k = r.s + 1; k < r.e - 1; k++)
          if (text[k] === " " && han.test(text[k - 1]) && han.test(text[k + 1]))
            found.push(k);
      // "0 引 言", "4 结 论" and "摘 要：" are names of two signs.
      const two =
        (r.head || r.opens) &&
        /^((?:\d+(?:\s*[.．]\s*\d+)*\s*[.．、]?|[一二三四五六七八九十]{1,3}\s*[、.．])?\s*\p{Script=Han})(\s+)\p{Script=Han}(?=\s*(?:$|[:：]))/u.exec(
          text.slice(r.s, r.e),
        );
      if (two)
        for (let k = 0; k < two[2].length; k++)
          found.push(r.s + two[1].length + k);
      for (let k = 1; k < r.runs.length; k++) {
        const a = r.runs[k - 1],
          b = r.runs[k],
          at = b.s - 1;
        if (text[at] !== " " || a.s + a.n !== at) continue;
        const gap = b.x - a.end,
          em = Math.min(a.size, b.size) || r.size,
          both = han.test(text[at - 1]) && han.test(text[at + 1]),
          // "peer- reviewed" and "Smith- Jones", but "pre- and post-test"
          divided =
            /\p{L}-$/u.test(text.slice(at - 2, at)) &&
            (gap < em * 0.03
              ? /^(?!(?:and|n?or|to|vs)\b)\p{L}/u
              : /^(?!(?:and|n?or|to|vs)\b)\p{Ll}/u
            ).test(text.slice(at + 1, at + 6));
        if (k === 1 && a.n === 1 && a.size > b.size * 1.7) {
          if (begun(text, a.s, b.s)) found.push(at);
        } else if (
          gap > -em * 0.8 &&
          // "1 . 93": a point that is a piece of its own, and as wide as a sign.
          ((a.n === 1 &&
            gap < em * 0.35 &&
            /\d ?[.．]$/.test(text.slice(at - 3, at)) &&
            /\d/.test(text[at + 1])) ||
            (!b.space && gap < em * 0.25) ||
            ((b.space < 2 || divided) && gap < em * 0.1) ||
            (/[.,;:)\]]/.test(text[at + 1]) && gap < em * 0.3) ||
            (both && gap < em * 0.6))
        )
          found.push(at);
      }
    }
    return found;
  }
  // Whether the large first letter belongs to the next word, as in "T he", or is
  // a word itself, as in "A new".
  function begun(text, first, next) {
    const rest = text.slice(next).match(/^\p{L}+/u)?.[0];
    if (!rest) return false;
    if (!/[AI]/.test(text[first])) return true;
    const times = (word) =>
      text
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .filter((w) => w === word).length;
    return (
      times(rest.toLowerCase()) < 2 ||
      times((text[first] + rest).toLowerCase()) > 0
    );
  }
  // Raised and lowered signs, such as the numbers of footnotes.
  function raised(rows) {
    const found = [];
    for (const r of rows)
      if (r.beside && r.size < r.beside.size * 0.8)
        found.push([r.s, r.e, r.y > r.beside.y ? 1 : -1]);
      else
        for (const b of r.runs) {
          const dy = b.y - r.y;
          if (b.turned || b.size > r.size * 0.86 || b.n > 14) continue;
          const way = dy > r.size * 0.12 ? 1 : dy < -r.size * 0.06 ? -1 : 0;
          if (way) found.push([b.s, b.s + b.n, way]);
        }
    return found.sort((a, b) => a[0] - b[0]);
  }
  // The words that are printed in the type of the headings, such as the first
  // ones of a paragraph.
  function strong(rows, fonts) {
    const found = [];
    for (const r of rows) {
      if (r.kind === "title" || r.kind === "byline" || r.head) continue;
      for (const b of r.runs) {
        if (!fonts.has(b.font) || b.turned || !/\p{L}{2}/u.test(r.t)) continue;
        const last = found.at(-1);
        if (last && b.s - last[1] < 3 && b.s >= last[1]) last[1] = b.s + b.n;
        else found.push([b.s, b.s + b.n]);
      }
    }
    return found.sort((a, b) => a[0] - b[0]);
  }
  function headFonts(sheets, font) {
    const fonts = new Map();
    for (const { rows } of sheets)
      for (const r of rows)
        if (r.head)
          for (const b of r.runs)
            if (b.n > 2) fonts.set(b.font, (fonts.get(b.font) || 0) + 1);
    return new Set(
      [...fonts]
        .filter(([name, n]) => name !== font && n > 1)
        .map(([name]) => name),
    );
  }
  // "cuts" are the places where the text of the page has lost a hyphen.
  function tidied(text, s, e, glue, cuts) {
    let out = "";
    for (let k = s; k < e; k++) {
      if (k > s && cuts?.has(k)) out += "-";
      if (!glue.has(k)) out += text[k];
    }
    return out.replace(/\s+/g, " ").trim();
  }

  const chinese = (a, b) =>
    han.test(a.trimEnd().at(-1)) && han.test(b.trimStart()[0]);
  // An address of a website, or the number of a paper, that goes on in the next line.
  function address(a, b) {
    // "https:" above "//doi.org/…"
    const [, scheme] = a.match(/(?:^|[\s(<["“])(h|ht|htt|https?:?\/?)$/i) || [];
    if (scheme) return /^https?:\/\/ ?\w/i.test(scheme + b);
    const [all] =
        a.match(
          /(?:https?:\/\/|www\.|\bdoi\.org\/|\bdoi:?\s?(?=10\.)|^(?=10\.\d*\/?\S*$))\S*$/i,
        ) || [],
      [word] = b.match(/^\S+/) || [];
    if (!all || !word) return false;
    if (/:\/\/$/.test(all)) return /^\w\S*\./.test(b);
    if (/:\/\/|^(?:www\.|arxiv:|doi:)/i.test(word)) return false;
    const next = word.replace(/[.,;)\]]+$/, ""),
      bare = all.replace(/^https?:\/\//i, "");
    if (/(?:^|[^\d.])10\.(?:\d*|\d{4,9}\/\S*)$/.test(all)) {
      if (/^(?:doi:?\s?)?10\.\d{4,9}\/$|\/10\.\d{4,9}\/$/i.test(all))
        return true;
      if (!/\d/.test(next))
        return /[./_-]$/.test(all) && /^\p{Ll}\S*[./_-]\S/u.test(next);
      return (
        /[./_-]$/.test(all) ||
        (/[./_()-]/.test(next) && !/^[(（](?:19|20)\d\d/.test(next)) ||
        /^\d+[\s.,;]*(?:$|PMID|\[)/.test(b)
      );
    }
    if (/[/_=&?#%]$/.test(all))
      return /^(?!(?:a|an|and|are|as|at|by|for|from|in|is|of|on|or|the|to|was|with)\s)(?:[\p{Ll}\d]|\S+[/_.-]\w)/u.test(
        b,
      );
    // The name of the computer is not complete yet: "https://about." above
    // "fb.com/news", "https://ope" above "nai.com/research"
    const host = !bare.includes("/");
    if (all.endsWith("."))
      return (
        /^[\p{Ll}\d]\S*[/.]\S|^(?:html?|php|pdf|aspx?|xml)(?![\p{L}\d])/u.test(
          b,
        ) ||
        (host &&
          /^(?:(?:com|org|net|edu|gov|int|info)(?![\p{L}\d])|\p{Ll}{2,6}(?:[/)]|$)|[\p{Ll}\d-]+\. ?\p{Ll})/u.test(
            b,
          ))
      );
    if (host && !/^(?:www\.)?[\w-]+$/.test(bare)) return false;
    if (host) return /^[\w-]*\.[\w-]/.test(next);
    // "https://github.com/shi" above "vam5992/textstat"
    return (
      !all.endsWith("-") &&
      (/[/=&_%]/.test(next) || /^\w+(?:-\w+){2,}/.test(next)) &&
      !/^\p{L}+\/\p{L}+$/u.test(next)
    );
  }

  // Between two lines of Chinese there is no space, nor in an address.
  function seams(rows, text, glue) {
    // The beginning of an address that stands in the lines before.
    let begun = "";
    for (const [n, r] of rows.entries()) {
      const next = rows[n + 1],
        both = next && chinese(r.t, next.t),
        t = next && !both ? begun + tidied(text, r.s, r.e, glue) : "";
      begun = "";
      if (!both && !(t && address(t, next.t))) continue;
      if (!both) begun = t.match(/\S*$/)[0];
      for (let k = next.s - 1; k >= r.s && /\s/.test(text[k]); k--) glue.add(k);
    }
    return glue;
  }

  // Lines of the same author on the title page: one stands right below the
  // other, or an e-mail address stands beside the name.
  const mailed = (a, b) =>
    close(a.y, b.y, Math.max(a.size, b.size) * 0.5) &&
    /@/.test(b.t) &&
    !/@/.test(a.t);
  const below = (a, b) =>
    a.x < b.end &&
    b.x < a.end &&
    a.y > b.y &&
    a.y - b.y < Math.max(a.size, b.size) * 2;

  // What the reader keeps of a page: its pieces in the order of the text, the
  // places of the figures, and how the letters stand.
  function pieces(sheet, page, begin, { size, fonts, words }) {
    const { rows, figures } = sheet,
      { text } = page,
      owner = new Map();
    figures.forEach((f, n) => {
      for (const r of [...f.title, ...f.rows]) owner.set(r, n);
    });
    const notes = new Map();
    for (const note of sheet.small || [])
      if (note.kind === "note") for (const r of note.rows) notes.set(r, note);
    const list = [],
      publication = [],
      stored = [...rows].sort((a, b) => a.s - b.s),
      place = new Map(stored.map((r, n) => [r, n]));
    let team = [];
    for (const [n, r] of rows.entries()) {
      const last = rows[n - 1],
        at = place.get(r),
        s = at ? r.s : 0,
        e = stored[at + 1]?.s ?? text.length,
        k = r.edge ? "running" : r.kind || (r.head ? "heading" : "text"),
        f = owner.get(r);
      if (k === "info") {
        const p = publication.at(-1),
          // A sentence that goes on at the top of the next column.
          onward =
            last?.kind === "info" &&
            last.block !== r.block &&
            last.block.rows.length > 1 &&
            r.y > last.y &&
            close(r.size, last.size, 0.3) &&
            /[\p{Ll},]\s*$/u.test(last.t) &&
            !notice.test(r.t) &&
            last.end > last.block.end - last.size * 1.5;
        if (
          p?.e === s &&
          last.kind === "info" &&
          (r.guide
            ? r.guide === "more"
            : !last.guide &&
              (last.block === r.block || onward) &&
              !bullet.test(r.t) &&
              !(
                ended.test(last.t) &&
                last.end < last.block.end - last.size * 2 &&
                // "Keywords:" above its words, and a sentence, but no address.
                !(
                  low.test(r.t) &&
                  (/[:：]\s*$/u.test(last.t) ||
                    !/^(?:https?:|www\.|doi\b|\S+@)/i.test(r.t))
                )
              ) &&
              !boxed.test(r.t))
        )
          p.e = e;
        else publication.push({ s, e });
        continue;
      }
      const p = list.at(-1),
        joined =
          p?.e === s &&
          p.k === k &&
          p.f === f &&
          p.b === r.boxed &&
          (k === "heading"
            ? r.more
            : k === "text"
              ? !r.fresh && r.under === last
              : k === "note"
                ? notes.get(r) === notes.get(last)
                : k !== "running" && k !== "byline" && !r.second);
      if (joined) {
        p.e = e;
        continue;
      }
      const piece = { k, s, e };
      if (f !== undefined) piece.f = f;
      if (r.boxed !== undefined && (k === "text" || k === "heading"))
        piece.b = r.boxed;
      if (k === "text") {
        // The line above it is stored in another place of the page.
        const before =
          r.goes || (p?.k === k && !r.fresh && r.under === last && last);
        if (before) {
          piece.goes = true;
          if (
            before.broken ||
            before.kept ||
            (r.beside && !r.beside.mark) ||
            address(before.t, r.t)
          )
            piece.cut = true;
        } else if (r.listed) piece.ref = true;
        else if (!r.on && (bullet.test(r.t) || number.test(r.t)))
          piece.item = true;
      }
      if (k === "note") {
        const note = notes.get(r),
          before =
            note &&
            (note === notes.get(last)
              ? last
              : note.rows[0] === r && note.goes?.rows.at(-1));
        if (before) {
          piece.goes = true;
          if (
            before.broken ||
            before.kept ||
            (r.beside && !r.beside.mark) ||
            address(before.t, r.t)
          )
            piece.cut = true;
        }
      }
      // Each author with the lines below the name is one group.
      if (k === "byline") {
        const next = rows[n + 1],
          // A name with an address beside it, below somebody else's.
          other =
            next?.kind === k &&
            mailed(r, next) &&
            team.some((o) => /@/.test(o.t));
        if (
          last?.kind !== k ||
          (!mailed(last, r) &&
            (other ||
              (last.block !== r.block && !team.some((o) => below(o, r)))))
        ) {
          piece.group = true;
          team = [];
        }
        team.push(r);
      }
      list.push(piece);
    }
    const shown = rows.filter(visible),
      glue = new Set(touches(shown, text, words)),
      shape = [];
    for (const r of shown) {
      if (r.kept) {
        if (!r.hyphen) glue.add(r.e - 1);
        // Behind the hyphen of "pre- and post-test" there is a space.
        if (!/^\s+(?:and|or)\b/i.test(text.slice(r.e, r.e + 8)))
          for (let k = r.e; /\s/.test(text[k] || ""); k++) glue.add(k);
      }
      if (r.broken && r.hyphen) shape.push(r.e);
    }
    seams(shown, text, glue);
    const part = (v) => Math.round(Math.max(0, Math.min(1, v)) * 1e4) / 1e4,
      // Where a figure stands, seen the way it is read: from the left, from the
      // top, and the size of the paper.
      seen = ({ box: [a, b, c, d], turn = 0 }) => {
        const [x0, y0, x1, y1] = sheet.box,
          [w, h] = [x1 - x0, y1 - y0],
          [l, t, r, u] = [a - x0, y1 - d, c - x0, y1 - b];
        return turn === 1
          ? [h - u, l, h - t, r, h, w]
          : turn === 3
            ? [t, w - r, u, w - l, h, w]
            : [l, t, r, u, w, h];
      },
      layout = {
        pieces: list,
        ...(publication.length && { publication }),
        ...(figures.length && {
          figures: figures.map((figure) => {
            const { kind: k, turn } = figure;
            if (!figure.box) return { k, ...(figure.goes && { goes: true }) };
            const [l, t, r, u, w, h] = seen(figure);
            if (!(w > 0 && h > 0 && r - l > size && u - t > size * 0.5))
              return { k };
            return {
              k,
              ...(turn && { turn }),
              // How large it is, measured in letters of the text.
              size: [r - l, u - t].map((v) => Math.round((v / size) * 10) / 10),
              box: [part(l / w), part(t / h), part(r / w), part(u / h)],
              ...(figure.room && {
                room: figure.room.map((x) => part((x - sheet.box[0]) / w)),
              }),
              // Nothing is written above it on this page.
              ...(begin &&
                !turn &&
                figure.box[3] > sheet.box[3] - size * 1.3 &&
                !figure.rows.some((r) => r.low > begin) && {
                  head: part((sheet.box[3] - begin) / h),
                }),
            };
          }),
        }),
      };
    if (page.turn && figures.length) layout.turn = page.turn;
    if (glue.size) layout.glue = [...glue].sort((a, b) => a - b);
    const signs = raised(shown);
    if (signs.length) layout.signs = signs;
    const bold = strong(shown, fonts);
    if (bold.length) layout.strong = bold;
    if (shape.length) layout.hyphens = shape;
    return layout;
  }

  function read(pages, sections) {
    const sorted = sort(pages, sections);
    if (!sorted) return null;
    const { sheets, cover } = sorted,
      words = PaperOutline.vocabulary(pages),
      glue = sheets.map(({ rows }, i) => {
        const shown = rows.filter(visible),
          { text } = pages[i];
        return seams(shown, text, new Set(touches(shown, text, words)));
      });
    const nameOf = ({ title, i, s, e }, cuts) =>
      e > s && s >= 0
        ? tidied(pages[i].text, s, e, glue[i], cuts?.[i]).replace(
            /(?<=[\p{L}\d)]{3})\s*(?:[:：]|(?<!\b(?:al|etc|vs|Inc|No))\.)$/u,
            "",
          )
        : title;
    for (const h of sections) h.name = nameOf(h);
    ranks(sections, sheets);
    const named = (r, i) =>
      (r.head || r.opens) &&
      sections.find((h) => h.i === i && h.kept && h.s >= r.s && h.s < r.e);
    statements(sheets, pages, named, sorted);
    connect(sheets, sorted, (r) => r.apart);
    hyphens(pages, sheets, glue);
    const cuts = sheets.map(
      ({ rows }) =>
        new Set(rows.filter((r) => r.broken && r.hyphen).map((r) => r.e)),
    );
    for (const h of sections) h.name = nameOf(h, cuts);
    const { size } = sorted,
      about = { size, words, fonts: headFonts(sheets, sorted.font) },
      begin = crowns(sheets, size),
      layouts = sheets.map((sheet, i) =>
        pieces(sheet, pages[i], begin[i], about),
      ),
      title = sheets[cover]?.head?.title;
    const called =
        title?.length &&
        proper(
          tidied(
            pages[cover].text,
            title[0].s,
            titleEnd(title, pages[cover].text),
            glue[cover],
            cuts[cover],
          ),
          // The text of the first pages speaks of it.
          sheets
            .slice(cover, cover + 3)
            .flatMap(({ rows }) => rows.filter((r) => r.solid && !r.listed)),
        ),
      whole = bare(called || ""),
      // The bookmarks of a file can have the title of the paper, too.
      own = ({ name }) => {
        const t = bare(name);
        return t.length > 12 && (t === whole || whole.startsWith(t));
      };
    return {
      layouts,
      sections: PaperOutline.levels(
        sections
          .filter((h) => h.kept || (h.s < 0 && !own(h)))
          .map(({ name, kept, sure, ...h }) => ({ ...h, title: name })),
      ),
      title: called,
    };
  }
  // The sign of a footnote behind the title is no part of it.
  function titleEnd(rows, text) {
    const signs = raised(rows);
    let e = rows.at(-1).e;
    for (;;) {
      const t = text.slice(rows[0].s, e);
      e -= t.length - t.replace(/[\s*∗⁎†‡§¶]+$/u, "").length;
      const last = signs.pop();
      if (!last || last[1] < e) return e;
      e = last[0];
    }
  }
  // The largest line of a title page can also be a name or a logo.
  const proper = (title, rows) => {
    if (
      title.length < 320 &&
      (/\p{Script=Han}{5}/u.test(title.replace(/[\s：:，,]/g, "")) ||
        title.match(/\p{L}{2,}/gu)?.length > 2)
    )
      return title;
    const name = bare(title);
    return name.length > 7 &&
      title.length < 80 &&
      rows.filter((r) => bare(r.t).includes(name)).length > 1
      ? title
      : "";
  };

  return {
    read,
    sort,
    feet,
    rowsOf,
    columnsOf,
    measure,
    edges,
    blocksOf,
    captions,
    caption,
    marker,
    details,
    boxed,
    bare,
    han,
    ended,
    close,
    most,
    at,
  };
})();
