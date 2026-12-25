// A bar along the top of the window with every open agent, its callsign and its
// status, in space/tab order. Agents never move or hide when a status changes.
// It is an overlay that slides over the terminals, which make room for it once it is
// down; the copy in the layout is only the strip above, and opens and closes it.
// Rows hold up to four, every other one nudged right; a block with
// its logo or color comes before each space's first agent, and at the front of its cards.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { ScrollHandle } from "gpui-base";
import { agents, checking, closeOverlay, hc, home, layout, nextCommand, notify, openOverlay, pickFolder, props, panes as openPanes, run, setAgentOrder, setShared, settings, shared, spaces, terminalRows, terminals, theme, window } from "herdr";
import { callsigns, hash, pick, pretty } from "./callsign.js";
import { findLogos, logoHues, logoOf } from "./logos.js";
import { ninePatch } from "./nine.js";
import { folded, toggleFold } from "./fold.js";
import { sessions } from "./sessions.js";
import { goToVault, nameOf, showing } from "./vaults.js";
import { CHIP_COLUMNS, chipColumns, chips, epicScene, foldedChips, FOLDED_COLUMNS, PLACES, herePlace, hereTicket, isEpic, openPlace, openTicket, projectSpace, showTickets, ticketCards, ticketInBar, tickets, ticketsOpen, toggleTickets, windowTicket } from "./tickets.js";
import { cell, findNode, roomHeight, stripHeight, terminalShown } from "./grid.js";
import { Flaps } from "./flaps.js";
import { Flow, PRESS, SCAN_MS } from "./flow.js";
import { AROUND, Wraps, panes } from "./wrap.js";
import { hueOf, palette } from "./palette.js";
import { hint, mix } from "./hint.js";

const PER_ROW = 4;
const CHIP = 56; // the width a column of ticket chips takes, 4 of it a gap
const CARD_HEIGHT = 60;
const APART = 2 * AROUND, ABOVE = AROUND + 2; // the room before a space's block, and over and under each card
const ROW = CARD_HEIGHT + 2 * ABOVE;
const MAX_ROWS = 8, SHARE = 0.6; // then it scrolls, and also when that takes more than this of the window
const EDGE = 8;
const SHIFT = 28;
const shift = row => row % 2 ? SHIFT : 0;
const SLIDE_MS = 200;
const REST_MS = 50; // until the layout reads as it was just set
const GROW = { check: 1, start: 150, most: 400 }; // ms: how often to look whether the terminals have grown, and how long to wait
const BLOCK = 48; // the width of a space's block
// An epic's tickets lie in a tray, under a line with its picture and title. Its row is
// higher for that, by `lip` over the cards and `foot` under them; what else is in the row
// stays at the top, so that nothing moves when the tickets open. Folded, it holds small chips.
const TRAY = { lead: APART, lip: 26, foot: 4, radius: 14, shut: FOLDED_COLUMNS * CHIP + 2 };
const NAV = 194; // the width of the card with the project's pages
const FOLD = { duration: 260, easing: "ease-in-out" };
const SINK = 3, DOWN = 140; // how far what you press goes down, in px, and the least time it stays there
// Who needs you lights up every so often, and every third time shakes too: a nudge
// that swings out on a spring.
const CALL_MS = 4000;
const WIGGLE = { each: 3, by: 1.5, nudge: 120, spring: { response: 270, damping: 0.13 } };
// The card of a closed agent squeezes shut (1), then the others fill its place (2).
const LEAVE = { duration: 240, easing: "ease-in" };
const DRAG_FROM = 5; // px the pointer moves before a press on a card drags it
// Two fingers up push the bar away: this far, or this fast (px an event) when they lift.
const SWIPE = { far: 40, fast: 8 };
const PLATE = 34; // the height of the blocks with the name and the status
const CAST = 54; // the height of the picture both are cut from
const LOGO = 20, LOGOS_MS = 5000; // its size, as the status icon's, and how often to look for new ones
// Waiting, and not the one you are at.
const needsYou = e => e.state.waiting && !e.agent.focused && !e.gone;
// The same of a ticket's chip, and of the grid of them.
const chipNeedsYou = x => x.waiting && x.ticket !== hereTicket();
const gridNeedsYou = e => e.chips > 0 && !e.gone && chips().shown.some(chipNeedsYou);
// An agent that directs others: its card is made like their hat.
const conductor = a => /-conductor$/.test(a.app ?? "");
// Not the project's pages, nor its tickets as chips.
const isCard = e => !e.grid && !e.nav;
// A card's name among the hints.
const keyOf = a => a.ticket ? a.address : `agent:${a.address}`;
const isOpen = () => shared("agent-bar")?.open ?? true;
// Herdr's own space colors, saved where its menus look; red is left to statuses.
const SPACE_COLORS = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2"];
// The spray cans those names stand for here.
const SPRAY = {
  ansi1: "#ff5a1f", // blood orange
  ansi2: "#4dff2e", // slime green
  ansi3: "#f7f01a", // acid yellow
  ansi4: "#8a3dff", // ultraviolet
  ansi5: "#ff1f8f", // hot pink
  ansi6: "#12e2f5", // electric cyan
};
const spaceColor = (t, space) => {
  const color = shared("space.colors")?.[space];
  return /^#[0-9a-f]{6}$/i.test(color) ? color : SPRAY[color] ?? t[color] ?? SPRAY.ansi6;
};
// The raised concrete behind a card's name, logo and status, filling its parent.
const plate = () => ninePatch("mods/agent-board/concrete/raised", { inset: 10, width: 900, height: CAST });

// A photo of cast concrete, or another material, filling a card. Images clip to
// square corners, so the rounded ends are in the pictures: a long left piece,
// cut to fit, and a right end.
const SLAB = 900;
const CONCRETE = { path: "concrete/photo", count: 4, end: 60 };
const CAST_TRAY = { path: "concrete/tray", count: 3, end: 60, long: 1700, high: CARD_HEIGHT + TRAY.lip + TRAY.foot }; // the same, for epics
const FELT = { path: "materials/felt", count: 1, end: 54 }; // their hat, for conductors: its cloth, cord, visor and badge
const PLATED = { path: "materials/plate", count: 4, end: 54 }; // painted steel, for tickets and their window, as in Chuggy's own list

function slab({ path, count, end, long = SLAB, high = CARD_HEIGHT }, address) {
  const piece = side => image(`mods/agent-board/${path}-${Math.abs(hash(address) >> 3) % count}-${side}.png`);
  const height = high - 2;
  return [
    div().absolute().top(0).left(0).right(end).h(height).overflow_hidden()
      .child(piece("l").absolute().top(0).left(0).w(long).h(height)),
    piece("r").absolute().top(0).right(0).w(end).h(height),
  ];
}

// Chuggy's enamel chips, from the pictures and by the colors of its machine theme
// (kit/finish.ts there): a card's with the ticket's state, and a small ticket.
const KEY = 32; // the height of a steel key
const CHIP_HEIGHT = 23, CHIP_CAP = 12, SMALL = (CARD_HEIGHT - 4) / 2;
const GREY = "#5c6466"; // of the chip that says how many more there are
const channels = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
const STEEL = { dark: "#474d4f", light: "#dfe3df" }; // its keys, and the one you are at the other way around
const pale = ([r, g, b]) => (r * 0.299 + g * 0.587 + b * 0.114) / 255 > 0.68;
function enamel(color) {
  const parts = channels(color), mean = parts.reduce((sum, x) => sum + x, 0) / 3, deep = pale(parts) ? 0.86 : 0.6;
  return "#" + parts.map(x => Math.round(Math.min(255, Math.max(0, (mean + (x - mean) * 1.3) * deep))).toString(16).padStart(2, "0")).join("");
}

const inkOn = color => pale(channels(color)) ? "#12100a" : "#f6f3e8";

// There are pictures 17, 23, 28 and 30 high.
function enamelled(el, color, height) {
  const piece = (side, w) => image(`mods/chuggy-bar/materials/enamel-${height}-${side}.png`).w(w).h(height);
  const cut = () => div().absolute().top(0).h(height).overflow_hidden();
  return el.relative().flex_none().h(height).items_center().justify_center().rounded(5.6).bg(enamel(color))
    .child(cut().left(0).w(CHIP_CAP).child(piece("l", CHIP_CAP)))
    .child(cut().left(CHIP_CAP).right(CHIP_CAP).child(piece("c", 1000)))
    .child(cut().right(0).w(CHIP_CAP).child(piece("r", CHIP_CAP)));
}

