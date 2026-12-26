const {test} = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-recover-'));
const originalHome = os.homedir;
os.homedir = () => home;
const {StateStore, workspaceStatePath} = require('../out/state');
const ids = Array.from({length: 50}, (_, i) => String(i).padStart(8,'0') + '-1234-4234-8234-123456789abc');
const [a,b,c,d,e,f] = ids;
const key = path.join(home,'project');
const read = () => StateStore.forWorkspace(key);
const row = id => ({kind:'tab', id, group:'Test'});
function seed(count, openIds) {
  const sessionIds = ids.slice(0,count);
  new StateStore(workspaceStatePath(key),key,{
    groups:[{name:'Test',sessionIds}], openIds,
    sessions:Object.fromEntries(sessionIds.map(id => [id,{title:id, project:'test', cwd:home}]))
  }).save();
}

const load = Module._load;
const later = global.setTimeout;
const interval = global.setInterval;
test.after(() => {
  os.homedir = originalHome;
  Module._load = load;
  global.setTimeout = later;
  global.setInterval = interval;
  fs.rmSync(home,{recursive:true,force:true});
});

// Recreate the host module over the same on-disk slice, without deactivating the old one.
async function start({live = [], adopted, auto = false, fail = false, closeToDrop = false, suspendOnClose = false, settings = {}} = {}) {
  const terminals = [], handlers = new Map(), warnings = [], killed = [];
  const control = {fail, answer:'Restore', launches:[], timers:{}, screens:{}, files:{}, bindings:new Map(), infos:[], attachedTo:[]};
  const hook = {dispose(){}};
  let close, tree;
  if (adopted) terminals.push({processId:Promise.resolve(42),dispose(){assert.fail('disposed adopted terminal')}});
  const vscode = {
    extensions:{getExtension:()=>undefined}, EventEmitter:class{event=()=>hook;fire(){}},
    TerminalExitReason:{Shutdown:1,Process:2,User:3}, StatusBarAlignment:{Right:1},
    TreeItem:class{}, ThemeIcon:class{constructor(id,color){this.id=id;this.color=color}},
    ThemeColor:class{constructor(id){this.id=id}}, MarkdownString:class{constructor(value=''){this.value=value}appendMarkdown(text){this.value+=text}},
    TreeItemCollapsibleState:{None:0}, Uri:{file:fsPath=>({fsPath,scheme:'file'})},
    workspace:{workspaceFolders:[{uri:{scheme:'file',fsPath:key}}],getConfiguration:()=>({
      get:(k,def)=>({codexResumeArgs:control.args,autoSuspendHours:0,openOnStartup:auto,autoRecapOnOpen:false,closeToDrop,suspendOnClose,...settings}[k] ?? def)})},
    commands:{registerCommand:(name,fn)=>{handlers.set(name,fn);return hook},executeCommand:async()=>{}},
    window:{terminals,createOutputChannel:()=>({appendLine(){},show(){}}),createStatusBarItem:()=>({show(){}}),
      createTreeView:(_,options)=>{tree=options.treeDataProvider;return{selection:[],onDidChangeSelection:()=>hook}},
      registerFileDecorationProvider:()=>hook,onDidOpenTerminal:()=>hook,onDidCloseTerminal:fn=>{close=fn;return hook},
      showInformationMessage(text){control.infos.push(text)},showWarningMessage:async(msg,options)=>{
        warnings.push([msg,options?.detail].filter(Boolean).join(' '));control.modal=!!options?.modal;await control.asked?.();return control.answer},
      createTerminal(opts){
        const [action,id] = opts.shellArgs;
        if(control.failTab===id)throw Error('terminal unavailable');
        const t={action,id,opts,show(){vscode.window.activeTerminal=t;control.focus=id},dispose(){terminals.splice(terminals.indexOf(t),1)}};
        terminals.push(t);
        return t;
      }}
  };
  const tmux = {
    tmuxAvailable:()=>true, applyTmuxConf(){}, tmuxDiag:()=>'', killSession:id=>killed.push(id),
    listSessionsAsync:async(_,patient)=>{
      if(patient)control.patient=(control.patient??0)+1;
      control.readings=(control.readings??0)+1;
      if(control.fail) throw Error('timeout');
      const reading = live.map(chat=>typeof chat==='string'?chat:{...chat});
      if(control.duringReading){await null;control.duringReading()} // once the reading is under way
      else if(control.slow)await new Promise(setImmediate);
      return reading.map(chat=>typeof chat==='string'?{id:chat}:chat).filter(chat=>!killed.includes(chat.id.slice(0,8)))
        .map(({id,...rest})=>({id:id.slice(0,8),attached:id===adopted,status:{state:'idle'},command:'zsh',ramMB:0,activitySec:0,...rest}));
    },
    attachedClientSessionsAsync:async()=>new Map(adopted?[[42,adopted.slice(0,8)]]:[]),
    hasTranscript:id=>id!==control.missing,hasCodexSession:id=>id!==control.missing,
    tmuxLaunch:(id,cwd,spec,prior,note,resumeId)=>{
      control.launches.push({id,spec,resumeId});
      return {shellPath:'tmux',shellArgs:['cold',id,spec.recoveryPrompt,prior]};
    },
    captureScreen:async id=>control.screens[id] ?? '❯\u00a0\n────',
    tmuxAttach:id=>({shellPath:'tmux',shellArgs:['attach',id]})
  };
  global.setTimeout=(fn,ms)=>{if(ms===100||ms===5000)queueMicrotask(fn);control.timers[ms]=fn;return 1};
  global.setInterval=(fn,ms)=>{control.timers[`every ${ms}`]=fn;return 1};
  Module._load=function(name,...args){
    if(name==='vscode')return vscode;
    if(name==='./tmux')return tmux;
    if(name==='./sessions')return {transcriptCwds:()=>new Map(),transcriptCwd:()=>home,transcriptFile:id=>control.files[id]};
    if(name==='./auto-sleep'){const real=load.call(this,name,...args);return {...real,openWork:file=>{control.histories=(control.histories??0)+1;return control.reading=real.openWork(file)}}}
    if(name==='./codex-profile')return {...load.call(this,name,...args),probeCodexBindings:async()=>control.bindings};
    if(name==='./codex-history')return {configureCodexHistory(){},refreshCodexThreads:async()=>{},matchCodexScreen(){},cachedCodexThread(){}};
    return load.call(this,name,...args);
  };
  delete require.cache[require.resolve('../out/extension')];
  const ext = require('../out/extension');
  await ext.activate({subscriptions:[]});
  return {terminals,warnings,killed,control,ext,vscode,live,
    tip:id=>tree.getTreeItem(row(id)).tooltip,
    icon:id=>tree.getTreeItem(row(id)).iconPath,
    call:(name,id)=>handlers.get('terminalTabs.'+name)(row(id)),
    // One status poll, with everything it starts: reading a history takes longer than one turn of the event loop.
    poll:async()=>{
      await control.timers['every 8000']();
      for(let quiet=0;quiet<2;quiet++){const reading=control.reading;control.reading=undefined;if(reading)quiet=-1;await reading;await new Promise(setImmediate)}
    },
    exit:(id,reason)=>{const t=terminals.find(x=>x.id===id);t.dispose();t.exitStatus={reason,code:1};close(t)}};
}

