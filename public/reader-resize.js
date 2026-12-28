(() => {
  const reader = $("#reader"),
    paper = $("#reader > section"),
    panel = $("#right"),
    handle = $("#readerResize"),
    key = "margin.panelWidth";
  let preferred = Number(readPreference(key));
  if (!Number.isFinite(preferred) || preferred <= 0) preferred = 0;
  function apply(width) {
    panel.style.setProperty("--panel-width", width ? width + "px" : "");
  }
  apply(preferred);

  // CSS handles the outline, overlay and window resizing without overwriting
  // the user's preferred width when there is temporarily less room.
  function bounds() {
    const width = panel.offsetWidth;
    const min = parseFloat(getComputedStyle(panel).minWidth);
    const max =
      width + paper.offsetWidth - parseFloat(getComputedStyle(paper).minWidth);
    return { width, min, max };
  }
  const observer = new ResizeObserver(() => {
    if (!handle.offsetWidth) return;
    const { width, min, max } = bounds();
    handle.setAttribute("aria-valuemin", min);
    handle.setAttribute("aria-valuemax", max);
    handle.setAttribute("aria-valuenow", width);
    handle.setAttribute("aria-valuetext", T("側欄寬度 {0} 像素", width));
  });
  observer.observe(paper);
  observer.observe(panel);

  // Capture once per gesture. ReadingFlow can span hundreds of paragraphs.
  function readingAnchor() {
    if (!raw) {
      const where = visiblePosition();
      return () => restorePosition(where);
    }
    const canvas = art.querySelector("canvas");
    const before = canvas?.getBoundingClientRect();
    if (!before?.width || !before.height) return () => {};
    const view = area.getBoundingClientRect();
    const x = (view.left - before.left) / before.width;
    const y = (view.top - before.top) / before.height;
    return () => {
      const after = canvas.getBoundingClientRect();
      if (x > 0) area.scrollLeft += after.left - view.left + x * after.width;
      if (y > 0) area.scrollTop += after.top - view.top + y * after.height;
    };
  }
  function saveWidth(width) {
    preferred = width;
    savePreference(key, width || "");
  }
  function clamp(value, { min, max }) {
    return Math.max(min, Math.min(max, Math.round(value)));
  }

  let drag = null;
  handle.addEventListener("pointerdown", (event) => {
    if (drag || event.button !== 0 || !handle.offsetWidth) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId,
      start: event.clientX,
      limits: bounds(),
      restore: readingAnchor(),
    };
    reader.classList.add("resizing");
  });
  function move() {
    drag.frame = null;
    apply(drag.width);
    drag.restore();
  }
  function draggedWidth(event) {
    const { limits, start } = drag;
    return clamp(limits.width + start - event.clientX, limits);
  }
  handle.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.id) return;
    drag.width = draggedWidth(event);
    drag.frame ??= requestAnimationFrame(move);
  });
  function finish(event) {
    if (event.pointerId !== drag?.id) return;
    if (drag.frame != null) cancelAnimationFrame(drag.frame);
    if (event.type === "pointerup" && handle.offsetWidth) {
      if (drag.width != null || drag.start !== event.clientX) {
        drag.width = draggedWidth(event);
        move();
        saveWidth(drag.width);
      }
    } else {
      apply(preferred);
      drag.restore();
    }
    reader.classList.remove("resizing");
    drag = null;
  }
  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
  handle.addEventListener("lostpointercapture", finish);

  function resize(event) {
    if (drag || !handle.offsetWidth) return;
    const limits = bounds();
    const step = event.shiftKey ? 64 : 16;
    let width;
    switch (event.key || event.type) {
      case "ArrowLeft":
        width = clamp(limits.width + step, limits);
        break;
      case "ArrowRight":
        width = clamp(limits.width - step, limits);
        break;
      case "Home":
        width = limits.min;
        break;
      case "End":
        width = limits.max;
        break;
      case "Enter":
      case "dblclick":
        width = 0;
        break;
      default:
        return;
    }
    event.preventDefault();
    const restore = readingAnchor();
    apply(width);
    restore();
    saveWidth(width);
  }
  handle.addEventListener("keydown", resize);
  handle.addEventListener("dblclick", resize);
})();
