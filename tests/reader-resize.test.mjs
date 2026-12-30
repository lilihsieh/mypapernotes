import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import "./language.mjs";

const script = readFileSync("public/reader-resize.js", "utf8");

function fixture(saved, raw = false) {
  const events = {};
  const state = { available: 1080, saves: [], captures: 0, restores: 0 };
  const handle = {
    offsetWidth: 12,
    setAttribute(name, value) {
      this[name] = String(value);
    },
    setPointerCapture(id) {
      state.pointer = id;
    },
    addEventListener(type, fn) {
      events[type] = fn;
    },
  };
  const panel = {
    minWidth: "310px",
    style: {
      setProperty(name, value) {
        assert.equal(name, "--panel-width");
        state.preferred = parseFloat(value) || 0;
      },
    },
    get offsetWidth() {
      return Math.min(state.available - 430, state.preferred || 350);
    },
  };
  const paper = {
    minWidth: "430px",
    get offsetWidth() {
      return state.available - panel.offsetWidth;
    },
  };
  const reader = {
    classList: {
      add() {
        state.dragging = true;
      },
      remove() {
        state.dragging = false;
      },
    },
  };
  const area = {
    scrollTop: 220,
    scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  };
  const art = {
    querySelector: () => ({
      getBoundingClientRect: () => ({
        top: 20 - area.scrollTop,
        left: 0,
        width: paper.offsetWidth,
        height: 2 * paper.offsetWidth,
      }),
    }),
  };
  const elements = {
    "#reader": reader,
    "#reader > section": paper,
    "#right": panel,
    "#readerResize": handle,
  };
  runInNewContext(script, {
    T,
    $: (name) => elements[name],
    raw,
    art,
    area,
    getComputedStyle: (el) => el,
    readPreference: () => saved,
    savePreference: (key, value) => state.saves.push([key, value]),
    visiblePosition: () => ++state.captures,
    restorePosition: (anchor) => {
      assert.equal(anchor, state.captures);
      state.restores++;
    },
    requestAnimationFrame(fn) {
      state.frame = fn;
      return 1;
    },
    cancelAnimationFrame() {
      state.frame = null;
    },
    ResizeObserver: class {
      constructor(callback) {
        state.layout = callback;
      }
      observe() {}
    },
  });
  const fire = (type, props) =>
    events[type]({
      type,
      button: 0,
      pointerId: 3,
      preventDefault() {},
      ...props,
    });
  return { fire, handle, panel, area, state };
}

test("Dragging the split captures one reading anchor and commits on release", () => {
  const { fire, panel, state } = fixture();
  fire("pointerdown", { clientX: 600 });
  assert.equal(state.pointer, 3);
  assert.equal(state.dragging, true);
  fire("pointermove", { clientX: 200, pointerId: 4 });
  assert.equal(state.frame, undefined);
  fire("pointermove", { clientX: 500 });
  state.frame();
  assert.equal(panel.offsetWidth, 450);
  assert.equal(state.restores, 1);
  assert.equal(state.saves.length, 0);
  fire("pointermove", { clientX: 450 });
  fire("pointerup", { clientX: 420 });
  assert.equal(state.dragging, false);
  assert.equal(state.captures, 1);
  assert.equal(state.frame, null);
  assert.deepEqual(state.saves, [["margin.panelWidth", 530]]);
});

test("Cancelling a drag restores the prior width and leaves storage untouched", () => {
  for (const type of ["pointercancel", "lostpointercapture"]) {
    const { fire, panel, state } = fixture("400");
    fire("pointerdown", { clientX: 600 });
    fire("pointermove", { clientX: 900 });
    state.frame();
    assert.equal(panel.offsetWidth, 310);
    fire(type);
    assert.equal(panel.offsetWidth, 400);
    assert.equal(state.dragging, false);
    assert.equal(state.saves.length, 0);
  }
});

test("Keyboard bounds follow the outline and window without losing the preferred width", () => {
  const { fire, handle, panel, state } = fixture("bad value");
  assert.equal(panel.offsetWidth, 350);
  fire("keydown", { key: "ArrowLeft" });
  assert.equal(panel.offsetWidth, 366);
  fire("keydown", { key: "ArrowRight", shiftKey: true });
  assert.equal(panel.offsetWidth, 310);
  fire("keydown", { key: "End" });
  assert.equal(panel.offsetWidth, 650);
  state.available = 860;
  state.layout();
  assert.equal(handle["aria-valuemin"], "310");
  assert.equal(handle["aria-valuemax"], "430");
  assert.equal(handle["aria-valuenow"], "430");
  handle.offsetWidth = 0;
  fire("keydown", { key: "Home" });
  assert.equal(state.preferred, 650);
  handle.offsetWidth = 12;
  state.available = 1080;
  state.layout();
  assert.equal(handle["aria-valuenow"], "650");
  fire("dblclick");
  assert.equal(panel.offsetWidth, 350);
  assert.equal(state.saves.at(-1)[1], "");
});

