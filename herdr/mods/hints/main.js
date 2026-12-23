// Hint mode: every target gets a letter, agents the start of their callsign;
// typing it goes there. Panels draw the letters on themselves (hint.js); this
// overlay takes the keyboard, and draws the letters of the links in the terminal.
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, closeOverlay, exec, focused, notify, panes, props, run, setShared, settings, shared, spaces, terminalRows, terminals, window } from "herdr";
import { callsigns, initials } from "./callsign.js";
import { clickables, forget, offer } from "./clickables.js";
import { folded, toggleFold } from "./fold.js";
import { sessions } from "./sessions.js";
import { chips, openTicket, openTickets, projectSpace, showAgents, ticketCards, ticketsShown } from "./tickets.js";
import { KEY_HEIGHT, keycaps } from "./hint.js";

const LETTERS = "fjdkslaghrueiwotyvncmpbxqz";
const MAX_LINKS = 12;
const DRAW_MS = 50; // other mods draw once more, to be asked what can be clicked
const HOLD_MS = 140; // the last key, and what it is on, are seen going down before the jump
const URL = /https?:\/\/[^\s<>"'`│┃|]+/g;

// Labels for everything but agents, none starting like one in `used`: single
// letters first, then pairs starting with the letters kept back.
function labelsFor(count, used) {
  const free = [...LETTERS].filter(c => !used.some(label => label[0] === c));
  let kept = 0;
  while (kept < free.length && free.length - kept + kept * LETTERS.length < count) kept++;
  const pairs = from => from.flatMap(a => [...LETTERS].map(b => a + b));
  const shared = pairs([...LETTERS].filter(c => !free.includes(c))).filter(pair => !used.some(label => label.startsWith(pair)));
  return [...free.slice(0, free.length - kept), ...pairs(free.slice(free.length - kept)), ...shared].slice(0, count);
}

// The terminal's place in the window, as in layouts/board.json: the margins around the
// sheet, and its terminal_padding.
const MARGIN = 8, PAD_X = 6, PAD_Y = 18;
const strip = () => window()?.platform === "macos" && !window().fullscreen ? 34 : MARGIN; // as in agent-board
// A cell of Meslo LG S, in widths and heights of its size; cells are whole pixels of a 2x screen.
const CELL = { w: 0.60205, h: 1.26172 };

function cell() {
  const { font_size = 14, zoom = 1, terminal_line_height = 1, terminal_cell_width = 1 } = settings();
  const px = 2 * font_size * zoom;
  return {
    w: Math.round(Math.round(px * CELL.w) * terminal_cell_width) / 2 / zoom,
    h: Math.round(Math.round(px * CELL.h) * terminal_line_height) / 2 / zoom,
  };
}

// Links on screen in the tab's only pane, newest first, with the cells they take.
// Herdr doesn't tell where the panes of a split are.
function links(pane, covered) {
  const terminal = terminals().find(x => x.address === pane?.terminal);
  if (!terminal) return [];
  const height = Math.min(128, terminal.rows);
  const total = terminalRows(terminal.address, 0, 1)?.total ?? 0;
  const first = Math.max(0, total - height - (pane.scroll?.from_bottom ?? 0));
  const from = Math.max(0, Math.ceil((covered - strip() - PAD_Y) / cell().h)); // the first row below the bar
  let text = "";
  const at = []; // the cell of each character
  (terminalRows(terminal.address, first, height)?.rows ?? []).forEach((row, y) => {
    let x = 0;
    for (const c of row.cells) {
      const drawn = c.text || " ";
      for (let i = 0; i < drawn.length; i++) at.push({ row: y, col: x });
      text += drawn;
      x += c.wide ? 2 : 1;
    }
    if (!row.wrapped) { text += "\n"; at.push(null); }
  });
  const found = new Map();
  for (const m of [...text.matchAll(URL)].reverse()) {
    if (at[m.index].row < from) continue;
    let url = m[0].replace(/[.,;:!?]+$/, "");
    if (url.endsWith(")") && !url.includes("(")) url = url.slice(0, -1);
    const start = at[m.index], end = at[m.index + url.length - 1];
    const wide = (end.row === start.row ? end.col + 1 : terminal.cols) - start.col; // on its first row
    found.set(url, [...found.get(url) ?? [], { ...start, wide }]);
  }
  return [...found].slice(0, MAX_LINKS).map(([url, cells]) => ({ url, cells, rows: terminal.rows }));
}

async function openLink(url) {
  const result = await exec("open", [url]).catch(e => ({ code: 1, stderr: String(e?.message ?? e) }));
  if (result.code !== 0) notify({ title: "Couldn't open the link", body: result.stderr, level: "error" });
}

// Only what is on screen: open cards, the blocks before them, panes side by side, links in the terminal.
function collect() {
  const clicks = clickables();
  if (clicks.over) return clicks.targets;
  const bar = shared("agent-bar")?.open ?? true;
  // With one space there is nothing to fold, but an epic always has its block (as in agent-board).
  const byTicket = ticketsShown();
  const cards = byTicket ? ticketCards() : sessions(), inBar = [...new Set(cards.map(a => a.space))], many = byTicket || inBar.length > 1;
  const active = spaces().find(s => s.active);
  const shown = panes().filter(p => p.tab === active?.tabs.find(tab => tab.active)?.id);
  const goTo = (key, command, args) => ({ key, act: () => run(command, args) });
  const signs = callsigns();
  const starts = initials([...signs.values()]);
  return [
    ...(bar ? cards.filter(a => !(many && folded(a.space))).map(a => ({
      label: a.plain ? undefined : starts.get(signs.get(a.address)),
      ...(a.ticket ? { key: a.address, act: () => openTicket(a.ticket.ticket) } : goTo(`agent:${a.address}`, "pane.focus", { pane: a.pane })),
    })) : []),
    ...(bar && !byTicket && inBar.includes(projectSpace()) && !(many && folded(projectSpace())) ? [
      { key: "bar:tickets", act: openTickets },
      ...chips().shown.map(x => ({ key: `ticket:${x.ticket}`, act: () => openTicket(x.ticket) })),
    ] : []),
    ...(bar && byTicket ? ["bar:space", "bar:tickets"].map(key => ({ key, act: showAgents })) : []),
    ...(bar && many ? inBar.map(space => ({ key: `space:${space}`, act: () => toggleFold(space) })) : []),
    ...(shown.length > 1 ? shown.map(p => goTo(`pane:${p.pane}`, "pane.focus", { pane: p.pane })) : []),
    ...(shown.length === 1 ? links(shown[0], bar ? shared("agent-bar.bottom") ?? 0 : 0) : [])
      .map(link => ({ key: `link:${link.url}`, act: () => openLink(link.url), link })),
    ...clicks.targets,
  ];
}

export default class Hints extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.typed = "";
    this.targets = [];
    if (checking()) return;
    this.back = focused()?.pane;
    this.up = false;
    offer();
    forget();
    this.publish();
    this.handle.focus();
    cx.timer.after(DRAW_MS, cx => this.start(cx));
  }

  start(cx) {
    if (this.left) return;
    const targets = collect();
    const used = targets.flatMap(x => x.label ?? []);
    const labels = labelsFor(targets.length - used.length, used);
    this.targets = targets.map(target => ({ ...target, label: target.label ?? labels.shift() })).filter(x => x.label);
    if (!this.targets.length) return this.leave();
    // Drawn pressed first, so the keys spring up.
    this.publish();
    cx.notify();
    cx.timer.after(20, cx => { this.up = true; this.publish(); cx.notify(); });
  }

  close() {
    if (checking()) return;
    setShared("hints", null);
    if (!this.left) this.giveBack(); // closed by its command
  }

  // This kind of overlay doesn't return the keyboard by itself.
  giveBack() { if (this.back) run("pane.focus", { pane: this.back }); }


  publish() {
    setShared("hints", { typed: this.typed, up: this.up, pressed: this.chosen?.key, labels: Object.fromEntries(this.targets.map(x => [x.key, x.label])) });
  }

  leave() {
    if (this.left) return;
    this.left = true;
    setShared("hints", null);
    closeOverlay(props().overlay);
    this.giveBack();
  }

  key(e, cx) {
    if (e.modifiers?.platform || e.modifiers?.control || e.modifiers?.alt) return;
    cx.stop_propagation();
    if (this.chosen) return;
    if (e.key === "escape") return this.leave();
    if (e.key === "backspace") this.typed = this.typed.slice(0, -1);
    else {
      const next = this.typed + e.key.toLowerCase();
      const matches = this.targets.filter(x => x.label.startsWith(next));
      if (!matches.length) return;
      if (matches[0].label === next) {
        this.chosen = matches[0];
        cx.timer.after(HOLD_MS, () => this.go(this.chosen));
      }
      this.typed = next;
    }
    this.publish();
    cx.notify();
  }

  go(target) {
    if (this.left) return;
    this.leave();
    target.act();
  }

  // The keys of a link stand on its middle, everywhere it is on screen.
  keys({ key, label, link }) {
    const { w, h } = cell(), zoom = settings().zoom ?? 1;
    // The grid starts at the left, and is centered from top to bottom.
    const left = MARGIN + PAD_X, spare = this.size.height / zoom - strip() - MARGIN - 2 * PAD_Y - link.rows * h;
    const top = strip() + PAD_Y + Math.max(0, spare) / 2;
    return link.cells.map(({ row, col, wide }, i) => h_flex().id(`${key}-${i}`).absolute().left(left + col * w).w(wide * w).justify_center().top(top + row * h + (h - KEY_HEIGHT) / 2)
      .opacity(this.up && label.startsWith(this.typed) ? 1 : 0).transition("opacity", 90)
      .child(keycaps(`${key}-${i}`, label, this.typed, this.up)));
  }

  render() {
    return div().id("hints").relative().size_full().track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_scroll_wheel(() => { if (!this.left) this.leave(); }) // the links move away
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.leave(); })
      .children(this.size ? this.targets.filter(x => x.link).flatMap(x => this.keys(x)) : []);
  }
}
