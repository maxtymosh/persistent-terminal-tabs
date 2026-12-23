# Free public release 1.6.3

22 Dec, 2026. Max Tymoshyn authorized the public update including the free version. PTT ships one free MIT-licensed package through GitHub. No signed-in Marketplace publisher was available. The installed desktop already has this runtime. No new profile installation, live chat changes or migrations.

## Inventory and review

The owning Codex session reviewed the release on branch release/ptt-163 in the existing checkout under the public-extension-release claim. The complete history between public v1.5.9 at 552fd58bd10119ffb79aafdb07ebc45b9cb681d2 and cb7f0d3882238411fe404a59c1f29b0ee33cfe2b follows. Each feature links to its review and behavior checks.

- PR #14 (5ea812c, merge 0629af5) recorded the previous delivery.
- PR #15 (18ff98a, 02a7495, 3c5bc88, merge 4a580de) updated packaging and [remembered open tabs](recovery-verification.md). An optional workspace marker distinguishes lost tabs from deliberate closes. Old records without evidence stay idle.
- PR #16 (e94260a, f13ae0f, merge e0ed3e2) [preserved input focus](focus-verification.md). Background terminal titles update on selection.
- PR #17 (4c20e2f, 0de905b, merge e21fc69) added [explicit continuation](continue-verification.md). Only eligible cold resumes get the quoted prompt. Live sessions, retries, ordinary opens and unsupported templates receive no input. Launch counts cannot confirm provider completion.
- PR #18 (aed4e7f, a790cd5, 9d15bf3, merge cb7f0d3) added [compressed Codex history lookup](compressed-recovery-verification.md). Bounded decoding and exact IDs protect profile selection. Hosts without Zstandard support require plain history.
- Release input 3b677b2 updates both download routes, the install prompt and release notes. Subsequent changes are qualification and delivery records. No additional direct commits or unmerged features.

Checked workspace state, partial loss, process identity, resume arguments, profile selection, delayed title changes and repeated commands against the development maps. Reviewed installation routes and packaged files. No blocking findings. Clean Node 22.22.2 install, types, lint and all 99 tests passed with zero skips. The production audit found zero vulnerabilities. Ten moderate development findings affect fflate and minimatch paths using locally generated packages and controlled repository patterns. Neither library ships in the VSIX. No dependency override.

## Combined native qualification

Codex ran the frozen public package modules in VS Code 1.145.2 on macOS 26.6 arm64 with disposable homes, profiles, workspaces and isolated tmux sockets. Provider commands were inert argument recorders. Evidence and immutable downloads live in the common Git directory under norml/qa/public-163. The previous public installer and verified checksums are retained.

- PASS, total loss. Three remembered sessions out of five became purple after losing the fixture server. Two idle entries kept empty outlines. Ordinary restore reopened exactly three conversations and kept five records.
- PASS, partial loss. Two purple entries, one survivor and two idle entries. One Claude and one compressed Codex resume received the same continuation request once each in the expected folder. The Codex profile matched. The survivor kept its pane PID. Repeated play and quiet restore produced no extra launches. Five records remained.
- PASS, focus. A background recap rename caused zero background terminal switches. Input stayed in the selected terminal.
- PASS, packaging. The VSIX from 3b677b258d5888dcfb220cfc9c775a6c1f6c3111 has SHA-256 0bc6b4f30ed3e9df88f973d0d46e58fffa14c5da5a1ac35095ff849bf0450e35. All 29 entries compared with the desktop-qualified package 9e2bd3c147ffd61118193614f70523771b0a71704df0481f6d168e5fee7e0718. Only two README version references changed. Verified all 19 installed modules and the manifest excluding installer metadata. Existing installation proof carries forward. Activation in an existing user window is separate.
- Bundle SHA-256 is 52d637c3504d80f4b28f449301b032e2307296b232ca199a20551293db7a9b32. Checked the nested VSIX, prompt, readme, notes, changelog, status guide and their checksums. The outer manifest covers the VSIX, bundle and standalone prompt.

No live provider billing or authentication test. TASK-024 normal workload performance remains open. Recovery checks do not establish a fix for macOS stalls.

Release verdict is Ship after exact revision Quality, guarded integration and release admission. Use the preserved GitHub assets and verify all four anonymous downloads, both checksum layers and the tag target.

## Actual public delivery

Published [v1.6.3](https://github.com/maxtymosh/persistent-terminal-tabs/releases/tag/v1.6.3) at 2026-12-23T03:43:50Z on d1b590440855555d9f7ced38f43f4ca0f20161b8. Its tree equals reviewed PR #19 head c5b1a5a. Quality passed for the PR (51239370539) and main (51239621217). The release check rebuilt a separate archive whose 29 entries matched the frozen package. Published the original frozen bytes. An interrupted upload was retried in draft. Verified all four GitHub digests before making the release public.

The public tag resolves to the reviewed merge. The latest link resolves to v1.6.3. Downloaded all four files anonymously and matched each against the frozen asset and GitHub digest. All three outer and six inner checksums passed. The nested VSIX equals the direct download. The receipt changes only documentation and its review record. No Marketplace publication or additional desktop installation.
