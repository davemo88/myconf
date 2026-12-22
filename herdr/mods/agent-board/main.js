// A bar along the top of the window with every open agent, its callsign and its
// status, in space/tab order. Agents never move or hide when a status changes.
// It is an overlay that slides over the terminal, which therefore never resizes;
// the copy in the layout is only the strip above, and opens and closes it.
// Rows hold up to four, every other one nudged right; a block with
// its logo or color comes before each space's first agent, and at the front of its cards.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { ScrollHandle } from "gpui-base";
import { agents, checking, closeOverlay, hc, layout, nextCommand, openOverlay, props, run, setAgentOrder, setShared, shared, spaces, terminals, theme, window } from "herdr";
import { callsigns, hash, pick, pretty } from "./callsign.js";
import { findLogos, logoHues, logoOf } from "./logos.js";
import { ninePatch } from "./nine.js";
import { Flow } from "./flow.js";
import { hueOf, palette } from "./palette.js";
import { hint, mix } from "./hint.js";

const PER_ROW = 4;
const CARD_HEIGHT = 60;
const ROW = CARD_HEIGHT + 6;
const MAX_ROWS = 5; // then it scrolls
const EDGE = 8;
const SHIFT = 28;
const SLIDE_MS = 200;
const BLOCK = 48, FOLD = { duration: 260, easing: "ease-in-out" }, PRESS = { duration: 70, easing: "ease-out" };
const PLATE = 34; // the height of the name, and of the block with the logo before it
const LOGO = 20, LOGOS_MS = 5000; // its size, and how often to look for new ones
// The strip above the terminal: a margin, or room for the window buttons.
const stripHeight = () => window()?.platform === "macos" && !window().fullscreen ? 34 : 8;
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
// A photo of cast concrete, filling a card. Images clip to
// square corners, so the rounded ends are in the pictures: a long left piece,
// cut to fit, and a right end.
const SLABS = 4, SLAB = 900, SLAB_END = 60;

