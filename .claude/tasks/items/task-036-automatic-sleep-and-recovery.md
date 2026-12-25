# TASK-036 Automatic sleep and recovery

Max on 24 Dec, 2026: "need to make sure that it happens automatically", about bringing chats back after a restart and closing the idle ones that fill the Mac's memory.

- After a restart, PTT runs `terminalTabs.recoveryCommand` when open tabs have lost their sessions. It then reconnects the running chats and shows the ones the command names as sleeping. Max's command is `ptt-auto` in the max-ptt skill. It continues chats that were cut off and leaves long-idle ones at rest.
- With `terminalTabs.autoSleepMinutes`, idle chats with a finished turn sleep and wake on a click. Keep Awake excludes one. A command skips the wait.
- Both are off by default for other users.

Accepted when a disposable VS Code shows both behaviours with a private tmux server, the installed package matches the reviewed source and no running chat is lost during installation. Still open until seen in real use: the first restart of the Mac and the first idle hour with Max's chats.

## State on 24 Dec, 2026

Built, reviewed and verified as 1.7.0. [Evidence](../../../docs/development/auto-sleep-verification.md). Two things can only be confirmed in real use: the first restart of the Mac and the first idle hour with Max's own chats. `~/.terminal-tabs/diag.log` records both: `recovery started`, `recovery ended` and `asleep after`.

## Seen in real use

- **First restart, 24 Dec, 2026 at 23:46: accepted.** 24 chats came back by themselves, 29 slept, none stayed interrupted. [Evidence](../../../docs/development/public-170-verification.md).
- **Second restart, 25 Dec, 2026 at 00:15.** The recovery ran again. It followed a full memory: 17 chats had continued at once. Max's `ptt-auto` now lets six work at a time and ends within seconds.
- **Public since 25 Dec, 2026** as [1.7.0](https://github.com/maxtymosh/persistent-terminal-tabs/releases/tag/v1.7.0), with a card in Tools.
- **First idle hour, 25 Dec, 2026 at 02:18: accepted.** 16 chats fell asleep by themselves and five more by 03:27. All had finished, none had a reminder to come, and the chat with one stayed awake. After the second restart the hour could begin only at 01:17, when the views reconnected.

Ideas from that night, taken up in [TASK-037](task-037-gentle-return.md):

- Mark sleeping tabs while the recovery command still runs, instead of when it ends.
- Connect a chat to VS Code when it comes back after the command has ended. Until then it is blue or yellow and needs a click.
- Give the reading before sleep more time. On a computer that swaps, half of the 8-second readings failed, and a chat that cannot be read stays awake.
