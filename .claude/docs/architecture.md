# Persistent Terminal Tabs — architecture decisions

> Updated 24 Dec, 2026

## Automatic sleep and recovery — TASK-036

`auto-sleep.ts` holds the rules, `sleepIdle` in the extension applies them once a minute. A chat may sleep only on positive evidence. Claude reports the moment it became idle. Codex has no such time, so the clock starts at the first idle snapshot. A keypress, another process or any other state restarts it. The other conditions are an exact saved conversation, a last turn that ended properly, no helper agent that wrote in that time, an empty input box, nothing else running in the session and no pending Claude timer. Everything is read again before anything stops, and a chat that was touched in between is left alone. A reading that another refresh discarded decides nothing. Unreadable evidence keeps the chat awake.

- **Input box.** Claude and Codex draw suggestions dim and typed text normally, so the screen is captured with its colours.
- **Commands.** Agents keep helpers such as MCP servers on the pane's own terminal and run commands on another one or none. Ending a session ends all of it, so jobs beside the agent and further panes count too. This held for all 32 live chats on 24 Dec, 2026. Claude's own git reader is the one exception and is named in the code.
- **Helper agents.** Claude reports idle while they still run. They write logs in the folder beside the history, so a recent write there counts as work. The history file itself says nothing about work: Claude adds notes to it while a chat is idle, for example about pull requests. Codex does not, so there the history counts.
- **Finished turns.** After a usage limit Claude sits idle and continues by itself when the limit resets. In 17 such pauses it ended 10 turns on an error and 7 normally, after a note about the limit. Both count as unfinished.
- **Timers.** Claude keeps CronCreate and ScheduleWakeup jobs in its process. Their IDs and next run times are read back from the conversation.

`recoveryCommand` keeps policy outside PTT: which chats return, in what order, on which account. PTT starts the command because sessions started from VS Code keep VS Code's macOS file permissions, and removes VS Code's internal variables because tmux passes them to every chat. The command writes to `recovery.out` and `recovery.lock` exists while it runs, so it survives a closed window, and a reloaded one waits for it. The printed IDs are the only result PTT trusts. An exit code cannot say which of the missing chats were left closed on purpose. The setting has machine scope, so a project cannot run a command through it.

`transcriptCwd` prefers the folder that matches Claude's project directory name. `claude --resume` looks only there, and a chat that moves into another repository records that folder too.

## Sleeping and interrupted tabs — TASK-035

One workspace write updates openIds and the optional sleeping marker before suspension. A live terminal or tmux session takes precedence in the tree. Reopening clears sleep when a terminal is tracked. Only remembered open tabs qualify for recovery. Old closed rows have no positive evidence of sleep and retain the empty circle. Suspension eligibility, startup settings and the explicit continuation command stay unchanged.

## Explicit continuation after crash recovery — TASK-033

The Sessions play button and `terminalTabs.restoreAndContinue` share the existing restore lock and remembered set. They pass a fixed, shell-quoted positional message to exact Claude and Codex resumes. The batch excludes known live conversation IDs and records already requested IDs. tmux creates the command only for a missing session. The retry shell retains only the ordinary resume command. No input is written to existing panes. Startup and ordinary restore stay quiet.

Cold starts in this mode yield five seconds between launches, then check shutdown, workspace, tab eligibility and probe failure. The notification counts launches with the message, without claiming the provider accepted it. No schema or provider history changes. A fresh recovery following another process loss is a new request.

## Terminal input focus — TASK-032

Recaps and renames update the panel without showing a terminal. The native rename command acts on the active terminal. Inactive instances wait in a WeakSet until the user selects them. Resolve the current label from the live mapping at that point. Restoring a batch may reveal the first terminal when none is active. Never reselect it at the end. Explicit new chat requests focus once.

## Recovering open tabs — TASK-031

