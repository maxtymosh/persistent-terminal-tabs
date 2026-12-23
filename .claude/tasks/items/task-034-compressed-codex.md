# TASK-034 Recover compressed Codex chats

Max Tymoshyn requested a desktop fix and recovery of five saved conversations. Reproduce cold restore with only a compressed rollout, verify the native header without changing history, preserve exact profile selection and reject ambiguous identities. Check every saved Codex tab read-only, test the VSIX in isolated VS Code, integrate through the protected PR and install locally. Resume only requested conversations without a new turn. Preserve live panes and keep local recovery details private.

[Review and native qualification](../../../docs/development/compressed-recovery-verification.md) cover the local 1.6.3 candidate. The protected PR records integration. Check installed bytes and local session recovery separately.
