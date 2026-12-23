const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const cp=require('node:child_process');

test('both recovery CLIs receive one literal prompt and a failed launch offers a quiet retry',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ptt-args-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  t.mock.method(os,'homedir',()=>tmp);
  // Use only the generated shell command. No server or real CLI is launched.
  const {tmuxLaunch,tmuxPath}=require('../out/tmux');
  if(!tmuxPath()){t.skip('tmux unavailable');return;}
  const shell=path.join(tmp,'shell');
  const provider=path.join(tmp,'provider');
  fs.writeFileSync(shell,'#!/bin/sh\nif [ "$1" = -i ]; then echo "$TT_RESUME_CMD" > "$HOME/retry"; exit 0; fi\nexec /bin/sh -c "$3"\n',{mode:0o700});
  fs.writeFileSync(provider,'#!/bin/sh\nprintf "%s\\n" "$@" > "$HOME/argv"\nexit 1\n',{mode:0o700});
  const old=process.env.SHELL;
  t.after(()=>{if(old===undefined)delete process.env.SHELL;else process.env.SHELL=old});
  process.env.SHELL=shell;
  const id='12345678-1234-4234-8234-123456789abc';
  const prompt="You were interrupted. Don't repeat $(echo shell) or $HOME.";
  for(const args of ['--resume {id}','resume {id}','resume {id} --no-daemon']){
    const spec={command:provider,resumeArgs:args,newArgs:'',recoveryPrompt:prompt};
    const launch=tmuxLaunch(id,tmp,spec,true);
    assert.ok(launch.shellArgs.includes('-A'));
    cp.execFileSync('/bin/sh',['-c',launch.shellArgs.at(-1)],{env:{HOME:tmp,PATH:'/usr/bin:/bin'}});
    const base=args.replace('{id}',id);
    assert.deepEqual(fs.readFileSync(path.join(tmp,'argv'),'utf8').trim().split('\n'),[...base.split(' '),prompt]);
    assert.equal(fs.readFileSync(path.join(tmp,'retry'),'utf8').trim(),provider+' '+base);
    assert.doesNotMatch(tmuxLaunch(id,tmp,spec,false).shellArgs.at(-1),/interrupted/);
  }
});
