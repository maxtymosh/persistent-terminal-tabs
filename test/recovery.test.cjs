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
const ids = Array.from({length: 50}, (_, i) => String(i).padStart(8,'0') + '-tab');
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
async function start({live = [], adopted, auto = false, fail = false, closeToDrop = false} = {}) {
  const terminals = [], handlers = new Map(), warnings = [], killed = [];
  const control = {fail, answer:'Restore'};
  const hook = {dispose(){}};
  let close, tree;
  if (adopted) terminals.push({processId:Promise.resolve(42),dispose(){assert.fail('disposed adopted terminal')}});
  const vscode = {
    extensions:{getExtension:()=>undefined}, EventEmitter:class{event=()=>hook;fire(){}},
    TerminalExitReason:{Shutdown:1,Process:2,User:3}, StatusBarAlignment:{Right:1},
    TreeItem:class{}, ThemeIcon:class{constructor(id,color){this.id=id;this.color=color}},
    ThemeColor:class{constructor(id){this.id=id}}, MarkdownString:class{appendMarkdown(){}},
    TreeItemCollapsibleState:{None:0}, Uri:{file:fsPath=>({fsPath,scheme:'file'})},
    workspace:{workspaceFolders:[{uri:{scheme:'file',fsPath:key}}],getConfiguration:()=>({
      get:(k,def)=>({autoSuspendHours:0,openOnStartup:auto,autoRecapOnOpen:false,closeToDrop}[k] ?? def)})},
    commands:{registerCommand:(name,fn)=>{handlers.set(name,fn);return hook},executeCommand:async()=>{}},
    window:{terminals,createOutputChannel:()=>({appendLine(){},show(){}}),createStatusBarItem:()=>({show(){}}),
      createTreeView:(_,options)=>{tree=options.treeDataProvider;return{selection:[],onDidChangeSelection:()=>hook}},
      registerFileDecorationProvider:()=>hook,onDidOpenTerminal:()=>hook,onDidCloseTerminal:fn=>{close=fn;return hook},
      showInformationMessage(){},showWarningMessage:async msg=>{warnings.push(msg);return control.answer},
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
    listSessionsAsync:async()=>{
      if(control.fail) throw Error('timeout');
      return live.map(id=>({id:id.slice(0,8),attached:id===adopted,status:{state:'idle'},command:'zsh'}));
    },
    attachedClientSessionsAsync:async()=>new Map(adopted?[[42,adopted.slice(0,8)]]:[]),
    hasTranscript:()=>true,
    tmuxLaunch:id=>({shellPath:'tmux',shellArgs:['cold',id]}),
    tmuxAttach:id=>({shellPath:'tmux',shellArgs:['attach',id]})
  };
  global.setTimeout=(fn,ms)=>{if(ms===100)queueMicrotask(fn);return 1};
  global.setInterval=()=>1;
  Module._load=function(name,...args){
    if(name==='vscode')return vscode;
    if(name==='./tmux')return tmux;
    if(name==='./sessions')return {transcriptCwds:()=>new Map(),transcriptCwd:()=>home};
    if(name==='./codex-history')return {configureCodexHistory(){},refreshCodexThreads:async()=>{}};
    return load.call(this,name,...args);
  };
  delete require.cache[require.resolve('../out/extension')];
  const ext = require('../out/extension');
  await ext.activate({subscriptions:[]});
  return {terminals,warnings,killed,control,ext,
    icon:id=>tree.getTreeItem(row(id)).iconPath,
    call:(name,id)=>handlers.get('terminalTabs.'+name)(row(id)),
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
  for(const id of [b,c,f])assert.equal(next.icon(id).id,'circle-outline');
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
  assert.equal(host.terminals.length,0);
  host.control.answer='Restore';
  global.setTimeout=(fn,ms)=>{if(ms===100){host.ext.deactivate();queueMicrotask(fn)}return 1};
  await host.call('restorePrevious');
  assert.equal(host.terminals.length,1);
  assert.equal(read().wasOpen(ids[24]),true);
});
