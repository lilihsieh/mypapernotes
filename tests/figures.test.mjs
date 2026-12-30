import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("public/figures.js", "utf8"),
  rest = () => new Promise((done) => setTimeout(done, 5));

// A page of 600 by 800 points. Only one rectangle on it is not white.
const ink = { left: 150, top: 200, right: 270, bottom: 260 };
function browser({ file = {}, drawn = [ink], frame } = {}) {
  const calls = { asked: 0, views: [], moved: 0, revoked: [], blobs: 0 };
  let see;
  class Observer {
    constructor(callback) {
      see = (el) => callback([{ target: el, isIntersecting: true }]);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const canvas = () => {
    const own = {
      width: 0,
      height: 0,
      view: null,
      getContext: () => ({
        own,
        drawImage: () => {},
        getImageData: (x, y, width, height) => {
          const data = new Uint8ClampedArray(width * height * 4).fill(255),
            { scale, offsetX, offsetY } = own.view;
          for (const { left, top, right, bottom } of drawn)
            for (let v = 0; v < height; v++)
              for (let u = 0; u < width; u++) {
                const px = (u - offsetX) / scale,
                  py = (v - offsetY) / scale;
                if (px >= left && px < right && py >= top && py < bottom)
                  data[(v * width + u) * 4] = 0;
              }
          return { data, width, height };
        },
      }),
      toBlob: (done) => done({ n: ++calls.blobs }),
    };
    return own;
  };
  const page = {
    rotate: 0,
    getViewport: ({ scale, rotation, offsetX = 0, offsetY = 0 }) => ({
      width: 600 * scale,
      height: 800 * scale,
      scale,
      rotation,
      offsetX,
      offsetY,
    }),
    render: ({ canvasContext, viewport }) => {
      canvasContext.own.view = viewport;
      calls.views.push(viewport);
      return { promise: Promise.resolve() };
    },
  };
  // One place in the article, inside of its figure.
  const words = { open: false },
    host = {
      classes: new Set(),
      height: 300,
      querySelector: () => words,
      getBoundingClientRect: () => ({ top: -500, height: host.height }),
    };
  host.classList = { add: (name) => host.classes.add(name) };
  const el = {
      dataset: { figure: "0-0" },
      isConnected: true,
      clientWidth: 240,
      firstElementChild: null,
      style: {},
      closest: () => host,
      getBoundingClientRect: () => ({ top: 10, bottom: 200 }),
      append: (img) => {
        el.firstElementChild = img;
        host.height = 180;
      },
      remove: () => {
        el.isConnected = false;
      },
    },
    article = {
      querySelectorAll: () =>
        el.isConnected && !el.firstElementChild ? [el] : [],
      getBoundingClientRect: () => ({ top: 0, bottom: 700 }),
    };
  const Figures = Function(
    "T",
    "E",
    "document",
    "IntersectionObserver",
    "PaperFile",
    "URL",
    "Image",
    "devicePixelRatio",
    "keepReading",
    source + "\nreturn Figures;",
  )(
    (text, ...more) => text.replace(/\{(\d)\}/g, (_, n) => more[n]),
    String,
    { createElement: canvas },
    Observer,
    {
      use: async (paper, work) => {
        calls.asked++;
        if (!paper.file.pages) throw Error("The PDF cannot be read");
        return work({ getPage: async () => page });
      },
    },
    {
      createObjectURL: (blob) => "blob:" + blob.n,
      revokeObjectURL: (url) => calls.revoked.push(url),
    },
    class {},
    2,
    (more) => (calls.moved += more),
  );
  const paper = {
    file,
    layouts: [
      {
        figures: [
          // From 100 to 400 and from 160 to 320 points, 30 by 16 letters large.
          frame || {
            k: "figure",
            box: [1 / 6, 0.2, 2 / 3, 0.4],
            size: [30, 16],
          },
          { k: "figure" },
        ],
      },
    ],
  };
  Figures.open(paper);
  return {
    Figures,
    paper,
    calls,
    el,
    host,
    words,
    article,
    see: () => see(el),
  };
}

test("A figure has its place before it is drawn, and none without a PDF or a frame", () => {
  const { Figures, paper } = browser();
  const html = Figures.place(0, 0, "Figure 1");
  assert.match(html, /data-figure="0-0"/);
  assert.match(html, /width:min\(100%,30\.00em\);aspect-ratio:30\/16/);
  assert.match(html, /aria-label="放大圖片：Figure 1"/);
  assert.equal(Figures.place(0, 1, ""), "");
  assert.equal(Figures.place(3, 0, ""), "");
  Figures.open({ ...paper, file: undefined });
  assert.equal(Figures.place(0, 0, ""), "");
});

test("A figure is cut out of its page, and only what is drawn takes room", async () => {
  const { Figures, calls, el, article, see } = browser({ file: { pages: 1 } });
  Figures.watch(article, article);
  see();
  await rest();
  // 240 pixels wide on a screen with two for each: the frame has 300 points.
  assert.equal(calls.views.length, 1);
  const [{ scale, offsetX, offsetY }] = calls.views;
  assert.ok(Math.abs(scale - 480 / 300) < 1e-9);
  assert.ok(Math.abs(offsetX + 100 * scale) < 1e-6);
  assert.ok(Math.abs(offsetY + 160 * scale) < 1e-6);
  assert.equal(el.firstElementChild.src, "blob:1");
  // 120 by 60 points and a narrow edge, where 10 points are one letter.
  const [, wide, high] = Figures.place(0, 0, "").match(
    /min\(100%,([\d.]+)em\);aspect-ratio:[\d.]+\/([\d.]+)/,
  );
  assert.ok(Math.abs(wide - 12.4) < 0.2, wide);
  assert.ok(Math.abs(high - 6.4) < 0.2, high);
  // It is above the text that is read now, which stays where it is.
  assert.equal(calls.moved, -120);
  // It is shown again at once, until another paper is opened.
  assert.match(Figures.place(0, 0, ""), /<img alt="" src="blob:1">/);
  Figures.open({ layouts: [] });
  assert.deepEqual(calls.revoked, ["blob:1"]);
});

test("The name of the journal above the text of every page is not a part of the figure", async () => {
  // A coloured field in the corner, down to 48 points, and the figure from 96.
  const field = { left: 350, top: 20, right: 390, bottom: 48 },
    figure = { left: 110, top: 96, right: 310, bottom: 296 },
    size = async (drawn, head) => {
      const { Figures, article, see } = browser({
        file: { pages: 1 },
        drawn,
        frame: {
          k: "figure",
          box: [1 / 6, 0.02, 2 / 3, 0.4],
          size: [30, 30],
          ...(head && { head: head / 800 }),
        },
      });
      Figures.watch(article, article);
      see();
      await rest();
      return Figures.place(0, 0, "")
        .match(/min\(100%,([\d.]+)em\);aspect-ratio:[\d.]+\/([\d.]+)/)
        .slice(1)
        .map((n) => Math.round(Number(n)));
    };
  assert.deepEqual(await size([field, figure], 90), [20, 20]);
  // The text begins higher up, or nobody knows where.
  assert.deepEqual(await size([field, figure], 40), [28, 28]);
  assert.deepEqual(await size([field, figure]), [28, 28]);
  // The figure itself begins above the text, or right below the field.
  assert.deepEqual(await size([{ ...figure, top: 60 }], 90), [20, 24]);
  assert.deepEqual(await size([field, { ...figure, top: 53 }], 90), [28, 28]);
});

test("Where nothing is drawn, the words of the figure are shown", async () => {
  const { Figures, el, host, words, article, see } = browser({
    file: { pages: 1 },
    drawn: [],
  });
  Figures.watch(article, article);
  see();
  await rest();
  assert.equal(el.isConnected, false);
  assert.ok(words.open && host.classes.has("no-picture"));
  assert.equal(Figures.place(0, 0, ""), "");
});

test("A PDF that cannot be read is not asked for again and again", async () => {
  const { Figures, calls, el, words, article, see } = browser();
  Figures.watch(article, article);
  see();
  await rest();
  await rest();
  assert.equal(calls.asked, 1);
  assert.ok(words.open && !el.isConnected);
});