The optional workspace field `openIds` contains full PTT IDs. A missing field means a legacy workspace, while an empty list means no tabs should reopen. Persist changes through the atomic workspace save on launch, confirmed adoption, user close, manual suspend and drop. Shutdown, unexpected process exit, failed attach, internal layout changes and empty tmux snapshots preserve the set. Live evidence always has priority. Purple requires a remembered tab with no terminal and a successful snapshot showing no session. Filled gray retains its unknown-work meaning.

Restore Previous Tabs uses the existing launch and attach paths, filters by current group order, skips attached and intentionally parked sessions, and leaves existing terminals intact. It yields between launches, checks for shutdown and changes to the set, and confirms large manual batches. The previous automatic startup size limit and legacy startup path remain. Automatic idle eviction can free a process without forgetting an interrupted tab. No provider history, profile, credential or transcript migration is involved.

## Tree view reveal contract — TASK-028

- The Sessions tree is flat: group headers and chats are top-level siblings. `TabsTree.getParent()` therefore returns `undefined` for every row. It must exist anyway, because VS Code rejects `TreeView.reveal()` when the registered provider has no `getParent`.
- Rows keep stable `TreeItem.id` values (`group:{name}`, `tab:{id}`). That is what lets `reveal()` resolve a freshly built node object to the row the view already shows; do not drop or reformat those ids without rechecking reveal.
- Revealing a row after a state change is a courtesy. Save and log the state change first, then reveal inside a guard that logs a failure. A reveal error must never be reported as the failure of the command that already succeeded.
- Tree-view test doubles must enforce the reveal contract (reject without `getParent`, resolve by parent chain and item id). A double whose `reveal()` always succeeds let this defect ship in 1.3.0 through 1.5.6.

## Codex profile persistence — 1.5.6 candidate

- Persist both provider ID and absolute profile home in per-tab atomic `codex-bindings/` records, separately from the backward-compatible string ledger and workspace snapshot. New state loads overlay this exact binding after legacy links, preserving manually named tabs and layout.
- Read modern metadata from default, CLI, environment-selected and observed/saved homes using read-only local app-server calls. Cache keys include home; duplicate names/IDs across homes remain ambiguous unless the owning home is known. No authentication files are read, copied or changed.
- Observe already-verified foreground process owners with one bounded asynchronous descriptor probe per 30 seconds. Native SQLite descriptor paths establish custom homes; exact rollout headers establish identity where available. Modern history matches complete unique native titles. Snapshot/store/process/title checks fence late results; missing evidence retains existing binding.
- Cold restore uses the exact home through a quoted environment assignment and resolved executable, bypassing interactive shell functions that select another account. Missing history/profile/folder produces a preserved tab with an explicit recovery message, never a new conversation or newest-by-cwd guess. Live reattach retains its attach-only fast path.
- Capability limit: an unnamed/ambiguous modern chat without an observable rollout remains unbound until exact evidence becomes available. No heuristic chooses among candidates. Native lifecycle and actual provider observation have distinct evidence.

## Opening chats — 1.5.5

- `[DECISION]` A cached-live tmux chat uses attach-session directly with a local home cwd. The running session owns its conversation/cwd; reconnecting never scans cold history, rewrites resume rc/config, or creates a replacement. A nonzero process exit from attach retains saved metadata, including with closeToDrop enabled, and refreshes live evidence. Cold restoration retains its existing behavior.
- Ordinary opens retain all separate native terminal objects. Split opens retain the correctly ordered contiguous creation prefix and reconstruct only the necessary suffix. Explicit Combine still rebuilds deliberately; the public VS Code API does not expose manual native split arrangements. Group confirmation counts actual missing panes for ordinary open.
- Automatic recaps yield before history checks and serialize providers globally. Cached agent evidence plus established exact foreign IDs choose the transcript; unbound foreign sessions defer discovery to manual recap. Queued work rejects shutdown, changed stores and deleted records. Manual recap remains available.
- Verification uses 50 small in-memory terminal mocks, not 50 OS terminals, tmux sessions or agent processes. Baseline separate-middle/group-tail opening recreated 50 terminal objects and disposed 49; repaired behavior creates one and disposes zero. Inserting into a split retains the first 25 and rebuilds only the tail. No real load simulation was started on Max's laptop.
- A separate live system incident was traced by exact glob to ms-python.vscode-python-envs 1.42.0. Hundreds of concurrent Python discovery rg children consumed about ten cores. Native Disable (Workspace) plus Restart Extensions stopped the burst; read-only checks then found zero rg workers. This is a workspace incident mitigation, not a PTT code change or proof that every source of lag is gone. PTT autoRecapOnOpen is temporarily false in Work Root; manual recap remains usable.

