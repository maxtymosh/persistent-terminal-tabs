# TASK-029 — Codex naming and idle indicators

Owner: Max Tymoshyn. Requested December 2, 2026 with a screenshot showing “Codex conversation has no message text yet” and grey indicators on live chats.

Scope: repair naming recovery and false unknown state, qualify the desktop 1.5.8 candidate, merge through required Quality CI and install the qualified VSIX. Public GitHub/Marketplace publication is outside this repair. Existing checkout and task claim `codex-recap-status`; no linked worktree or other chat coordination.

Findings: 21 of 22 unknown live statuses were verified Codex processes using a project-only title. Their status becomes idle only when that title matches the observed pane directory basename. Empty/missing/unrelated title or missing foreground process stays unknown. Existing spinner and approval phases keep priority.

Naming: the screenshot chat was subsequently named and its messages were readable. The original timing failure was not reproduced. Empty-page recovery and image-first filtering are independently reproduced with controlled regressions; a real read-only history plus existing-provider naming call succeeded for the repair conversation. No history mutation, identity guessing, provider credential change or user chat rename was used in verification.

Acceptance and handoff: [verification](../../../docs/development/codex-recap-status-verification.md). Local records and frozen VSIX remain in the common Git artifact store at `norml/qa/codex-recap-status/`. Native QA uses an isolated profile/home/socket, actual VS Code APIs and controlled CLIs. Loaded desktop version and user-observed resolution remain separate from installation. No automatic restart of the user's window.
