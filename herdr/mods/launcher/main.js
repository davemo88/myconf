// Pick an agent, and it starts in a new tab of the shown space: its number, the
// arrows and Enter, or a click.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, knownAgents, notify, props, run, spaces, theme } from "herdr";
import { keycaps } from "./hint.js";

// `key` is the agent's name in Herdr's list of programs, which knows how to start it.
const AGENTS = [
  { key: "claude", name: "Claude", icon: () => svg("icons/claude.svg").text_color("#d97757") },
  { key: "codex", name: "Codex", icon: () => image("icons/codex.svg") },
];
// Herdr goes on with a shell after an agent. Ending the terminal first closes its
// tab, unless the agent couldn't run: then you see why. Also in keys.json, for cmd-n.
const THEN_CLOSE = `"$@"; case $? in 126|127) ;; *) ~/.local/bin/herdr-core kill "$HC_TERMINAL_ID" ;; esac`;
const HEIGHT = 58, END = 60, TRAVEL = 4; // the concrete picture's height and its right end's width
const HOLD_MS = 120; // the card is seen going down before the dialog closes
const PRESS = { response: 110, damping: 0.55 };
const STEPS = { left: -1, up: -1, right: 1, down: 1 };

export default class Launcher extends View {
  init(_props, cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.space = spaces().find(s => s.active);
    this.known = knownAgents({ on: this.space?.machine }).catch(() => null);
    this.handle.focus();
  }

  start(index, cx) {
    if (this.chosen) return;
    this.at = index;
    this.chosen = AGENTS[index];
    cx.notify();
    cx.timer.after(HOLD_MS, async () => {
      const { key, name } = this.chosen, known = await this.known, agent = known?.find(a => a.key === key);
      closeOverlay(props().overlay);
      if (agent?.installed) run("tab.new", { space: this.space?.id, argv: ["sh", "-c", THEN_CLOSE, "sh", ...agent.run] });
      else notify({ title: `Couldn't start ${name}`, body: known ? "It isn't installed on this machine." : "Checking which agents are installed failed.", level: "error" });
    });
  }

  key(e, cx) {
    if (e.modifiers?.platform || e.modifiers?.control || e.modifiers?.alt) return;
    const number = Number(e.key) - 1, step = e.key === "tab" ? (e.modifiers?.shift ? -1 : 1) : STEPS[e.key];
    if (AGENTS[number]) this.start(number, cx);
    else if (e.key === "enter") this.start(this.at, cx);
    else if (step && !this.chosen) this.at = (this.at + step + AGENTS.length) % AGENTS.length;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  // Concrete as on the bar's agent cards.
  card(t, { key, name, icon }, index) {
    const lit = index === this.at, down = this.chosen?.key === key, number = String(index + 1);
    const slab = side => image(`mods/agent-board/concrete/photo-${index}-${side}.png`).h(HEIGHT);
    return div().id(key).relative().flex_1().h(HEIGHT + TRAVEL).cursor_pointer()
      .on_hover((over, cx) => { if (over && !this.chosen) { this.at = index; cx.notify(); } })
      .on_click((_e, cx) => this.start(index, cx))
      .child(h_flex().id(`${key}-face`).absolute().left(0).w_full().h(HEIGHT).top(down ? TRAVEL : 0).spring("top", PRESS)
        .rounded(11).px(14).gap(12).items_center()
        .child(div().absolute().top(0).left(0).bottom(0).right(END).overflow_hidden().child(slab("l").w(900)))
        .child(slab("r").absolute().top(0).right(0).w(END))
        .child(icon().size(28).flex_none())
        .child(div().flex_1().text_size(16).font_semibold().text_color(t.foreground).child(name))
        .child(keycaps(key, number, down ? number : ""))
        .child(div().absolute().top(0).left(0).size_full().rounded(11).border_2().border_color(lit ? t.working : t.working + "00")));
  }

  render() {
    const t = theme();
    return v_flex().id("launcher").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(16).gap(12).rounded(14).bg(t.popover).border_1().border_color(t.border)
      .child(h_flex().justify_between().text_size(13)
        .child(div().font_semibold().text_color(t.foreground).child("Start an agent"))
        .child(div().text_color(t.dim).child(this.space?.name ?? "")))
      .child(h_flex().gap(12).children(AGENTS.map((agent, i) => this.card(t, agent, i))));
  }
}