## Nonblocking status polling — 1.5.3

- `[DECISION]` Dot timer, click refresh and startup catch-up snapshots use asynchronous tmux/ps probes (2-second per-child timeout, 8 MiB output cap), with one in-flight read shared across those callers. Explicit synchronous diagnostics remain available. Both paths share the same native foreground/process-birth/state interpretation; do not replace evidence with activity/CPU guesses.
- Cache the resulting session snapshot for all identity binders, eliminating three duplicate full-machine snapshots per tick. Background Codex binding matches the cached native OSC title against the existing unique-name history cache, including verified shell-wrapped Codex. It does not recapture each pane or run lsof per tick. Expensive legacy transcript/fd discovery remains in startup and explicit recap paths; automatic Grok/Antigravity identity discovery on the high-frequency timer is deferred to those paths. Previously saved identity/resume metadata remains intact. Native work-state polling for every agent continues normally.
- Share live-status reads independently from the history metadata lock: slow history must not prevent later dot refreshes. A newer explicit action invalidates older async results; deactivation rejects late results and prevents new background reads. Click focus returns immediately while its shared refresh runs. Plain-terminal mode skips tmux polling.
- Evidence: live 10-session old four-snapshot sequence took 225 ms (8 synchronous children), with 224 ms event-loop delay; a single async snapshot took 56 ms (2 async children), with 1 ms event-loop delay. These are local measurements, not a guarantee for all machines. Controlled 50/100-chat fixtures retain exactly 2 async probes and correct working/idle/attachment/RAM state; extension activation/polling fixture uses 50 open + 73 saved closed chats. Tests cover slow probes, concurrent ticks/clicks, rejected stale reads, shutdown, process exit, missing process evidence and no-server fallback. Overall host load was also elevated during diagnosis; this repair addresses measured PTT stalls without claiming every system-wide lag source is resolved.

## Initial view location — 1.5.1

- `[DECISION]` New installs use the native `vscode.moveViews` command to put `terminalTabs.tree` in `workbench.panel.terminal`, sharing the Terminal container horizontally rather than creating a separate panel tab. This command was checked in installed VS Code and upstream 1.85.2 source. The view and original contribution IDs stay stable to preserve upgrades and existing saved locations.
- Apply once per local profile using the `terminalTabs.defaultViewLocation.v1` Memento marker. Legacy global `state.json` or any workspace-slice directory identifies an existing installation; snapshot this before activation writes state. Upgrades are marked initialized without moving anything. With no Memento, stay passive. Mark before moving, so failed/unsupported commands and later user moves never cause repeated startup layout changes. An explicit Dock Beside Terminal command provides recovery/repositioning.
- The shortcut targets `terminalTabs.tree.focus`, following the view wherever VS Code stores it. No VS Code settings or storage database is rewritten. Manual resets still use VS Code's declared original container; the docking command restores the preferred arrangement.
- Validation: 55 tests pass, including fresh/legacy/second activation, failure/unsupported-command paths, migration evidence and shortcut/command wiring. Native Dock Beside Terminal completed inside an isolated Extension Development Host; renderer log confirms PTT_NATIVE_DOCK_SUCCEEDED. VS Code extension tests use in-memory view storage, so that native smoke does not claim persistence across full app restarts; marker behavior is covered by automated tests.

## Group terminal layout — 1.5.0

