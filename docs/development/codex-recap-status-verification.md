# Codex naming and status repair verification

December 2, 2026. TASK-029. Max Tymoshyn requested repair of chat naming and incorrect grey indicators. Reviewer: Codex owning-session self-review; no independent reviewer is claimed.

## Scope and source review

Base: `11551f90438610c90de6fb2249244d1ccbd1bc8c`, public/installed 1.5.7. No intervening main changes, open PRs or active claims were present. The canonical personal repository is intentional. Work uses the existing checkout on `fix/codex-recap-status`, with the `codex-recap-status` task claim. Pre-existing ZIP/checksum artifacts remain untouched and locally excluded from source admission.

Included changes: `agent-status.ts` and `tmux.ts` add observed directory matching for project-only idle titles without extra probes; `codex-history.ts` adds same-ID full history recovery when item pages contain no messages; `recaps.ts` preserves text after image envelopes, excludes injected instruction headers and permits exact legacy recovery after empty usable API text. Regression fixtures follow the changed internal tmux format. Version 1.5.8 identifies the local desktop repair. The compatible cross-spawn development dependency changes from 7.0.6 to 7.1.2 because the required audit found a critical advisory. There is no runtime dependency added.

Review covered process ownership, missing evidence, working/approval precedence, empty root-directory titles, read-only protocol allowlisting, exact thread/profile preservation, provider fallback, prompt filtering, poll cost and packaged file boundaries. No blocking finding remains for this bounded repair. Existing saved formats, manual title locks, authentication and running user sessions are unchanged. This does not assert that arbitrary custom Codex title configurations report activity reliably.

## Automated and live checks

- Pinned Node 22.22.2, fresh `npm ci --ignore-scripts`; `npm run check` passes strict types, zero-warning lint, 80 tests and high/critical dependency admission. Twelve moderate development-only advisory entries remain disclosed; no forced upgrades or bypass.
- The project-only status regression and empty-item history regression failed against the old implementation, then passed after repair. Image-first condensation test proves the user request survives while injected instructions and attachment paths do not enter the naming prompt.
- Existing 50/100-chat mocks, polling/failure/shutdown, foreground-process, provider fallback and identity/persistence tests pass. No mass real-chat load test was launched.
- Read-only live comparison over 46 sessions: old detector reported 22 unknown, candidate 1 unknown; 21 verified Codex sessions became idle and 2 active sessions stayed working. The remaining unverified process stayed unknown. These are consecutive snapshots, not a claim about every future state.
- Real read-only Codex history plus the existing Claude recap provider successfully generated a name and recap for this repair conversation with the exact source ID preserved. Nothing was saved into the user's PTT metadata by that probe.
- The screenshot chat's later history was readable and it had already acquired a name. Its original timing failure was not reproduced. Empty API recovery and image-first filtering are separately proved behaviors, not a fabricated diagnosis of that original event.

## Native and package acceptance

Actual VS Code 1.145.2, macOS arm64, isolated home/profile/extensions directory and private tmux socket. The native test executes the candidate's real registered refresh and regenerate-chat commands, observes its real TreeDataProvider and uses native VS Code terminal attachment. A controlled native process named Codex emits OSC titles; controlled history/provider CLIs make the empty-page recovery deterministic. No real user chat is driven and no provider authentication is simulated as real.

Passed: project-only idle green; spinner blue; both approval blink phases show the waiting bell; completion returns green. The real naming command reads the same thread through the fallback, retains image-adjacent request text, saves the generated name/recap and preserves its exact identity. Pane PID is unchanged; every history call is allowlisted read-only. An initial harness run exposed a syntax error in its generated fixture CLI; the fixture was repaired, and the final frozen-package run passed. This was not a product failure hidden as a pass.

Frozen desktop VSIX SHA-256: `f247bb7f53b8916b9c8be26aa78068a81402ce6378333245874a7f202a9ff07e`. Package verification proves manifest/version, public allowlist and all 19 compiled runtime module bytes. The final native run used these exact extracted runtime bytes. Later documentation/gate changes do not alter the runtime, manifest or bundled changelog. Frozen bytes are retained in the common Git artifact store, separate from regenerating `qa-artifacts`.

Target: local desktop VS Code 1.5.8 only; source integrated through protected PR/Quality admission. No public GitHub release or Marketplace publication is included. Separate release verdict: Ship for these frozen bytes after current-head CI and guarded merge. Desktop installed/loaded version must be verified separately; this record is pre-install qualification, not a claim that the user's extension host already reloaded. Existing broad freezing/performance acceptance remains outside this repair.
