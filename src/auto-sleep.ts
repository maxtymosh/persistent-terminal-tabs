import * as fs from 'fs';
import * as path from 'path';
import type { TmuxSessionInfo } from './tmux';

/*
 * When may an open chat go to sleep? Only when PTT can prove it is finished, untouched and able to come back exactly
 * as it was. Every doubt keeps it awake.
 */

/**
 * How long each chat has been verifiably idle. Any other state, a new process or a keypress starts the clock again. A
 * reading that failed says nothing about the chat, so it does not: on a busy computer every second one can fail.
 */
export class IdleClock {
  private readonly since = new Map<string, { pid: number; at: number }>();

  observe(sessions: readonly TmuxSessionInfo[], now = Date.now()): void {
    const live = new Set(sessions.map(s => s.id));
    for (const id of [...this.since.keys()]) if (!live.has(id)) this.since.delete(id);
    for (const s of sessions) {
      if (s.unread) continue;
      const known = this.since.get(s.id);
      if (s.status?.state !== 'idle' || !s.agentPid) this.since.delete(s.id);
      // Claude reports when it became idle, which also covers a short turn between two polls.
      else if (known?.pid !== s.agentPid || s.idleSince) this.since.set(s.id, { pid: s.agentPid, at: s.idleSince ?? now });
    }
  }

  /** Minutes without work or use, or -1 when the chat is not verifiably idle. */
  minutes(s: TmuxSessionInfo, now = Date.now()): number {
    const known = this.since.get(s.id);
    if (!known || known.pid !== s.agentPid) return -1;
    return Math.max(0, now - Math.max(known.at, s.activitySec * 1000)) / 60_000;
  }
}

const SGR = new RegExp(`(${String.fromCharCode(27)}\\[[0-9;:]*m)`);

/** Each line as it looks, and the part that is not drawn dim. Colours carry over line ends. */
function readLines(screen: string): { shown: string; typed: string }[] {
  let dim = false;
  return screen.split('\n').map(line => {
    let shown = '';
    let typed = '';
    line.split(SGR).forEach((part, i) => {
      if (i % 2 === 0) { shown += part; if (!dim) typed += part; return; }
      const codes = part.slice(2, -1).split(/[;:]/).map(Number);
      for (let c = 0; c < codes.length; c++) {
        if ([38, 48, 58].includes(codes[c])) c += codes[c + 1] === 2 ? 4 : 2; // a colour, whose own 2 is not "dim"
        else if (codes[c] === 2) dim = true;
        else if (codes[c] === 0 || codes[c] === 22) dim = false;
      }
    });
    return { shown, typed };
  });
}

/**
 * Is the input box visible and free of unsent text? Agents draw placeholders and suggestions dim, and typed text
 * normally, so `screen` must keep its colours (`capture-pane -e`).
 */
export function inputIsEmpty(screen: string): boolean {
  const lines = readLines(screen);
  let at = lines.length - 1;
  while (at >= 0 && !/^\s*[❯›]/.test(lines[at].shown)) at--;
  if (at < 0) return false; // an unknown layout proves nothing
  const typed = (i: number): string => (lines[i]?.typed ?? '').replace(/^\s*[❯›]/, '').trim();
  // A draft can start with an empty line, so the next line must be empty too, or the border of the box.
  return typed(at) === '' && (typed(at + 1) === '' || /^\s*[─━╰└]/.test(lines[at + 1].shown));
}

/** The newest rows of a history file, last one first. */
function* newestRows(file: string): Generator<Record<string, any>> {
  const fd = fs.openSync(file, 'r');
  let lines: string[];
  try {
    const size = fs.fstatSync(fd).size;
    const buffer = Buffer.alloc(Math.min(size, 8 * 1024 * 1024));
    fs.readSync(fd, buffer, 0, buffer.length, size - buffer.length);
    lines = buffer.toString('utf8').split('\n');
  } finally { fs.closeSync(fd); }
  while (lines.length) {
    try { yield JSON.parse(lines.pop()!); } catch { /* a blank line, or one cut off at the start of the buffer */ }
  }
}

/**
 * Did the last turn of a Claude conversation end, by itself or by the user's own interruption? One that stopped on an
 * error is unfinished. So is one that ended after a usage-limit note, even normally: when the limit resets, Claude
 * continues it without being asked, but only while it is running.
 */