test('abrupt loss persists open tabs before shutdown and excludes closed, suspended and idle rows',async()=>{
  seed(6);
  const host=await start();
  for(const id of [a,b,c,d,e])await host.call('openTab',id);
  host.exit(b,3);
  await host.call('suspendTab',c);
  host.exit(d,1);
  host.exit(e,2);
  assert.deepEqual(host.killed,[c]);
  assert.deepEqual(read().allIds().filter(id=>read().wasOpen(id)),[a,d,e]);
  assert.equal(StateStore.forWorkspace('different').wasOpen(a),false);
  const next=await start();
  for(const id of [a,d,e])assert.equal(next.icon(id).color.id,'charts.purple');
  for(const id of [b,f])assert.equal(next.icon(id).id,'circle-outline');
  assert.equal(path.basename(next.icon(c).fsPath),'sleep.svg');
  await next.call('openTab',a);
  await Promise.all([next.call('restorePrevious'),next.call('restorePrevious')]);
  assert.equal(next.control.focus,a,'restoring other chats cannot take input away from an open chat');
  assert.deepEqual(next.terminals.map(t=>t.id),[a,d,e]);
  assert.equal(next.terminals[1].opts.location.parentTerminal,next.terminals[0]);
  await next.call('restorePrevious');
  assert.equal(next.terminals.length,3);
});

test('adoption, surviving tmux and failed launches preserve the exact retry set',async()=>{
  seed(6,[e,c,b]);
  const host=await start({live:[a,b,d],adopted:a,fail:true});
  await host.call('restorePrevious');
  assert.equal(host.terminals.length,1);
  assert.equal(host.icon(c).color,undefined);
  host.control.fail=false;
  host.control.failTab=c;
  await host.call('restorePrevious');
  assert.deepEqual(host.terminals.slice(1).map(t=>[t.action,t.id]),[['attach',b],['cold',e]]);
  assert.equal(host.icon(c).color.id,'charts.purple');
  assert.equal(host.icon(d).color.id,'charts.yellow');
  host.control.failTab=undefined;
  await host.call('restorePrevious');
  assert.equal(host.terminals.at(-1).id,c);
  assert.equal(host.terminals.length,4);
  const adopted=await start({live:[a],adopted:a});
  assert.equal(read().wasOpen(a),true);
  assert.equal(adopted.terminals.length,1);
});

test('auto startup respects a tracked subset and an explicitly empty set',async()=>{
  seed(6,[a,d]);
  const host=await start({auto:true,closeToDrop:true});
  assert.deepEqual(host.terminals.map(t=>t.id),[a,d]);
  host.exit(a,2);
  host.exit(d,1);
  assert.equal(read().wasOpen(a),true);
  assert.equal(read().wasOpen(d),true);
  await host.call('suspendTab',a);
  await host.call('dropTab',d);
  const empty=await start({auto:true});
  assert.equal(empty.terminals.length,0);
  assert.equal(read().has(d),false);
});

test('large restore confirms only the pending set, respects cancellation and stops on shutdown',async()=>{
  seed(50,ids.slice(0,25));
  const host=await start({auto:true});
  host.control.answer='Cancel';
  await host.call('restorePrevious');
  assert.match(host.warnings[0],/25/);
  assert.equal(host.control.modal,true,'a notification would hide and leave everything waiting');
  assert.equal(host.terminals.length,0);
  host.control.answer='Restore';
  global.setTimeout=(fn,ms)=>{if(ms===100){host.ext.deactivate();queueMicrotask(fn)}return 1};
  await host.call('restorePrevious');
  assert.equal(host.terminals.length,1);
  assert.equal(read().wasOpen(ids[24]),true);
});

test('restore and continue prompts only newly resumed chats and can be repeated safely',async()=>{
  seed(6,[a,b,c,d]);
  const host=await start({live:[a,b],adopted:a,fail:true});
  await host.call('restoreAndContinue');
  assert.equal(host.terminals.length,1);
  host.control.fail=false;
  host.control.missing=d;
  await Promise.all([host.call('restoreAndContinue'),host.call('restoreAndContinue')]);
  await host.call('restoreAndContinue');
  assert.equal(host.terminals.length,4);
  assert.equal(host.terminals[1].action,'attach');
  const prompt=host.terminals[2].opts.shellArgs[2];
  assert.match(prompt,/You were interrupted/);
  assert.match(prompt,/reminders, check which ones still exist/);
  assert.match(prompt,/continue/i);
  assert.match(prompt,/approval/);
  assert.equal(host.terminals[3].opts.shellArgs[2],undefined);
  assert.equal(host.terminals[3].opts.shellArgs[3],false);
});

test('regular restore, startup and clicking a stopped chat do not submit work',async()=>{
  seed(3,[a,b,c]);
  const host=await start();
  await host.call('openTab',a);
  await host.call('restorePrevious');
  const startup=await start({auto:true});
  for(const h of [host,startup]){
    assert.equal(h.terminals.length,3);
    for(const t of h.terminals)assert.equal(t.opts.shellArgs[2],undefined);
  }
});

