// A space's logo: `.logo.*` or `logo.*` (svg, png, jpg, jpeg, webp) in its root,
// which is ~/<space name> if there is one, else the folder Herdr has for it.
// Herdr only draws pictures from its config folder, so each is copied there,
// named by its contents, since a changed picture under an old name isn't reread.

import { checking, exec, setShared, shared, spaces } from "herdr";

const FIND = `
store="$HOME/.config/herdr-app/space-logos"
while [ $# -ge 3 ]; do
  id=$1 name=$2 root=$3; shift 3
  [ -n "$name" ] && [ -d "$HOME/$name" ] && root="$HOME/$name"
  [ -n "$root" ] || continue
  for file in "$root"/.logo.* "$root"/logo.*; do
    case "$file" in *.svg|*.png|*.jpg|*.jpeg|*.webp) ;; *) continue ;; esac
    [ -f "$file" ] || continue
    copy="$id-$(cksum < "$file" | cut -d' ' -f1).\${file##*.}"
    if [ ! -f "$store/$copy" ]; then
      mkdir -p "$store" && rm -f "$store/$id"-* && cp "$file" "$store/$copy" || continue
    fi
    echo "$id space-logos/$copy"
    break
  done
done`;

export const logoOf = space => shared("space.logos")?.[space];

export async function findLogos() {
  if (checking()) return;
  const local = spaces().filter(s => !s.machine);
  const { code, stdout, stderr } = await exec("/bin/sh", ["-c", FIND, "logos", ...local.flatMap(s => [s.id, s.name, s.folder])]);
  if (code !== 0) throw new Error(`Looking for space logos: ${stderr}`);
  const found = Object.fromEntries(stdout.trim().split("\n").filter(Boolean).map(line => line.split(" ")));
  if (JSON.stringify(found) !== JSON.stringify(shared("space.logos") ?? {})) setShared("space.logos", found);
}