// As BADGES.snug in kit/parts.ts there.
// An evaluation that waits for a person's review has the mark Chuggy gives it.
const REVIEW = "Your review";
const inReview = ({ review, state }) => review || state === REVIEW;
const stateChip = ({ label, icon, color, review }) => enamelled(h_flex().w(126).gap(4), color, CHIP_HEIGHT)
  .child(review || label === REVIEW ? div().flex_none().text_size(12).line_height(1).child("🛂") : svg(icon).size(14).text_color(inkOn(color)))
  .child(div().text_size(12).font_semibold().text_color(inkOn(color)).child(label === REVIEW ? "Evaluation" : label));

// As a button there, `w` wide.
function steelKey(el, color, w) {
  const piece = (side, w) => image(`mods/chuggy-bar/materials/key-${side}.png`).w(w).h(KEY);
  const cut = () => div().absolute().top(0).h(KEY).overflow_hidden();
  return el.relative().flex_none().w(w).h(KEY).gap(5).items_center().justify_center().rounded(5).bg(color)
    .child(cut().left(0).w(CHIP_CAP).child(piece("l", CHIP_CAP)))
    .child(cut().left(CHIP_CAP).right(CHIP_CAP).child(piece("c", 1000)))
    .child(cut().right(0).w(CHIP_CAP).child(piece("r", CHIP_CAP)));
}

const BLOCKED = { permission: "Needs permission", question: "Has a question", auth: "Needs sign-in" };

// `report` is the program's own OSC 7501 record; `status` is Herdr's reading of
// it, which adds "done" (finished while you weren't looking).
function stateOf(t, status, report) {
  if (report?.state === "error") return { label: "Failed", color: t.ansi1, emoji: "❌", loud: true, waiting: true };
  switch (status) {
    case "blocked": return { label: BLOCKED[report?.kind] ?? "Needs you", color: t.blocked,
      emoji: report?.kind === "permission" ? "🛂" : "💬", loud: true, waiting: true };
    case "working":
      // Claude Code can say "working" after its turn, for a shell it left running.
      if (/^\d+ shells? still running$/i.test(oneLine(report?.msg))) return { label: "Background", color: t.dim, emoji: "", glyph: "⚙\uFE0E" };
      return { label: "Working", color: t.working, emoji: "🚧" };
    case "done": return { label: "Finished", color: t.done, emoji: "💬", waiting: true };
    default: return { label: "Idle", color: t.dim, emoji: "" };
  }
}

