# TASK-036 Automatic sleep and recovery

Max on 24 Dec, 2026: "need to make sure that it happens automatically", about bringing chats back after a restart and closing the idle ones that fill the Mac's memory.

- After a restart, PTT runs `terminalTabs.recoveryCommand` when open tabs have lost their sessions. It then reconnects the running chats and shows the ones the command names as sleeping. Max's command is `ptt-auto` in the max-ptt skill. It continues chats that were cut off and leaves long-idle ones at rest.
- With `terminalTabs.autoSleepMinutes`, idle chats with a finished turn sleep and wake on a click. Keep Awake excludes one. A command skips the wait.
- Both are off by default for other users.

Accepted when a disposable VS Code shows both behaviours with a private tmux server, the installed package matches the reviewed source and no running chat is lost during installation. Still open until seen in real use: the first restart of the Mac and the first idle hour with Max's chats.

## State on 24 Dec, 2026, 17:45: built and tested, not merged, not installed

Work stopped at a usage limit. Branch `feat/automatic-recovery-and-sleep`, claim session `claude-ptt-auto-99dcb876`. No automatic behaviour is active on Max's Mac yet. By hand, `max-ptt` restores everything.

Left to do, in this order:

1. Independent review of the whole branch. The first one was stopped before it reported.
2. Rebuild the package. The native test passed on 8dc1a92, before unfinished turns and recently written Codex histories were ruled out. Run `run.py` in `.git/norml/qa/auto-sleep` again with the new package.
3. Finish `verification-draft.md` there, move it to `docs/development/auto-sleep-verification.md`, add the gate record, open the PR, pass Quality and merge.
4. Install the VSIX locally. Compare panes and saved tabs before and after.
5. Back up VS Code's user settings, then add `terminalTabs.autoSleepMinutes` 60 and `terminalTabs.recoveryCommand` with the path of `ptt-auto` in the max-ptt skill. Max then runs **Developer: Restart Extension Host** once.
6. Merge `feat/max-ptt-automatic` in max-personal-skills. It is pushed and describes this behaviour.

Open question: Claude can ask "Resume from summary or full session?" when a long chat wakes. Two variables in its program look related (`CLAUDE_CODE_RESUME_THRESHOLD_MINUTES`, `CLAUDE_CODE_RESUME_TOKEN_THRESHOLD`) but are not documented, so nothing uses them.
