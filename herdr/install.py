#!/usr/bin/env python3
"""Link this Herdr config into place and (re)build the hint-* mods.

Run after cloning, after editing a mod here (Herdr doesn't watch through the
links; relinking makes it reload), and after a Herdr update.

hint-side, hint-tabs and hint-pane are Herdr's own sidebar, tab bar and pane
header with hint letters added. They are generated from the installed version,
so they aren't kept in this repo. If Herdr changed the code a letter attaches
to, this stops before writing anything and names the spot.
"""
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = Path.home() / ".config/herdr-app"
CORE = Path.home() / ".config/herdr-core"
IMPORT = 'import { hint } from "./hint.js";\n'

# generated mod: (shipped mod, {file: [(anchor, replacement)]})
PATCHES = {
    "hint-side": ("sheet-side", {
        "spaces.js": [
            (": div().flex_1()),\n      );",
             ": div().flex_1()),\n      ).children(hint(t, `space:${w.id}`));"),
            (".child(glyph(w.status))));",
             ".child(glyph(w.status))).children(hint(t, `space:${w.id}`)));"),
        ],
        "main.js": [
            ('() => run("app.settings"))\n      .relative()',
             '() => run("app.settings"))\n      .relative().children(hint(t, "settings"))'),
            ('"New space", () => run("space.new"))',
             '"New space", () => run("space.new")).relative().children(hint(t, "new-space"))'),
        ],
    }),
    "hint-tabs": ("sheet-tabs", {
        "main.js": [
            (".child(tab)\n", ".child(tab).children(hint(t, `tab:${c.id}`, c.active && !compact ? 12 : 4))\n"),
            ('mod: "new-menu", kind: "popup", width: 250, height: 512 }))))',
             'mod: "new-menu", kind: "popup", width: 250, height: 512 })).relative().children(hint(t, "new-tab"))))'),
            (".when(panelLabels, el => el.child(label));",
             ".when(panelLabels, el => el.child(label)).relative().children(hint(t, `panel:${id}`));"),
        ],
    }),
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
    hint = HERE / "mods/agent-board/hint.js"
    shutil.copyfile(hint, HERE / "mods/hints/hint.js")
    for name, (source, _) in PATCHES.items():
        target = APP / "mods" / name
        shutil.copytree(APP / "mods" / source, target, dirs_exist_ok=True)
        shutil.copyfile(hint, target / "hint.js")
    for (name, file), text in files.items():
        (APP / "mods" / name / file).write_text(text)

    for mod in ("agent-board", "hints"):
        link(HERE / "mods" / mod, APP / "mods" / mod)
    link(HERE / "layouts/board.json", APP / "layouts/board.json")
    link(HERE / "settings.json", APP / "settings.json")
    link(HERE / "keys.json", APP / "keys.json")
    link(HERE / "config.toml", CORE / "config.toml")
    print("Herdr config linked.")


if __name__ == "__main__":
    main()
