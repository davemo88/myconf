#!/usr/bin/env python3
"""Link this Herdr config into place and (re)build the hint-pane mod.

Run after cloning, after editing a mod here (Herdr doesn't watch through the
links; relinking makes it reload), and after a Herdr update.

hint-pane is Herdr's own pane header with hint letters added. It is generated
from the installed version, so it isn't kept in this repo. If Herdr changed the code a letter attaches
to, this stops before writing anything and names the spot.
"""
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = Path.home() / ".config/herdr-app"
CORE = Path.home() / ".config/herdr-core"
IMPORT = 'import { hint } from "./hint.js";\n'
SHARED = ("hint.js", "callsign.js")  # kept in agent-board, copied to hints

# generated mod: (shipped mod, {file: [(anchor, replacement)]})
PATCHES = {
    "hint-pane": ("sheet-pane", {
        "main.js": [
            (".id(`pane-head-${pane}`)\n", ".id(`pane-head-${pane}`)\n      .relative()\n"),
            ('"close", "pane.close", { pane })));',
             '"close", "pane.close", { pane }))).children(hint(t, `pane:${pane}`, 10));'),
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
                if text.count(anchor) != 1:
                    sys.exit(f"{source}/{file}: expected once, found {text.count(anchor)} times:\n{anchor}")
                text = text.replace(anchor, replacement)
            out[name, file] = IMPORT + text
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
    for file in SHARED:
        shutil.copyfile(HERE / "mods/agent-board" / file, HERE / "mods/hints" / file)
    for name, (source, _) in PATCHES.items():
        target = APP / "mods" / name
        shutil.copytree(APP / "mods" / source, target, dirs_exist_ok=True)
        shutil.copyfile(HERE / "mods/agent-board/hint.js", target / "hint.js")
    for (name, file), text in files.items():
        (APP / "mods" / name / file).write_text(text)

    for mod in ("agent-board", "hints"):
        link(HERE / "mods" / mod, APP / "mods" / mod)
    link(HERE / "layouts/board.json", APP / "layouts/board.json")
    link(HERE / "settings.json", APP / "settings.json")
    link(HERE / "keys.json", APP / "keys.json")
    link(HERE / "config.toml", CORE / "config.toml")
    link(HERE / "bin/crew", Path.home() / ".local/bin/crew")
    link(HERE / "skills/crew", Path.home() / ".claude/skills/crew")
    print("Herdr config linked.")


if __name__ == "__main__":
    main()
