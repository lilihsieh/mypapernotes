// Fonts for formulas number their signs in an order of their own, and some PDFs
// don't say which sign is which. Then "−" and "ϵ" arrive as control signs that
// nobody sees, "=" as "¼", "0.05" as "0:05" and "≠" as "6=". Two letters that
// are printed as one sign, such as "tt", can be missing as well. The number of a
// sign in its font, or the name it has there, tells what is really printed.
// In many papers from 2008 to 2020 "p < .05" is stored as "p b .05", "p 5 .05"
// or "p , .05". There the name of the font tells what these signs are.
const FontSigns = (() => {
  const capitals = "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    letters = capitals.toLowerCase(),
    brackets = "()[]⌊⌋⌈⌉{}⟨⟩",
    sums = "∑∏∫⋃⋂⊎⋀⋁",
    slash = "\u0338",
    list = (...parts) => parts.flatMap((part) => [...part]);
  // The fonts of TeX, which publishers use under names of their own: signs,
  // letters in formulas, large brackets, and text.
  const fonts = [
    {
      name: /^(?:CMB?SY\d|(?:TeX_)?CM_(?:Bold_)?Maths_Symbols|Adv(?:P4C4E74|MT_SY|MacMthSyN|MathSymb))/,
      signs: list(
        "−·×∗÷⋄±∓⊕⊖⊗⊘⊙◯∘•≍≡⊆⊇≤≥⪯⪰∼≈⊂⊃≪≫≺≻",
        "←→↑↓↔↗↘≃⇐⇒⇑⇓⇔↖↙∝′∞∈∋△▽" + slash + "↦∀∃¬∅ℜℑ⊤⊥",
        "ℵ" + capitals + "∪∩⊎∧∨⊢⊣⌊⌋⌈⌉{}⟨⟩|‖↕⇕\\≀",
        "√⨿∇∫⊔⊓⊑⊒§†‡¶♣♢♡♠",
      ),
    },
    {
      name: /^(?:CMMIB?\d|(?:TeX_)?CM_(?:Bold_)?Maths_Italic|Adv(?:P4C4E51|MT_MI))/,
      signs: list(
        "ΓΔΘΛΞΠΣΥΦΨΩαβγδϵζηθικλμνξπρστυϕχ",
        "ψωεϑϖϱςφ↼↽⇀⇁`´▹◃0123456789.,</>⋆",
        "∂" + capitals + "♭♮♯⌣⌢ℓ" + letters + "ıȷ℘⃗⁀",
      ),
    },
    {
      name: /^(?:CMEX\d|(?:TeX_)?CM_Maths_Extension|AdvP4C4E46)/,
      signs: list(
        brackets + "|‖/\\()" + brackets + "/\\" + brackets + "/\\/\\",
        " ".repeat(20) + "⟨⟩" + " ".repeat(10) + sums + sums + " ".repeat(8),
        "[]⌊⌋⌈⌉{}√√√√",
      ),
    },
    {
      name: /^(?:CM(?:R|BX|TI|BXTI|SL|BXSL|SS|SSBX|SSI)\d|(?:TeX_)?CM_(?:Bold_)?Roman|Adv(?:P4C4E59|MT_RM))/,
      signs: list(
        "ΓΔΘΛΞΠΣΥΦΨΩ",
        ["ff", "fi", "fl", "ffi", "ffl"],
        "ıȷ`´ˇ˘¯˚¸ßæœøÆŒØ",
      ),
    },
  ];
  // Other fonts of publishers. Their signs arrive as the letter or the number of
  // the key that they were typed with. All of them were compared with the text
  // that the publishers give out themselves.
  const typing = [
    // "+" is on the key "1", and "τ" on "t".
    [
      /^Adv(?:P7DED|P80675|P414BFB|PS7DA6|OT8317d6aa|OT463cc31e)/,
      "1+ 2− 3× 4÷ 5= 6± ,< .> aα bβ gγ dδ eε hη kκ lλ mμ nν pπ rρ sσ tτ",
    ],
    // Greek letters by their sound, and in the order of the alphabet.
    [
      /^Adv(?:PS?3F4C13|PS4721B4|PS3D56D5|PS4BD310|P3E9D57|P4A5FDB)/,
      "aα bβ cχ gγ dδ eε zζ hη iι kκ lλ mμ nν pπ rρ sσ tτ fφ DΔ GΓ LΛ PΠ SΣ FΦ UΩ",
    ],
    [/^AdvGreekM/, "aα bβ gγ dδ eε hη uθ kκ lλ mμ nν pπ rρ sσ tτ fφ"],
    [
      /^AdvPSMP1[013]/,
      [..."αβγδεζηθικλμνξοπρστυφχψω"]
        .flatMap((sign, n) => [
          letters[n] + sign,
          capitals[n] + sign.toUpperCase(),
        ])
        .join(" "),
    ],
    [/^AdvTT454a7a89/, "b< N>"],
    [/^AdvPSMP4/, "\\< [> 6≤ P≥"],
    [/^AdvPSMSAM10/, "6≤ >≥"],
    [/^AdvPi1/, "5< 4> bβ mμ 8° +± *∼ .•"],
    [/^AdvPi2/, "4≤ 5≥ aα bβ yθ"],
    [/^AdvP697C/, "aα bβ gγ mμ WΩ"],
    [/^AdvP4C9543/, "/α"],
    [/^AdvP3E2F88/, "aα"],
    [/^AdvP3EAA99/, "dδ"],
    [/^AdvTir_symb/, "9× B≤"],
    [/^AdvPS44A44B/, "e–"],
    [/^AdvP0004/, "B“ 0="],
    [/^AdvP0005/, "^” &•"],
    [/^AdvEls-ent3/, "d£"],
    [/^AdvEls-ent4/, "o< r≤"],
    [/^AdvEls-ent5/, "1° Z≥"],
    [/^AdvEls-ent6/, "A∈"],
    [/^AdvEls-ent7/, "B∼"],
    [/^AdvEls-ent8/, "7±"],
    [/^AdvPS4731B1/, "R≥"],
    [/^AdvPS3FDD77/, "z≈ .…"],
    [/^AdvPS40C6FB/, "/→"],
    [/^AdvP42A1B7/, "_<"],
    [/^AdvP7DB7/, ",∼"],
    [/^AdvP7DA6/, "8° aα bβ gγ uθ sσ"],
    [/^AdvP41CBCA/, "1ł"],
    [/^AdvPS?7DC6/, "p*"],
    [/^AdvPS586D/, "q©"],
    [/^AdvT(?:373|001)/, "ß© Õ®"],
    [/^AdvTA42/, "&© n*"],
    [/^AdvP80516/, "V©"],
    // The marks of lists in older files of Cell Press, its star and its "©".
    [/^AdvPSMPi6/, "d•"],
    [/^AdvPS480274/, "+★ B○ 6△ 7▽"],
    [/^AdvPSSym/, "ª© Ó© â® ˛∈"],
  ].map(([name, keys]) => ({
    name,
    keys: new Map(keys.split(" ").map(([key, sign]) => [key, sign])),
  }));
  // Calibri prints some letters as one sign. Many PDFs only have its number in
  // the font: "informaƟon".
  const joined = {
    name: /^Calibri/,
    numbers: new Map(
      (
        "297 fb 298 ffb 300 fh 301 ffh 322 fj 324 ffj 325 fk 326 ffk 332 ft " +
        "335 fft 414 tf 415 ti 425 tt 426 ttf 427 tti"
      )
        .match(/\d+ \w+/g)
        .map((pair) => pair.split(" "))
        .map(([number, text]) => [Number(number), text]),
    ),
  };
  // Every PDF puts a few letters of its own in front of the name.
  const bareName = (name = "") =>
      name
        .replace(/^[A-Z]{6}\+/, "")
        .replace(/^(?:[A-Z][a-z]{5})+(?=Adv|TeX)/, ""),
    kindOf = (name) =>
      [...fonts, ...typing, joined].find((o) => o.name.test(name)),
    published = /^(?:TeX|CM_|Adv)/;
  // Publishers add these behind the signs of TeX. They arrive as Latin letters.
  const added = "()+=[]",
    typed = "ðÞþ¼½Š";
  const names = Object.fromEntries(
    (
      "Gamma Γ Delta Δ Delta1 Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Upsilon Υ " +
      "Phi Φ Psi Ψ Omega Ω alpha α beta β gamma γ delta δ epsilon ε epsilon1 ϵ " +
      "zeta ζ eta η theta θ theta1 ϑ iota ι kappa κ lambda λ mu μ nu ν xi ξ " +
      "pi π pi1 ϖ rho ρ rho1 ϱ sigma σ sigma1 ς tau τ upsilon υ phi φ phi1 ϕ " +
      "chi χ psi ψ omega ω lscript ℓ dotlessi ı lessmuch ≪ greatermuch ≫ " +
      "similarequal ≃ mapsto ↦ latticetop ⊤ star ⋆ circleminus ⊖ " +
      "zero 0 one 1 two 2 three 3 " +
      "four 4 five 5 six 6 seven 7 eight 8 nine 9 minus − plus + equal = less < " +
      "greater > period . comma , colon : semicolon ; hyphen - slash / " +
      "percent % parenleft ( parenright ) bracketleft [ bracketright ] " +
      "underscore _ negationslash " +
      slash +
      // A font of many older journals only has numbers for names.
      " H11001 + H11002 − H11003 × H11005 = H11006 ± H11011 ∼ H11015 ≈ " +
      "H11021 < H11022 > H11349 ≤ H11350 ≥ H11569 * H20849 ( H20850 ) " +
      [..."ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ"]
        .map((sign, n) => `H${9001 + n} ${sign} `)
        .join("") +
      [..."αβγδεζηθικλμνξοπρσςτυφχψω"]
        .map((sign, n) => `H${9251 + n} ${sign}`)
        .join(" ")
    )
      .split(" ")
      .reduce((all, word, n, words) => {
        if (n % 2) all.push([words[n - 1], word]);
        return all;
      }, []),
  );
  // "t_t" and "f_f_i.liga" are letters that are printed as one sign.
  function nameOf(name = "") {
    const plain = name.replace(/\..+$/, "");
    if (plain === "space") return " ";
    if (/^[a-z]$/i.test(plain)) return plain;
    if (/^[a-z](?:_[a-z])+$/i.test(plain)) return plain.replaceAll("_", "");
    return Object.hasOwn(names, plain) ? names[plain] : "";
  }

  const hidden = /[\0-\x08\x0e-\x1f\x7f-\x9f\ufffd]/,
    windows = new TextDecoder("windows-1252");
  // The right sign, or null if the one that arrived is fine.
  // The dots that LaTeX draws, and "2264" in the font "LucidaSansUnicode22".
  function dotted(font, name = "") {
    const plain = bareName(font.name),
      number = Number(name.match(/^a(\d{2,3})$/)?.[1]);
    if (/^l?circlew?10$/i.test(plain))
      return number > 111 ? "•" : number > 95 ? "◦" : "";
    return /Unicode[\dA-F]{2}$/i.test(plain) && /^[\dA-F]{4}$/i.test(name)
      ? String.fromCodePoint(parseInt(name, 16))
      : "";
  }
  function signOf(font, kind, { originalCharCode: number, unicode: sign }) {
    const name = font.differences?.[number],
      place = Number(name?.match(/^C(\d{1,3})$/)?.[1] ?? number),
      lost = hidden.test(sign),
      latin = typed.indexOf(sign),
      named = nameOf(name),
      publisher = published.test(bareName(font.name));
    if (kind?.keys) return kind.keys.get(sign) || null;
    if (kind === joined) {
      const number = Number(name?.match(/^g(\d+)$/)?.[1] ?? place);
      return lost || sign === String.fromCharCode(number)
        ? joined.numbers.get(number) || null
        : null;
    }
    // "C151" is the long dash of Windows.
    if (!kind)
      return (
        (lost &&
          (named ||
            dotted(font, name) ||
            (/^C1[2-5]\d$/.test(name) &&
              windows
                .decode(new Uint8Array([place]))
                .replace(/[\x7f-\x9f]/, "")))) ||
        null
      );
    // Two dots that belong above a letter: "T€ubingen".
    if (publisher && kind === fonts[3] && sign === "€") return "¨";
    // The line above a root has many pieces.
    if (kind === fonts[2] && /^ffi$|^ﬃ$/.test(sign)) return "";
    // The names in the fonts of publishers are those of other signs.
    const right =
      (!publisher && named) ||
      added[place - 0x85] ||
      (latin >= 0 ? added[latin] : kind.signs[place]?.trim()) ||
      named;
    return right &&
      right !== sign &&
      (lost || latin >= 0 || sign === String.fromCharCode(place))
      ? right
      : null;
  }

  // Is there a sign on this page that may stand for another one?
  const alone = /^\s*[¼½ðÞþŠ`'?!>.:;/67]\s*$/;
  const odd = (items, tex) =>
    items.some(
      ({ str }) =>
        str &&
        (hidden.test(str) ||
          /[¼ðÞþƞƟƩƪƫ]|[a-z][Ōŏ]/.test(str) ||
          (tex && alone.test(str))),
    );
  // Fonts that this page only has single signs of, between words of others. They
  // can be such a font of a publisher, or that of a letter in a formula.
  function rare(items) {
    const all = new Map();
    for (const { str, fontName } of items) {
      if (!str?.trim()) continue;
      const single = /^\s*\S(?:\s+\S)*\s*$/.test(str);
      all.set(fontName, (all.get(fontName) ?? true) && single);
    }
    return [...all].filter(([, single]) => single).map(([name]) => name);
  }
  const special = (name) =>
      ![undefined, joined].includes(kindOf(bareName(name))),
    // Only its drawings tell about another font of a publisher. The names of
    // slanted and bold ones, and of parts of Unicode, end in ".I" and "+20".
    unknown = (name) =>
      published.test(bareName(name)) &&
      !/(?:\.[A-Z]+|\+[\da-f]{2})$/.test(bareName(name));

  // The signs that are printed with every font, in their order.
  function printed({ fnArray, argsArray }, ops) {
    const all = new Map(),
      stack = [];
    let font = null,
      notes = 0;
    fnArray.forEach((fn, n) => {
      const args = argsArray[n];
      if (
        fn === ops.save ||
        fn === ops.paintFormXObjectBegin ||
        fn === ops.beginGroup
      )
        stack.push(font);
      else if (
        fn === ops.restore ||
        fn === ops.paintFormXObjectEnd ||
        fn === ops.endGroup
      )
        font = stack.length ? stack.pop() : font;
      else if (fn === ops.setFont) font = args[0];
      else if (fn === ops.setGState) {
        for (const [key, value] of args[0]) if (key === "Font") font = value[0];
      } else if (fn === ops.beginAnnotation) notes++;
      else if (fn === ops.endAnnotation) notes--;
      else if (fn === ops.showText && !notes) {
        if (!all.has(font)) all.set(font, []);
        all.get(font).push(...args[0].filter((sign) => sign?.unicode?.trim()));
      }
    });
    return all;
  }

  // Publishers print the brackets, and the sign of a root, behind the words that
  // stand in them: "0.468, 0.778 [ ]". They go back to their place in the line.
  const opening = /^[([{⟨√]+$/;
  function divided({ n, item }, x, width) {
    const { str, transform } = item,
      left = transform[4],
      wide = item.width || 0,
      gaps = [...str.matchAll(/ /g)].map(({ index }) => ({
        index,
        off: Math.abs(left + (wide * (index + 0.5)) / str.length - x),
      })),
      gap = gaps.sort((a, b) => a.off - b.off)[0];
    if (!gap || left + wide < x + width || gap.off > Math.abs(transform[3]))
      return null;
    const place = [...transform];
    place[4] = x + width;
    return [
      { n, item: { ...item, str: str.slice(0, gap.index), width: x - left } },
      {
        n: -1,
        item: {
          ...item,
          str: str.slice(gap.index + 1),
          width: left + wide - x - width,
          transform: place,
        },
      },
    ];
  }
  function inOrder(items, moving) {
    const all = [...items.entries()].map(([n, item]) => ({ n, item })),
      place = ({ item }) => item.transform || [];
    let moved = false;
    for (const n of moving.sort((a, b) => a - b)) {
      let from = all.findIndex((o) => o.n === n);
      const [, , , size, x, y] = place(all[from]);
      if (x === undefined || !opening.test(all[from].item.str.trim())) continue;
      let to = from,
        line = Infinity;
      for (let k = from - 1; k >= 0; k--) {
        // Large ones hang down from a place above the line.
        const [, , , , left, height] = place(all[k]),
          up = (height - y) / Math.abs(size),
          tall = /^\s*[()[\]{}⟨⟩√|]+\s*$/.test(all[k].item.str);
        if (
          left === undefined ||
          Math.abs(up) > 1.4 ||
          (!tall && up > Math.min(0.7, line + 0.8))
        )
          break;
        if (!tall) line = Math.min(line, up);
        if (!all[k].item.str?.trim()) continue;
        if (left < x - 0.3) {
          // "CI 0" has room for a bracket in its gap.
          const parts = divided(all[k], x, all[from].item.width || 0);
          if (parts) {
            all.splice(k, 1, ...parts);
            from++;
            to = k + 1;
          }
          break;
        }
        to = k;
      }
      if (to === from) continue;
      // The gap between the empty brackets goes with them.
      const gap = all[from + 1];
      if (gap?.item.str && !gap.item.str.trim())
        gap.item = { ...gap.item, str: "", width: 0 };
      all.splice(to, 0, ...all.splice(from, 1));
      moved = true;
    }
    return moved ? all.map(({ item }) => item) : items;
  }

  // Puts the right signs into the pieces of text of a page. "own" are the same
  // pieces from the reader that knows the fonts, and "fontOf" finds a font.
  function repair(items, own, operators, fontOf, ops) {
    if (items.length !== own.length) return items;
    // Where "¼" stands for "=", the letters of the formulas come from a font that
    // has a "." in the place of ":", and "/" in that of "=".
    const formulas = own.some(({ str }) => str?.includes("¼")),
      italic = {
        signs: fonts[1].signs.map((sign, n) =>
          n > 0x39 && n < 0x3e ? sign : "",
        ),
      };
    const shown = printed(operators, ops),
      texts = new Map(),
      moving = [];
    for (const name of new Set(own.map((item) => item.fontName))) {
      const rows = [...own.keys()].filter(
          (n) => own[n].fontName === name && own[n].str?.trim(),
        ),
        font = rows.length && fontOf(name);
      if (!font) continue;
      const plain = bareName(font.name),
        kind =
          kindOf(plain) || (formulas && /^AdvTT\w+\.I$/.test(plain) && italic),
        drawn = published.test(plain) && FontShapes.misleading(font);
      if (!kind && !drawn && !rows.some((n) => hidden.test(own[n].str)))
        continue;
      if (published.test(plain)) moving.push(...rows);
      const signs = shown.get(name) || [],
        bare = (s) => s.replace(/\s+/g, "");
      if (
        bare(signs.map((sign) => sign.unicode).join("")) !==
        bare(rows.map((n) => own[n].str).join(""))
      )
        continue;
      let next = 0;
      for (const n of rows) {
        const { str } = own[n];
        let text = "",
          changed = false;
        for (let at = 0; at < str.length;) {
          if (/\s/.test(str[at])) {
            text += str[at++];
            continue;
          }
          const sign = signs[next++],
            right =
              signOf(font, kind, sign) ??
              (drawn || hidden.test(sign.unicode)
                ? FontShapes.of(font, sign)
                : null);
          text += right ?? sign.unicode;
          changed ||= right !== null;
          at += sign.unicode.length;
        }
        if (changed)
          texts.set(
            n,
            text.replace(/[\u00a0\ufb00-\ufb06]/g, (c) => c.normalize("NFKC")),
          );
      }
    }
    if (!texts.size) return inOrder(items, moving);
    // "≠" is printed as a line and "=", and "↦" as its foot and "→".
    const all = items.map((item, n) =>
      texts.has(n) ? { ...item, str: texts.get(n) } : item,
    );
    for (const [n, item] of all.entries()) {
      const last = item.str?.trimEnd().at(-1);
      if (!texts.has(n) || ![slash, "↦", "©"].includes(last)) continue;
      const k = all.findIndex((o, m) => m > n && o.str?.trim());
      if (k < 0) continue;
      const { str } = all[k],
        at = str.search(/\S/);
      // A circle with a "C" that is printed into it.
      if (last === "©") {
        if (
          str.trim() === "C" &&
          all[k].transform[4] < item.transform[4] + item.width
        )
          all[k] = { ...all[k], str: "" };
        continue;
      }
      if (last === "↦") {
        if (str[at] === "→")
          all[k] = { ...all[k], str: str.slice(0, at) + str.slice(at + 1) };
        continue;
      }
      all[n] = { ...item, str: item.str.replace(slash, "") };
      all[k] = {
        ...all[k],
        str:
          str.slice(0, at) +
          (str[at] + slash).normalize("NFC") +
          str.slice(at + 1),
      };
    }
    return inOrder(all, moving);
  }

  // TeX and some publishers print an accent and its letter on top of each other,
  // and the PDF has both of them: "S´emiologie", "Ga¨chter". They become one
  // letter again, and the pieces around it one word.
  const accents = {
      "´": ["\u0301", "aeiouycnszlr"],
      "`": ["\u0300", "aeiou"],
      "¨": ["\u0308", "aeiouy"],
      ˆ: ["\u0302", "aeiouycghjsw"],
      "˜": ["\u0303", "anoiu"],
      ˇ: ["\u030c", "cszrnedtlga"],
      "˘": ["\u0306", "agiou"],
      "˚": ["\u030a", "au"],
      "˝": ["\u030b", "ou"],
      "¯": ["\u0304", "aeiou"],
      "˙": ["\u0307", "zecgi"],
      "¸": ["\u0327", "cst"],
      "˛": ["\u0328", "aeiu"],
    },
    signs = "[" + Object.keys(accents).join("") + "]",
    ending = new RegExp(signs + "$"),
    leading = new RegExp("^" + signs),
    within = new RegExp(`(\\p{L})(${signs})( ?)(?=(\\p{L}*)(.?))`, "gu");
  function united(letter, sign) {
    const plain = letter === "ı" ? "i" : letter === "ȷ" ? "j" : letter,
      [mark, usual] = accents[sign] || [];
    if (!plain || !usual?.includes(plain.toLowerCase())) return "";
    const one = (plain + mark).normalize("NFC");
    return one.length === 1 ? one : "";
  }
  const small =
      /^(?:al?|and|as|at|by|con|del?|der|des|do|du|e|el|en|et|for|from|ha[ds]|he|i[ns]|la|les?|o[fnr]|our|she|that|the|to|und|v[ao]n|was|were|who|with|y)$/,
    article =
      /^(?:Les?|Une?|Des?|Du|La|En|Et|Aux?|Sur|Pour|Par|Dans|El|Los|Las|The|In|Of|And|Von|Van)$/;
  // "Plave´ n-Sigray" is one name, and "Rene´ has" are two words.
  function goesOn(before, sign, word, after) {
    if (!word) return false;
    const own = before.match(/\p{L}+$/u)?.[0] || "",
      big = (s) => /^\p{Lu}/u.test(s);
    if (new RegExp(signs).test(after)) return true;
    if (big(before.at(-1)))
      return big(word)
        ? !"´`".includes(sign) || word.length < 4 || own.length < 3
        : own.length === 1;
    return !big(word) && !("´`ˆ".includes(sign) && small.test(word));
  }
  // "B ´ezier" is one word, and "Les ´etudes" are two.
  function divides(before, next) {
    const word = before.match(/(?<!\p{L})(\p{L}+) $/u)?.[1];
    return !(
      word &&
      /^\p{Ll}/u.test(next) &&
      (!/[aeiouy]/i.test(word.normalize("NFD")) ||
        (/^\p{Lu}/u.test(word) && !article.test(word)) ||
        /^(?!a(?!\p{L}))\p{L}{1,2}(?!\p{L})/u.test(next))
    );
  }
  function accented(items, tex) {
    const all = [],
      end = (o) => o.transform[4] + o.width,
      // Elsevier takes the accents from another font than the letters.
      lone = (o) => o.str.length === 1 && ending.test(o.str),
      // They stand in the same line, and the second one begins here.
      beside = (a, b, from, to) => {
        if (
          !a?.str ||
          !b.str ||
          a.hasEOL ||
          (a.fontName !== b.fontName && !lone(a) && !lone(b))
        )
          return false;
        const [m, k] = [a.transform, b.transform],
          size = Math.abs(m[3]),
          gap = (k[4] - end(a)) / size;
        return (
          m[0] > 0 &&
          !m[1] &&
          !k[1] &&
          Math.abs(m[3] - k[3]) < 0.1 &&
          Math.abs(m[5] - k[5]) < size * 0.5 &&
          gap > from &&
          gap < to
        );
      },
      joined = (a, b, str, first = a) => {
        const transform = [...first.transform];
        return {
          ...first,
          str,
          transform,
          width: Math.max(end(b), first === a ? end(a) : 0) - transform[4],
          height: Math.max(a.height, b.height),
          hasEOL: b.hasEOL,
        };
      };
    let changed = false,
      open = false;
    for (const item of items) {
      const last = all.at(-1),
        str = item.str || "";
      // The rest of a word behind an accent that stood alone.
      if (open && /^\p{L}/u.test(str) && beside(last, item, -0.3, 0.12)) {
        all[all.length - 1] = joined(last, item, last.str + str);
        open = false;
        continue;
      }
      if (str) open = false;
      const over = beside(last, item, -1.2, -0.08),
        // The hats of a formula also come from another font than its letters.
        fits = (sign, word) =>
          last.fontName === item.fontName || !"ˆ˜¯˙".includes(sign) || word,
        next =
          over &&
          ending.test(last.str) &&
          fits(last.str.at(-1), /^\p{L}{2}/u.test(str)) &&
          united(str[0], last.str.at(-1)),
        before =
          over &&
          leading.test(str) &&
          fits(str[0], /\p{L}{2}$/u.test(last.str)) &&
          united(last.str.at(-1), str[0]);
      if (next) {
        const rest = str.slice(1),
          text = last.str.slice(0, -1),
          whole =
            (text.endsWith(" ") && !divides(text, str)
              ? text.trimEnd()
              : text) +
            next +
            rest;
        const one = joined(last, item, whole, text ? last : item);
        all[all.length - 1] = one;
        // The word begins in the piece before the accent, and what looks like a
        // space between them has no room.
        const n = text
            ? -1
            : all.findLastIndex(
                (o) => o !== one && (o.str?.trim() || o.hasEOL),
              ),
          up = all[n];
        if (/\p{L}$/u.test(up?.str || "") && beside(up, one, -0.3, 0.12))
          all.splice(n, all.length, joined(up, one, up.str + one.str));
        changed = true;
      } else if (before) {
        const text = last.str.slice(0, -1) + before,
          rest = str.slice(1),
          [, word, after] = rest.match(/^ (\p{L}+)(.?)/u) || [],
          whole =
            text +
            (goesOn(text, str[0], word, after) ? rest.trimStart() : rest);
        open = !rest.trim();
        all[all.length - 1] = open
          ? { ...last, str: text, hasEOL: item.hasEOL }
          : joined(last, item, whole);
        changed = true;
      } else all.push(item);
    }
    // In one piece the letter comes first, also in TeX when the sign is below it.
    const own = all.map((item, n) => {
      if (!item.str) return item;
      const str = item.str.replace(
        within,
        (found, letter, sign, space, word, after, at, line) => {
          const one = united(letter, sign),
            start = line.slice(0, at).match(/\p{L}*$/u)[0];
          if (
            !one ||
            "`¯˙".includes(sign) ||
            (tex && !"¸˛".includes(sign)) ||
            ("ˆ˜".includes(sign) && (space || !word)) ||
            (!word && (start.length < 2 || !/^[\s,.;:)\]-]?$/.test(after))) ||
            // "don´t", "the participants´ age" and "`here´"
            (sign === "´" &&
              (!/[aeiouyı]/i.test(letter) ||
                (!space && /^(?:[stdm]|re|ve|ll)$/.test(word)) ||
                (!word &&
                  /(?<!\p{L})[`´‘]\p{L}[^`´‘]*$/u.test(line.slice(0, at)))))
          )
            return found;
          return (
            one + (space && goesOn(start + one, sign, word, after) ? "" : space)
          );
        },
      );
      if (str === item.str) return item;
      changed = true;
      return { ...item, str };
    });
    return changed ? own : items;
  }
  return { odd, rare, special, unknown, repair, accented };
})();
