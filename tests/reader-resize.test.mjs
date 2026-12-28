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
