# Persistent Terminal Tabs 1.8.1

After a restart, unfinished Claude Code and Codex chats continue a few at a time, and finished ones sleep until you need them. This update makes that return and automatic sleep more dependable.

## Fixes in 1.8.1

- A chat that pauses at its usage limit keeps its place in **Restore and Continue Previous Chats**, so fewer chats go on together when the limit resets.
- `terminalTabs.autoSuspendHours` leaves a closed chat running that waits for its usage limit to reset.
- Automatic sleep goes on for the other chats when PTT cannot read one of them.
- Waiting chats keep their turn when tmux does not answer for a moment.

## New since 1.7.0

- **Restore and Continue Previous Chats** lets at most six chats work at the same time. The others keep the purple warning triangle and follow by themselves. Choose another number in `terminalTabs.continueAtOnce`.
- Chats that had finished sleep, marked with a gray moon. Click one to wake it. A chat with a command, a helper agent or a reminder still active when it stopped counts as unfinished.
- With your own command in `terminalTabs.recoveryCommand`, a chat connects to its tab as soon as it is running again, and tabs the command lists as sleeping show the gray moon right away.
- **Keep Awake** and running background work now also protect closed chats from `terminalTabs.autoSuspendHours`.
- In a new window, status dots and automatic sleep work from the first chat on.

The [notes for 1.8.0](https://github.com/maxtymosh/persistent-terminal-tabs/releases/tag/v1.8.0) explain these in more detail.

## Good to know

- Keep the window open until every chat had its turn. If you close or reload it earlier, choose **Restore and Continue Previous Chats** again.
- These features need tmux and have been tested on macOS.
- In a split group, a chat that comes back later opens in its own terminal tab. **Combine Group into Split View** puts all chats of the group side by side and also wakes the sleeping ones.

## Install the free extension

Download `persistent-terminal-tabs-1.8.1.vsix`, run **Extensions: Install from VSIX** in desktop VS Code and select the file. To activate an update, run **Developer: Restart Extension Host** when convenient. Updates are installed by hand. The ZIP includes the same extension, an installation prompt and SHA-256 checksums.