test('continue preserves bound Codex profiles, accepts --no-daemon and skips ambiguous templates',async()=>{
  const thread='cccccccc-1234-4234-8234-123456789abc';
  for (const args of ['resume {id}', 'resume {id} --no-daemon','resume --last','']){
    seed(2,[a,b]);
    const state=read();
    for(const id of [a,b])Object.assign(state.meta(id),{codexSessionId:thread,codexHome:home});
    state.save();
    const host=await start();
    host.control.args=args;
    await host.call('restoreAndContinue');
    const [first,second]=host.control.launches;
    assert.equal(first.resumeId,thread);
    assert.ok(first.spec.command.includes(home));
    assert.equal(!!first.spec.recoveryPrompt,args.includes('{id}'));
    assert.equal(second.spec.recoveryPrompt,undefined,'never prompt a duplicate conversation twice');
  }
});

test('large continuation requires its own choice and checks for shutdown between launches',async()=>{
  seed(50,ids.slice(0,25));
  const host=await start();
  await host.call('restoreAndContinue');
  assert.equal(host.terminals.length,0);
  assert.match(host.warnings[0],/^Ask 25 stopped chats to continue their work\? At most 6 work at the same time\./);
  assert.equal(host.control.modal,true);
  host.control.answer='Restore and Continue';
  global.setTimeout=(fn,ms)=>{if(ms===5000)host.ext.deactivate();queueMicrotask(fn);return 1};
  await host.call('restoreAndContinue');
  assert.equal(host.terminals.length,1);
});

const HOUR = 3600000;
const history = path.join(home,'chat.jsonl');
const answered = {type:'assistant',message:{stop_reason:'end_turn',content:[]}};
const running = id => ({type:'user',toolUseResult:{backgroundTaskId:id}});
const paused = {type:'system',subtype:'informational',content:'Usage limit reached · set to continue automatically at 3:50pm'};
const ended = id => ({type:'queue-operation',content:`<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>`});
let writes = 0;
function writeHistory(...rows) {
  const at = new Date(Date.now()-2*HOUR-1000*++writes); // never the same moment twice
  fs.writeFileSync(history,rows.map(row=>JSON.stringify(row)).join('\n'));
  fs.utimesSync(history,at,at);
}
const helpers = history.replace('.jsonl','');
function helperWrites() { fs.mkdirSync(path.join(helpers,'subagents'),{recursive:true}); fs.writeFileSync(path.join(helpers,'subagents','agent-1.jsonl'),'{}'); }
// VS Code outlives the recovery command. The test process needs a reason to do the same.
async function recover(host) {
  const alive=interval(()=>{},1000);
  try { await host.control.timers[6500](); } finally { clearInterval(alive); }
}
const opened = host => host.terminals.map(t=>t.id);
const prompted = host => host.control.launches.filter(l=>l.spec.recoveryPrompt).map(l=>l.id);
/** Run with the clock moved forward. */
async function after(ms, run) {
  const clock=Date.now;
  Date.now=()=>clock()+ms;
  try { return await run(); } finally { Date.now=clock; }
}

test('a few chats continue at a time and the others follow as these finish',async()=>{
  const [g,h]=ids.slice(6);
  seed(9,[a,b,c,d,e,f,g,h]);
  const live=[], host=await start({live,settings:{continueAtOnce:2}});
  await host.call('restoreAndContinue');
  assert.deepEqual(opened(host),[a,b]);
  assert.match(host.control.infos.at(-1),/^PTT asked 2 chat\(s\) to continue\. 6 more follow/);
  assert.equal(host.control.focus,a,'one of them comes into view');
  host.vscode.window.activeTerminal=undefined;
  assert.match(String(host.tip(c).value),/waits for its turn/);
  assert.equal(host.icon(c).color.id,'charts.purple');
  live.push({id:a,status:{state:'idle'}},{id:b,status:{state:'idle'}});
  await host.poll();
  assert.deepEqual(opened(host),[a,b],'an agent that has just started does not report its work yet');
  live[0].status={state:'working'};
  await after(2*60000,host.poll);
  assert.deepEqual(opened(host),[a,b,c],'one is done, so one follows');
  assert.equal(host.control.focus,a,'chats that follow by themselves do not come into view');
  live[1].status={state:'working'};
  await after(4*60000,host.poll);
  assert.deepEqual(opened(host),[a,b,c],'whoever works counts, also in chats the user started');
  // While the others wait, the user opens one and closes another.
  await host.call('openTab',d);
  await host.call('dropTab',e);
  live[0].status=live[1].status={state:'waiting'};
  live.push({id:c,unread:true});
  await after(4*60000,host.poll);
  assert.deepEqual(opened(host),[a,b,c,d],'nothing starts when the computer is too busy to look');
  await after(4*60000,()=>host.call('restoreAndContinue'));
  assert.equal(host.control.infos.at(-1),'3 chat(s) follow as soon as there is room.');
  live.pop();
  await after(4*60000,host.poll);
  assert.deepEqual(prompted(host),[a,b,c,f,g]);
  live[0].status=live[1].status={state:'working'};
  await after(20*60000,host.poll);
  assert.deepEqual(prompted(host),[a,b,c,f,g],'two still work');
  await after(25*60000,host.poll);
  assert.deepEqual(prompted(host),[a,b,c,f,g,h],'chats that work for long do not keep the last one waiting');
  await after(50*60000,host.poll);
  assert.equal(host.control.launches.length,7);
  assert.equal(host.control.launches.find(l=>l.id===d).spec.recoveryPrompt,undefined,'a click opens a waiting chat without a message');
});

