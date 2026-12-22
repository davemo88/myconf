// A bar along the top of the window with every open agent, its callsign and its
// status, in space/tab order. Agents never move or hide when a status changes.
// It is an overlay that slides over the terminal, which therefore never resizes;
// the copy in the layout is only the strip above, and opens and closes it.
// Rows hold up to four, every other one nudged right; a block with
// its logo or color comes before each space's first agent, and in a corner of its cards.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, hc, layout, nextCommand, openOverlay, props, run, setAgentOrder, setShared, shared, spaces, terminals, theme, window } from "herdr";
import { callsigns, hash, pick, pretty } from "./callsign.js";
import { findLogos, logoOf } from "./logos.js";
import { ninePatch } from "./nine.js";
import { hint, mix } from "./hint.js";

const PER_ROW = 4;
const CARD_HEIGHT = 60;
const ROW = CARD_HEIGHT + 6;
const MAX_ROWS = 5; // then it scrolls
const EDGE = 8;
const SHIFT = 28;
const SLIDE_MS = 200;
const LOGO = 30, LOGOS_MS = 5000; // its size, and how often to look for new ones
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

// The space's color, painted into the top right corner of a card. `paint/` holds
// masks of spray paint, cut from the outlines of a graffiti piece and tinted
// here. An agent keeps the same one.
const PATCH = 34, STROKES = 8;

const paintOf = (t, space) => mix(spaceColor(t, space), t.background, 0.25);
const patch = (t, space, address) => svg(`mods/agent-board/paint/${Math.abs(hash(address)) % STROKES}.svg`)
  .absolute().top(0).right(0).size(PATCH).text_color(paintOf(t, space));
const BLOCKED = { permission: "Needs permission", question: "Has a question", auth: "Needs sign-in" };

