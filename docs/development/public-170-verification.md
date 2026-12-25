# Free public release 1.7.0

25 Dec, 2026. Max Tymoshyn asked on 24 Dec, 2026 to release the new version publicly. PTT ships one free MIT-licensed package through GitHub. No Marketplace publisher is connected on this computer, so the Marketplace is not part of this release. The installed desktop already runs the same program files.

## Inventory and review

Claude, the owning session, reviewed the release on branch release/ptt-170 in the existing checkout under the public-extension-release-170 claim. The complete history between public v1.6.3 at d1b590440855555d9f7ced38f43f4ca0f20161b8 and bd00dc3aa483581637b9685bd9a50b3b3ba4187f follows. Each feature links to its review and behavior checks.

- PR #20 (fe02b34, merge 6e75110) recorded the previous delivery.
- PR #21 (d7e8678, 8abc390, merge 435f6c0) gave [sleeping, interrupted and closed tabs](sleep-icons-verification.md) their own marks. This was 1.6.4, installed on one desktop and never public.
- PR #22 (8dc1a92, abd8ff0, 788ce76, 6d3bbc0, merge bd00dc3) added [automatic sleep and the recovery command](auto-sleep-verification.md). A second agent without the author's context reviewed it. Its six findings are fixed and tested.
- Release input 040a1ce updates the download routes, the install prompt and the release notes, calls the sleep mark a gray moon everywhere and replaces one test sentence. Subsequent changes are qualification, task and delivery records. No additional direct commits or unmerged features.

Both new settings are off by default, and a project cannot set the recovery command. Reviewed the installation routes and packaged files. No blocking findings. Types, lint and all 126 tests passed with zero skips on Node 22.22.2. The production audit found no vulnerabilities.

## Combined native qualification

Evidence and the frozen downloads live in the common Git directory under norml/qa/public-170. The previous public installer is kept.

- PASS, packaging. The VSIX from 040a1ce403a8dc97c9492d8061794ea95b3850c7 has SHA-256 9b1e373eb7604c0e50ae935629d2695916553e50064b219a860b79b37b02cc65. All 31 entries were compared with the package installed on the desktop, 39f012ab9c581b4b6296729dc5fa84b01d7cac275cfad0a4c49f8fa31d5c423e. Only the changelog and the README differ. The 23 program and media files and the manifest equal the installed ones.
- PASS, upgrade. A disposable VS Code 1.145.2 on macOS arm64 installed public 1.6.3 and then this package with the VS Code command line. Saved tabs, groups and their order survived the upgrade and the way back to 1.6.3.
- PASS, sleep and recovery on that upgraded copy, with a private home and tmux server and stand-ins for the agents. Of six chats only the idle one slept, the keyboard stayed in the selected one, and a click resumed the same conversation. After the tmux server had ended, the recovery command ran once, two chats reconnected, the one it named showed as sleeping and three kept the purple triangle.
- PASS, a real restart. The desktop restarted at 23:46 on 24 Dec, 2026 with 1.7.0 installed. PTT found 53 open tabs without sessions and started the user's recovery command once. After the command had ended, PTT showed the 29 chats it named as sleeping and none stayed interrupted. The other 24 connected to VS Code two to three minutes later, while other windows covered it.
- PASS, a real idle hour, seen after the release. At 02:18 on 25 Dec, 2026, an hour after their views had connected, 16 chats fell asleep by themselves on the desktop. Five more followed by 03:27, each after its own hour. All 21 had finished their last turn and none had a reminder to come. A chat with a reminder stayed awake, and so did the chats at work or waiting for an answer.
- Bundle SHA-256 is cd0b4e8b18fa65f7bac96118d2ba7d715f49de796a252bcba523052ef9593bcf. Checked the nested VSIX, prompt, readme, notes, changelog, status guide and their checksums. The outer manifest covers the VSIX, bundle and standalone prompt.

## Limits

- The desktop restarted again at 00:15, 17 minutes after the first recovery had ended, with its memory full. The user's script had asked 17 chats to continue at once. PTT does not limit what a recovery command starts. That script now lets a few chats work at a time.
- PTT updates the tabs only when the recovery command ends, as the README says. After the second restart the script waited for the busy computer, and every mark waited with it.
- While the computer swapped, about half of the status readings timed out. PTT leaves chats awake when it cannot read their state.
- The idle hour also starts again when a view of the chat opens, because tmux counts the terminal's first answer as use. After the second restart that moved the hour of chats idle since 00:25 to 01:17. Scrolling, clicking into the terminal and typing count as use as well. Resizing does not.
- Linux, Windows with WSL, live model turns and sign-ins were not tested for this release.

Release verdict is Ship after exact revision Quality, guarded integration and release admission. Use the frozen assets and verify all four anonymous downloads, both checksum layers and the tag target.

## Actual public delivery

Published [v1.7.0](https://github.com/maxtymosh/persistent-terminal-tabs/releases/tag/v1.7.0) at 2026-12-25T06:16:58Z on 38647e4e389e327e09cd05b5898346e06c513ae2. Its tree equals reviewed PR #23 head 7bedd6b. Quality passed for the PR (51737888394) and main (51738008204). A fresh build from the merged revision equals the frozen package in all 31 entries. Published the original frozen bytes. The four uploads were compared with GitHub's digests in a draft before the release became public.

The public tag resolves to the reviewed merge, and the latest link resolves to v1.7.0. Downloaded all four files anonymously and matched each against the frozen asset and GitHub's digest. All three outer and six inner checksums passed. The nested VSIX equals the direct download. This record changes only documentation. No Marketplace publication and no further desktop installation.