test('a chat keeps its place while something it started still runs, or while a slow computer starts it',async()=>{
  seed(5,[a,b,c,d]);
  const chat={id:a,status:{state:'unknown'}}, live=[chat], host=await start({settings:{continueAtOnce:1}});
  await host.call('restoreAndContinue');
  host.live.push(...live);
  await after(9*60000,host.poll);
  assert.deepEqual(opened(host),[a],'PTT cannot read yet what it does');
  Object.assign(chat,{status:{state:'idle'},background:true});
  host.live.splice(0,1,chat);
  await after(9*60000,host.poll);
  assert.deepEqual(opened(host),[a],'its command runs');
  Object.assign(chat,{background:false,claudeSessionId:a});
  host.control.files[a]=history;
  writeHistory(running('b1'),answered);
  await after(9*60000,host.poll);
  assert.deepEqual(opened(host),[a],'its agent works');
  writeHistory(answered,paused);
  await after(9*60000,host.poll);
  assert.deepEqual(opened(host),[a],'it paused at its usage limit, and all such chats go on at the same moment');
  writeHistory({type:'assistant',isApiErrorMessage:true,message:{stop_reason:'stop_sequence',content:[]}});
  await after(9*60000,host.poll);
  assert.deepEqual(opened(host),[a],'it stopped on an error, and the next would probably fail too');
  writeHistory(running('b1'),ended('b1'),answered);
  helperWrites();
  await after(9*60000,async()=>{const now=new Date(Date.now());fs.utimesSync(path.join(helpers,'subagents','agent-1.jsonl'),now,now);await host.poll()});
  assert.deepEqual(opened(host),[a],'a helper agent without a record of its start still writes');
  fs.rmSync(helpers,{recursive:true,force:true});
  Object.assign(chat,{status:{state:'working'}});
  const read=host.control.histories;
  await after(9*60000,host.poll);
  assert.equal(host.control.histories,read,'the long history of a chat at work is not read for this');
  Object.assign(chat,{status:{state:'idle'}});
  await after(9*60000,host.poll);
  assert.deepEqual(opened(host),[a,b]);
  host.live.push({id:b,status:{state:'unknown'}});
  await after(18*60000,host.poll);
  assert.deepEqual(opened(host),[a,b]);
  await after(20*60000,host.poll);
  assert.deepEqual(opened(host),[a,b,c],'a state that never shows does not hold the place for ever');
});

test('an open question holds up neither the waiting chats nor late ones',async()=>{
  seed(20,ids.slice(0,18));
  const host=await start({settings:{continueAtOnce:1,recoveryCommand:'true'}});
  await recover(host);
  host.control.answer='Restore and Continue';
  await host.call('restoreAndContinue');
  assert.deepEqual(prompted(host),[a]);
  let answer;
  for(const command of ['restoreAndContinue','restorePrevious']){
    const before=host.terminals.length, late=ids[command==='restorePrevious'?16:17];
    host.control.asked=()=>new Promise(resolve=>{answer=resolve});
    const asking=host.call(command);
    while(!answer)await new Promise(setImmediate);
    host.live.push({id:late,status:{state:'idle'}});
    await after((command==='restorePrevious'?40:20)*60000,host.poll);
    assert.deepEqual(host.terminals.slice(before).map(t=>[t.action,t.id]).sort(),[['attach',late],['cold',command==='restorePrevious'?c:b]].sort());
    host.control.asked=undefined;
    host.control.answer='Cancel';
    answer();
    answer=undefined;
    await asking;
    assert.equal(host.terminals.length,before+2,'no means no');
  }
});

test('a chat keeps its turn when tmux stops answering while the histories are read',async()=>{
  seed(4,[a,b]);
  const host=await start({settings:{continueAtOnce:1}});
  await host.call('restoreAndContinue');
  host.live.push({id:a,status:{state:'idle'},claudeSessionId:a});
  writeHistory(answered);
  let once=true;
  host.control.files=new Proxy({},{get(){if(once){once=false;host.control.fail=true;void host.control.timers['every 8000']()}return history}});
  await after(2*60000,host.poll);
  assert.deepEqual(prompted(host),[a]);
  host.control.fail=false;
  await after(3*60000,host.poll);
  assert.deepEqual(prompted(host),[a,b]);
});

test('one more chat follows every 20 minutes while the others work for hours',async()=>{
  seed(8,ids.slice(0,8));
  const host=await start({settings:{continueAtOnce:2}});
  await host.call('restoreAndContinue');
  for(const [minute,chats] of [[19,2],[21,3],[40,3],[42,5],[63,6],[84,7]]){
    host.live.splice(0,host.live.length,...opened(host).map(id=>({id,status:{state:'working'}})));
    if(minute===42)await host.call('openTab',d); // the user does not wait for this one
    await after(minute*60000,host.poll);
    assert.equal(opened(host).length,chats,`after ${minute} minutes`);
  }
  assert.deepEqual(prompted(host),[a,b,c,e,f,ids[6]],'the chat that was opened by hand gets no message and takes no turn');
});

test('finished chats sleep instead of being asked, but a reminder that was still to come is work',async()=>{
  const reminder={type:'user',timestamp:new Date(Date.now()-3*HOUR).toISOString(),toolUseResult:{id:'a1',nextFireAt:Date.now()-HOUR}};
  // An agent that wrote after the last answer, without a record of its start.
  const beside=()=>{const at=new Date(Date.now()-HOUR);helperWrites();for(const file of [path.join(helpers,'subagents','agent-1.jsonl')])fs.utimesSync(file,at,at)};
  const cases=[[[answered],[b]],[[answered],[],{},beside],[[running('b1'),ended('b1'),answered],[b]],[[running('b1'),answered],[]],[[reminder,answered],[]],[[{type:'user',message:{content:'go on'}}],[]],[[answered],[],{keepAwake:true}]];
  for(const [rows,asleepNow,extra,prepare] of cases){
    seed(4,[a,b,c]);
    const state=read();
    Object.assign(state.meta(b),extra);
    state.save();
    const host=await start({live:[c]});
    writeHistory(...rows);
    fs.rmSync(helpers,{recursive:true,force:true});
    prepare?.();
    host.control.files[b]=history;
    await host.call('restoreAndContinue');
    assert.deepEqual(read().allIds().filter(id=>read().meta(id).sleeping),asleepNow);
    assert.deepEqual(prompted(host),asleepNow.length?[a]:[a,b]);
    assert.deepEqual(host.terminals.map(t=>t.action),asleepNow.length?['attach','cold']:['attach','cold','cold']);
    assert.equal(/1 finished chat/.test(host.control.infos.at(-1)),!!asleepNow.length);
  }
});

