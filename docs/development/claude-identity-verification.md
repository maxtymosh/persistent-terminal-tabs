# Claude conversation identity verification

5 Dec, 2026. TASK-030. Max Tymoshyn reported that ✨ name + recap keeps failing with "Could not generate name + recap. No transcript found for this chat…". Reviewer: Claude (Opus 5.5) owning-session self-review for Max Tymoshyn; no independent reviewer is claimed.

## Diagnosis

- The failing path is Claude's. A Codex tab logs a Codex-history diagnostic before "No transcript found"; the toast and all four logged failures (17:14:36, 17:22:25, 17:22:28 and, after reload, 17:22:49 UTC) begin with "No transcript found".
- The tab's `claude` wrapper pins `--session-id <PTT id>`. Account launchers (`claude-mitm` and the other `claude-<name>` commands) and `command claude` bypass it, so Claude picks its own conversation ID. Name/recap, automatic naming, cold restore and folder reconcile all looked only for `<PTT id>.jsonl`.
- Read-only inventory of the live panes: all nine running Claude chats were started unpinned, so none has a transcript at its PTT id, and each PID record names a conversation whose transcript exists.
  - Three are Claude tabs ("chat 4", "chat 5", "Email Newsletter"): ✨ fails with the reported toast and "chat N" never names itself.
  - Six are manually named Codex tabs that now run Claude in place of their earlier Codex chat, including the "PTT" tab running this chat. ✨ goes to the earlier Codex chat, the label says Codex, and restore would reopen the Codex chat.
- Nineteen more Claude tabs with nothing at their PTT id run no chat (18 suspended, one plain shell). They cannot be matched; see Limits.
- When a PTT id holds an older chat, ✨ and restore used that older chat. No live tab is in that state now; the regression and native cases cover it.
- TASK-029 (1.5.8) repaired Codex history recovery only; this path was untouched, so the failure continued after that release.

## Scope and source review

Base: `e9672c911bb2f0288f577d4457d09e90e5c1a419`, public and installed 1.5.8. No other main changes, open PRs or active claims. Existing checkout on `fix/claude-unpinned-identity` with task claim `claude-unpinned-identity`; no linked worktree. Source commit `4b2042d947d6c23fc3d744c821775d9a6fd146f9`.

Included changes:

- `claude-status.ts` reads Claude's PID record once and returns both status and the exact conversation ID. The ID is accepted only when pid, process start, interactive kind and tmux session match the verified foreground process of that pane, and only as a canonical UUID.
- `tmux.ts` carries the ID in the existing snapshot (no extra probe). The tab wrapper resumes `TT_CLAUDE_SESSION_ID` first, then the PTT-id transcript, else pins a new conversation; explicit session flags still pass through.
- `state.ts` saves `claudeSessionId` and `activeAgent` in the slice and in the crash-safe `claude-links.json` ledger, which survives a stale slice save, and defines one rule for which conversation a tab holds.
- `extension.ts` binds on every applied snapshot (errors logged, never fatal to polling), names newly bound "chat N" tabs, and uses the binding for ✨, automatic recap, labels, cold restore, folder reconcile and suspend safety.
- `recaps.ts` looks up the bound conversation instead of the PTT id.
- Version 1.5.9 for local desktop delivery; shipped changelog entry; architecture record.

Review covered process ownership, malformed and foreign records, shell interpolation of the bound ID, precedence for tabs that hold several agents' conversations, a running foreign agent, stale saved slices, explicit and automatic recap racing, suspend of a chat that differs from the bound one, folder resolution, account-profile record locations and packaged file boundaries. Findings:

