#!/usr/bin/env python3
"""Link this Herdr config into place and (re)build the generated mods.

Run after cloning, after editing a mod here (Herdr doesn't watch through the
links; relinking makes it reload), and after a Herdr update.

hint-pane is Herdr's own pane header with hint letters added, and quiet-toast its
own notifications without the ones about agents, which the agent bar shows. They
are generated from the installed version, so they aren't kept in this repo. If
Herdr changed the code an edit attaches to, this stops before writing anything
and names the spot.
"""
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = Path.home() / ".config/herdr-app"
CORE = Path.home() / ".config/herdr-core"
IMPORT = 'import { hint } from "./hint.js";\n'
# kept in agent-board, copied to the other mods
SHARED = {
    "hints": ("hint.js", "callsign.js", "fold.js", "sessions.js", "tickets.js", "grid.js"),
    "launcher": ("hint.js",),
    "vault": (),
}

# generated mod: (shipped mod, {file: [(anchor, replacement)]}); an empty anchor is the start
PATCHES = {
    "hint-pane": ("sheet-pane", {
        "main.js": [
            ("", IMPORT),
            (".id(`pane-head-${pane}`)\n", ".id(`pane-head-${pane}`)\n      .relative()\n"),
            ('"close", "pane.close", { pane })));',
             '"close", "pane.close", { pane }))).children(hint(t, `pane:${pane}`));'),
        ],
    }),
    "quiet-toast": ("toast", {
        "main.js": [
            ("export default class Toast extends View {\n", """// Agents' news: a click goes to the agent.
const aboutAgent = p => p?.action?.name === "agent.focus";

export default class Toast extends View {
  init() { if (aboutAgent(props())) closeOverlay(props().overlay); }

"""),
            ("    const p = props() ?? {};\n", "    const p = props() ?? {};\n    if (aboutAgent(p)) return div();\n"),
        ],
    }),
}


def patched():
    """Every patched file's new text, or exit without having changed anything."""
    out = {}
    for name, (source, files) in PATCHES.items():
        for file, edits in files.items():
            text = (APP / "mods" / source / file).read_text()
            for anchor, replacement in edits:
                if not anchor:
                    text = replacement + text
                    continue
                if text.count(anchor) != 1:
                    sys.exit(f"{source}/{file}: expected once, found {text.count(anchor)} times:\n{anchor}")
                text = text.replace(anchor, replacement)
            out[name, file] = text
    return out


def link(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.is_symlink():
        target.unlink()
    elif target.exists():
        backup = target.with_name(target.name + ".before-myconf")
        if backup.exists():
            sys.exit(f"{target} is not a link, and {backup} already exists")
        target.rename(backup)
        print(f"kept your old {target.name} as {backup}")
    target.symlink_to(source)


def main():
    files = patched()
    for mod, names in SHARED.items():
        for file in names:
            shutil.copyfile(HERE / "mods/agent-board" / file, HERE / "mods" / mod / file)
    shutil.copyfile(HERE / "mods/vault/vaults.js", HERE / "mods/agent-board/vaults.js")
    for name, (source, _) in PATCHES.items():
        target = APP / "mods" / name
        shutil.copytree(APP / "mods" / source, target, dirs_exist_ok=True)
        if any(IMPORT in text for (mod, _), text in files.items() if mod == name):
            shutil.copyfile(HERE / "mods/agent-board/hint.js", target / "hint.js")
    for (name, file), text in files.items():
        (APP / "mods" / name / file).write_text(text)

    for mod in ("agent-board", *SHARED):
        link(HERE / "mods" / mod, APP / "mods" / mod)
    link(HERE / "layouts/board.json", APP / "layouts/board.json")
    link(HERE / "settings.json", APP / "settings.json")
    link(HERE / "keys.json", APP / "keys.json")
    link(HERE / "config.toml", CORE / "config.toml")
    for command in ("crew", "last-said"):
        link(HERE / "bin" / command, Path.home() / ".local/bin" / command)
    link(HERE / "skills/crew", Path.home() / ".claude/skills/crew")
    print("Herdr config linked.")


if __name__ == "__main__":
    main()