- `[DECISION]` `Group.layout` persists `split` or `separate`; omitted legacy values retain split behavior. Group clicks, new chats, reopen and all render paths use this preference through the shared split-anchor resolver. Explicit Combine returns to split mode only after any large-group confirmation succeeds.
- Uncombine uses VS Code's native `workbench.action.terminal.unsplit` sequentially on the group's currently open terminals. It never disposes/recreates shells or opens sleeping chats. Move siblings in panel order, then visit the first pane last, because native Unsplit appends terminal groups. Restore the previously active chat within the group. Group membership and session metadata remain intact.
- Both Combine and Uncombine remain available as row buttons, context actions and palette commands. The preference records PTT's intended layout; manual native-tab arrangement is not observable through the public terminal API.
- Native command semantics were inspected in the installed VS Code workbench: Unsplit removes an instance from its group and creates a new group around that same instance. Automated registered-command tests model that operation and verify lossless separation and ordering; live UI acceptance is recorded separately.

## Group projects

- `[DECISION]` The existing panel remains the single arrangement source of truth. Clicking a group still opens its native split tab. Add Group and the dedicated Choose Project Folder action use a native VS Code QuickPick.
- `[DECISION]` `Group.cwd` is the explicit new-chat default and `Group.projectName` stores the chosen project's display name. Empty groups retain both. Explicitly assigned groups do not auto-rename from their chats. Legacy groups still infer a dominant cwd (newest wins ties); the unbound inbox defaults to home.
- Existing `SessionMeta.cwd` remains authoritative for conversation recovery. Changing a group's project or moving a chat does not rewrite existing session metadata or issue cd to a running process.
- New-chat commands validate an explicit group folder before adding state or creating a terminal. Missing folders require repair; no silent fallback to home. `TerminalOptions.cwd` and tmux's `new-session -c` receive the resolved session folder.
- Named recent projects are stored locally in `~/.terminal-tabs/projects.json`, separately from workspace slices. Default names use the final folder component; picker pencil edits aliases. Read-before-write plus atomic replace preserve sequential choices across windows. At most 100 recent folders are retained.
- Directory discovery uses asynchronous filesystem directory listings of local workspace roots and `terminalTabs.projectSearchRoots`. It reads no file contents, skips hidden/generated directories and symlink directories, and stops at eight levels and 8,000 directories per root. Each root has a separate budget so large runtime trees cannot starve document roots.
- Search ranks exact/prefix/substring/fuzzy project-name matches before path-only matches, with recent and short names prioritized within matching tiers. Only 200 suggestions render; Browse and typed absolute paths remain available. Discovery repaints are throttled and canceled when the picker closes.

## Planning

[Repository tasks](../tasks/tasks.md) retain their established legacy format. New concrete work uses individual task records alongside the existing index. No v3 migration or GitHub issue sync is configured for this repository; historical tasks remain intact.

## Shared agent status — 1.4.0

- `[DECISION]` One application-independent engine returns working/waiting/idle/unknown with an evidence source. Models are not detector identities. Native adapters and the generic bridge feed the same polling/cache/tree path. Blue is working; filled grey is unknown and bell is waiting. Known idle/waiting keep green/yellow attachment colors; unknown attachment remains in the tooltip. Supersedes the 1.4.0 question icon and blanket plain-title unknown decision: native Codex thread/project idle titles must clear unknown. Empty/unrecognized formats remain unknown. Codex title detection assumes default animated activity or explicit run-state; customized titles that remove state cannot provide reliable work evidence. Both approval blink phases are recognized.
- `[INTEGRATION]` Gemini CLI 0.56.0 registers its actual Node process through a passive SessionStart hook; native dynamic title provides Ready, Working (including silent work) and Action Required. Real isolated tmux idle/work/cancellation/idle passed against a local fake provider. No inference or screen heuristic was used. Its AfterAgent hook is not authoritative because abort paths can skip it.
- `[INTEGRATION]` The shared reporter binds schema, PID, UTC process birth, session, pane ancestry and foreground TTY/group. It writes bounded records atomically under a per-process nonce lock, rejects older event updates and preserves long quiet work without an expiry. Generic local-client working/waiting/idle/unknown/exit passed a real tmux fixture; `scripts/check-live-status.py` reproduces it.
- `[DECISION]` Grok remains explicitly unknown. Source hooks and PID binding were implemented and tested, but real Grok 1.0.70 cancellation left both hooks and native turn status stale after the UI returned to its prompt. A temporary native status-line observer confirmed the same failure. The engine gates Grok rather than reintroducing known false blue; the test hook installed during research was removed with a local backup. No Grok status-line configuration ships.
- The explicit `status-setup` command installs a stable, atomically switched generic reporter plus the named Gemini registration while preserving unrelated JSON settings and local backups. Gemini hooks load on normal agent restart; no user chat is killed. JSONC is refused rather than flattened. ACP is an integration source only when a client owns the connection; no universal passive interception is claimed.
- Public integration contract and limits: [agent-status.md](../../docs/agent-status.md). Unsupported applications and model servers remain unknown until an application reports its own lifecycle.