test('a finished Codex chat sleeps too, and one that is opened during the question stays open',async()=>{
  const thread='cccccccc-1234-4234-8234-123456789abc', profile=path.join(home,'codex'), dir=path.join(profile,'sessions','2026','12','25');
  fs.mkdirSync(dir,{recursive:true});
  const rows=[{type:'session_meta',payload:{id:thread}},{type:'event_msg',payload:{type:'task_started'}},{type:'event_msg',payload:{type:'task_complete'}}];
  fs.writeFileSync(path.join(dir,`rollout-2026-12-25T10-00-00-${thread}.jsonl`),rows.map(row=>JSON.stringify(row)).join('\n'));
  seed(16,ids.slice(0,15));
  const state=read();
  Object.assign(state.meta(a),{agent:'codex',codexSessionId:thread,codexHome:profile});
  state.save();
  const host=await start({settings:{continueAtOnce:1}});
  writeHistory(answered);
  host.control.files[b]=history;
  host.control.answer='Restore and Continue';
  host.control.asked=()=>host.call('openTab',b);
  await host.call('restoreAndContinue');
  assert.match(host.warnings[0],/^Ask 13 /);
  assert.deepEqual(read().allIds().filter(id=>read().meta(id).sleeping),[a]);
  assert.equal(read().wasOpen(b),true);
  assert.deepEqual(prompted(host),[c]);
});

test('no limit starts every stopped chat, and one that cannot open stays for a retry',async()=>{
  seed(9,ids.slice(0,9));
  const host=await start({settings:{continueAtOnce:0}});
  host.control.failTab=c;
  await host.call('restoreAndContinue');
  assert.equal(host.terminals.length,8);
  assert.deepEqual(host.warnings,['PTT could not open 1 tab(s). They remain saved for retry.']);
  assert.equal(host.icon(c).color.id,'charts.purple');
  host.control.failTab=undefined;
  await host.call('restoreAndContinue');
  assert.equal(prompted(host).at(-1),c);
});

test('a second tab bound to a live conversation is reopened quietly',async()=>{
  seed(3,[a,b]);
  const state=read();
  for(const id of [a,b])state.meta(id).claudeSessionId=c;
  state.save();
  const host=await start({live:[b]});
  await host.call('restoreAndContinue');
  assert.equal(host.control.launches.length,1);
  assert.equal(host.control.launches[0].resumeId,c);
  assert.equal(host.control.launches[0].spec.recoveryPrompt,undefined);
});


test('sleep survives restart, stays out of both restores and clears on a quiet wake',async()=>{
  seed(3,[a,b]);
  const host=await start();
  await host.call('suspendTab',b);
  const next=await start({auto:true});
  assert.deepEqual(next.terminals.map(t=>t.id),[a]);
  await next.call('restoreAndContinue');
  assert.equal(next.terminals.length,1);
  assert.equal(path.basename(next.icon(b).fsPath),'sleep.svg');
  assert.ok(fs.existsSync(next.icon(b).fsPath));
  assert.equal(next.icon(c).id,'circle-outline');
  next.control.failTab=b;
  assert.throws(()=>next.call('openTab',b),/terminal unavailable/);
  assert.equal(read().meta(b).sleeping,true);
  next.control.failTab=undefined;
  await next.call('openTab',b);
  assert.equal(next.control.launches.at(-1).spec.recoveryPrompt,undefined);
  assert.equal(read().wasOpen(b),true);
  assert.equal(read().meta(b).sleeping,undefined);
  assert.deepEqual(next.terminals.map(t=>t.id),[a,b]);
  assert.equal(next.icon(b).id,'circle-filled');
  const reboot=await start();
  assert.equal(reboot.icon(b).id,'warning');
  assert.equal(reboot.icon(b).color.id,'charts.purple');
});

test('a surviving tmux session takes precedence over a saved sleep marker',async()=>{
  seed(2,[a]);
  const host=await start();
  await host.call('suspendTab',a);
  const detached=await start({live:[a]});
  assert.equal(detached.icon(a).color.id,'charts.yellow');
  const adopted=await start({live:[a],adopted:a});
  assert.equal(adopted.icon(a).color.id,'charts.green');
  assert.equal(read().meta(a).sleeping,undefined);
  assert.equal(read().wasOpen(a),true);
});

test('suspend on user close sleeps the tab but a process exit remains interrupted',async()=>{
  seed(2);
  const host=await start({suspendOnClose:true});
  for(const id of [a,b])await host.call('openTab',id);
  host.exit(a,3);
  host.exit(b,2);
  assert.deepEqual(host.killed,[a]);
  const next=await start();
  assert.equal(path.basename(next.icon(a).fsPath),'sleep.svg');
  assert.equal(next.icon(b).id,'warning');
});

test('bulk suspension remembers only eligible detached tabs',async()=>{
  seed(3,[a,b]);
  const host=await start({live:[a,b],adopted:b});
  host.control.answer='Suspend & free RAM';
  await host.call('suspendClosed');
  assert.deepEqual(host.killed,[a.slice(0,8)]);
  const next=await start();
  assert.equal(path.basename(next.icon(a).fsPath),'sleep.svg');
  assert.equal(next.icon(b).id,'warning');
  assert.equal(next.icon(c).id,'circle-outline');
});

/* Automatic sleep */

const idleClaude = (id, extra={}) => ({id, agentCommand:'claude', agentPid:Number(id.slice(0,8))+100, claudeSessionId:id, idleSince:Date.now()-2*HOUR, background:false, ramMB:500, ...extra});
async function sleepHost(live, settings={autoSleepMinutes:60}, options={}) {
  writeHistory(answered);
  fs.rmSync(helpers,{recursive:true,force:true});
  const host=await start({live,settings,...options});
  for(const chat of live)host.control.files[chat.claudeSessionId]=history;
  host.sweep=()=>host.control.timers['every 60000']();
  return host;
}
const asleep = () => read().allIds().filter(id=>read().meta(id).sleeping);

