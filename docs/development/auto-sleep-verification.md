# TASK-036 desktop qualification

Claude worked in the owning session and reviewed the change for Max Tymoshyn on 24 Dec, 2026. A second agent without this context reviewed the first complete version. The baseline is main at 435f6c0, PTT 1.6.4. Public distribution is outside this delivery.

## Behavior and review

The reviewer found six defects and reproduced them. All are fixed at 788ce76, each with a test, and its reproductions no longer end the wrong chat:

1. A chat waiting for its usage limit could be put to sleep, and Claude would not have continued it.
2. A tmux reading that another refresh had discarded could decide what stops.
3. Putting idle chats to sleep by hand could lose a draft typed after the check.
4. Jobs started beside the agent, and further panes, were not seen although ending a session ends them.
5. A sentence containing a tab ID could hide an interrupted chat.
6. A window reload during a recovery started a second one.

Its hardening advice was applied too: a margin after a reminder's time, a check that PTT can find the Codex conversation again, and no 12-hour suspension of closed chats that work or wait. One point stays with the user's launchers: PTT saves the home of a Codex history, not the account that last ran it.

Trials against real chats, without effect on them, corrected the rules twice more. Claude reports idle while helper agents still write, and it adds notes to the history of an idle chat. Of 17 usage-limit pauses in nine days, 7 had ended their turn normally. The final rules keep all 20 completed waits awake. With 41 chats running, they chose the 10 that had been idle for more than two and a half hours.

Each rule was removed from the compiled code in turn, 22 in all. A test failed every time. Strict type checking, lint and all 126 tests passed. The runtime audit found no vulnerabilities, and the full audit none of high severity.

## Native verification and release verdict

The frozen 1.7.0 VSIX from 788ce76da2c0c4b500b7495f05dafc3cbb00f433 has SHA-256 39f012ab9c581b4b6296729dc5fa84b01d7cac275cfad0a4c49f8fa31d5c423e. Later commits change only evidence and task records, which are not packaged. Evidence, the harness and the installer are under norml/qa/auto-sleep in the common Git directory. The previous 1.6.4 installer is kept for rollback.

Two disposable VS Code 1.145.2 macOS arm64 hosts loaded this package with a private workspace, home and tmux server. Small programs stood in for Claude and wrote the same status record. The user's own tmux socket was hidden from both hosts.

- **Sleep.** Of six chats only the idle one slept. The selected one, one at work, one with unsent text, one with a background command and one waiting for its usage limit stayed. The keyboard stayed in the selected chat. A click resumed the same conversation without a prompt.
- **Recovery.** The harness ended the whole tmux server between the two hosts, as a restart does. The recovery command ran once. The two chats it started reconnected, the one it named showed a crescent, and the three that did not return kept the purple triangle. The new tmux server carried none of VS Code's internal variables.

These checks use stand-ins for the agents. No reboot, live model turn or memory load test was part of this. The first real restart and the first real idle hour remain open in TASK-036. Ship this digest for local installation after protected integration.
