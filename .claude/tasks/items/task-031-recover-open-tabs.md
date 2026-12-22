# TASK-031 — Recover previously open tabs

Max Tymoshyn requested this on 22 Dec, 2026. The desktop target is local VS Code only. Keep the existing window, agents and provider data intact.

Save which tmux tabs were open before a sudden loss. Use purple for a missing session because filled gray already signals unknown work. Preserve idle outlines and existing live indicators. A click reopens one chat. A single command restores the missing set, including surviving detached sessions, in group order. Deliberate close, Suspend and Drop opt out.

Verify cold loss, partial recovery, surviving processes, restart and explicit close in isolated fixtures. Check the frozen VSIX in a disposable VS Code profile before guarded merge and local installation. No public release.

[Source review and native results](../../../docs/development/recovery-verification.md) cover the desktop candidate. Preserve the frozen VSIX and local delivery record in the Git common directory under `norml/qa/recover-open-tabs/`. The guarded PR records the integration result. The user's running host stays untouched until their next extension restart. Existing chats lost before the first recorded open set cannot be reconstructed automatically.
