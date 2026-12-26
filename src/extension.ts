import { codexRollout, findCodexRollout, probeCodexBindings, shellQuote, registerCodexHome } from './codex-profile';
import { resolveCommand } from './recap-providers';
import { isAgentWorking } from './working-status';
import { dockBesideTerminal, hasExistingPttState, initializeViewLocation } from './view-location';
import { AgentStatus, UNKNOWN_STATUS } from './agent-status';
import { cachedCodexThread, configureCodexHistory, matchCodexScreen, refreshCodexThreads } from './codex-history';
import { IdleClock, claudeTurnFinished, codexTurnFinished, inputIsEmpty, lastWrite, openWork } from './auto-sleep';
import * as vscode from 'vscode';
import * as cp from 'child_process';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { StateStore, StateData, NEW_GROUP, SessionMeta, AgentKind, workspaceSlug, rememberCodexLink, rememberGrokLink, rememberAgyLink, rememberClaudeLink, agentDisplayName, conversationKind, activeBoundAgent, boundSessionId } from './state';
import { TabsTree, Node, Arrange } from './tree';
import { tmuxAvailable, tmuxLaunch, tmuxAttach, killSession, hasTranscript, hasCodexSession, hasGrokSession, hasAgySession, AgentSpec, applyTmuxConf, captureScreen, listSessionsAsync, attachedClientSessionsAsync, TmuxSessionInfo, tmuxDiag, liveCodexThreadId, liveCodexTranscript, liveGrokTranscript, liveAgyTranscript } from './tmux';
import { friendlyProject, discoverSessions, transcriptCwd, transcriptCwds, transcriptFile } from './sessions';
import { recordHistory, readHistory, historyPath, HistoryEvent } from './history';
import { generateRecap, Recap, RecapOptions, RecapSource, transcriptMtime, grokSessionIdFromFile, agySessionIdFromFile } from './recaps';
import { ProjectStore, ProjectFolder, folderProject, isDirectory, normalizeFolder } from './projects';
import { pickProject } from './project-picker';

/*
 * SLICE + GROUPS. Proven so far: close→drop, reload→restore-the-set, mass-close≠drop, stray-dispose.
 * Added now: groups render as split-tabs in the native strip (one tab per group), and the
 * Terminal Tabs sidebar panel (groups → chats, drag to reorder/regroup). Closing a group's tab
 * fires a close per pane → every chat in the group drops (the agreed semantics). Still plain
 * shells — tmux.ts (live reattach + mouse) + claude wiring come next.
 */

let store: StateStore;
const projects = new ProjectStore();
let tree: TabsTree;
let out: vscode.OutputChannel;
let shuttingDown = false;
let counter = 0;
const liveTerminals = new Map<vscode.Terminal, string>();          // terminal -> session id
const pendingDrops = new Map<string, ReturnType<typeof setTimeout>>(); // id -> debounce timer
const STARTUP_GRACE_MS = 1500;
let graceUntil = 0;
let useTmux = false;
let view: vscode.TreeView<Node>;
let statusItem: vscode.StatusBarItem | undefined; // glanceable live-session count (also proves a reload loaded new code)

