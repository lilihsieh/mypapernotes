// Figures, tables and formulas as they are printed. They are cut out of the PDF
// on this device, when the reader comes near them.
const Figures = (() => {
  let paper = null,
    observer = null,
    drawing = false;
  const near = new Set(),
    pictures = new Map(),
    nameOf = (i, f) => i + "-" + f,
    figureOf = (i, f) => paper?.layouts?.[i]?.figures?.[f];

  const forget = () => {
    observer?.disconnect();
    observer = null;
    near.clear();
  };
  // Another paper is open now.
  function open(next) {
    forget();
    for (const picture of pictures.values())
      if (picture.url) URL.revokeObjectURL(picture.url);
    pictures.clear();
    paper = next;
  }

  const wanted = (i, f) => {
    const { box, size } = figureOf(i, f) || {};
    return (
      !!paper?.file && !!box && !!size && !pictures.get(nameOf(i, f))?.none
    );
  };
  // Width and height in letters of the text, so that the words in a figure are
  // about as large as the words around it.
  const sized = ([w, h]) =>
    "width:min(100%," + w.toFixed(2) + "em);aspect-ratio:" + w + "/" + h;
  // The place for a picture. It has the right size before it is drawn.
  function place(i, f, name) {
    if (!wanted(i, f)) return "";
    const picture = pictures.get(nameOf(i, f));
    return (
      '<button type="button" class="figure-picture" data-figure="' +
      nameOf(i, f) +
      '" style="' +
      sized(picture?.size || figureOf(i, f).size) +
      '" title="' +
      T("放大圖片") +
      '" aria-label="' +
      T("放大圖片：{0}", E(name)) +
      '" onclick="Figures.enlarge(' +
      i +
      "," +
      f +
      ')">' +
      (picture ? '<img alt="" src="' + picture.url + '">' : "") +
      "</button>"
    );
  }
  // Looks after the places that were just written into the article.
  function watch(article, root) {
    forget();
    const places = [...article.querySelectorAll(".figure-picture:empty")];
    if (!places.length) return;
    observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries)
          near[isIntersecting ? "add" : "delete"](target);
        drawNext(root);
      },
      { root, rootMargin: "1400px 0px" },
    );
    for (const el of places) observer.observe(el);
  }

  // The part of a page as a picture. "width" is what its box should have in
  // pixels. A drawing or a table can go on beside the box, as far as nothing else
  // stands there.
  async function cut(reader, i, f, width) {
    const { box, room = [box[0], box[2]], turn = 0 } = figureOf(i, f),
      page = await reader.getPage(i + 1),
      quarters = (paper.layouts[i].turn || 0) + turn,
      rotation = ((page.rotate || 0) + quarters * 90) % 360,
      whole = page.getViewport({ scale: 1, rotation }),
      from = Math.max(room[0], box[0] - 0.2),
      to = Math.min(room[1], box[2] + 0.2),
      w = (to - from) * whole.width,
      h = (box[3] - box[1]) * whole.height,
      own = (box[2] - box[0]) * whole.width,
      most = Math.sqrt(9e6 / (w * h)),
      scale = Math.max(1, Math.min(width / own, most)),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const viewport = page.getViewport({
      scale,
      rotation,
      offsetX: -from * whole.width * scale,
      offsetY: -box[1] * whole.height * scale,
    });
    await page.render({ canvasContext: canvas.getContext("2d"), viewport })
      .promise;
    const left = Math.round((box[0] - from) * whole.width * scale),
      right = Math.min(canvas.width, left + Math.round(own * scale));
    return { canvas, scale, left, right };
  }
  // Where something is drawn between "left" and "right". The rest is white
  // paper. "letter" is the size of a letter of the text in pixels, and "head" is
  // where the text begins on the other pages.
  function inked({ data, width, height }, left, right, letter, formula, head) {
    const dark = (p) => data[p] < 244 || data[p + 1] < 244 || data[p + 2] < 244,
      row = (y) => {
        for (let x = left; x < right; x++)
          if (dark((y * width + x) * 4)) return true;
        return false;
      },
      column = (x) => {
        for (let y = top; y < bottom; y++)
          if (dark((y * width + x) * 4)) return true;
        return false;
      };
    let top = 0,
      bottom = height,
      rows;
    // A long line, and not only the feet of some letters.
    const ruled = (y) => {
      for (let x = left, n = 0; x < right; x++) {
        n = dark((y * width + x) * 4) ? n + 1 : 0;
        if (n > letter * 2) return true;
      }
      return false;
    };
    // A band of one light colour, as behind the head of a page or a title.
    const plain = (y, most) => {
      const at = (y * width + ((left + right) >> 1)) * 4,
        [r, g, b] = [data[at], data[at + 1], data[at + 2]];
      let other = 0;
      for (let x = left; x < right; x++) {
        const p = (y * width + x) * 4;
        if (
          dark(p) &&
          (Math.abs(data[p] - r) > 6 ||
            Math.abs(data[p + 1] - g) > 6 ||
            Math.abs(data[p + 2] - b) > 6)
        )
          other++;
      }
      return Math.min(r, g, b) > 120 && other <= (right - left) * most;
    };
    // What belongs to the lines above or below: the feet of their letters, the
    // end of a coloured band, or a rule of its own far away from the rest.
    const foreign = (from, high, gap, step) => {
      if (high > letter * 3 || gap < letter * 0.2) return false;
      const band = Array.from({ length: high }, (_, n) => from + n * step),
        cut = from < 2 || from > height - 3;
      return (
        (cut && high <= letter * 0.35 && !band.some(ruled)) ||
        (cut && band.every((y) => plain(y, high > letter * 0.9 ? 0 : 0.05))) ||
        (!formula && high <= letter * 0.15 && gap >= letter * 1.2)
      );
    };
    // The name of the journal, which stands above the text of every page.
    const journal = (from, high, gap, step) =>
      step > 0 && from + high < head - letter * 0.3 && gap >= letter;
    const trim = () => {
      rows = Array.from({ length: height }, (_, y) => row(y));
      top = rows.indexOf(true);
      bottom = rows.lastIndexOf(true) + 1;
      for (const step of [1, -1])
        for (;;) {
          const from = step > 0 ? top : bottom - 1;
          let y = from,
            high = 0,
            gap = 0;
          for (; rows[y]; y += step) high++;
          for (; rows[y] === false; y += step) gap++;
          if (
            rows[y] === undefined ||
            !(journal(from, high, gap, step) || foreign(from, high, gap, step))
          )
            break;
          if (step > 0) top = y;
          else bottom = y + 1;
        }
    };
    trim();
    if (top < 0) return null;
    // The frame of a table in the other column can reach into this box.
    const without = (x, step, close) => {
      let y = x,
        ink = 0,
        gap = 0;
      for (; close && ink <= letter && column(y); y += step) ink++;
      if (!ink || ink > letter) return x;
      for (; gap < letter * 0.3 && !column(y); y += step) gap++;
      return gap < letter * 0.3 ? x : y;
    };
    const inner = [
      without(left, 1, left < letter * 2),
      without(right - 1, -1, width - right < letter * 2) + 1,
    ];
    // What the edge of the box would cut off, up to the next empty space.
    const on = (x, step, end) => {
      let last = x;
      for (let miss = 0; x !== end && miss <= letter * 0.8; x += step)
        if (column(x)) {
          last = x;
          miss = 0;
        } else miss++;
      return last;
    };
    const outer = [
      inner[0] > left ? inner[0] : on(left, -1, -1),
      inner[1] < right ? inner[1] : on(right - 1, 1, width) + 1,
    ];
    if (outer[0] !== left || outer[1] !== right) {
      [left, right] = outer;
      trim();
    }
    while (!column(left)) left++;
    while (!column(right - 1)) right--;
    return { left, top, right, bottom };
  }
  const toBlob = (canvas) =>
    new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject()), "image/png"),
    );
  async function picture(reader, i, f, width) {
    const { canvas, scale, left, right } = await cut(reader, i, f, width),
      { size, box, k, head = 0 } = figureOf(i, f),
      letter = (right - left) / size[0],
      space = canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height),
      above = ((head - box[1]) / (box[3] - box[1])) * canvas.height,
      ink = inked(space, left, right, letter, k === "formula", above);
    if (!ink) return { none: true };
    const edge = Math.round(2 * scale),
      x = Math.max(0, ink.left - edge),
      y = Math.max(0, ink.top - edge),
      w = Math.min(canvas.width, ink.right + edge) - x,
      h = Math.min(canvas.height, ink.bottom + edge) - y,
      out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    out.getContext("2d").drawImage(canvas, x, y, w, h, 0, 0, w, h);
    const blob = await toBlob(out);
    // Browsers keep only little space for canvases.
    canvas.width = canvas.height = out.width = out.height = 0;
    return {
      url: URL.createObjectURL(blob),
      size: [w / letter, h / letter],
      box,
    };
  }

  // One after the other, and what the reader sees first.
  async function drawNext(root) {
    if (drawing) return;
    drawing = true;
    const mine = paper;
    try {
      await PaperFile.use(mine, async (reader) => {
        while (paper === mine && near.size) {
          const middle = root.getBoundingClientRect(),
            away = (el) => {
              const r = el.getBoundingClientRect();
              return Math.max(middle.top - r.bottom, r.top - middle.bottom, 0);
            },
            el = [...near].sort((a, b) => away(a) - away(b))[0];
          near.delete(el);
          if (!el.isConnected || el.firstElementChild) continue;
          const [i, f] = el.dataset.figure.split("-").map(Number),
            pixels = Math.min(3, Math.max(2, devicePixelRatio || 1));
          let made;
          try {
            made = await picture(reader, i, f, el.clientWidth * pixels);
          } catch {
            made = { none: true };
          }
          if (paper !== mine) {
            if (made.url) URL.revokeObjectURL(made.url);
            return;
          }
          pictures.set(nameOf(i, f), made);
          observer?.unobserve(el);
          if (el.isConnected) settle(el, made, root);
        }
      });
    } catch {
      // Without the PDF there are only the words, until the article is drawn
      // again.
      if (paper === mine) {
        forget();
        for (const el of root.querySelectorAll(".figure-picture:empty"))
          settle(el, { none: true }, root);
      }
    } finally {
      drawing = false;
    }
    if (near.size) drawNext(root);
  }
  // What the reader looks at stays where it is, when a picture above it turns
  // out to be smaller than its place.
  function settle(el, made, root) {
    const host = el.closest("figure, .paper-formula") || el,
      edge = root.getBoundingClientRect().top + 8,
      before = host.getBoundingClientRect();
    if (made.none) {
      const words = host.querySelector("details");
      if (words) words.open = true;
      host.classList.add("no-picture");
      el.remove();
    } else {
      el.style.cssText = sized(made.size);
      const img = new Image();
      img.alt = "";
      img.src = made.url;
      el.append(img);
    }
    if (before.top < edge)
      keepReading(host.getBoundingClientRect().height - before.height);
  }

  // A large picture of its own, to look at the details.
  function enlarge(i, f) {
    const small = pictures.get(nameOf(i, f)),
      host = document.querySelector('[data-figure="' + nameOf(i, f) + '"]'),
      caption = host?.closest("figure")?.querySelector("figcaption .body-copy"),
      mine = paper;
    if (!figureOf(i, f)) return;
    modal(
      T("第 {0} 頁", i + 1),
      '<div class="figure-large">' +
        (small?.url ? '<img alt="" src="' + small.url + '">' : "") +
        "</div>" +
        (caption
          ? '<p class="figure-words">' + E(shownText(caption)) + "</p>"
          : "") +
        '<div class="row spread">' +
        B("file-text", T("在 PDF 中查看"), "Figures.showPage(" + i + ")") +
        B("x", T("關閉"), "d.close()", "green") +
        "</div>",
    );
    d.className = "figure-view";
    const frame = d.querySelector(".figure-large");
    frame.onclick = () => frame.classList.toggle("closer");
    // Sharp enough for a closer look, also on the small screen of a phone.
    const width = Math.min(4200, Math.max(1800, frame.clientWidth * 3));
    PaperFile.use(mine, (reader) => picture(reader, i, f, width)).then(
      (made) => {
        if (!made.url) return;
        const img = new Image();
        img.alt = "";
        img.onload = () => URL.revokeObjectURL(made.url);
        img.src = made.url;
        if (paper === mine && frame.isConnected) frame.replaceChildren(img);
        else URL.revokeObjectURL(made.url);
      },
      () => {},
    );
  }
  // The words as they are seen, without the spaces that are hidden.
  function shownText(node) {
    const copy = node.cloneNode(true);
    for (const el of copy.querySelectorAll(".gone")) el.remove();
    for (const el of copy.querySelectorAll(".hyphen")) el.textContent = "-";
    return copy.textContent;
  }
  function showPage(i) {
    d.close();
    page = i;
    showPDF();
  }
  return { open, place, wanted, watch, enlarge, showPage, shownText };
})();
