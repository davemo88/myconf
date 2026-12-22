// The letters hint mode draws on clickable things. The `hints` mod publishes
// { labels: { "<kind>:<id>": "fj" }, typed: "f" } while it is open.

import { h_flex } from "gpui-base";
import { shared } from "herdr";

export const pill = (t, text) => h_flex().min_w(22).px(5).justify_center().rounded(4).bg(t.working).text_color(t.background)
  .text_size(12).font_bold().child(text.toUpperCase());

// Zero or one overlaid label, for `.children(...)` of a `.relative()` element.
export function hint(t, key, left = 2) {
  const { labels, typed = "" } = shared("hints") ?? {};
  const label = labels?.[key];
  if (!label?.startsWith(typed)) return [];
  return [h_flex().absolute().left(left).top(0).h_full().items_center().child(pill(t, label.slice(typed.length)))];
}
