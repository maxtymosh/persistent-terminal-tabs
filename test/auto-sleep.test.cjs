const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {IdleClock, claudeTurnFinished, codexTurnFinished, inputIsEmpty, lastWrite, openWork} = require('../out/auto-sleep');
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

test('a reading that failed neither restarts the idle clock nor counts as proof', () => {
  const clock = new IdleClock();
  const unread = chat({agentPid:undefined, status:{state:'unknown'}, unread:true});
  clock.observe([chat()], 0);
  for (let at = 1; at < 60; at++) clock.observe([at % 2 ? unread : chat()], at * MIN);
  assert.equal(clock.minutes(chat(), 60 * MIN), 60, 'every second reading failed');
  assert.equal(clock.minutes(unread, 60 * MIN), -1, 'the failed reading itself never lets a chat sleep');
  clock.observe([chat({status:{state:'unknown'}})], 61 * MIN);
  assert.equal(clock.minutes(chat(), 62 * MIN), -1, 'a reading that worked and found no idle agent does');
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
    `${E}39m❯\u00a0${E}2myes, do the same for the rest${E}0m`,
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

test('the last write in a folder is the newest file at any level', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-write-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const put = (name, seconds) => { const file = path.join(dir, name); fs.mkdirSync(path.dirname(file), {recursive:true}); fs.writeFileSync(file, '{}'); fs.utimesSync(file, seconds, seconds); return file; };
  assert.equal(lastWrite(path.join(dir, 'missing')), 0);
  const file = put('chat.jsonl', 9000);
  assert.equal(lastWrite(file), 9000 * 1000);
  put('chat/tool-results/a.txt', 1000);
  put('chat/subagents/workflows/run/agent-1.jsonl', 5000);
  assert.equal(lastWrite(path.join(dir, 'chat')), 5000 * 1000);
});

test('nothing but the agent and its helpers may run in the pane', () => {
  // The pane's shell is 10 and starts a launcher, 11, which starts the agent, 12.
  const check = (name, ...rows) => {
    const processes = new Map([['10', '1', 'ttys1', 'Ss', '/bin/zsh'], ['11', '10', 'ttys1', 'S', 'sh'], ['12', '11', 'ttys1', 'S+', name], ...rows]
      .map(([pid, ppid, tty, state, command]) => [pid, {pid, ppid, tty, state, command}]));
    const children = new Map();
    for (const p of processes.values()) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p.pid]);
    return runsCommands('10', {name, process:processes.get('12')}, processes, children);
  };
  const helpers = [['20','12','ttys1','S','node'], ['21','20','ttys1','S','/opt/bin/python']];
  assert.equal(check('codex', ...helpers), false);
  assert.equal(check('codex', ...helpers, ['30','12','??','Ss','node']), true, 'a server Codex left running');
  assert.equal(check('codex', ...helpers, ['30','20','ttys9','Ss','/bin/zsh']), true);
  assert.equal(check('codex', ...helpers, ['30','12','??','Z','(node)']), false, 'it has already ended');
  assert.equal(check('claude', ...helpers, ['30','12','??','Ss','/bin/sh'], ['31','30','??','S','/opt/homebrew/bin/git']), false, 'Claude keeps a git reader for itself');
  assert.equal(check('claude', ...helpers, ['30','12','??','Ss','/bin/zsh'], ['31','30','??','S','sleep']), true);
  assert.equal(check('claude', ...helpers, ['30','10','ttys1','S','npm']), true, 'a job started from the shell before the agent');
  assert.equal(check('claude', ...helpers, ['30','10','ttys1','Z','(npm)']), false);
  assert.equal(check('claude', ...helpers, ['30','1','ttys2','Ss','/bin/zsh']), false, 'another pane is another chat');
});

