# TASK-032 terminal focus verification

On 22 Dec, 2026 Codex performed the owning-session review for Max Tymoshyn. The target is the local VS Code profile. Task keep-typing-focus follows main 4a580de, the merge of PR 15. The prior desktop version 1.6.0 included recovery and its release evidence. Source e94260a adds the focus change, tests, architecture note, task, changelog and 1.6.1 version. Later verification documentation is outside the runtime. Retain the previous immutable VSIX under the Git common QA store. Public distribution is outside this task.

## Review and regression

Two failing tests reproduced the input switch. Serial recap completions selected the last renamed chat and restoring a batch selected its first new terminal. Both now preserve the selected chat. The recap fixture also checks that the saved title changes, a background result cannot rename the selected terminal and a deferred title is applied once. Existing tests cover shutdown, cancellation and attachment identity.

Reviewed the complete patch against main. Removing delayed show requests prevents a newer selection from being overwritten. A weak set tracks pending labels by terminal instance. Selection resolves the latest title and rechecks the active terminal before dispatching the native rename. Closed terminals cannot transfer pending titles to another instance. A native rename failure leaves the panel intact and the next full render uses the saved name. No new polling, provider calls, settings migration, transcript changes or process control. No blocking findings. The task and architecture records cover the affected behavior.

Node 22.22.2, clean locked install, strict type check, lint and all 91 tests passed. The audit reported ten moderate development findings in tooling, with no high findings and zero production dependency findings. The packaging checks use controlled build inputs. No new dependency or runtime package was added.

## Native desktop qualification

The frozen 1.6.1 VSIX has SHA-256 050ef79c81e8836335906fb644f1dc9813cdbf0f8d0c862db6c5205a6b16bd4f. The package check compared all 19 runtime modules. The isolated VS Code 1.145.2 extension host on macOS arm64 loaded the extracted package and exercised registered commands with real terminals, a private tmux socket and a controlled delayed recap provider. Sent the first half of a line to B through VS Code, completed the recap for A, waited for its title to persist, then sent the second half and Return. B received the full line. A received none of the second half. The active terminal changed zero times during completion. Deliberately selecting A then applied its new native title. The harness and results are in the Git common QA store under keep-typing-focus.

This qualifies the local package for installation. Existing-window activation and normal workload observation remain separate. No real provider, large live workload or public release was tested. The rollout preserves existing user terminals.