export function claudeTurnFinished(file: string): boolean {
  let ended = false;
  for (const row of newestRows(file)) {
    if (row.type === 'system' && /^Usage limit reached/.test(row.content ?? '')) return false;
    if (row.isSidechain || (row.type !== 'user' && row.type !== 'assistant')) continue;
    if (row.type === 'assistant') {
      if (ended) continue; // an earlier step of the same turn
      ended = !row.isApiErrorMessage && ['end_turn', 'stop_sequence'].includes(row.message?.stop_reason);
      if (!ended) return false;
      continue;
    }
    const content = row.message?.content;
    const text: string = (typeof content === 'string' ? content : Array.isArray(content) ? content.map(part => part?.text ?? '').join(' ') : '').trim();
    if (!ended) {
      // Local slash commands, and the note Claude adds about tasks of an earlier process, are not turns.
      if (/^(?:<local-command|<command-name>|Caveat:)/.test(text) || /^<task-notification>[\s\S]*before the previous session ended/.test(text)) continue;
      return text.includes('[Request interrupted by user');
    }
    if (text.startsWith('[Usage limit reached')) return false;
    if (/^Your .{0,20}usage limit has reset/.test(text) || (!row.isMeta && /^[^<[]/.test(text))) return true; // the turn began here
  }
  return ended;
}

/** The same for Codex, which records the start and the end of every turn. */
export function codexTurnFinished(file: string): boolean {
  for (const { type, payload } of newestRows(file)) {
    if (type !== 'event_msg') continue;
    if (payload?.type === 'task_complete') return !payload.error;
    if (payload?.type === 'turn_aborted') return true;
    if (payload?.type === 'task_started') return false;
  }
  return false;
}

/** When a file, or anything inside a folder, was last written. 0 when there is nothing. */
export function lastWrite(place: string, depth = 5): number {
  try {
    const stat = fs.statSync(place);
    if (!stat.isDirectory()) return stat.mtimeMs;
    return depth ? Math.max(0, ...fs.readdirSync(place).map(name => lastWrite(path.join(place, name), depth - 1))) : 0;
  } catch { return 0; } // absent, or removed meanwhile
}

const MONTH = 30 * 24 * 60 * 60_000; // how long a recurring job lasts when Claude did not record it. Older versions kept it for a week
const LATE = 5 * 60_000; // a job can start a little after its time
/** What marks the rows about reminders, wake-ups and background tasks. */
const MARKS = ['"nextFireAt"', '"CronDelete"', '"ScheduleWakeup"', '"backgroundTaskId"', '"async_launched"', '"resumedAgentId"', '"persistent"', '"task_id"', '<task-id>'];

interface ToolResult {
  id?: string; nextFireAt?: number; recurring?: boolean; maxAgeMs?: number;
  backgroundTaskId?: string; status?: string; agentId?: string; resumedAgentId?: string; taskId?: string; persistent?: boolean; task_id?: string;
}
interface HistoryRow {
  type?: string;
  timestamp?: string;
  message?: { content?: unknown };
  /** A call that failed is stored as text, and that can quote anything. */
  toolUseResult?: ToolResult | string;
}

/** The rows that contain a mark, in order. Only these are decoded, because a history can have a hundred megabytes. */
async function* markedRows(file: string): AsyncGenerator<{ row: HistoryRow; text: string }> {
  function* pick(data: Buffer): Generator<{ row: HistoryRow; text: string }> {
    const starts = new Set<number>();
    for (const mark of MARKS) {
      for (let at = data.indexOf(mark); at >= 0;) {
        starts.add(data.lastIndexOf(10, at) + 1);
        const end = data.indexOf(10, at);
        at = end < 0 ? -1 : data.indexOf(mark, end);
      }
    }
    for (const start of [...starts].sort((a, b) => a - b)) {
      const end = data.indexOf(10, start);
      const text = data.toString('utf8', start, end < 0 ? data.length : end);
      try { yield { row: JSON.parse(text), text }; } catch { /* the line is still being written */ }
    }
  }
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1 << 20 }) as AsyncIterable<Buffer>) {
    const data = Buffer.concat([rest, chunk]);
    const end = data.lastIndexOf(10) + 1;
    yield* pick(data.subarray(0, end));
    rest = data.subarray(end);
  }
  yield* pick(rest);
}

export interface OpenWork {
  /** When the last reminder or wake-up is due, or 0. */
  until: number;
  /** Background commands, agents and monitors that have not ended. */
  tasks: number;
  /** Has the last turn ended? One that paused at a usage limit goes on by itself at the reset. */
  finished: boolean;
}

const known = new Map<string, OpenWork & { mtimeMs: number }>();

/**
 * What a Claude conversation still has to do although its turn has ended. Reminders and background tasks live in its
 * running process, so a sleeping chat would miss them. An idle conversation does not change, so each one is read once.
 */
export async function openWork(file: string): Promise<OpenWork> {
  const { mtimeMs } = await fs.promises.stat(file);
  const before = known.get(file);
  if (before?.mtimeMs === mtimeMs) return before;
  const jobs = new Map<string, number>();
  const tasks = new Set<string>();
  for await (const { row, text } of markedRows(file)) {
    const at = Date.parse(row.timestamp ?? '') || mtimeMs;
    const told = row.toolUseResult;
    const result = typeof told === 'object' && told ? told : undefined;
    if (result?.id && result.nextFireAt) jobs.set(result.id, (result.recurring ? at + (result.maxAgeMs ?? MONTH) : result.nextFireAt) + LATE);
    const started = result?.backgroundTaskId ?? result?.resumedAgentId ?? (result?.status === 'async_launched' ? result.agentId : undefined)
      ?? (result?.persistent === undefined ? undefined : result.taskId);
    if (started) tasks.add(started);
    if (result?.task_id) tasks.delete(result.task_id); // stopped by the agent itself
    if (row.type === 'assistant') {
      for (const block of Array.isArray(row.message?.content) ? row.message.content as { type?: string; name?: string; input?: Record<string, unknown> }[] : []) {
        if (block?.type !== 'tool_use') continue;
        if (block.name === 'CronDelete') jobs.delete(String(block.input?.id));
        // A new wake-up replaces the previous one.
        if (block.name === 'ScheduleWakeup') jobs.set('wake-up', block.input?.stop ? 0 : at + (Number(block.input?.delaySeconds) || 3600) * 1000 + LATE);
      }
    } else if (told === undefined) {
      // A note with a status is the end of the tasks it names. Without one, a monitor only reports an event.
      for (const note of text.split('<task-notification>').slice(1).map(part => part.split('</task-notification>')[0])) {
        if (note.includes('<status>')) for (const [, id] of note.matchAll(/<task-id>([^<]+)</g)) tasks.delete(id);
      }
    }
  }
  const work = { mtimeMs, until: Math.max(0, ...jobs.values()), tasks: tasks.size, finished: claudeTurnFinished(file) };
  known.set(file, work);
  return work;
}
