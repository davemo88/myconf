#!/usr/bin/env bash
# Live ripgrep in a tmux popup (C-M-r), like vim's :Rg. Typing re-runs rg;
# picking a match opens nvim at that line in a new side-by-side pane.
set -u

rg_cmd="rg --column --line-number --no-heading --color=always --smart-case"

sel=$(fzf --ansi --reverse --disabled \
      --bind "start:reload:$rg_cmd {q} || true" \
      --bind "change:reload:$rg_cmd {q} || true" \
      --bind ctrl-alt-r:abort \
      --delimiter : \
      --preview 'bat --color=always --style=numbers --highlight-line {2} {1} 2>/dev/null || sed -n {2}p {1}' \
      --preview-window 'up,55%,+{2}/2') || exit 0

file=${sel%%:*}
line=$(printf '%s' "$sel" | cut -d: -f2)
[ -n "$file" ] && tmux split-window -h -c "$PWD" -- nvim "+$line" "$file"
