// A nine-patch: a frame of any size from nine pictures, `<path>-tl.png` to
// `<path>-br.png` (rows t, m, b; columns l, c, r). Corners keep their size;
// the rest is cut to fit, not stretched, so its texture keeps its scale.

import { div, image } from "gpui-kit";

// `inset` is the corners' size, `width` and `height` the most the frame can be.
export function ninePatch(path, { inset, width, height }) {
  const long = width - 2 * inset, tall = height - 2 * inset;
  const picture = (name, w, h) => image(`${path}-${name}.png`).absolute().top(0).left(0).w(w).h(h);
  const piece = () => div().absolute().overflow_hidden();
  return div().absolute().top(0).left(0).size_full()
    .child(piece().top(0).left(0).size(inset).child(picture("tl", inset, inset)))
    .child(piece().top(0).left(inset).right(inset).h(inset).child(picture("tc", long, inset)))
    .child(piece().top(0).right(0).size(inset).child(picture("tr", inset, inset)))
    .child(piece().top(inset).bottom(inset).left(0).w(inset).child(picture("ml", inset, tall)))
    .child(piece().top(inset).bottom(inset).left(inset).right(inset).child(picture("mc", long, tall)))
    .child(piece().top(inset).bottom(inset).right(0).w(inset).child(picture("mr", inset, tall)))
    .child(piece().bottom(0).left(0).size(inset).child(picture("bl", inset, inset)))
    .child(piece().bottom(0).left(inset).right(inset).h(inset).child(picture("bc", long, inset)))
    .child(piece().bottom(0).right(0).size(inset).child(picture("br", inset, inset)));
}