function log(msg: string): void {
  out?.appendLine(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
}
/**
 * Append a line to a persistent diag log on disk (`~/.terminal-tabs/diag.log`). Unlike the OutputChannel (which
 * vanishes on reload and only Max can see), this survives so the dot/socket behaviour INSIDE the extension host
 * — a different process+env than any shell — can be read back after a reload. Used to settle "is the build stale
 * or is listSessions empty in the host?" without a guessing round-trip. Best-effort; never throws.
 */
function diag(line: string): void {
  try {
    fs.mkdirSync(path.join(os.homedir(), '.terminal-tabs'), { recursive: true });
    fs.appendFileSync(path.join(os.homedir(), '.terminal-tabs', 'diag.log'), `[${new Date().toISOString()}] ${line}\n`);
  } catch { /* best effort */ }
}
/**
 * Decisive dot probe: compute, with the EXACT predicates the tree uses (isOpen + sessionAliveCached), how many
 * saved tabs are Open/Detached/Suspended RIGHT NOW, and dump it + a few examples to the diag log. This settles
 * the contradiction (aliveIds is populated, yet rows render ⚪): if detached>0 here but the panel shows grey,
 * it's a VS Code render/caching miss (the computed yellow isn't painted); if detached=0, aliveIds is empty at
 * this instant (a reset we haven't accounted for) despite the activate snapshot. Never throws.
 */
function diagDots(when: string): void {
  let open = 0, detached = 0, stopped = 0, suspended = 0, closed = 0, working = 0;
  const ex: string[] = [];
  for (const id of store.allIds()) {
    const o = isOpen(id) || attachedIds.has(id.slice(0, 8));
    const d = !o && sessionAliveCached(id);
    const w = (o || d) && isWorkingCached(id);
    if (w) working++;
    if (o) open++; else if (d) detached++; else if (recoverable(id)) stopped++; else if (store.meta(id)?.sleeping) suspended++; else closed++;
    if (ex.length < 8) ex.push(`${id.slice(0, 8)}:${w ? 'W' : o ? 'O' : d ? 'D' : recoverable(id) ? 'R' : store.meta(id)?.sleeping ? 'S' : 'C'}`);
  }
  diag(`dots@${when} aliveIds=${aliveIds.size} working=${working} liveTerms=${liveTerminals.size} saved=${store.allIds().length} → open=${open} detached=${detached} recoverable=${stopped} suspended=${suspended} closed=${closed} | ${ex.join(' ')}`);
  // DEEP DUMP: the actual in-memory string values, so an id-format mismatch between the cache and the saved ids
  // (which is logically impossible from the code, yet the counts say it's happening) is exposed verbatim. Prints
  // what aliveIds holds, what a FRESH listSessions returns, the first saved id + its slice, and a direct has().
  try {
    const cached = [...aliveIds].slice(0, 6).map((x) => JSON.stringify(x)).join(',');
    const snapshot = sessionSnapshot;
    const fresh = snapshot.slice(0, 6).map((s) => JSON.stringify(s.id)).join(',');
    diag(`  WORK@${when} ${snapshot.map(s => `${s.id}:${s.command}->${s.agentCommand ?? 'unverified'}:busyTitle=${isAgentWorking('codex', s.title)}:claude=${s.claudeStatus ?? 'unknown'}:working=${s.working}:state=${s.status?.state}:source=${s.status?.source}`).join(' ')}`);
    const s0 = store.allIds()[0] ?? '';
    diag(`  DUMP@${when} aliveIds[0..6]=[${cached}] fresh[0..6]=[${fresh}] saved[0]=${JSON.stringify(s0)} sliced=${JSON.stringify(s0.slice(0, 8))} has(sliced)=${aliveIds.has(s0.slice(0, 8))}`);
  } catch (e) { diag(`  DUMP@${when} error: ${String(e)}`); }
}

/** Refresh the status-bar session counter: `● {detached}/{total}` live tmux sessions ({open here}). Click → Show Sessions. */
function updateStatus(): void {
  if (!statusItem) return;
  const total = aliveIds.size;
  const here = new Set([...liveTerminals.values()].map((id) => id.slice(0, 8)));
  const openHere = [...here].filter((id) => aliveIds.has(id)).length;
  statusItem.text = `$(terminal) ${total}`;
  const working = workingSet.size;
  statusItem.tooltip = `Persistent Terminal Tabs — ${total} live tmux session(s); ${openHere} open in this window${working ? `; ${working} 🔵 working` : ''}.\nClick for the full session + RAM breakdown.`;
  statusItem.show();
}
function cfg<T>(key: string, dflt: T): T {
  return vscode.workspace.getConfiguration('terminalTabs').get<T>(key, dflt);
}
/** Per-agent launch recipe (command + resume/new arg templates), read from settings so Codex is tunable later. */
function agentSpec(kind: AgentKind): AgentSpec {
  if (kind === 'codex') {
    return {
      command: cfg('codexCommand', 'codex'),
      resumeArgs: cfg('codexResumeArgs', 'resume {id}'),
      newArgs: cfg('codexNewArgs', ''),
    };
  }
  if (kind === 'grok') {
    return {
      command: cfg('grokCommand', 'grok'),
      resumeArgs: cfg('grokResumeArgs', '--resume {id}'),
      newArgs: cfg('grokNewArgs', '--session-id {id}'),
    };
  }
  if (kind === 'agy') {
    return {
      command: cfg('agyCommand', 'agy'),
      resumeArgs: cfg('agyResumeArgs', '--conversation {id}'),
      newArgs: cfg('agyNewArgs', ''),
    };
  }
  return { command: cfg('claudeCommand', 'claude'), resumeArgs: '--resume {id}', newArgs: '--session-id {id}' };
}
/** Does a prior transcript exist for this id, under the agent's own store? (resume vs fresh). */
function hasPriorSession(id: string, cwd: string, kind: AgentKind): boolean {
  if (kind === 'codex') return hasCodexSession(id);
  if (kind === 'grok') return hasGrokSession(id);
  if (kind === 'agy') return hasAgySession(id);
  return hasTranscript(id, cwd);
}
/** Stable key for THIS window's workspace: its .code-workspace path, else root folder, else a shared empty-window slot. */
function workspaceKey(): string {
  const wf = vscode.workspace.workspaceFile;
  if (wf && wf.scheme === 'file') return wf.fsPath;
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || 'no-folder';
}
function isOpen(id: string): boolean {
  for (const v of liveTerminals.values()) if (v === id) return true;
  return false;
}
function trackTerminal(terminal: vscode.Terminal, id: string): void {
  const pending = pendingDrops.get(id);
  if (pending !== undefined) { clearTimeout(pending); pendingDrops.delete(id); }
  liveTerminals.set(terminal, id);
  if (useTmux) store.rememberTabs([id], 'open');
  else if (store.meta(id)?.sleeping) store.rememberTabs([id], 'closed');
}

function needsRestore(id: string): boolean {
  return useTmux && store.wasOpen(id) && !isOpen(id) && !attachedIds.has(id.slice(0, 8));
}

function recoverable(id: string): boolean {
  return !pollFailed && needsRestore(id) && !sessionAliveCached(id);
}

function terminalFor(id: string): vscode.Terminal | undefined {
  for (const [t, v] of liveTerminals) if (v === id) return t;
  return undefined;
}
/** Drop map entries whose terminal VS Code has already closed/disposed. A stale entry makes anchorFor hand
 *  back a dead parent, and splitting into a dead parent silently opens a NEW standalone tab instead of joining
 *  the group's split — the "clicking a chat doesn't join, I have to drag" bug. Prune before resolving anchors. */
function pruneDeadTerminals(): void {
  const alive = new Set(vscode.window.terminals);
  for (const [t] of [...liveTerminals]) if (!alive.has(t)) liveTerminals.delete(t);
}

/** 8-char ids of every LIVE tmux session (cached from one listSessions pass). Powers the 🟡 detached dot: a saved
 *  tab whose session is alive but isn't open here. Refreshed after actions + on a timer. */
let aliveIds = new Set<string>();
let attachedIds = new Set<string>();

/** Blue is a current agent-reported state, never inferred from changing terminal pixels. */
let workingSet = new Set<string>();
let agentStatuses = new Map<string, AgentStatus>();
/** Provider conversation ids are interpolated into resume commands: only a canonical UUID qualifies. */
const UUID_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let sessionSnapshot: TmuxSessionInfo[] = [];
let snapshotGeneration = 0;
let alivePolling: Promise<boolean> | undefined;
let pollFailed = false;

function workingCfg(): { on: boolean; pollMs: number } {
  return {
    on: cfg('showWorkingDot', true),
    pollMs: Math.min(60, Math.max(3, cfg('workingPollSeconds', 8))) * 1000,
  };
}

/** Is this chat's session actively working (🔵)? Reads the cache, keyed by 8-char id (mirrors sessionAliveCached). */
function isWorkingCached(id: string): boolean {
  return workingSet.has(id.slice(0, 8));
}

/** Re-read the live tmux set AND the 🔵 working set; returns whether a DOT would change (alive set, or working
 *  set) so the timer only re-renders when it matters. */
async function refreshAlive(): Promise<boolean> {
  ++snapshotGeneration; // discard an in-flight read begun before this action
  if (alivePolling) await alivePolling;
  return pollAlive();
}

/** One in-flight snapshot for clicks, catch-ups and timer ticks. Never block the extension host on a child. */
function pollAlive(): Promise<boolean> {
  if (shuttingDown || !useTmux) return Promise.resolve(false);
  if (alivePolling) return alivePolling;
  const generation = snapshotGeneration;
  const started = Date.now();
  alivePolling = listSessionsAsync(message => diag(`status ${message}`)).then(sessions => {
    if (shuttingDown || generation !== snapshotGeneration) return false;
    if (pollFailed || Date.now() - started > 1000) {
      diag(`status poll recovered=${pollFailed} elapsedMs=${Date.now() - started} live=${sessions.length} unknown=${sessions.filter(s => s.status.state === 'unknown').length}`);
    }
    const recovered = pollFailed;
    pollFailed = false;
    return applySessionSnapshot(sessions) || recovered;
  }).catch(() => {
    if (!shuttingDown) {
      if (!pollFailed) diag(`status poll unavailable elapsedMs=${Date.now() - started}; attachment unchanged; work unknown`);
      pollFailed = true;
      // Preserve the last observed attachment on a transport failure, but never retain stale blue.
      workingSet.clear();
      agentStatuses = new Map([...aliveIds].map(id => [id, UNKNOWN_STATUS]));
      tree?.refresh();
    }
    return false;
  }).finally(() => { alivePolling = undefined; });
  return alivePolling;
}

const idleClock = new IdleClock();
function applySessionSnapshot(sessions: TmuxSessionInfo[]): boolean {
  sessionSnapshot = sessions;
  idleClock.observe(sessions);
  const next = new Set(sessions.map(s => s.id));
  const attached = new Set(sessions.filter(s => s.attached).map(s => s.id));
  const attachedChanged = attached.size !== attachedIds.size || [...attached].some(id => !attachedIds.has(id));
  attachedIds = attached;
  const aliveChanged = next.size !== aliveIds.size || [...next].some((x) => !aliveIds.has(x));
  aliveIds = next;

  const nextStatuses = new Map(sessions.map(s => [s.id, s.status ?? UNKNOWN_STATUS]));
  const statusChanged = JSON.stringify([...nextStatuses]) !== JSON.stringify([...agentStatuses]);
  agentStatuses = nextStatuses;
  const nextWorking = new Set(workingCfg().on
    ? sessions.filter(s => s.working).map(s => s.id) : []);
  const workingChanged =
    nextWorking.size !== workingSet.size || [...nextWorking].some((x) => !workingSet.has(x));
  workingSet = nextWorking;

  let bound = false;
  try { bound = bindLiveClaudeSessions(); } catch (e) { diag(`claude identity bind failed: ${(e as Error)?.message ?? e}`); }
  updateStatus(); // keep the status-bar counter honest on every poll
  return aliveChanged || workingChanged || attachedChanged || statusChanged || bound;
}

/** User just interacted with the panel (clicked a tab/group, hit Refresh) — recompute the dots NOW instead of
 *  waiting up to `workingPollSeconds` for the next poll. Deferred a tick so the click itself stays snappy; the
 *  tmux/process snapshot then runs and re-renders. */
let pokePending = false;
function pokeDots(): void {
  if (pokePending) return;
  pokePending = true;
  setTimeout(async () => {
    try {
      await pollAlive();
      if (!shuttingDown) tree?.refresh(); // unconditional: the click's own render may have raced this sweep
    } finally { pokePending = false; }
  }, 0);
}

/**
 * Permanently bind legacy Claude-labelled PTT tabs to the actual Codex rollout currently running in their tmux
 * pane. This is deliberately independent of recaps: a reload must be able to resume the right Codex chat even
 * if Max never pressed ✨. Only previously-unbound, foreground-Codex panes are inspected, keeping the lsof work
 * small. Default "chat N" tabs get one silent recap immediately so the recovered row becomes recognizable.
 */
function bindLiveCodexSessions(background = false): boolean {
  if (!useTmux) return false;
  captureCodexBindings();
  const candidates = sessionSnapshot.filter((s) => s.agentCommand === 'codex' || /\bcodex\b/i.test(s.command));
  const newlyBound: string[] = [];
  for (const session of candidates) {
    // tmux session names carry PTT's short eight-character prefix; state keeps the full UUID.
    const id = store.allIds().find((saved) => saved.startsWith(session.id));
    if (!id) continue;
    const meta = store.meta(id);
    if (!meta) continue;
    // OSC title is already in the shared snapshot. Background ticks must not recapture every pane or run lsof.
    const observation = observedCodexHomes.get(session.id);
    const homeHint = observation?.pid === session.agentPid ? observation?.home : meta.codexHome;
    const matched = matchCodexScreen('', undefined, session.title, homeHint);
    const file = !background && !meta.codexSessionId ? liveCodexTranscript(session.id) : undefined;
    const exact = file ? codexRollout(file) : undefined;
    const codexSessionId = exact?.id ?? matched?.id;
    // A shared history database can report this ID under several account homes.
    // A title match alone cannot relocate an already bound conversation.
    const boundHome = codexSessionId === meta.codexSessionId ? meta.codexHome : undefined;
    const home = exact?.home ?? boundHome ?? matched?.codexHome;
    if (!home) continue;
    if (codexSessionId === meta.codexSessionId && home === meta.codexHome) continue;
    if (!codexSessionId) continue;
    meta.codexSessionId = codexSessionId;
    meta.codexHome = home;
    meta.recapAgent = 'codex';
    meta.recapSessionId = codexSessionId;
    rememberCodexLink(id, codexSessionId, home);
    newlyBound.push(id);
  }
  if (!newlyBound.length) return false;
  store.save();
  for (const id of newlyBound) {
    const meta = store.meta(id);
    if (meta && /^chat \d+$/i.test(meta.title) && !meta.titleLocked) autoRecapOnOpen(id);
  }
  log(`⌁ bound ${newlyBound.length} live Codex tab(s) to their exact rollout`);
  return true;
}

let bindingProbe: Promise<void> | undefined;
let bindingProbeAt = 0;
const observedCodexHomes = new Map<string, { pid: number; home: string }>();
function captureCodexBindings(): void {
  if (bindingProbe || shuttingDown || Date.now() - bindingProbeAt < 30000) return;
  const pending = sessionSnapshot.filter(s => s.agentCommand === 'codex' && s.agentPid);
  if (!pending.length) return;
  const ownerStore = store;
  bindingProbeAt = Date.now();
  bindingProbe = probeCodexBindings(pending.map(s => s.agentPid!)).then(bindings => {
    if (shuttingDown || store !== ownerStore) return;
    let changed = false;
    for (const session of pending) {
      if (!sessionSnapshot.some(s => s.id === session.id && s.agentPid === session.agentPid && s.agentCommand === 'codex' && s.title === session.title)) continue;
      const id = store.allIds().find(saved => saved.startsWith(session.id));
      const meta = id && store.meta(id);
      const observation = bindings.get(session.agentPid!);
      if (id && meta && observation) {
        registerCodexHome(observation.home);
        observedCodexHomes.set(session.id, { pid: session.agentPid!, home: observation.home });
        if (!meta.codexSessionId && meta.codexHome !== observation.home) {
          meta.codexHome = observation.home; meta.agent = 'codex'; changed = true;
        }
      }
      const binding = observation?.id ? observation : undefined;
      if (!id || !meta || !binding?.id || (meta.codexSessionId === binding.id && meta.codexHome === binding.home)) continue;
      rememberCodexLink(id, binding.id, binding.home);
      meta.codexSessionId = binding.id;
      meta.codexHome = binding.home;
      meta.recapAgent = 'codex';
      meta.recapSessionId = binding.id;
      changed = true;
    }
    if (changed) { store.save(); tree?.refresh(); log('Captured exact Codex conversation/profile bindings'); }
  }).catch(() => log('Codex identity capture unavailable; existing bindings retained'))
    .finally(() => { bindingProbe = undefined; });
}

/**
 * Same as bindLiveCodexSessions, for Grok typed into an older Claude-labelled PTT shell. Grok's session uuid is
 * not the PTT id unless the tab was created as a first-class Grok chat (`--session-id`). Bind before recap or
 * cold resume so ✨ and reopen hit the real ~/.grok/sessions conversation.
 */
function bindLiveGrokSessions(): boolean {
  if (!useTmux) return false;
  const candidates = sessionSnapshot.filter((s) => /\bgrok\b/i.test(s.command));
  const newlyBound: string[] = [];
  for (const session of candidates) {
    const id = store.allIds().find((saved) => saved.startsWith(session.id));
    if (!id) continue;
    const meta = store.meta(id);
    if (!meta || meta.grokSessionId) continue;
    const grokSessionId = grokSessionIdFromFile(liveGrokTranscript(session.id) ?? '');
    if (!grokSessionId) continue;
    meta.grokSessionId = grokSessionId;
    meta.recapAgent = 'grok';
    meta.recapSessionId = grokSessionId;
    rememberGrokLink(id, grokSessionId);
    newlyBound.push(id);
  }
  if (!newlyBound.length) return false;
  store.save();
  for (const id of newlyBound) {
    const meta = store.meta(id);
    if (meta && /^chat \d+$/i.test(meta.title) && !meta.titleLocked) autoRecapOnOpen(id);
  }
  log(`⌁ bound ${newlyBound.length} live Grok tab(s) to their exact session`);
  return true;
}

function bindLiveAgySessions(): boolean {
  if (!useTmux) return false;
  const candidates = sessionSnapshot.filter((s) => /\bagy\b/i.test(s.command));
  const newlyBound: string[] = [];
  for (const session of candidates) {
    const id = store.allIds().find((saved) => saved.startsWith(session.id));
    if (!id) continue;
    const meta = store.meta(id);
    if (!meta || meta.agySessionId) continue;
    const agySessionId = agySessionIdFromFile(liveAgyTranscript(session.id) ?? '');
    if (!agySessionId) continue;
    meta.agySessionId = agySessionId;
    meta.recapAgent = 'agy';
    meta.recapSessionId = agySessionId;
    rememberAgyLink(id, agySessionId);
    newlyBound.push(id);
  }
  if (!newlyBound.length) return false;
  store.save();
  for (const id of newlyBound) {
    const meta = store.meta(id);
    if (meta && /^chat \d+$/i.test(meta.title) && !meta.titleLocked) autoRecapOnOpen(id);
  }
  log(`⌁ bound ${newlyBound.length} live Antigravity tab(s) to their exact conversation`);
  return true;
}

/**
 * Bind every live Claude pane to the exact conversation it runs, read from Claude's own PID record (already in the
 * shared snapshot: no extra probe, so this runs on every poll). It equals the PTT id only when the tab's `claude`
 * wrapper pinned it; an account launcher (`claude-<name>`) or `command claude` starts an unpinned conversation, and
 * without this binding ✨ reports "No transcript found" and a cold restore cannot reopen that chat. Also records the
 * agent observed live most recently, so a tab that moved from Codex to Claude (or back) restores what it now holds.
 */
const LIVE_AGENTS = new Set<string>(['claude', 'codex', 'grok', 'agy']);
function bindLiveClaudeSessions(): boolean {
  if (!useTmux || !store) return false;
  const newlyBound: string[] = [];
  let changed = false;
  for (const session of sessionSnapshot) {
    const live = session.agentCommand;
    if (!live || !LIVE_AGENTS.has(live)) continue;
    const id = store.allIds().find((saved) => saved.startsWith(session.id));
    const meta = id ? store.meta(id) : undefined;
    if (!id || !meta) continue;
    if (live !== 'claude') {
      if (meta.activeAgent !== live) { meta.activeAgent = live as AgentKind; changed = true; }
      continue;
    }
    // Unverified Claude (no matching PID record): keep the saved identity and precedence exactly as they were.
    const claudeSessionId = session.claudeSessionId;
    if (!claudeSessionId) continue;
    if (meta.claudeSessionId !== claudeSessionId) {
      meta.claudeSessionId = claudeSessionId;
      rememberClaudeLink(id, claudeSessionId);
      if (claudeSessionId !== id) newlyBound.push(id);
      changed = true;
    }
    if (meta.activeAgent !== 'claude') { meta.activeAgent = 'claude'; changed = true; }
  }
  if (!changed) return false;
  store.save();
  for (const id of newlyBound) {
    const meta = store.meta(id);
    if (meta && /^chat \d+$/i.test(meta.title) && !meta.titleLocked) autoRecapOnOpen(id);
  }
  if (newlyBound.length) log(`⌁ bound ${newlyBound.length} live Claude tab(s) to their exact conversation`);
  return true;
}

function bindLiveForeignSessions(background = false): boolean {
  const codex = bindLiveCodexSessions(background);
  // Legacy Grok/Antigravity fd discovery stays on explicit/startup paths, never in the high-frequency tick.
  if (background) return codex;
  const grok = bindLiveGrokSessions();
  const agy = bindLiveAgySessions();
  return codex || grok || agy;
}
/** Is this chat's tmux session alive (attached OR detached)? Reads the cache, keyed by 8-char id. */
function sessionAliveCached(id: string): boolean {
  return aliveIds.has(id.slice(0, 8));
}

/**
 * The live terminal a NEW pane of this group should split from — the group's LAST (most-recently-created) pane,
 * NOT the first. VS Code inserts a `{ parentTerminal }` split IMMEDIATELY AFTER its parent, so anchoring every
 * new pane to the first pane reversed the tail: creating [a,b,c] all split from `a` lands as [a,c,b] (the
 * panel-vs-native order mismatch — pick the middle row in the panel, hit the last native pane). Anchoring to the
 * last pane chains splits left-to-right, so native pane order == creation order == panel order.
 * Trusts liveTerminals (insertion order), so a just-created pane is a valid anchor mid-rebuild; callers prune
 * dead entries via pruneDeadTerminals() at handler entry, before any new terminal is created.
 */
function anchorFor(group: string): vscode.Terminal | undefined {
  if (store.groups.find((g) => g.name === group)?.layout === 'separate') return undefined;
  let last: vscode.Terminal | undefined;
  for (const [t, id] of liveTerminals) if (store.groupOf(id)?.name === group) last = t;
  return last;
}

function groupCwd(group: string): string | undefined { return store.groupCwd(group); }

function chooseProject(current?: string): Promise<ProjectFolder | undefined> {
  const roots = [
    ...(vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath),
    ...cfg<string[]>('projectSearchRoots', []).map(normalizeFolder),
  ];
  const seeds = [
    ...store.groups.filter((g) => g.cwd).map((g) => ({ name: g.projectName || folderProject(g.cwd!).name, cwd: g.cwd! })),
    ...roots.map(folderProject),
    ...store.allIds().map((id) => folderProject(store.meta(id)?.cwd ?? '')).filter((p) => path.isAbsolute(p.cwd)),
  ];
  return pickProject(projects, seeds, roots, current);
}

/** Future-chat default only: never cd or rewrite a live/resumable conversation when changing a group project. */
async function chooseGroupProject(node?: Node): Promise<void> {
  const name = node?.kind === 'group' ? node.name : currentGroup();
  const group = store.groups.find((g) => g.name === name);
  if (!group) return;
  const project = await chooseProject(groupCwd(name));
  if (!project || !store.groups.includes(group)) return;
  projects.remember(project);
  group.cwd = project.cwd;
  group.projectName = project.name;
  group.auto = false;
  store.save();
  tree?.refresh();
  log(`⌂ group "${group.name}" project → ${project.cwd}`);
}

/** Where a new chat lands: the panel's selected group/tab, else the active terminal's group.
 *  Resolved through the live store so a stale selection (after an auto-rename) can't make a phantom group. */
function currentGroup(): string {
  const sel = view?.selection?.[0];
  if (sel?.kind === 'group' && store.groups.some((g) => g.name === sel.name)) return sel.name;
  if (sel?.kind === 'tab') {
    const g = store.groupOf(sel.id)?.name;
    if (g) return g;
  }
  const active = vscode.window.activeTerminal;
  if (active) {
    const id = liveTerminals.get(active);
    const g = id ? store.groupOf(id)?.name : undefined;
    if (g) return g;
  }
  return NEW_GROUP;
}

/**
 * Refresh every SAVED tab's cwd from its transcript so the panel shows each chat's REAL folder even before it's
 * opened (openTerminal self-heals only on open — until then an unopened tab kept the cwd cached at import, the
 * stale ".claude" Max saw). Panel-wide, one transcript-dir walk, no terminals opened. Keeps a cwd that moved or
 * unmounted (resolveLaunchCwd falls back to $HOME at open time); only overwrites with a folder that exists now.
 */
function reconcileCwds(): void {
  const ids = store.allIds().filter((id) => (store.meta(id)?.agent ?? 'claude') === 'claude');
  // A tab bound to an unpinned Claude conversation takes its folder from that transcript, not the PTT id's.
  const pairs = ids.map((id) => [id, claudeConversationId(id, store.meta(id))] as const);
  const map = transcriptCwds([...new Set(pairs.map(([, key]) => key))]);
  let changed = 0;
  for (const [id, key] of pairs) {
    const cwd = map.get(key);
    const meta = store.meta(id);
    if (!cwd || !meta || cwd === meta.cwd) continue;
    try { if (!fs.existsSync(cwd)) continue; } catch { continue; } // moved/unmounted — keep stored cwd
    meta.cwd = cwd;
    changed++;
  }
  if (changed) {
    reconcileAutoNames(); // refreshed folders may change an auto group's dominant-folder name
    store.save();
    log(`✎ cwd reconcile — refreshed ${changed} unopened tab folder(s) from transcripts`);
  }
}

/** Auto-name `auto` groups from the dominant folder of their chats (unique names only). */
function reconcileAutoNames(): void {
  for (const g of store.groups) {
    if (g.name === NEW_GROUP || g.cwd || g.auto !== true || g.sessionIds.length === 0) continue;
    const counts = new Map<string, number>();
    for (const id of g.sessionIds) {
      const f = friendlyProject(store.meta(id)?.cwd ?? '');
      if (f) counts.set(f, (counts.get(f) ?? 0) + 1);
    }
    let best = '';
    let bestN = 0;
    for (const [f, n] of counts) if (n > bestN) { best = f; bestN = n; }
    if (best && best !== g.name && !store.groups.some((x) => x.name === best)) {
      log(`✎ auto-named group "${g.name}" → "${best}"`);
      store.renameGroup(g.name, best);
    }
  }
}

/**
 * The folder to launch/resume a session in — existence-checked, robust to moved or unmounted folders.
 * `claude --resume` only finds a session from `~/.claude/projects/<slug(cwd)>/`, so a stale/gone cwd → it
 * fails and the tab drops. Prefer the transcript's recorded cwd if it's still on disk, else the stored cwd
 * if it's on disk, else fall back to $HOME and flag `orphaned` (folder moved or drive unmounted — we can't
 * auto-find it; the launch then falls back cleanly instead of `cd`-failing into a cryptic bare shell).
 */
function resolveLaunchCwd(id: string, storedCwd: string, kind: AgentKind): { cwd: string; orphaned: boolean; recordedCwd?: string } {
  let tc: string | undefined;
  if (kind === 'claude') {
    tc = transcriptCwd(id);
    if (tc && fs.existsSync(tc)) return { cwd: tc, orphaned: false };
  }
  if (storedCwd && fs.existsSync(storedCwd)) return { cwd: storedCwd, orphaned: false };
  return { cwd: os.homedir(), orphaned: true, recordedCwd: tc || storedCwd || undefined };
}

function openTerminal(id: string, meta: SessionMeta, restored: boolean, skipPrompt?: Set<string>): vscode.Terminal {
  const group = store.groupOf(id)?.name ?? NEW_GROUP;
  const title = meta.title || id.slice(0, 8);
  const label = `${agentDisplayName(meta)} · ${title}`;
  const opts: vscode.TerminalOptions = {
    name: label.length > 46 ? label.slice(0, 45) + '…' : label,
    isTransient: true,
    cwd: os.homedir(),
  };
  const anchor = anchorFor(group);
  if (anchor) opts.location = { parentTerminal: anchor };
  const attachment = useTmux && sessionAliveCached(id) ? tmuxAttach(id) : null;
  if (attachment) {
    // The running shell owns its cwd/conversation. Reattachment must not read cold history or touch a Drive cwd.
    opts.shellPath = attachment.shellPath;
    opts.shellArgs = attachment.shellArgs;
    const terminal = vscode.window.createTerminal(opts);
    trackTerminal(terminal, id);
    return terminal;
  }
  // `agent` remains the original tab recipe for compatibility, but a captured Codex/Grok session is authoritative
  // for recovery. This is what makes a legacy Claude-labelled shell reopen its real conversation after Cmd+R.
  const agySessionId = meta.agySessionId ?? (meta.recapAgent === 'agy' ? meta.recapSessionId : undefined);
  const grokSessionId = meta.grokSessionId ?? (meta.recapAgent === 'grok' ? meta.recapSessionId : undefined);
  const codexSessionId = meta.codexSessionId ?? (meta.recapAgent === 'codex' ? meta.recapSessionId : undefined);
  // A Claude chat started unpinned in this tab (`claude-<account>`) has its own id; it is shell-interpolated below.
  const claudeSessionId = meta.claudeSessionId && UUID_ID.test(meta.claudeSessionId) ? meta.claudeSessionId : undefined;
  const kind: AgentKind = conversationKind(meta);
  const resumeId = kind === 'agy' ? agySessionId ?? id : kind === 'grok' ? grokSessionId ?? id : kind === 'codex' ? codexSessionId ?? id : claudeSessionId ?? id;
  // Resolve + self-heal the REAL folder FIRST (the transcript's cwd is ground truth), so the label shows the
  // actual folder the session runs in — not a stale/default cwd cached at import (the ".claude" Max saw).
  const { cwd: realCwd, orphaned, recordedCwd } = resolveLaunchCwd(resumeId, meta.cwd, kind);
  if (!orphaned && realCwd !== meta.cwd) { meta.cwd = realCwd; store.save(); } // self-heal a moved slice cwd
  opts.cwd = realCwd;
  // Auto-resume ONLY when a transcript actually exists; otherwise open a CLEAN shell (no auto-claude) so Max can
  // cd + run claude himself. This also keeps DATA-SAFETY: we NEVER auto `--session-id` (which could overwrite a
  // transcript) — a new session is pinned only when Max types `claude` (the wrapper picks --session-id vs --resume).
  const profile = kind === 'codex' ? meta.codexHome ?? findCodexRollout(resumeId)?.home : undefined;
  if (kind === 'codex' && profile && profile !== meta.codexHome && codexSessionId) {
    rememberCodexLink(id, codexSessionId, profile); meta.codexHome = profile; store.save();
  }
  const prior = kind === 'codex' ? !!profile && hasCodexSession(resumeId, profile) : hasPriorSession(resumeId, realCwd, kind);
  // ORPHANED + prior would auto-run a resume that CANNOT succeed: `claude --resume` only finds a transcript from
  // a dir munging to its project folder, and that folder's cwd is gone from disk. Auto-running it bricked the tab
  // ("No conversation found" → pre-fill → same error forever). Open a clean shell with an explanation instead.
  const doomed = prior && orphaned;
  const note = doomed
    ? `PTT: this chats folder is gone/moved (was: ${recordedCwd ?? 'unknown'}). Restore the folder before resuming ${kind} conversation ${resumeId}. Your tab is preserved.`
    : kind === 'codex' && restored && !prior
      ? `PTT: saved Codex conversation ${resumeId} could not be verified in its profile (${profile ?? 'unknown'}). Your tab is preserved; no replacement conversation was started.`
      : undefined;
  const pins = [
    claudeSessionId && claudeSessionId !== id ? `TT_CLAUDE_SESSION_ID="${claudeSessionId}"` : '',
    grokSessionId && grokSessionId !== id ? `TT_GROK_SESSION_ID="${grokSessionId}"` : '',
    agySessionId && agySessionId !== id ? `TT_AGY_SESSION_ID="${agySessionId}"` : '',
  ].filter(Boolean).join(' ');
  const agent = agentSpec(kind);
  if (kind === 'codex' && profile) {
    agent.command = `env CODEX_HOME=${shellQuote(profile)} ${shellQuote(resolveCommand(agent.command))}`;
  }
  // A custom Codex template can open a picker or start a new chat. Only the standard
  // exact-id recipes accept a positional recovery message. Never type into a live pane.
  const key = `${kind}:${resumeId}`;
  const exactCodex = kind === 'codex' && ['resume {id}', 'resume {id} --no-daemon'].includes(agent.resumeArgs.trim());
  if (skipPrompt && !skipPrompt.has(key) && prior && !doomed && UUID_ID.test(resumeId)
    && (kind === 'claude' || exactCodex)) {
    agent.recoveryPrompt = 'You were interrupted. Background tasks from before have stopped. If you had set reminders, check which ones still exist before you set one again. '
      + 'Please continue from the last verified step of my previous request. '
      + 'Check what already happened before retrying. Do not repeat completed actions or assume any missing approval. '
      + 'If the request is complete, paused, cancelled or waiting for my input, briefly say so and stop.';
  }
  const launch = useTmux ? tmuxLaunch(id, realCwd, agent, prior && !doomed, note, resumeId, pins) : null;
  if (launch) {
    opts.shellPath = launch.shellPath;
    opts.shellArgs = launch.shellArgs; // attach-or-create tt-<id>: close=detach, reopen=reattach
  }
  const term = vscode.window.createTerminal(opts);
  trackTerminal(term, id);
  if (launch && agent.recoveryPrompt) skipPrompt?.add(key);
  if (!launch) {
    // plain-shell fallback marker; in tmux mode the terminal shows the live session itself
    term.sendText(`clear; echo "${restored ? '↻ restored' : '✚ new'} · ${group} · ${id.slice(0, 8)} · ${title}"`, true);
  }
  return term;
}

async function newChat(agent: AgentKind = 'claude', targetGroup?: string): Promise<void> {
  pruneDeadTerminals(); // so anchorFor below finds the group's LIVE pane (a stale one would open a new tab unsplit)
  // An explicit group-row "+" wins; otherwise the selected/open group is the target. With no PTT context,
  // currentGroup() falls back to 📥 New. This keeps the toolbar "+" beside the group Max is working in.
  const group = targetGroup ?? currentGroup();
  const target = store.groups.find((g) => g.name === group);
  if (!target) return; // stale inline command must not create a phantom group
  const inherited = groupCwd(group);
  const cwd = inherited ?? os.homedir();
  if (target.cwd && !await isDirectory(cwd)) {
    const action = await vscode.window.showWarningMessage(`Project folder is unavailable: ${cwd}`, 'Choose Project Folder');
    if (action === 'Choose Project Folder') await chooseGroupProject({ kind: 'group', name: group });
    return; // never silently start in HOME; press + after repairing the folder
  }
  if (!store.groups.includes(target)) return; // group was dropped while validating
  if (target.name !== group) return; // group was renamed while validating; don't recreate its old name
  // A project change during async validation should be handled by the next click, not a stale launch.
  if (target.cwd && target.cwd !== cwd) return;
  const id = randomUUID();
  const title = `${agent === 'codex' ? 'codex' : agent === 'grok' ? 'grok' : agent === 'agy' ? 'agy' : 'chat'} ${++counter}`;
  const meta: SessionMeta = { title, project: 'slice', cwd, agent };
  store.add(id, meta, group);
  reconcileAutoNames();
  store.save();
  hist(id, 'add');
  const finalGroup = store.groupOf(id)?.name ?? group;
  // Open just the new chat: it splits into its group's live split (anchorFor=last keeps order) or opens as a
  // standalone tab. NEVER rerenderFrom here — with the chat pinned to 📥 New (index 0) that would re-open every
  // group below it (a 45-session stampede in lazy mode). Combine the group later to tidy native order if needed.
  // One explicit focus request. A later tick could override a newer selection.
  openTerminal(id, meta, false).show(false);
  tree?.refresh();
  log(`✚ added ${id.slice(0, 8)} "${title}" → ${finalGroup} (saved: ${store.allIds().length})`);
}

/** The "+" on a group row: spawn a chat straight into THAT group (skips select-then-drag). */
function newChatInGroup(node?: Node): Promise<void> {
  const target = node?.kind === 'group' ? node.name : undefined;
  return newChat(cfg<AgentKind>('defaultAgent', 'claude'), target);
}

async function newGroup(): Promise<void> {
  const project = await chooseProject();
  if (!project) return;
  projects.remember(project);
  let name = project.name;
  for (let n = 2; store.groups.some((g) => g.name === name); n++) name = `${project.name} (${n})`;
  const group = store.addGroupAfterInbox(name, false);
  group.cwd = project.cwd;
  group.projectName = project.name;
  store.save();
  tree?.refresh();
  tree?.setActiveGroup(name);
  log(`＋ group "${name}" after 📥 New → ${project.cwd}`);
  // The group is saved and marked active above; revealing its row is a courtesy. A view that cannot reveal
  // must not surface as "Error running command terminalTabs.newGroup" for a group that was created.
  try {
    await view?.reveal({ kind: 'group', name }, { select: true, focus: true });
  } catch (e) {
    log(`⚠ could not reveal group "${name}": ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Render the saved state to the native strip — IDEMPOTENT. Tears down every terminal first
 * (untracking ours so their close isn't read as a drop; this also clears VS Code-revived `zsh`
 * ghosts), then rebuilds exactly the saved set, grouped + ordered. Running it twice = same result,
 * never duplicates. Used on startup restore AND by the "Open All" command.
 */
function renderAll(): void {
  for (const t of vscode.window.terminals) {
    liveTerminals.delete(t); // if it was ours, untrack BEFORE dispose so no drop fires
    t.dispose();
  }
  liveTerminals.clear();
  for (const id of store.allIds()) {
    openTerminal(id, store.meta(id) ?? { title: id.slice(0, 8), project: '', cwd: '' }, true);
  }
  tree?.refresh();
  const groups = store.groups.filter((g) => g.sessionIds.length).length;
  log(`⟳ rendered ${store.allIds().length} tab(s) across ${groups} group(s)`);
}

let restoring = false;
/**
 * Ask before a large restore. A dialog, because a notification hides after a few seconds. It can stay open for hours,
 * and nothing that runs by itself has to wait for the answer.
 */
async function agreesTo(action: string, question: string, detail: string): Promise<boolean> {
  restoring = false;
  const choice = await vscode.window.showWarningMessage(question, { modal: true, detail }, action);
  while (restoring) await new Promise<void>(resolve => setTimeout(resolve, 100)); // chats that connect right now
  restoring = true;
  return choice === action;
}

// Restore by saved group order, without disposing or rearranging any existing terminal.
// This path deliberately avoids Open All and automatic recap generation.
async function restorePrevious(mode: 'manual' | 'startup' | 'attach' = 'manual', only?: ReadonlySet<string>): Promise<void> {
  const startup = mode !== 'manual'; // quiet: no questions, no focus change
  if (restoring || shuttingDown) return;
  const workspace = store;
  restoring = true;
  try {
    if (!startup && useTmux) await refreshAlive();
    if (shuttingDown || store !== workspace) return;
    if (!useTmux || pollFailed) {
      if (!startup) void vscode.window.showWarningMessage('PTT cannot check tmux right now. Your previous tabs are saved. Retry when tmux is available.');
      return;
    }
    pruneDeadTerminals();
    const ids = store.allIds().filter(id => needsRestore(id) && (mode !== 'attach' || sessionAliveCached(id)) && (!only || only.has(id)));
    if (!ids.length) {
      if (!startup) void vscode.window.showInformationMessage('No previous tabs need restoring in this workspace.');
      return;
    }
    if (!startup && ids.length > 12
      && !await agreesTo('Restore', `Restore ${ids.length} previous tabs?`, 'Starting many chats can use substantial memory.')) return;
    let failed = 0;
    let reveal = !startup && !vscode.window.activeTerminal;
    for (const id of ids) {
      if (shuttingDown || store !== workspace) return;
      const meta = store.meta(id);
      if (!meta || !needsRestore(id)) continue;
      try {
        const terminal = openTerminal(id, meta, true);
        if (reveal && !vscode.window.activeTerminal) terminal.show();
        reveal = false;
      } catch (error) {
        failed++;
        log(`Restore failed for ${id.slice(0, 8)}: ${String(error)}`);
      }
      // Let the extension host process terminal events between launches.
      if (ids.length > 1) await new Promise<void>(resolve => setTimeout(resolve, 100));
    }
    if (shuttingDown || store !== workspace) return;
    if (failed) void vscode.window.showWarningMessage(`PTT could not open ${failed} tab(s). They remain saved for retry.`);
    tree?.refresh();
    pokeDots();
  } finally { restoring = false; }
}

/** Stopped chats that will still be asked to continue, in panel order. */
let continueQueue: string[] = [];
/** Conversations that are live or already asked. Several tabs can show the same one, and it is asked once. */
let asked = new Set<string>();
/** When each of them was started. An agent needs a moment before it reports any work. */
const continuedAt = new Map<string, number>();
let lastContinued = 0;
let continuing: Promise<void> | undefined;
const STARTING = 90_000;
/** How long a chat may take until PTT can read what it does. A computer that swaps needs minutes. */
const SLOW_START = 10 * 60_000;

/** Is this stopped chat done? Then it can sleep instead of being asked. What ran beside it or was still to come is work. */
async function isDone(id: string, meta: SessionMeta): Promise<boolean> {
  const kind = conversationKind(meta);
  const conversation = boundSessionId(meta, kind) ?? id;
  try {
    if (kind === 'claude') {
      const file = transcriptFile(conversation);
      if (!file || !claudeTurnFinished(file)) return false;
      const work = await openWork(file);
      const stopped = lastWrite(file);
      // Helper agents write in the folder beside the history, also kinds that leave no record of their start.
      return !work.tasks && work.until <= stopped && lastWrite(file.replace(/\.jsonl$/, '')) <= stopped;
    }
    const file = kind === 'codex' ? findCodexRollout(conversation, meta.codexHome)?.file : undefined;
    return !!file && codexTurnFinished(file);
  } catch { return false; } // unreadable, so it is asked
}

/**
 * Is this idle chat not done? It still runs a command, an agent or a monitor, or its turn stopped before the end. Chats
 * that paused at a usage limit all go on at the same moment, and after a lost login or connection the next would fail too.
 */
async function goesOn(session: TmuxSessionInfo): Promise<boolean> {
  if (session.background) return true;
  const file = session.claudeSessionId ? transcriptFile(session.claudeSessionId) : undefined;
  if (!file) return false;
  const work = await openWork(file).catch(() => undefined);
  return !work || work.tasks > 0 || (session.status.state === 'idle' && !work.finished)
    || Date.now() - lastWrite(file.replace(/\.jsonl$/, '')) < 2 * 60_000; // helper agents without a record of their start
}

/** May one more chat start to work? Every chat at work counts, also those the user started. */
async function roomToContinue(): Promise<boolean> {
  const limit = cfg('continueAtOnce', 6);
  if (limit <= 0) return true;
  if (sessionSnapshot.some(session => session.unread)) return false; // too busy to tell, so certainly no room
  const now = Date.now();
  // One more every 20 minutes, so chats that work for hours do not keep the others waiting for ever.
  if (now - lastContinued >= 20 * 60_000) return true;
  const busy = new Set([...agentStatuses].filter(([, status]) => status.state === 'working').map(([id]) => id));
  for (const [id, at] of continuedAt) {
    if (busy.has(id)) continue; // the history of a chat at work changes all the time, so it is not read for this
    const session = sessionSnapshot.find(s => s.id === id);
    if (now - at < STARTING) busy.add(id);
    else if (session?.status.state === 'unknown' ? now - at < SLOW_START : session && await goesOn(session)) busy.add(id);
  }
  return busy.size < limit;
}

/** The user asked for chats, so one of them should be in view. Leaves a terminal that is in use alone. */
function showOne(terminal: vscode.Terminal | undefined = liveTerminals.keys().next().value): void {
  if (!vscode.window.activeTerminal) terminal?.show();
}

/** Ask the next chats to continue while there is room. Runs after every status poll until nobody waits. */
function continueNext(byHand = false): Promise<void> {
  if (!continuing && !restoring && continueQueue.length) continuing = askWaiting(byHand).finally(() => { continuing = undefined; });
  return continuing ?? Promise.resolve();
}

async function askWaiting(byHand: boolean): Promise<void> {
  const workspace = store;
  let failed = 0;
  while (!pollFailed && continueQueue.length && await roomToContinue()) {
    if (pollFailed) break; // meanwhile. Without tmux no chat counts as stopped, and this one would lose its turn
    const id = continueQueue.shift();
    const meta = id && store.meta(id);
    if (!meta || !recoverable(id)) continue; // closed or opened by the user meanwhile
    const before = asked.size;
    try {
      const terminal = openTerminal(id, meta, true, asked);
      if (byHand) showOne(terminal);
    } catch (error) { failed++; log(`Continue failed for ${id.slice(0, 8)}: ${String(error)}`); }
    if (asked.size > before) continuedAt.set(id.slice(0, 8), lastContinued = Date.now());
    await new Promise<void>(resolve => setTimeout(resolve, 5000)); // agents start one after another
    if (shuttingDown || store !== workspace) { continueQueue = []; return; }
  }
  if (failed) void vscode.window.showWarningMessage(`PTT could not open ${failed} tab(s). They remain saved for retry.`);
  tree?.refresh();
}

/**
 * Reopen the chats that stopped at work and ask them to continue, a few at a time: each takes memory, and a few dozen
 * at once can bring down the computer they have just come back from. Chats that had finished sleep until they are clicked.
 */
async function continuePrevious(): Promise<void> {
  if (restoring || shuttingDown) return;
  const workspace = store;
  const gone = (): boolean => shuttingDown || store !== workspace;
  restoring = true;
  let done: string[] = [];
  try {
    if (useTmux) await refreshAlive();
    if (gone()) return;
    if (!useTmux || pollFailed) {
      void vscode.window.showWarningMessage('PTT cannot check tmux right now. Your previous tabs are saved. Retry when tmux is available.');
      return;
    }
    pruneDeadTerminals();
    const ids = store.allIds().filter(needsRestore);
    if (!ids.length) {
      void vscode.window.showInformationMessage('No previous tabs need restoring in this workspace.');
      return;
    }
    const stopped: string[] = [];
    for (const id of ids) {
      const meta = store.meta(id);
      if (!meta || sessionAliveCached(id)) continue;
      if (!meta.keepAwake && await isDone(id, meta)) done.push(id); else stopped.push(id);
      if (gone()) return;
    }
    const limit = cfg('continueAtOnce', 6);
    const pace = limit > 0 ? `At most ${limit} work at the same time. The others follow as these finish.` : 'All of them start, five seconds apart.';
    if (stopped.length > 12
      && !await agreesTo('Restore and Continue', `Ask ${stopped.length} stopped chats to continue their work?`, `${pace} Live chats only reconnect.`)) return;
    if (gone()) return;
    asked = new Set(store.allIds().filter(id => isOpen(id) || sessionAliveCached(id)).flatMap(id => {
      const meta = store.meta(id);
      const kind = meta && conversationKind(meta);
      return kind ? [`${kind}:${boundSessionId(meta, kind) ?? id}`] : [];
    }));
    done = done.filter(recoverable); // the question can stay open for a while
    store.rememberTabs(done, 'sleeping');
    continueQueue = stopped;
    lastContinued = Date.now();
  } finally { restoring = false; }
  const live = asked.size;
  await restorePrevious('attach');
  showOne();
  await continueNext(true);
  if (gone()) return;
  const started = asked.size - live;
  const waiting = continueQueue.length;
  void vscode.window.showInformationMessage([
    started ? `PTT asked ${started} chat(s) to continue.` : waiting ? '' : 'No chat was asked to continue.',
    waiting ? started ? `${waiting} more follow as these finish.` : `${waiting} chat(s) follow as soon as there is room.` : '',
    done.length ? `${done.length} finished chat(s) sleep until you click them.` : '',
  ].filter(Boolean).join(' '));
  tree?.refresh();
  pokeDots();
}

/** Panel index of a group by name (−1 if gone). */
function groupIndex(name: string): number {
  return store.groups.findIndex((g) => g.name === name);
}

/**
 * Re-creates ONLY currently-open terminals (closed/lazy tabs are left closed — no
 * stampede, the lazy-start contract). Used by the drag paths: reordering must never wake 40 sleeping sessions.
 * `alsoOpen` forces a few ids open even if currently closed (the moved tab in a front-insert fallback). Native
 * order among the open tabs == panel order, because we recreate in store order.
 */
function rerenderOpenFrom(startIndex: number, alsoOpen?: Set<string>): void {
  const tail = store.groups.slice(Math.max(0, startIndex));
  const names = new Set(tail.map((g) => g.name));
  const reopen = new Set<string>(alsoOpen ?? []);
  for (const [t, id] of [...liveTerminals]) {
    const gname = store.groupOf(id)?.name;
    if (gname && names.has(gname)) { reopen.add(id); liveTerminals.delete(t); t.dispose(); } // untrack first -> no drop
  }
  for (const g of tail) {
    for (const id of g.sessionIds) {
      if (reopen.has(id) && !isOpen(id)) {
        openTerminal(id, store.meta(id) ?? { title: id.slice(0, 8), project: '', cwd: '' }, true);
      }
    }
  }
  tree?.refresh();
  log(`⟳ re-laid open tabs from group #${Math.max(0, startIndex)} (${reopen.size} pane(s); closed untouched)`);
}

/**
 * SMOOTH DRAG. Reconcile the native strip to a tab move touching the MINIMUM — instead of rebuilding every
 * group from the drop point to the end (the old multi-second freeze, which in lazy mode also re-opened every
 * sleeping session). State already reflects the move; we read it back:
 *   - source group: dropping the moved pane is enough — the rest keep their order and the group tab stays put.
 *   - target group: dispose only the moved pane(s) + the panes AFTER the insertion point, then re-append
 *     [moved…, tail] into the SURVIVING group tab (tmux reattach = lossless), so native order == panel order.
 * Only OPEN tabs are ever (re)created. Front-insert / empty-target can't keep the tab anchored (VS Code can
 * only append a split), so those fall back to rerenderOpenFrom(target) — still open-only, still cheaper than
 * the old earliest-affected-to-end rebuild.
 */
function applyTabMove(movedIds: string[]): void {
  const toGroup = store.groupOf(movedIds[0])?.name; // re-read AFTER reconcileAutoNames (may have renamed it)
  const g = toGroup ? store.groups.find((x) => x.name === toGroup) : undefined;
  if (!g) { tree?.refresh(); return; }
  const openMoved = movedIds.filter(isOpen);
  if (openMoved.length === 0) { tree?.refresh(); return; } // moved a closed/lazy tab -> pure state, nothing to render

  // The target's open panes EXCLUDING the moved block (panel order), and where the moved block lands among them.
  const survivors = g.sessionIds.filter((id) => isOpen(id) && !movedIds.includes(id));
  const desiredFrom = g.sessionIds.filter((id) => survivors.includes(id) || openMoved.includes(id));
  const firstMovedAt = desiredFrom.findIndex((id) => openMoved.includes(id));

  // Front-insert (nothing survives before the moved block) or no anchor in the target -> the group's native
  // tab can't be kept in place; rebuild target-down, open-only (the moved tab is now in state but detached).
  if (firstMovedAt <= 0 || survivors.length === 0) {
    for (const id of openMoved) { const t = terminalFor(id); if (t) { liveTerminals.delete(t); t.dispose(); } }
    rerenderOpenFrom(groupIndex(g.name), new Set(openMoved));
    terminalFor(openMoved[0])?.show();
    log(`⇄ moved ${openMoved.length} tab(s) → "${g.name}" (front/empty -> re-laid target-down)`);
    return;
  }

  // Surgical splice: survivors[0..firstMovedAt-1] stay (they anchor the group tab); dispose the moved pane(s)
  // wherever they are now + the surviving tail, then re-append [moved…, tail] in panel order into that tab.
  const relay = desiredFrom.slice(firstMovedAt); // moved block + the surviving panes after it, in panel order
  for (const id of relay) { const t = terminalFor(id); if (t) { liveTerminals.delete(t); t.dispose(); } }
  const metaOf = (id: string) => store.meta(id) ?? { title: id.slice(0, 8), project: '', cwd: '' };
  for (const id of relay) openTerminal(id, metaOf(id), true);
  terminalFor(openMoved[0])?.show();
  log(`⇄ moved ${openMoved.length} tab(s) → "${toGroup}" (surgical; re-laid ${relay.length} pane(s))`);
}

function openTab(node: Node): void {
  if (!node || node.kind !== 'tab') return;
  pokeDots(); // clicking a tab -> refresh the 🔵/🟡/⚪ dots now, don't wait for the poll
  pruneDeadTerminals(); // so terminalFor/isOpen/laterOpen/anchorFor below see the real live set, not stale entries
  if (terminalFor(node.id)) { terminalFor(node.id)!.show(); return; }
  // Keep the native split order == panel order. VS Code can only APPEND a split, so a plain append is correct
  // ONLY when no already-open chat in this group sits AFTER this one in the panel. Otherwise appending would
  // land it out of order (the "remove the middle row drops the wrong pane" bug) — so rebuild this group's open
  // chats + this one in panel order (untrack-first dispose → no drop; tmux reattach is lossless), then focus it.
  const g = store.groups.find((x) => x.name === node.group);
  const panelIdx = g ? g.sessionIds.indexOf(node.id) : -1;
  const laterOpen = !!g && g.sessionIds.some((id, i) => i > panelIdx && isOpen(id));
  const metaOf = (id: string) => store.meta(id) ?? { title: id.slice(0, 8), project: '', cwd: '' };
  if (g?.layout === 'separate' || !laterOpen) {
    openTerminal(node.id, metaOf(node.id), true).show();
  } else {
    const order = g!.sessionIds.filter((id) => id === node.id || isOpen(id));
    openSplitGroup(g!, order);
    terminalFor(node.id)?.show();
  }
  autoRecapOnOpen(node.id); // transcript grew since last recap? refresh it silently in the background (never on a manual title)
  tree?.refresh();
}

/**
 * Open a whole group as ONE native split-tab, on demand — how a group renders grouped when
 * `openOnStartup` is off and you open things piecemeal (no 49-chat stampede). Idempotent: if the group
 * is already fully open it just focuses it; otherwise it tears down whatever chats of this group are
 * open (untrack first → no drop; tmux makes the rebuild lossless) and reopens them in order so they
 * form a single contiguous split-tab. Other groups are left untouched.
 */
/** Retain the correctly ordered, contiguous native prefix; append/rebuild only what follows the first gap. */
function openSplitGroup(g: { sessionIds: string[] }, desired: string[], force = false): void {
  const liveOrder = [...liveTerminals.values()];
  const opened = liveOrder.filter(id => g.sessionIds.includes(id));
  const contiguous = opened.every((id, i) => i === 0 || liveOrder.indexOf(id) === liveOrder.indexOf(opened[i - 1]) + 1);
  let retained = 0;
  if (!force && contiguous) {
    while (retained < opened.length && opened[retained] === desired[retained]) retained++;
  }
  const keep = new Set(opened.slice(0, retained));
  for (const [terminal, id] of [...liveTerminals]) {
    if (g.sessionIds.includes(id) && !keep.has(id)) {
      liveTerminals.delete(terminal);
      terminal.dispose();
    }
  }
  for (const id of desired.slice(retained)) {
    openTerminal(id, store.meta(id) ?? { title: id.slice(0, 8), project: '', cwd: '' }, true);
  }
}

async function renderGroup(name: string, force = false): Promise<void> {
  pruneDeadTerminals(); // accurate isOpen/anchor before deciding whether to re-lay
  const g = store.groups.find((x) => x.name === name);
  if (!g) return;
  if (g.sessionIds.length === 0) {
    if (force) { g.layout = 'split'; store.save(); tree?.refresh(); }
    return;
  }
  const separate = g.layout === 'separate' && !force;
  if (separate && g.sessionIds.every(isOpen)) { terminalFor(g.sessionIds[0])?.show(); return; }
  // The gentle path (a plain group-row click) skips the re-lay when the group already READS as one split, so
  // selecting a group doesn't thrash. But that read is a best-effort insertion-order heuristic — VS Code exposes
  // no API for true native split state — so it false-positives when a group's chats are open as SEPARATE tabs
  // (each opened individually is still contiguous in insertion order). An EXPLICIT Combine (`force`) must never
  // trust it, or it no-ops exactly when the user wants the merge ("nothing happens"). force → always re-lay.
  const opening = force ? g.sessionIds.length : g.sessionIds.filter(id => !isOpen(id)).length;
  if (opening > 12) {
    const go = await vscode.window.showWarningMessage(
      `“${name}” will open ${opening} chats — continue as ${separate ? 'separate tabs' : 'one split-tab'}?`, 'Open all', 'Cancel');
    if (go !== 'Open all') return;
  }
  if (!separate) {
    if (g.layout !== 'split') { g.layout = 'split'; store.save(); }
    openSplitGroup(g, g.sessionIds, force);
  } else {
    for (const id of g.sessionIds) {
      if (!isOpen(id)) openTerminal(id, store.meta(id) ?? { title: id.slice(0, 8), project: '', cwd: '' }, true);
    }
  }
  terminalFor(g.sessionIds[0])?.show();
  tree?.refresh();
  log(`▣ opened group “${name}” as ${separate ? 'separate tabs' : 'one split-tab'} (${g.sessionIds.length} chat(s))`);
}

/** Click a group row: render that group as one grouped split-tab (gentle — focuses if it already reads combined). */
function openGroup(node?: Node): void {
  pokeDots(); // clicking a group -> refresh its chats' dots now, don't wait for the poll
  const name = node?.kind === 'group' ? node.name : currentGroup();
  void renderGroup(name);
}

/** The split-horizontal button (and right-click → Combine): FORCE-merge a group's chats into one split-view tab,
 *  even when they already read as combined — the gentle openGroup path can no-op on that unreliable read, which is
 *  the "Combine does nothing" bug. Lossless: tmux reattaches every disposed pane as it's recreated. */
function combineGroup(node?: Node): Promise<void> {
  const name = node?.kind === 'group' ? node.name : currentGroup();
  return renderGroup(name, true);
}

/** Move existing panes into standalone native tabs without recreating shells or detaching agents.
 * Closed chats stay closed; subsequent opens/new chats keep the saved separate layout. */
async function uncombineGroup(node?: Node): Promise<void> {
  pruneDeadTerminals();
  const name = node?.kind === 'group' ? node.name : currentGroup();
  const g = store.groups.find((x) => x.name === name);
  if (!g) return;
  g.layout = 'separate';
  store.save();
  const terminals = g.sessionIds.map(terminalFor).filter((t): t is vscode.Terminal => !!t);
  const focused = terminals.find((t) => t === vscode.window.activeTerminal) ?? terminals[0];
  // Unsplit appends a native tab. Leave the first pane in place while moving its siblings in panel order.
  // Visit it last too, in case it still shares a native tab with a manually moved, unrelated terminal.
  for (const terminal of [...terminals.slice(1), ...terminals.slice(0, 1)]) {
    if (!vscode.window.terminals.includes(terminal)) continue;
    terminal.show();
    await vscode.commands.executeCommand('workbench.action.terminal.unsplit');
  }
  if (focused && vscode.window.terminals.includes(focused)) focused.show();
  tree?.refresh();
  log(`▤ separated group “${name}” (${terminals.length} open chat(s); closed chats untouched)`);
}

/** Drop one tab from the panel (kill its terminal + remove from state immediately). */
/** Append a session's current state to the append-only history ledger. Call BEFORE removing it. */
function hist(id: string, event: HistoryEvent): void {
  const m = store.meta(id);
  recordHistory({ event, id, title: m?.title ?? '', group: store.groupOf(id)?.name ?? '', cwd: m?.cwd ?? '', agent: m?.agent ?? 'claude', recap: m?.recap });
}

/**
 * Resolve recap input without changing `meta.agent`: that field is the launch/resume recipe, and older PTT tabs
 * often have a real Codex process inside a Claude-labelled shell. A live tmux→lsof match is exact; a previously
 * saved Codex rollout id is the safe post-exit fallback. Only explicit Codex tabs use the final cwd fallback.
 */
function recapBindId(r: Recap): string | undefined {
  if (r.source === 'agy') return r.agySessionId;
  if (r.source === 'grok') return r.grokSessionId;
  if (r.source === 'codex') return r.codexSessionId;
  return undefined;
}

function recapOptions(id: string, m?: SessionMeta): RecapOptions {
  // Claude's own PID record names the exact live conversation, pinned to this tab or not. Exact and probe-free.
  const running = sessionSnapshot.find(session => session.id === id.slice(0, 8));
  if (running?.agentCommand === 'claude' && running.claudeSessionId) return { cwd: m?.cwd, claudeSessionId: running.claudeSessionId };
  // When no other agent runs there now, the conversation observed live most recently wins over older bindings;
  // a running foreign agent is identified by the live probes below exactly as before.
  const foreignLive = !!running?.agentCommand && running.agentCommand !== 'claude';
  const active = m && !foreignLive ? activeBoundAgent(m) : undefined;
  if (m && active) return storedRecapOptions(m, active);
  const modern = liveCodexThreadId(id);
  if (modern) {
    const boundHome = modern === m?.codexSessionId ? m.codexHome : undefined;
    return { preferCodex: true, codexSessionId: modern, codexHome: boundHome ?? cachedCodexThread(modern)?.codexHome, cwd: m?.cwd };
  }
  const liveAgy = liveAgyTranscript(id);
  if (liveAgy) {
    return { cwd: m?.cwd, preferAgy: true, agySessionId: agySessionIdFromFile(liveAgy) };
  }
  if (m?.agySessionId || m?.recapAgent === 'agy' || m?.agent === 'agy') {
    return { cwd: m?.cwd, preferAgy: true, agySessionId: m?.agySessionId ?? m?.recapSessionId };
  }
  const liveGrok = liveGrokTranscript(id);
  if (liveGrok) {
    return { cwd: m?.cwd, preferGrok: true, grokSessionId: grokSessionIdFromFile(liveGrok) };
  }
  if (m?.grokSessionId || m?.recapAgent === 'grok' || m?.agent === 'grok') {
    return { cwd: m?.cwd, preferGrok: true, grokSessionId: m?.grokSessionId ?? m?.recapSessionId };
  }
  const live = liveCodexTranscript(id);
  if (live) {
    const exact = codexRollout(live);
    if (exact) return { cwd: m?.cwd, preferCodex: true, codexSessionId: exact.id, codexHome: exact.home };
  }
  if (m?.codexSessionId || m?.recapAgent === 'codex' || m?.agent === 'codex') {
    return { cwd: m?.cwd, preferCodex: true, codexSessionId: m?.codexSessionId ?? m?.recapSessionId, codexHome: m?.codexHome };
  }
  return m?.claudeSessionId ? { cwd: m.cwd, claudeSessionId: m.claudeSessionId } : {};
}

/** Options for one agent's saved exact conversation in this tab. */
function storedRecapOptions(m: SessionMeta, kind: AgentKind): RecapOptions {
  const sessionId = boundSessionId(m, kind);
  if (kind === 'claude') return { cwd: m.cwd, claudeSessionId: sessionId };
  if (kind === 'agy') return { cwd: m.cwd, preferAgy: true, agySessionId: sessionId };
  if (kind === 'grok') return { cwd: m.cwd, preferGrok: true, grokSessionId: sessionId };
  return { cwd: m.cwd, preferCodex: true, codexSessionId: sessionId, codexHome: m.codexHome };
}

/** The Claude conversation a tab holds: the bound one when Claude is its conversation, else its own PTT id. */
function claudeConversationId(id: string, meta?: SessionMeta): string {
  const bound = meta && conversationKind(meta) === 'claude' ? meta.claudeSessionId : undefined;
  return bound && UUID_ID.test(bound) ? bound : id;
}

function rememberRecapSource(id: string, meta: SessionMeta, opts: RecapOptions, source?: RecapSource, sessionId?: string): void {
  if (source === 'agy') {
    meta.recapAgent = 'agy';
    meta.recapSessionId = sessionId ?? opts.agySessionId;
    meta.agySessionId = sessionId ?? opts.agySessionId ?? meta.agySessionId;
    if (meta.agySessionId) rememberAgyLink(id, meta.agySessionId);
  } else if (source === 'grok') {
    meta.recapAgent = 'grok';
    meta.recapSessionId = sessionId ?? opts.grokSessionId;
    meta.grokSessionId = sessionId ?? opts.grokSessionId ?? meta.grokSessionId;
    if (meta.grokSessionId) rememberGrokLink(id, meta.grokSessionId);
  } else if (source === 'codex') {
    meta.recapAgent = 'codex';
    meta.recapSessionId = sessionId ?? opts.codexSessionId;
    meta.codexSessionId = sessionId ?? opts.codexSessionId ?? meta.codexSessionId;
    meta.codexHome = opts.codexHome ?? meta.codexHome;
    if (meta.codexSessionId) rememberCodexLink(id, meta.codexSessionId, meta.codexHome);
  } else if (source === 'claude') {
    meta.recapAgent = 'claude';
    meta.recapSessionId = undefined;
    if (opts.claudeSessionId && meta.claudeSessionId !== opts.claudeSessionId) {
      meta.claudeSessionId = opts.claudeSessionId;
      rememberClaudeLink(id, opts.claudeSessionId);
    }
  }
}

/**
 * Recap a single chat on demand (the ✨ button): ask Haiku for a fresh {title, recap} from its transcript, store
 * the recap, and set the title UNLESS the user has manually renamed it (titleLocked). Best-effort + progress UI.
 */
function recapGenerationOptions(opts: RecapOptions, report = log): RecapOptions {
  return {
    ...opts,
    commands: { claude: cfg('claudeCommand', 'claude'), codex: cfg('codexCommand', 'codex'), grok: cfg('grokCommand', 'grok') },
    onDiagnostic: (message) => { log(`✨ ${message}`); if (report !== log) report(message); },
  };
}

async function regenerateChat(node?: Node): Promise<void> {
  if (!node || node.kind !== 'tab') return;
  const meta = store.meta(node.id);
  if (!meta) return;
  // The fresh snapshot below may bind this tab; its automatic recap must not race this explicit one.
  const guarded = !autoRecapping.has(node.id);
  if (guarded) autoRecapping.add(node.id);
  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `✨ Recapping “${meta.title}”…` },
      async () => {
        await refreshCodexThreads(true).catch(() => undefined);
        await refreshAlive().catch(() => false);
        const opts = recapOptions(node.id, meta);
        const failures: string[] = [];
        const r = await generateRecap(node.id, recapGenerationOptions(opts, (message) => failures.push(message)));
        if (!r) {
          vscode.window.showWarningMessage(`Could not generate name + recap. ${failures.join('; ')}. See the Persistent Terminal Tabs output for details.`);
          return;
        }
        if (r.recap) meta.recap = r.recap;
        rememberRecapSource(node.id, meta, opts, r.source, recapBindId(r));
        meta.recapAt = transcriptMtime(node.id, recapOptions(node.id, meta));
        if (r.title && !meta.titleLocked) meta.title = r.title; // never clobber a manual name
        store.save();
        tree?.refresh();
        void relabelTerminal(node.id); // update the live tab name too if it's open
        log(`✨ recapped ${node.id.slice(0, 8)} → “${meta.title}”`);
      },
    );
  } finally { if (guarded) autoRecapping.delete(node.id); }
}

