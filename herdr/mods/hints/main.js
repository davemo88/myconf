// Hint mode: every target gets a letter, agents the start of their callsign;
// typing it goes there. Panels draw the
// letters on themselves (hint.js); this overlay takes the keyboard and lists
// what has no place on screen, such as links in the terminal.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, exec, focused, notify, panes, props, run, setShared, shared, spaces, terminalRows, terminals, theme } from "herdr";
import { callsigns, initials, pretty } from "./callsign.js";
import { keycaps } from "./hint.js";

const LETTERS = "fjdkslaghrueiwotyvncmpbxqz";
const MAX_LINKS = 12;
const HOLD_MS = 110; // the last key is seen going down before the jump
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
  const bar = shared("agent-bar")?.open ?? true;
  const withAgent = new Set(agents().map(a => a.tab));
  const active = spaces().find(s => s.active);
  const shown = panes().filter(p => p.tab === active?.tabs.find(tab => tab.active)?.id);
  const goTo = (key, command, args) => ({ key, act: () => run(command, args) });
  const signs = callsigns();
  const starts = initials([...signs.values()]);
  const agentTargets = agents().map(a => ({
    label: starts.get(signs.get(a.address)),
    ...goTo(`agent:${a.address}`, "pane.focus", { pane: a.pane }),
    listed: bar ? null : [pretty(signs.get(a.address)), a.space_name, a.title || a.program.name].filter(Boolean).join(" · "),
  }));
  return [
    ...agentTargets,
    // Agents are the way to their own tabs; the rest (shells, editors) show only here.
    ...spaces().flatMap(s => s.tabs.filter(tab => !withAgent.has(tab.id)).map(tab => ({
      key: `tab:${tab.id}`,
      act: () => { run("space.select", { id: s.id }); run("tab.select", { id: tab.id }); },
      listed: `Tab · ${s.name} · ${tab.named ? tab.name : panes().find(p => p.tab === tab.id)?.title || tab.name}`,
    }))),
    ...(shown.length > 1 ? shown.map(p => goTo(`pane:${p.pane}`, "pane.focus", { pane: p.pane })) : []),
    ...spaces().map(s => ({
      ...goTo(`space:${s.id}`, "space.select", { id: s.id }),
      listed: `Space · ${s.name}${s.machine ? ` (${s.machine})` : ""}`,
    })),
    ...links().map(url => ({ key: `link:${url}`, act: () => openLink(url), listed: url })),
    { ...goTo("new-tab", "tab.new"), listed: "New tab" },
    { ...goTo("new-space", "space.new"), listed: "New space" },
    ...(bar ? [goTo("settings", "app.settings")] : []),
  ];
}

export default class Hints extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.typed = "";
    const targets = collect();
    const used = targets.flatMap(x => x.label ?? []);
    const labels = labelsFor(targets.length - used.length, used);
    this.targets = targets.map(target => ({ ...target, label: target.label ?? labels.shift() }));
    if (checking()) return;
    // Drawn pressed first, so the keys spring up.
    this.up = false;
    this.publish();
    cx.timer.after(20, cx => { this.up = true; this.publish(); cx.notify(); });
    this.handle.focus();
  }

  close() { if (!checking()) setShared("hints", null); }

  publish() {
    setShared("hints", { typed: this.typed, up: this.up, labels: Object.fromEntries(this.targets.map(x => [x.key, x.label])) });
  }

  leave() {
    this.left = true;
    setShared("hints", null);
    closeOverlay(props().overlay);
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

  render() {
    const t = theme();
    const listed = this.targets.filter(x => x.listed);
    return v_flex().id("hints").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().p(8).gap(2).bg(t.popover).text_size(12.5).text_color(t.foreground)
      .child(h_flex().h(30).px(4).justify_between().items_center()
        .child(this.typed ? keycaps("typed", this.typed, this.typed) : "Type a hint to go there")
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .children(listed.map(x => h_flex().id(`hint-${x.key}`).h(30).px(4).gap(10).items_center().rounded(6)
        .cursor_pointer().hover(s => s.bg(t.hover)).on_click(() => this.go(x))
        .opacity(x.label.startsWith(this.typed) ? 1 : 0.2).transition("opacity", 90)
        .child(h_flex().w(48).flex_none().child(keycaps(x.key, x.label, this.typed, this.up)))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(x.listed))));
  }
}