function concrete(address) {
  const piece = side => image(`mods/agent-board/concrete/photo-${Math.abs(hash(address) >> 3) % SLABS}-${side}.png`);
  const height = CARD_HEIGHT - 2;
  return [
    div().absolute().top(0).left(0).right(SLAB_END).h(height).overflow_hidden()
      .child(piece("l").absolute().top(0).left(0).w(SLAB).h(height)),
    piece("r").absolute().top(0).right(0).w(SLAB_END).h(height),
  ];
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

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// Titles can start with the program's own status glyph ("✳ Fix login").
const clean = s => (s ?? "").replace(/^[^\p{L}\p{N}~/([]+/u, "").trim();
const oneLine = s => (s ?? "").replace(/\s+/g, " ").trim();

// Spaces whose cards are hidden, by id; their block stays, to bring them back.
const folded = space => Boolean(shared("agent-bar.folded")?.[space]);
function toggleFold(space) {
  const { [space]: was, ...others } = shared("agent-bar.folded") ?? {};
  const open = new Set(spaces().map(s => s.id));
  const kept = Object.fromEntries(Object.entries(others).filter(([id]) => open.has(id)));
  setShared("agent-bar.folded", was ? kept : { ...kept, [space]: true });
}
const stop = (_e, cx) => cx.stop_propagation();

export default class AgentBoard extends View {
  init(_props, cx) {
    cx.timer.every(5000, cx => { if (window()?.visible && agents().length) cx.notify(); }); // ages, and the light's colors
    this.over = Boolean(props()?.over);
    if (this.over) {
      // Drawn once above the edge first, so there is something to slide from.
      this.ready = false;
      this.flow = new Flow();
      this.scroll = ScrollHandle.new();
      cx.timer.every(500, cx => { if (window()?.visible && this.scroll.viewport_size().width !== this.width) cx.notify(); });
      cx.timer.after(30, cx => { this.ready = true; cx.notify(); });
      return;
    }
    this.naming = new Map(); // picked, but maybe not on the terminal yet
    cx.timer.every(30000, () => this.naming.clear()); // retry any that failed
    if (checking()) return;
    if (shared("agent-bar.overlay")) closeOverlay(shared("agent-bar.overlay")); // from before a reload
    setShared("agent-bar.overlay", null);
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "next") this.next();
        else if (command === "toggle") this.toggle(cx);
        else if (command === "fold") toggleFold(spaces().find(x => x.active)?.id);
      }
    });
  }

  toggle(cx) {
    const open = !isOpen();
    setShared("agent-bar", { open });
    if (open) this.show();
    else cx.timer.after(SLIDE_MS + 50, () => { if (!isOpen()) this.hide(); });
    // Hints come and go with it. The command closes them when they are already up.
    if (open !== Boolean(shared("hints"))) run("mod.open", { name: "hints" });
  }

  show() {
    if (this.overlay) return;
    this.top = window()?.fullscreen ? 0 : stripHeight();
    this.overlay = openOverlay({ mod: "agent-board", props: { over: true }, kind: "window", frame: "none",
      at: { x: 0, y: this.top }, width: 1 });
    setShared("agent-bar.overlay", this.overlay);
  }

  hide() {
    if (this.overlay) closeOverlay(this.overlay);
    this.overlay = null;
    setShared("agent-bar.overlay", null);
  }

  // Keep the strip and the bar's place right as the window enters or leaves full screen.
  settle() {
    if (checking() || !window()) return;
    const strip = findNode(layout(), "agent-bar");
    if (strip && strip.size?.px !== stripHeight()) run("layout.resize", { id: "agent-bar", px: stripHeight() });
    if (this.overlay && this.top !== (window().fullscreen ? 0 : stripHeight())) this.hide();
    if (isOpen()) this.show();
  }

  entries(t) {
    const all = terminals();
    const reports = new Map(all.map(x => [x.address, x.report]));
    const names = new Map(spaces().flatMap(s => s.tabs).filter(tab => tab.named).map(tab => [tab.id, tab.name]));
    const list = agents(), signs = callsigns();
    const shown = new Set(list.map(a => a.address));
    const helpersOf = address => all
      .filter(x => x.parent === address && x.state === "live" && !shown.has(x.address))
      .flatMap(x => [x, ...helpersOf(x.address)]);
    return list.map(a => ({
      agent: a,
      callsign: signs.get(a.address) ?? "",
      title: a.pane_name || names.get(a.tab) || clean(a.title) || a.program.name,
      state: stateOf(t, a.status, reports.get(a.address)),
      msg: oneLine(reports.get(a.address)?.msg),
      helpers: helpersOf(a.address).map(x => ({ address: x.address, state: stateOf(t, x.status, x.report) })),
    }));
  }

  // The next waiting agent after the focused one, wrapping.
  next() {
    const list = this.entries(theme());
    const at = list.findIndex(e => e.agent.focused);
    const target = [...list.slice(at + 1), ...list.slice(0, at + 1)].find(e => e.state.waiting);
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

  // How many wait on you, by kind; click for the next one.
  counts(t, counts) {
    return v_flex().id("board-next").flex_none().px(5).rounded(6).cursor_pointer()
      .text_size(11).line_height("14px").hover(s => s.bg(t.hover))
      .tooltip("Go to the next one waiting on you").on_mouse_down("left", stop).on_click(() => this.next())
      .children(counts.map(([emoji, n]) => div().flex_none().child(`${emoji} ${n}`)));
  }

  // A space's logo, or a dot of its spray paint, whose mist reaches past `size`.
  mark(t, space, size) {
    const logo = logoOf(space), mist = size * 0.15;
    return div().relative().flex_none().size(size).child(logo
      ? image(logo).absolute().top(0).left(0).size(size).rounded(size / 5)
      : svg("mods/agent-board/paint/dot.svg").absolute().top(-mist).left(-mist).size(size + 2 * mist)
        .text_color(mix(spaceColor(t, space), t.background, 0.25)));
  }

  // A clicked block goes down like a key, and comes up once its cards are in or out.
  press(space, cx) {
    this.pressed = space;
    cx.notify();
    cx.timer.after(FOLD.duration + PRESS.duration, cx => { if (this.pressed === space) { this.pressed = null; cx.notify(); } });
  }

  // A small concrete block with the space's mark on it. Clicking it hides or shows
  // the space's cards; while hidden, it says how many, and if one is waiting.
  separator(t, group, row) {
    const { space, space_name } = group[0].agent, hidden = folded(space);
    const waiting = group.find(e => e.state.waiting)?.state;
    return h_flex().w(BLOCK).h(CARD_HEIGHT).flex_none().items_center().justify_center().child(
      div().id(`board-space-${space}-in-${row}`).relative().size(44).cursor_pointer()
        .tooltip(`${hidden ? "Show" : "Hide"} ${space_name} (${group.length})`)
        .on_mouse_down("left", (e, cx) => { stop(e, cx); this.press(space, cx); }).on_click(() => toggleFold(space))
        .top(this.pressed === space ? 3 : 0).transition("top", PRESS)
        .child(image("mods/agent-board/concrete/divider.png").absolute().top(0).left(0).size(44))
        .child(div().absolute().top(6).left(8).child(this.mark(t, space, 28)))
        .when(hidden, el => el.child(h_flex().absolute().right(-1).bottom(-1).h(17).min_w(17).px(4).gap(2).items_center().justify_center()
          .rounded(9).bg(t.background).border_1().border_color(waiting ? waiting.color : t.border)
          .text_size(10.5).font_bold().text_color(t.foreground)
          .children(waiting ? [waiting.emoji] : []).child(String(group.length)))));
  }

  // The title has the first line to itself; everything that changes is below it.
  card(t, { agent: a, title, callsign, state, msg, helpers }, many, hidden, row) {
    return (
      h_flex().id(`board-${a.address}-in-${row}`).relative().w_full().h(CARD_HEIGHT).pl(8).pr(3).gap(7).rounded(11).items_center()
        .bg(state.loud ? state.color + "2b" : a.focused ? t.selected : t.raised + "80")
        .border_1().border_color(state.loud ? state.color + "80" : t.border)
        .when(!hidden, el => el.hover(s => s.border_color(t.muted)).cursor_pointer()
          .tooltip([pretty(callsign), title, a.space_name, state.label, msg].filter(Boolean).join(" · "))
          .on_mouse_down("left", stop).on_click(() => run("pane.focus", { pane: a.pane })))
        .children(concrete(a.address))
        .when(Boolean(state.loud), el => el.child(div().absolute().top(0).left(0).size_full().rounded(10).bg(state.color + "38")))
        .child(v_flex().flex_1().min_w(0).gap(2)
          // The name, on a raised plate that fits it.
          .child(h_flex().w_full().min_w(0).gap(3).items_center().child(
            h_flex().relative().size(PLATE).flex_none().items_center().justify_center()
              .child(image("mods/agent-board/concrete/status-block.png").absolute().top(0).left(0).size(PLATE))
              .child(this.mark(t, a.space, LOGO))).child(
            h_flex().relative().flex_initial().min_w(0).h(PLATE).px(11).items_center()
              .child(ninePatch("mods/agent-board/concrete/name", { inset: 10, width: 900, height: PLATE }))
              .child(div().w_full().truncate().text_size(14).line_height(1.4).font_semibold().text_color(t.foreground).child(title))))
          .child(h_flex().gap(7).items_center().min_w(0).pl(1).text_size(11.5).text_color(t.muted)
            .child(div().flex_none().font_bold().text_color(mix(t.muted, t.foreground, 0.5)).child(pretty(callsign)))
            .when(many, el => el.child(div().flex_none().child(a.space_name)))
            .child(div().flex_1().min_w(0).truncate().child(msg))
            .when(helpers.length > 0, el => el.child(this.helperBadge(t, helpers)))
            .child(div().flex_none().text_color(state.color === t.dim ? t.muted : state.color).when(Boolean(state.loud), el => el.font_semibold()).child(state.label))
            .child(h_flex().w(24).flex_none().justify_end().child(age(a.since)))))
        // The status sits on a raised block.
        .child(h_flex().relative().size(54).flex_none().items_center().justify_center().text_size(26)
          .child(image("mods/agent-board/concrete/status-block.png").absolute().top(0).left(0).size(54))
          .child(state.emoji || div().text_size(20).text_color(t.muted).opacity(0.5).child(state.glyph ?? "☾")))
        .children(hidden ? [] : hint(t, `agent:${a.address}`, 4)));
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

  // Each space's block, then its cards, in rows. A drawer is a space's cards in one
  // row, as the rows fill with nothing hidden; `home` is that row. A drawer goes in the
  // last row with room for all of it, so hiding cards lets later drawers move up whole.
  // Places depend only on what comes before and on a drawer's size when open, so a
  // clicked block stays.
  place(entries, many) {
    this.width = this.scroll.viewport_size().width;
    const end = (this.width || 1600) - SHIFT;
    const w = Math.max(160, Math.floor((end - 2 * BLOCK) / PER_ROW)); // room for two blocks a row
    const drawers = [];
    let home = 0, cards = 0, used = 0;
    const fit = width => {
      if (!used || cards < PER_ROW && used + width <= end) return;
      home++; cards = 0; used = 0;
    };
    for (const group of Object.values(Object.groupBy(entries, e => e.agent.space))) {
      const space = group[0].agent.space, hidden = many && folded(space);
      let drawer = null;
      if (many) {
        fit(BLOCK + w); // a block stays with its first card
        drawers.push(drawer = { space, home, hidden, group, cards: [] });
        used += BLOCK;
      }
      for (const e of group) {
        fit(w);
        if (drawer?.home !== home) drawers.push(drawer = { space, home, hidden, group: null, cards: [] });
        drawer.cards.push(e);
        cards++; used += w;
      }
    }
    let row = 0;
    cards = 0; used = 0;
    for (const d of drawers) {
      d.id = `${d.space}-${d.home}`;
      d.full = d.cards.length * w;
      d.row = null; // hidden, with no block to show
      if (d.hidden && !d.group) continue;
      const block = d.group ? BLOCK : 0;
      if (used && (cards + d.cards.length > PER_ROW || used + block + d.full > end)) { row++; cards = 0; used = 0; }
      d.row = row;
      used += block + (d.hidden ? 0 : d.full);
      cards += d.hidden ? 0 : d.cards.length;
    }
    return { drawers, w, rows: home + 1, shown: row + 1 };
  }

  // Where each drawer was before the last change, for it to slide shut there.
  before(drawers) {
    const now = new Map(drawers.map(d => [d.id, d.row]));
    if (drawers.some(d => this.now?.get(d.id) !== d.row)) { this.was = this.now; this.now = now; }
    return this.was ?? now;
  }

  // Where the focused agent's card is in the bar, or its space's block while that is hidden.
  spot(drawers, w) {
    const x = {}, focused = agents().find(a => a.focused);
    if (!focused) return null;
    let block = null;
    for (const d of drawers) {
      if (d.row === null) continue;
      const left = x[d.row] ?? EDGE + (d.row % 2 ? SHIFT : 0), top = 4 + d.row * ROW + this.scroll.offset().y;
      const cards = left + (d.group ? BLOCK : 0), at = d.cards.findIndex(e => e.agent.address === focused.address);
      if (d.group && d.space === focused.space) block = { x: left + 2, y: top + 11, w: 44, h: 41, radius: 8 };
      if (at >= 0 && !d.hidden) return { x: cards + at * w + 3, y: top + 3, w: w - 6, h: CARD_HEIGHT, radius: 11 };
      x[d.row] = cards + (d.hidden ? 0 : d.full);
    }
    return block;
  }

  // Changes when you go to another space, tab or agent.
  whereabouts() {
    const space = spaces().find(s => s.active);
    return [space?.id, space?.tabs.find(tab => tab.active)?.id, agents().find(a => a.focused)?.address].join();
  }

  // The background takes the colors of the space you are in.
  colors(t) {
    const space = spaces().find(s => s.active)?.id, hues = logoHues(space);
    return palette(hues.length ? hues : [hueOf(spaceColor(t, space))]);
  }

  render(cx) {
    const t = theme();
    const entries = this.entries(t);
    setAgentOrder(entries.map(e => e.agent.address));
    if (!this.over) {
      if (!this.looking) {
        this.looking = true;
        cx.timer.after(0, findLogos);
        cx.timer.every(LOGOS_MS, findLogos);
      }
      cx.timer.after(0, () => { this.settle(); this.assign(); this.colorSpaces(); });
      return div().size_full();
    }
    const counts = ["🛂", "💬", "❌"]
      .map(emoji => [emoji, entries.filter(e => e.state.waiting && e.state.emoji === emoji).length])
      .filter(([, n]) => n > 0);
    const many = new Set(entries.map(e => e.agent.space)).size > 1;
    const { drawers, rows, w, shown } = this.place(entries, many), was = this.before(drawers);
    const height = Math.min(MAX_ROWS, shown) * ROW + 8;
    // Where things go is animated once the bar has been measured.
    const moving = (el, ...properties) => this.ready ? properties.reduce((el, p) => el.transition(p, FOLD), el) : el;
    return moving(div().id("board-frame").relative().w_full().h(height).overflow_hidden(), "height").child(
      h_flex().id("board-bar").absolute().left(0).w_full().h_full()
        .top(this.ready && isOpen() ? 0 : -height).transition("top", { duration: SLIDE_MS, easing: "ease-out" })
        .bg(t.chrome).on_mouse_down("left", (e, cx) => { stop(e, cx); this.flow.hold(cx); })
        .on_window_mouse_up("left", (_e, cx) => this.flow.release(cx)).pl(EDGE).pr(10).gap(6).items_start().text_size(12.5)
        .child(this.flow.draw(cx, this.colors(t), this.whereabouts(), this.ready ? this.spot(drawers, w) : null))
        .child(v_flex().id("board-rows").flex_1().min_w(0).h_full().py(4).overflow_y_scroll().track_scroll(this.scroll)
          .when(!entries.length, el => el.child(div().px(8).py(9).text_size(12).text_color(t.dim).child("No agents open.")))
          // Only widths move, and the layout carries the rest of the row. A drawer has a slot
          // in every row it can be in (ids must differ, or they share an animation), and slides shut in one and open in another. Its cards
          // hang from its right end, so they slide behind what is before them at full size.
          .children(Array.from({ length: rows }, (_, r) => moving(
            h_flex().id(`board-row-${r}`).h(r < shown ? ROW : 0).flex_none().items_start().overflow_hidden().pl(r % 2 ? SHIFT : 0), "height")
            .children(drawers.filter(d => r <= d.home).flatMap(d => {
              const here = d.row === r, drawn = here || was.get(d.id) === r, open = here && !d.hidden;
              const slot = (name, width) => moving(div().id(`board-${name}-${d.id}-in-${r}`).relative().flex_none().w(width).h(ROW).overflow_hidden(), "width");
              return [
                ...(d.group ? [slot("block", here ? BLOCK : 0)
                  .children(drawn ? [div().absolute().top(3).right(0).child(this.separator(t, d.group, r))] : [])] : []),
                slot("drawer", open ? d.full : 0).children(drawn ? [h_flex().absolute().top(0).right(0).w(d.full).h(ROW)
                  .children(d.cards.map(e => div().w(w).h(ROW).flex_none().px(3).py(3).child(this.card(t, e, many, !open, r))))] : []),
              ];
            })))))
        // Fixed width too: the cards keep theirs when a count comes or goes.
        .child(v_flex().w(40).pt(3).flex_none().items_center()
          .child(h_flex().id("board-settings").relative().size(24).flex_none().items_center().justify_center().rounded(6)
            .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip("Settings")
            .on_mouse_down("left", stop).on_click(() => run("app.settings"))
            .child(svg("mods/workspace-chrome/settings.svg").size(15)).children(hint(t, "settings", -20)))
          .when(counts.length > 0, el => el.child(this.counts(t, counts)))));
  }
}