test("PDF resizing keeps the same point of the canvas in view", () => {
  const { area, fire, state } = fixture("580", true);
  fire("keydown", { key: "End" });
  assert.equal(area.scrollTop, 20 + 200 * (430 / 500));
  assert.equal(state.captures, 0);
});

test("Opening a phone keyboard leaves the Notes panel open", () => {
  const app = readFileSync("public/app.js", "utf8");
  const hidden = new Set();
  const context = {
    innerWidth: 1280,
    Shelf: { isHome: () => false },
    window: {},
    document: { body: { classList: { add: (name) => hidden.add(name) } } },
    tools() {},
    stay() {},
  };
  runInNewContext(
    app.slice(
      app.indexOf("const narrow ="),
      app.indexOf("function toggle(s)"),
    ) + app.slice(app.indexOf("let readerWidth")),
    context,
  );
  context.innerWidth = 390;
  context.window.onresize();
  assert.ok(hidden.has("hideright"));
  hidden.delete("hideright");
  context.innerHeight = 370;
  context.window.onresize();
  assert.equal(hidden.has("hideright"), false);
});

// An article of 40 paragraphs. "letters" is how much room the type needs.
function article() {
  let count = 0;
  const app = readFileSync("public/app.js", "utf8"),
    between = (from, to) => {
      const a = app.indexOf(from),
        b = to ? app.indexOf(to, a) : app.length;
      assert.ok(a >= 0 && b > a, from);
      return app.slice(a, b);
    },
    fold = { at: -1, open: false, parentElement: { closest: () => null } },
    view = { home: false, letters: 1, pictures: 1, timers: new Map(), fold },
    top = 100,
    area = {
      scrollTop: 0,
      clientHeight: 600,
      scrollHeight: 1e6,
      getBoundingClientRect: () => ({ top }),
    },
    heights = Array.from({ length: 40 }, (_, k) => 60 + (k % 7) * 50),
    // Page 6 begins with two pictures.
    picture = (k) => k === 24 || k === 25,
    tall = (k) =>
      picture(k)
        ? 400 * view.pictures
        : (heights[k] * view.letters * 800) / context.innerWidth,
    nodes = heights.map((_, k) => ({
      isConnected: true,
      dataset: {
        text: picture(k) ? undefined : "1",
        p: String(k >> 2),
        pageStart: String(k >> 2),
        start: String(k * 10),
        end: k * 10 + 10,
      },
      closest: (q) =>
        k === fold.at && (q === "details" || !fold.open) ? fold : null,
      getBoundingClientRect() {
        let y = top - area.scrollTop;
        for (let n = 0; n < k; n++) y += tall(n);
        return { top: y, bottom: y + tall(k), height: tall(k) };
      },
    })),
    context = {
      innerWidth: 800,
      raw: false,
      byPage: false,
      page: 0,
      activeHeading: -1,
      pinnedHeading: null,
      area,
      art: {
        // Every page has four paragraphs.
        querySelectorAll: (q) => {
          if (q === "[data-page-start]")
            return nodes.filter((_, k) => !(k % 4));
          const p = q.match(/data-p="(\d+)"/)?.[1];
          return nodes.filter(
            (n) => p === undefined || (n.dataset.text && n.dataset.p === p),
          );
        },
      },
      pop: {},
      doc: { parts: Array(10) },
      $: () => null,
      Shelf: { isHome: () => view.home },
      readingProgress() {},
      trackHeading() {},
      update() {},
      tools() {},
      narrow: () => false,
      mobile: () => false,
      window: {},
      document: {
        body: { classList: { add() {} } },
      },
      ResizeObserver: class {
        constructor(fn) {
          this.observe = (el) => el === context.art && (view.drawn = fn);
        }
      },
      setTimeout: (fn) => (view.timers.set(++count, fn), count),
      clearTimeout: (n) => view.timers.delete(n),
    };
  runInNewContext(
    between("function openAround(", "function paragraphControls(") +
      between("function visiblePosition() {", "function readingProgress()") +
      between("area.onscroll = () => {", "function draw() {") +
      between("// The words at the top of the window."),
    context,
  );
  return Object.assign(view, {
    area,
    // Which paragraph is at the top, and how much of it is above the edge.
    seen() {
      const at = nodes.findIndex(
          (n) => n.getBoundingClientRect().bottom >= top + 26,
        ),
        r = nodes[at].getBoundingClientRect();
      return [at, Math.round(((top + 26 - r.top) / r.height) * 100)];
    },
    scroll(y) {
      area.scrollTop = y;
      area.onscroll();
    },
    settle() {
      for (const [n, fn] of view.timers) view.timers.delete(n) && fn();
    },
    rest: context.rest,
    page: () => context.page,
    top: (k) => nodes[k].getBoundingClientRect().top,
    width(px) {
      context.innerWidth = px;
      context.window.onresize();
    },
  });
}

