// The Obsidian vaults on this computer, and the window that shows one: a tab with the
// `vault` mod, one for each space, which this opens, goes to and comes back from.

import { exec, focused, home, panes, readTextFile, run, setShared, shared, spaces } from "herdr";

// As Obsidian lists them, without those whose folder is gone.
export async function vaults() {
  const list = JSON.parse(await readTextFile(`${home()}/Library/Application Support/obsidian/obsidian.json`) ?? "{}").vaults ?? {};
  const paths = Object.values(list).map(v => v.path);
  if (!paths.length) return [];
  const { stdout } = await exec("/bin/sh", ["-c", 'for p; do [ -d "$p/.obsidian" ] && printf "%s\\n" "$p"; done; true', "vaults", ...paths]);
  return stdout.split("\n").filter(Boolean).sort((a, b) => a.localeCompare(b));
}

// The one in the space's folder: ~/<its name> if there is one, as for its logo.
export async function vaultOf(space) {
  const all = await vaults(), inside = root => all.find(path => root && root !== home() && `${path}/`.startsWith(`${root}/`));
  return inside(`${home()}/${space.name}`) ?? inside(space.folder);
}

// What a space's window shows, for its card too: { vault, note }.
export const showing = space => shared("vault.showing")?.[space];
export const show = (space, what) => setShared("vault.showing", { ...shared("vault.showing"), [space]: { ...showing(space), ...what } });
export const nameOf = vault => vault.split("/").pop();

// Its key opens the shown space's window or goes to it, and from there back to where you were.
let opening = false;
export async function goToVault() {
  const space = spaces().find(s => s.active), at = focused()?.pane ?? null;
  if (!space || opening) return;
  const window = panes().find(p => p.mod === "vault" && space.tabs.some(tab => tab.id === p.tab));
  const here = window && space.tabs.find(tab => tab.active)?.id === window.tab;
  if (here) {
    const from = shared("vault.from");
    if (panes().some(p => p.pane === from)) run("pane.focus", { pane: from });
    return;
  }
  setShared("vault.from", at);
  if (window) return run("pane.focus", { pane: window.pane });
  opening = true;
  try {
    const vault = showing(space.id)?.vault ?? await vaultOf(space);
    run("tab.new", { space: space.id, mod: "vault", props: { space: space.id, vault: vault ?? null } });
  } finally { opening = false; }
}