test('an idle chat falls asleep with its tab kept, stays out of restore and wakes on a click',async()=>{
  seed(3);
  const host=await sleepHost([idleClaude(a),idleClaude(b)]);
  for(const id of [a,b])await host.call('openTab',id);
  host.vscode.window.activeTerminal=host.terminals[1];
  host.vscode.window.state={focused:false};
  await host.sweep();
  assert.deepEqual(host.killed,[a.slice(0,8)],'the selected chat stays awake');
  assert.deepEqual(asleep(),[a]);
  assert.equal(read().wasOpen(a),false);
  assert.deepEqual(host.terminals.map(t=>t.id),[b]);
  assert.equal(path.basename(host.icon(a).fsPath),'sleep.svg');
  await host.call('openTab',a);
  assert.equal(host.control.launches.at(-1).id,a);
  assert.equal(host.control.launches.at(-1).spec.recoveryPrompt,undefined);
  assert.deepEqual(asleep(),[]);
});

test('every doubt keeps a chat awake',async()=>{
  const recent=Date.now()-10*60000;
  const cases={
    'worked ten minutes ago':{idleSince:recent},
    'typed in ten minutes ago':{activitySec:recent/1000},
    'working':{status:{state:'working'}},
    'waiting for an answer':{status:{state:'waiting'}},
    'unknown state':{status:{state:'unknown'}},
    'runs a command in the background':{background:true},
    'processes unreadable':{background:undefined},
    'no exact conversation':{claudeSessionId:undefined},
    'another agent':{agentCommand:'grok'},
    'open in another window':{attached:true},
  };
  for(const [why,extra] of Object.entries(cases)){
    seed(2,[a]);
    const host=await sleepHost([idleClaude(a,extra)]);
    await host.sweep();
    assert.deepEqual(host.killed,[],why);
  }
  for(const [why,prepare] of Object.entries({
    'unsent text':host=>{host.control.screens[a]='❯\u00a0can we do\n────'},
    'history missing':host=>{host.control.files={}},
    'its helper agents still write':()=>helperWrites(),
    'an agent it started has not ended':()=>writeHistory(running('b1'),answered),
    'a reminder is set':()=>writeHistory({type:'user',toolUseResult:{id:'a1',nextFireAt:Date.now()+HOUR}},answered),
    'stopped at its usage limit':()=>writeHistory(answered,{...answered,isApiErrorMessage:true}),
    'paused at its usage limit':()=>writeHistory({type:'user',isMeta:true,message:{content:'[Usage limit reached; a short grace allowance remains'}},answered),
    'tmux did not answer':host=>{host.control.fail=true},
    'Keep Awake':host=>host.call('toggleKeepAwake',a),
  })){
    seed(2,[a]);
    const host=await sleepHost([idleClaude(a)]);
    await prepare(host);
    await host.sweep();
    assert.deepEqual(host.killed,[],why);
  }
  seed(2,[a]);
  const off=await sleepHost([idleClaude(a)],{});
  await off.sweep();
  assert.deepEqual(off.killed,[],'off by default');
});

test('notes Claude adds to an idle history do not keep the chat awake',async()=>{
  seed(2,[a]);
  const host=await sleepHost([idleClaude(a)]);
  fs.appendFileSync(history,'\n'+JSON.stringify({type:'pr-link',timestamp:new Date().toISOString()})+'\n'+JSON.stringify({type:'permission-mode'}));
  await host.sweep();
  assert.deepEqual(host.killed,[a.slice(0,8)]);
});

test('a chat that starts working while others are checked is left alone',async()=>{
  seed(2,[a,b]);
  const chats=[idleClaude(a),idleClaude(b)];
  const host=await sleepHost(chats);
  const files=host.control.files;
  host.control.files=new Proxy(files,{get(target,id){if(id===b)chats[0].status={state:'working'};return target[id]}});
  await host.sweep();
  assert.deepEqual(host.killed,[b.slice(0,8)]);
});

test('one chat that cannot be read does not keep the others awake',async()=>{
  seed(2,[a,b]);
  const host=await sleepHost([idleClaude(a),idleClaude(b)]);
  host.control.files=new Proxy({},{get(_,id){if(id===a)throw Error('unreadable');return history}});
  await host.sweep();
  assert.deepEqual(host.killed,[b.slice(0,8)]);
});

test('a chat that starts a command while others are checked is left alone',async()=>{
  seed(2,[a,b]);
  const chats=[idleClaude(a),idleClaude(b)], host=await sleepHost(chats);
  host.control.screens=new Proxy({},{get(_,id){if(id===b)chats[0].background=true}});
  await host.sweep();
  assert.deepEqual(host.killed,[b.slice(0,8)]);
});

test('a reading that another refresh discarded cannot stop a chat',async()=>{
  seed(3,[a,b]);
  const chats=[idleClaude(a),idleClaude(b)], host=await sleepHost(chats);
  for(const id of [a,b])await host.call('openTab',id);
  host.vscode.window.activeTerminal=undefined;
  // Both were judged safe. Then the user sends a prompt in one and closes the other while tmux is read again.
  host.control.screens=new Proxy({},{get(_,id){if(id===b){
    Object.assign(chats[0],{status:{state:'working'},idleSince:undefined,activitySec:Date.now()/1000});
    host.control.duringReading=()=>{Object.assign(host.control,{duringReading:undefined,slow:true});host.exit(b,3)};
  }}});
  await host.sweep();
  assert.ok(!host.killed.includes(a.slice(0,8)));
});

test('a chat the user opens or closes while the check runs is left alone',async()=>{
  seed(4,[a,b,c]);
  const host=await sleepHost([a,b,c].map(id=>idleClaude(id)));
  for(const id of [a,b])await host.call('openTab',id);
  host.vscode.window.activeTerminal=undefined;
  host.control.screens=new Proxy({},{get(_,id){if(id===c)host.control.duringReading=()=>{
    host.control.duringReading=undefined;
    host.exit(b,3);
    host.call('openTab',c);
    host.vscode.window.activeTerminal=undefined; // VS Code reports the new selection a moment later
  }}});
  await host.sweep();
  assert.deepEqual(host.killed,[a.slice(0,8)]);
});

test('putting idle chats to sleep by hand spares one that was touched after its check',async()=>{
  seed(3,[a,b]);
  const chats=[idleClaude(a),idleClaude(b)], host=await sleepHost(chats,{});
  host.control.screens=new Proxy({},{get(_,id){if(id===b)chats[0].activitySec=Date.now()/1000}});
  await host.call('sleepIdle');
  assert.deepEqual(host.killed,[b.slice(0,8)],'the draft typed in the first chat survives');
});