test('a chat with a reminder still to come is not finished', async t => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-timer-')), 'chat.jsonl');
  t.after(() => fs.rmSync(path.dirname(file), {recursive:true, force:true}));
  const created = Date.UTC(2026, 11, 24, 17, 29), fires = Date.UTC(2026, 11, 27, 6, 17);
  const row = extra => JSON.stringify({timestamp:new Date(created).toISOString(), ...extra});
  // The shapes Claude Code 2.1.358 writes for CronCreate, CronDelete and ScheduleWakeup.
  const set = (id, nextFireAt, recurring = false, maxAgeMs) => row({type:'user', toolUseResult:{id, humanSchedule:'17 1 27 12 *', recurring, durable:false, nextFireAt, maxAgeMs}});
  const use = (name, input) => row({type:'assistant', message:{content:[{type:'tool_use', name, input}]}});
  const late = 5 * MIN;
  let written = 1000;
  const until = async (...rows) => {
    fs.writeFileSync(file, ['x'.repeat(1 << 20), ...rows].join('\n'));
    fs.utimesSync(file, ++written, written);
    return (await openWork(file)).until;
  };
  assert.equal(await until(), 0);
  assert.equal(await until(set('a1', fires)), fires + late);
  assert.equal(await until(set('a1', fires), use('CronDelete', {id:'a1'})), 0);
  assert.equal(await until(set('a1', created + 1000), use('CronDelete', {id:'a1'}), set('b2', fires)), fires + late, 'deleting one reminder does not cancel the next');
  assert.equal(await until(set('a1', created + 60000, true, 9 * 24 * 60 * MIN)), created + 9 * 24 * 60 * MIN + late, 'a recurring job lasts as long as Claude wrote down');
  assert.equal(await until(set('a1', created + 60000, true)), created + 30 * 24 * 60 * MIN + late, 'and a month when it wrote nothing');
  assert.equal(await until(use('ScheduleWakeup', {delaySeconds:1800})), created + 35 * MIN);
  assert.equal(await until(use('ScheduleWakeup', {delaySeconds:1800}), use('ScheduleWakeup', {stop:true})), 0);
  await until(set('a1', fires));
  fs.writeFileSync(file, 'the same moment, so it is not read again');
  fs.utimesSync(file, written, written);
  assert.equal((await openWork(file)).until, fires + late);
});

