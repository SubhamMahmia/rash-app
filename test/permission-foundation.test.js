'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionEngine } = require('../desktop/permission-engine');
const { decodeForeground, readForeground } = require('../desktop/windows-foreground');
const app = {"path":"C:\\Program Files\\Example\\Example.exe","pid":101,"started":"12345"};
const other = {"path":"C:\\Tools\\Other.exe","pid":102,"started":"12346"};
const appId=app.path.toLowerCase(), otherId=other.path.toLowerCase();
function fixture(initial = []) {
  let disk=initial;
  const supported = {[appId]:['text','metadata'],[otherId]:['text']};
  const make = () => new PermissionEngine({supported,load:()=>disk,save:rows=>{disk=rows;}});
  const e=make();e.setEnabled(true);e.observe(app);
  return {e,make,session:'101:12345'};
}
test("default off and default deny", ()=>{const {make,session}=fixture();const e=make();e.observe(app);assert.equal(e.request('text'),null);assert.equal(e.allows(appId,'text',session),false);e.setEnabled(true);e.observe(app);assert.equal(e.allows(appId,'text',session),false);});
test("always allow persists by scope, with explicit enable after restart", ()=>{const {e,make,session}=fixture();assert.equal(e.decide(e.request('text'),'always_allow'),true);assert.equal(e.allows(appId,'text',session),true);assert.equal(e.allows(appId,'metadata',session),false);const restarted=make();assert.equal(restarted.allows(appId,'text',session),false);restarted.setEnabled(true);restarted.observe(app);assert.equal(restarted.allows(appId,'text',session),true);assert.equal(restarted.request('text'),null);});
test("never allow persists and does not prompt", ()=>{const {e,make,session}=fixture();e.decide(e.request('text'),'never_allow');const restarted=make();restarted.setEnabled(true);restarted.observe(app);assert.equal(restarted.request('text'),null);assert.equal(restarted.allows(appId,'text',session),false);});
test("temporary permission ends on app switch and is not saved", ()=>{const {e,make,session}=fixture();e.decide(e.request('text'),'only_this_time');assert.equal(e.allows(appId,'text',session),true);e.observe(other);e.observe(app);assert.equal(e.allows(appId,'text',session),false);const r=make();r.setEnabled(true);r.observe(app);assert.equal(r.allows(appId,'text',session),false);});
test("always ask is not consent; no repeat on same activation", ()=>{const {e,session}=fixture();e.decide(e.request('text'),'always_ask');assert.equal(e.allows(appId,'text',session),false);e.observe(app);assert.equal(e.request('text'),null);e.observe(other);e.observe(app);assert.ok(e.request('text'));});
test("dismiss and stale prompt deny", ()=>{const {e,session}=fixture();const p=e.request('text');e.decide(p,'dismiss');assert.equal(e.decide(p,'always_allow'),false);assert.equal(e.allows(appId,'text',session),false);e.observe(other);e.observe(app);const q=e.request('text');e.observe(other);e.observe(app);assert.equal(e.decide(q,'always_allow'),false);});
test("revocation and global pause stop decisions", ()=>{const {e,session}=fixture();e.decide(e.request('text'),'always_allow');e.setRule(appId,'text','never_allow');assert.equal(e.allows(appId,'text',session),false);e.setRule(appId,'text','always_allow');assert.equal(e.allows(appId,'text',session),true);e.setEnabled(false);assert.equal(e.allows(appId,'text',session),false);});
test("unsupported, inaccessible and terminated apps fail closed", ()=>{const {e,session}=fixture();e.decide(e.request('text'),'only_this_time');e.observe(null);assert.equal(e.allows(appId,'text',session),false);e.observe({path:'C:\\Unknown.exe',pid:9,started:'1'});assert.equal(e.request('text'),null);e.observe({...app,pid:103});assert.equal(e.allows(appId,'text',session),false);assert.equal(e.request('password'),null);});
test("storage failure disables current capture decisions", ()=>{const e=new PermissionEngine({supported:{[appId]:['text']},save:()=>{throw Error('disk');}});e.setEnabled(true);e.observe(app);assert.equal(e.decide(e.request('text'),'always_allow'),false);assert.equal(e.enabled,false);});
test("malformed identity and raw output denied", ()=>{assert.equal(decodeForeground('invalid'),null);assert.equal(decodeForeground(JSON.stringify({...app,path:'C:\\a\\..\\example.exe'})),null);assert.equal(decodeForeground(JSON.stringify({...app,pid:0})),null);assert.equal(decodeForeground(JSON.stringify(app)).pid,101);});
test("corrupt duplicate rule snapshot denies", ()=>{const row={appId,scope:'text',mode:'always_allow'};const {e,session}=fixture([row,row]);assert.equal(e.allows(appId,'text',session),false);});
test('Windows adapter uses fixed executable, no shell, and returns null on errors', async () => {
  const options = {platform:'win32',systemRoot:'C:\\Windows',ignorePid:999};
  const result = await readForeground({...options,execFile(exe,args,opts,cb){
    assert.equal(exe,'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.equal(opts.shell,false);assert.equal(opts.windowsHide,true);
    assert.ok(args.includes('-EncodedCommand'));
    cb(null,JSON.stringify(app));
  }});
  assert.deepEqual(result,app);
  assert.equal(await readForeground({...options,execFile(_e,_a,_o,cb){cb(Error('denied'));}}),null);
  assert.equal(await readForeground({platform:'linux'}),null);
});