// `report` is the program's own OSC 7501 record; `status` is Herdr's reading of
// it, which adds "done" (finished while you weren't looking).
function stateOf(t, status, report) {
  if (report?.state === "error") return { label: "Failed", color: t.ansi1, emoji: "❌", loud: true, waiting: true };
  switch (status) {
    case "blocked": return { label: BLOCKED[report?.kind] ?? "Needs you", color: t.blocked,
      emoji: report?.kind === "permission" ? "🛂" : "💬", loud: true, waiting: true };
    case "working": return { label: "Working", color: t.working, emoji: "🚧" };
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

const stop = (_e, cx) => cx.stop_propagation();

export default class AgentBoard extends View {
  init(_props, cx) {
    cx.timer.every(30000, cx => { if (window()?.visible && agents().length) cx.notify(); });
    this.over = Boolean(props()?.over);
    if (this.over) {
      // Drawn once above the edge first, so there is something to slide from.
      this.ready = false;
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
      }
    });
  }

  toggle(cx) {
    const open = !isOpen();
    setShared("agent-bar", { open });
    if (open) this.show();
    else cx.timer.after(SLIDE_MS + 50, () => { if (!isOpen()) this.hide(); });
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

  // A small concrete block with the space's logo on it, or a dot of its paint.
  separator(t, space) {
    const logo = logoOf(space);
    return h_flex().relative().w(48).h(CARD_HEIGHT).flex_none().items_center().justify_center().child(
      div().relative().size(44)
        .child(image("mods/agent-board/concrete/divider.png").absolute().top(0).left(0).size(44))
        .child(logo
          ? image(logo).absolute().top(6).left(8).size(28).rounded(6)
          : svg("mods/agent-board/paint/dot.svg").absolute().top(5).left(7).size(30).text_color(paintOf(t, space))));
  }

  // The title has the first line to itself; everything that changes is below it.
  card(t, { agent: a, title, callsign, state, msg, helpers }, many) {
    const logo = logoOf(a.space);
    return div().flex_1().min_w(0).px(3).child(
      h_flex().id(`board-${a.address}`).relative().w_full().h(CARD_HEIGHT).pl(3).pr(11).gap(5).rounded(11).items_center()
        .bg(state.loud ? state.color + "2b" : a.focused ? t.selected : t.raised + "80")
        .border_1().border_color(a.focused ? t.accent : state.loud ? state.color + "80" : t.border)
        .hover(s => s.border_color(t.muted)).cursor_pointer()
        .tooltip([pretty(callsign), title, a.space_name, state.label, msg].filter(Boolean).join(" · "))
        .on_mouse_down("left", stop).on_click(() => run("pane.focus", { pane: a.pane }))
        .children(concrete(a.address))
        .when(Boolean(state.loud), el => el.child(div().absolute().top(0).left(0).size_full().rounded(10).bg(state.color + "38")))
        .child(logo
          ? image(logo).absolute().top(5).right(9).size(LOGO).rounded(6)
          : patch(t, a.space, a.address))
        // The status sits on a raised block.
        .child(h_flex().relative().size(54).flex_none().items_center().justify_center().text_size(26)
          .child(image("mods/agent-board/concrete/status-block.png").absolute().top(0).left(0).size(54))
          .child(state.emoji || div().text_size(20).text_color(t.muted).opacity(0.5).child("☾")))
        .child(v_flex().flex_1().min_w(0).gap(2)
          // The name, on a raised plate that fits it.
          .child(h_flex().w_full().min_w(0).pr(logo ? LOGO + 4 : 0).child(
            div().relative().flex_initial().min_w(0).h(30).px(11).py(5)
              .child(ninePatch("mods/agent-board/concrete/plate", { inset: 10, width: 900, height: 30 }))
              .child(div().w_full().truncate().text_size(14).line_height(1.4).font_semibold().text_color(t.foreground).child(title))))
          .child(h_flex().gap(7).items_center().min_w(0).pl(4).text_size(11.5).text_color(t.muted)
            .child(div().flex_none().font_bold().text_color(mix(t.muted, t.foreground, 0.5)).child(pretty(callsign)))
            .when(many, el => el.child(div().flex_none().child(a.space_name)))
            .child(div().flex_1().min_w(0).truncate().child(msg))
            .when(helpers.length > 0, el => el.child(this.helperBadge(t, helpers)))
            .child(div().flex_none().text_color(state.color === t.dim ? t.muted : state.color).when(Boolean(state.loud), el => el.font_semibold()).child(state.label))
            .child(h_flex().w(24).flex_none().justify_end().child(age(a.since)))))
        .children(hint(t, `agent:${a.address}`, 4)));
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
    const rows = [];
    for (let i = 0; i < entries.length; i += PER_ROW) rows.push(entries.slice(i, i + PER_ROW));
    const starts = new Set(entries.filter((e, i) => many && e.agent.space !== entries[i - 1]?.agent.space));
    const shift = rows.length > 1 ? SHIFT : 0;
    const height = Math.min(MAX_ROWS, Math.max(1, rows.length)) * ROW + 8;
    return div().relative().w_full().h(height).overflow_hidden().child(
      h_flex().id("board-bar").absolute().left(0).w_full().h(height)
        .top(this.ready && isOpen() ? 0 : -height).transition("top", { duration: SLIDE_MS, easing: "ease-out" })
        .bg(t.chrome).border_b_1().border_color(t.border).on_mouse_down("left", stop).pl(EDGE).pr(10).gap(6).items_start().text_size(12.5)
        .child(v_flex().id("board-rows").flex_1().min_w(0).h_full().py(4).overflow_y_scroll()
          .when(!entries.length, el => el.child(div().px(8).py(9).text_size(12).text_color(t.dim).child("No agents open.")))
          .children(rows.map((row, r) => h_flex().w_full().h(ROW).flex_none().items_center().pl(r % 2 ? shift : 0).pr(r % 2 ? 0 : shift)
            .children(row.flatMap(e => [
              ...(starts.has(e) ? [this.separator(t, e.agent.space)] : []),
              this.card(t, e, many),
            ]))
            // Empty places, so a short row's cards are no wider.
            .children(Array.from({ length: PER_ROW - row.length }, () => div().flex_1())))))
        // Fixed width too: the cards keep theirs when a count comes or goes.
        .child(v_flex().w(40).pt(3).flex_none().items_center()
          .child(h_flex().id("board-settings").relative().size(24).flex_none().items_center().justify_center().rounded(6)
            .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip("Settings")
            .on_mouse_down("left", stop).on_click(() => run("app.settings"))
            .child(svg("mods/workspace-chrome/settings.svg").size(15)).children(hint(t, "settings")))
          .when(counts.length > 0, el => el.child(this.counts(t, counts)))));
  }
}