/** Ids currently being auto-recapped — so a rapid re-open (or the catch-up render) can't spawn a second claude. */
const autoRecapping = new Set<string>();
let autoRecapTail: Promise<void> = Promise.resolve();

/** Automatic maintenance uses established identity only; expensive live discovery belongs to explicit recap. */
function automaticRecapOptions(id: string, meta: SessionMeta): RecapOptions | undefined {
  const snapshot = sessionSnapshot.find(session => session.id === id.slice(0, 8));
  const live = snapshot?.agentCommand;
  if (live === 'claude' && snapshot?.claudeSessionId) return { cwd: meta.cwd, claudeSessionId: snapshot.claudeSessionId };
  const kind = live ?? activeBoundAgent(meta) ??
    (meta.agySessionId ? 'agy' : meta.grokSessionId ? 'grok' : meta.codexSessionId ? 'codex' : meta.recapAgent ?? meta.agent ?? 'claude');
  if (kind === 'codex') {
    const codexSessionId = meta.codexSessionId ?? (meta.recapAgent === 'codex' ? meta.recapSessionId : undefined);
    return codexSessionId ? { cwd: meta.cwd, preferCodex: true, codexSessionId, codexHome: meta.codexHome } : undefined;
  }
  if (kind === 'grok') {
    const grokSessionId = meta.grokSessionId ?? (meta.recapAgent === 'grok' ? meta.recapSessionId : undefined);
    return grokSessionId ? { cwd: meta.cwd, preferGrok: true, grokSessionId } : undefined;
  }
  if (kind === 'agy') {
    const agySessionId = meta.agySessionId ?? (meta.recapAgent === 'agy' ? meta.recapSessionId : undefined);
    return agySessionId ? { cwd: meta.cwd, preferAgy: true, agySessionId } : undefined;
  }
  return kind === 'claude' ? { cwd: meta.cwd, claudeSessionId: meta.claudeSessionId } : undefined;
}

