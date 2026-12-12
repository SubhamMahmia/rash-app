'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ApplicationPermissions } = require('../desktop/application-permissions');
const app = { path: 'C:\\Apps\\Editor.exe', pid: 98765, started: '123' };
const other = { path: 'C:\\Apps\\Other.exe', pid: 98766, started: '124' };
const id = app.path.toLowerCase();
function fixture({ rows = [], failLoad = false, failSave = false, read } = {}) {
  let foreground = app, prompt = null, reads = 0, writes = 0, popup = false, errors = 0;
  const store = { load() { if (failLoad) throw Error(); return rows; }, save(value) { if (failSave) throw Error(); rows = value; } };
  const controller = new ApplicationPermissions({
    store, probe: async () => foreground, prompt: value => { prompt = value; },
    closePrompt() {}, ownPopupFocused: () => popup, ownProcess: pid => pid === process.pid || pid === 34567,
    onError: () => errors++,
    connectors: { [id]: { read: async current => { reads++; assert.equal(current.session,'98765:123'); return read ? read() : 'synthetic text'; } } }
  });
  return { controller, store, foreground(value) { foreground = value; }, popup(value) { popup = value; },
    get prompt() { return prompt; }, get reads() { return reads; }, get writes() { return writes; }, get errors() { return errors; },
    capture: () => controller.capture(id, value => { assert.equal(value,'synthetic text'); writes++; }) };
}
test('detection is off at startup; unapproved applications never invoke a reader', async () => {
  const f = fixture(); await f.controller.tick(); assert.equal(f.prompt,null); assert.equal(await f.capture(),false);
  f.controller.enable(true); await f.controller.tick(); assert.ok(f.prompt); assert.equal(await f.capture(),false); assert.equal(f.reads,0);
});
test('all four choices enforce distinct access and persistence', async () => {
  for (const mode of ['always_allow','never_allow','only_this_time','always_ask']) {
    const f=fixture(); f.controller.enable(true); await f.controller.tick();
    assert.equal(await f.controller.decide(f.prompt,mode),true);
    const allowed = ['always_allow','only_this_time'].includes(mode);
    assert.equal(await f.capture(),allowed); assert.equal(f.reads,allowed?1:0);
    f.foreground(other); await f.controller.tick(); f.foreground(app); await f.controller.tick();
    assert.equal(await f.capture(),mode==='always_allow');
    const restarted = new ApplicationPermissions({ store:f.store,probe:async()=>app,prompt(){} });
    restarted.enable(true); await restarted.tick();
    assert.equal(restarted.engine.allows(id,'text','98765:123'),mode==='always_allow');
  }
});
test('switch, termination, PID reuse and dismissal reject stale grants', async () => {
  for (const next of [other,null,{...app,started:'999'}]) {
    const f=fixture(); f.controller.enable(true); await f.controller.tick(); const request=f.prompt;
    f.foreground(next); assert.equal(await f.controller.decide(request,'always_allow'),false); assert.equal(f.reads,0);
  }
  const f=fixture();f.controller.enable(true);await f.controller.tick(); const p=f.prompt;
  await f.controller.decide(p,'dismiss');assert.equal(await f.controller.decide(p,'always_allow'),false);
});
test('popup focus preserves a pending choice but cannot authorize content reads', async () => {
  const f=fixture();f.controller.enable(true);await f.controller.tick();
  f.foreground({...app,pid:34567});f.popup(true);
  assert.equal(await f.controller.decide(f.prompt,'only_this_time'),true);
  assert.equal(await f.capture(),false);assert.equal(f.reads,0);
  f.foreground(app);assert.equal(await f.capture(),true);
});
test('pause while a probe is pending cannot reopen the prompt', async () => {
  let resolve, prompts=0;
  const c=new ApplicationPermissions({store:{load:()=>[],save(){}},probe:()=>new Promise(r=>{resolve=r;}),prompt:()=>prompts++});
  c.enable(true);const pending=c.tick();c.enable(false);resolve(app);await pending;assert.equal(prompts,0);
});
test('out-of-order foreground probes cannot restore an older identity', async () => {
  const resolutions=[];
  const c=new ApplicationPermissions({store:{load:()=>[],save(){}},probe:()=>new Promise(r=>resolutions.push(r)),prompt(){}});
  c.enable(true);
  const first=c.observe(),second=c.observe();
  resolutions[1](other);await second;
  resolutions[0](app);assert.equal(await first,null);
  assert.equal(c.engine.current.appId,other.path.toLowerCase());
});
test('switch or pause during a read discards in-flight content', async () => {
  for(const pause of [false,true]) {
    let resolve;
    const f=fixture({read:()=>new Promise(r=>{resolve=r;})});
    f.controller.enable(true);await f.controller.tick();await f.controller.decide(f.prompt,'always_allow');
    const pending=f.capture();await new Promise(setImmediate);
    if(pause)f.controller.enable(false);else f.foreground(other);
    resolve('synthetic text');assert.equal(await pending,false);assert.equal(f.writes,0);
  }
});
test('storage errors latch access off; invalid storage cannot crash initialization', async () => {
  for(const options of [{failLoad:true},{rows:null},{failSave:true}]) {
    const f=fixture(options);f.controller.enable(true);await f.controller.tick();
    if(f.prompt)assert.equal(await f.controller.decide(f.prompt,'always_allow'),false);
    assert.equal(f.controller.enable(true),false);assert.equal(await f.capture(),false);assert.equal(f.reads,0);
  }
});
test('reset deletes grants and pauses; missing connector cannot read', async () => {
  const f=fixture();f.controller.enable(true);await f.controller.tick();await f.controller.decide(f.prompt,'always_allow');
  assert.equal(f.controller.resetRules(),true);assert.equal(await f.capture(),false);assert.deepEqual(f.store.load(),[]);
  f.controller.enable(true);f.foreground(other);await f.controller.tick();await f.controller.decide(f.prompt,'always_allow');
  assert.equal(await f.controller.capture(other.path.toLowerCase(),()=>assert.fail('no connector')),false);
});
test('native runtime centers popup and restricts decisions to its own top-level frame', async () => {
  const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{EventEmitter}=require('node:events');
  let options,configuration,shown=0,closed=0,decisions=0;
  const handlers={}; const frame={url:require('node:url').pathToFileURL(path.resolve(__dirname,'../desktop/permission-popup.html')).href};
  class Window extends EventEmitter {
    constructor(value){super();options=value;this.webContents=new EventEmitter();this.webContents.mainFrame=frame;this.webContents.setWindowOpenHandler=()=>{};}
    loadFile(){return Promise.resolve();}isDestroyed(){return false;}isFocused(){return true;}show(){shown++;}close(){closed++;}
  }
  let instance;
  class Popup extends Window {constructor(value){super(value);instance=this;}}
  const modules={
    'node:path':path,'node:url':require('node:url'),
    './application-permissions':{ApplicationPermissions:class{constructor(value){configuration=value;}decide(){decisions++;return true;}}},
    './permission-engine':{encryptedRuleStore:()=>({})},'./windows-foreground':{readForeground:()=>null}
  };
  const context={require:id=>modules[id],module:{exports:{}},__dirname:path.resolve(__dirname,'../desktop'),process};
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../desktop/permission-runtime.js'),'utf8'),context);
  context.module.exports.createPermissionRuntime({app:{getPath:()=>'/synthetic'},BrowserWindow:Popup,
    ipcMain:{handle:(name,fn)=>handlers[name]=fn},safeStorage:{},dialog:{},screen:{getCursorScreenPoint:()=>({x:1,y:1}),getDisplayNearestPoint:()=>({workArea:{x:100,y:50,width:1200,height:900}})}});
  configuration.prompt({appId:id,scope:'text',token:1},false);
  assert.equal(options.x,420);assert.equal(options.y,185);assert.equal(options.webPreferences.nodeIntegration,false);assert.equal(options.webPreferences.sandbox,true);
  instance.emit('ready-to-show');assert.equal(shown,1);
  assert.equal(await handlers['rash-permission-choice']({sender:{}},'always_allow'),false);
  const event={sender:instance.webContents,senderFrame:frame};
  assert.equal(handlers['rash-permission-details'](event).appId,id);
  assert.equal(await handlers['rash-permission-choice'](event,'always_allow'),true);assert.equal(decisions,1);
  configuration.closePrompt();assert.equal(closed,1);
});
test('form submission asks before touching values; cancellation never collects them',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const source=fs.readFileSync(require('node:path').resolve(__dirname,'../extension/content.js'),'utf8');
  let reads=0, listener, sent=0;
  const node=()=>({children:[],appendChild(x){this.children.push(x);},setAttribute(){},addEventListener(_e,fn){this.click=fn;}});
  const context={pendingForm:null,consentEl:null,enabled:true,location:{href:'https://test/',hostname:'test'},
    el:node,shadow:{appendChild(){}},document:{addEventListener(_event,fn){listener=fn;}},isPrivateHost:()=>false,
    collectForm(){reads++;return [{label:'synthetic',value:'synthetic'}];},safeSend(){sent++;},setStatus(){}};
  context.closeConsent=()=>{context.pendingForm=null;};
  vm.runInNewContext(source.slice(source.indexOf('  function showConsent(form)'),source.indexOf('  // ---------- Smart form autofill')),context);
  const form={tagName:'FORM',isConnected:true};
  listener({target:form});assert.equal(reads,0);context.consentEl.children[1].children[2].click();assert.equal(reads,0);
  listener({target:form});context.consentEl.children[1].children[1].click();assert.equal(reads,1);assert.equal(sent,1);
});
