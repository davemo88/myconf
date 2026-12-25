// Hints for mods that weren't made for them. A mod draws through this, in one line:
//   render(cx) { const draw = () => …; return globalThis[Symbol.for("hints.within")]?.(this, cx, draw) ?? draw(); }
// While hint mode is up, everything drawn there with both `on_click` and `cursor_pointer`
// gets a label, and typing it runs that `on_click` in the mod's own copy.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, shared } from "herdr";
import { keycaps } from "./hint.js";

const EVENT = { position: { x: 0, y: 0 }, modifiers: {}, click_count: 1 };

const ids = new WeakMap(), found = new Map(); // a copy's number, and what it last drew
let copies = 0, chosen = null;

// Chuggy's mods look under a name of their own.
export const offer = () => { for (const name of ["hints.within", "chuggy.drawn"]) globalThis[Symbol.for(name)] = within; };
export const forget = () => { found.clear(); chosen = null; };

// What was drawn since `forget`. An overlay lies over everything else, so then only it counts.
export function clickables() {
  const all = [...found.values()].filter(x => x.targets.length), over = all.filter(x => x.over);
  return { over: over.length > 0, targets: (over.length ? over : all).flatMap(x => x.targets) };
}

function within(view, cx, draw) {
  if (!ids.has(view)) ids.set(view, ++copies);
  const copy = ids.get(view);
  // Run from the copy itself, so its timers and redraws are its own.
  if (chosen?.copy === copy) {
    const { press } = chosen;
    chosen = null;
    cx.timer.after(0, cx => press(EVENT, cx));
  }
  const state = shared("hints");
  if (!state) return draw();
  const seen = watch(copy, state, draw);
  found.set(copy, { over: Boolean(props()?.overlay), targets: seen.targets });
  return seen.drawn;
}

// Draws with the element methods that matter here listened to, and puts them back.
// Labels go on last, as an element is given to its parent: they stay on top, and
// by then it is known what it has inside. What never reaches the root isn't shown.
function watch(copy, state, draw) {
  const proto = Object.getPrototypeOf(div()), was = {};
  const about = new Map(), names = new Map();
  const of = el => about.get(el) ?? about.set(el, { inside: [] }).get(el);
  const adopt = el => {
    const it = about.get(el);
    if (!it) return [];
    about.delete(el);
    if (!it.press || !it.pointer) return it.inside;
    const name = String(it.id ?? ""), nth = names.get(name) ?? 0, holds = it.inside.length > 0;
    names.set(name, nth + 1);
    const key = `click:${copy}:${name}:${nth}`;
    was.children.call(el, label(state, key, holds));
    return [{ key, holds, act: () => { chosen = { copy, press: it.press }; } }, ...it.inside];
  };
  const take = (el, children) => {
    const inside = children.flatMap(adopt);
    if (inside.length) of(el).inside.push(...inside);
  };
  const listen = (name, note) => {
    const method = was[name] = proto[name];
    proto[name] = function (...args) { note(this, args); return method.apply(this, args); };
  };
  try {
    listen("id", (el, [id]) => { of(el).id = id; });
    listen("cursor_pointer", el => { of(el).pointer = true; });
    listen("on_click", (el, [press]) => { of(el).press = press; });
    listen("child", (el, [child]) => take(el, [child]));
    listen("children", (el, args) => take(el, args[0] = [...args[0]]));
    const drawn = draw(), targets = adopt(drawn);
    // The big ones first: they get the single letters.
    return { drawn, targets: [...targets.filter(x => x.holds), ...targets.filter(x => !x.holds)] };
  } finally {
    Object.assign(proto, was);
  }
}

// In the middle; at the start of what has clickables of its own, clear of theirs.
function label(state, key, holds) {
  const { labels, typed = "", up } = state, text = labels?.[key];
  if (!text) return [];
  return [h_flex().id(`keys-${key}`).absolute().top(0).left(0).size_full().items_center()
    .when(holds, el => el.pl(6)).when(!holds, el => el.justify_center())
    .opacity(up && text.startsWith(typed) ? 1 : 0).transition("opacity", 90).child(keycaps(key, text, typed, up))];
}