/**
 * AUTO-RECAP ON OPEN (silent). When a chat is opened and its transcript has GROWN since its last recap, refresh
 * the recap quietly in the background — Max's "keep the summary current automatically" ask. Differences from the
 * ✨ button (`regenerateChat`): no progress UI, never blocks the open, and it's a no-op when nothing changed.
 * HARD RULE (Max): never clobber anything HE wrote by hand — a manually-renamed title (`titleLocked`) is left
 * exactly as is; only the AI-owned recap text is updated. The ✨ button stays the manual override either way.
 * Skips brand-new chats (no transcript → mtime 0 ≤ recapAt 0) so opening a fresh chat never spawns a claude.
 */
function autoRecapOnOpen(id: string): void {
  if (!cfg('autoRecapOnOpen', true) || !useTmux) return;
  if (!store.meta(id) || autoRecapping.has(id)) return;
  autoRecapping.add(id);
  const queuedStore = store;
  // One automatic provider globally, with a UI turn before even inspecting history. Opening many chats must
  // not start dozens of CLI/MCP stacks or synchronously discover every foreign application from the click.
  autoRecapTail = autoRecapTail.catch(() => undefined).then(async () => {
    if (shuttingDown || store !== queuedStore) return;
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (shuttingDown || store !== queuedStore) return;
    const meta = store.meta(id);
    if (!meta) return;
    const opts = automaticRecapOptions(id, meta);
    if (!opts || transcriptMtime(id, opts) <= (meta.recapAt ?? 0)) return;
    try {
      const r = await generateRecap(id, recapGenerationOptions(opts));
      if (r && !shuttingDown && store === queuedStore && store.meta(id) === meta) {
        if (r.recap) meta.recap = r.recap;
        rememberRecapSource(id, meta, opts, r.source, recapBindId(r));
        meta.recapAt = transcriptMtime(id, opts);
        if (r.title && !meta.titleLocked) meta.title = r.title; // never overwrite a hand-set name
        store.save();
        tree?.refresh();
        void relabelTerminal(id);
        log(`✨ auto-recapped ${id.slice(0, 8)} on open → “${meta.title}”`);
      }
    } catch { /* best effort — a failed background recap is silent by design */ }
  }).catch(() => undefined).finally(() => { autoRecapping.delete(id); });
}

