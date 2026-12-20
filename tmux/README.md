# tmux agent state

Per-window agent status flags, set from Claude Code hooks and shown in the tmux
window list (`~/.tmux.local.conf`) as a marker next to each window:

- `🛂` — the agent **needs approval** (a permission prompt is up)
- `💬` — the agent **needs input** / has finished (alert)
- `🚧` — the agent is **working** (busy)
- `❌` — the turn **failed** (API error, failed tool) or was **interrupted** (Esc)
- nothing — idle

`Ctrl+Alt+u` jumps to the next alerting window (cmux's `⌘⇧U`); `Ctrl+Alt+c`
clears the markers on the current window.

**Any agent waiting.** The right edge of the first status row sums the waiting
agents across *all* sessions, e.g. `🛂 1 💬 3` (hidden when none are waiting);
clicking it jumps like `Ctrl+Alt+u`. Each `attention` event also posts a macOS
notification via `terminal-notifier` (`brew install terminal-notifier`) —
approval prompts play a sound — unless the terminal is frontmost *and* that
window is the one on screen. Clicking the notification focuses the terminal
(`AGENT_NOTIFY_APP`, default `org.alacritty`) and switches to the agent's pane.
The repeat `idle_prompt` nag after a finished turn doesn't re-notify.

## Files

- `agent-state.sh` — sets the per-window state flags; called from Claude Code hooks.
- `agent-jump.sh` — selects the next window with a pending alert (`Ctrl+Alt+u`).
- `tmux.conf` — keybindings.

The flags are per-window tmux options:

| option           | meaning                              | shown as          |
|------------------|--------------------------------------|-------------------|
| `@agent_alert`   | agent needs input / finished         | `💬` / `🛂` / `❌`|
| `@agent_kind`    | `approval` / `failure` / `input`     | `🛂` / `❌` / `💬`|
| `@agent_busy`    | agent is actively working            | `🚧`              |
| `@agent_busy_at` | epoch of last busy heartbeat         | (interrupt check) |
| `@agent_msg`     | latest notification text (on alert)  | —                 |

`@agent_alert` takes precedence over `@agent_busy` when both are set.

## Install

Symlink (or copy) the scripts and config into place:

```sh
ln -sf "$PWD/agent-state.sh" ~/.config/tmux/agent-state.sh
ln -sf "$PWD/agent-jump.sh"  ~/.config/tmux/agent-jump.sh
ln -sf "$PWD/tmux.conf"      ~/.tmux.conf
tmux source-file ~/.tmux.conf
```

## Claude Code hooks

The status flags are driven entirely by Claude Code hooks in
`~/.claude/settings.json`. Add the `hooks` block below (merge it with any
existing `hooks` you already have):

```json
{
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [ { "type": "command", "command": "~/.config/tmux/agent-state.sh working" } ] }
    ],
    "PreToolUse": [
      { "hooks": [ { "type": "command", "command": "~/.config/tmux/agent-state.sh working" } ] }
    ],
    "PostToolUse": [
      { "hooks": [ { "type": "command", "command": "~/.config/tmux/agent-state.sh working" } ] }
    ],
    "Stop": [
      { "hooks": [ { "type": "command", "command": "~/.config/tmux/agent-state.sh attention" } ] }
    ],
    "StopFailure": [
      { "hooks": [ { "type": "command", "command": "~/.config/tmux/agent-state.sh failure" } ] }
    ],
    "PostToolUseFailure": [
      { "hooks": [ { "type": "command", "command": "~/.config/tmux/agent-state.sh failure" } ] }
    ],
    "Notification": [
      { "hooks": [ { "type": "command", "command": "~/.config/tmux/agent-state.sh attention" } ] }
    ],
    "SessionEnd": [
      { "hooks": [ { "type": "command", "command": "~/.config/tmux/agent-state.sh clear" } ] }
    ]
  }
}
```

What each hook does:

- **UserPromptSubmit** → `working`: you submitted a prompt; show the 🚧 marker.
- **PreToolUse** / **PostToolUse** → `working`: the agent is running tools. This
  re-clears a stale `💬` when you unblock a paused agent (e.g. approving a
  permission), and refreshes the busy *heartbeat* (see below).
- **Stop** → `attention`: the turn ended; raise `💬`.
- **StopFailure** / **PostToolUseFailure** → `failure`: the turn died on an
  API error, or a tool call failed; raise `❌` with the error text beneath.
  (These do NOT fire on a user interrupt — see *Interrupt detection* below.)
- **Notification** → `attention`: the agent is waiting on you (permission/idle).
  The payload's machine-readable `notification_type` picks the marker:
  `permission_prompt` → `🛂` (needs approval), anything else → `💬`.
- **SessionEnd** → `clear`: Claude exited (`/exit`, Ctrl+D, …); drop all markers
  so a final `💬` doesn't linger once you're back at the shell.

The `attention` calls also read the hook's JSON payload from stdin (piped
automatically by Claude Code) and stash its `message` in `@agent_msg`, recording
*why* the agent stopped. No extra hook wiring is needed.

**Interrupt detection.** No hook fires on a user interrupt (Esc): `Stop`
explicitly doesn't fire on interrupts, and `StopFailure` / `PostToolUseFailure`
only cover API errors and failed tool calls — so a cancelled turn leaves
`@agent_busy` stuck at `1`. The window list detects this instead: a genuinely
working agent repaints its spinner constantly, so a window that claims busy
but whose heartbeat (`@agent_busy_at`, refreshed by every `working` hook) is
older than 15s *and* whose `window_activity` is also older than 15s gets the
`❌` marker. Resuming the agent (new prompt / tool use) flips it back to `🚧`;
`Ctrl+Alt+c` clears markers manually.

Hooks are read when a Claude Code session starts, so restart existing sessions
to pick up changes.

A ready-to-merge copy of this block lives in `settings.sample.json`.
