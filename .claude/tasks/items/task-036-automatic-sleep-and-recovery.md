# TASK-036 Automatic sleep and recovery

Max on 24 Dec, 2026: "need to make sure that it happens automatically", about bringing chats back after a restart and closing the idle ones that fill the Mac's memory.

- After a restart, PTT runs `terminalTabs.recoveryCommand` when open tabs have lost their sessions. It then reconnects the running chats and shows the ones the command names as sleeping. Max's command is `ptt-auto` in the max-ptt skill. It continues chats that were cut off and leaves long-idle ones at rest.
- With `terminalTabs.autoSleepMinutes`, idle chats sleep and wake on a click. Keep Awake excludes one. A command skips the wait.
- Both are off by default for other users.

Accepted when a disposable VS Code shows both behaviours with a private tmux server, the installed package matches the reviewed source and no running chat is lost during installation. Still open until seen in real use: the first restart of the Mac and the first idle hour with Max's chats.