/** Re-recap every chat whose transcript changed since its last recap (skips up-to-date ones). Sequential so we
 *  never spawn dozens of claude processes at once; cancellable; cost is small per-chat Haiku calls. */
async function refreshAllRecaps(): Promise<void> {
  const stale = store.allIds().filter((id) => transcriptMtime(id, recapOptions(id, store.meta(id))) > (store.meta(id)?.recapAt ?? 0));
  if (!stale.length) { vscode.window.showInformationMessage('All recaps are up to date.'); return; }
  const go = await vscode.window.showWarningMessage(
    `Generate recaps for ${stale.length} chat(s) that changed? Small background Haiku calls, one at a time.`,
    'Generate', 'Cancel');
  if (go !== 'Generate') return;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Refreshing recaps…', cancellable: true },
    async (prog, token) => {
      let done = 0;
      for (const id of stale) {
        if (token.isCancellationRequested) break;
        const meta = store.meta(id);
        if (!meta) continue;
        prog.report({ message: `${++done}/${stale.length} · ${meta.title}`, increment: 100 / stale.length });
        const opts = recapOptions(id, meta);
        const r = await generateRecap(id, recapGenerationOptions(opts));
        if (r) {
          if (r.recap) meta.recap = r.recap;
          rememberRecapSource(id, meta, opts, r.source, recapBindId(r));
          meta.recapAt = transcriptMtime(id, recapOptions(id, meta));
          if (r.title && !meta.titleLocked) meta.title = r.title;
          store.save();
          tree?.refresh();
        }
      }
      log(`✨ refreshed recaps for ${done} chat(s)`);
    },
  );
}

/** Search recaps across CURRENT chats and the frozen HISTORY ledger; open a current chat, or just view a past one. */
async function searchRecaps(): Promise<void> {
  const q = (await vscode.window.showInputBox({ prompt: 'Search recaps — current chats + history', placeHolder: 'e.g. coxit, migration, survey' }))?.trim().toLowerCase();
  if (!q) return;
  type Hit = { id: string; title: string; recap: string; where: string; open: boolean };
  const hits: Hit[] = [];
  for (const id of store.allIds()) {
    const m = store.meta(id);
    if (!m) continue;
    if (`${m.title} ${m.recap ?? ''}`.toLowerCase().includes(q)) {
      hits.push({ id, title: m.title || id.slice(0, 8), recap: m.recap ?? '(no recap yet — press ✨)', where: store.groupOf(id)?.name ?? '', open: true });
    }
  }
  const seen = new Set(hits.map((h) => h.id));
  for (const e of readHistory().slice().reverse()) {
    if (seen.has(e.id)) continue;
    if (`${e.title} ${e.recap ?? ''}`.toLowerCase().includes(q)) {
      hits.push({ id: e.id, title: e.title || e.id.slice(0, 8), recap: e.recap ?? `${e.event} · ${e.group}`, where: e.group, open: false });
      seen.add(e.id);
    }
  }
  if (!hits.length) { vscode.window.showInformationMessage(`No recaps match “${q}”.`); return; }
  const pick = await vscode.window.showQuickPick(
    hits.map((h) => ({ label: `${h.open ? '$(comment)' : '$(history)'} ${h.title}`, description: h.where + (h.open ? '' : ' · history'), detail: h.recap, hit: h })),
    { placeHolder: `${hits.length} match(es) for “${q}” — open a current chat, or view a history entry`, matchOnDetail: true });
  if (!pick) return;
  if (pick.hit.open && store.has(pick.hit.id)) openTab({ kind: 'tab', id: pick.hit.id, group: store.groupOf(pick.hit.id)?.name ?? NEW_GROUP });
  else vscode.window.showInformationMessage(`History · ${pick.hit.id.slice(0, 8)} — ${pick.hit.recap}`);
}

// Native rename targets the active terminal. Remember the object, not a reusable tab ID.
const pendingLabels = new WeakSet<vscode.Terminal>();

/** Never reveal a terminal to update its name, even momentarily. */
async function relabelTerminal(id: string): Promise<void> {
  const t = terminalFor(id);
  const meta = store.meta(id);
  if (!t || !meta || shuttingDown) return;
  if (vscode.window.activeTerminal !== t) {
    pendingLabels.add(t);
    return;
  }
  pendingLabels.delete(t);
  const label = `${agentDisplayName(meta)} · ${meta.title || id.slice(0, 8)}`;
  try {
    await vscode.commands.executeCommand('workbench.action.terminal.renameWithArg', { name: label.length > 46 ? label.slice(0, 45) + '…' : label });
  } catch { /* panel label already updated; native name fixes on next render */ }
}

/**
 * Show the history as a READ-ONLY record — like browser history. It only ever displays the ledger; the panel
 * NEVER auto-restores anything from here. If Max ever wants a past chat back, he reads its id/folder and does
 * it himself, deliberately. No automatic recovery, by design.
 */
function showHistory(): void {
  const entries = readHistory();
  if (!entries.length) {
    vscode.window.showInformationMessage('History is empty — it records as chats are created, closed, or dropped.');
    return;
  }
  const lines = [
    '# Persistent Terminal Tabs — History',
    '',
    '> Read-only record (like browser history) of every chat created / closed / dropped — newest first.',
    '> The panel never restores from here automatically; reopen anything yourself if you ever want to.',
    '',
  ];
  let day = '';
  for (const e of entries.slice().reverse()) {
    const d = e.ts.slice(0, 10);
    const t = e.ts.slice(11, 16);
    if (d !== day) { day = d; lines.push(`## ${d}`, ''); }
    lines.push(`- \`${t}\` **${e.event}** · ${e.title || '(untitled)'} · _${e.group || '—'}_ · \`${e.id.slice(0, 8)}\` · ${e.cwd || ''}`);
  }
  void vscode.workspace
    .openTextDocument({ content: lines.join('\n'), language: 'markdown' })
    .then((doc) => vscode.window.showTextDocument(doc, { preview: true }));
}

/** Map every saved tab id (8-char) -> its panel home, across ALL workspace slices (so a session belonging to
 *  another window isn't mistaken for an orphan). Used to label/triage the live tmux sessions. */
function indexAllSlices(): Map<string, { title: string; group: string; slug: string }> {
  const m = new Map<string, { title: string; group: string; slug: string }>();
  const dir = path.join(os.homedir(), '.terminal-tabs', 'workspaces');
  let files: string[];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return m; }
  for (const f of files) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as StateData;
      const slug = f.replace(/\.json$/, '');
      for (const g of d.groups ?? []) {
        for (const id of g.sessionIds ?? []) {
          m.set(id.slice(0, 8), { title: d.sessions?.[id]?.title ?? '', group: g.name, slug });
        }
      }
    } catch { /* skip a bad slice */ }
  }
  return m;
}