test('one check at a time: the automatic one is never doubled, and a check by hand waits for it',async()=>{
  seed(3,[a,b]);
  const host=await sleepHost([idleClaude(a),idleClaude(b,{idleSince:Date.now()-5*60000})]);
  host.control.slow=true;
  const first=host.sweep();
  await host.sweep();
  assert.equal(host.control.patient,1,'a slow check is not joined by a second one');
  await host.call('sleepIdle');
  await first;
  assert.deepEqual(host.killed,[a.slice(0,8),b.slice(0,8)]);
  assert.match(host.control.infos.at(-1),/^1 idle chat/,'the check by hand really looked');
});

test('the 12-hour rule for closed chats leaves working and waiting ones alone',async()=>{
  for(const [state,ends,extra] of [['working',0],['waiting',0],['idle',1],['unknown',1],['unknown',0,{unread:true,agentCommand:undefined,agentPid:undefined}]]){
    seed(2,[a]);
    const host=await sleepHost([idleClaude(a,{status:{state},activitySec:Date.now()/1000-13*3600,...extra})],{autoSuspendHours:12});
    await host.control.timers['every 1800000']();
    assert.equal(host.killed.length,ends,state+(extra?', because it could not be read':''));
  }
  const later={type:'user',timestamp:new Date().toISOString(),toolUseResult:{id:'r1',recurring:true,nextFireAt:Date.now()+HOUR}};
  for(const [why,prepare] of Object.entries({
    'a command runs':(_,chat)=>{chat.background=true},
    'an agent works':()=>writeHistory(running('b1'),answered),
    'a helper agent still writes':()=>helperWrites(),
    'it paused at its usage limit':()=>writeHistory(answered,paused),
    'a reminder is to come':()=>writeHistory(later,answered),
    'Keep Awake':host=>host.call('toggleKeepAwake',a),
    'used during the check':(host,chat)=>{host.control.files=new Proxy({},{get(){chat.activitySec=Date.now()/1000;return history}})},
  })){
    seed(2,[a]);
    const chat=idleClaude(a,{activitySec:Date.now()/1000-13*3600}), host=await sleepHost([chat],{autoSuspendHours:12});
    await prepare(host,chat);
    await host.control.timers['every 1800000']();
    assert.deepEqual(host.killed,[],why);
  }
});

test('split panes beside the selected chat stay while the window is in use',async()=>{
  seed(2);
  const host=await sleepHost([idleClaude(a),idleClaude(b)]);
  for(const id of [a,b])await host.call('openTab',id);
  host.vscode.window.activeTerminal=host.terminals[1];
  host.vscode.window.state={focused:true};
  await host.sweep();
  assert.deepEqual(host.killed,[]);
  host.vscode.window.state={focused:false};
  await host.sweep();
  assert.deepEqual(host.killed,[a.slice(0,8)]);
});

test('Codex sleeps only with the exact conversation it has open',async()=>{
  const thread='cccccccc-1234-4234-8234-123456789abc', codex={id:a,agentCommand:'codex',agentPid:7,background:false,activitySec:0};
  seed(2,[a]);
  const host=await sleepHost([codex]);
  const clock=Date.now;
  try {
    Date.now=()=>clock()+61*60000;
    await host.sweep();
    assert.deepEqual(host.killed,[],'its conversation could not be identified');
    host.control.bindings=new Map([[7,{id:thread,home,file:history}]]);
    writeHistory({type:'event_msg',payload:{type:'task_started'}});
    await host.sweep();
    assert.deepEqual(host.killed,[],'its last turn has not finished');
    writeHistory({type:'event_msg',payload:{type:'task_complete'}});
    fs.utimesSync(history,new Date(Date.now()),new Date(Date.now()));
    await host.sweep();
    assert.deepEqual(host.killed,[],'its history was written just now');
    writeHistory({type:'event_msg',payload:{type:'task_complete'}});
    await host.sweep();
  } finally { Date.now=clock; }
  assert.deepEqual(host.killed,[a.slice(0,8)]);
  assert.equal(read().meta(a).codexSessionId,thread);
  assert.equal(read().meta(a).codexHome,home);
});

test('idle chats can be put to sleep now, and Keep Awake is remembered',async()=>{
  seed(3,[a,b,c]);
  const host=await sleepHost([idleClaude(a,{idleSince:Date.now()-5*60000}),idleClaude(b),idleClaude(c,{status:{state:'working'}})],{});
  await host.call('toggleKeepAwake',b);
  await host.call('sleepIdle');
  assert.deepEqual(asleep(),[a]);
  assert.match(host.control.infos.at(-1),/^1 idle chat/);
  assert.equal(read().meta(b).keepAwake,true);
  await host.call('toggleKeepAwake',b);
  assert.equal(read().meta(b).keepAwake,undefined);
});

/* Automatic recovery */

test('after a restart the recovery command runs once, chats it started reconnect and the ones it lists sleep',async()=>{
  seed(5,[a,b,c,d]);
  const log=path.join(home,'recovered');
  fs.rmSync(log,{force:true});
  const live=[];
  process.env.VSCODE_IPC_HOOK='internal';
  const host=await start({live,settings:{recoveryCommand:`echo "$VSCODE_IPC_HOOK|$COLORTERM|$HOME" >> '${log}'; echo ${c}; echo ${e}; echo ${a}; echo failed ${d} no history`}});
  const wait=recover(host);
  live.push(a,b);
  await wait;
  delete process.env.VSCODE_IPC_HOOK;
  assert.match(fs.readFileSync(log,'utf8'),/^\|truecolor\|\/.+\n$/);
  assert.deepEqual(host.terminals.map(t=>[t.action,t.id]),[['attach',a],['attach',b]]);
  assert.deepEqual(asleep(),[c],'a running chat and a closed tab are not marked');
  assert.equal(host.icon(d).id,'warning','a chat that did not return stays marked as interrupted');
  assert.equal(host.warnings.length,0);
  await recover(host);
  assert.equal(fs.readFileSync(log,'utf8').split('\n').length,3,'the missing chat is offered again on the next start');
});

