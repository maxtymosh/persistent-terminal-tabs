const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {IdleClock, claudeTurnFinished, codexTurnFinished, inputIsEmpty, lastWrite, timerUntil} = require('../out/auto-sleep');
const {runsCommands} = require('../out/working-status');

const E = '\u001b[';
const MIN = 60000;
const chat = (extra = {}) => ({id:'aaaaaaaa', agentPid:7, status:{state:'idle'}, activitySec:0, ...extra});

test('the idle clock restarts on work, a new process, a keypress and a disappearing chat', () => {
  const clock = new IdleClock();
  clock.observe([chat()], 0);
  assert.equal(clock.minutes(chat(), 60 * MIN), 60);
  assert.equal(clock.minutes(chat({activitySec:50 * 60}), 60 * MIN), 10, 'typing or scrolling counts as use');
  assert.equal(clock.minutes(chat({agentPid:8}), 60 * MIN), -1);
  clock.observe([chat({status:{state:'working'}})], 61 * MIN);
  assert.equal(clock.minutes(chat(), 62 * MIN), -1);
  for (const state of ['waiting','unknown']) {
    clock.observe([chat({status:{state}})], 63 * MIN);
    assert.equal(clock.minutes(chat(), 200 * MIN), -1);
  }
  clock.observe([chat()], 64 * MIN);
  clock.observe([], 65 * MIN);
  assert.equal(clock.minutes(chat(), 200 * MIN), -1);
});

test('a turn that starts and ends between two polls still restarts the clock', () => {
  const clock = new IdleClock();
  clock.observe([chat({idleSince:0.5 * MIN})], 1 * MIN);
  clock.observe([chat({idleSince:58 * MIN})], 59 * MIN);
  assert.equal(clock.minutes(chat(), 60 * MIN), 2);
});

test('only typed text counts as unsent, for real Claude and Codex input lines', () => {
  const empty = [
    `${E}39m❯\u00a0`,
    `${E}39m❯\u00a0${E}2mтак, роби аркуші до решти 16 уроків${E}0m`,
    `${E}1m${E}39m›${E}0m ${E}2mAsk Codex to do anything${E}0m`,
    `${E}1m›${E}0m${E}38;2;204;204;204m${E}48;2;52;53;54m ${E}2mAsk Codex to do anything${E}0m${E}38;2;204;204;204m`,
  ];
  for (const line of empty) assert.equal(inputIsEmpty(`history\n────\n${line}\n────`), true, line);
  const typed = [
    `${E}39m❯\u00a0can we do`,
    `${E}1m›${E}0m${E}38;2;204;204;204m${E}48;2;52;53;54m can we do${E}0m`,
    `${E}1;2m› ${E}0m${E}38;2;238;238;238m${E}48;2;68;68;68mimplement that${E}0m`,
  ];
  for (const line of typed) assert.equal(inputIsEmpty(`${line}\n footer`), false, line);
  assert.equal(inputIsEmpty('no input box on this screen'), false);
  assert.equal(inputIsEmpty(`${E}2m❯\u00a0${E}0m\n${E}2m────`), true, 'the prompt sign itself can be dim');
  assert.equal(inputIsEmpty(`❯ ${E}2ma long suggestion that\n  wraps${E}0m\n────`), true, 'dim carries over the line end');
  assert.equal(inputIsEmpty('❯\u00a0\n  second line of a draft\n────'), false);
  assert.equal(inputIsEmpty('❯ 1. Yes\n  2. No'), false, 'an open question is not an empty input box');
});

test('helper agents that still write keep their chat awake', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-write-')), file = path.join(dir, 'chat.jsonl');
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  fs.writeFileSync(file, '{}');
  fs.utimesSync(file, 1000, 1000);
  assert.equal(lastWrite(file), 1000 * 1000);
  fs.mkdirSync(path.join(dir, 'chat/subagents'), {recursive:true});
  const log = path.join(dir, 'chat/subagents/agent-1.jsonl');
  fs.writeFileSync(log, '{}');
  fs.utimesSync(log, 5000, 5000);
  assert.equal(lastWrite(file), 5000 * 1000);
});

test('commands run on another terminal than the agent and its helpers', () => {
  const check = (name, ...rows) => {
    const processes = new Map([['1', '0', 'ttys1', 'S', name], ...rows].map(([pid, ppid, tty, state, command]) => [pid, {pid, ppid, tty, state, command}]));
    const children = new Map();
    for (const p of processes.values()) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p.pid]);
    return runsCommands({name, process:processes.get('1')}, processes, children);
  };
  const helpers = [['2','1','ttys1','S','node'], ['3','2','ttys1','S','/opt/bin/python']];
  assert.equal(check('codex', ...helpers), false);
  assert.equal(check('codex', ...helpers, ['4','1','??','Ss','node']), true, 'a server Codex left running');
  assert.equal(check('codex', ...helpers, ['4','1','ttys9','Ss','/bin/zsh']), true);
  assert.equal(check('codex', ...helpers, ['4','1','??','Z','(node)']), false, 'it has already ended');
  assert.equal(check('claude', ...helpers, ['4','1','??','Ss','/bin/sh'], ['5','4','??','S','/opt/homebrew/bin/git']), false, 'Claude keeps a git reader for itself');
  assert.equal(check('claude', ...helpers, ['4','1','??','Ss','/bin/zsh'], ['5','4','??','S','sleep']), true);
});