/** tt-* sessions alive in tmux but in NO PTT slice — pure leftover RAM, safe to kill. */
async function listOrphans(): Promise<TmuxSessionInfo[]> {
  await refreshAlive();
  if (pollFailed) return [];
  const tracked = indexAllSlices();
  return sessionSnapshot.filter((s) => !tracked.has(s.id));
}

/**
 * Read-only view of every LIVE tmux session on our socket: which PTT tab it maps to (or ⚠️ orphan), attached
 * vs detached, and ~RAM — so Max can see what's actually loaded and Drop the heavy/unneeded ones. The lag isn't
 * usually orphans; it's that closing a tab now KEEPS its session alive (close-safe), so detached sessions
 * accumulate. This view + Drop (per tab) + Clean Orphans are the levers to reclaim RAM.
 */
async function showSessions(): Promise<void> {
  if (!useTmux) { vscode.window.showInformationMessage('tmux is off — no persistent sessions to list.'); return; }
  await refreshAlive();
  if (pollFailed) { vscode.window.showInformationMessage('Live session status is temporarily unavailable; no sessions were changed.'); return; }
  const sessions = sessionSnapshot;
  if (!sessions.length) { vscode.window.showInformationMessage('No live tmux sessions on the terminal-tabs socket.'); return; }
  const tracked = indexAllSlices();
  const here = workspaceSlug(store.workspaceKey);
  const totalRam = sessions.reduce((a, s) => a + s.ramMB, 0);
  const attached = sessions.filter((s) => s.attached).length;
  const orphans = sessions.filter((s) => !tracked.has(s.id));
  const byRam = (a: TmuxSessionInfo, b: TmuxSessionInfo) => b.ramMB - a.ramMB;
  const lines = [
    '# Persistent Terminal Tabs — live tmux sessions',
    '',
    `> **${sessions.length}** session(s) · **~${(totalRam / 1024).toFixed(1)} GB** · ${attached} attached · ${sessions.length - attached} detached · **${orphans.length} orphan(s)**.`,
    '> Closing a tab KEEPS its session alive (nothing lost) — so detached sessions are the RAM load. To free RAM: **Drop** a tab (trash), or **Clean Orphaned tmux Sessions** below.',
    '',
    '## Tracked in PTT (highest RAM first)',
  ];
  for (const s of sessions.filter((x) => tracked.has(x.id)).sort(byRam)) {
    const t = tracked.get(s.id)!;
    const where = t.slug === here ? '' : ` · _(${t.slug})_`;
    lines.push(`- \`tt-${s.id}\` · **${t.title || '(untitled)'}** · ${t.group}${where} · ${s.attached ? '🟢 attached' : '🟡 detached'} · ~${s.ramMB} MB`);
  }
  if (orphans.length) {
    lines.push(
      '',
      '## ⚠️ Orphans — alive in tmux, in NO PTT panel (leftovers)',
      '',
      `> ${orphans.length} session(s), ~${(orphans.reduce((a, s) => a + s.ramMB, 0) / 1024).toFixed(1)} GB. Not reachable from any panel. Run **PTT: Clean Orphaned tmux Sessions** to kill them (transcripts stay on disk).`,
      '',
    );
    for (const s of orphans.sort(byRam)) lines.push(`- \`tt-${s.id}\` · running \`${s.command}\` · ~${s.ramMB} MB`);
  }
  void vscode.workspace
    .openTextDocument({ content: lines.join('\n'), language: 'markdown' })
    .then((doc) => vscode.window.showTextDocument(doc, { preview: true }));
}

/** Kill every tt-* session that isn't in any PTT slice (reclaim leftover RAM). Confirms first; conversations
 *  keep their transcripts on disk and can be re-added later. Never auto-runs. */
async function cleanOrphans(): Promise<void> {
  if (!useTmux) { vscode.window.showInformationMessage('tmux is off — nothing to clean.'); return; }
  const orphans = await listOrphans();
  if (!orphans.length) {
    vscode.window.showInformationMessage('No orphaned tmux sessions — every live session maps to a PTT tab.');
    return;
  }
  const ram = orphans.reduce((a, s) => a + s.ramMB, 0);
  const pick = await vscode.window.showWarningMessage(
    `Kill ${orphans.length} orphaned tmux session(s) (~${(ram / 1024).toFixed(1)} GB)? They're alive but in no PTT panel. Conversations stay on disk (resumable via “Add Existing Session…”).`,
    { modal: true },
    'Kill orphans',
  );
  if (pick !== 'Kill orphans') return;
  for (const s of orphans) killSession(s.id);
  log(`✗ cleaned ${orphans.length} orphaned tmux session(s) (~${(ram / 1024).toFixed(1)} GB)`);
  vscode.window.showInformationMessage(`Killed ${orphans.length} orphaned session(s).`);
}

/** The set of suspendable sessions: live tt-* that are DETACHED (no terminal viewing them in any window) and not
 *  open in THIS window. `idleBeforeSec`, if given, additionally requires the session's last activity to predate it
 *  (idle auto-suspend); omit it to take every detached session (the manual "Free RAM" button). */
async function suspendable(idleBeforeSec?: number): Promise<TmuxSessionInfo[]> {
  await refreshAlive();
  if (pollFailed) return [];
  pruneDeadTerminals();
  const openHere = new Set([...liveTerminals.values()].map((id) => id.slice(0, 8)));
  return sessionSnapshot.filter(
    (s) => !s.attached && !openHere.has(s.id) && (idleBeforeSec === undefined || (s.activitySec > 0 && s.activitySec < idleBeforeSec)),
  );
}

// Keep Codex out of automatic and bulk suspension. Its resume ID can differ from the tab ID.
function isCodexSession(eightCharId: string, liveCommand?: string): boolean {
  const full = store.allIds().find((x) => x.slice(0, 8) === eightCharId);
  const meta = full ? store.meta(full) : undefined;
  return /\bcodex\b/i.test(liveCommand ?? '') || meta?.agent === 'codex' || meta?.recapAgent === 'codex' || !!meta?.codexSessionId;
}

/**
 * Automatic/bulk cleanup is allowed to kill only sessions whose exact transcript is positively resumable. This
 * protects legacy Codex-in-Claude tabs even if Codex is temporarily reporting `bash` during a tool call and has
 * not been linked yet. An unknown clean shell costs RAM, but preserving it is safer than guessing and losing work.
 */
function canAutoSuspendSession(session: TmuxSessionInfo): boolean {
  if (isCodexSession(session.id, session.command)) return false;
  const full = store.allIds().find((id) => id.slice(0, 8) === session.id);
  const meta = full ? store.meta(full) : undefined;
  if (!full || !meta) return false;
  // A cold resume reopens the bound conversation, so the Claude chat running now must already be that one.
  if (session.agentCommand === 'claude' && session.claudeSessionId && session.claudeSessionId !== (meta.claudeSessionId ?? full)) return false;
  if (activeBoundAgent(meta) === 'claude') return hasTranscript(claudeConversationId(full, meta), meta.cwd);
  const grokId = meta.grokSessionId ?? (meta.agent === 'grok' || meta.recapAgent === 'grok' ? meta.recapSessionId : undefined);
  if (/\bgrok\b/i.test(session.command) || meta.agent === 'grok' || meta.recapAgent === 'grok' || !!meta.grokSessionId) {
    // Unbound live Grok (typed into a Claude-labelled tab) is not safely cold-resumable by PTT id.
    return !!(grokId && hasGrokSession(grokId));
  }
  const agyId = meta.agySessionId ?? (meta.agent === 'agy' || meta.recapAgent === 'agy' ? meta.recapSessionId : undefined);
  if (/\bagy\b/i.test(session.command) || meta.agent === 'agy' || meta.recapAgent === 'agy' || !!meta.agySessionId) {
    return !!(agyId && hasAgySession(agyId));
  }
  return hasPriorSession(full, meta.cwd, meta.agent ?? 'claude');
}

/** Record sleep before disposing the terminal, so a restart cannot treat it as interrupted. */
async function suspendTab(node?: Node): Promise<void> {
  if (!node || node.kind !== 'tab') return;
  store.rememberTabs([node.id], 'sleeping');
  const t = terminalFor(node.id);
  if (t) { liveTerminals.delete(t); t.dispose(); } // untrack BEFORE dispose so onDidClose doesn't also act on it
  if (useTmux) killSession(node.id);
  await refreshAlive();
  tree?.refresh();
  log(`💤 suspended ${node.id.slice(0, 8)} (tab kept, click to wake)`);
}

/** Every suspension path records the same sleep state in one workspace write before anything stops. */
function putToSleep(sessions: TmuxSessionInfo[]): void {
  const ids = new Set(sessions.map(s => s.id));
  const tabs = store.allIds().filter(id => ids.has(id.slice(0, 8)));
  store.rememberTabs(tabs, 'sleeping');
  for (const id of tabs) {
    const terminal = terminalFor(id);
    if (terminal) { liveTerminals.delete(terminal); terminal.dispose(); } // untracked first, so this is not a user close
  }
  for (const s of sessions) killSession(s.id);
}

/** May this idle chat sleep? It must hold an exact, saved conversation and nothing that stopping it would lose. */
async function maySleep(session: TmuxSessionInfo, id: string, meta: SessionMeta, minutes: number): Promise<boolean> {
  if (session.background !== false || !inputIsEmpty(await captureScreen(id))) return false;
  const quiet = (place: string): boolean => Date.now() - lastWrite(place) >= Math.max(minutes, 2) * 60_000;
  if (session.agentCommand === 'claude') {
    const file = session.claudeSessionId && transcriptFile(session.claudeSessionId);
    // Helper agents write in the folder beside the history. The history itself also gets notes while a chat is idle.
    if (!file || !quiet(file.replace(/\.jsonl$/, '')) || !claudeTurnFinished(file)) return false;
    const work = await openWork(file);
    return !work.tasks && work.until < Date.now();
  }
  if (session.agentCommand === 'codex') {
    const live = (await probeCodexBindings([session.agentPid!])).get(session.agentPid!);
    if (!live?.id || !live.file || !hasCodexSession(live.id, live.home) || !quiet(live.file) || !codexTurnFinished(live.file)) return false;
    if (meta.codexSessionId !== live.id || meta.codexHome !== live.home) {
      rememberCodexLink(id, live.id, live.home);
      Object.assign(meta, { codexSessionId: live.id, codexHome: live.home });
    }
    return true;
  }
  return false;
}

let sweeping: Promise<number> | undefined;
/**
 * Put chats to sleep that have been idle for `minutes`, open or closed. The selected chat stays awake, and so does its
 * split group while this window has focus, so panes never vanish in front of you.
 */
async function sleepIdle(minutes: number): Promise<number> {
  while (sweeping) await sweeping;
  if (!useTmux || restoring || shuttingDown) return 0;
  sweeping = sweepIdle(minutes).catch(error => { log(`Sleep check failed: ${String(error)}`); return 0; });
  try { return await sweeping; } finally { sweeping = undefined; }
}

async function sweepIdle(minutes: number): Promise<number> {
  const workspace = store;
  const openAtStart = new Set(liveTerminals.values());
  const fullId = (short: string): string | undefined => store.allIds().find(id => id.slice(0, 8) === short);
  const idle = async (): Promise<TmuxSessionInfo[]> => {
    const sessions = await listSessionsAsync(message => diag(`sleep ${message}`), true).catch(() => undefined);
    if (!sessions || shuttingDown || store !== workspace) return [];
    idleClock.observe(sessions);
    pruneDeadTerminals();
    const terminal = vscode.window.activeTerminal;
    const selected = terminal && liveTerminals.get(terminal);
    const group = selected ? store.groupOf(selected) : undefined;
    const inView = new Set(group && group.layout !== 'separate' && vscode.window.state?.focused !== false ? group.sessionIds : [selected]);
    return sessions.filter(s => {
      const id = fullId(s.id);
      return !!id && !store.meta(id)?.keepAwake && !inView.has(id) && (isOpen(id) || !s.attached)
        && isOpen(id) === openAtStart.has(id) // opened or closed since the check began, so someone is using it
        && idleClock.minutes(s) >= minutes;
    });
  };
  const key = (s: TmuxSessionInfo): string => `${s.id}:${s.agentPid}:${s.idleSince}:${s.activitySec}:${s.background}`;
  const safe = new Set<string>();
  for (const s of await idle()) {
    const id = fullId(s.id);
    const meta = id ? store.meta(id) : undefined;
    // One chat that cannot be read stays awake. It must not keep all the others awake.
    if (id && meta && await maySleep(s, id, meta, minutes).catch(error => { log(`Sleep check of ${s.id} failed: ${String(error)}`); return false; })) safe.add(key(s));
  }
  // Only a chat nobody touched while the others were checked.
  const victims = safe.size ? (await idle()).filter(s => safe.has(key(s))) : [];
  if (!victims.length) return 0;
  const ram = victims.reduce((sum, s) => sum + s.ramMB, 0);
  putToSleep(victims);
  diag(`asleep after ${minutes} idle min: ${victims.map(s => s.id).join(' ')}`);
  await refreshAlive();
  tree?.refresh();
  log(`🌙 ${victims.length} idle chat(s) asleep (~${(ram / 1024).toFixed(1)} GB freed). Click one to wake it`);
  return victims.length;
}

async function autoSleep(): Promise<void> {
  const minutes = cfg('autoSleepMinutes', 0);
  if (minutes > 0 && !sweeping) await sleepIdle(minutes); // a slow check is not joined by a second one
}

function toggleKeepAwake(node?: Node): void {
  const meta = node?.kind === 'tab' ? store.meta(node.id) : undefined;
  if (!meta) return;
  if (meta.keepAwake) delete meta.keepAwake; else meta.keepAwake = true;
  store.save();
  tree?.refresh();
  void vscode.window.showInformationMessage(meta.keepAwake ? `“${meta.title}” stays awake.` : `“${meta.title}” can sleep when idle.`);
}

/** What a terminal would see. The recovery command may start tmux, and every chat inherits its environment. */
function terminalEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { LANG: 'en_US.UTF-8', COLORTERM: 'truecolor' };
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^(?:VSCODE|ELECTRON|MACH_PORT)_/.test(name)) env[name] = value;
  }
  return env;
}

/** Is a recovery command still running, perhaps started before this window was reloaded? */
function recoveryRunning(lock: string): boolean {
  try {
    const age = Date.now() - fs.statSync(lock).mtimeMs;
    // After a restart, or much later, the number can belong to any other program.
    if (age > Math.min(os.uptime() * 1000, 3 * 3600_000)) return false;
    const pid = Number(fs.readFileSync(lock, 'utf8'));
    return pid > 1 && process.kill(pid, 0);
  } catch { return false; }
}

/** Open tabs without a terminal when the recovery began. Whoever brings a chat back, PTT connects it. */
const awaited = new Set<string>();

/** What the recovery command has printed so far. */
function printedBy(output: string): string[] {
  try { return fs.readFileSync(output, 'utf8').split('\n').map(line => line.trim()); } catch { return []; } // nothing yet
}

/** Show as sleeping what the recovery command has listed. */
function markResting(lines: string[]): string[] {
  const asleep = lines.filter(id => awaited.has(id) && recoverable(id));
  if (!asleep.length) return [];
  store.rememberTabs(asleep, 'sleeping');
  tree?.refresh();
  return asleep;
}

/** Connect chats that came back, also long after the recovery command ended. Each is tried once, then a click opens it. */
async function reconnectReturned(): Promise<void> {
  if (pollFailed || restoring || shuttingDown) return;
  const back = new Set([...awaited].filter(sessionAliveCached));
  if (!back.size) return;
  for (const id of back) awaited.delete(id);
  diag(`recovery connects ${[...back].map(id => id.slice(0, 8)).join(' ')}`);
  await restorePrevious('attach', back);
}

/** Right after a restart the computer can be too busy to answer, for minutes. */
async function tmuxAnswers(): Promise<boolean> {
  for (let i = 0; i < 40 && !shuttingDown; i++) {
    await refreshAlive();
    if (!pollFailed) return !shuttingDown;
    await new Promise<void>(resolve => setTimeout(resolve, 15_000));
  }
  return false;
}

/**
 * Hand chats that lost their session to the user's own recovery program. PTT starts it because sessions started from
 * VS Code keep VS Code's file permissions, and because PTT must know which tabs were left closed on purpose.
 */
