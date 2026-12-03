# Public 1.5.8 qualification

December 2, 2026. Owner: Max Tymoshyn. Reviewer: Codex owning-session self-review. Authority: “and update the public version”, following the installed TASK-029 repair. Target: GitHub public latest release v1.5.8 in the intentionally personal repository. No Marketplace publication or repeat desktop installation.

## Complete inclusion inventory

Previous public v1.5.7 targets `039be9eb34503249cec9f49c304a723bb1b5bfc1`.

- `f908fce` and PR #8 merge `11551f9`: 1.5.7 publication/install documentation only.
- `3d438da` and PR #9 merge `50224cf`: TASK-029 Codex project-only idle title detection, empty-history recovery and image-first request condensation, 1.5.8 version, compatible cross-spawn development patch and regression/evidence records.
- This release changes only README/install instructions, release notes and qualification/public records. No unmerged runtime change or data migration is included.

Review: [TASK-029 qualification](codex-recap-status-verification.md) covers logic, ownership, preservation, error handling, dependency audit and actual source/native acceptance. PR Quality 47020167013 and main Quality 47020421379 passed. The public release claim is `public-extension-release`; the existing checkout is used. Review of release URLs, version references, artifact contents and limits found no blocking issue.

## Combined acceptance and equivalence

The same-turn integrated runtime passed `npm run release:check`: 80 tests, types, lint, exact-source admission, audit (zero high/critical, 12 disclosed moderate development advisories) and actual VSIX verification. No implementation changed during public preparation. The release documentation receives its own exact-source admission and current-head CI.

Native proof from TASK-029: actual VS Code 1.145.2 on macOS arm64 with an isolated profile/home/socket and controlled CLIs passed green project-only idle, blue active, both waiting phases, completion to green, and the real regenerate command recovering empty pages plus image-first text while preserving exact conversation identity and pane PID. Separately, real Codex history plus the existing Claude provider generated a recap successfully. Original screenshot timing remains unreproduced; this is not a claim that every empty-history case is solved.

Public VSIX SHA-256: `fc5ee9bc9ff726c54361d626613841a69651b3f6c306735f72072c124ea4733c`. Compared ZIP entry-by-entry to the native-qualified installed VSIX `f247bb7f53b8916b9c8be26aa78068a81402ce6378333245874a7f202a9ff07e`: only `extension/readme.md` differs (versioned download filenames). All 19 runtime modules, manifest, changelog and other entries are identical. Native proof is reused explicitly for that unchanged runtime; no new UI run or authentication test is claimed. The installed desktop runtime is already identical and is not reinstalled.

Bundle SHA-256: `29042fafad57c35dbe2e0ba889e906dce974ab72e6b57d009c8b80e7aef79068`. It contains VSIX, README, install prompt, release notes, changelog, status guide and per-file checksums. The four public assets are VSIX, ZIP, install prompt and outer checksum file. Frozen bytes and evidence live in common Git `norml/qa/public-158/`, outside regenerating output. No Drive build artifacts.

Separate release verdict: Ship after required exact-head CI/guarded integration. Publication must use the frozen assets, verify all anonymous download hashes, API digests, nested VSIX and both checksum layers, then record the actual tag/target and outcome. Desktop activation still requires the user's normal Restart Extensions; it is distinct from public publication. Marketplace publisher authentication and broader normal-workload freezing acceptance remain outside this release.

## Actual public delivery

Published 2026-12-03T02:45:21Z at https://github.com/maxtymosh/persistent-terminal-tabs/releases/tag/v1.5.8, targeting `872836388b76474d1a956d6273c591cf1a90643b`. PR #10 Quality run 47021903392 and main run 47022085609 passed before publication. All four assets were fetched anonymously via curl: VSIX, ZIP, installation prompt and checksums. Every downloaded SHA-256 matched the frozen local asset and GitHub API digest; outer checksums, every inner bundle checksum and nested VSIX identity all passed. The public release is latest. Receipt/source-only updates do not change immutable public bytes or the runtime proof. No Marketplace publication, local reinstall or user-session restart occurred.
