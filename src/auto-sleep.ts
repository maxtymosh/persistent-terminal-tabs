import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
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

const TIMERS = ['"nextFireAt"', '"CronDelete"', '"ScheduleWakeup"'];
const MONTH = 30 * 24 * 60 * 60_000; // how long a recurring job lasts when Claude did not record it. Older versions kept it for a week
const LATE = 5 * 60_000; // a job can start a little after its time

async function mentions(file: string, words: string[]): Promise<boolean> {
  let tail = Buffer.alloc(0);
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1 << 20 }) as AsyncIterable<Buffer>) {
    const data = Buffer.concat([tail, chunk]);
    if (words.some(word => data.includes(word))) return true;
    tail = data.subarray(-32);
  }
  return false;
}

const readTimers = new Map<string, { mtimeMs: number; until: number }>();

/**
 * When the last reminder or wake-up of a Claude conversation is due, or 0. Claude keeps them inside its running
 * process, so a sleeping chat would miss them. An idle conversation does not change, so each one is read once.
 */
export async function timerUntil(file: string): Promise<number> {
  const { mtimeMs } = await fs.promises.stat(file);
  const known = readTimers.get(file);
  if (known?.mtimeMs === mtimeMs) return known.until;
  const jobs = new Map<string, number>();
  if (await mentions(file, TIMERS)) {
    for await (const line of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
      if (!TIMERS.some(word => line.includes(word))) continue;
      let row: {
        type?: string; timestamp?: string; message?: { content?: unknown };
        toolUseResult?: { id?: string; nextFireAt?: number; recurring?: boolean; maxAgeMs?: number };
      };
      try { row = JSON.parse(line); } catch { continue; }
      const at = Date.parse(row.timestamp ?? '') || mtimeMs;
      const job = row.toolUseResult;
      if (job?.id && job.nextFireAt) jobs.set(job.id, (job.recurring ? at + (job.maxAgeMs ?? MONTH) : job.nextFireAt) + LATE);
      if (row.type !== 'assistant' || !Array.isArray(row.message?.content)) continue;
      for (const block of row.message.content as { type?: string; name?: string; input?: Record<string, unknown> }[]) {
        if (block?.type !== 'tool_use') continue;
        if (block.name === 'CronDelete') jobs.delete(String(block.input?.id));
        // A new wake-up replaces the previous one.
        if (block.name === 'ScheduleWakeup') jobs.set('wake-up', block.input?.stop ? 0 : at + (Number(block.input?.delaySeconds) || 3600) * 1000 + LATE);
      }
    }
  }
  const until = Math.max(0, ...jobs.values());
  readTimers.set(file, { mtimeMs, until });
  return until;
}
