# Persistent Terminal Tabs 1.7.0

Claude Code and Codex chats can now fall asleep when you are not using them. Every open chat uses memory, and a few dozen of them can slow a computer down.

## Let idle chats sleep

Set `terminalTabs.autoSleepMinutes`, for example to `60`. After an idle hour, PTT ends the chat's process and keeps its tab, marked with a gray moon. Click the tab to continue the same conversation. The setting is off until you choose a time.

A chat stays awake while it or one of its helper agents works, waits for your answer, holds text you have not sent, runs a command in the background or has a reminder set. A turn that stopped at a usage limit counts as unfinished work. When PTT cannot tell, it leaves the chat awake.

- **Put Idle Chats to Sleep Now** in the Sessions menu skips the wait.
- **Keep Awake On/Off** in a chat's right-click menu excludes that chat.

## See what happened to a chat

- **Gray moon:** asleep. Click to wake it.
- **Purple warning triangle:** the chat was open when its session stopped, for example during a restart.
- **Empty circle:** closed or not used yet.

## Start your own recovery script

If you have a script that brings your chats back after a restart, PTT can run it for you. Set it in `terminalTabs.recoveryCommand`. Without one, **Restore Previous Tabs** and **Restore and Continue Previous Chats** in the Sessions toolbar work as they did.

## Fixes

- `terminalTabs.autoSuspendHours` leaves closed chats running while they work or wait for you.
- A Claude chat that moved to another folder while working reopens in the folder it started in, where Claude can find its history.

## Good to know

- Automatic sleep needs tmux and has been tested on macOS. Elsewhere, a chat stays awake if PTT cannot read its state.
- Waking a chat resumes its saved history. Programs that ran inside the chat do not come back.

## Install the free extension

Download `persistent-terminal-tabs-1.7.0.vsix`, run **Extensions: Install from VSIX** in desktop VS Code and select the file. To activate an update, run **Developer: Restart Extension Host** when convenient. Updates are installed by hand. The ZIP includes the same extension, an installation prompt and SHA-256 checksums.
