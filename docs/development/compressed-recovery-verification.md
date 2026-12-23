# TASK-034 desktop qualification

Codex performed the owning-session review for Max Tymoshyn on 22 Dec, 2026. The installed baseline was 1.6.2, integrated at e21fc69. This local desktop candidate includes aed4e7f and a790cd5. Subsequent evidence and admission records have no runtime effect. There is no public release in this scope.

## Behavior and review

Reproduced two regressions before fixing them. A saved ID with only a Zstandard rollout failed discovery. A title from a shared index displaced a saved profile for the same ID. Reviewed the changes against main for ID and home matching, bounded reads, duplicate paths, process ownership, recap fallback, cold launch, reattachment and preservation of user state. No blocking findings remain.

Only the native metadata row establishes archive identity. The reader bounds input and output, checks the filename against the ID and does not write the archive. This checks identity, not integrity of subsequent turns. A second profile remains ambiguous without an explicit binding. Compression and resume can briefly expose both extensions at one stem. The plain form takes precedence there. A matching title cannot relocate the same bound ID. Exact foreground evidence can still change it. Older hosts lacking Node Zstandard support retain the missing-history safeguard. Compressed recap text requires the Codex API. No new polling, command templates, dependencies or automatic migration.

The task, architecture, user guide and changelog document the behavior. Node 22.22.2 with a clean locked install passed types, lint and 99 tests with zero skips. The runtime audit reported zero vulnerabilities. Ten moderate development findings in minimatch and fflate paths affect build tools using repository patterns and locally generated archives. They are excluded from the VSIX. No dependency override.

## Native verification and verdict

The first desktop run failed because Node 24 required explicit flushing of partial frames. Rejected that artifact. The replacement VSIX from a790cd5ec855673c055118b121e9cb83a1aadb95 has SHA-256 9e2bd3c147ffd61118193614f70523771b0a71704df0481f6d168e5fee7e0718. Packaging verified all 19 modules. The previous installer remains available. Native evidence is retained in the common Git directory under norml/qa/compressed-recovery.

Two disposable VS Code 1.145.2 macOS arm64 hosts loaded the extracted 1.6.3 candidate with an isolated home, workspace, socket and inert CLI recorders. The original profile was absent from the fixture tab and only compressed history existed. A normal open found the correct home and resumed without a prompt. After the fixture sessions stopped, the second host recovered the same Codex ID, profile, directory and arguments. Only explicit continuation supplied a message. A surviving pane kept PID 48335. Repeat restore launched nothing extra and all five saved rows survived. No live model turns or high-volume native workload test. The actual user window and requested conversation recovery are separate delivery checks.

Ship this digest for local installation after protected integration. Keep the previous desktop package for rollback.
