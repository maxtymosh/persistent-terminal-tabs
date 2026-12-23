# TASK-033 recovery continuation verification

Codex performed the owning-session review for Max Tymoshyn on 22 Dec, 2026. The desktop baseline is 1.6.1 at main e0ed3e2, including the focus change from PR 16. Commit 4c20e2f adds the explicit recovery action, prompt argument, tests, version and maps for 1.6.2. Verification documentation and admission records have no runtime effect. This target is local VS Code only. The Git common directory retains the previous immutable VSIX and the new candidate under norml/qa.

## Review and acceptance

The initial regression failed because no continuation command was registered. A second regression found that two different tab IDs could prompt the same provider conversation. The batch now excludes live provider conversations and deduplicates new prompt launches. Reviewed the full diff for ownership, exact resume identities and profiles, fallback shells, focus, close and shutdown races, prompt quoting, probe failure, configuration and mixed live and stopped sessions. No blocking review findings remain.

The new action uses a fresh snapshot and the existing restore lock. Only verified cold resumes receive the fixed message as one positional argument. The retry command excludes that message. The tmux attach-or-create operation also protects a session that appears during launch. The batch rechecks eligibility after each five-second pause. Startup, regular restore and user clicks preserve their previous behavior. No transcript edits, added polling, new dependencies or migration. The existing CLI decides whether a turn can proceed. A launch count cannot establish successful model completion. Ordinary opens followed by the new command do not submit messages to already live panes.

Node 22.22.2 with a clean locked install passed types, lint and all 97 tests locally with zero skips. Tests include literal prompt transport, missing history, aliases, alternate Codex arguments, repeated invocation, cancellation and shutdown. The production audit found no vulnerabilities. Ten moderate development findings affect minimatch and fflate dependency paths. This workflow uses repository-controlled patterns and its own local archive. Build dependencies are excluded from the VSIX. No forced dependency changes. The task, architecture, guide and changelog cover the command and limits.

## Native desktop qualification

The frozen 1.6.2 candidate from 4c20e2f5c630299797fc83f81753837e628da57f has SHA-256 564d73e040174e3f61b0838821a05076bc8a9ba2872c0a294b1ff859719d9d6a. The package verifier checked the manifest and all 19 compiled modules. Two disposable VS Code 1.145.2 hosts on macOS arm64 loaded the extracted candidate with temporary home, profile, workspace, private tmux socket and inert CLI recorders.

The first host opened four of five rows quietly and suspended one. The second saw the two killed sessions as purple and two unselected rows as hollow. The actual command reopened the two stopped chats in the expected folder, with one identical continuation message each. Claude received its exact resume ID and Codex its exact ID, profile and --no-daemon flag. The surviving pane kept PID 78224. Repeating the new action and the normal restore produced no extra launches. Three terminals and all five saved records were verified. Evidence and harness are in norml/qa/continue-recovered.

Ship this candidate for the local installation after protected integration. No real model requests, forced desktop restart, large native stress test, public distribution or claim of resolving the separate system freeze. Verify installed bytes independently. Activation in the user's existing window remains a separate check at normal restart.
