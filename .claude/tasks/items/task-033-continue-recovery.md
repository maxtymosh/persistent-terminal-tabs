# TASK-033 — Continue work after a crash

Max Tymoshyn requested continuation after reopening stopped chats on 22 Dec, 2026. Target the local desktop. Preserve the current window and active processes.

Add an explicit restore action that submits one continuation prompt to the saved Claude or Codex conversation. Keep ordinary opens and startup quiet. Leave surviving processes intact and avoid input injection. Cover both CLI argument lists, overlapping requests, failed probes, missing history and the retry shell. Verify the packaged runtime in disposable VS Code and tmux before local delivery.