## Prior working-dot implementation — 1.3.3 (native Claude/Codex substrate)



- `[DECISION]` Native Codex OSC busy title plus verified live process ownership determines blue. tmux's `pane_current_command` is diagnostic only for work detection: noninteractive zsh launch wrappers share a foreground process group with Codex, and tmux may select zsh. Do not regress to exact foreground-command equality, screen changes, activity timestamps, busy-text searches, or a linger timer.
- One shared `ps` snapshot provides pid/parent, process group, terminal foreground group, TTY, process state, RSS and executable (`comm`, never argv). Resolve descendants of the pane root on that same TTY and foreground group, rejecting stopped/zombie processes. Stop traversal at an owning agent so nested tools cannot supply another UI's identity. Reuse this snapshot for the existing RAM totals.
- Missing process evidence clears blue; it never enables a title-only or cached-blue fallback. Attachment still uses tmux's attachment count. Completion, approval and exit clear on the next configured poll (default eight seconds). No screen capture is needed, including narrow/detached panes.
- `[INTEGRATION]` Claude now uses its native `~/.claude/sessions/<foreground-pid>.json` registry (or `CLAUDE_CONFIG_DIR`), the same state exposed by `claude agents --json`. Read only exact `.json` records, never adjacent `.key` files. Verify PID, normalized UTC/C-locale `ps lstart` against `procStart`, `kind: interactive`, session identity presence and tmux session name. Accept only `busy`, `idle`, `waiting`; only busy is blue. Versioned native executable names resolve as Claude candidates, but the verified record is still required.
- Native Claude busy includes delegated work while its main prompt is idle; waiting includes permission/input dialogs. Registry timestamps mark transitions, not heartbeats, so quiet or long work has no arbitrary expiry. Missing/partial/oversized records, process exit, changed process birth or unknown schemas clear blue on the next poll. No global hooks or transcript parsing are installed. The existing session tracker last_event cannot establish work: Stop can coexist with active delegated tasks and does not cover user interruption.
- Claude's `✳` title remains static in idle and busy states. The screenshot failure was missing Claude coverage in 1.3.2, not a Codex wrapper regression. Claude 2.1.314 and 2.1.316 native implementations and live states were inspected; older versions lacking the native registry, Grok and Antigravity remain attachment-only.
- `[DECISION]` On extension-host restart, adopt existing VS Code terminals only when their processId exactly matches a live PTT tmux client belonging uniquely to this workspace. Lazy startup retains these terminals and their split layout; no detached/cold session is launched. Unverified stray cleanup retains its previous behavior. This is extension-host restart support, not preservation of transient terminals through a full window reload. The small-workspace open-on-startup path still disposes/rebuilds the saved set.
- Diagnose Dots records raw command, verified agent and presence of the busy-title marker without recording conversation titles. Activation records the extension version so future investigations can distinguish loaded from merely compiled/installed code.
- Regression evidence: actual screenshot session had pane root zsh PID 4262 and live Codex child PID 4302, both foreground group 4262 on ttys010. Old detector returned false; repaired detector true. An isolated real tmux server reproduced the wrapper and passed idle → work → approval → completion → work → exit with a deliberately retained spinner. User sessions were not manipulated by that test.

