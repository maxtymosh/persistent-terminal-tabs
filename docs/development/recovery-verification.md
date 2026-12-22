# TASK-031 release and source review

On 22 Dec, 2026 Codex performed the owning-session review for Max Tymoshyn. Scope covers desktop installation only. The task claim is `recover-open-tabs` on the existing checkout. The starting point was main at `0629af5`, with no overlapping open PR or claim.

## Included changes

The previous desktop 1.5.9 runtime came from `4b2042d`. The evidence and merge for PR 12, release paperwork in PRs 13 and 14 and intervening commits through `0629af5` did not change the runtime. Commit `18ff98a` updates the development packager and lockfile. Commit `02a7495` adds the feature, tests, documentation and version 1.6.0. Subsequent admission records stay outside the package. The previous desktop installer remains in the local Git artifact store.

## Review and checks

- The original regression failed on the hollow circle. Node 22.22.2 with a clean locked install, strict types, zero-warning lint and 91 tests passed. Cases cover lost processes with and without deactivation, surviving and adopted clients, intentional close, suspend and drop, retry, launch failure, an empty set, workspace separation, large-batch cancellation, double invocation and shutdown during a restore. Capacity cases use mocks.
- The initial audit had eight high findings in the packaging tree. VSCE 4.1.1 removes that dependency chain and produced a verified VSIX with all 19 JavaScript modules. The high-severity check passes. Ten moderate development findings remain around minimatch and fflate. The checks use project-controlled glob patterns and a locally generated archive. Production dependency audit returned zero findings. No build dependencies ship with the extension.
- Reviewed the full changes against the base, including workspace writes, accidental shutdown deletion, status priority, stale prompt decisions, duplicate opens and preserved provider bindings. No blocking findings remain. A failed status read keeps remembered IDs and blocks manual bulk launch. A successful empty read permits cold recovery. Explicit user close clears the marker. The launch path retains existing profile and transcript checks. The recovery command leaves existing terminals in place, so a partial restore can append panes after existing ones. No change to the public provider protocol.
- Architecture, user guide, changelog and task index agree on the optional open set. No account changes or transcript migration. Existing workspaces can begin tracking on verified adoption or opening a tab. A pre-upgrade crash lacks this evidence.

## Native desktop candidate

The frozen VSIX from `02a7495f9a80f63bffd4e762d8ec7edc2a461a34` has SHA-256 `11cd0060952d89dd04b4aae75b2c10efb11151856cbc6650c83256a581f854e7`. The package check verified the module set and bytes. Two pairs of disposable VS Code 1.145.2 hosts on macOS arm64 loaded its extracted 1.6.0 runtime with isolated homes, workspaces and private tmux sockets. The harness captured the actual tree items, executed registered commands, used real terminals and recorded resume arguments with an inert CLI.

1. Each first host saved five rows, opened four and suspended one. Three remained in the recorded set. Two stopped sessions returned as purple alongside one live detached chat and two hollow rows. Opening one, restoring the rest and repeating the command yielded exactly three terminals, two exact resumes in the correct project and the same surviving pane PID.
2. Ending all private sessions, including the socket guard, and starting a fresh isolated server without PTT sessions left three purple and two hollow rows. Opening one and restoring the rest produced three exact resumes with the correct working folder. Repeating the command produced no duplicate. All five records survived. An initial run of this second case incorrectly invoked the partial-loss harness, which expected a surviving session. The corrected launcher used the total-loss assertions on unchanged bytes and passed.

The local artifact store retains the harness, observations and frozen bytes. This is a controlled restart test. No physical power cut, user chat, real model request or large native workload was used. Desktop installation, activation in the existing user window and public distribution are distinct. The first requires successful protected integration, the second awaits normal host restart, and the third is outside this request.
