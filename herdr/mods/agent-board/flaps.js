// A small split-flap display, as on a station: on a conductor's card, the tickets it has
// running, one after the other, each with its epic. Its flaps are blank when it has none.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { window } from "herdr";

const W = 13, HALF = 11, GAP = 1; // a flap's cell, and half its height
const STAY = 4000; // how long each ticket is shown
const FRAME = 45, PASSED = 3; // of a flap's fall, two a flap; and how many go by until the right one
const WHEEL = "0123456789"; // what a flap goes through on the way
const LEAF = "#262a2b", LOW = "#1d2021", INK = "#f3e9cf", CASE = "#0b0d0e", RIM = "#a87f3c";

const spin = (char, by) => WHEEL[(Math.max(0, WHEEL.indexOf(char)) + by + WHEEL.length) % WHEEL.length]; // `by` places after it

// Always as many cells, so the display never changes size.
const wordOf = x => x ? (x.epic ? `E${x.epic.number}` : "").padEnd(3).slice(0, 3) + String(x.ticket).padStart(4).slice(-4) : " ".repeat(7);

// Half a character: `low` is the half below the hinge.
function half(char, low, height = HALF) {
  return div().absolute().left(0).w(W).h(height).top(low ? HALF : HALF - height).overflow_hidden().bg(low ? LOW : LEAF)
    .child(h_flex().absolute().left(0).top(low ? -HALF : height - HALF).w(W).h(2 * HALF).items_center().justify_center()
      .text_size(14).font_bold().text_color(INK).child(char));
}

function cell(from, to, frame) {
  const passed = from === to ? [to] : [from, ...Array.from({ length: PASSED }, (_, i) => spin(to, i - PASSED)), to];
  const at = Math.max(0, frame) >> 1, last = at >= passed.length - 1;
  const now = passed[last ? passed.length - 1 : at], next = last ? now : passed[at + 1], landing = frame > 0 && frame % 2 === 1;
  return div().relative().flex_none().w(W).h(2 * HALF).rounded(2).overflow_hidden()
    .child(half(next, false)).child(half(now, true))
    // The flap on its way: half as high as it falls away from you, then as it lands.
    .children(last ? [] : [landing ? half(next, true, HALF / 2) : half(now, false, frame < 0 ? HALF : HALF / 2)])
    .child(div().absolute().top(HALF - 0.5).left(0).w(W).h(1).bg(CASE + "a0"));
}

export class Flaps {
  constructor() { this.from = this.to = wordOf(); this.at = 0; this.turn = 0; }

  // Once each time the bar is drawn: `running` are the tickets to go through.
  show(running, cx) {
    this.running = running;
    const word = wordOf(running[this.turn % Math.max(1, running.length)]);
    if (word !== this.to) {
      Object.assign(this, { from: this.to, to: word, at: Date.now() });
      this.tick(cx);
    }
    if (running.length > 1 && !this.waiting) {
      this.waiting = true;
      cx.timer.after(STAY, cx => {
        this.waiting = false;
        if (window()?.visible) this.turn = (this.turn + 1) % Math.max(1, this.running.length);
        cx.notify();
      });
    }
  }

  frame() { return Math.floor((Date.now() - this.at) / FRAME); }

  tick(cx) {
    if (this.ticking) return;
    this.ticking = true;
    cx.timer.after(FRAME, cx => {
      this.ticking = false;
      cx.notify();
      if (this.frame() <= this.to.length + 2 * (PASSED + 1)) this.tick(cx);
    });
  }

  draw() {
    const cells = [...this.to].map((to, i) => cell(this.from[i], to, this.frame() - i)); // from left to right
    return h_flex().relative().flex_none().h(2 * HALF + 6).pl(3).pr(3).gap(GAP).items_center().rounded(5).bg(CASE).border_1().border_color(RIM)
      .children(cells.slice(0, 3)).child(div().flex_none().w(3)).children(cells.slice(3));
  }
}
