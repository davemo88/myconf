// The keys hint mode draws on clickable things. The `hints` mod publishes
// { labels: { "<kind>:<id>": "fj" }, typed: "f", up: true } while it is open.

import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shared, theme } from "herdr";

const WIDTH = 22, FACE = 22, TRAVEL = 4;
export const KEY_HEIGHT = FACE + TRAVEL;
const PRESS = { response: 110, damping: 0.55 }; // quick, with a little bounce

export const mix = (a, b, weight) => "#" + [1, 3, 5].map(i => {
  const from = parseInt(a.slice(i, i + 2), 16), to = parseInt(b.slice(i, i + 2), 16);
  return Math.round(from + (to - from) * weight).toString(16).padStart(2, "0");
}).join("");

// One keycap: a concrete face standing on its darker side, sinking onto it when
// down. The letter is set like the names on the cards.
function keycap(t, id, letter, down, lit) {
  const part = name => image(`mods/agent-board/concrete/key-${name}.png`).absolute().top(0).left(0).w(WIDTH).h(FACE);
  return div().relative().flex_none().w(WIDTH).h(FACE + TRAVEL)
    .child(div().absolute().left(0).top(TRAVEL).w(WIDTH).h(FACE).rounded(5).shadow_md().child(part("side")))
    .child(h_flex().id(id).absolute().left(0).w(WIDTH).h(FACE).top(down ? TRAVEL - 1 : 0).spring("top", PRESS)
      .items_center().justify_center().child(part("face"))
      .when(lit, el => el.child(div().absolute().top(0).left(0).size_full().rounded(5).bg(t.working + "70")))
      .child(div().text_size(14).line_height(1.4).font_semibold().text_color(t.foreground).child(letter.toUpperCase())));
}

// A label as keys: the typed ones held down and lit, all of them down until `up`.
export function keycaps(id, label, typed, up = true) {
  const t = theme(), held = label.startsWith(typed) ? typed.length : 0;
  return h_flex().gap(2).flex_none()
    .children([...label].map((letter, i) => keycap(t, `key-${id}-${i}`, letter, !up || i < held, i < held)));
}

// Zero or one label over the middle, for `.children(...)` of a `.relative()` element.
// Labels ruled out by what was typed fade away. With `after`, a copy of what is
// at its start, the label comes right behind that instead.
export function hint(_t, key, after) {
  const { labels, typed = "", up } = shared("hints") ?? {};
  const label = labels?.[key];
  if (!label) return [];
  return [h_flex().id(`keys-${key}`).absolute().top(0).left(0).size_full().items_center().gap(5).when(!after, el => el.justify_center())
    .children(after ? [after.opacity(0)] : [])
    .opacity(up && label.startsWith(typed) ? 1 : 0).transition("opacity", 90).child(keycaps(key, label, typed, up))];
}
