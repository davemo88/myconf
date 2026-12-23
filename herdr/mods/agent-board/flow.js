// The bar's background: bands of color, seen through dark clouds that drift past each
// other, so the pattern keeps changing. The clouds thin out at their bottom, which
// makes the bar's glowing lower edge. One of the clouds and the strands are drawn in
// blocks of 4 px with few shades, like an old game on a tube: see `glass`. Herdr moves it all itself; the script only runs
// when the colors change, and then the new ones fade in over the old.

import { Background, PathBuilder, div, image } from "gpui-kit";
import { mix } from "./hint.js";

const WIDTH = 3600, HEIGHT = 360; // the clouds' size; they hang from the bar's bottom
const BAND = 620, BANDS = 8;
const FADE = 4000;
// Going to another agent, or clicking the bar, pushes the clouds along and lets more
// light through for a moment; holding the bar keeps both going.
const PUSH = { distance: 150, duration: 2600 };
const HOLD = { speed: 0.13 }; // px a ms
const RANGE = 3000; // how far pushes can take the clouds, each picture being laid twice
const PULSE = { opacity: 0.92, rise: 220, fall: 1700 };

// Periods are ms, there and back, and don't line up, so it hardly ever repeats.
const CLOUDS = [
  { name: "cloud-a", from: 0, to: -900, period: 610000 },
  { name: "cloud-b", from: -900, to: 0, period: 470000 },
];
const COLORS = { from: 0, to: -BAND * 2, period: 530000 };
const STRANDS = { across: 389000, down: 213000, breathe: 77000 };

// The tube: a beam that scans down it now and then, with a fading trail, and its dark edges.
export const SCAN_MS = 15000;
const SCAN = { duration: 7000, easing: "linear" };
const BEAM = { color: "#ffd9a0", trail: 150, line: 2, bloom: 30 };
const EDGE = { color: "#0a0603", wide: 260, tall: 36, alpha: "90" };

// The light under the card you are on: a bright rim, and a glow in rings [reach, alpha].
const GLIDE = { duration: 420, easing: "ease-in-out" };
// The same light flares up under those that need you, and fades.
const CALL = { rise: 180, stay: 350, fall: 1900 };
const RIM = [1.5, "c8"], GLOW = [[13, "0b"], [10, "10"], [7.5, "16"], [5, "1e"], [3, "2c"]];
const BRIGHT = 195; // of 255: its strongest channel
const AHEAD = 25000; // ms: it takes the colors the bands will have by then

const gradient = (from, to, angle = 90) => globalThis.window.paint_path(
  PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build(),
  Background.linear_gradient(angle, from, to)).absolute().top(0).left(0).size_full();

const bands = (id, colors) => div().id(`flow-bands-${id}`).absolute().top(0).h_full().w(BAND * BANDS).loop("left", COLORS)
  .children(Array.from({ length: BANDS }, (_, i) => {
    const from = colors[i % colors.length], to = colors[(i + 1) % colors.length];
    // One pixel over the next, so that no seam shows.
    return div().absolute().top(0).left(i * BAND).w(BAND + 1).h_full().bg(to).child(gradient(from, to));
  }));

// One scan, a new element each time, so that it starts from the top again.
const beam = ({ id, moving }) => {
  const { color, trail, line, bloom } = BEAM, part = (top, h) => div().absolute().left(0).w_full().top(top).h(h);
  return div().id(`flow-scan-${id}`).absolute().left(0).w_full().h(trail + line + bloom)
    .top(moving ? HEIGHT : -trail - line - bloom).transition("top", SCAN)
    .child(part(0, trail).child(gradient(color + "00", color + "16", 180)))
    .child(part(trail, line).bg(color + "2c"))
    .child(part(trail + line, bloom).child(gradient(color + "16", color + "00", 180)));
};

// What the picture is seen through: the lines and colored dots of the screen, hung from
// the bottom like the clouds, so that each line falls on a row of blocks.
const glass = scan => {
  const dark = EDGE.color + EDGE.alpha, clear = EDGE.color + "00";
  return div().absolute().top(0).left(0).size_full().overflow_hidden()
    .child(beam(scan))
    .children([0, WIDTH / 2].map(left => image("mods/agent-board/flow/screen.webp").absolute().bottom(0).left(left).w(WIDTH / 2).h(HEIGHT)))
    .child(div().absolute().top(0).left(0).h_full().w(EDGE.wide).child(gradient(dark, clear)))
    .child(div().absolute().top(0).right(0).h_full().w(EDGE.wide).child(gradient(clear, dark)))
    .child(div().absolute().top(0).left(0).w_full().h(EDGE.tall).child(gradient(dark, clear, 180)));
};

