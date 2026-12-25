// Chuggy's tickets, as chips or as cards. The `chuggy-bar` mod shares the open ones, grouped
// by epic; one window, the `chuggy-ticket` mod in a tab, shows whichever was clicked last,
// or with 0 what `chuggy.place` says: the list of them all, that of the epics, or an epic.

import { panes, run, setShared, shared, spaces } from "herdr";

const MODELS = ["steam", "shinkansen", "freightDiesel", "cableCar"];
const NONE = "epic:none"; // the group of those in no epic

export const tickets = () => shared("chuggy.tickets") ?? [];
// Whether they are cards, after the others of their project's space, and not chips.
export const ticketsOpen = () => shared("agent-bar.tickets") === true && tickets().length > 0;
export const showTickets = open => setShared("agent-bar.tickets", open);
export const ticketWindow = () => panes().find(p => p.mod === "chuggy-ticket");
export const windowTicket = () => tickets().find(x => x.ticket === shared("chuggy.ticket"));
// That ticket, while its window is where you are.
export function hereTicket() {
  const open = ticketWindow(), tab = open && spaces().find(s => s.active)?.tabs.find(tab => tab.active);
  return tab?.id === open?.tab && open ? shared("chuggy.ticket") : null;
}
// Whether it has a card or a chip of its own, which then stands for the window.
export const ticketInBar = () => {
  const x = windowTicket();
  return Boolean(x && (ticketsOpen() || chips().shown.includes(x)));
};
export const groupOf = x => x.epic ? `epic:${x.epic.number}` : NONE;

// Chuggy's picture for an epic: a train going by, made from its number. The mod has all
// of them drawn; which one is as in `sceneOf` in Chuggy's console (epics/Railway.tsx).
export function epicScene(number) {
  const n = (number - 1) % 320, time = n % 4, group = Math.floor(n / 4) % 4, region = Math.floor(n / 16) % 5;
  const season = (group + time) % 4, model = (Math.floor(n / 80) + region + season) % 4;
  return `mods/chuggy-bar/scenes/machine/${[
    ["sunset", "twilight", "day", "night"][time], ["autumn", "summer", "spring", "winter"][season],
    ["alpine", "city", "valley", "coast", "forest"][(region + time + 5 - group) % 5], MODELS[model],
  ].join("-")}.svg`;
}

export function openTicket(number) {
  setShared("chuggy.ticket", number);
  const open = ticketWindow();
  if (open) return run("pane.focus", { pane: open.pane });
  run("tab.new", { mod: "chuggy-ticket", name: "Ticket" });
  run("tab.move", { index: (spaces().find(s => s.active)?.tabs.length ?? 0) + 1 }); // last, so no other card moves
}

// What their block does: cards or chips, and with none open, nothing. The window is left as it is.
export const toggleTickets = () => { if (tickets().length) showTickets(!ticketsOpen()); };

// The project's pages, as in the navigation of Chuggy's console.
export const PLACES = [{ place: "tickets", name: "Tickets" }, { place: "epics", name: "Epics" }];
export function openPlace(place) {
  setShared("chuggy.place", place);
  openTicket(0);
}
// The one you are at, a ticket being among the tickets and an epic among the epics.
export function herePlace() {
  const at = hereTicket();
  return at === null ? null : !at && /^epic/.test(shared("chuggy.place") ?? "") ? "epics" : "tickets";
}

export const isEpic = space => space.startsWith("epic:");

// The order of Chuggy's list of tickets: by state, then the newest first.
const RANK = { Escalated: 0, Finalization: 1, Evaluation: 2, "Your review": 2, Work: 3, Ready: 4, Blocked: 5 };
const rank = x => RANK[x.state] ?? 9;
const asListed = (a, b) => rank(a) - rank(b) || b.ticket - a.ticket;

// With the fields of an agent that the bar needs. The one in the window you are at is focused.
// The epics stay in their own order, those in none last, and each has its tickets as listed.
export function ticketCards() {
  const at = hereTicket(), epic = x => x.epic?.number ?? Number.MAX_SAFE_INTEGER;
  return [...tickets()].sort((a, b) => epic(a) - epic(b) || asListed(a, b)).map(x => ({
    ticket: x, plain: true, address: `ticket:${x.ticket}`, space: groupOf(x), space_name: x.epic?.title ?? "No epic",
    focused: x.ticket === at, since: x.since,
  }));
}

// Among the agents, a project's space has its tickets as small chips, in two rows as
// wide as they need. Its space is the one with the project's name in its own, as in "ws-chuggy",
// else the one with most panes in folders so named: a space nobody named is called after
// wherever its first tab is, which changes as tabs move.
export const CHIP_COLUMNS = 15; // at most, and fewer in a narrow window
export const chipColumns = () => shared("agent-bar.chip-columns") ?? CHIP_COLUMNS;

export function projectSpace() {
  const project = shared("chuggy.project") ?? tickets()[0]?.project, has = text => (text ?? "").split(/[^\p{L}\p{N}]+/u).includes(project);
  if (!project) return;
  const all = spaces(), named = all.find(s => has(s.name));
  if (named) return named.id;
  const count = s => panes().filter(p => s.tabs.some(tab => tab.id === p.tab) && has(p.cwd)).length;
  const [most] = all.map(s => ({ id: s.id, n: count(s) })).sort((a, b) => b.n - a.n);
  return most?.n ? most.id : undefined;
}

// As listed. With more than fit, the end is left out, and the last chip says how many.
export function chips() {
  const all = tickets(), room = 2 * chipColumns(), some = all.length > room ? room - 1 : room;
  const shown = [...all].sort(asListed).slice(0, some);
  return { shown, more: all.length - shown.length };
}

// The same of a folded epic's, given as listed.
export const FOLDED_COLUMNS = 4;
export function foldedChips(all) {
  const room = 2 * FOLDED_COLUMNS, shown = all.slice(0, all.length > room ? room - 1 : room);
  return { shown, more: all.length - shown.length };
}
