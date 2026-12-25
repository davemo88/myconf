// What the agent bar has a card for, and so what hints can go to there.

import { agents, focused, panes, spaces } from "herdr";
import { tickets } from "./tickets.js";

// Agents and plain terminals, in tab order, so a card stays where it is when the
// agent in it quits to the shell. Terminals have the fields of an agent that the bar
// needs, with `plain` set, and `cwd` and `branch`.
export function sessions() {
  const known = new Map(agents().map(a => [a.address, a])), seen = new Set(), out = [];
  const places = new Map(spaces().flatMap(s => s.tabs.map(tab => [tab.id, s])));
  for (const p of panes()) {
    const space = places.get(p.tab);
    // A vault has a card too, and a ticket's window while any are open.
    const id = p.mod === "vault" || p.mod === "chuggy-ticket" && tickets().length > 0 ? `window:${p.pane}` : p.terminal;
    if (!id || !space || seen.has(id)) continue;
    seen.add(id);
    out.push(known.get(id) ?? {
      plain: true, mod: p.mod, address: id, pane: p.pane, tab: p.tab, space: space.id, space_name: space.name,
      program: p.program, title: p.title, pane_name: p.name, focused: p.focused, cwd: p.cwd, branch: p.branch, since: null,
    });
  }
  // Any agent without a pane of its own, then by space, in the order of the spaces.
  out.push(...agents().filter(a => !seen.has(a.address)));
  // A mod's pane in front of the only agent of its tab, as the conductor's chat is: you are at that agent.
  const at = focused(), behind = at && !at.terminal ? out.filter(a => a.tab === at.tab && !a.plain) : [];
  if (behind.length === 1) out[out.indexOf(behind[0])] = { ...behind[0], focused: true };
  const order = new Map(spaces().map((s, i) => [s.id, i]));
  return out.sort((a, b) => order.get(a.space) - order.get(b.space));
}