test('a window that reloads during a recovery waits for it instead of starting another',async()=>{
  const dir=path.join(home,'.terminal-tabs'), lock=path.join(dir,'recovery.lock'), again=path.join(home,'again');
  const settings={recoveryCommand:`touch '${again}'`};
  seed(3,[a,b]);
  const live=[], host=await start({live,settings});
  fs.rmSync(path.join(dir,'recovery.out'),{force:true}); // the run this window finds has only just begun
  fs.writeFileSync(lock,String(process.pid));
  let waits=0;
  global.setTimeout=(fn,ms)=>{
    if(ms===2000&&++waits===3){live.push(a);fs.writeFileSync(path.join(dir,'recovery.out'),b+'\n');fs.rmSync(lock)}
    queueMicrotask(fn);return 1;
  };
  await recover(host);
  assert.equal(fs.existsSync(again),false);
  assert.deepEqual(host.terminals.map(t=>[t.action,t.id]),[['attach',a]]);
  assert.deepEqual(asleep(),[b]);
  // A lock from before the last restart can name any other program.
  seed(2,[a]);
  const next=await start({settings});
  fs.writeFileSync(lock,String(process.pid));
  const old=new Date(Date.now()-os.uptime()*1000-60000);
  fs.utimesSync(lock,old,old);
  await recover(next);
  assert.equal(fs.existsSync(again),true);
  assert.equal(fs.existsSync(lock),false,'the command removes its own lock');
});

test('recovery needs a setting, lost chats and a readable tmux',async()=>{
  const log=path.join(home,'never'), settings={recoveryCommand:`touch '${log}'`};
  seed(2,[a]);
  await recover(await start({}));
  await recover(await start({live:[a],settings}));
  const busy=await start({fail:true,settings});
  global.setTimeout=fn=>{queueMicrotask(fn);return 1};
  await recover(busy);
  seed(2,[]);
  await recover(await start({settings}));
  assert.equal(fs.existsSync(log),false);
});

test('what the command prints counts at once, but not an unfinished line or an earlier run',async()=>{
  const dir=path.join(home,'.terminal-tabs'), output=path.join(dir,'recovery.out'), go=path.join(home,'go');
  fs.rmSync(go,{force:true});
  seed(5,[a,b,c]);
  const host=await start({settings:{recoveryCommand:`echo ${a}; printf ${b}; until [ -e '${go}' ]; do sleep 0.05; done; echo`}});
  fs.writeFileSync(output,c+'\n');
  const wait=recover(host);
  // A busy computer can need seconds to start a program, so this waits for as long as the whole test may take.
  while(!fs.existsSync(output)||!fs.readFileSync(output,'utf8').endsWith(b))await new Promise(r=>later(r,10));
  host.control.timers[2000]();
  await new Promise(setImmediate);
  assert.equal(fs.existsSync(path.join(dir,'recovery.lock')),true,'it still runs');
  assert.deepEqual(asleep(),[a]);
  assert.equal(path.basename(host.icon(a).fsPath),'sleep.svg');
  fs.writeFileSync(go,'');
  await wait;
  assert.deepEqual(asleep(),[a,b]);
  assert.equal(host.icon(c).id,'warning');
});

test('the marks are not lost when tmux is too busy to answer as the command ends',async()=>{
  const go=path.join(home,'go on');
  fs.rmSync(go,{force:true});
  seed(3,[a,b]);
  const live=[], host=await start({live,settings:{recoveryCommand:`until [ -e '${go}' ]; do sleep 0.05; done; echo ${a}`}});
  const wait=recover(host);
  while(!host.control.timers[2000])await new Promise(r=>later(r,5));
  host.control.fail=true;
  live.push(b);
  fs.writeFileSync(go,'');
  while(!host.control.timers[15000])await new Promise(r=>later(r,5));
  assert.deepEqual(asleep(),[]);
  fs.rmSync(path.join(home,'.terminal-tabs','recovery.out')); // another window starts a recovery of its own
  host.control.fail=false;
  host.control.timers[15000]();
  await wait;
  assert.deepEqual(asleep(),[a]);
  assert.deepEqual(host.terminals.map(t=>[t.action,t.id]),[['attach',b]]);
});

test('a chat that comes back after the command has ended connects by itself, and each is tried once',async()=>{
  seed(6,[a,b,c,d]);
  const live=[d], host=await start({live,settings:{recoveryCommand:'true'}});
  await recover(host);
  assert.deepEqual(host.terminals.map(t=>[t.action,t.id]),[['attach',d]],'one that was running without its terminal connects as well');
  await host.poll();
  assert.equal(host.terminals.length,1);
  live.push(b,e);
  await host.poll();
  assert.deepEqual(host.terminals.map(t=>[t.action,t.id]),[['attach',d],['attach',b]],'a tab that was closed stays closed');
  host.exit(b,3);
  await host.poll();
  assert.equal(host.terminals.length,1,'closed by the user, so it stays closed');
  host.control.failTab=c;
  live.push(c);
  for(let i=0;i<3;i++)await host.poll();
  assert.equal(host.warnings.length,1);
  host.control.failTab=undefined;
  await host.call('openTab',c);
  assert.ok(opened(host).includes(c));
  // Without a recovery command, chats that run without a terminal wait for a click, as before.
  seed(2,[a]);
  const plain=await start({live:[a]});
  await plain.poll();
  assert.equal(plain.terminals.length,0);
});

test('a window that starts without saved chats is watched from its first one on',async()=>{
  seed(0,[]);
  const host=await start({settings:{autoSleepMinutes:60}});
  const before=host.control.readings??0;
  await host.poll();
  await host.control.timers['every 60000']();
  await host.control.timers['every 1800000']();
  assert.equal(host.control.readings??0,before,'no saved chats, nothing to read');
  await host.call('newChat');
  await host.poll();
  assert.ok(host.control.readings>before);
});

test('a recovery command that fails leaves every chat marked as interrupted',async()=>{
  seed(2,[a,b]);
  const host=await start({settings:{recoveryCommand:'exit 3'}});
  await recover(host);
  assert.deepEqual(host.terminals,[]);
  for(const id of [a,b])assert.equal(host.icon(id).id,'warning');
});
