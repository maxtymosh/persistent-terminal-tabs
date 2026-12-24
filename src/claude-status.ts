import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PaneProcess } from './working-status';

export type ClaudeStatus = 'busy' | 'idle' | 'waiting';

/** What Claude's native PID record proves about the exact foreground process in one PTT pane. */
export interface ClaudeNative {
  status?: ClaudeStatus;
  /** When Claude last changed to this status (ms), from the same verified record. */
  statusSince?: number;
  /** The conversation this process writes. Equals the PTT id only when the tab's `claude` wrapper pinned it;
   *  account launchers such as `claude-<name>` and `command claude` start an unpinned conversation. */
  sessionId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Claude's native registry also backs `claude agents --json`. Read only the
 * exact foreground PID's public JSON, never its adjacent authentication .key.
 * Status changes are event-driven, NOT heartbeats: a long tool/delegated task
 * can legitimately stay busy for hours. Identity, not file age, rejects stale data.
 */
export function claudeNative(
  owner: PaneProcess, tmuxName: string,
  configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'),
): ClaudeNative | undefined {
  if (!/^\d+$/.test(owner.pid) || !owner.startTime) return undefined;
  try {
    const file = path.join(configDir, 'sessions', `${owner.pid}.json`);
    if (fs.statSync(file).size > 64 * 1024) return undefined;
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    const status = validateClaudeStatus(record, owner, tmuxName);
    const sessionId = validateClaudeSessionId(record, owner, tmuxName);
    const since = Number(record.statusUpdatedAt);
    return status || sessionId ? { status, sessionId, ...(status && since > 0 && since <= Date.now() ? { statusSince: since } : {}) } : undefined;
  } catch { return undefined; } // absent/partial/unsupported registry: never retain cached blue or a guessed id
}

export function claudeStatus(
  owner: PaneProcess, tmuxName: string,
  configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'),
): ClaudeStatus | undefined {
  return claudeNative(owner, tmuxName, configDir)?.status;
}

/** The record belongs to this exact live interactive process in this exact PTT pane, or it proves nothing. */
function ownedRecord(value: unknown, owner: PaneProcess, tmuxName: string): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if (record.pid !== Number(owner.pid) || record.kind !== 'interactive' ||
      typeof record.sessionId !== 'string' || !record.sessionId ||
      !owner.startTime || typeof record.procStart !== 'string' ||
      record.procStart.trim().replace(/\s+/g, ' ') !== owner.startTime ||
      typeof record.tmux !== 'string' || record.tmux.split(':')[0] !== tmuxName) return undefined;
  return record;
}

export function validateClaudeStatus(value: unknown, owner: PaneProcess, tmuxName: string): ClaudeStatus | undefined {
  const record = ownedRecord(value, owner, tmuxName);
  return record?.status === 'busy' || record?.status === 'idle' || record?.status === 'waiting'
    ? record.status : undefined;
}

/** Exact conversation id of the verified process, unchanged. Only a canonical UUID qualifies: it names a file. */
export function validateClaudeSessionId(value: unknown, owner: PaneProcess, tmuxName: string): string | undefined {
  const sessionId = ownedRecord(value, owner, tmuxName)?.sessionId;
  return typeof sessionId === 'string' && UUID.test(sessionId) ? sessionId : undefined;
}