// About the color the bands have at `x`, `ms` after they were first drawn.
function colorAt(colors, x, ms) {
  const turn = 2 * ms / COLORS.period % 2, t = turn < 1 ? turn : 2 - turn;
  const at = (x - COLORS.to * t * t * (3 - 2 * t)) / BAND, i = Math.floor(at);
  return mix(colors[i % colors.length], colors[(i + 1) % colors.length], at - i);
}

// One end of a rounded box, the left or the right, `w` by `h`.
function end(left, w, h, r) {
  const path = PathBuilder.fill();
  return (left
    ? path.move_to(r, 0).line_to(w, 0).line_to(w, h).line_to(r, h).arc_to(r, r, 0, false, true, 0, h - r).line_to(0, r).arc_to(r, r, 0, false, true, r, 0)
    : path.move_to(0, 0).line_to(w - r, 0).arc_to(r, r, 0, false, true, w, r).line_to(w, h - r).arc_to(r, r, 0, false, true, w - r, h).line_to(0, h)
  ).close().build();
}

// The same color, as strong as the highlight is.
function bright(color) {
  const parts = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)), gain = BRIGHT / Math.max(1, ...parts);
  return "#" + parts.map(part => Math.round(part * gain).toString(16).padStart(2, "0")).join("");
}

// The rim and glow, in the colors the bands are about to have along the card.
function light(colors, { x, w, h, radius }, ms) {
  const half = Math.round(w / 2), [from, middle, to] = [x, x + half, x + w].map(at => bright(colorAt(colors, at, ms + AHEAD)));
  return [...GLOW, RIM].flatMap(([reach, alpha]) => [true, false].map(left => {
    const wide = (left ? half : w - half) + reach, tall = h + 2 * reach;
    return globalThis.window.paint_path(end(left, wide, tall, radius + reach),
      Background.linear_gradient(90, (left ? from : middle) + alpha, (left ? middle : to) + alpha))
      .absolute().top(-reach).left(left ? -reach : half).w(wide).h(tall);
  }));
}

export class Flow {
  beam = { id: 0, moving: false };
  looks = []; // the colors shown, and any still fading in over them
  lit = false;
  held = false;
  ahead = true; // which way pushes go; it turns at the ends of the range
  move = { from: RANGE / 2, to: RANGE / 2, start: 0, duration: 1, easing: "ease-out" };

  go(distance, duration, easing) {
    const { from, to, start, duration: whole, easing: how } = this.move;
    const t = Math.min(1, (Date.now() - start) / whole);
    const at = from + (to - from) * (how === "linear" ? t : 1 - (1 - t) ** 3); // about where they are
    if (at + distance > RANGE) this.ahead = false;
    if (at - distance < 0) this.ahead = true;
    this.move = { from: at, to: this.ahead ? Math.min(RANGE, at + distance) : Math.max(0, at - distance), start: Date.now(), duration, easing };
  }

  light() {
    this.lit = true;
    this.litAt = Date.now();
  }

  // Once it has risen, and nobody is holding it.
  dim(cx) {
    const litAt = this.litAt;
    cx.timer.after(Math.max(0, litAt + PULSE.rise - Date.now()), cx => {
      if (this.litAt === litAt && !this.held) { this.lit = false; cx.notify(); }
    });
  }

  pulse(cx) {
    this.light();
    if (this.held) return;
    this.go(PUSH.distance, PUSH.duration, "ease-out");
    this.dim(cx);
  }

  hold(cx) {
    this.held = true;
    this.light();
    const { from, to } = this.move, room = Math.max(RANGE - Math.max(from, to), Math.min(from, to)) - 1;
    this.go(room, room / HOLD.speed, "linear");
    cx.notify();
  }

  release(cx) {
    if (!this.held) return;
    this.held = false;
    this.go(PUSH.distance, PUSH.duration, "ease-out");
    this.dim(cx);
    cx.notify();
  }

