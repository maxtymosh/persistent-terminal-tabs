// Regression: a Claude chat started in a PTT tab with an account launcher (`claude-<name>`) or `command claude`
// bypasses the tab's pinning wrapper, so its conversation id is not the PTT id. ✨ used to report "No transcript
// found for this chat", "chat N" tabs never named themselves and a cold restore could not reopen that chat.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repo = path.join(__dirname, '..');
const run = (script, env = {}) => cp.spawnSync(process.execPath, ['-e', script],
  { cwd: repo, encoding: 'utf8', timeout: 30000, env: { ...process.env, ...env } });

test('the Claude PID record proves a conversation id only for the exact live pane process', t => {
  const { claudeNative, validateClaudeSessionId } = require('../out/claude-status');
  const owner = { pid: '47735', startTime: 'Sat Oct 31 04:01:24 2026' };
  const id = '133300a0-b437-42dc-a2d1-1df3daa9265d';
  const record = { pid: 47735, kind: 'interactive', sessionId: id, procStart: 'Sat Oct 31  04:01:24 2026 ',
    tmux: 'tt-5f41bd1d:@33.%33', status: 'idle' };
  const check = patch => validateClaudeSessionId({ ...record, ...patch }, owner, 'tt-5f41bd1d');
  assert.equal(check({}), id);
  for (const bad of ['actual-claude-session', '../../../etc/passwd', `${id}.jsonl`, `${id}/../x`, '*', '', 42]) {
    assert.equal(check({ sessionId: bad }), undefined, `rejects ${JSON.stringify(bad)}`);
  }
  assert.equal(check({ pid: 47736 }), undefined, 'another process');
  assert.equal(check({ procStart: 'Sat Oct 31 04:01:25 2026' }), undefined, 'a reused pid');
  assert.equal(check({ tmux: 'tt-00000000:@1.%1' }), undefined, 'another tab');
  assert.equal(check({ kind: 'print' }), undefined, 'a non-interactive helper');
  assert.equal(validateClaudeSessionId(null, owner, 'tt-5f41bd1d'), undefined);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-claude-native-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'sessions'));
  const file = path.join(dir, 'sessions', '47735.json');
  fs.writeFileSync(file, JSON.stringify(record));
  assert.deepEqual(claudeNative(owner, 'tt-5f41bd1d', dir), { status: 'idle', sessionId: id });
  fs.writeFileSync(file, JSON.stringify({ ...record, status: 'some-future-state' }));
  assert.deepEqual(claudeNative(owner, 'tt-5f41bd1d', dir), { status: undefined, sessionId: id },
    'identity does not depend on a known lifecycle status');
  const since = Date.now() - 60000;
  fs.writeFileSync(file, JSON.stringify({ ...record, statusUpdatedAt: since }));
  assert.equal(claudeNative(owner, 'tt-5f41bd1d', dir).statusSince, since);
  for (const bad of [Date.now() + 60000, 'yesterday', 0, null]) {
    fs.writeFileSync(file, JSON.stringify({ ...record, statusUpdatedAt: bad }));
    assert.equal(claudeNative(owner, 'tt-5f41bd1d', dir).statusSince, undefined, `no idle time from ${bad}`);
  }
  fs.writeFileSync(file, '{partial');
  assert.equal(claudeNative(owner, 'tt-5f41bd1d', dir), undefined);
});

test('a chat that moved into another folder reopens where Claude looks for it', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-moved-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const id = '133300a0-b437-42dc-a2d1-1df3daa9265d';
  const dir = path.join(home, '.claude', 'projects', '-work-shop');
  fs.mkdirSync(dir, { recursive: true });
  const folder = rows => {
    fs.writeFileSync(path.join(dir, `${id}.jsonl`), rows.map(cwd => JSON.stringify({ type: 'user', cwd })).join('\n'));
    const out = run(`const s = require('./out/sessions'); console.log(JSON.stringify([s.transcriptCwd('${id}'), s.transcriptCwds(['${id}']).get('${id}')]))`, { HOME: home });
    assert.equal(out.status, 0, out.stderr);
    return JSON.parse(out.stdout);
  };
  assert.deepEqual(folder(['/work/shop/theme', '/work/shop', '/work/other']), ['/work/shop', '/work/shop']);
  assert.deepEqual(folder(['/moved/shop', '/moved/other']), ['/moved/shop', '/moved/shop'], 'a renamed project keeps its first folder');
});