test("The same words stay at the top when the letters arrive or the window gets another width", () => {
  const paper = article();
  paper.area.scrollTop = 3210;
  paper.rest();
  const place = paper.seen();
  assert.ok(place[0] > 10 && place[1] > 0);
  // The fonts of the article come after it was drawn, one after the other.
  for (const letters of [1.09, 1.13]) {
    paper.letters = letters;
    paper.drawn();
    assert.deepEqual(paper.seen(), place);
  }
  // The browser reports the correction as if somebody had scrolled.
  paper.area.onscroll();
  assert.equal(paper.timers.size, 0);
  for (const px of [420, 1300, 800]) {
    paper.width(px);
    assert.deepEqual(paper.seen(), place);
  }
});

test("A paper that opens on a page is not taken for the page before it", () => {
  const paper = article();
  // Page 6 begins 20 pixels below the edge, as after jump(6).
  let y = 0;
  while (paper.page() < 6) paper.scroll((y += 10));
  paper.scroll(y + 40);
  paper.settle();
  // The scroll event of the jump comes when the letters are there already, and
  // before the browser tells that the article has another height.
  paper.letters = 1.15;
  paper.area.onscroll();
  assert.equal(paper.page(), 6);
  // Then the picture on top of the page is drawn, and it is not as tall.
  const { scrollTop } = paper.area;
  paper.pictures = 0.7;
  paper.drawn();
  paper.area.onscroll();
  assert.equal(paper.page(), 6);
  assert.equal(paper.area.scrollTop, scrollTop);
  // In the middle of a picture, the words below it stay.
  paper.scroll(scrollTop + 450);
  paper.settle();
  const words = paper.top(26);
  paper.pictures = 1;
  paper.drawn();
  assert.equal(Math.round(paper.top(26)), Math.round(words));
});

test("A fold that is closed is not what somebody reads, and it does not open by itself", () => {
  const paper = article();
  // Newer browsers know a place for the words in it, although nobody sees them.
  paper.fold.at = 20;
  let y = 0;
  while (paper.seen()[0] < 20) paper.scroll((y += 10));
  paper.scroll(y + 20);
  paper.settle();
  assert.equal(paper.seen()[0], 20);
  const below = Math.round(paper.top(21));
  paper.letters = 1.2;
  paper.drawn();
  assert.equal(paper.fold.open, false);
  assert.equal(Math.round(paper.top(21)), below);
  // Once it is open, its words keep their place like any others.
  paper.fold.open = true;
  paper.scroll(paper.area.scrollTop - 60);
  paper.settle();
  const place = paper.seen();
  assert.equal(place[0], 20);
  paper.letters = 1;
  paper.drawn();
  assert.deepEqual(paper.seen(), place);
});

test("Nothing moves while somebody scrolls, at the beginning and on the home page", () => {
  const paper = article();
  paper.rest();
  paper.letters = 1.2;
  paper.drawn();
  assert.equal(paper.area.scrollTop, 0);
  paper.scroll(900);
  paper.scroll(1500);
  paper.letters = 1.3;
  paper.drawn();
  assert.equal(paper.area.scrollTop, 1500);
  paper.settle();
  const place = paper.seen();
  paper.letters = 1;
  paper.drawn();
  assert.notEqual(paper.area.scrollTop, 1500);
  assert.deepEqual(paper.seen(), place);
  paper.scroll(2600);
  paper.letters = 1.1;
  paper.drawn();
  assert.equal(paper.area.scrollTop, 2600);
  paper.settle();
  paper.home = true;
  const { scrollTop } = paper.area;
  paper.letters = 1.4;
  paper.drawn();
  paper.width(500);
  assert.equal(paper.area.scrollTop, scrollTop);
});
