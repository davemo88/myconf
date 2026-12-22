// Hint mode: every target gets a letter; typing it goes there. Panels draw the
// letters on themselves (hint.js); this overlay takes the keyboard and lists
// what has no place on screen, such as links in the terminal.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, exec, focused, layout, notify, panes, props, run, setShared, shared, spaces, terminalRows, terminals, theme } from "herdr";
import { pill } from "./hint.js";

const LETTERS = "fjdkslaghrueiwotyvncmpbxqz";
const MAX_LINKS = 12;
const URL = /https?:\/\/[^\s<>"'`│┃|]+/g;

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// Prefix-free: single letters first, then pairs starting with the letters kept back.
function labelsFor(count) {
  let kept = 0;
  while (LETTERS.length - kept + kept * LETTERS.length < count) kept++;
  const single = [...LETTERS.slice(0, LETTERS.length - kept)];
  const pairs = [...LETTERS.slice(LETTERS.length - kept)].flatMap(a => [...LETTERS].map(b => a + b));
  return [...single, ...pairs].slice(0, count);
}

// Links on the last screenful of the focused terminal, newest first.
function links() {
  const address = focused()?.terminal;
  if (!address) return [];
  const height = Math.min(128, terminals().find(x => x.address === address)?.rows ?? 50);
  const total = terminalRows(address, 0, 1)?.total ?? 0;
  const rows = terminalRows(address, Math.max(0, total - height), height)?.rows ?? [];
  const text = rows.map(row => row.cells.map(c => c.text || " ").join("") + (row.wrapped ? "" : "\n")).join("");
  const found = [...text.matchAll(URL)].map(m => {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    return url.endsWith(")") && !url.includes("(") ? url.slice(0, -1) : url;
  });
  return [...new Set(found.reverse())].slice(0, MAX_LINKS);
}

async function openLink(url) {
  const result = await exec("open", [url]).catch(e => ({ code: 1, stderr: String(e?.message ?? e) }));
  if (result.code !== 0) notify({ title: "Couldn't open the link", body: result.stderr, level: "error" });
}

function collect() {
  const root = layout();
  const sidebar = !findNode(root, "sidebar")?.hidden;
  const active = spaces().find(s => s.active);
  const shown = panes().filter(p => p.tab === active?.tabs.find(tab => tab.active)?.id);
  const goTo = (key, command, args) => ({ key, act: () => run(command, args) });
  const agentTargets = agents().map(a => ({
    ...goTo(`agent:${a.address}`, "pane.focus", { pane: a.pane }),
    listed: sidebar ? null : `${a.space_name} · ${a.title || a.program.name}`,
  }));
  const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
  const panelTargets = (shared("workspace.panels") ?? []).map(id => ({
    key: `panel:${id}`,
    act: () => {
      if (panel && !panel.hidden && body?.active === id) return run("layout.hide", { id: "panel" });
      run("layout.select", { stack: "panel-body", child: id });
      run("layout.show", { id: "panel" });
    },
  }));
  return [
    ...agentTargets,
    ...(active?.tabs ?? []).map(tab => goTo(`tab:${tab.id}`, "tab.select", { id: tab.id })),
    ...(shown.length > 1 ? shown.map(p => goTo(`pane:${p.pane}`, "pane.focus", { pane: p.pane })) : []),
    ...(sidebar ? spaces().map(s => goTo(`space:${s.id}`, "space.select", { id: s.id })) : []),
    ...links().map(url => ({ key: `link:${url}`, act: () => openLink(url), listed: url })),
    goTo("new-tab", "tab.new"),
    ...(sidebar ? [goTo("new-space", "space.new"), goTo("settings", "app.settings")] : []),
    ...panelTargets,
  ];
}

export default class Hints extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.typed = "";
    const targets = collect();
    const labels = labelsFor(targets.length);
    this.targets = targets.map((target, i) => ({ ...target, label: labels[i] }));
    if (checking()) return;
    this.publish();
    this.handle.focus();
  }

  close() { if (!checking()) setShared("hints", null); }

  publish() {
    setShared("hints", { typed: this.typed, labels: Object.fromEntries(this.targets.map(x => [x.key, x.label])) });
  }

  leave() {
    setShared("hints", null);
    closeOverlay(props().overlay);
  }

  key(e, cx) {
    if (e.modifiers?.platform || e.modifiers?.control || e.modifiers?.alt) return;
    cx.stop_propagation();
    if (e.key === "escape") return this.leave();
    if (e.key === "backspace") this.typed = this.typed.slice(0, -1);
    else {
      const next = this.typed + e.key.toLowerCase();
      const matches = this.targets.filter(x => x.label.startsWith(next));
      if (!matches.length) return;
      if (matches[0].label === next) {
        this.leave();
        matches[0].act();
        return;
      }
      this.typed = next;
    }
    this.publish();
    cx.notify();
  }

  render() {
    const t = theme();
    const listed = this.targets.filter(x => x.listed && x.label.startsWith(this.typed));
    return v_flex().id("hints").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().p(8).gap(2).bg(t.popover).text_size(12.5).text_color(t.foreground)
      .child(h_flex().h(24).px(4).justify_between().items_center()
        .child(this.typed ? `Hints: ${this.typed.toUpperCase()}…` : "Type a letter to go there")
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .children(listed.map(x => h_flex().id(`hint-${x.key}`).h(26).px(4).gap(8).items_center().rounded(6)
        .cursor_pointer().hover(s => s.bg(t.hover)).on_click(() => { this.leave(); x.act(); })
        .child(h_flex().w(30).flex_none().child(pill(t, x.label.slice(this.typed.length))))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(x.listed))));
  }
}