async function recoverLostChats(): Promise<void> {
  const command = cfg('recoveryCommand', '').trim();
  if (!command || !useTmux || !await tmuxAnswers() || !store.allIds().some(recoverable)) return;
  const workspace = store;
  const lock = path.join(os.homedir(), '.terminal-tabs', 'recovery.lock');
  const output = path.join(os.homedir(), '.terminal-tabs', 'recovery.out');
  for (const id of store.allIds()) if (needsRestore(id)) awaited.add(id);
  const lost = store.allIds().filter(recoverable).length;
  let asleep = 0;
  const follow = async (running: () => boolean): Promise<void> => {
    while (running() && !shuttingDown && store === workspace) {
      asleep += markResting(printedBy(output).slice(0, -1)).length; // its last line may still be growing
      await new Promise<void>(resolve => setTimeout(resolve, 2000));
    }
  };
  if (recoveryRunning(lock)) {
    diag(`recovery already running lost=${lost}`);
    await follow(() => recoveryRunning(lock));
  } else {
    log(`↻ ${lost} open chat(s) have lost their sessions. Starting the recovery command`);
    diag(`recovery started lost=${lost}`);
    fs.rmSync(output, { force: true }); // what an earlier run printed says nothing about this one
    // It writes to a file, not to this window, and finishes even if the window closes or reloads.
    const child = cp.spawn('/bin/sh', ['-c', 'echo $$ > "$3"; /bin/sh -c "$1" > "$2"; code=$?; rm -f "$3"; exit $code', 'ptt', command, output, lock],
      { detached: true, stdio: 'ignore', cwd: os.homedir(), env: terminalEnv() });
    child.unref();
    let code: number | null | undefined;
    const ended = new Promise<void>(resolve => {
      child.once('error', () => { code = -1; resolve(); });
      child.once('exit', status => { code = status; resolve(); });
    });
    void follow(() => code === undefined);
    await ended;
    diag(`recovery command exit=${code}`);
  }
  const printed = printedBy(output); // now, before another window starts a recovery of its own
  if (store !== workspace || !await tmuxAnswers()) return;
  asleep += markResting(printed).length;
  const interrupted = store.allIds().filter(recoverable).length;
  log(`↻ recovery command ended. ${asleep} chat(s) left asleep, ${interrupted} still interrupted`);
  diag(`recovery ended asleep=${asleep} interrupted=${interrupted}`);
  await reconnectReturned();
  tree?.refresh();
}

async function suspendClosed(): Promise<void> {
  if (!useTmux) { vscode.window.showInformationMessage('tmux is off — nothing to suspend.'); return; }
  const victims = (await suspendable()).filter(canAutoSuspendSession);
  if (!victims.length) {
    vscode.window.showInformationMessage('Nothing to suspend — no closed sessions are running. (Open tabs keep their RAM; closed ones already freed it.)');
    return;
  }
  const ram = victims.reduce((a, s) => a + s.ramMB, 0);
  const pick = await vscode.window.showWarningMessage(
    `Suspend ${victims.length} closed session(s) and free ~${(ram / 1024).toFixed(1)} GB? Sleeping tabs show a moon. Click one to resume from saved history. Any task still running in a closed tab stops.`,
    { modal: true },
    'Suspend & free RAM',
  );
  if (pick !== 'Suspend & free RAM' || shuttingDown) return;
  const selected = new Set(victims.map(s => s.id));
  const stillClosed = (await suspendable()).filter(s => selected.has(s.id) && canAutoSuspendSession(s));
  if (shuttingDown) return;
  putToSleep(stillClosed);
  await refreshAlive();
  tree?.refresh();
  const freed = stillClosed.reduce((sum, session) => sum + session.ramMB, 0);
  const message = `Suspended ${stillClosed.length} closed session(s), freed ~${(freed / 1024).toFixed(1)} GB. Click a tab to resume it.`;
  log(message);
  vscode.window.showInformationMessage(message);
}

/** Idle auto-suspend (runs at startup + every 30 min). Reaps detached sessions whose tmux activity is older than
 *  `autoSuspendHours` (0 = off). A session producing output keeps its activity fresh, so background work is spared;
 *  this only clears the genuinely-parked sessions — the multi-day pileup that thrashes a 24 GB box. Tabs are kept. */
async function autoSuspendSweep(): Promise<void> {
  if (!useTmux) return;
  const hours = cfg('autoSuspendHours', 12);
  if (!hours || hours <= 0) return;
  // tmux counts keys as activity, not output, so a chat can work unattended for longer than this. One that could not
  // be read may be such a chat.
  const parked = async (): Promise<TmuxSessionInfo[]> => (await suspendable(Date.now() / 1000 - hours * 3600)).filter(s => {
    const id = store.allIds().find(x => x.slice(0, 8) === s.id);
    return !s.unread && !(id && store.meta(id)?.keepAwake) && canAutoSuspendSession(s) && s.status.state !== 'working' && s.status.state !== 'waiting';
  });
  const done = new Set<string>();
  for (const s of await parked()) {
    const file = s.claudeSessionId ? transcriptFile(s.claudeSessionId) : undefined;
    const until = file ? (await openWork(file).catch(() => undefined))?.until ?? Infinity : 0;
    if (until < Date.now() && !await goesOn(s)) done.add(s.id);
  }
  // Reading the histories took a moment. Only what is still parked may stop.
  const victims = done.size ? (await parked()).filter(s => done.has(s.id) && !s.background) : [];
  if (!victims.length) return;
  const ram = victims.reduce((a, s) => a + s.ramMB, 0);
  putToSleep(victims);
  await refreshAlive();
  tree?.refresh();
  log(`💤 auto-suspended ${victims.length} session(s) idle > ${hours}h (~${(ram / 1024).toFixed(1)} GB freed; tabs kept, click to resume)`);
}

/** A reload can leave previously open sessions detached. Preserve those for live reattachment. */
async function suspendStrayOnStartup(): Promise<void> {
  if (!useTmux || !cfg('suspendOnClose', false)) return; // default OFF: reloaded sessions stay 🟡 alive, not killed
  const closed = await suspendable();
  if (shuttingDown) return;
  const parked = new Set(store.allIds().filter(id => !store.wasOpen(id)).map(id => id.slice(0, 8)));
  const victims = closed.filter(s => parked.has(s.id) && canAutoSuspendSession(s));
  if (!victims.length) return;
  putToSleep(victims);
  await refreshAlive();
  tree?.refresh();
  log(`💤 startup: suspended ${victims.length} stray session(s) — sleeping tabs kept`);
}

function dropTab(node: Node): void {
  if (!node || node.kind !== 'tab') return;
  const t = terminalFor(node.id);
  if (t) { liveTerminals.delete(t); t.dispose(); }
  if (store.has(node.id)) { hist(node.id, 'drop'); store.drop(node.id); store.save(); }
  if (useTmux) killSession(node.id); // an intentional drop ALWAYS ends the tmux session (R1), even if it had already left the set
  tree?.refresh();
  log(`✗ dropped ${node.id.slice(0, 8)} (panel)`);
}

/** Drop a whole group + all its chats. Inline 🗑 button on group rows — confirm first since one click kills N chats. */
async function dropGroup(node: Node): Promise<void> {
  if (!node || node.kind !== 'group') return;
  const ids = (store.groups.find((g) => g.name === node.name)?.sessionIds ?? []).slice();
  if (ids.length) {
    const pick = await vscode.window.showWarningMessage(
      `Drop group “${node.name}” and its ${ids.length} chat(s)? Kills their sessions and removes the tabs. Conversations stay on disk — re-add via History.`,
      { modal: true },
      'Drop group',
    );
    if (pick !== 'Drop group') return;
  }
  for (const id of ids) {
    const t = terminalFor(id);
    if (t) { liveTerminals.delete(t); t.dispose(); }
    if (useTmux) killSession(id);
  }
  for (const id of ids) hist(id, 'drop-group');
  store.dropGroup(node.name);
  store.save();
  tree?.refresh();
  log(`✗ dropped group "${node.name}" (${ids.length} tab(s))`);
}

async function renameGroup(node: Node): Promise<void> {
  if (!node || node.kind !== 'group') return;
  if (node.name === NEW_GROUP) {
    vscode.window.showInformationMessage('The 📥 New inbox group can’t be renamed.');
    return;
  }
  const newName = (await vscode.window.showInputBox({ prompt: 'Rename group', value: node.name }))?.trim();
  if (!newName || newName === node.name) return;
  if (store.groups.some((g) => g.name === newName)) {
    vscode.window.showWarningMessage(`A group named “${newName}” already exists.`);
    return;
  }
  store.renameGroup(node.name, newName);
  const g = store.groups.find((x) => x.name === newName);
  if (g) g.auto = false; // user set the name explicitly -> stop auto-renaming it
  store.save();
  tree?.refresh();
  log(`✎ renamed group "${node.name}" → "${newName}"`);
}

async function renameTab(node: Node): Promise<void> {
  if (!node || node.kind !== 'tab') return;
  const meta = store.meta(node.id);
  const current = meta?.title ?? '';
  const next = (await vscode.window.showInputBox({ prompt: 'Rename chat', value: current }))?.trim();
  if (!next || next === current) return;
  if (meta) { meta.title = next; meta.titleLocked = true; } // a manual name locks out auto-recap renaming
  store.save();
  void relabelTerminal(node.id);
  tree?.refresh();
  log(`✎ renamed chat ${node.id.slice(0, 8)} → "${next}"`);
}

function commitDrop(id: string): void {
  pendingDrops.delete(id);
  if (shuttingDown) { log(`· drop SKIPPED (shutting down): ${id.slice(0, 8)}`); return; }
  if (!store.has(id)) return;
  const title = store.meta(id)?.title ?? '';
  hist(id, 'close');
  store.drop(id);
  if (useTmux) killSession(id); // close = drop = kill the tmux session (R1)
  store.save();
  tree?.refresh();
  log(`✗ dropped (closed tab): ${id.slice(0, 8)} "${title}" (saved: ${store.allIds().length})`);
}