test('recap reads the bound Claude conversation; the PTT id alone still finds nothing (the reported failure)', () => {
  const r = run(String.raw`
    const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ptt-claude-recap-'));os.homedir=()=>tmp;
    const inputs=[],real=Module._load;
    Module._load=function(name,...args){
      if(name==='./recap-providers')return{generateWithFallback:async input=>{inputs.push(input);return{title:'Named',recap:'Recap',provider:'claude'}}};
      return real.call(this,name,...args);
    };
    const {transcriptFile,transcriptMtime,generateRecap}=require('./out/recaps');
    const ptt='e5d6f6ae-0000-4000-8000-000000000001',bound='58635217-88ff-45ae-8fba-907f3e4f84fb';
    const dir=path.join(tmp,'.claude','projects','-work-project');fs.mkdirSync(dir,{recursive:true});
    const file=path.join(dir,bound+'.jsonl');
    fs.writeFileSync(file,[{type:'user',cwd:tmp,message:{content:'BOUND-CHAT why do chat names fail'}},
      {type:'assistant',cwd:tmp,message:{content:[{type:'text',text:'looking'}]}}].map(r=>JSON.stringify(r)).join('\n')+'\n');
    (async()=>{try{
      const diagnostics=[];
      assert.equal(transcriptFile(ptt),undefined);
      assert.equal(await generateRecap(ptt,{onDiagnostic:m=>diagnostics.push(m)}),null);
      assert.deepEqual(diagnostics,['No transcript found for this chat']);
      assert.equal(transcriptFile(ptt,{claudeSessionId:bound}),file);
      assert.ok(transcriptMtime(ptt,{claudeSessionId:bound})>0);
      const recap=await generateRecap(ptt,{claudeSessionId:bound});
      assert.equal(recap.title,'Named');assert.equal(recap.source,'claude');assert.match(inputs[0],/BOUND-CHAT/);
      for(const bad of ['../../outside',bound+'/../x','*'])assert.equal(transcriptFile(ptt,{claudeSessionId:bad}),undefined,bad);
      fs.writeFileSync(path.join(dir,ptt+'.jsonl'),JSON.stringify({type:'user',message:{content:'OLDER-CHAT'}})+'\n');
      assert.equal(transcriptFile(ptt,{claudeSessionId:bound}),file,'an exact binding wins over an older PTT-id transcript');
      console.log('RECAP_CASES_COMPLETE');
    }finally{fs.rmSync(tmp,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});
  `);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /RECAP_CASES_COMPLETE/);
});

test('a tab restores and names the conversation observed live most recently; unknown keeps the old precedence', () => {
  const r = run(String.raw`
    const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ptt-claude-state-'));os.homedir=()=>tmp;
    try{
      const {StateStore,rememberClaudeLink,conversationKind,agentDisplayName}=require('./out/state');
      const X='58635217-88ff-45ae-8fba-907f3e4f84fb',codex='01a239b2-4276-72d3-be29-c3e12d10920a';
      const cases=[
        [{agent:'codex',codexSessionId:codex},'codex','Codex'],
        [{agent:'codex',codexSessionId:codex,claudeSessionId:X,activeAgent:'claude'},'claude','Claude'],
        [{agent:'codex',codexSessionId:codex,claudeSessionId:X,activeAgent:'codex'},'codex','Codex'],
        [{agent:'codex',codexSessionId:codex,claudeSessionId:X},'codex','Codex'],
        [{codexSessionId:codex,activeAgent:'claude'},'codex','Codex'],
        [{grokSessionId:'g',codexSessionId:codex},'grok','Grok'],
        [{grokSessionId:'g',codexSessionId:codex,activeAgent:'codex'},'codex','Codex'],
        [{agySessionId:'a',claudeSessionId:X,activeAgent:'claude'},'claude','Claude'],
        [{claudeSessionId:X},'claude','Claude'],
        [{},'claude','Claude'],
      ];
      for(const [m,kind,label] of cases){
        const meta={title:'t',project:'',cwd:tmp,...m};
        assert.equal(conversationKind(meta),kind,JSON.stringify(m));assert.equal(agentDisplayName(meta),label,JSON.stringify(m));
      }
      const tab='e5d6f6ae-tab',other='900e3413-tab',state=path.join(tmp,'slice.json');
      const legacy={groups:[{name:'Project',sessionIds:[tab,other]}],sessions:{
        [tab]:{title:'PTT',project:'',cwd:tmp,agent:'claude',titleLocked:true},[other]:{title:'chat 5',project:'',cwd:tmp}}};
      const stale=new StateStore(state,'test',JSON.parse(JSON.stringify(legacy)));stale.save();
      rememberClaudeLink(tab,X);rememberClaudeLink(other,'not-a-uuid');
      stale.save(); // an older extension host rewrites its stale slice on shutdown
      const reloaded=new StateStore(state,'test',JSON.parse(fs.readFileSync(state)));
      assert.equal(reloaded.meta(tab).claudeSessionId,X);assert.equal(reloaded.meta(tab).title,'PTT');
      assert.equal(reloaded.meta(other).claudeSessionId,undefined,'a malformed ledger id is never adopted');
      console.log('STATE_CASES_COMPLETE');
    }finally{fs.rmSync(tmp,{recursive:true,force:true})}
  `);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /STATE_CASES_COMPLETE/);
});

