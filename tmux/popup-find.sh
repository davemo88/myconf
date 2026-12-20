#!/usr/bin/env bash
# fzf file picker in a tmux popup (C-M-f). Picking a file opens it in nvim
# in a new side-by-side pane; the same key (or Esc) closes the popup.
set -u

sel=$(fd --type f --hidden --follow --exclude .git \
  | fzf --reverse \
        --bind ctrl-alt-f:abort \
        --preview 'bat --color=always --style=numbers {} 2>/dev/null || cat {}' \
        --preview-window 'right,55%') || exit 0

[ -n "$sel" ] && tmux split-window -h -c "$PWD" -- nvim "$sel"