/** Parse the legacy cockpit / Terminals Manager layout into ordered groups of session ids. */
function parseCockpitLayout(): Array<{ name: string; ids: string[] }> {
  const file = path.join(os.homedir(), '.claude', 'session-tracker', 'cockpit-layout.md');
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const UUID = /^\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i;
  const groups: Array<{ name: string; ids: string[] }> = [];
  let cur: { name: string; ids: string[] } | undefined;
  for (const line of text.split('\n')) {
    const h = line.match(/^##\s+(.*)$/);
    if (h) { cur = { name: /not running/i.test(h[1]) ? '🗂 Parked' : h[1].trim(), ids: [] }; groups.push(cur); continue; }
    const m = line.match(UUID);
    if (m && cur) cur.ids.push(m[1]);
  }
  return groups.filter((g) => g.ids.length);
}

/**
 * Import the currently-open terminals from the old cockpit / Terminals Manager into THIS workspace's
 * tabs, preserving its groups + order. Resolves each session's cwd/title from its transcript
 * (`discoverSessions`). Adds to the saved set only — does NOT auto-spawn (use Open All / click a group),
 * so importing 40+ chats can't stampede the machine. Re-runnable: existing tabs are skipped.
 */
async function importFromCockpit(): Promise<void> {
  const layout = parseCockpitLayout();
  if (!layout.length) {
    vscode.window.showWarningMessage('No cockpit layout found at ~/.claude/session-tracker/cockpit-layout.md.');
    return;
  }
  const byId = new Map(discoverSessions().map((s) => [s.id, s]));
  let added = 0, already = 0, missing = 0;
  for (const g of layout) {
    store.ensureGroup(g.name, undefined, false); // explicit name → never auto-renamed
    for (const id of g.ids) {
      if (store.has(id)) { already++; continue; }
      const d = byId.get(id);
      if (!d) { missing++; continue; }
      store.add(id, { title: d.title, project: d.project, cwd: d.cwd }, g.name);
      added++;
    }
  }
  store.save();
  tree.refresh(); // panel only — Max opens groups on demand (or Open All) to avoid a 40-session stampede
  const extra = [already ? `${already} already present` : '', missing ? `${missing} without a transcript skipped` : '']
    .filter(Boolean).join(', ');
  vscode.window.showInformationMessage(
    `Imported ${added} terminal(s) into ${layout.length} group(s)${extra ? ' (' + extra + ')' : ''}. ` +
    `Click a group or run “Open All” to launch them.`
  );
  log(`⇩ imported from cockpit: +${added} added, ${already} dup, ${missing} missing → ${store.allIds().length} saved`);
}

function showState(): void {
  out.show(true);
  log('──── saved state ────');
  log(`workspace: ${store.workspaceKey}`);
  log(`file: ${store.filePath}`);
  for (const g of store.groups) {
    log(`  ## ${g.name} (${g.sessionIds.length})`);
    for (const id of g.sessionIds) log(`     ${id.slice(0, 8)}  ${store.meta(id)?.title ?? ''}`);
  }
  log(`──── ${store.allIds().length} saved · ${liveTerminals.size} live ────`);
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  // `norml.persistent-terminal-tabs` was an internal/archive build that used the same view + command ids as the
  // public extension. If both are installed, the second activation throws after partially registering its tree
  // and listeners: one copy owns the terminals while the other paints every row 🟡. Stay completely passive and
  // point at the conflict before creating a view/listener so the UI cannot enter that split-brain state again.
  const conflictingId = 'norml.persistent-terminal-tabs';
  if (vscode.extensions.getExtension(conflictingId)) {
    void vscode.window.showErrorMessage(
      'Persistent Terminal Tabs found the conflicting internal “norml” build. Uninstall it, then run Developer: Reload Window.',
      'Show conflicting extension',
    ).then((choice) => {
      if (choice === 'Show conflicting extension') {
        void vscode.commands.executeCommand('workbench.extensions.search', `@id:${conflictingId}`);
      }
    });
    return;
  }

  // Snapshot before activation writes diagnostics or saves this workspace's first state slice.
  const upgrading = hasExistingPttState();
  out = vscode.window.createOutputChannel('Persistent Terminal Tabs');
  const wsKey = workspaceKey();
  store = StateStore.forWorkspace(wsKey);
  shuttingDown = false;
  ++snapshotGeneration;
  useTmux = cfg('useTmux', true) && tmuxAvailable();
  configureCodexHistory(cfg('codexCommand', 'codex'));
  // History metadata is independent of live terminals; do not gate the panel on a slow app-server.
  void refreshCodexThreads().then(() => {
    if (!shuttingDown && tree && bindLiveForeignSessions(true)) tree.refresh();
  }).catch(() => log('Codex history API unavailable; legacy transcript lookup remains enabled'));
  out.show(true);
  log(`▶ activated — ${store.allIds().length} saved tab(s) · tmux ${useTmux ? 'ON (lossless)' : 'off (plain shells)'}`);
  log(`  workspace: ${wsKey}`);
  log(`  state: ${store.filePath}`);

  // Status-bar session counter. Created early so updateStatus() (called from refreshAlive below) has a target.
  // Doubles as the unmistakable "this reload loaded NEW code" marker: if the `$(terminal) N` item appears, the
  // post-tri-state build is running — if it's absent, VS Code is still on a stale cached copy (Reload Window
  // doesn't reload a symlinked extension; only a full Cmd+Q does). Click → the live session + RAM breakdown.
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.command = 'terminalTabs.showSessions';
  context.subscriptions.push(statusItem);

  // Manage terminals ONLY in a workspace that already has a saved set. In every other window the
  // extension stays passive and never disposes the user's own terminals — this is what makes a
  // GLOBAL install safe across many windows (each restores only its own slice; the rest are untouched).
  const managed = store.allIds().length > 0;
  let clientAdoptionVerified = !useTmux;

  // Apply our tmux conf live (mouse ON + clipboard→pbcopy) so sessions created under an older conf scroll and
  // copy correctly without a reopen. Mouse is hardcoded on — scroll under tmux needs copy-mode (wheel).
  if (managed && useTmux) applyTmuxConf();

  // Heal every saved tab's folder from its transcript BEFORE the first paint, so unopened tabs show their real
  // folder (not the stale ".claude" cached at import). Cheap: one walk, head-reads only the saved ids.
  if (managed) reconcileCwds();

  // Seed the live-tmux set before the first paint, so dots render 🟢/🟡/⚪ correctly from the start (sessions that
  // survived the last quit show 🟡 detached, not ⚪). Cheap one-pass; kept fresh by actions + the catch-up below.
  if (managed && useTmux) {
    await pollAlive();
    // Restart Extension Host keeps native terminals alive. Adopt only an exact
    // verified tmux-client PID in this workspace; labels are not identities.
    const clients = await attachedClientSessionsAsync();
    clientAdoptionVerified = clients !== undefined && !pollFailed;
    await Promise.all(vscode.window.terminals.map(async terminal => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const pid = await Promise.race([terminal.processId, new Promise<undefined>(resolve => {
          timer = setTimeout(() => resolve(undefined), 500);
        })]);
        const shortId = pid === undefined ? undefined : clients?.get(pid);
        const matches = shortId ? store.allIds().filter(id => id.slice(0, 8) === shortId) : [];
        if (matches.length === 1 && aliveIds.has(shortId!) && vscode.window.terminals.includes(terminal)) {
          liveTerminals.set(terminal, matches[0]);
        }
      } catch { /* unavailable process identity cannot adopt a terminal */ }
      finally { if (timer) clearTimeout(timer); }
    }));
    store.rememberTabs(liveTerminals.values(), 'open');
    bindLiveForeignSessions(true);
    log(`· startup: ${aliveIds.size} live tmux session(s) detected (0 here = empty at activate → catch-up re-polls)`);
    // Persist the host's real view so it can be read back after a reload (settles stale-build vs empty-listSessions).
    diag(`activate version=${context.extension?.packageJSON?.version ?? 'unknown'} managed=${managed} useTmux=${useTmux} saved=${store.allIds().length} live=${aliveIds.size} | ${tmuxDiag(sessionSnapshot)}`);
  } else {
    diag(`activate version=${context.extension?.packageJSON?.version ?? 'unknown'} managed=${managed} useTmux=${useTmux} saved=${store.allIds().length} (alive-tracking OFF: ${!managed ? 'unmanaged window' : 'tmux unavailable'})`);
  }

  // Grace window: dispose untracked revivals (a default `zsh`) that surface right after startup.
  // Armed only in a managed window, so an unmanaged window never disposes a freshly-opened terminal.
  graceUntil = managed && clientAdoptionVerified ? Date.now() + STARTUP_GRACE_MS : 0;
  tree = new TabsTree(store, (id) => isOpen(id) || attachedIds.has(id.slice(0, 8)), (a: Arrange) => {
    store.save();
    pruneDeadTerminals(); // clear stale anchors before reconciling, so splits don't fall back to new tabs
    reconcileAutoNames(); // may rename auto groups; applyTabMove re-reads the target group AFTER this
    if (a.kind === 'group-order') {
      rerenderOpenFrom(0); // group order changed -> re-lay the OPEN tabs in the new order
    } else {
      applyTabMove(a.movedIds); // surgical: touch only the moved pane(s) + the target's tail (R3/R4)
    }
    tree.refresh();
  }, sessionAliveCached, isWorkingCached, id => agentStatuses.get(id.slice(0, 8)) ?? UNKNOWN_STATUS, recoverable, id => continueQueue.includes(id));
  view = vscode.window.createTreeView<Node>('terminalTabs.tree', {
    treeDataProvider: tree,
    dragAndDropController: tree,
    showCollapseAll: false,
  });

  const activeChange = vscode.window.onDidChangeActiveTerminal?.(terminal => {
    if (!terminal || !pendingLabels.has(terminal)) return;
    const id = liveTerminals.get(terminal);
    if (id) void relabelTerminal(id);
  });
  if (activeChange) context.subscriptions.push(activeChange);
  context.subscriptions.push(
    out,
    view,
    // Tints the active group's row green (flat rows can't collapse, so there's no jump to fight).
    vscode.window.registerFileDecorationProvider(tree),
    // Highlight the active group (also what New Chat targets).
    view.onDidChangeSelection((e) => {
      const sel = e.selection[0];
      const g = sel?.kind === 'group' ? sel.name : sel?.kind === 'tab' ? store.groupOf(sel.id)?.name : undefined;
      tree.setActiveGroup(g);
    }),
    vscode.window.onDidOpenTerminal((t) => {
      if (Date.now() < graceUntil && !liveTerminals.has(t)) {
        log(`· disposed stray terminal during startup: "${t.name}"`);
        t.dispose();
      }
    }),
    // A terminal closed (tab closed, reload, crash, or process exit). DEFAULT IS SAFE: keep the tab AND its
    // tmux session — closing must be RECOVERABLE (Max lost chats to the old close=drop=kill rule). The tmux
    // session keeps running detached; the row shows detached; click it to reattach. ONLY an explicit Drop
    // (trash) removes + kills. Opt back into close=drop=kill via `terminalTabs.closeToDrop`.
    vscode.window.onDidCloseTerminal((t) => {
      const id = liveTerminals.get(t);
      if (!id) return;
      liveTerminals.delete(t); // the terminal object is gone; the tmux session is untouched (still alive)
      if (shuttingDown) { log(`· close ignored (shutdown): ${id.slice(0, 8)}`); return; }
      // VS Code can report shutdown before deactivate. A dead tmux client, a failed
      // attach or an ambiguous exit must never be treated as a deliberate close.
      if (useTmux && t.exitStatus?.reason !== vscode.TerminalExitReason.User) {
        if (t.exitStatus?.reason !== vscode.TerminalExitReason.Shutdown) {
          void refreshAlive().then(() => { if (!shuttingDown) tree?.refresh(); });
        }
        return;
      }
      if (useTmux && !isOpen(id)) {
        store.rememberTabs([id], !cfg('closeToDrop', false) && cfg('suspendOnClose', false) ? 'sleeping' : 'closed');
      }
      if (!cfg('closeToDrop', false)) {
        // close-safe: the TAB is always kept. By DEFAULT closing only DETACHES — the tmux session keeps running in
        // the background (🟡), so closing/reload never stops work and reopening reattaches instantly. Opt into
        // suspendOnClose=true to instead kill the session on close (frees RAM, cold-resume on click). To free
        // a specific closed chat's RAM use the Suspend button; for all of them use 🌙. NOTE: internal re-lays
        // untrack the terminal BEFORE dispose, so we only reach here on a REAL user close (Cmd+W / closing a split).
        if (useTmux && cfg('suspendOnClose', false)) {
          killSession(id);
          log(`💤 tab closed — SUSPENDED (session killed, tab kept; click to resume): ${id.slice(0, 8)}`);
        } else {
          log(`· tab closed — DETACHED (session alive in background 🟡; click to reattach): ${id.slice(0, 8)}`);
        }
        void refreshAlive().then(() => tree?.refresh());
        tree?.refresh(); // dot goes 🟡 detached (or a moon if suspendOnClose) but the tab stays
        return;
      }
      const ms = cfg('closeDebounceMs', 800);
      log(`· close seen — closeToDrop on, debouncing ${ms}ms: ${id.slice(0, 8)}`);
      pendingDrops.set(id, setTimeout(() => commitDrop(id), ms));
    }),
    vscode.commands.registerCommand('terminalTabs.newChat', () => newChat(cfg<AgentKind>('defaultAgent', 'claude'))),
    vscode.commands.registerCommand('terminalTabs.newChatInGroup', newChatInGroup),
    vscode.commands.registerCommand('terminalTabs.newCodexChat', () => newChat('codex')),
    vscode.commands.registerCommand('terminalTabs.newGrokChat', () => newChat('grok')),
    vscode.commands.registerCommand('terminalTabs.newAgyChat', () => newChat('agy')),
    vscode.commands.registerCommand('terminalTabs.newGroup', newGroup),
    vscode.commands.registerCommand('terminalTabs.chooseGroupProject', chooseGroupProject),
    vscode.commands.registerCommand('terminalTabs.openAll', renderAll),
    vscode.commands.registerCommand('terminalTabs.restorePrevious', () => restorePrevious()),
    vscode.commands.registerCommand('terminalTabs.restoreAndContinue', () => continuePrevious()),
    vscode.commands.registerCommand('terminalTabs.openTab', openTab),
    vscode.commands.registerCommand('terminalTabs.openGroup', openGroup),
    vscode.commands.registerCommand('terminalTabs.combineGroup', combineGroup),
    vscode.commands.registerCommand('terminalTabs.uncombineGroup', uncombineGroup),
    vscode.commands.registerCommand('terminalTabs.dockBesideTerminal', async () => {
      if (!await dockBesideTerminal()) {
        void vscode.window.showWarningMessage('PTT could not dock automatically. Drag its Sessions view beside the Terminal view.');
      }
    }),
    vscode.commands.registerCommand('terminalTabs.dropTab', dropTab),
    vscode.commands.registerCommand('terminalTabs.dropGroup', dropGroup),
    vscode.commands.registerCommand('terminalTabs.renameGroup', renameGroup),
    vscode.commands.registerCommand('terminalTabs.renameTab', renameTab),
    vscode.commands.registerCommand('terminalTabs.regenerateChat', regenerateChat),
    vscode.commands.registerCommand('terminalTabs.refreshAllRecaps', refreshAllRecaps),
    vscode.commands.registerCommand('terminalTabs.searchRecaps', searchRecaps),
    vscode.commands.registerCommand('terminalTabs.importCockpit', importFromCockpit),
    vscode.commands.registerCommand('terminalTabs.refresh', () => { pokeDots(); tree.refresh(); }),
    vscode.commands.registerCommand('terminalTabs.showHistory', showHistory),
    vscode.commands.registerCommand('terminalTabs.showSessions', showSessions),
    vscode.commands.registerCommand('terminalTabs.cleanOrphans', cleanOrphans),
    vscode.commands.registerCommand('terminalTabs.suspendClosed', suspendClosed),
    vscode.commands.registerCommand('terminalTabs.suspendTab', suspendTab),
    vscode.commands.registerCommand('terminalTabs.sleepIdle', async () => {
      const asleep = await sleepIdle(0);
      void vscode.window.showInformationMessage(asleep ? `${asleep} idle chat(s) are asleep. Click one to wake it.` : 'No idle chat can sleep right now.');
    }),
    vscode.commands.registerCommand('terminalTabs.toggleKeepAwake', toggleKeepAwake),
    vscode.commands.registerCommand('terminalTabs.showState', showState),
    // Diagnose the dots: re-poll tmux, FORCE a full tree re-render, log the predicate distribution, and report it.
    // Direct test of the "computed yellow but painted grey" hypothesis — if the dots go yellow right after running
    // this, it's a render/refresh miss (and this is the manual kick); if they stay grey, the log says why.
    vscode.commands.registerCommand('terminalTabs.diagDots', async () => {
      const changed = await refreshAlive();
      tree?.refresh();
      diagDots('manual');
      let open = 0, detached = 0, stopped = 0, suspended = 0, closed = 0, working = 0;
      for (const id of store.allIds()) {
        const o = isOpen(id) || attachedIds.has(id.slice(0, 8));
        const d = !o && sessionAliveCached(id);
        if ((o || d) && isWorkingCached(id)) working++;
        if (o) open++; else if (d) detached++; else if (recoverable(id)) stopped++; else if (store.meta(id)?.sleeping) suspended++; else closed++;
      }
      vscode.window.showInformationMessage(
        `Dots: 🔵 ${working} working · 🟢 ${open} open · 🟡 ${detached} detached · ⚠ ${stopped} interrupted · 🌙 ${suspended} sleeping · ⚪ ${closed} closed (of ${store.allIds().length}). Live tmux: ${aliveIds.size}. Forced a refresh${changed ? ' (a dot changed)' : ''}. Logged to ~/.terminal-tabs/diag.log.`,
      );
    }),
  );

  // Seed the append-only history ledger ONCE with everything already saved, so the sessions that exist
  // right now (id + group + folder) are on record and recoverable — not just ones created from here on.
  if (managed && !fs.existsSync(historyPath())) {
    for (const id of store.allIds()) hist(id, 'snapshot');
    log(`▷ seeded history ledger with ${store.allIds().length} existing session(s) → ${historyPath()}`);
  }

  if (!managed) {
    // Unmanaged window (no saved tabs for this workspace): stay passive — leave every existing
    // terminal exactly where it is. This is the guard that makes a global install non-destructive.
    log('· passive — no saved tabs for this workspace; existing terminals left untouched');
  } else if (!clientAdoptionVerified) {
    log('· startup client evidence unavailable; existing terminals retained without rebuilding');
  } else if (cfg('openOnStartup', true) && store.allIds().length <= cfg('autoOpenLimit', 8)) {
    if (useTmux && store.tracksOpenTabs) {
      await restorePrevious('startup');
    } else {
      renderAll(); // Preserve legacy startup until this workspace has an open set.
    }
  } else {
    // LAZY START. Opening 40+ Claude sessions at once loads every transcript into RAM simultaneously and
    // OOM-kills them — the exact crash Max hit. So past `autoOpenLimit` (or with openOnStartup off) we never
    // stampede: dispose revived ghosts, show the panel, and let each group/chat resume on demand when clicked.
    for (const t of vscode.window.terminals) { if (!liveTerminals.has(t)) t.dispose(); }
    if (store.allIds().length) {
      log(`· lazy start — ${store.allIds().length} saved tab(s), ${liveTerminals.size} existing terminal(s) retained; click a group/chat to open others (no stampede)`);
    }
  }
  tree.refresh();

  const placement = await initializeViewLocation(context.globalState, upgrading);
  if (placement !== 'unchanged') log(`· initial view placement: ${placement}`);

  // Preserve the previous set on lazy startup. Apply the configured idle policy to detached sessions
  // (detached, long-idle) at startup + every 30 min, in case suspendOnClose is off or a session lingers cross-window.
  if (useTmux) {
    // A window without saved tabs costs nothing and touches nothing. From its first chat on it is watched like any other.
    const inUse = (): boolean => !shuttingDown && store.allIds().length > 0;
    const timer = setInterval(() => inUse() ? autoSuspendSweep() : undefined, 30 * 60 * 1000);
    context.subscriptions.push({ dispose: () => clearInterval(timer) });
    const sleepTimer = setInterval(() => inUse() ? autoSleep() : undefined, 60_000);
    context.subscriptions.push({ dispose: () => clearInterval(sleepTimer) });
    // Keep the dots honest for changes we don't drive (a session dying on its own, another window attaching, and
    // — the 🔵 working dot — an agent starting or finishing a turn): re-poll on the `workingPollSeconds` cadence
    // (default 8s; was a hardcoded 15s) and re-render only when a dot would actually change. refreshAlive() now
    // also reports a change when only the working set moved.
    let historyPolling = false;
    const dotTimer = setInterval(async () => {
      if (!inUse()) return;
      if (await pollAlive() && !shuttingDown) tree?.refresh();
      if (shuttingDown) return;
      void reconnectReturned();
      void continueNext();
      captureCodexBindings();
      // Slow history metadata must not hold up later live-status snapshots.
      if (historyPolling || shuttingDown) return;
      historyPolling = true;
      try {
        await refreshCodexThreads().catch(() => undefined);
        if (!shuttingDown && bindLiveForeignSessions(true)) tree?.refresh();
      } finally { historyPolling = false; }
    }, Math.min(60, Math.max(3, cfg('workingPollSeconds', 8))) * 1000);
    context.subscriptions.push({ dispose: () => clearInterval(dotTimer) });
  }
  if (managed && useTmux) {
    suspendStrayOnStartup();
    // STARTUP CATCH-UP. The activate-time tmux query can come back EMPTY (the server isn't reachable from the
    // just-launched extension host yet), which renders every live session ⚪ instead of 🟡 and makes the idle
    // sweep a no-op. So re-poll a few times over the first few seconds — the dots self-correct the moment the
    // server answers, and the first real idle-suspend pass runs against a populated set. One-shots; tree?. guards.
    // Re-render UNCONDITIONALLY (not gated on the live set changing). The set is already populated at activate, so
    // a `changed`-gated refresh would no-op — leaving the single activate-time paint as the only render. If THAT
    // paint raced the view becoming ready (or VS Code restored a stale pre-reload render of the rows), the dots
    // would stay ⚪ forever with no re-render to correct them. Forcing a few repaints over the first seconds — once
    // the view is definitely live — repaints alive rows 🟡. Cheap (getTreeItem only recomputes visible rows).
    for (const ms of [400, 1200, 3000]) setTimeout(async () => {
      await pollAlive();
      if (shuttingDown) return;
      tree?.refresh();
      if (ms === 3000) diag(`catch-up@3000ms live=${aliveIds.size}`);
    }, ms);
    setTimeout(() => { void autoSuspendSweep(); }, 4500);
    setTimeout(recoverLostChats, 6500);
    // Snapshot what the tree's OWN predicates resolve to, at activate-end and after everything settles — the
    // definitive read on why alive rows render ⚪ (see diagDots). These bracket the moment Max looks at the panel.
    diagDots('activate-end');
    setTimeout(() => diagDots('settled-6s'), 6000);
  }
}

export function deactivate(): void {
  shuttingDown = true;
  for (const t of pendingDrops.values()) clearTimeout(t);
  pendingDrops.clear();
  store?.save();
  log('▌ deactivate — shutting down; saved set preserved, no drops');
}
