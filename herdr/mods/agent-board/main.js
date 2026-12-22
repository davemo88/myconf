// Every open agent with its status, in space/tab order. Rows never move, hide
// or change height when a status changes.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, layout, nextCommand, run, setAgentOrder, spaces, terminals, theme, window } from "herdr";
import { hint } from "./hint.js";

const RAIL_BELOW = 160;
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

const mark = state => h_flex().w(18).flex_none().items_center().justify_center().text_size(13).child(state.emoji);

export default class AgentBoard extends View {
  init(_props, cx) {
    cx.timer.every(30000, cx => { if (window()?.visible && agents().length) cx.notify(); });
    cx.spawn(async () => {
      for (;;) if (await nextCommand() === "next") this.next();
    });
  }

  entries(t) {
    const all = terminals();
    const reports = new Map(all.map(x => [x.address, x.report]));
    const names = new Map(spaces().flatMap(s => s.tabs).filter(tab => tab.named).map(tab => [tab.id, tab.name]));
    const list = agents();
    const shown = new Set(list.map(a => a.address));
    const helpersOf = address => all
      .filter(x => x.parent === address && x.state === "live" && !shown.has(x.address))
      .flatMap(x => [x, ...helpersOf(x.address)]);
    return list.map(a => ({
      agent: a,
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

  icon(t, program) {
    if (!program?.icon) return null;
    return program.tint
      ? svg(program.icon).size(14).flex_none().text_color(t.muted)
      : image(program.icon).size(14).flex_none();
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

  row(t, { agent: a, title, state, msg, helpers }) {
    const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
    const pic = this.icon(t, a.program);
    return h_flex().id(`board-${a.address}`).relative().h(44).px(8).gap(8).rounded(7).flex_none().items_center()
      .when(state.loud, el => el.bg(state.color + "1f"))
      .when(a.focused, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover)).cursor_pointer()
      .tooltip([title, state.label, msg, machine].filter(Boolean).join(" · "))
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .child(mark(state))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().min_w(0)
          .when(Boolean(pic), el => el.child(pic))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(title))
          .when(helpers.length > 0, el => el.child(this.helperBadge(t, helpers)))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(age(a.since))))
        .child(h_flex().gap(5).items_center().min_w(0).text_size(11.5)
          .child(div().flex_none().text_color(state.color)
            .when(Boolean(state.loud), el => el.font_semibold()).child(state.label))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(msg))))
      .children(hint(t, `agent:${a.address}`, 6));
  }

  heading(t, entries) {
    const counts = ["🛂", "💬", "❌"]
      .map(emoji => [emoji, entries.filter(e => e.state.waiting && e.state.emoji === emoji).length])
      .filter(([, n]) => n > 0);
    return h_flex().h(30).mt(6).px(16).flex_none().items_center().justify_between()
      .text_size(11.5).font_medium().text_color(t.dim)
      .child(`Agents ${entries.length || ""}`)
      .when(counts.length > 0, el => el.child(div().id("board-next").px(6).rounded(5).cursor_pointer()
        .text_color(t.foreground).hover(s => s.bg(t.hover)).tooltip("Go to the next one waiting on you")
        .on_click(() => this.next()).child(counts.map(([emoji, n]) => `${emoji} ${n}`).join("  "))));
  }

  render() {
    const t = theme();
    const entries = this.entries(t);
    setAgentOrder(entries.map(e => e.agent.address));

    const width = findNode(layout(), "sidebar")?.size?.px;
    if (typeof width === "number" && width < RAIL_BELOW) {
      return v_flex().id("board-rail").size_full().pt(6).gap(2).items_center().overflow_y_scrollbar().mode("hover")
        .children(entries.map(({ agent: a, title, state }) => h_flex().id(`board-${a.address}`).relative().size(28)
          .flex_none().items_center().justify_center().rounded(6).cursor_pointer()
          .when(a.focused, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
          .tooltip(`${title} · ${state.label}`).on_click(() => run("pane.focus", { pane: a.pane }))
          .child(state.emoji ? mark(state) : div().size(6).rounded_full().bg(t.dim))
          .children(hint(t, `agent:${a.address}`))));
    }

    const many = new Set(entries.map(e => e.agent.space)).size > 1;
    const rows = entries.flatMap((e, i) => {
      const first = many && entries[i - 1]?.agent.space !== e.agent.space;
      return [
        ...(first ? [div().h(22).px(8).mt(i ? 6 : 0).flex_none().truncate().text_size(11).text_color(t.dim).child(e.agent.space_name)] : []),
        this.row(t, e),
      ];
    });
    return v_flex().size_full().min_h(0).text_size(13)
      .child(this.heading(t, entries))
      .when(!entries.length, el => el.child(div().px(16).text_size(12).text_color(t.dim).child("No agents open.")))
      .child(v_flex().id("board-rows").flex_1().min_h(0).px(8).gap(2).overflow_y_scrollbar().mode("hover").children(rows));
  }
}
