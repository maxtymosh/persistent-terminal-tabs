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

## State on 25 Dec, 2026, 15:55

Code, tests and texts for 1.8.0 are on branch `feat/gentle-restore`. Not pushed, not built as a package, not installed, not public. All 136 tests passed, and the tests notice each of the 32 rules when it is broken on purpose. Disposable VS Code runs passed for Restore and Continue and for late chats, typing and pasting included.

Next, in this order:

1. Independent review of the two code commits. The first one was stopped by a usage limit before it reported.
2. `npm run package`, then `.git/norml/qa/public-180/`: `take.py`, `freeze.py`, `upgrade.py`, `check-install.py`. Native runs on the unpacked package: `.git/norml/qa/gentle-restore/run.py` and `.git/norml/qa/auto-sleep/run.py`. The last step of `late` waits for two woken agents since its last run.
3. `docs/development/public-180-verification.md`, `gate.py`, PR, Quality, merge, release, `verify-downloads.py`, delivery record.
4. `max-ptt`: Claude restores reminders on resume. Correct the continue message, the seven days in `lostReminder` and the standard, and say that late chats now connect by themselves.
5. Personal setup 1.33.0: the draft and its `apply.py` are in `norml-claude-skills/.git/norml/drafts/personal-setup-133/`. Then run the setup on Max's Mac and replace the Terminal Cockpit section in the personal file.
