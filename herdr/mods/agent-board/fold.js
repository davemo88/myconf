// Folding a space in the agent bar; the `hints` mod does it too.

import { setShared, shared, spaces } from "herdr";

// Spaces whose cards are hidden, by id; their block stays, to bring them back.
export const folded = space => Boolean(shared("agent-bar.folded")?.[space]);
export function toggleFold(space) {
  const { [space]: was, ...others } = shared("agent-bar.folded") ?? {};
  const open = new Set(spaces().map(s => s.id));
  const kept = Object.fromEntries(Object.entries(others).filter(([id]) => open.has(id) || id.startsWith("epic:")));
  setShared("agent-bar.folded", was ? kept : { ...kept, [space]: true });
}
