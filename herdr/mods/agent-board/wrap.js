// What holds a space's cards together in the bar: a tinted sheet, cut close around
// its blocks, cards and tickets as one shape, with a thin line along the edge.

import { Background, PathBuilder, div } from "gpui-kit";

export const AROUND = 4; // px it reaches past them; the bar makes room for it
const INNER = 8, LINE = 1.25; // the radius where the edge turns inward; elsewhere it follows the items'
const GAP = 16, NECK = 24, STEP = 10; // px: gaps smaller than this are filled, but not by a strip this narrow, and steps in a side evened out
const FADE = { duration: 260, easing: "ease-in-out" };

// Each item with some room around it. `items` are { row, x0, x1, y0, y1, r }, each row's
// from the left, with `low` for those that are less high than the row.
function pieces(items) {
  const all = items.map(p => ({ ...p, x0: p.x0 - AROUND, x1: p.x1 + AROUND, y0: p.y0 - AROUND, y1: p.y1 + AROUND, r: p.r + AROUND }));
  all.forEach((p, i) => {
    const last = all[i - 1];
    if (last?.row === p.row && last.x1 < p.x0) { if (p.low) p.x0 = last.x1; else last.x1 = p.x0; } // the lower one fills the gap
  });
  return all;
}

// Which cells of the grid through all their edges they cover, and the small gaps between them.
function cover(rects, xs, ys) {
  const cells = ys.slice(1).map((_, j) => xs.slice(1).map((_, i) =>
    rects.some(r => r.x0 <= xs[i] && r.x1 >= xs[i + 1] && r.y0 <= ys[j] && r.y1 >= ys[j + 1])));
  const gaps = cells.map(row => row.map(() => false));
  xs.slice(1).forEach((_, i) => {
    let from = null; // the last covered one above
    cells.forEach((row, j) => {
      if (!row[i]) return;
      if (from !== null && ys[j] - ys[from + 1] < GAP) for (let k = from + 1; k < j; k++) gaps[k][i] = true;
      from = j;
    });
  });
  gaps.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (!row[i]) continue;
      const from = i;
      while (row[i + 1]) i++;
      if (xs[i + 1] - xs[from] >= NECK || cells[j][from - 1] || cells[j][i + 1]) cells[j].fill(true, from, i + 1);
    }
  });
  return cells;
}

const corner = (loop, i) => [loop.at(i - 1), loop[i], loop[(i + 1) % loop.length]];
// Only where it turns.
const turns = loop => loop.filter((_, i) => {
  const [[px, py], [x, y], [nx, ny]] = corner(loop, i);
  return !(px === x && nx === x || py === y && ny === y);
});

// A side that steps in or out just a little goes straight, along the outer of the two.
function even(loop) {
  for (let tries = loop.length; tries--;) {
    const n = loop.length, i = loop.findIndex(([x, y], i) => {
      const before = loop.at(i - 1), to = loop[(i + 1) % n], after = loop[(i + 2) % n];
      return y === to[1] && Math.abs(x - to[0]) < STEP && Math.sign(y - before[1]) === Math.sign(after[1] - y);
    });
    if (i < 0 || n <= 4) break;
    const at = loop[i], to = loop[(i + 1) % n], down = at[1] > loop.at(i - 1)[1];
    const x = down ? Math.max(at[0], to[0]) : Math.min(at[0], to[0]);
    for (const k of [i - 1, i, i + 1, i + 2]) loop[(k + n) % n] = [x, loop[(k + n) % n][1]];
    loop = turns(loop);
  }
  return loop;
}

// The corners of each outline around the pieces together, clockwise. Holes are left filled.
function outlines(rects) {
  const cuts = (a, b) => [...new Set(rects.flatMap(r => [r[a], r[b]]))].sort((a, b) => a - b);
  const xs = cuts("x0", "x1"), ys = cuts("y0", "y1"), cells = cover(rects, xs, ys);
  const next = new Map(), edge = (a, b, c, d) => { const from = `${a},${b}`; next.set(from, [...(next.get(from) ?? []), [c, d]]); };
  cells.forEach((row, j) => row.forEach((covered, i) => {
    if (!covered) return;
    if (!cells[j - 1]?.[i]) edge(i, j, i + 1, j);
    if (!row[i + 1]) edge(i + 1, j, i + 1, j + 1);
    if (!cells[j + 1]?.[i]) edge(i + 1, j + 1, i, j + 1);
    if (!row[i - 1]) edge(i, j + 1, i, j);
  }));
  const loops = [];
  while (next.size) {
    const loop = [];
    for (let at = [...next.keys()][0]; next.has(at);) {
      const ways = next.get(at), to = ways.pop();
      if (!ways.length) next.delete(at);
      loop.push([xs[to[0]], ys[to[1]]]);
      at = to.join();
    }
    const area = loop.reduce((sum, [x, y], i) => sum + loop.at(i - 1)[0] * y - x * loop.at(i - 1)[1], 0);
    if (area > 0) loops.push(even(turns(loop)));
  }
  return loops;
}

