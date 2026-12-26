# Free public release 1.8.1

25 Dec, 2026. A second independent review looked at the fixes that shipped in 1.8.0 and found four defects. 1.8.1 repairs them on the same day. It belongs to the same request of Max Tymoshyn as [1.8.0](public-180-verification.md).

## Inventory and review

Claude, the owning session, prepared the release on branch fix/ptt-181 in the existing checkout under the ptt-181 claim. The complete history between public v1.8.0 at e51b956a9990682b338e0ead826fee87fa1ca563 and 39d7e297a5bf719af39b76057ff663d8270fd80c follows.

- PR #27 (merge acca398) recorded the delivery of 1.8.0. Documentation only.
- 8a5c04e and its parent repair the four defects and two tests that waited too briefly for a program to start, and carry the texts and the version.
- 39d7e29 and its parent add one test and say in the code and the architecture why an unfinished turn keeps its place. No additional direct commits or unmerged features.

The four defects:

1. A failed call is stored as text in Claude's history. The new reader of background tasks threw an error when such a text named a task, and the error ended automatic sleep for every chat. The shipped reader was run over 663 real histories, read-only. None had such a row yet, although 495 failed calls of the last five days were stored that way.
2. A chat that paused at its usage limit counted as free. The queue gave its place to the next chat, and at the reset all of them would have gone on together. The 12-hour rule could stop such a closed chat. Helper agents without a record of their start were not seen either.
3. A waiting chat lost its turn when tmux failed while histories were read.
4. The history of a chat at work was read at every poll while others waited.

The reviewer's six tests for them fail on 1.8.0 and pass now, and so do nine of the ten tests of the first review. The tenth waits for an answer that its stand-in never gives.

Types, lint and all 145 tests passed with zero skips on Node 22.22.2. Each of 64 rules was broken on purpose, one at a time, and the tests noticed every one. A control change without effect was not reported. The production audit found no vulnerabilities. Ten moderate findings remain in development tools. No setting and nothing in the saved files changes.

## Native qualification

Evidence lives in the common Git directory under norml/qa/public-181 and norml/qa/gentle-restore. All runs used the package from 39d7e297a5bf719af39b76057ff663d8270fd80c with SHA-256 e15de339024626b1e90ea8fef0a286cfaa57e9923cd2c13e70d1c4f1d2d06eee, a disposable VS Code 1.145.2 on macOS 26.6 arm64, a private home, a private tmux server and stand-ins for the agents. They are the five runs of 1.8.0, repeated.

- PASS, upgrade from public 1.7.0 and back. Saved tabs, groups, open and sleeping marks were identical throughout.
- PASS, a new window. PASS, late chats with real key events. PASS, Restore and Continue with a limit of two. PASS, automatic sleep. PASS, the recovery command.

A first run of Restore and Continue failed, because its stand-in never wrote an answer into the history and so looked unfinished for ever. The real program writes one. The stand-in does so now.

## Limits

- The limits of 1.8.0 still hold. The gentler return has not been through a real restart of a busy computer yet.
- A chat that stopped on an error keeps its place until it is answered. One more chat follows every 20 minutes meanwhile.
- A pause at the usage limit was tested with its recorded shape, not with a live account.

Release verdict is Ship after exact revision Quality, guarded integration and release admission. Use the frozen assets and verify all four anonymous downloads, both checksum layers and the tag target.
