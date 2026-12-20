#!/usr/bin/env bash
# Update the per-window agent-state flags read by the tmux window list.
# Wired up from Claude Code hooks (see README.md):
#   agent-state.sh working    -> agent is actively working   (🚧)
#   agent-state.sh attention  -> agent finished / needs input (💬 alert)
#
# "working" also clears any pending alert, so resuming a blocked agent (e.g.
# approving a permission, which fires PreToolUse but not UserPromptSubmit)
# correctly drops the 💬 instead of leaving it stuck.
#
# "attention" also captures the hook's JSON payload (on stdin) and stashes the
# notification text in @agent_msg, recording *why* the agent stopped. Falls back to "done" when there's no message (e.g. Stop hook).
# The payload's notification_type further splits attention into two kinds
# (@agent_kind): "approval" for permission_prompt (🛂) vs "input" for
# everything else — idle, done (💬).
#
#   agent-state.sh failure    -> the turn/tool died: API error, failed tool
#                                (StopFailure / PostToolUseFailure) (❌)
#   agent-state.sh clear      -> agent exited; drop all markers (SessionEnd)
#
# "attention" also posts a macOS notification (terminal-notifier) unless you're
# already looking at that window; clicking it focuses the terminal + window.
set -u
[ -n "${TMUX_PANE:-}" ] || exit 0

# Bundle id of the terminal that hosts tmux (focused when a notification is clicked).
TERM_APP=${AGENT_NOTIFY_APP:-org.alacritty}

set_flags() { tmux set -w -t "$TMUX_PANE" @agent_busy "$1" \; set -w -t "$TMUX_PANE" @agent_alert "$2" 2>/dev/null; }

# notify KIND MSG — skipped when the terminal is frontmost and this pane's
# window is the one on screen.
notify() {
  command -v terminal-notifier >/dev/null || return 0
  local front onscreen win
  front=$(lsappinfo info -only bundleid "$(lsappinfo front)" 2>/dev/null)
  onscreen=$(tmux display -p -t "$TMUX_PANE" '#{&&:#{window_active},#{session_attached}}' 2>/dev/null)
  case "$front" in *"\"$TERM_APP\""*) [ "$onscreen" = 1 ] && return 0 ;; esac
  win=$(tmux display -p -t "$TMUX_PANE" '#{window_index}: #{window_name}' 2>/dev/null)
  local title="💬 Claude needs input" sound=()
  [ "$1" = approval ] && { title="🛂 Claude needs approval"; sound=(-sound default); }
  # Backgrounded + detached so the hook returns immediately.
  terminal-notifier -title "$title" -subtitle "$win" -message "$2" \
    -group "agent-$TMUX_PANE" -activate "$TERM_APP" ${sound[@]+"${sound[@]}"} \
    -execute "$(command -v tmux) switch-client -t '$TMUX_PANE'" \
    </dev/null >/dev/null 2>&1 &
  disown
}

case "${1:-}" in
  working)
    set_flags 1 0
    # Heartbeat so the window list can flag a stale "busy" as interrupted if the
    # agent is cancelled mid-action and no Stop/*Failure hook ever fires.
    tmux set -w -t "$TMUX_PANE" @agent_busy_at "$(date +%s)" 2>/dev/null
    ;;
  attention|failure)
    # \x1f-separated (not tab: tab is IFS whitespace, so an empty
    # notification_type — e.g. from the Stop hook — would collapse away
    # and shift the message into ntype).
    IFS=$'\x1f' read -r ntype msg < <(python3 -c 'import sys,json
try:
    d = json.load(sys.stdin)
    msg = d.get("message") or d.get("error_message") \
          or (d.get("tool_name","") and d["tool_name"] + " failed") or ""
    print(str(d.get("notification_type","")) + "\x1f" + " ".join(str(msg).split()))
except Exception:
    pass' 2>/dev/null)
    msg=$(printf '%s' "${msg:-}" | cut -c1-200)
    if [ "$1" = "failure" ]; then
      kind=failure; [ -z "$msg" ] && msg="failed"
    else
      kind=input; [ "${ntype:-}" = "permission_prompt" ] && kind=approval
      [ -z "$msg" ] && msg="done"
      # The idle_prompt nag repeats the Stop alert already raised; don't re-notify.
      prev=$(tmux display -p -t "$TMUX_PANE" '#{@agent_alert}' 2>/dev/null)
      [ "${ntype:-}" = idle_prompt ] && [ "$prev" = 1 ] || notify "$kind" "$msg"
    fi
    set_flags 0 1
    tmux set -w -t "$TMUX_PANE" @agent_msg "$msg" \; \
         set -w -t "$TMUX_PANE" @agent_kind "$kind" 2>/dev/null
    ;;
  clear)
    set_flags 0 0
    tmux set -w -t "$TMUX_PANE" -u @agent_msg \; \
         set -w -t "$TMUX_PANE" -u @agent_kind 2>/dev/null
    ;;
esac
exit 0