  // Call from render. `colors` are two or more, as #rrggbb; `place` is where the person is,
  // and `spot` the box { x, y, w, h, radius } to light from below, if any:
  // `of` says whose it is, and `moves` how cards move.
  // `calls` are such boxes too, for those that need you.
  draw(cx, colors, place, spot, calls = []) {
    // It glides to another agent, and keeps up with a card that is moved.
    const was = this.spot;
    if (spot && was && ["x", "y", "w", "h"].some(k => spot[k] !== was[k])) this.glide = spot.of === was.of ? spot.moves : GLIDE;
    this.spot = spot;
    if (this.place !== undefined && this.place !== place) this.pulse(cx);
    this.place = place;
    const key = colors.join();
    if (this.looks.at(-1)?.key !== key) {
      const look = { key, colors, id: (this.looks.at(-1)?.id ?? 0) + 1, shown: !this.looks.length, since: Date.now() };
      this.looks.push(look);
      if (!look.shown) {
        // Drawn once unseen first, so there is something to fade from.
        cx.timer.after(40, cx => { look.shown = true; cx.notify(); });
        cx.timer.after(FADE + 200, cx => { this.looks = this.looks.slice(Math.max(0, this.looks.indexOf(look))); cx.notify(); });
      }
    }
    return div().absolute().top(0).left(0).size_full().overflow_hidden()
      .children(this.looks.map(look => div().id(`flow-look-${look.id}`).absolute().top(0).left(0).size_full().overflow_hidden()
        .opacity(look.shown ? 1 : 0).transition("opacity", { duration: FADE, easing: "ease-in-out" }).child(bands(look.id, look.colors))))
      .child(div().id("flow-strands").absolute().w(WIDTH).h(900)
        .loop("left", { from: -420, to: 0, period: STRANDS.across }).loop("top", { from: 0, to: -380, period: STRANDS.down })
        .loop("opacity", { from: 0.3, to: 0.65, period: STRANDS.breathe })
        .child(image("mods/agent-board/flow/strands.webp").w(WIDTH).h(900)))
      .child(div().id("flow-clouds").absolute().top(0).left(0).size_full()
        .opacity(this.lit ? PULSE.opacity : 1).transition("opacity", { duration: this.lit ? PULSE.rise : PULSE.fall, easing: "ease-out" })
        .children(CLOUDS.map(({ name, ...drift }, i) => div().id(`flow-push-${name}`).absolute().top(0).h_full().w(2 * WIDTH)
          .left(i ? this.move.to - RANGE : -this.move.to).transition("left", { duration: Math.round(this.move.duration), easing: this.move.easing })
          .child(div().id(`flow-${name}`).absolute().bottom(0).w(2 * WIDTH).h(HEIGHT).loop("left", drift)
            .children([0, WIDTH].map(left => image(`mods/agent-board/flow/${name}.webp`).absolute().top(0).left(left).w(WIDTH).h(HEIGHT)))))))
      .child(glass(this.beam))
      .children(calls.map(box => this.lamp(`call-${box.of}`, box, box.moves, el => el.opacity(this.calling ? 1 : 0)
        .transition("opacity", { duration: this.calling ? CALL.rise : CALL.fall, easing: "ease-out" }))))
      .children(spot ? [this.lamp("light", spot, this.glide ?? GLIDE)] : []);
  }

  // Light those that need you for a moment.
  call(cx) {
    this.calling = true;
    cx.timer.after(CALL.stay, cx => { this.calling = false; cx.notify(); });
  }

  // Send the beam down once.
  scan(cx) {
    const beam = this.beam = { id: this.beam.id + 1, moving: false };
    // Drawn once above the bar first, so there is somewhere to move from.
    cx.timer.after(40, cx => { beam.moving = true; cx.notify(); });
    cx.notify();
  }

  // The light under a box, which follows it.
  lamp(name, box, moves, pulse = el => el) {
    return ["left", "top", "width", "height"].reduce((el, side) => el.transition(side, moves),
      div().id(`flow-${name}`).absolute().left(box.x).top(box.y).w(box.w).h(box.h))
      .child(pulse(div().id(`flow-${name}-pulse`).absolute().top(0).left(0).size_full())
        .children(this.looks.map(look => div().id(`flow-${name}-${look.id}`).absolute().top(0).left(0).size_full()
          .opacity(look.shown ? 1 : 0).transition("opacity", { duration: FADE, easing: "ease-in-out" })
          .children(light(look.colors, box, Date.now() - look.since)))));
  }
}
