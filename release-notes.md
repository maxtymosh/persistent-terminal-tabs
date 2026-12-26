# Persistent Terminal Tabs 1.8.0

After a restart, unfinished Claude Code and Codex chats continue a few at a time, and finished ones sleep until you need them. Every working agent takes memory, so a large set of chats comes back step by step.

## Continue unfinished chats step by step

**Restore and Continue Previous Chats** in the Sessions toolbar asks the chats that stopped before their work was done to continue. At most six work at the same time. The others keep the purple warning triangle and follow by themselves as these finish.

- Chats that had finished sleep, marked with a gray moon. Click one to wake it.
- A chat with a command, a helper agent or a reminder still active when it stopped counts as unfinished.
- When chats work for long, one more starts every 20 minutes.
- Click a waiting chat to open it right away, without a message.
- Choose another number in `terminalTabs.continueAtOnce`. `0` starts all of them, five seconds apart.

Keep the window open until every chat had its turn. If you close or reload it earlier, choose the action again.

## Follow your recovery command

If you set your own command in `terminalTabs.recoveryCommand`:

- A chat connects to its tab as soon as it is running again, also after the command has ended.
- Tabs the command lists as sleeping show the gray moon right away.

## Fixes

- Idle chats fall asleep on time when the computer is busy.
- A chat with a repeating Claude Code reminder stays awake for as long as the reminder lasts, up to 30 days.
- `terminalTabs.autoSuspendHours` leaves a closed chat running while its command, helper agent or reminder is active, and when PTT cannot read its state. **Keep Awake** now applies to closed chats too.
- In a new window, status dots and automatic sleep work from the first chat on, without reloading the window.

## Good to know

- These features need tmux and have been tested on macOS.
- In a split group, a chat that comes back later opens in its own terminal tab. **Combine Group into Split View** puts all chats of the group side by side and also wakes the sleeping ones.

## Install the free extension

Download `persistent-terminal-tabs-1.8.0.vsix`, run **Extensions: Install from VSIX** in desktop VS Code and select the file. To activate an update, run **Developer: Restart Extension Host** when convenient. Updates are installed by hand. The ZIP includes the same extension, an installation prompt and SHA-256 checksums.