test('tmux snapshot exposes the verified Claude conversation, never one recorded for another pane', t => {
  const { listSessions, tmuxAvailable } = require('../out/tmux');
  if (!tmuxAvailable()) { t.skip('tmux unavailable'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptt-claude-snapshot-'));
  const original = cp.execFileSync, config = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  fs.mkdirSync(path.join(dir, 'sessions'));
  t.after(() => {
    cp.execFileSync = original;
    if (config === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = config;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const start = 'Sat Oct 31 04:01:24 2026', id = '133300a0-b437-42dc-a2d1-1df3daa9265d';
  const write = tmux => fs.writeFileSync(path.join(dir, 'sessions', '47735.json'), JSON.stringify({ pid: 47735,
    kind: 'interactive', sessionId: id, procStart: start, tmux, status: 'idle' }));
  cp.execFileSync = (file, args) => {
    if (file === 'ps') return `47202 1 47202 47735 ttys033 S 1024 ${start} /bin/zsh\n` +
      `47735 47202 47735 47735 ttys033 S+ 2048 ${start} /Users/test/.local/share/claude/versions/2.1.314\n`;
    if (args.includes('list-sessions')) return `tt-aa955f53|1|47202|2.1.314|123|/dev/ttys033|/project|✳ Claude Code\n`;
    return original(file, args);
  };
  write('tt-aa955f53:@33.%33');
  let [s] = listSessions();
  assert.equal(s.agentCommand, 'claude');
  assert.equal(s.claudeSessionId, id);
  assert.equal(s.claudeStatus, 'idle');
  write('tt-900e3413:@34.%34');
  [s] = listSessions();
  assert.equal(s.claudeSessionId, undefined);
  assert.equal(s.claudeStatus, undefined);
});

test('the tab claude wrapper resumes the bound chat, then the PTT-id chat, else pins a new one', t => {
  if (!fs.existsSync('/bin/zsh')) { t.skip('zsh unavailable'); return; }
  const r = run(String.raw`
    const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ptt-claude-rc-'));os.homedir=()=>tmp;
    try{
      const {tmuxLaunch}=require('./out/tmux');
      const ptt='aaaaaaaa-0000-4000-8000-00000000000a',bound='11111111-1111-4111-8111-111111111111';
      const launch=tmuxLaunch(ptt,tmp,{command:'claude',resumeArgs:'--resume {id}',newArgs:'--session-id {id}'},true,undefined,bound,'TT_CLAUDE_SESSION_ID="'+bound+'"');
      if(!launch)console.log('RC_SKIPPED_NO_TMUX');else{
      const script=launch.shellArgs.at(-1);
      assert.ok(script.includes('TT_SESSION_ID="'+ptt+'" TT_CLAUDE_SESSION_ID="'+bound+'"; claude --resume '+bound+';'),script);
      const bin=path.join(tmp,'bin');fs.mkdirSync(bin);
      fs.writeFileSync(path.join(bin,'claude'),'#!/bin/sh\necho "ARGS:$*"\n',{mode:0o755});
      const projects=path.join(tmp,'.claude','projects','-project');fs.mkdirSync(projects,{recursive:true});
      const rc=path.join(tmp,'.terminal-tabs','.zshrc');
      const claude=(env,...args)=>cp.execFileSync('/bin/zsh',['-f','-c','source "$1"; shift; claude "$@"','zsh',rc,...args],
        {encoding:'utf8',env:{PATH:bin+':/usr/bin:/bin',HOME:tmp,TT_SESSION_ID:ptt,...env}}).trim();
      assert.equal(claude({TT_CLAUDE_SESSION_ID:bound}),'ARGS:--session-id '+ptt,'nothing to resume yet');
      fs.writeFileSync(path.join(projects,ptt+'.jsonl'),'{}\n');
      assert.equal(claude({TT_CLAUDE_SESSION_ID:bound}),'ARGS:--resume '+ptt,'bound transcript missing: PTT-id chat');
      fs.writeFileSync(path.join(projects,bound+'.jsonl'),'{}\n');
      assert.equal(claude({TT_CLAUDE_SESSION_ID:bound}),'ARGS:--resume '+bound,'the bound chat is the latest one here');
      assert.equal(claude({TT_CLAUDE_SESSION_ID:bound},'--model','haiku'),'ARGS:--resume '+bound+' --model haiku');
      assert.equal(claude({TT_CLAUDE_SESSION_ID:bound},'--resume','other'),'ARGS:--resume other','explicit session flags pass through');
      assert.equal(claude({}),'ARGS:--resume '+ptt,'without a binding the PTT pin is unchanged');
      console.log('RC_CASES_COMPLETE');}
    }finally{fs.rmSync(tmp,{recursive:true,force:true})}
  `);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  if (/RC_SKIPPED_NO_TMUX/.test(r.stdout)) { t.skip('tmux unavailable'); return; }
  assert.match(r.stdout, /RC_CASES_COMPLETE/);
});

test('unpinned live Claude tabs are bound, named and cold-restored by their exact conversation', () => {
  const r = run(String.raw`
    const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),Module=require('node:module');
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ptt-claude-tabs-'));os.homedir=()=>tmp;
    const timers=[];global.setTimeout=(fn,ms)=>{timers.push({fn,ms});return 0};global.setInterval=()=>0;
    const project=path.join(tmp,'project'),older=path.join(tmp,'older-project');fs.mkdirSync(project);fs.mkdirSync(older);
    const projects=path.join(tmp,'.claude','projects','-project');fs.mkdirSync(projects,{recursive:true});
    const chat=(id,topic,cwd=project)=>fs.writeFileSync(path.join(projects,id+'.jsonl'),
      [{type:'user',cwd,sessionId:id,message:{content:'TOPIC-'+topic+' please help'}},{type:'assistant',cwd,message:{content:[{type:'text',text:'ok'}]}}]
        .map(r=>JSON.stringify(r)).join('\n')+'\n');
    // A: live claude-mitm chat X; its PTT id holds an OLDER chat. B: "chat 4", live chat Y. C: saved binding Z, not
    // running. D: live Claude without a verified record and no transcript. E: Codex tab now running Claude chat W.
    // F: Codex tab whose latest chat was Claude V, not running: activation restores it cold.
    const A='aaaaaaaa-0000-4000-8000-00000000000a',B='bbbbbbbb-0000-4000-8000-00000000000b',C='cccccccc-0000-4000-8000-00000000000c',
      D='dddddddd-0000-4000-8000-00000000000d',E='eeeeeeee-0000-4000-8000-00000000000e',F='ffffffff-0000-4000-8000-00000000000f';
    const X='11111111-1111-4111-8111-111111111111',Y='22222222-2222-4222-8222-222222222222',Z='33333333-3333-4333-8333-333333333333',
      W='44444444-4444-4444-8444-444444444444',V='55555555-5555-4555-8555-555555555555',codex='01a239b2-4276-72d3-be29-c3e12d10920a';
    chat(A,'OLD',older);chat(X,'X');chat(Y,'Y');chat(C,'COLD-OLD',older);chat(Z,'Z');chat(W,'W');chat(V,'V');
    const {StateStore,workspaceStatePath}=require('./out/state');
    new StateStore(workspaceStatePath(tmp),tmp,{groups:[{name:'Test',layout:'separate',sessionIds:[A,B,C,D,E,F]}],sessions:{
      [A]:{title:'Original',project:'',cwd:project,agent:'claude'},
      [B]:{title:'chat 4',project:'',cwd:project,agent:'claude'},
      [C]:{title:'Cold',project:'',cwd:tmp,agent:'claude',claudeSessionId:Z,activeAgent:'claude'},
      [D]:{title:'chat 9',project:'',cwd:project,agent:'claude'},
      [E]:{title:'PTT',project:'',cwd:project,agent:'codex',codexSessionId:codex,titleLocked:true},
      [F]:{title:'Earlier PTT',project:'',cwd:project,agent:'codex',codexSessionId:codex,claudeSessionId:V,activeAgent:'claude',titleLocked:true}}}).save();
    const meta=id=>StateStore.forWorkspace(tmp).meta(id);
    const live=(id,claudeSessionId)=>({id:id.slice(0,8),name:'tt-'+id.slice(0,8),attached:false,working:false,command:'2.1.314',
      title:'✳ Claude Code',agentCommand:'claude',agentPid:4000,claudeSessionId,claudeStatus:'idle',status:{state:'idle',source:'test'},ramMB:1,activitySec:1});
    let sessions=[live(A,X),live(B,Y),live(D,undefined),live(E,W)];
    const handlers=new Map(),d={dispose(){}},warnings=[],launches=[],inputs=[],terminals=[];
    const vscode={extensions:{getExtension:()=>undefined},EventEmitter:class{event=()=>d;fire(){}},
      TreeItem:class{constructor(label){this.label=label}},ThemeIcon:class{constructor(id,color){this.id=id;this.color=color}},
      ThemeColor:class{constructor(id){this.id=id}},MarkdownString:class{appendMarkdown(){}},TreeItemCollapsibleState:{None:0},
      TerminalExitReason:{Process:2,User:3},StatusBarAlignment:{Right:1},ProgressLocation:{Notification:15},
      Uri:{file:fsPath=>({fsPath,scheme:'file'}),parse:s=>({toString:()=>s})},
      workspace:{workspaceFolders:[{uri:{scheme:'file',fsPath:tmp}}],getConfiguration:()=>({get:(key,fallback)=>key==='autoSuspendHours'?0:fallback})},
      commands:{registerCommand:(id,fn)=>{handlers.set(id,fn);return d},executeCommand:async()=>{}},
      window:{terminals,createOutputChannel:()=>({appendLine(){},show(){}}),createStatusBarItem:()=>({show(){}}),
        createTreeView:()=>({selection:[],onDidChangeSelection:()=>d}),registerFileDecorationProvider:()=>d,
        onDidOpenTerminal:()=>d,onDidCloseTerminal:()=>d,showInformationMessage(){},
        showWarningMessage:async message=>{warnings.push(message);return undefined},
        withProgress:async(options,task)=>task({report(){}},{isCancellationRequested:false}),
        createTerminal:options=>{const t={name:options.name,options,processId:Promise.resolve(9000+terminals.length),show(){},sendText(){},dispose(){}};terminals.push(t);return t}}};
    const real=Module._load;
    Module._load=function(name,...args){
      if(name==='vscode')return vscode;
      if(name==='./codex-history')return{configureCodexHistory(){},refreshCodexThreads:async()=>{},matchCodexScreen:()=>undefined,
        cachedCodexThread:()=>undefined,codexConversation:async()=>{throw Error('no Codex app-server in tests')}};
      if(name==='./recap-providers')return{resolveCommand:command=>command,generateWithFallback:async input=>{
        inputs.push(input);const topic=input.match(/TOPIC-([A-Z-]+)/)?.[1];return{title:'Named '+topic,recap:'About '+topic,provider:'claude'}}};
      if(name==='./tmux')return{tmuxAvailable:()=>true,applyTmuxConf(){},killSession(){},listSessions:()=>sessions,listSessionsAsync:async()=>sessions,
        attachedClientSessionsAsync:async()=>new Map(),tmuxDiag:()=>'',
        hasTranscript:id=>fs.existsSync(path.join(projects,id+'.jsonl')),hasCodexSession:()=>false,hasGrokSession:()=>false,hasAgySession:()=>false,
        tmuxLaunch:(...args)=>{launches.push(args);return{shellPath:'tmux',shellArgs:['new-session','-s','tt-'+args[0].slice(0,8)]}},
        tmuxAttach:id=>({shellPath:'tmux',shellArgs:['attach-session','-t','tt-'+id.slice(0,8)]}),
        liveCodexThreadId:()=>undefined,liveAgyTranscript:()=>undefined,liveGrokTranscript:()=>undefined,liveCodexTranscript:()=>undefined};
      return real.call(this,name,...args);
    };
    async function settle(){for(let i=0;i<300;i++){const at=timers.findIndex(t=>t.ms===0);if(at>=0)timers.splice(at,1)[0].fn();await Promise.resolve()}}
    const tab=id=>({kind:'tab',id,group:'Test'});
    (async()=>{try{
      const ext=require('./out/extension');await ext.activate({subscriptions:[]});await settle();
      assert.equal(meta(A).claudeSessionId,X);assert.equal(meta(A).activeAgent,'claude');
      assert.equal(meta(B).claudeSessionId,Y);assert.equal(meta(E).claudeSessionId,W);
      assert.equal(meta(E).codexSessionId,codex,'the earlier Codex chat stays bound');
      assert.equal(meta(D).claudeSessionId,undefined,'no verified PID record: nothing is guessed');
      const links=JSON.parse(fs.readFileSync(path.join(tmp,'.terminal-tabs','claude-links.json'),'utf8'));
      assert.deepEqual(links,{[A]:X,[B]:Y,[E]:W});
      assert.equal(meta(B).title,'Named Y','a "chat N" tab names itself from its exact chat');assert.equal(meta(B).recap,'About Y');
      assert.equal(meta(C).cwd,project,'folder reconciled from the bound chat, not the older PTT-id transcript');

      const launchOf=id=>launches.find(launch=>launch[0]===id);
      assert.deepEqual(launches.map(launch=>launch[0]).sort(),[C,F],'live tabs attach; only saved chats cold-start');
      assert.deepEqual(launchOf(C).filter((_,i)=>i!==2&&i!==4),[C,project,true,Z,'TT_CLAUDE_SESSION_ID="'+Z+'"']);
      const f=launchOf(F);
      assert.deepEqual([f[1],f[2].command,f[2].resumeArgs,f[3],f[5],f[6]],[project,'claude','--resume {id}',true,V,'TT_CLAUDE_SESSION_ID="'+V+'"'],
        'a Codex tab whose latest chat was Claude restores that Claude chat');
      assert.match(terminals.find(t=>t.options.shellArgs.includes('tt-'+F.slice(0,8))).name,/^Claude · Earlier PTT/);
      assert.equal(meta(F).codexSessionId,codex,'the Codex binding is kept for later');

      const before=inputs.length;
      await handlers.get('terminalTabs.regenerateChat')(tab(A));
      assert.deepEqual(warnings,[]);assert.equal(meta(A).title,'Named X');
      assert.equal(inputs.length,before+1);assert.match(inputs.at(-1),/TOPIC-X/);
      assert.ok(!inputs.some(input=>input.includes('TOPIC-OLD')),'never the older chat under the PTT id');

      await handlers.get('terminalTabs.regenerateChat')(tab(D));
      assert.equal(warnings.length,1);assert.match(warnings[0],/No transcript found for this chat/);

      sessions=sessions.filter(s=>s.id!==E.slice(0,8)); // the Claude chat in the Codex tab exits
      await handlers.get('terminalTabs.regenerateChat')(tab(E));
      assert.equal(warnings.length,1);assert.equal(meta(E).recap,'About W','the latest chat is recapped after it exits');
      assert.equal(meta(E).title,'PTT','a hand-set name is kept');

      // VS Code closed C's terminal (tmux keeps nothing for it): opening it again cold-starts the bound chat and
      // refreshes its name from that chat.
      terminals.splice(terminals.findIndex(t=>t.options.shellArgs.includes('tt-'+C.slice(0,8))),1);
      await handlers.get('terminalTabs.openTab')(tab(C));await settle();
      assert.deepEqual(launches.filter(launch=>launch[0]===C).map(launch=>launch[5]),[Z,Z]);
      assert.equal(meta(C).title,'Named Z');assert.equal(meta(C).recap,'About Z');
      ext.deactivate();
      console.log('TAB_CASES_COMPLETE');
    }finally{fs.rmSync(tmp,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});
  `);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /TAB_CASES_COMPLETE/);
});
