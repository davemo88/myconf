// Where the terminals are in the window, as in layouts/board.json; the `hints` mod needs it too.

import { layout, panes, settings, spaces, window } from "herdr";

// The margins around the sheet they are on, and its terminal_padding.
export const MARGIN = 8, PAD_X = 6, PAD_Y = 18;
// The strip above the sheet: a margin, or room for the window buttons.
export const stripHeight = () => window()?.platform === "macos" && !window().fullscreen ? 34 : MARGIN;

export function findNode(node, id) {
  if (!node || node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
}

// Under the strip, the room the sheet leaves for the agent bar.
export const roomHeight = () => findNode(layout(), "agent-room")?.size?.px ?? 0;

// Whether the tab you are on makes room for the bar: with a terminal or a vault in it. Chuggy's
// window stays under the bar, and moves its own content.
export function terminalShown() {
  const tab = spaces().find(s => s.active)?.tabs.find(tab => tab.active);
  return panes().some(p => p.tab === tab?.id && (p.terminal || p.mod === "vault"));
}

// A cell of Meslo LG S, in widths and heights of its size; cells are whole pixels of a 2x screen.
const CELL = { w: 0.60205, h: 1.26172 };

export function cell() {
  const { font_size = 14, zoom = 1, terminal_line_height = 1, terminal_cell_width = 1 } = settings();
  const px = 2 * font_size * zoom;
  return {
    w: Math.round(Math.round(px * CELL.w) * terminal_cell_width) / 2 / zoom,
    h: Math.round(Math.round(px * CELL.h) * terminal_line_height) / 2 / zoom,
  };
}
