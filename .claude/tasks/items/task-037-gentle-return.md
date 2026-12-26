# TASK-037 Bring many chats back gently

Max on 25 Dec, 2026: "okay let's update all that and release", about the follow-ups that [TASK-036](task-036-automatic-sleep-and-recovery.md) had listed after the first two real restarts.

- Tabs the recovery command lists as sleeping show it while the command still runs.
- A chat connects to VS Code whenever it comes back, also after the command has ended.
- The reading before sleep gets more time, and a failed one no longer restarts the idle hour.
- Restore and Continue lets a few chats work at a time. This is the public answer to the full memory of 25 Dec, when 17 chats had continued at once.

Found on the way and included:

- Claude Code restores reminders on resume and keeps recurring ones for 30 days. PTT counted on seven.
- The 12-hour rule for closed chats could stop one at work when its state could not be read. It also ignored background tasks, reminders and Keep Awake.
- A stopped chat counted as finished when its turn had ended, although its command or helper agent was still running.
- A window that started without saved chats had no status checks until it was reloaded.

Accepted when a disposable VS Code shows the behavior with a private tmux server, the public package matches the reviewed source and the desktop runs it without losing a chat. Still open until seen in real use: the first restart of the Mac with this version. `~/.terminal-tabs/diag.log` records `recovery connects` for chats that return late.

## State on 25 Dec, 2026

Public as [1.8.0](https://github.com/maxtymosh/persistent-terminal-tabs/releases/tag/v1.8.0) and installed on Max's desktop. An independent review found ten weak spots, all fixed. [Evidence](../../../docs/development/public-180-verification.md).

Open until seen in real use:

1. The first restart of the Mac with 1.8.0 loaded. Compare `recovery started`, `recovery connects`, `recovery ended` and the load with the two restarts of the night of 24 Dec.
2. The idle hours on a busy day. `asleep after` should follow about an hour after the last use, also while the Mac swaps.

`max-ptt` 1.3.0 and 1.4.0 carry the same two findings: reminders survive a restart, and a chat with running background work is unfinished.
