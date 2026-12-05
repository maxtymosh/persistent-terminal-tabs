# TASK-030 — Claude chats started with account launchers

Owner: Max Tymoshyn. Reported 5 Dec, 2026: ✨ name + recap keeps failing with "Could not generate name + recap. No transcript found for this chat…", after the TASK-029 Codex repair shipped as 1.5.8.

Scope: bind each running Claude chat to its exact conversation, use it for name/recap, labels, restore, folder and suspend decisions, qualify the desktop 1.5.9 candidate, merge through required Quality CI and install the qualified VSIX. Public GitHub/Marketplace publication is outside this repair. Existing checkout and task claim `claude-unpinned-identity`; no linked worktree or other chat coordination.

Findings: the tab's `claude` wrapper pins the PTT id, but `claude-mitm` and the other account launchers bypass it, so every running Claude chat in Max's panel (nine) had its own conversation ID and nothing at its PTT id. Three Claude tabs fail with the reported toast; six manually named Codex tabs now run Claude, so ✨, the label and restore pointed at their earlier Codex chats. Claude's own PID record names the exact conversation; PTT already validated that record per pane for status.

Fix: bind from the validated record on every poll, keep the binding in the saved slice and a crash-safe ledger, and let the latest observed live agent decide what a tab holds. Chats that ended before 1.5.9 have no exact evidence and stay unbound (19 tabs at diagnosis); nothing is guessed.

Acceptance and handoff: [verification](../../../docs/development/claude-identity-verification.md). Local records and the frozen VSIX remain in the common Git artifact store at `norml/qa/claude-unpinned-identity/`. Native QA uses an isolated profile/home/socket, actual VS Code APIs and controlled CLIs, and reproduces the reported toast on shipped 1.5.8. Loaded desktop version and user-observed resolution remain separate from installation. No automatic restart of the user's window.