## 1.5.4 — real-host follow-up

The live 1.5.3 report reopened TASK-024: startup, manual diagnostics and automatic suspend scans still invoked sync snapshots, and process evidence sometimes disappeared under the two-second deadline. All extension status consumers now await the shared asynchronous snapshot; diagnostic dumps reuse it, client adoption is async and Codex history no longer gates the first panel. Legacy open-file discovery runs only for explicit recap, not automatic startup/ticks. The exported synchronous snapshot/client helpers remain for external diagnostics/tests, with no extension status caller.

Async probes allow 8 seconds and record stage, code, killed flag and elapsed time on failure, never conversation text. Confirmed no-server results can clear liveness; transport errors retain last observed attachment but clear work to unknown, and automatic cleanup skips those stale snapshots. Successful reads still recompute native ownership/state and process birth from fresh evidence. No timer-based blue retention.

## 1.5.8 — Codex project titles and recap recovery

Both synchronous diagnostic and asynchronous status snapshots now include the pane's current directory. A verified foreground Codex with a nonempty title equal to that directory's basename is idle; older thread/project titles, working and approval titles retain their existing precedence. No extra polling child or title-only process fallback is added.

An empty paginated message sample triggers `thread/read(includeTurns: true)` for the same exact ID/profile before exact-file legacy recovery. Neither read resumes a thread or starts a turn. Recap condensation strips image envelopes while preserving adjacent user text and rejects injected AGENTS/CLAUDE instruction headers with or without a “for” suffix. A truly empty history cannot produce an invented recap. Evidence: [verification](../../docs/development/codex-recap-status-verification.md).

## 1.5.9 — Claude conversations that are not the PTT id (TASK-030)

The tab's `claude` wrapper pins `--session-id <PTT id>`, but an account launcher (`claude-<name>`) or `command claude` bypasses it and Claude picks its own conversation ID. Name/recap, cold restore and folder reconcile used to assume the PTT id, so such chats reported "No transcript found", and a tab whose PTT id held an older chat recapped or reopened that older chat.

- Identity source: Claude's native PID record (`<config>/sessions/<pid>.json`), already read each poll for status. Its `sessionId` is adopted only when pid, process start time, interactive kind and tmux session match the verified foreground process of that pane, and only as a canonical UUID, because it becomes a file name and a shell argument. No extra probe; no folder/recency heuristic.
- Every applied snapshot binds: `claudeSessionId` plus `activeAgent` (latest agent observed live) are saved in the slice and in the crash-safe `claude-links.json` ledger, which survives a stale slice save. Binding errors are logged and never turn the poll into "status unavailable".
- One rule for which conversation a tab holds (`conversationKind`): the latest observed live agent wins when its exact conversation is known; otherwise the previous order applies unchanged (Antigravity, Grok, Codex, then the tab's recipe). Recap options, automatic recap, labels, cold restore (`--resume <bound>`), folder reconcile and suspend safety all use it. A running foreign agent is still identified by its live probes first.
- Cold restore exports `TT_CLAUDE_SESSION_ID`; the tab wrapper resumes that transcript first, then the PTT-id transcript, else pins a new conversation. Explicit session flags still pass through.
- Limit: a chat must be observed running once with this version. Already-exited unpinned chats remain unbound. Evidence: [verification](../../docs/development/claude-identity-verification.md).


## 1.6.3 — Compressed Codex recovery

Cold lookup validates the exact ID in session metadata for plain and Zstandard rollouts. Only the bounded header is decoded, in memory. Both suffixes at a single verified path count once. Separate copies stay ambiguous without a profile. Missing decoder support leaves compressed history untouched. Codex owns message retrieval for compressed archives through its history API. A screen title backed by a shared database cannot move an existing ID to a different profile. The foreground process can still supply exact rollout evidence.
