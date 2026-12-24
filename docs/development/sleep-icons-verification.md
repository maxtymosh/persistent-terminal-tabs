# TASK-035 desktop qualification

Codex performed the owning-session self-review for Max Tymoshyn on 24 Dec, 2026. The baseline is 1.6.3 at 6e75110. The local desktop candidate includes d7e8678. The remaining changes record evidence. Public distribution is outside this delivery.

## Behavior and review

Before implementation the tests reproduced the missing distinction between closed and suspended rows and the old filled recovery dot. Reviewed the workspace save boundary, adoption, user close, process exit, startup, bulk and single suspension, recovery retries, live status precedence, click behavior and accessible labels. No blocking findings remain. The sleeping marker is optional. A deliberate suspension removes the row from the remembered open set in the same save. Older closed rows remain unclassified. A terminal creation error leaves sleep intact. Once created, the terminal can show unknown work status until a reliable signal arrives.

The command, task, architecture, manifest, changelog and user guide agree. No new timers, runtime dependencies, automatic prompts, migrations or changes to suspension eligibility. A moon indicates suspension and cannot guarantee that the provider has saved history. A purple triangle indicates a missing tmux session for a remembered tab and cannot diagnose a reboot.

Strict type checking, lint and all 103 tests passed. The runtime audit returned zero vulnerabilities. Ten moderate development findings concern minimatch and fflate in repository tooling. The package excludes those dependencies and verification uses local patterns and a locally built archive. No dependency overrides.

## Native verification and release verdict

The frozen 1.6.4 VSIX from d7e86781f65b045738d9480cc5634456b8c77fb6 has SHA-256 1e0356a46465915f2851efd700fbebb224125e9eda104180266a27780fa14e43. All 19 compiled modules and the packaged crescent were checked. Evidence and the installer are retained under norml/qa/sleep-icons in the common Git directory. The previous 1.6.3 installer is retained for rollback.

Two disposable VS Code 1.145.2 macOS arm64 hosts loaded this package with a private workspace, home, tmux socket and inert provider recorders. Across restart the tree returned two purple warnings, one live detached session with unknown work status, one crescent and one empty circle. Checked labels, tooltips and the SVG path. Explicit continuation passed the message to exactly the interrupted Claude and compressed Codex fixture conversations. The surviving pane kept its PID. Repeat restore started no duplicates. Clicking the sleeping row resumed the original ID quietly. All five rows survived.

These checks exercise native tree items and terminals. Visual review in the user's theme remains with Max. No hard reboot, live model turns, laptop load test or freeze diagnosis. Ship this digest for local installation after protected integration.
