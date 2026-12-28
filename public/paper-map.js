// Places papers by when they appeared and how often they were cited. A map only
// needs numbers here, no page, so its positions can be tested.
const PaperMap = (() => {
  const edge = { left: 46, right: 24, top: 20, bottom: 32 };
  const radius = (p) => (p.start ? 9 : 6);
  // Citations differ by thousands, so every line on the map is ten times more.
  const level = (cites) => Math.log10(cites + 1);
  const wide =
    /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/;
  const length = (text) =>
    [...text].reduce((sum, c) => sum + (wide.test(c) ? 12 : 6.7), 0);

  function years(from, to, most) {
    const step =
        [1, 2, 5, 10, 20, 25, 50].find((n) => (to - from) / n <= most) || 100,
      list = [];
    for (let y = Math.ceil(from / step) * step; y <= to; y += step)
      list.push(y);
    return list;
  }
  // Papers of the same month with the same citations would hide each other. They
  // move apart, but only as far as their number needs.
  function spread(dots, area, gap = 14) {
    const apart = (p, q) =>
      Math.hypot(p.home[0] - q.home[0], p.home[1] - q.home[1]);
    for (const dot of dots) {
      const crowd = dots.filter((other) => apart(dot, other) < 12).length;
      dot.most = Math.min(44, 8 * Math.sqrt(crowd) + 4);
    }
    for (let turn = 0; turn < 60; turn++) {
      let moved = false;
      for (let a = 0; a < dots.length; a++)
        for (let b = a + 1; b < dots.length; b++) {
          const p = dots[a],
            q = dots[b],
            need = gap + (p.r + q.r - 12);
          let dx = q.x - p.x,
            dy = q.y - p.y,
            far = Math.hypot(dx, dy);
          if (far >= need) continue;
          if (far < 0.01) {
            // The golden angle never sends two of them the same way.
            dx = Math.cos(b * 2.4);
            dy = Math.sin(b * 2.4);
            far = 1;
          }
          const push = (need - Math.min(far, need)) / 2 + 0.05;
          p.x -= (dx / far) * push;
          p.y -= (dy / far) * push;
          q.x += (dx / far) * push;
          q.y += (dy / far) * push;
          moved = true;
        }
      for (const dot of dots) {
        const dx = dot.x - dot.home[0],
          dy = dot.y - dot.home[1],
          far = Math.hypot(dx, dy);
        if (far > dot.most) {
          dot.x = dot.home[0] + (dx / far) * dot.most;
          dot.y = dot.home[1] + (dy / far) * dot.most;
        }
        dot.x = Math.min(area.right, Math.max(area.left, dot.x));
        dot.y = Math.min(area.bottom, Math.max(area.top, dot.y));
      }
      if (!moved) break;
    }
  }
  // Names go where they cover neither a dot nor another name. The papers come
  // in order of importance, so the most relevant ones get a name first.
  function name(papers, dots, area) {
    const taken = [],
      free = (box) =>
        box[0] >= 2 &&
        box[2] <= area.right + edge.right - 2 &&
        box[1] >= 2 &&
        box[3] <= area.bottom + 8 &&
        !taken.some(
          (t) =>
            box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1],
        ) &&
        !dots.some(
          (o) =>
            box[0] < o.x + o.r + 1 &&
            box[2] > o.x - o.r - 1 &&
            box[1] < o.y + o.r + 1 &&
            box[3] > o.y - o.r - 1,
        );
    return dots.flatMap(({ x, y, r }, n) => {
      const text = papers[n].label,
        size = length(text || "");
      if (!text) return [];
      const off = r + 5,
        spots = [
          [x + off, y - 7, "start"],
          [x - off - size, y - 7, "start"],
          [x - size / 2, y - off - 14, "start"],
          [x - size / 2, y + off, "start"],
        ];
      for (const [left, top] of spots) {
        const box = [left, top, left + size, top + 14];
        if (!free(box)) continue;
        taken.push([box[0] - 4, box[1], box[2] + 4, box[3]]);
        return [{ n, x: left, y: top + 11, text }];
      }
      return [];
    });
  }
  // Each paper is { id, when, cites, refs, label, start, mine }.
  function layout(papers, width, height) {
    const area = {
        left: edge.left + 12,
        right: width - edge.right,
        top: edge.top,
        bottom: height - edge.bottom - 10,
      },
      times = papers.map((p) => p.when);
    let from = Math.min(...times),
      to = Math.max(...times);
    const short = Math.max(0, 4 - (to - from)) / 2;
    from -= short;
    to += short;
    const heights = papers.map((p) => level(p.cites)),
      top = Math.max(1.05, ...heights) + 0.05,
      low = Math.max(0, Math.min(top - 1.1, ...heights) - 0.05),
      x = (when) =>
        area.left + ((when - from) / (to - from)) * (area.right - area.left),
      y = (cites) =>
        area.bottom -
        ((level(cites) - low) / (top - low)) * (area.bottom - area.top);
    const dots = papers.map((p) => {
      const home = [x(p.when), y(p.cites)];
      return { x: home[0], y: home[1], r: radius(p), home };
    });
    spread(dots, area);
    const spot = new Map(papers.map((p, n) => [p.id, n]));
    return {
      width,
      height,
      dots,
      links: papers.flatMap((p, a) =>
        [...new Set(p.refs)]
          .filter((id) => id && id !== p.id && spot.has(id))
          .map((id) => [a, spot.get(id)]),
      ),
      years: years(from, to, Math.floor((area.right - area.left) / 64)).map(
        (year) => ({ x: x(year), text: String(year) }),
      ),
      levels: [0, 10, 100, 1000, 10000, 100000, 1000000]
        .filter((n) => level(n) >= low && level(n) <= top)
        .map((n) => ({
          y: y(n),
          text:
            n < 10000
              ? n.toLocaleString("en-US")
              : english
                ? n / 1000 + "k"
                : n / 10000 + " 萬",
        })),
      labels: name(papers, dots, area),
    };
  }
  // The paper under the pointer, or the nearest one that a finger can mean.
  function nearest(map, x, y, reach = 26) {
    let best = -1,
      far = reach;
    map.dots.forEach((dot, n) => {
      const away = Math.hypot(dot.x - x, dot.y - y) - dot.r;
      if (away < far) {
        far = away;
        best = n;
      }
    });
    return best;
  }
  const fixed = (n) => n.toFixed(1);
  function draw(map, papers) {
    const { width, height } = map,
      line = (x1, y1, x2, y2, more = "") =>
        "<line x1=" +
        [x1, y1, x2, y2]
          .map((v, i) => ["", "y1=", "x2=", "y2="][i] + '"' + fixed(v) + '"')
          .join(" ") +
        more +
        "/>",
      text = (x, y, words, more) =>
        '<text x="' +
        fixed(x) +
        '" y="' +
        fixed(y) +
        '" ' +
        more +
        ">" +
        E(words) +
        "</text>";
    return (
      '<svg viewBox="0 0 ' +
      width +
      " " +
      height +
      '" width="' +
      width +
      '" height="' +
      height +
      '" aria-hidden="true"><g class="map-grid">' +
      map.levels
        .map(
          (l) =>
            line(edge.left, l.y, width - 6, l.y) +
            text(edge.left - 8, l.y + 4, l.text, 'text-anchor="end"'),
        )
        .join("") +
      map.years
        .map((t) => text(t.x, height - 10, t.text, 'text-anchor="middle"'))
        .join("") +
      '</g><g class="map-links">' +
      map.links
        .map(([a, b]) => {
          const p = map.dots[a],
            q = map.dots[b];
          return line(
            p.x,
            p.y,
            q.x,
            q.y,
            ' data-a="' +
              a +
              '" data-b="' +
              b +
              '"' +
              (papers[a].start || papers[b].start ? ' class="first"' : ""),
          );
        })
        .join("") +
      '</g><g class="map-dots">' +
      map.dots
        .map(
          ({ x, y, r }, n) =>
            '<circle cx="' +
            fixed(x) +
            '" cy="' +
            fixed(y) +
            '" r="' +
            r +
            '" data-dot="' +
            n +
            '" class="' +
            (papers[n].start ? "start" : papers[n].mine ? "mine" : "") +
            '"/>',
        )
        .join("") +
      '</g><g class="map-names">' +
      map.labels
        .map((l) => text(l.x, l.y, l.text, 'data-name="' + l.n + '"'))
        .join("") +
      "</g></svg>"
    );
  }
  return { layout, nearest, draw, length };
})();
