// The keys hint mode draws on clickable things. The `hints` mod publishes
// { labels: { "<kind>:<id>": "fj" }, typed: "f", up: true } while it is open.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shared, theme } from "herdr";

const WIDTH = 19, FACE = 20, TRAVEL = 4;
const PRESS = { response: 110, damping: 0.55 }; // quick, with a little bounce

export const mix = (a, b, weight) => "#" + [1, 3, 5].map(i => {
  const from = parseInt(a.slice(i, i + 2), 16), to = parseInt(b.slice(i, i + 2), 16);
  return Math.round(from + (to - from) * weight).toString(16).padStart(2, "0");
}).join("");

// One keycap: a face standing on its darker side, sinking onto it when down.
function keycap(t, id, letter, down, lit) {
  const face = lit ? t.working : mix(t.background, t.foreground, 0.9);
  return div().relative().flex_none().w(WIDTH).h(FACE + TRAVEL)
    .child(div().absolute().left(0).top(TRAVEL).w(WIDTH).h(FACE).rounded(5).bg(mix(face, "#000000", 0.45)).shadow_md())
    .child(h_flex().id(id).absolute().left(0).w(WIDTH).h(FACE).top(down ? TRAVEL - 1 : 0).spring("top", PRESS)
      .items_center().justify_center().rounded(5).bg(face).border_1().border_color(mix(face, "#ffffff", 0.55))
      .text_size(12).font_bold().text_color("#16181d").child(letter.toUpperCase()));
}

// A label as keys: the typed ones held down and lit, all of them down until `up`.
export function keycaps(id, label, typed, up = true) {
  const t = theme(), held = label.startsWith(typed) ? typed.length : 0;
  return h_flex().gap(2).flex_none()
    .children([...label].map((letter, i) => keycap(t, `key-${id}-${i}`, letter, !up || i < held, i < held)));
}

// Zero or one overlaid label, for `.children(...)` of a `.relative()` element.
// Labels ruled out by what was typed fade away.
export function hint(_t, key, left = 2) {
  const { labels, typed = "", up } = shared("hints") ?? {};
  const label = labels?.[key];
  if (!label) return [];
  return [h_flex().id(`keys-${key}`).absolute().left(left).top(0).h_full().items_center()
    .opacity(up && label.startsWith(typed) ? 1 : 0).transition("opacity", 90).child(keycaps(key, label, typed, up))];
}
