# Free public release 1.8.0

25 Dec, 2026. Max Tymoshyn asked on 25 Dec, 2026 to update the follow-ups of 1.7.0 and to release them. PTT ships one free MIT-licensed package through GitHub. No Marketplace publisher is connected on this computer, so the Marketplace is not part of this release.

## Inventory and review

Claude, the owning session, prepared the release on branch feat/gentle-restore in the existing checkout under the ptt-gentle-restore claim. The complete history between public v1.7.0 at 38647e4e389e327e09cd05b5898346e06c513ae2 and b77a7731c2206947e4a0a718020e4d39b7c67545 follows.

- PR #24 (2db13ac, merge 9c0c96e) recorded the delivery of 1.7.0. PR #25 (8a0a32b, merge 620a789) recorded the first real idle hour. Documentation only.
- 22eee07 gives the reading before sleep more time, keeps the idle hour through a failed reading and uses the recorded lifetime of recurring reminders.
- d1fdab1 lets a few chats continue at a time, shows sleeping tabs while the recovery command runs and connects chats that come back later.
- bf9e773 fixes what the review found.
- 3886dad and b77a773 are the texts, the version and the records. No additional direct commits or unmerged features.

A second agent without the author's context reviewed 22eee07 and d1fdab1. It proved ten weak spots with tests of its own. All ten are fixed in bf9e773, each with a test. Nine of its ten tests pass on the fixed source. The tenth waits for an answer that its stand-in never gives. The same case is covered by the test "an open question holds up neither the waiting chats nor late ones".

The setting terminalTabs.continueAtOnce is new, with 6 as its default. Restore and Continue changes for everyone: finished chats sleep instead of being asked, and the others start a few at a time. Changes without any setting: the 12-hour rule for closed chats spares more chats, and a new window has its status checks from the first chat on. Nothing in the saved files changes.

Types, lint and all 143 tests passed with zero skips on Node 22.22.2. Each of 57 rules was broken on purpose, one at a time, and the tests noticed every one. A control change without effect was not reported. The production audit found no vulnerabilities. Ten moderate findings remain in development tools.

The records of background tasks were checked against real Claude histories of twelve days, read-only. Of 1,616 started tasks 1,609 had an end. The other seven were in chats at work that day. In the live chats with a finished turn, open records and running programs agreed.

## Native qualification

Evidence lives in the common Git directory under norml/qa/public-180 and norml/qa/gentle-restore. The previous public installer is kept. All runs used the package from b77a7731c2206947e4a0a718020e4d39b7c67545 with SHA-256 bfd3e283d6a589f59236317e686130012a76f13130019381cc0febd9cdc06920, a disposable VS Code 1.145.2 on macOS 26.6 arm64, a private home, a private tmux server and stand-ins for the agents. Keys were real key events, sent through the debugging port of that one window.

- PASS, upgrade. The VS Code command line installed public 1.7.0, this package and 1.7.0 again. All 20 program files matched each time. Saved tabs, groups, open and sleeping marks were identical throughout.
- PASS, a new window. It started without saved chats. The dot of its first chat turned blue when the agent began to work and green when it was done, without a reload. Public 1.7.0 fails this run: its dot never changes.
- PASS, late chats. The tab the command named slept and the first chat connected while the command still ran. After the command had ended, three more chats came back one by one and connected by themselves. Someone typed "hello" in the first chat meanwhile. All letters arrived there, and so did one sent to the selected pane, as a paste is. None reached the returning chat. The selected terminal did not change, and a hidden panel stayed hidden. Combine put the whole group side by side and also opened its sleeping and interrupted chats, as the notes say.
- PASS, Restore and Continue with a limit of two. Two unfinished chats were asked, one of them with a finished turn and a command that had still been running. Two waited with a purple triangle and the hint about their turn. The finished chat slept, and the running one connected without a message. When the first two were done, the waiting ones followed by themselves.
- PASS, automatic sleep and the recovery command, the runs of 1.7.0 repeated. Of six chats only the idle one slept, the keyboard stayed in the selected chat, and a click resumed the same conversation. After the tmux server had ended, the command ran once, two chats reconnected, one slept and three kept the purple triangle.

## Limits

- The gentler return has not been through a real restart of a busy computer yet. The task stays open for that.
- VS Code 1.145.2 ignores a request to split next to a terminal that is already open, so a late chat of a split group gets its own terminal tab. TASK-038 tracks it.
- The queue of waiting chats lives in the window. Closing or reloading it ends the queue, and the readme says so.
- The limit counts what PTT can see. A program that an agent starts outside its own process tree is not counted.
- Linux, Windows with WSL, live model turns and sign-ins were not tested for this release.

Release verdict is Ship after exact revision Quality, guarded integration and release admission. Use the frozen assets and verify all four anonymous downloads, both checksum layers and the tag target.

## Actual public delivery

Published [v1.8.0](https://github.com/maxtymosh/persistent-terminal-tabs/releases/tag/v1.8.0) at 2026-12-26T00:25:47Z on e51b956a9990682b338e0ead826fee87fa1ca563, the merge of reviewed PR #26. Quality passed for the PR (51870206059) and main (51870390713). A fresh build from the merged revision equals the frozen package in all 31 entries. Published the original frozen bytes. The four uploads were compared with GitHub's digests in a draft before the release became public.

The public tag resolves to the reviewed merge, and the latest link resolves to v1.8.0. Downloaded all four files anonymously and matched each against the frozen asset and GitHub's digest. All outer and inner checksums passed. The nested VSIX equals the direct download.

The same frozen package was installed on Max's desktop with the VS Code command line. All 23 program and media files equal the package. The 27 running chats, 191 saved tabs and 27 open marks were the same before and after. The five native runs were repeated on the installed files and passed. The open window still ran 1.7.0 at that moment. It loads 1.8.0 when its extensions restart or VS Code starts again. No Marketplace publication.