test('a chat with a reminder still to come is not finished', async t => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-timer-')), 'chat.jsonl');
  t.after(() => fs.rmSync(path.dirname(file), {recursive:true, force:true}));
  const created = Date.UTC(2026, 11, 24, 17, 29), fires = Date.UTC(2026, 11, 27, 6, 17);
  const row = extra => JSON.stringify({timestamp:new Date(created).toISOString(), ...extra});
  // The shapes Claude Code 2.1.358 writes for CronCreate, CronDelete and ScheduleWakeup.
  const set = (id, nextFireAt, recurring = false) => row({type:'user', toolUseResult:{id, humanSchedule:'17 1 27 12 *', recurring, durable:false, nextFireAt}});
  const use = (name, input) => row({type:'assistant', message:{content:[{type:'tool_use', name, input}]}});
  let written = 1000;
  const until = async (...rows) => {
    fs.writeFileSync(file, ['x'.repeat(1 << 20), ...rows].join('\n'));
    fs.utimesSync(file, ++written, written);
    return timerUntil(file);
  };
  assert.equal(await until(), 0);
  assert.equal(await until(set('a1', fires)), fires);
  assert.equal(await until(set('a1', fires), use('CronDelete', {id:'a1'})), 0);
  assert.equal(await until(set('a1', created + 1000), use('CronDelete', {id:'a1'}), set('b2', fires)), fires, 'deleting one reminder does not cancel the next');
  assert.equal(await until(set('a1', created + 60000, true)), created + 7 * 24 * 60 * MIN, 'a recurring job lasts a week');
  assert.equal(await until(use('ScheduleWakeup', {delaySeconds:1800})), created + 35 * MIN);
  assert.equal(await until(use('ScheduleWakeup', {delaySeconds:1800}), use('ScheduleWakeup', {stop:true})), 0);
  await until(set('a1', fires));
  fs.writeFileSync(file, 'the same moment, so it is not read again');
  fs.utimesSync(file, written, written);
  assert.equal(await timerUntil(file), fires);
});

test('only a turn that ended properly is finished', t => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-turn-')), 'chat.jsonl');
  t.after(() => fs.rmSync(path.dirname(file), {recursive:true, force:true}));
  const ends = (check, ...rows) => { fs.writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); return check(file); };
  const user = (content, extra) => ({type:'user', message:{content}, ...extra});
  const bot = (stop_reason, extra) => ({type:'assistant', message:{stop_reason, content:[{type:'text', text:'…'}]}, ...extra});
  const claude = (...rows) => ends(claudeTurnFinished, user('publish the page'), ...rows);
  assert.equal(claude(bot('end_turn')), true);
  assert.equal(claude(bot('end_turn'), {type:'system'}, {type:'last-prompt'}), true, 'other records do not matter');
  assert.equal(claude(bot('stop_sequence', {isApiErrorMessage:true})), false, 'a usage limit: Claude continues by itself later');
  assert.equal(claude(), false, 'not answered yet');
  assert.equal(claude(bot('tool_use')), false);
  assert.equal(claude(bot('tool_use'), user([{type:'tool_result', content:'ok'}])), false);
  assert.equal(claude(bot('tool_use'), user([{type:'text', text:'[Request interrupted by user for tool use]'}])), true, 'stopped on purpose');
  assert.equal(claude(bot('end_turn'), user('<command-name>/usage</command-name>'), user('<local-command-stdout>…')), true);
  assert.equal(claude(bot('tool_use', {isSidechain:true}), bot('end_turn'), bot('tool_use', {isSidechain:true})), true);
  assert.equal(claude(bot('end_turn'), user('<task-notification>\nstopped before the previous session ended')), true);
  assert.equal(ends(claudeTurnFinished, {type:'system'}), false, 'nothing to go by');
  const codex = (...types) => ends(codexTurnFinished, ...types.map(p => ({type:'event_msg', payload:typeof p === 'string' ? {type:p} : p})), {type:'turn_context', payload:{cwd:'/'}});
  assert.equal(codex('task_started', 'task_complete'), true);
  assert.equal(codex('task_started', {type:'task_complete', error:'usage limit'}), false);
  assert.equal(codex('task_started', 'turn_aborted'), true);
  assert.equal(codex('task_complete', 'task_started'), false);
  assert.equal(codex(), false);
});
