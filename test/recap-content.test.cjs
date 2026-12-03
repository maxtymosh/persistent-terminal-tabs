const {test}=require('node:test');
const assert=require('node:assert/strict');
const history=require('../out/codex-history');
const providers=require('../out/recap-providers');
const {generateRecap}=require('../out/recaps');

test('image-first requests survive condensation while injected instructions stay excluded',async t=>{
 const originals={conversation:history.codexConversation,generate:providers.generateWithFallback};
 t.after(()=>{history.codexConversation=originals.conversation;providers.generateWithFallback=originals.generate});
 history.codexConversation=async id=>({thread:{id},messages:[
  {role:'user',text:'# AGENTS.md instructions\nSECRET-INSTRUCTION-SENTINEL'},
  {role:'user',text:'<image name="screenshot" path="/private/image.png">attachment</image> Fix chat naming and grey dots.'}
 ]});
 let prompt;
 providers.generateWithFallback=async input=>{prompt=input;return {title:'Chat naming',recap:'Fix naming and idle status.',provider:'claude'}};
 const result=await generateRecap('tab-id',{preferCodex:true,codexSessionId:'exact-thread'});
 assert.equal(result.codexSessionId,'exact-thread');
 assert.match(prompt,/User: Fix chat naming and grey dots\./);
 assert.ok(!prompt.includes('SECRET-INSTRUCTION-SENTINEL'));
 assert.ok(!prompt.includes('/private/image.png'));
});