// Follows a loop, round where it turns. An outward corner has the center of the item's own,
// so the two curves run side by side. Where a step is too short for that, the curve goes
// only as far as it can and turns straight into the next side.
function trace(path, loop, rects) {
  const n = loop.length, to = ([x, y], [dx, dy], by) => [x + dx * by, y + dy * by];
  const way = (a, b) => [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
  const out = loop.map((_, i) => { const [a, b, c] = corner(loop, i); return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0; });
  const round = loop.map(([x, y], i) => out[i] ? rects.find(r => (r.x0 === x || r.x1 === x) && (r.y0 === y || r.y1 === y))?.r ?? INNER + AROUND : INNER);
  const short = loop.map(() => false); // the side after a corner, when it is such a step
  loop.forEach((at, i) => {
    const j = (i + 1) % n, room = far(at, loop[j]), over = round[i] + round[j] - room;
    if (over <= 0) return;
    if (out[i] !== out[j] && at[0] === loop[j][0] && !short.at(i - 1) && !short[j]) { short[i] = true; return; }
    const part = room / (round[i] + round[j]);
    round[i] *= part;
    round[j] *= part;
  });
  const first = short.at(-1) ? 1 : 0;
  let started = false;
  const go = p => { path = started ? path.line_to(...p) : path.move_to(...p); started = true; };
  const arc = (r, sweep, p) => { path = path.arc_to(r, r, 0, false, sweep, ...p); };
  for (let k = first; k < n + first; k++) {
    const i = k % n, j = (i + 1) % n, [before, at, after] = corner(loop, i);
    if (!short[i]) {
      go(to(at, way(at, before), round[i]));
      arc(round[i], out[i], to(at, way(at, after), round[i]));
      continue;
    }
    // From the outward corner `a` to the inward one `b`: `along` is the way there, `side` that from `a` along its other side.
    const [a, b, other] = out[i] ? [at, loop[j], before] : [loop[j], at, loop[(i + 2) % n]];
    const R = out[i] ? round[i] : round[j], f = out[i] ? round[j] : round[i], high = far(a, b), along = way(a, b), side = way(a, other);
    const center = to(to(a, side, R), along, R), reach = Math.sqrt((R + f) ** 2 - (R - high + f) ** 2);
    const small = to(to(a, side, R - reach), along, high - f);
    const meet = center.map((c, k) => c + (small[k] - c) * R / (R + f)), start = to(a, side, R), end = to(small, along, f);
    if (out[i]) { go(start); arc(R, true, meet); arc(f, false, end); } else { go(end); arc(f, false, meet); arc(R, true, start); }
    k++;
  }
  return path.close();
}

// The bar split between the spaces, as { x, y, w, h, color }: each has its part of a row,
// halfway to the next space and the next row, and to the bar's edges and beyond.
export function panes(spaces, scrolled) {
  const FAR = 9999, rows = new Map();
  for (const { color, items } of spaces) for (const p of items) {
    const row = rows.get(p.row) ?? rows.set(p.row, { y0: p.y0, y1: p.y1, parts: [] }).get(p.row), last = row.parts.at(-1);
    row.y0 = Math.min(row.y0, p.y0);
    row.y1 = Math.max(row.y1, p.y1);
    if (last?.items === items) last.x1 = p.x1; else row.parts.push({ items, color, x0: p.x0, x1: p.x1 });
  }
  const all = [...rows].sort(([a], [b]) => a - b).map(([, row]) => row);
  return all.flatMap((row, r) => {
    const top = r ? (all[r - 1].y1 + row.y0) / 2 : -FAR, bottom = all[r + 1] ? (row.y1 + all[r + 1].y0) / 2 : FAR;
    return row.parts.map((part, i) => {
      const left = i ? (row.parts[i - 1].x1 + part.x0) / 2 : -FAR, right = row.parts[i + 1] ? (part.x1 + row.parts[i + 1].x0) / 2 : FAR;
      return { x: left, y: top + scrolled, w: right - left, h: bottom - top, color: part.color };
    });
  });
}

export class Wraps {
  shown = new Map(); // by space: its sheets, the last one current and any others fading out

  // Call from render. `spaces` are { id, color, here, items }, and `y` how far it is scrolled.
  draw(cx, spaces, y) {
    const now = new Map(spaces.map(s => [s.id, s]));
    for (const id of new Set([...this.shown.keys(), ...now.keys()])) {
      const sheets = this.shown.get(id) ?? [], space = now.get(id), key = space ? JSON.stringify(space.items) : "";
      if ((sheets.at(-1)?.key ?? "") === key) {
        if (space) Object.assign(sheets.at(-1), { color: space.color, here: space.here });
        continue;
      }
      const sheet = { ...space, key, n: (sheets.at(-1)?.n ?? 0) + 1, up: false };
      this.shown.set(id, [...sheets, sheet]);
      // Drawn once unseen first, so there is something to fade from.
      cx.timer.after(20, cx => { sheet.up = true; cx.notify(); });
      cx.timer.after(FADE.duration + 60, cx => {
        const left = this.shown.get(id) ?? [], rest = left.slice(Math.max(0, left.indexOf(sheet)));
        if (rest.length === 1 && !rest[0].key) this.shown.delete(id); else this.shown.set(id, rest);
        cx.notify();
      });
    }
    const paint = ({ rects, loops }, path, color) => globalThis.window.paint_path(loops.reduce((path, loop) => trace(path, loop, rects), path).build(), color).absolute().top(0).left(0).size_full();
    return div().absolute().left(0).top(y).size_full().children([...this.shown].flatMap(([id, sheets]) => sheets.filter(s => s.key).map(s => {
      const rects = pieces(s.items), shape = { rects, loops: outlines(rects) }, on = s.up && s === sheets.at(-1);
      return div().id(`wrap-${id}-${s.n}`).absolute().top(0).left(0).size_full().opacity(on ? 1 : 0).transition("opacity", FADE)
        .child(paint(shape, PathBuilder.fill(), "#0a060390"))
        .child(paint(shape, PathBuilder.fill(), Background.linear_gradient(180, s.color + "38", s.color + "16")))
        .child(paint(shape, PathBuilder.stroke(LINE), s.color + (s.here ? "a0" : "70")));
    })));
  }
}