function age(since) {
  if (!since) return "";
  const minutes = Math.floor((Date.now() - since) / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

// Titles can start with the program's own status glyph ("✳ Fix login").
const clean = s => (s ?? "").replace(/^[^\p{L}\p{N}~/([]+/u, "").trim();
const oneLine = s => (s ?? "").replace(/\s+/g, " ").trim();
const stop = (_e, cx) => cx.stop_propagation();

export default class AgentBoard extends View {
  init(_props, cx) {
    cx.timer.every(5000, cx => { if (window()?.visible && sessions().length) cx.notify(); }); // ages, and the light's colors
    this.over = Boolean(props()?.over);
    if (this.over) {
      // Drawn once above the edge first, so there is something to slide from.
      this.ready = false;
      this.flow = new Flow();
      this.flaps = new Flaps();
      this.wraps = new Wraps();
      cx.timer.every(SCAN_MS, cx => { if (window()?.visible && isOpen()) this.flow.scan(cx); });
      this.scroll = ScrollHandle.new();
      cx.timer.every(500, cx => { if (window()?.visible && (this.scroll.viewport_size().width - 2 * EDGE !== this.width || this.fits() !== this.most)) cx.notify(); });
      cx.timer.after(30, cx => { this.ready = true; cx.notify(); });
      let calls = 0;
      cx.timer.every(CALL_MS, cx => {
        if (!window()?.visible || !isOpen() || !this.entries(theme()).some(e => needsYou(e) || gridNeedsYou(e))) return;
        this.flow.call(cx);
        cx.notify();
        if (++calls % WIGGLE.each) return;
        this.nudged = true;
        cx.timer.after(WIGGLE.nudge, cx => { this.nudged = false; cx.notify(); });
      });
      return;
    }
    this.naming = new Map(); // picked, but maybe not on the terminal yet
    cx.timer.every(30000, () => this.naming.clear()); // retry any that failed
    if (checking()) return;
    if (shared("agent-bar.overlay")) closeOverlay(shared("agent-bar.overlay")); // from before a reload
    setShared("agent-bar.overlay", null);
    setShared("agent-bar.lifted", null);
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "next") this.next();
        else if (command === "toggle") this.toggle(cx);
        else if (command === "tickets") this.toggleTickets(cx);
        else if (command === "vault") goToVault().catch(e => notify({ title: "Couldn't open the vault", body: String(e?.message ?? e), level: "error" }));
        else if (command === "fold") toggleFold(spaces().find(x => x.active)?.id);
        else if (command === "open") this.openFolder(); // not awaited: other commands go on meanwhile
      }
    });
  }

  async openFolder() {
    const folder = await pickFolder({ prompt: "Open a space here" });
    if (folder) run("space.new", { folder });
  }

  toggle(cx, closed) {
    if (this.closing) return;
    if (!isOpen()) {
      setShared("agent-bar", { open: true });
      return this.show();
    }
    this.closing = true;
    setShared("agent-bar.lifted", true);
    this.makeRoom(cx, cx => {
      this.closing = false;
      setShared("agent-bar", { open: false });
      setShared("agent-bar.lifted", null);
      cx.timer.after(SLIDE_MS + 50, () => { if (!isOpen()) { this.hide(); closed?.(); } });
    });
    // Any hints go with it: the command closes them when they are up.
    if (shared("hints")) run("mod.open", { name: "hints" });
  }

  // How far down the terminals start for the bar: whole rows, so that what is on them
  // stays where it is and only the top moves.
  room() {
    if (!isOpen() || shared("agent-bar.lifted") || !terminalShown()) return 0;
    const { h } = cell();
    return Math.ceil(((shared("agent-bar.bottom") ?? 0) - stripHeight()) / h) * h;
  }

  // The terminals change size once, while the bar is over what changes: after it has
  // come down, and before it goes up.
  makeRoom(cx, then) {
    if (this.growing) return void (this.grown = then ?? this.grown);
    if (then) this.grown = then;
    const room = this.room(), now = roomHeight(), tab = spaces().find(s => s.active)?.tabs.find(tab => tab.active)?.id;
    const still = this.tab !== undefined && this.tab !== tab; // another tab, with the bar where it was
    this.tab = tab;
    const set = px => run("layout.resize", { id: "agent-room", px });
    if (room <= now) this.making = null;
    if (room < now) return this.grow(cx, room);
    this.grown?.(cx);
    this.grown = null;
    if (room > now && still) return set(room);
    if (room === now || this.making === room) return;
    this.making = room;
    cx.timer.after(Math.max(SLIDE_MS, FOLD.duration) + 40, () => {
      if (this.making !== room) return;
      this.making = null;
      if (this.room() === room) set(room);
    });
  }

  // A terminal that gets taller keeps its text at the top until its program has drawn
  // again. So it first grows past the bottom of the window, where nothing on it moves,
  // and goes up when the text is at its new bottom: that is where it was on the screen.
  // Herdr keeps the text of a plain shell at the bottom by itself, so that just grows.
  grow(cx, room) {
    this.growing = true;
    const look = () => {
      const tab = spaces().find(s => s.active)?.tabs.find(tab => tab.active)?.id;
      return new Map(openPanes().filter(p => p.tab === tab && p.terminal).map(p => {
        if (p.scroll) return [p.terminal, { rows: p.scroll.len, foot: true }]; // Herdr moves its text itself
        const all = terminalRows(p.terminal, 0, 128);
        return [p.terminal, { rows: all?.total, foot: Boolean(all?.rows.at(-1)?.cells.some(c => c.text.trim())) }];
      }));
    };
    const before = look(), began = Date.now();
    const rise = () => run("layout.resize", { id: "agent-room", px: room });
    const past = openPanes().some(p => before.has(p.terminal) && !p.scroll);
    if (!past) rise();
    else run("layout.resize", { id: "work", px: globalThis.window.viewport_size().height - stripHeight() - room });
    const check = cx => {
      const now = [...look()], taken = Date.now() - began;
      const taller = now.every(([id, { rows }]) => rows !== before.get(id)?.rows);
      const drawn = taller && now.every(([id, { foot }]) => foot || !before.get(id)?.foot);
      if (!drawn && taken < (taller ? GROW.most : GROW.start)) return void cx.timer.after(GROW.check, check);
      if (past) { rise(); run("layout.resize", { id: "work", weight: 1 }); }
      this.grown?.(cx);
      this.grown = null;
      cx.timer.after(REST_MS, cx => { this.growing = false; this.settle(cx); });
    };
    cx.timer.after(GROW.check, check);
  }

  // Its key opens the tickets, and the bar if need be, and puts back what was there.
  toggleTickets(cx) {
    const showing = isOpen() && ticketsOpen();
    if (showing && this.opened) {
      return this.toggle(cx, () => showTickets(false));
    }
    if (!showing) { this.opened = !isOpen(); if (this.opened) this.toggle(cx); }
    showTickets(!showing);
  }

  show() {
    if (this.overlay) return;
    this.top = window()?.fullscreen ? 0 : stripHeight();
    this.overlay = openOverlay({ mod: "agent-board", props: { over: true }, kind: "window", frame: "none",
      at: { x: 0, y: this.top }, width: 1 });
    setShared("agent-bar.overlay", this.overlay);
  }

  // The bar follows the fingers. A mouse wheel, which has lines, is left alone.
  swipe(e, cx) {
    if (e.delta_lines || !isOpen()) return;
    const now = Date.now(), idle = now - (this.swipedAt ?? 0) > 150;
    this.swipedAt = now;
    if (e.touch_phase === "ended" || e.touch_phase === "cancelled") {
      this.lifted = true; // what still comes is momentum
      return this.letGo(cx, e.touch_phase === "ended");
    }
    if (e.touch_phase === "started" || idle) this.lifted = false;
    if (this.lifted) return;
    // With more rows than fit, up scrolls them first.
    this.drag ??= { by: 0, last: 0, free: this.scroll.offset().y >= this.content - this.height - 5 };
    if (!this.drag.free) return;
    this.drag.last = e.delta.y;
    if (e.delta.y < 0) setShared("agent-bar.lifted", true); // the terminals go back up behind it
    this.drag.by = Math.min(0, Math.max(-this.height, this.drag.by + e.delta.y));
    cx.timer.after(1000, cx => { if (this.swipedAt === now) this.letGo(cx, true); }); // no word of them lifting
    cx.notify();
  }

  letGo(cx, meant) {
    const { by = 0, last = 0 } = this.drag ?? {};
    if (meant && by < 0 && (by <= -SWIPE.far || last <= -SWIPE.fast)) return run("agent-board.toggle"); // from where it is
    this.drag = null;
    if (shared("agent-bar.lifted")) setShared("agent-bar.lifted", null);
    cx.notify();
  }

  hide() {
    if (this.overlay) closeOverlay(this.overlay);
    this.overlay = null;
    setShared("agent-bar.overlay", null);
    setShared("top-bar.covers", 0);
  }

  // Keep the strip and the bar's place right as the window enters or leaves full screen.
  settle(cx) {
    if (checking() || !window()) return;
    if (!this.growing && findNode(layout(), "work")?.size?.px) run("layout.resize", { id: "work", weight: 1 }); // a reload came between
    this.makeRoom(cx);
    const strip = findNode(layout(), "agent-bar");
    if (strip && strip.size?.px !== stripHeight()) run("layout.resize", { id: "agent-bar", px: stripHeight() });
    if (this.overlay && this.top !== (window().fullscreen ? 0 : stripHeight())) this.hide();
    if (isOpen()) this.show();
  }

  ticketEntries() {
    return ticketCards().map(a => ({ agent: a, title: a.ticket.title, helpers: [], folder: `#${a.ticket.ticket}`, msg: a.ticket.state,
      state: { label: a.ticket.state, color: a.ticket.color, emoji: "", icon: a.ticket.icon, review: a.ticket.review, loud: a.ticket.waiting, waiting: a.ticket.waiting } }));
  }

  entries(t) {
    const all = terminals();
    const reports = new Map(all.map(x => [x.address, x.report]));
    const said = new Map(all.map(x => [x.address, x.labels?.said])); // by bin/last-said
    const names = new Map(spaces().flatMap(s => s.tabs).filter(tab => tab.named).map(tab => [tab.id, tab.name]));
    const list = sessions(), signs = callsigns();
    const shown = new Set(list.map(a => a.address));
    const helpersOf = address => all
      .filter(x => x.parent === address && x.state === "live" && !shown.has(x.address))
      .flatMap(x => [x, ...helpersOf(x.address)]);
    const ticket = windowTicket();
    return this.withTickets(list.map(a => a.mod === "vault" ? {
      agent: a,
      callsign: "",
      title: showing(a.space)?.note?.split("/").pop().replace(/\.md$/i, "") ?? "Vault",
      state: { label: "Vault", color: "#a78bfa", emoji: "", icon: "mods/vault/vault.svg" },
      folder: showing(a.space)?.vault ? nameOf(showing(a.space).vault) : "",
      msg: "",
      helpers: [],
    } : a.mod ? {
      agent: a,
      callsign: "",
      title: ticket?.title ?? (shared("chuggy.ticket") ? "Ticket" : "Tickets"),
      state: { label: ticket?.state ?? "Tickets", color: ticket?.color ?? t.muted, emoji: "", icon: ticket?.icon ?? "mods/chuggy-bar/icons/tickets.svg" },
      folder: ticket ? `#${ticket.ticket}` : "",
      msg: ticket?.state ?? "",
      helpers: [],
    } : a.plain ? {
      agent: a,
      callsign: "",
      title: a.pane_name || names.get(a.tab) || !a.program.shell && clean(a.title) || a.program.name,
      state: { label: "Terminal", color: t.dim, emoji: "", glyph: ">_", small: true },
      folder: a.cwd === home() ? "~" : a.cwd?.split("/").filter(Boolean).pop() ?? "",
      msg: a.branch ?? "",
      helpers: [],
    } : {
      agent: a,
      callsign: signs.get(a.address) ?? "",
      title: a.pane_name || names.get(a.tab) || clean(a.title) || a.program.name,
      state: stateOf(t, a.status, reports.get(a.address)),
      msg: oneLine(reports.get(a.address)?.msg),
      said: oneLine(said.get(a.address)),
      helpers: helpersOf(a.address).map(x => ({ address: x.address, state: stateOf(t, x.status, x.report) })),
    }));
  }

  // The project's tickets come after its last card: their block, then a chip each or,
  // when open, an epic's block and a card each. Before them is the card with the project's
  // pages. Their window has no card of its own: the ticket in it is lit, or else that card.
  withTickets(all) {
    const space = projectSpace(), there = all.filter(e => e.agent.space === space);
    if (!space || !there.length) return all;
    const entries = all.filter(e => e.agent.mod !== "chuggy-ticket"), mine = entries.filter(e => e.agent.space === space);
    const open = ticketsOpen(), from = mine.length ? entries.indexOf(mine[0]) : entries.length;
    const nav = { nav: true, title: "Chuggy", state: {}, helpers: [], agent: { plain: true, address: `nav:${space}`, space,
      space_name: there[0].agent.space_name, focused: hereTicket() !== null && !ticketInBar() } };
    return entries.toSpliced(from, mine.length, ...mine, nav,
      { grid: true, chips: open ? 0 : Math.min(tickets().length, 2 * chipColumns()), title: "Tickets", state: {}, helpers: [],
        agent: { plain: true, address: `chips:${space}`, space, space_name: there[0].agent.space_name, focused: false } },
      ...(open && !folded(space) ? this.ticketEntries() : []));
  }

  // The block before the chips.
  ticketsBlock(t, id, tip, act) {
    return this.keyBlock(t, id, "bar:tickets", tip, act,
      svg("mods/chuggy-bar/icons/tickets.svg").absolute().top(9).left(11).size(22).text_color(t.foreground));
  }

  // Chuggy's navigation: the project, and a key for each of its pages.
  navCard(t, { agent: a, gone }, hidden, row, width) {
    const here = herePlace(), light = pale(channels(t.background)), w = (width - 2 * 8 - 4) / PLACES.length;
    const key = ({ place, name }) => {
      const on = place === here, color = STEEL[on === light ? "dark" : "light"], ink = inkOn(color), id = `nav-${place}-in-${row}`;
      const el = steelKey(h_flex().id(`board-${id}`), color, w)
        .child(svg(`mods/chuggy-bar/icons/${place}.svg`).relative().size(15).text_color(ink))
        .child(div().relative().text_size(12.5).font_semibold().text_color(ink).child(name))
        .children(hidden || gone ? [] : hint(t, `nav:${place}`));
      return hidden || gone ? el : this.button(id, `nav:${place}`, el, `Show the ${name.toLowerCase()} of ${shared("chuggy.project")}`, () => openPlace(place));
    };
    return v_flex().id(`board-${a.address}-in-${row}`).relative().flex_none().w(gone ? 0 : width).h(CARD_HEIGHT).px(8).pb(1).gap(2).justify_center()
      .when(Boolean(gone), el => el.overflow_hidden()).rounded(11).bg(t.raised + "80").border_1().border_color(t.border)
      .children(slab(PLATED, a.address))
      .child(h_flex().relative().w_full().h(20).gap(6).items_center()
        .child(image("mods/chuggy-bar/logo.png").size(18).flex_none())
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(shared("chuggy.project") ?? "Chuggy")))
      .child(h_flex().relative().gap(4).children(PLACES.map(key)));
  }

  keyBlock(t, id, key, tip, act, face) {
    const block = div().id(id).flex_none().size(44)
      .child(image("mods/agent-board/concrete/divider.png").absolute().top(0).left(0).size(44))
      .child(face)
      .children(act ? hint(t, key) : []);
    return act ? this.button(id, key, block, tip, act) : block;
  }

  chipGrid(t, entry, hidden, row, width) {
    const { shown, more } = entry.chips ? chips() : { shown: [], more: 0 }, { agent: a, gone } = entry;
    // The block before them makes them cards, and those chips again.
    return h_flex().id(`board-${a.address}-in-${row}`).flex_none().w(gone ? 0 : width).h(CARD_HEIGHT).items_center().when(Boolean(gone), el => el.overflow_hidden())
      .child(this.ticketsBlock(t, `board-chips-in-${row}`, !tickets().length ? "No open tickets" : ticketsOpen() ? "Hide the tickets" : "Show the tickets", hidden || gone ? null : toggleTickets).relative().mr(4))
      .child(this.chipLines(t, shown, more, row, hidden || gone, "chip-more", "Show all the tickets", toggleTickets).flex_1().min_w(0));
  }

  // Small chips in two rows: down, then to the right. The last says how many more there are.
  chipLines(t, shown, more, row, off, moreKey, moreTip, showAll) {
    const chip = (id, color, text, review) => enamelled(h_flex().id(`board-${id}-in-${row}`).w(CHIP - 4).gap(2), color, SMALL)
      .children(review ? [div().relative().flex_none().text_size(11).line_height(1).child("🛂")] : [])
      .child(div().relative().text_size(13).font_bold().text_color(inkOn(color)).child(text));
    const button = (id, key, el, tip, act) => off ? el : this.button(`${id}-in-${row}`, key, el, tip, act);
    const drawn = [
      ...shown.map(x => button(`chip-${x.ticket}`, `ticket:${x.ticket}`, this.wiggle(chip(`chip-${x.ticket}`, x.color, String(x.ticket), inReview(x)), !off && chipNeedsYou(x))
        .children(off ? [] : hint(t, `ticket:${x.ticket}`)), [`#${x.ticket}`, x.title, x.state].join(" · "), () => openTicket(x.ticket))),
      ...(more > 0 ? [button(moreKey, moreKey, chip(moreKey, GREY, `+${more}`), moreTip, showAll)] : []),
    ];
    const line = from => h_flex().gap(4).children(drawn.filter((_, i) => i % 2 === from));
    return v_flex().h(CARD_HEIGHT).gap(4).child(line(0)).child(line(1));
  }

  // The next waiting agent after the focused one, wrapping.
  next() {
    const list = this.entries(theme());
    const at = list.findIndex(e => e.agent.focused);
    const target = [...list.slice(at + 1), ...list.slice(0, at + 1)].find(e => e.state.waiting && !e.agent.ticket);
    if (target) run("pane.focus", { pane: target.agent.pane });
  }

  helperBadge(t, helpers) {
    const urgent = helpers.find(h => h.state.loud);
    return div().id(`board-helpers-${helpers[0].address}`).flex_none().px(4).rounded(4).text_size(11)
      .text_color(urgent ? urgent.state.color : t.dim).hover(s => s.bg(t.hover)).cursor_pointer()
      .tooltip(urgent ? `A helper: ${urgent.state.label.toLowerCase()}` : "Helpers it started")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("terminal.peek", { terminal: (urgent ?? helpers[0]).address });
      })
      .child(`+${helpers.length}`);
  }

  mark(t, space, size) {
    const logo = logoOf(space), mist = size * 0.15;
    return div().relative().flex_none().size(size).child(logo
      ? image(logo).absolute().top(0).left(0).size(size).rounded(size / 5)
      : svg("mods/agent-board/paint/dot.svg").absolute().top(-mist).left(-mist).size(size + 2 * mist)
        .text_color(mix(spaceColor(t, space), t.background, 0.25)));
  }

  // Whatever you press goes down like a key, and comes up when you let go.
  press(key, cx) {
    this.pressed = { key, at: Date.now() };
    cx.notify();
  }

  release(cx) {
    const p = this.pressed;
    if (!p || p.up) return;
    p.up = true;
    cx.timer.after(Math.max(0, p.at + DOWN - Date.now()), cx => { if (this.pressed === p) { this.pressed = null; cx.notify(); } });
  }

  sunk(key) { return this.pressed?.key === key || shared("hints")?.pressed === key ? SINK : 0; }

  // Makes `el` such a key, `key` being its name among the hints: typing its letters
  // presses it too. What takes the click is around it and stays, or a click near
  // the top edge would miss as it goes down.
  button(id, key, el, tip, act, down = stop) {
    return div().id(`key-${id}`).relative().flex_none().cursor_pointer().tooltip(tip)
      .on_mouse_down("left", (e, cx) => { stop(e, cx); this.press(key, cx); down(e, cx); }).on_click(act)
      .child(el.relative().top(this.sunk(key)).transition("top", PRESS));
  }

  // A small concrete block with the space's mark on it. Clicking it hides or shows
  // the space's cards; while hidden, it says how many, and if one is waiting.
  wiggle(el, wanted) {
    return el.left(wanted && this.nudged ? WIGGLE.by : 0).spring("left", WIGGLE.spring);
  }

  // Under an epic's cards, of concrete as the agents' are. Where it lies is in `spots`.
  trayWell(t, { id, space, x, y, w, h }) {
    return ["left", "top", "width"].reduce((el, side) => el.transition(side, FOLD),
      div().id(`board-tray-${id}`).absolute().left(x).top(y).w(w).h(h).rounded(TRAY.radius).border_1().border_color(t.border).children(slab(CAST_TRAY, space)));
  }

  // Over them: the epic's train, number and title, and how many tickets it has. Clicking it folds them.
  trayHead(t, { id, x, y, w, space, name, epic, count, first, shut }) {
    const key = `space:${space}`, small = text => div().flex_none().text_size(11.5).text_color(mix(t.muted, t.foreground, 0.3)).child(text);
    const head = h_flex().id(`board-tray-line-${id}`).w_full().h(TRAY.lip).pl(5).pr(10).pt(2).gap(6).items_center().justify_between()
      // On a raised plate that fits it, as an agent's name is.
      .child(h_flex().relative().flex_initial().min_w(0).h(22).pl(epic ? 5 : 9).pr(9).gap(6).items_center().child(plate())
      .children(epic ? [image(epicScene(epic.number)).relative().flex_none().w(23).h(14).rounded(3),
        h_flex().flex_none().gap(3).items_center().child(svg("mods/chuggy-bar/icons/epics.svg").size(12).text_color(t.muted)).child(small(String(epic.number)))] : [])
      .child(div().flex_initial().min_w(0).truncate().text_size(12.5).line_height(1.4).font_semibold().text_color(t.foreground).child(name)))
      .child(small(first ? String(count) : "continued"))
      .children(first ? hint(t, key) : []);
    return ["left", "top", "width"].reduce((el, side) => el.transition(side, FOLD),
      div().id(`board-tray-head-${id}`).absolute().left(x).top(y).w(w).h(TRAY.lip))
      .child(this.button(`tray-${id}`, key, head, [`${shut ? "Show" : "Hide"} the tickets`, epic && `#${epic.number}`, name].filter(Boolean).join(" · "), () => toggleFold(space)).w_full());
  }

  // A folded epic's tickets, where its cards would be.
  trayChips(t, group, row, off) {
    const { shown, more } = foldedChips(group.filter(e => !e.gone).map(e => e.agent.ticket)), { space } = group[0].agent;
    return this.chipLines(t, shown, more, row, off, `more-${space}`, "Show the tickets", () => toggleFold(space));
  }

  separator(t, group, row) {
    const { space, space_name } = group[0].agent, hidden = folded(space);
    const waiting = group.find(e => e.state.waiting)?.state;
    const size = 44;
    const block = this.wiggle(div().id(`board-space-${space}-in-${row}`).relative(), hidden && group.some(needsYou)).size(size)
        .child(image("mods/agent-board/concrete/divider.png").absolute().top(0).left(0).size(size))
        .child(div().absolute().top(6).left(8).child(this.mark(t, space, 28)))
        .when(hidden, el => el.child(h_flex().absolute().right(-1).bottom(-1).h(17).min_w(17).px(4).gap(2).items_center().justify_center()
          .rounded(9).bg(t.background).border_1().border_color(waiting ? waiting.color : t.border)
          .text_size(10.5).font_bold().text_color(t.foreground)
          .children(waiting ? [waiting.emoji] : []).child(String(group.filter(e => !e.gone && isCard(e)).length))))
        .children(hint(t, `space:${space}`));
    return h_flex().w(BLOCK).h(CARD_HEIGHT).flex_none().items_center().justify_center().child(
      this.button(`space-${space}-in-${row}`, `space:${space}`, block, `${hidden ? "Show" : "Hide"} ${space_name} (${group.filter(isCard).length})`, () => toggleFold(space)));
  }

  // The title has the first line to itself; everything that changes is below it.
  // A ticket's card is the same, with its number for the callsign.
  card(t, entry, hidden, row, width) {
    if (entry.grid) return this.chipGrid(t, entry, hidden, row, width);
    if (entry.nav) return this.navCard(t, entry, hidden, row, width);
    const { agent: a, title, callsign, state, msg, helpers, gone } = entry;
    // Someone waiting shows how their last message ended: that is where the question is.
    const ending = state.waiting && entry.said;
    const tint = state.loud && !a.ticket ? state.color : null;
    const ticket = Boolean(a.ticket || a.mod === "chuggy-ticket"), escalated = a.ticket && state.loud;
    const raised = () => conductor(a) ? [] : [plate()];
    const sign = () => div().flex_none().font_bold().text_color(mix(t.muted, t.foreground, 0.5)).child(entry.folder ?? pretty(callsign));
    const card =
      this.wiggle(h_flex().id(`board-${a.address}-in-${row}`).relative(), needsYou(entry))
        .w(gone ? 0 : width).opacity(gone ? 0 : 1).transition("width", gone ? LEAVE : 1).transition("opacity", gone ? LEAVE : 1)
        .when(Boolean(gone), el => el.overflow_hidden()).flex_none().h(CARD_HEIGHT).pl(8).pr(8).gap(7).rounded(11).items_center()
        .bg(tint ? tint + "2b" : a.focused ? t.selected : t.raised + "80")
        .border_1().border_color(tint ? tint + "80" : t.border)
        .when(!hidden, el => el.hover(s => s.border_color(t.muted)))
        .children(slab(ticket ? PLATED : conductor(a) ? FELT : CONCRETE, a.address))
        .when(Boolean(tint), el => el.child(div().absolute().top(0).left(0).size_full().rounded(10).bg(tint + "38")))
        .when(Boolean(escalated), el => el.child(div().absolute().top(9).bottom(9).left(1).w(3).rounded(2).bg(state.color)))
        .child(ticket ? this.ticketFace(t, entry, hidden) : v_flex().flex_1().min_w(0).gap(2)
          // The logo and the name, on a raised plate that fits them, and the status on its own.
          .child(h_flex().w_full().min_w(0).gap(6).items_center().justify_between().child(
            h_flex().relative().flex_initial().min_w(0).h(PLATE).pl(7).pr(11).gap(7).items_center()
              .children(raised())
              .child(conductor(a) ? image("my-icons/conductor.svg").size(LOGO).flex_none() : this.mark(t, entry.logo ?? a.space, LOGO))
              .child(div().flex_initial().min_w(0).truncate().text_size(14).line_height(1.4).font_semibold().text_color(t.foreground).child(title)))
            .children(this.flaps && conductor(a) && title === shared("chuggy.project") ? [div().flex_1(), this.flaps.draw().mr(9)] : []).child(
            h_flex().relative().size(PLATE).flex_none().items_center().justify_center().text_size(LOGO - 1)
              .children(raised())
              .child(state.icon ? svg(state.icon).size(LOGO - 2).text_color(state.color) : state.emoji || div().text_size(state.small ? 13 : 17).text_color(t.muted).opacity(state.small ? 0.8 : 0.5).child(state.glyph ?? "☾"))))
          .child(h_flex().relative().gap(7).items_center().min_w(0).pl(1).text_size(11.5).text_color(t.muted)
            .child(sign())
            .child(ending
              ? div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis_start().child(ending)
              : div().flex_1().min_w(0).truncate().child(msg))
            .when(helpers.length > 0, el => el.child(this.helperBadge(t, helpers)))
            .child(h_flex().w(PLATE).flex_none().justify_center().child(a.since ? age(a.since) : "")) // under the status
            .children(hidden || gone ? [] : hint(t, keyOf(a), sign()))));
    return hidden ? card : this.button(`${a.address}-in-${row}`, keyOf(a), card,
      [callsign ? pretty(callsign) : entry.folder, title, a.cwd, a.space_name, state.label, ending || msg, conductor(a) && title === shared("chuggy.project") && this.running().map(x => `#${x.ticket}`).join(" ")].filter(Boolean).join(" · "),
      () => { if (a.ticket) openTicket(a.ticket.ticket); else if (!this.floating()) run("pane.focus", { pane: a.pane }); },
      a.ticket ? stop : (e, cx) => this.take(e, a, cx));
  }

  // What a conductor has started and is not done, by epic.
  running() { return tickets().filter(x => x.conducted); }

  // As a row of Chuggy's ticket list: the title, then the number, the age and the state.
  ticketFace(t, { agent: a, title, state, msg, folder, gone }, hidden) {
    const number = () => h_flex().flex_none().gap(4).items_center().text_color(t.muted)
      .child(svg("mods/chuggy-bar/icons/tickets.svg").size(14).text_color(t.muted))
      .child(div().text_size(14).font_semibold().child(folder.slice(1)));
    return v_flex().relative().flex_1().min_w(0).pl(5).gap(3)
      .child(div().w_full().min_w(0).truncate().text_size(14).line_height(1.4).font_medium().text_color(t.foreground).child(title))
      .child(h_flex().relative().w_full().h(CHIP_HEIGHT).gap(8).items_center().text_size(11.5).text_color(t.muted)
        .child(folder ? number() : svg(state.icon).size(16).text_color(t.muted))
        .child(div().flex_1().min_w(0).text_right().child(a.since ? age(a.since) : ""))
        .children(msg ? [stateChip(state)] : [])
        .children(hidden || gone ? [] : hint(t, keyOf(a), folder ? number() : undefined)));
  }

  // Give each new space the least used color. (Herdr's sidebar does this when shown.)
  colorSpaces() {
    if (checking()) return;
    const saved = shared("space.colors") ?? {}, colors = { ...saved };
    const uses = color => spaces().filter(s => colors[s.id] === color).length;
    for (const s of spaces()) {
      colors[s.id] ??= SPACE_COLORS.reduce((best, color) => uses(color) < uses(best) ? color : best);
    }
    if (Object.keys(colors).length > Object.keys(saved).length) setShared("space.colors", colors);
  }

  // Give a callsign to each agent that has none yet.
  assign() {
    if (checking()) return;
    const known = callsigns();
    for (const a of agents()) {
      if (known.has(a.address) || this.naming.has(a.address)) continue;
      const name = pick(a.address, new Set([...known.values(), ...this.naming.values()]));
      this.naming.set(a.address, name);
      hc(["label", a.address, `callsign=${name}`])
        .then(r => { if (r.code !== 0) throw new Error(r.stderr); })
        .catch(e => console.error(`callsign for ${a.address}: ${e?.message ?? e}`));
    }
  }

  // Dragging a card moves its tab within its space, and with it the cards of any other
  // panes in that tab. `grab` lasts from the press until Herdr has the new order.
  take(e, a, cx) {
    stop(e, cx);
    const box = this.boxes?.get(a.address);
    if (!box) return;
    this.grab = { address: a.address, space: a.space, tab: a.tab, from: e.position, box, x: box.x, y: box.y };
    cx.notify();
  }

  // How high the rows can be together.
  fits() { return Math.min(MAX_ROWS * ROW, Math.floor(globalThis.window.viewport_size().height * SHARE)); }

  floating() { return Boolean(this.grab?.moved && !this.grab.landed); }

  dragTo(e, cx) {
    const g = this.grab;
    if (!g || g.dropped) return;
    if (e.pressed_button !== "left") return this.drop(cx); // let go outside the window
    const zoom = settings().zoom ?? 1, dx = (e.position.x - g.from.x) / zoom, dy = (e.position.y - g.from.y) / zoom;
    if (!g.moved && Math.hypot(dx, dy) < DRAG_FROM) return;
    g.moved = true;
    this.pressed = null; // it is lifted instead
    g.x = g.box.x + dx;
    g.y = g.box.y + dy;
    this.arrange(g);
    cx.notify();
  }

  // Put its tab where the card is nearest to a place it can have.
  arrange(g) {
    const cards = this.last.filter(e => !e.gone && isCard(e) && e.agent.space === g.space).map(e => e.agent);
    const places = cards.map(a => this.boxes.get(a.address));
    const rest = cards.filter(a => a.tab !== g.tab), mine = cards.filter(a => a.tab === g.tab);
    const at = mine.findIndex(a => a.address === g.address);
    if (at < 0 || places.includes(undefined)) return;
    let best = null;
    for (let i = 0; i <= rest.length; i++) {
      if (i && i < rest.length && rest[i - 1].tab === rest[i].tab) continue; // not inside a tab
      const far = Math.hypot(places[i + at].x - g.x, places[i + at].y - g.y);
      if (!best || far < best.far) best = { far, i };
    }
    const grid = this.boxes.get(`chips:${g.space}`); // over its tickets is after its last card
    if (grid && Math.hypot(grid.x - g.x, grid.y - g.y) < best.far) best.i = rest.length;
    g.order = [...rest.slice(0, best.i), ...mine, ...rest.slice(best.i)].map(a => a.address);
    g.after = rest[best.i - 1]?.tab;
    g.before = rest[best.i]?.tab;
  }

  drop(cx) {
    const g = this.grab;
    if (!g || g.dropped) return;
    if (!g.moved) { this.grab = null; return cx.notify(); }
    g.dropped = true;
    const tabs = spaces().find(s => s.id === g.space)?.tabs.map(tab => tab.id) ?? [], others = tabs.filter(id => id !== g.tab);
    const index = g.before ? others.indexOf(g.before) : others.indexOf(g.after) + 1;
    if (index >= 0 && tabs.includes(g.tab) && tabs[index] !== g.tab) run("tab.move", { id: g.tab, index: index + 1 });
    cx.timer.after(FOLD.duration + 40, cx => { g.landed = true; cx.notify(); });
    cx.timer.after(1500, cx => { if (this.grab === g) { this.grab = null; cx.notify(); } });
    cx.notify();
  }

  // The entries, in the order a drag gives them.
  dragged(entries) {
    const { order, space } = this.grab ?? {};
    if (!order) return entries;
    const rank = e => { const i = order.indexOf(e.agent.address); return i < 0 ? order.length : i; };
    const sorted = entries.filter(e => e.agent.space === space).sort((a, b) => rank(a) - rank(b));
    return entries.map(e => e.agent.space === space ? sorted.shift() : e);
  }

  // The entries, with those that just closed still in their places for a moment.
  withLeaving(entries, cx) {
    const open = new Set(entries.map(e => e.agent.address)), all = [...entries];
    this.leaving ??= new Map();
    (this.last ?? []).forEach((e, i, last) => {
      const { address } = e.agent;
      if (open.has(address)) return this.leaving.delete(address);
      if (!this.leaving.has(address)) {
        this.leaving.set(address, 1);
        const next = (from, to, ms) => cx.timer.after(ms, cx => {
          if (this.leaving.get(address) !== from) return; // it is back
          this.leaving.set(address, to);
          cx.notify();
        });
        next(1, 2, LEAVE.duration + 20);
        next(2, 3, LEAVE.duration + FOLD.duration + 60);
      }
      const gone = this.leaving.get(address);
      if (gone === 3) return this.leaving.delete(address);
      const before = all.findIndex(x => x.agent.address === last[i - 1]?.agent.address);
      all.splice(before + 1, 0, { ...e, gone, agent: { ...e.agent, focused: false } });
    });
    return this.last = all;
  }

  // Each space's block, then its cards, in rows. A drawer is a space's cards in one
  // row, as the rows fill with nothing hidden; `home` is that row. A drawer goes in the
  // last row with room for all of it, so hiding cards lets later drawers move up whole.
  // Places depend only on what comes before and on a drawer's size when open, so a
  // clicked block stays.
  place(entries, many) {
    this.width = this.scroll.viewport_size().width - 2 * EDGE;
    const width = this.width > 0 ? this.width : 1600, end = width - 2 * SHIFT; // so a full row, centered, can still be staggered
    const w = Math.max(160, Math.floor((end - 2 * (APART + BLOCK)) / PER_ROW)); // room for two blocks a row
    this.cardWidth = w;
    // The tickets are as wide as their chips need, up to a row.
    const most = Math.max(1, Math.min(CHIP_COLUMNS, Math.floor((end - APART - BLOCK - 6) / CHIP)));
    // What the block of open tickets takes along: the first card of the first epic.
    const first = ticketsOpen() ? entries.find(e => e.agent.ticket && e.gone !== 2) : null;
    const along = first ? TRAY.lead + w : 0;
    const size = e => e.nav ? NAV : e.grid ? BLOCK + (along ? 0 : Math.min(most, Math.ceil(e.chips / 2)) * CHIP + 2) : w;
    const sum = list => list.reduce((sum, e) => sum + size(e), 0), counted = list => list.filter(isCard).length;
    const drawers = [];
    // Down to one space, as soon as the last card of the other is gone: no blocks. An epic always has one.
    const lone = new Set(entries.filter(e => e.gone !== 2 && !e.agent.ticket).map(e => e.agent.space)).size < 2;
    let home = 0, cards = 0, used = 0, widest = 0;
    const fit = (more, count = 1) => {
      if (!used || cards + count <= PER_ROW && used + more <= end) return;
      home++; cards = 0; used = 0;
    };
    for (const group of Object.values(Object.groupBy(entries, e => e.agent.space))) {
      const space = group[0].agent.space, bare = lone && !isEpic(space), tray = isEpic(space), apart = drawers.at(-1)?.tray && !tray ? APART + TRAY.foot : APART, hidden = many && !bare && folded(space);
      let drawer = null;
      if (many) {
        const block = bare || group.every(e => e.gone === 2) ? 0 : tray ? TRAY.lead : apart + BLOCK;
        if (block) fit(block + w); // a block stays with its first card
        drawers.push(drawer = { space, home, hidden, tray, group, block: block && tray && hidden ? block + Math.min(TRAY.shut, w) : block, apart, cards: [] });
        used += block;
      }
      // A folded epic takes just its tray. It stays where it is when it opens, as it only goes where its
      // first card fits too; the row is as wide as with its cards, so that nothing else moves sideways.
      if (tray && hidden) {
        const there = Math.min(counted(group.filter(e => e.gone !== 2)), PER_ROW - cards, Math.floor((end - used + TRAY.lead) / w));
        widest = Math.max(widest, used + there * w + shift(home));
        used += drawer.block - TRAY.lead;
        drawer.cards.push(...group);
        continue;
      }
      for (const e of group) {
        if (e.gone !== 2) fit(size(e) + (e.grid ? along : 0), isCard(e) || e.grid && along ? 1 : 0);
        if (drawer?.home !== home) drawers.push(drawer = { space, home, hidden, tray, group: null, block: 0, cards: [] });
        drawer.cards.push(e);
        if (e.gone === 2) continue;
        cards += counted([e]); used += size(e);
        widest = Math.max(widest, used + shift(home));
      }
    }
    // The rows are centered together, as they are with nothing folded, so folding moves none.
    // While tickets are open they stay where they were, or as near as leaves room for all.
    const middle = Math.max(0, Math.floor((width - widest) / 2));
    if (!entries.some(e => e.agent.ticket && e.gone !== 2)) this.shutPad = middle;
    const pad = ticketsOpen() ? Math.max(0, Math.min(this.shutPad ?? middle, width - widest)) : this.shutPad ?? middle;
    let row = 0;
    cards = 0; used = 0;
    for (const d of drawers) {
      d.id = `${d.space}-${d.tray ? drawers.filter(x => x.space === d.space).indexOf(d) : d.home}`;
      d.count = d.cards.filter(e => e.gone !== 2).length;
      const there = d.cards.filter(e => e.gone !== 2), count = counted(there);
      d.full = sum(there);
      d.all = sum(d.cards);
      d.row = null; // hidden, with no block to show
      if (d.hidden && !d.group) continue;
      const block = d.tray && d.group ? TRAY.lead : d.block, next = there.some(e => e.grid) ? along : 0, abreast = (d.tray && d.hidden ? 1 : count) + (next ? 1 : 0);
      if (used && (abreast && cards + abreast > PER_ROW || used + block + (d.tray && d.hidden ? w : d.full) + next > Math.min(end, width - pad - shift(row)))) { row++; cards = 0; used = 0; }
      d.row = row;
      used += d.block + (d.hidden ? 0 : d.full);
      cards += d.hidden ? 0 : count;
    }
    // Rows with an epic in them are higher; `tops` has the bottom of the last one too.
    const tall = Array.from({ length: home + 1 }, (_, r) => drawers.some(d => d.tray && d.row === r && d.count));
    const tops = [4];
    for (let r = 0; r <= row; r++) tops.push(tops[r] + ROW + (tall[r] ? TRAY.lip + TRAY.foot : 0));
    return { drawers, w, size, sum, most, pad, tall, tops, rows: home + 1, shown: row + 1 };
  }

  // Where each drawer was before the last change, for it to slide shut there.
  before(drawers) {
    const now = new Map(drawers.map(d => [d.id, d.row]));
    if (drawers.some(d => this.now?.get(d.id) !== d.row)) { this.was = this.now; this.now = now; }
    return this.was ?? now;
  }

  // Everything here is placed from the top of the first row, however far they are scrolled.
  // What to light: the focused agent's card, and those that need you. While a space is
  // hidden, its block stands for its cards.
  spots(drawers, { size, sum, most, pad, tall, tops }, home, colorOf) {
    const sheets = new Map();
    const x = {}, calls = [], trays = [], g = this.floating() ? this.grab : null;
    this.boxes = new Map();
    let card = null, block = null;
    const entriesIn = space => this.last.filter(e => e.agent.space === space && !e.gone).length;
    const here = hereTicket(), { address, space } = this.last.find(e => e.agent.focused)?.agent ?? (here === null ? {} : { space: home });
    for (const d of drawers) {
      if (d.row === null) continue;
      const left = x[d.row] ?? EDGE + pad + shift(d.row), top = tops[d.row] + (d.tray ? TRAY.lip : 0), high = CARD_HEIGHT + (tall[d.row] ? TRAY.lip + TRAY.foot : 0);
      const cards = left + d.block;
      if (d.tray && d.count) {
        const { agent } = d.cards[0], from = d.group ? left + TRAY.lead : left, to = cards + (d.hidden ? 0 : d.full);
        const box = { x: from - 1, y: tops[d.row] + ABOVE, w: to - from + 2, h: high, radius: TRAY.radius, moves: FOLD, color: colorOf(d.space), sunk: 0 };
        trays.push({ ...box, id: d.id, space: d.space, name: agent.space_name, epic: agent.ticket.epic, first: Boolean(d.group), shut: d.hidden,
          count: entriesIn(d.space) });
        if (d.hidden) {
          const open = d.group.filter(e => !e.gone).map(e => e.agent.ticket), { shown } = foldedChips(open);
          shown.forEach(({ ticket, waiting }, n) => {
            const at = { ...box, x: from + 3 + Math.floor(n / 2) * CHIP, y: top + ABOVE + (n % 2) * (CARD_HEIGHT + 4) / 2, w: CHIP - 4, h: SMALL,
              radius: 5.6, sunk: this.sunk(`ticket:${ticket}`), of: `chip:${ticket}` };
            if (ticket === here) card = at;
            else if (waiting) calls.push(at);
          });
          if (d.space === space) block = { ...box, of: address };
          else if (open.some(x => chipNeedsYou(x) && !shown.includes(x))) calls.push({ ...box, of: d.space });
        }
      } else if (d.block) {
        const box = { x: left + d.apart + 2, y: top + ABOVE + 8, w: 44, h: 41, radius: 8, moves: FOLD, color: colorOf(d.space), sunk: this.sunk(`space:${d.space}`) };
        if (d.space === space) block = { ...box, of: address };
        else if (d.hidden && d.group.some(needsYou)) calls.push({ ...box, of: d.space });
      }
      // What the sheet under the space goes around, as it is drawn.
      // The project's is as high as its trays in their rows.
      const owner = d.tray ? home : d.space, items = sheets.get(owner) ?? [], y = tops[d.row] + ABOVE, full = owner === home && tall[d.row];
      const item = (x, w, y0, h, r, low = false) => items.push(full ? { row: d.row, x0: x, x1: x + w, y0: y, y1: y + high, r: TRAY.radius, low: false } : { row: d.row, x0: x, x1: x + w, y0, y1: y0 + h, r, low });
      if (d.tray) { if (d.count) item(trays.at(-1).x, trays.at(-1).w, y, high, TRAY.radius); }
      else if (d.block) item(left + d.apart + 4, 40, y + 9, 42, 9, true);
      sheets.set(owner, items);
      if (!d.hidden) d.cards.filter(e => e.gone !== 2).forEach((e, i, there) => {
        const x = cards + sum(there.slice(0, i)) + 3;
        if (e.grid) {
          const n = Math.min(e.chips, 2 * most), pairs = Math.floor(n / 2);
          item(x + 2, 40, y + 9, 42, 9, true);
          if (pairs) item(x + BLOCK, pairs * CHIP - 4, y, CARD_HEIGHT, 7);
          if (n % 2) item(x + BLOCK + pairs * CHIP, CHIP - 4, y, (CARD_HEIGHT - 4) / 2, 7, true);
        } else if (!d.tray) item(x, size(e) - 6, y, CARD_HEIGHT, 11);
        if (e.chips) chips().shown.forEach(({ ticket, waiting }, n) => {
          const at = { x: x + BLOCK + Math.floor(n / 2) * CHIP, y: top + ABOVE + (n % 2) * (CARD_HEIGHT + 4) / 2, w: CHIP - 4, h: SMALL,
            radius: 5.6, moves: FOLD, color: colorOf(d.space), sunk: this.sunk(`ticket:${ticket}`), of: `chip:${ticket}` };
          if (ticket === here) card = at;
          else if (waiting && !e.gone) calls.push(at);
        });
        const box = { x: cards + sum(there.slice(0, i)) + 3, y: top + ABOVE, w: size(e) - 6, h: CARD_HEIGHT, radius: 11, moves: FOLD, color: colorOf(d.space), sunk: this.sunk(keyOf(e.agent)), of: e.agent.address };
        this.boxes.set(box.of, { ...box });
        if (g?.address === box.of && !g.dropped) Object.assign(box, { x: g.x, y: g.y, moves: 1 });
        if (box.of === address) card = box;
        else if (needsYou(e)) calls.push(box);
      });
      x[d.row] = cards + (d.hidden ? 0 : d.full);
    }
    return { spot: card ?? block, calls, sheets, trays };
  }

  // Changes when you go to another space, tab or agent.
  whereabouts() {
    const space = spaces().find(s => s.active);
    return [space?.id, space?.tabs.find(tab => tab.active)?.id, sessions().find(a => a.focused)?.address].join();
  }

  // The background takes the colors of the space you are in.
  colors(t) {
    const space = spaces().find(s => s.active)?.id, hues = logoHues(space);
    return palette(hues.length ? hues : [hueOf(spaceColor(t, space))]);
  }

  render(cx) {
    const t = theme();
    const entries = this.entries(t);
    setAgentOrder(entries.filter(e => !e.agent.plain).map(e => e.agent.address));
    if (!this.over) {
      if (!this.looking) {
        this.looking = true;
        cx.timer.after(0, findLogos);
        cx.timer.every(LOGOS_MS, findLogos);
      }
      this.room(); // drawn again when it changes
      cx.timer.after(0, cx => { this.settle(cx); this.assign(); this.colorSpaces(); });
      return div().size_full();
    }
    if (!isOpen()) this.drag = null;
    if (isOpen() && entries.some(e => conductor(e.agent))) this.flaps.show(this.running(), cx);
    const home = projectSpace();
    const cards = this.withLeaving(this.dragged(entries), cx), many = new Set(cards.map(e => e.agent.space)).size > 1;
    const placed = this.place(cards, many), { drawers, rows, size, sum, most, pad, tall, tops, shown } = placed, was = this.before(drawers);
    this.most = this.fits();
    // As many whole rows as there is room for, the rest to scroll.
    const seen = tops.findLastIndex(bottom => bottom - 4 <= this.most), height = tops[Math.max(1, seen)] + 4;
    this.height = height;
    // Of a space's sheet, which is around its tickets too, and of the light under its cards.
    const colorOf = space => mix(spaceColor(t, isEpic(space) ? home : space), "#d08a45", 0.2);
    const { spot: at, calls, sheets, trays } = this.ready ? this.spots(drawers, placed, home, colorOf) : { spot: null, calls: [], sheets: new Map(), trays: [] };
    const active = spaces().find(s => s.active)?.id;
    const held = [...sheets].map(([id, items]) => ({ id, items, here: id === active, color: colorOf(id) })).filter(x => x.items.length);
    const wraps = this.wraps.draw(cx, held);
    // When the card you are on comes back, its light waits until it is in place.
    if (at && !this.lit) cx.timer.after(FOLD.duration + 20, cx => { this.lit = Date.now(); cx.notify(); });
    if (!at) this.lit = null;
    const spot = this.lit ? at : null;
    // The card being dragged, over the others; its own place stays empty until it lands.
    const float = this.floating() && this.boxes?.has(this.grab.address) ? this.grab : null;
    const lifted = float && { ...this.boxes.get(float.address), ...(float.dropped ? {} : { x: float.x, y: float.y }) };
    if (lifted) lifted.y -= this.scroll.offset().y; // it is drawn over the rows, not among them
    this.content = tops.at(-1) + 4;
    // For hints: links under the bar get none.
    const bottom = (window()?.fullscreen ? 0 : stripHeight()) + height;
    if (shared("agent-bar.bottom") !== bottom) cx.timer.after(0, () => setShared("agent-bar.bottom", bottom));
    // For hints too: how many columns of tickets there is room for.
    if (chipColumns() !== most) cx.timer.after(0, () => setShared("agent-bar.chip-columns", most));
    // For a mod's window with no terminal beside it, to start below the bar.
    const covers = isOpen() && !terminalShown() ? height : 0;
    if (shared("top-bar.covers") !== covers) cx.timer.after(0, () => setShared("top-bar.covers", covers));
    if (this.tickets !== ticketsOpen()) {
      if (this.tickets !== undefined) { this.turned = Date.now(); cx.timer.after(FOLD.duration + 60, cx => cx.notify()); }
      this.tickets = ticketsOpen();
    }
    const turning = Date.now() - (this.turned ?? 0) < FOLD.duration + 50;
    // Where things go is animated once the bar has been measured.
    const moving = (el, ...properties) => this.ready ? properties.reduce((el, p) => el.transition(p, FOLD), el) : el;
    return moving(div().id("board-frame").relative().w_full().h(height).overflow_hidden()
      .on_scroll_wheel((e, cx) => this.swipe(e, cx)), "height").child(
      h_flex().id("board-bar").absolute().left(0).w_full().h_full()
        .top(this.ready && isOpen() ? this.drag?.by ?? 0 : -height).transition("top", this.drag ? 1 : { duration: SLIDE_MS, easing: "ease-out" })
        .bg(t.chrome).on_mouse_down("left", (e, cx) => { stop(e, cx); this.flow.hold(cx); })
        .on_window_mouse_up("left", (_e, cx) => { this.flow.release(cx); this.release(cx); this.drop(cx); })
        .when(Boolean(this.grab && !this.grab.dropped || this.pressed), el => el.on_window_mouse_move((e, cx) => {
          if (e.pressed_button !== "left") this.release(cx); // let go outside the window
          this.dragTo(e, cx);
        }))
        .when(Boolean(float), el => el.cursor_grabbing()).items_start().text_size(12.5)
        .child(this.flow.draw(cx, this.colors(t), this.whereabouts()))
        .child(v_flex().id("board-rows").relative().flex_1().min_w(0).h_full().px(EDGE).py(4).overflow_y_scroll().track_scroll(this.scroll)
          // Behind the cards, and scrolled with them.
          .child(div().absolute().top(0).left(0).w_full().h(this.content).overflow_hidden().child(wraps).children(trays.map(tray => this.trayWell(t, tray))).children(this.flow.lights(spot, calls, panes(held))))
          .when(!cards.length, el => el.child(div().px(8).py(9).text_size(12).text_color(t.dim).child("Nothing open.")))
          // Only widths move, and the layout carries the rest of the row. A drawer has a slot
          // in every row it can be in (ids must differ, or they share an animation), and slides shut in one and open in another. Its cards
          // hang from its right end, so they slide behind what is before them at full size.
          .children(Array.from({ length: rows }, (_, r) => { const high = ROW + (tall[r] ? TRAY.lip + TRAY.foot : 0); return moving(
            h_flex().id(`board-row-${r}`).h(r < shown ? high : 0).flex_none().items_start().overflow_hidden(), "height")
            .child(moving(div().id(`board-pad-${r}`).flex_none().h(high).w(pad + shift(r)), "width"))
            .children(drawers.filter(d => r <= d.home).flatMap(d => {
              const here = d.row === r, drawn = here || was.get(d.id) === r, open = here && !d.hidden;
              const slot = (name, width) => moving(div().id(`board-${name}-${d.id}-in-${r}`).relative().flex_none().w(width).h(high).overflow_hidden(), "width");
              return [
                ...(d.group ? [slot("block", here ? d.block : 0)
                  .children(drawn ? [d.tray
                    ? div().absolute().top(ABOVE + TRAY.lip).left(TRAY.lead + 3).child(this.trayChips(t, d.group, r, !here || !d.hidden)).opacity(d.hidden ? 1 : 0)
                    : div().absolute().top(ABOVE).right(0).child(this.separator(t, d.group, r))] : [])] : []),
                slot("drawer", open ? d.full : 0).children(drawn ? [
                  // While a gap closes, or tickets open or close, what is before it stays.
                  (d.count < d.cards.length || turning ? div().left(0).w(d.all) : div().right(0).w(d.full)).absolute().top(d.tray ? TRAY.lip : 0).h(ROW)
                    .children(d.cards.map((e, i) => moving(h_flex().id(`board-place-${e.agent.address}-in-${r}`).absolute().top(0)
                      .left(sum(d.cards.slice(0, i).filter(e => e.gone !== 2))), "left").w(size(e)).h(ROW).justify_center().py(ABOVE)
                      .when(e.agent.address === float?.address, el => el.opacity(0)).child(this.card(t, e, !open, r, size(e) - 6))))] : []),
              ];
            })); }))
          .children(trays.map(tray => this.trayHead(t, tray))))
        .children(float && lifted ? [["left", "top"].reduce((el, side) => el.transition(side, float.dropped ? FOLD : 1),
          div().id("board-float").absolute().left(lifted.x).top(lifted.y).w(lifted.w).h(lifted.h).rounded(11).shadow_lg())
          .child(this.card(t, cards.find(e => e.agent.address === float.address), true, "float", w - 6))] : []));
  }
}