test('a background task is open until a note with a status names it', async t => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-tasks-')), 'chat.jsonl');
  t.after(() => fs.rmSync(path.dirname(file), {recursive:true, force:true}));
  let written = 1000;
  // The filler ends in the middle of the first row's reach, so rows also cross the borders between two reads.
  const open = async (...rows) => {
    fs.writeFileSync(file, [JSON.stringify({type:'user', message:{content:'x'.repeat((1 << 20) - 90)}}), ...rows.map(row => JSON.stringify(row))].join('\n') + '\n');
    fs.utimesSync(file, ++written, written);
    return (await openWork(file)).tasks;
  };
  // The shapes Claude Code 2.1.358 writes.
  const result = toolUseResult => ({type:'user', toolUseResult, message:{content:[{type:'tool_result', content:'…'}]}});
  const command = id => result({stdout:'', stderr:'', interrupted:false, isImage:false, noOutputExpected:false, backgroundTaskId:id});
  const agent = id => result({isAsync:true, status:'async_launched', agentId:id, description:'Review'});
  const text = (ids, status) => `<task-notification>\n${ids.map(id => `<task-id>${id}</task-id>`).join('\n')}\n${status ? `<status>${status}</status>\n` : ''}<summary>…</summary>\n</task-notification>`;
  const note = (...args) => ({type:'queue-operation', operation:'enqueue', content:text(...args)});
  assert.equal(await open(), 0);
  assert.equal(await open(command('b1'), agent('a1')), 2);
  assert.equal(await open(command('b1'), agent('a1'), note(['b1'], 'completed')), 1);
  assert.equal(await open(command('b1'), agent('a1'), note(['b1'], 'failed'), {type:'user', message:{content:text(['a1'], 'completed')}}), 0);
  assert.equal(await open(command('b1'), command('b2'), {type:'attachment', attachment:{prompt:text(['b1','b2','__orphan_summary__:shell'], 'stopped')}}), 0, 'they ended with an earlier process');
  const monitor = result({taskId:'m1', timeoutMs:1800000, persistent:false});
  assert.equal(await open(monitor, note(['m1'])), 1, 'an event is not the end');
  assert.equal(await open(monitor, note(['m1']), note(['m1'], 'completed')), 0);
  const stopped = result({message:'Successfully stopped task: a1', task_id:'a1', task_type:'local_agent'});
  assert.equal(await open(agent('a1'), stopped), 0);
  assert.equal(await open(agent('a1'), stopped, result({success:true, message:'Resuming agent a1', resumedAgentId:'a1'})), 1, 'the same agent works again');
  const quote = text(['b1'], 'completed');
  assert.equal(await open(command('b1'), {type:'assistant', message:{content:[{type:'text', text:quote}]}}, result({stdout:quote, stderr:''})), 1, 'a quoted note ends nothing');
  assert.equal(await open(command('b1'), result(`Error: Exit code 1\n${quote}`)), 1, 'nor does the text of a call that failed');
  assert.equal((await openWork(file)).finished, false);
  await open(command('b1'), {type:'assistant', message:{stop_reason:'end_turn', content:[]}});
  assert.equal((await openWork(file)).finished, true);
  fs.appendFileSync(file, '{"type":"queue-operation","content":"<task-notification>\\n<task-id>b1</task-id>');
  assert.equal((await openWork(file)).tasks, 1, 'a line that is still being written');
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
  const note = user('[Usage limit reached; a short grace allowance remains, then this turn is cut off without warning.', {isMeta:true});
  const image = user('[Image: original 390x3439]', {isMeta:true}), result = user([{type:'tool_result', content:'ok'}]);
  const reset = user('Your claude.ai usage limit has reset. Continue the task you were working on', {isMeta:true});
  assert.equal(claude(bot('tool_use'), note, bot('tool_use'), result, image, bot('end_turn')), false, 'paused at the limit, Claude continues by itself');
  assert.equal(claude(note, bot('end_turn'), reset, bot('tool_use'), result, bot('end_turn')), true, 'it has continued and finished');
  assert.equal(claude(note, bot('end_turn'), user('stop here'), bot('end_turn')), true, 'the user went on without waiting');
  const waits = {type:'system', subtype:'informational', content:'Usage limit reached · set to continue automatically at 3:50pm'};
  const goesOn = {type:'system', subtype:'informational', content:'Usage limit reset · Continuing automatically'};
  assert.equal(claude(bot('end_turn'), waits), false, "Claude's own line about the pause is enough");
  assert.equal(claude(bot('end_turn'), waits, goesOn, reset, bot('end_turn')), true);
  assert.equal(ends(claudeTurnFinished, {type:'system'}), false, 'nothing to go by');
  const codex = (...types) => ends(codexTurnFinished, ...types.map(p => ({type:'event_msg', payload:typeof p === 'string' ? {type:p} : p})), {type:'turn_context', payload:{cwd:'/'}});
  assert.equal(codex('task_started', 'task_complete'), true);
  assert.equal(codex('task_started', {type:'task_complete', error:'usage limit'}), false);
  assert.equal(codex('task_started', 'turn_aborted'), true);
  assert.equal(codex('task_complete', 'task_started'), false);
  assert.equal(codex(), false);
});

test('the screen is read only when the session has one pane', async t => {
  const cp = require('node:child_process'), original = cp.execFile;
  t.after(() => { cp.execFile = original; });
  let panes = '%1\n';
  cp.execFile = (file, args, options, done) => done(null, args.includes('list-panes') ? panes : 'the screen');
  delete require.cache[require.resolve('../out/tmux')];
  const {captureScreen} = require('../out/tmux');
  assert.equal(await captureScreen('aaaaaaaa'), 'the screen');
  panes = '%1\n%2\n';
  assert.equal(await captureScreen('aaaaaaaa'), '', 'a build could be running in the other pane');
  cp.execFile = (file, args, options, done) => done(new Error('no server'), '');
  assert.equal(await captureScreen('aaaaaaaa'), '');
});