- `resolveLaunchCwd` now receives the resumed ID; it reads the ID only for Claude, so Codex, Grok and Antigravity restore is unchanged. The cold-launch transcript check already used the resumed ID.
- The bound ID is interpolated into `--resume` and the `TT_CLAUDE_SESSION_ID` export only after UUID validation at every entry point (record, ledger, saved slice).
- With no observed live agent saved, precedence is exactly the previous order (Antigravity, Grok, Codex, then the tab's recipe).
- All four account profiles link `sessions` to `~/.claude/sessions`, so records of account-launcher chats are where PTT reads them. All nine live Claude panes resolve to their exact conversations.
- An inserted function had displaced the `agentDisplayName` doc comment; restored before commit. An early draft lowercased the ID; reverted, because the exact ID names the transcript file.

No blocking finding remains. Saved formats, manual title locks, provider authentication and running sessions are unchanged.

## Automated checks

- Pinned Node 22.22.2, `npm ci --ignore-scripts`; `npm run check` passes strict types, zero-warning lint, 86 tests, and the audit admission (no high or critical advisory). No dependency changed (the lockfile differs only in its two version fields), so the twelve moderate development-only advisory entries disclosed in TASK-029 remain; no forced upgrade.
- Six new tests in `test/claude-identity.test.cjs` cover record validation, recap lookup, precedence and the ledger, the tmux snapshot, the real launch script and zsh wrapper, and an extension journey through mocked VS Code. Run against the base source with identical test bytes, all six fail; on the fix all six pass.
- Existing 50/100-chat mocks, status, identity and persistence tests pass. No mass real-chat load test was launched.

## Native and package acceptance

Actual VS Code 1.145.2, macOS 26.6 (25G72), arm64. Tester: Claude owning session, 5 Dec, 2026. Isolated home, profile, extensions directory and private tmux socket; the isolated server starts with the isolated HOME before activation. Live fixtures are an inert compiled process named `claude`, each with the PID record Claude writes for an unpinned interactive chat; a controlled provider CLI records naming prompts and resume launches. The harness loads the runtime extracted from the VSIX into a development host and drives its real registered commands (`terminalTabs.regenerateChat`, `terminalTabs.openTab`, `terminalTabs.refresh`), real TreeDataProvider and native terminals. No real chat is driven and no provider authentication is simulated as real.

| Journey | Shipped 1.5.8 (`f247bb7f…`) | Frozen 1.5.9 (`e13aa5ff…`) |
| --- | --- | --- |
| Live unpinned "chat N" tabs bind and auto-name from their own chats; older PTT-id chat never read | FAIL: stay "chat 4"/"chat 5" | PASS |
| ✨ on a live unpinned chat with nothing at its PTT id | FAIL: "Could not generate name + recap. No transcript found for this chat. See the Persistent Terminal Tabs output for details." | PASS: no toast, named from its chat |
| ✨ on a live unpinned chat whose PTT id holds an older chat | FAIL: recapped the older chat | PASS: recaps the running chat |
| Manually named Codex tab now running Claude | FAIL: label "Codex"; ✨ goes to the Codex conversation (the fixture has no Codex history, so a toast; with real history it recaps the earlier Codex chat) | PASS: label "Claude", ✨ recaps the running Claude chat, manual name and Codex binding kept |
| Cold restore of a bound tab | FAIL: no resume | PASS: `--resume <bound>` in the bound chat's folder, `TT_CLAUDE_SESSION_ID` set, isolated socket, terminal "Claude · …", named from the bound chat |
| Claude status dot from the PID record (idle yellow, busy blue, waiting bell, idle) | PASS | PASS |
| Live fixture pane PIDs unchanged | PASS | PASS |

Automatic naming started one provider call per newly bound "chat N" tab, none for the manually named tab.

The user's real `terminal-tabs` server kept the same panes during every run, and none of the fixture session names exist on it. Harness corrections, not product failures: a shell quoting error once ran the candidate twice and left a stale 1.5.8 record (detected from the record; no isolated process remained), and after the Codex-tab journey was added, a ledger expectation still listed two bindings while the candidate correctly wrote three. The final results above come from one unchanged harness (SHA-256 `0a0784e44bf11915540a0945fd1d14f6b584861478ac6e2d46386f24279b07a4`) run against both builds.

Frozen desktop VSIX SHA-256: `e13aa5ffc97f9fae18f6087d5b5473a112c6e272ab40784492f13314d389ab83`, packaged from `4b2042d`. Package verification proves manifest/version, the public allowlist and all 19 compiled runtime module bytes. The native run used these exact extracted bytes (all 27 packaged files compared equal). Later documentation and gate changes do not alter the runtime, manifest or bundled changelog. Frozen bytes, raw native results and logs are kept in the common Git artifact store at `norml/qa/claude-unpinned-identity/`, separate from regenerating `qa-artifacts`.

Native checklist rows not exercised here: fresh install/docking, combine/uncombine and performance are unaffected by this change and NOT RUN. Reattach/reload is NOT RUN in the isolated host; delivery compares Max's pane identities before and after installation, and his Restart Extensions is the real reload. Installed bytes and loaded version in Max's own profile are verified separately after delivery.

## Limits

- A chat must be observed running once with 1.5.9. Chats that ended earlier have no exact evidence and stay unbound: their ✨ still reports "No transcript found" and their restore opens a clean shell. Nothing is guessed from folder or recency.
- A restored chat resumes with the default `claude` account, as restores did before, because the tab wrapper runs `command claude`; the starting account is not recorded.
- A Claude Code build without the PID registry produces no binding; behavior is then unchanged from 1.5.8.

Target: local desktop VS Code 1.5.9 only; source integrated through protected PR/Quality admission. No public GitHub release or Marketplace publication is included. Separate release verdict: Ship for these frozen bytes after exact-head CI and guarded merge.
