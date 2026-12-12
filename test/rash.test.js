'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const http = require('node:http');
const Database = require('better-sqlite3');

const ROOT = path.join(__dirname, '..');
let fixture;
let base;
let child;
const outbound = [];
const modelCalls = [];

// Preload only in the synthetic server child. No sockets are opened for model requests.
function installMockFetch(Socket, gmailFixture) {
  Socket.prototype.connect = function () {
    process.send({ type: 'outbound', protocol: 'socket' });
    throw Error('unexpected outbound socket');
  };
  globalThis.fetch = async (url, options = {}) => {
    const target = new URL(url);
    if (gmailFixture && target.hostname === 'gmail.googleapis.com') {
      if (target.pathname.endsWith('/messages')) {
        const sender = target.searchParams.get('q');
        if (sender === 'in:inbox from:(Unavailable)') return new Response(null, {status:503});
        return Response.json({messages:sender === 'in:inbox from:(Clinic)' ? [{id:'fixture'}] : []});
      }
      return Response.json({payload:{headers:[{name:'Subject',value:'Dental appointment'},{name:'From',value:'Clinic'}]}});
    }
    if (target.origin !== 'http://127.0.0.1:11434') {
      process.send({ type: 'outbound', protocol: target.protocol });
      throw Error('unexpected external request');
    }
    if (target.pathname === '/api/generate') process.send({ type: 'model' });
    if (target.pathname === '/api/show') return Response.json({ model_info: {} });
    if (target.pathname !== '/api/generate') return new Response(null, { status:503 });
    const { prompt = '', stream } = JSON.parse(options.body);
    if (prompt.includes('page-context-fixture') && prompt.startsWith('Answer using only')) {
      return Response.json({response:'I could not find that.'});
    }
    if (prompt.includes('timeoutfixture')) {
      await new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once:true }));
    }
    const response = prompt.includes('emptyfixture') ? '' : prompt.includes('citationfixture') ? 'Invalid [99].' : 'Fixture answer [1].';
    if (!stream) return Response.json({ response });
    if (prompt.includes('brokenfixture')) return new Response('{"response":"partial"}\ninvalid\n');
    return new Response(JSON.stringify({ response, done:true }));
  };
}

function extensionId(dir) {
  let resolved = fs.realpathSync.native(dir);
  if (process.platform === 'win32' && /^[a-z]:/.test(resolved)) resolved = resolved[0].toUpperCase() + resolved.slice(1);
  const hex = crypto.createHash('sha256').update(Buffer.from(resolved, process.platform === 'win32' ? 'utf16le' : 'utf8')).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

async function desktopHarness(env = {}, companionSupport = false) {
  const { EventEmitter } = require('node:events');
  const app = new EventEmitter();
  const children = [], ports = [], urls = [], errors = [], notices = [], dataPaths = [];
  let quits = 0;
  const intervals=[],companionScripts=[],activity={state:'success',animated:false};
  const shortcuts = new Map(); let unregistered = false; let applicationMenu = null;
  Object.assign(app, { requestSingleInstanceLock: () => true, whenReady: () => Promise.resolve(),
    setLoginItemSettings() {}, getPath: () => '/synthetic', quit: () => quits++ });
  class Window {
    webContents = { setWindowOpenHandler() {} };
    constructor(){if(companionSupport)this.webContents.executeJavaScript=async code=>{if(code.startsWith('({state:'))return activity;companionScripts.push(code);};}
    loadURL(url) { urls.push(url); return Promise.resolve(); }
    isDestroyed() { return false; }
    focus() {}
  }
  const modules = {
    path,
    './permission-runtime': { createPermissionRuntime: () => ({ enable: value => value, reset() {}, stop() {} }) },
    electron: { app, BrowserWindow: Window,
      ipcMain: { handle() {} },
      globalShortcut: { register: (key, fn) => (shortcuts.set(key, fn), true), unregisterAll: () => { unregistered = true; shortcuts.clear(); } },
      Menu: { buildFromTemplate: template => template, setApplicationMenu: menu => { applicationMenu = menu; } },
      dialog: {
      showErrorBox: (...args) => errors.push(args),
      showMessageBox: async (_, options) => notices.push(options),
    }},
    child_process: { spawn(_, args, options) {
      const child = new EventEmitter();
      child.kill = () => { child.killed = true; };
      children.push(child);
      ports.push(Number(options.env.RASH_PORT));
      dataPaths.push(options.env.RASH_DB_PATH);
      return child;
    }},
  };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'desktop/main.js'), 'utf8'), {
    require: (id) => modules[id], process: { env, platform: 'win32' },
    __dirname: path.join(ROOT, 'desktop'), setTimeout: () => assert.fail('unexpected timer'),
    setInterval:fn=>{intervals.push(fn);return 1;},clearInterval(){},
  });
  await new Promise(setImmediate);
  return { app, children, ports, urls, errors, notices, dataPaths, intervals,companionScripts,activity,shortcuts,
    get applicationMenu() { return applicationMenu; }, get unregistered() { return unregistered; }, get quits() { return quits; } };
}

test('desktop uses the preferred port and waits for its own child before opening', async () => {
  const h = await desktopHarness({ RASH_PORT: '47853' });
  assert.deepEqual(h.ports, [47853]);
  h.app.emit('second-instance');
  h.children[0].emit('message', { type: 'rash-ready', port: 3000 });
  assert.deepEqual(h.urls, []);
  h.children[0].emit('message', { type: 'rash-ready', port: 47853 });
  h.app.emit('second-instance');
  assert.deepEqual(h.urls, Array(2).fill('http://127.0.0.1:47853/?desktop=1'));
  assert.equal(h.notices.length, 0);
});

test('desktop provides native menu and keyboard summon without loading another server', async () => {
  const h = await desktopHarness();
  assert.ok(h.applicationMenu.some(item => item.label === 'File'));
  const summon = h.shortcuts.get('CommandOrControl+Shift+Space');
  assert.equal(typeof summon, 'function');
  summon();
  assert.deepEqual(h.urls, []);
  h.children[0].emit('message', { type: 'rash-ready', port: 3000 });
  summon();
  assert.equal(h.urls.length, 1);
  assert.equal(h.ports.length, 1);
  h.app.emit('before-quit');
  assert.equal(h.unregistered, true);
});

test('desktop control center removes marketing entry and serves working navigation assets', async () => {
  const page = await fetch(base + '/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /id="view-app"/);
  assert.match(html, /src="desktop-shell.js"/);
  assert.match(html, /href="desktop-shell.css"/);
  assert.doesNotMatch(html, /id="view-landing"|Try RaSh locally|id="modal-auth"/);
  for (const [route, expected] of [
    ['/desktop-shell.js', 'rash-panel-websites'],
    ['/desktop-shell.css', 'rash-desktop-sidebar']
  ]) {
    const result = await fetch(base + route);
    assert.equal(result.status, 200, route);
    assert.match(await result.text(), new RegExp(expected));
  }
  const shell = fs.readFileSync(path.join(ROOT,'desktop-shell.js'),'utf8');
  assert.doesNotThrow(() => new Function(shell));
  for (const section of ['home','assistant','memory','applications','websites','files','privacy','settings'])
    assert.ok(shell.includes("['" + section + "'"), section);
});

test('desktop skips an occupied port, keeps its data path, and warns Chrome is disconnected', async () => {
  const h = await desktopHarness();
  h.children[0].emit('exit', 98);
  assert.deepEqual(h.ports, [3000, 43173]);
  h.children[0].emit('message', { type: 'rash-ready', port: 3000 });
  assert.deepEqual(h.urls, []);
  h.children[1].emit('message', { type: 'rash-ready', port: 43173 });
  h.app.emit('second-instance');
  assert.deepEqual(h.urls, Array(2).fill('http://127.0.0.1:43173/?desktop=1'));
  assert.equal(h.dataPaths[0], h.dataPaths[1]);
  assert.match(h.notices[0].message, /Chrome is not connected/);
  assert.equal(h.notices.length, 1);
  assert.equal(h.quits, 0);
});

test('desktop stops retrying when every supported port is occupied', async () => {
  const h = await desktopHarness();
  for (let i = 0; i < 3; i++) h.children[i].emit('exit', 98);
  assert.deepEqual(h.ports, [3000, 43173, 43174]);
  assert.deepEqual(h.urls, []);
  assert.equal(h.errors.length, 1);
  assert.equal(h.quits, 1);
});

async function json(pathname, options = {}) {
  const response = await fetch(base + pathname, options);
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch (_) { body = { raw: text }; }
  return { response, body };
}

function rawGet(pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ hostname: '127.0.0.1', port: fixture.port, path: pathname, method: 'GET', headers }, (response) => {
      response.resume();
      response.on('end', () => resolve(response));
    });
    request.on('error', reject);
    request.end();
  });
}

function db() { return new Database(fixture.dbPath, { readonly: true }); }

test.before(async () => {
  fixture = { dir: fs.mkdtempSync(path.join(os.tmpdir(), 'rash-test-')) };
  fixture.dbPath = path.join(fixture.dir, 'test.db');
  fixture.userData = path.join(fixture.dir, 'user-data');
  fs.mkdirSync(fixture.userData);
  fs.writeFileSync(path.join(fixture.userData, 'vault.pin'), crypto.randomUUID());
  const engine = await startFixtureServer(fixture.dbPath, fixture.userData);
  ({ child, port: fixture.port, base } = engine);
  fixture.extensionOrigin = `chrome-extension://${extensionId(path.join(ROOT, 'extension'))}`;
});

async function startFixtureServer(dbPath, userData, testMode = true, gmailFixture = false) {
  const listener = require('node:net').createServer();
  listener.listen(0, '127.0.0.1');
  await require('node:events').once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const preload = 'data:text/javascript,' + encodeURIComponent(
    "import { Socket } from 'node:net'; import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path'; os.homedir = () => process.env.RASH_USER_DATA_DIR;\n" +
    (gmailFixture ? `const read = fs.readFileSync; fs.readFileSync = function(file,...args) {
      if(file === path.join(os.homedir(),'gmail-credentials.json')) return JSON.stringify({installed:{client_id:'fixture',client_secret:'fixture'}});
      if(file === path.join(os.homedir(),'gmail-token.json')) return JSON.stringify({refresh_token:'fixture',access_token:'fixture',expiry:Date.now()+600000});
      return read.call(this,file,...args);
    };\n` : '') + '(' + installMockFetch.toString() + ')(Socket,' + gmailFixture + ')'
  );
  const child = spawn(process.execPath, ['--import', preload, path.join(ROOT, 'server.js')], {
    cwd: userData,
    env: { ...process.env, RASH_PORT: String(port), RASH_DB_PATH: dbPath,
      RASH_USER_DATA_DIR: userData, RASH_SETTINGS_PATH: path.join(userData, 'settings.json'),
      RASH_WHISPER_DIR: path.join(userData,'whisper-fixture'),
      OneDrive: '', OneDriveConsumer: '', RASH_TEST_MODE: testMode ? '1' : '0',
      RASH_DESKTOP: '1', RASH_ANSWER_TIMEOUT_MS: '200' },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  child.on('message', msg => {
    if (msg.type === 'outbound') outbound.push(msg.protocol);
    if (msg.type === 'model') modelCalls.push(true);
  });
  try {
    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(Error('fixture server did not report readiness')), 15000);
      child.once('error', err => { clearTimeout(deadline); reject(err); });
      child.once('exit', code => { clearTimeout(deadline); reject(Error('fixture exit ' + code + ': ' + stderr)); });
      child.on('message', msg => {
        if (msg.type === 'rash-ready' && msg.port === port) { clearTimeout(deadline); resolve(); }
      });
    });
    return { child, port, base: 'http://127.0.0.1:' + port };
  } catch (err) {
    child.kill();
    throw err;
  }
}

async function stopFixtureServer(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  const closed = require('node:events').once(proc, 'close', { signal: AbortSignal.timeout(5000) });
  proc.kill();
  await closed;
}

test('a fresh local Vault can create a PIN once, unlock, lock, and reopen after restart', async t => {
  const dir = fs.mkdtempSync(path.join(fixture.dir, 'new-vault-'));
  const pinFile = path.join(dir, 'vault.pin');
  const start = () => startFixtureServer(path.join(dir, 'fixture.db'), dir);
  let engine = await start();
  t.after(() => stopFixtureServer(engine.child));
  const post = (route, body, extra = {}) => fetch(engine.base + route, {
    method: 'POST', headers: { Origin: engine.base, 'Content-Type': 'application/json', ...extra },
    body: JSON.stringify(body)
  });
  const setup = (password, confirmation, headers) => post('/api/vault/setup', { password, confirmation }, headers);
  const status = async () => (await fetch(engine.base + '/api/vault/status')).json();
  const pin = '058394';

  await t.test('no PIN: setup offered and unlock refused', async () => {
    assert.deepEqual(await status(), { needsSetup: true });
    assert.equal((await post('/api/vault/unlock', { password: pin })).status, 503);
  });
  await t.test('create PIN validates length, digits, dashboard origin and confirmation', async () => {
    for (const bad of ['1717', '12345a', '1234567890123']) {
      assert.equal((await setup(bad, bad)).status, 400);
    }
    assert.equal((await setup(pin, pin, { Origin: fixture.extensionOrigin })).status, 403);
    const mismatch = await setup(pin, '123456');
    assert.equal(mismatch.status, 400);
    assert.match((await mismatch.json()).error, /do not match/);
    assert.equal(fs.existsSync(pinFile), false);
  });
  await t.test('successful setup persists once, even for simultaneous submissions', async () => {
    const results = await Promise.all([setup(pin, pin), setup(pin, pin)]);
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
    assert.deepEqual(await status(), { needsSetup: false });
    assert.match(fs.readFileSync(pinFile, 'utf8'), /^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}$/);
  });
  await t.test('correct PIN unlocks a record and locking revokes its token', async () => {
    const add = await post('/api/records', { form_name: 'Vault fixture', content: 'Fixture private text', is_sensitive: 1 });
    assert.equal(add.status, 200);
    assert.equal((await post('/api/vault/unlock', { password: '123456' })).status, 401);
    const unlock = await post('/api/vault/unlock', { password: pin });
    assert.equal(unlock.status, 200);
    const { token } = await unlock.json();
    const headers = { 'x-vault-token': token };
    const content = async () => {
      const rows = await (await fetch(engine.base + '/api/records', { headers })).json();
      return rows.find(r => r.form_name === 'Vault fixture').content;
    };
    assert.equal(await content(), 'Fixture private text');
    assert.equal((await post('/api/vault/lock', {}, headers)).status, 204);
    assert.match(await content(), /LOCKED CONTENT/);
  });
  await stopFixtureServer(engine.child);
  engine = await start();
  assert.deepEqual(await status(), { needsSetup: false });
  assert.equal((await setup('938271', '938271')).status, 409);
  assert.equal((await post('/api/vault/unlock', { password: pin })).status, 200);
});

test('an existing four-digit Vault PIN still unlocks and cannot be replaced through setup', async t => {
  const dir = fs.mkdtempSync(path.join(fixture.dir, 'legacy-vault-'));
  const file = path.join(dir, 'vault.pin');
  fs.writeFileSync(file, '1717\n');
  const engine = await startFixtureServer(path.join(dir, 'fixture.db'), dir);
  t.after(() => stopFixtureServer(engine.child));
  const headers = { Origin: engine.base, 'Content-Type': 'application/json' };
  assert.deepEqual(await (await fetch(engine.base + '/api/vault/status')).json(), { needsSetup: false });
  const setup = await fetch(engine.base + '/api/vault/setup', {
    method: 'POST', headers, body: JSON.stringify({ password: '123456', confirmation: '123456' })
  });
  assert.equal(setup.status, 409);
  const unlock = await fetch(engine.base + '/api/vault/unlock', {
    method: 'POST', headers, body: JSON.stringify({ password: '1717' })
  });
  assert.equal(unlock.status, 200);
  assert.ok((await unlock.json()).token);
  assert.equal(fs.readFileSync(file, 'utf8'), '1717\n');
});

test('clean packaging rejects a missing or corrupt OCR asset before server initialization', () => {
  const dir = fs.mkdtempSync(path.join(fixture.dir, 'provision-'));
  const entry = path.join(dir, 'server.js');
  fs.copyFileSync(path.join(ROOT, 'server.js'), entry);
  const provision = (...args) => require('node:child_process').spawnSync(process.execPath,
    [entry, '--provision-ocr', ...args], {cwd:dir, encoding:'utf8'});
  const missing = provision();
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Missing English OCR model/);
  const corrupt = path.join(dir,'not-a-model');
  fs.writeFileSync(corrupt,'synthetic');
  const invalid = provision(corrupt);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /checksum mismatch/);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['not-a-model','server.js']);
});

test('a second server on the occupied fixture port exits without announcing readiness', async () => {
  const other = fs.mkdtempSync(path.join(fixture.dir, 'conflict-'));
  const contender = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: other, env: { ...process.env, RASH_DESKTOP: '1', RASH_TEST_MODE: '1',
      RASH_DB_PATH: path.join(other, 'fixture.db'), RASH_USER_DATA_DIR: other, RASH_PORT: String(fixture.port) },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  });
  const messages = [];
  contender.on('message', msg => messages.push(msg));
  try {
    const [code] = await require('node:events').once(contender, 'exit', {signal: AbortSignal.timeout(15000)});
    assert.equal(code, 98);
    assert.deepEqual(messages, []);
  } finally { if (contender.exitCode === null) contender.kill(); }
});

test.after(async () => {
  await stopFixtureServer(child);
  if (fixture?.dir) fs.rmSync(fixture.dir, { recursive: true, force: true });
  assert.deepEqual(outbound, []);
});

test('disabled external integrations decline requests before transport', async () => {
  const dir = fs.mkdtempSync(path.join(fixture.dir, 'offline-home-'));
  fs.writeFileSync(path.join(dir, 'autofill-profile.json'), '{}');
  fs.writeFileSync(path.join(dir, 'public.txt'), 'Synthetic public text');
  fs.writeFileSync(path.join(dir, 'digest-settings.json'), JSON.stringify({ privacyVersion:1, approvedFolders:[dir], excludedFolders:[] }));
  const engine = await startFixtureServer(path.join(dir, 'fixture.db'), dir, false);
  try {
    for (const [method, url] of [['POST','/api/gmail/connect'],['GET','/api/gmail/recent'],['POST','/api/web-search']]) {
      assert.equal((await fetch(engine.base + url, {method})).status, 403, url);
    }
    assert.equal((await fetch(engine.base + '/api/digest/generate', {method:'POST'})).status, 200);
    const deadline = Date.now() + 10000;
    while (!(await (await fetch(engine.base + '/api/files/status')).json()).last_scan) {
      assert.ok(Date.now() < deadline, 'synthetic home scan timed out');
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    for (const [file, status] of [['public.txt',200],['autofill-profile.json',404]]) {
      const response = await fetch(engine.base + '/api/read-file', { method:'POST',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({path:path.join(dir, file)}) });
      assert.equal(response.status, status, file);
    }
  } finally { await stopFixtureServer(engine.child); }
  assert.deepEqual(outbound,[]);
});

test('Gmail sender search distinguishes a match, empty inbox results and a provider failure', async () => {
  const dir = fs.mkdtempSync(path.join(fixture.dir,'gmail-fixture-'));
  const engine = await startFixtureServer(path.join(dir,'test.db'),dir,false,true);
  try {
    const settings = await fetch(engine.base+'/api/digest/settings',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({gmailEnabled:true, confirmed:true})});
    assert.equal(settings.status,200);
    const recent = async from => (await fetch(engine.base+'/api/gmail/recent?from='+from)).json();
    assert.equal((await recent('Clinic')).emails[0].subject,'Dental appointment');
    assert.deepEqual((await recent('Unknown')).emails,[]);
    assert.equal((await recent('Unavailable')).found,false);
  } finally { await stopFixtureServer(engine.child); }
});

test('synthetic form filters secrets before value access and fills only with current consent', async () => {
  const script = fs.readFileSync(path.join(ROOT,'extension/content.js'),'utf8');
  function section(from,to) {
    const start = script.indexOf(from), end = script.indexOf(to,start);
    assert.ok(start >= 0 && end > start);
    return script.slice(start,end);
  }
  const buttons = {};
  const document = {createElement: () => ({ style:{}, remove(){}, attachShadow: () => ({
    querySelector: selector => buttons[selector] ||= {addEventListener(event,fn){ this[event]=fn; },remove(){}}
  })})};
  const form = { elements:[], parentNode:{insertBefore(){}}, getAttribute:()=>'', querySelector:() => null };
  const sandbox = {document, THEME_CSS:'', FONT_STACK:'', enabled:true, location:{hostname:'example.test'},
    privacySettings:async()=>({autofillEnabled:true}), isPrivateHost:()=>false, isSensitiveUrl:()=>false, setTimeout(){}, Event, HTMLInputElement:class {}};
  require('node:vm').runInNewContext([
    section('  function scrubSensitive','  let enabled'),
    section('  const SECRET_FIELD','  function closeConsent'),
    section('  const AUTOFILL_DOB_MONTHS','  function scanFormsForAutofill')
  ].join('\n'),sandbox);
  function field(name,type='text',value='') {
    const f = {name,type,value,form,tagName:'INPUT',offsetWidth:20,getAttribute:()=>'',dispatchEvent(){}};
    form.elements.push(f);
    return f;
  }
  for (const name of ['password','OTP','card number','CVV','PIN']) {
    const f = field(name,name === 'password' ? name : 'text');
    Object.defineProperty(f,'value',{get(){assert.fail('secret field value read');}});
  }
  const email = field('email','email'), phone = field('phone','tel'), city = field('city','text','Original');
  field('note','text','code 123456 and 4111 1111 1111 1111');
  assert.equal(sandbox.collectForm(form).find(f=>f.label==='note').value,'code [removed] and [removed]');
  assert.equal(sandbox.planFormAutofill(form,{email:'invalid',phone:'invalid'}).length,0);
  for (const phone of ['1------', '4111111111111111']) {
    assert.equal(sandbox.planFormAutofill(form, {phone}).length, 0);
  }
  const plan = sandbox.planFormAutofill(form,{email:'a@example.test',phone:'5551234567',city:'Elsewhere'});
  assert.equal(plan.length,2);
  sandbox.showAutofillBanner(form,plan);
  assert.equal(phone.value,'');
  email.value='edited@example.test';
  buttons['.fill'].click({isTrusted:false});
  assert.equal(phone.value,'');
  sandbox.privacySettings=async()=>({autofillEnabled:false});
  await buttons['.fill'].click({isTrusted:true});
  assert.equal(phone.value,'');
  sandbox.privacySettings=async()=>({autofillEnabled:true});
  await buttons['.fill'].click({isTrusted:true});
  assert.equal(email.value,'edited@example.test');
  assert.equal(phone.value,'5551234567');
  assert.equal(city.value,'Original');
});

test('memory retrieval without embeddings distinguishes misses and model failures over JSON and SSE', async () => {
  for (const word of ['emptyfixture','brokenfixture','citationfixture','timeoutfixture','validfixture']) {
    await json('/api/records', {method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ form_name:word, content:word, category:'Test' })});
    for (const stream of [false,true]) {
      let body;
      if (stream) {
        const events = await (await fetch(base+'/api/ask/stream?question='+word)).text();
        body = JSON.parse(events.match(/event: done\ndata: (.+)/)[1]);
        if (word !== 'validfixture') assert.doesNotMatch(events, /event: token/);
      } else {
        body = (await json('/api/ask', {method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({ question:word })})).body;
      }
      assert.equal(body.sources[0]?.title, word);
      if (word === 'validfixture' || (!stream && word === 'brokenfixture')) assert.match(body.answer,/Fixture answer/);
      else assert.match(body.route, /model-unavailable$/);
    }
    const rows = await json('/api/records');
    await json('/api/records/'+rows.body.find(row => row.form_name === word).id, {method:'DELETE'});
  }
  const question = 'When is my synthetic dentist appointment?';
  const post = await json('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question})});
  const events = await (await fetch(base+'/api/ask/stream?question='+encodeURIComponent(question))).text();
  for (const miss of [post.body,JSON.parse(events.match(/event: done\ndata: (.+)/)[1])]) {
    assert.equal(miss.found,false);
    assert.deepEqual(miss.sources,[]);
    assert.doesNotMatch(miss.route,/model-unavailable/);
  }
});

test('general fallback, page questions and page summaries report model failures explicitly', async () => {
  const ask = async body => (await json('/api/ask', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).body;
  const question = 'Explain emptyfixture';
  for (const [payload, source] of [
    [{ question }, 'general'],
    [{ question, mode: 'general' }, 'general'],
    [{ question, mode: 'page', page: { text: 'Synthetic sentence. '.repeat(20) } }, 'page'],
    [{ question, mode: 'page', page: { text: 'Summary subject.', summary: true } }, 'page']
  ]) {
    const result = await ask(payload);
    assert.equal(result.found, false);
    assert.equal(result.kind, 'model-unavailable');
    assert.equal(result.source, source);
    assert.ok(result.message);
  }
  for (const fixture of ['emptyfixture', 'brokenfixture']) {
    const events = await (await fetch(base + '/api/ask/stream?question=Explain%20' + fixture)).text();
    const result = JSON.parse(events.match(/event: done\ndata: (.+)/)[1]);
    assert.equal(result.kind, 'model-unavailable');
    assert.equal(result.source, 'general');
    assert.doesNotMatch(events, /event: token/);
  }
  assert.equal((await ask({ question: 'Explain validfixture' })).kind, 'general');
  const outsidePage = await ask({question:'Explain validfixture', mode:'page',
    page:{text:'Unrelated page-context-fixture. '.repeat(10)}});
  assert.equal(outsidePage.found,false);
  assert.equal(outsidePage.source,'page');
  assert.match(outsidePage.message,/couldn’t verify/i);
  modelCalls.length = 0;
  const empty = await ask({question:'Who is here?',mode:'page',page:{text:''}});
  assert.equal(empty.found,false);
  assert.equal(empty.source,'page');
  assert.equal(modelCalls.length,0);
  for (const question of ['What time is it?', 'What is the date today?']) {
    const result = await ask({question});
    assert.equal(result.kind,'instant');
    assert.equal(result.source,'system');
  }
});

test('record creation deduplicates and repeated captures create events', async () => {
  const content = 'Source: https://example.test/notes\nI will review the local plan.';
  const first = await json('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form_name: 'Plan', content, category: 'Work', tags: '' }) });
  const second = await json('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form_name: 'Plan updated', content, category: 'Work', tags: '' }) });
  assert.equal(first.response.status, 200);
  assert.equal(second.response.status, 200);
  const database = db();
  assert.equal(database.prepare('SELECT count(*) n FROM records').get().n, 1);
  assert.equal(database.prepare('SELECT count(*) n FROM record_events').get().n, 2);
  assert.equal(database.prepare('SELECT form_name FROM records').get().form_name, 'Plan updated');
  database.close();
});

test('timestamps and vault records stay isolated from indexes', async () => {
  const vault = await json('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form_name: 'Private note', content: 'Secret value', category: 'Private', is_sensitive: 1 }) });
  assert.equal(vault.response.status, 200);
  const records = await json('/api/records');
  const privateRecord = records.body.find((record) => record.form_name === 'Private note');
  assert.match(privateRecord.content, /LOCKED/i);
  const database = db();
  const row = database.prepare("SELECT id, last_updated FROM records WHERE form_name = 'Private note'").get();
  assert.ok(row.last_updated);
  assert.equal(database.prepare('SELECT count(*) n FROM record_events WHERE record_id = ?').get(row.id).n, 0);
  assert.equal(database.prepare('SELECT count(*) n FROM chunks WHERE record_id = ?').get(row.id).n, 0);
  database.close();
});

test('search routing returns time-ordered sources and citations', async () => {
  const now = new Date();
  const earlier = new Date(now.getTime() - 60_000).toISOString();
  const later = new Date(now.getTime() - 30_000).toISOString();
  for (const item of [
    { title: 'Earlier page', content: `Source: https://example.test/earlier\nEarlier page`, at: earlier },
    { title: 'Later page', content: `Source: https://example.test/later\nLater page`, at: later },
  ]) {
    const result = await json('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form_name: item.title, content: item.content, category: 'Page' }) });
    assert.equal(result.response.status, 200);
  }
  const answer = await json('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: 'What was the most recent page I read?' }) });
  assert.equal(answer.response.status, 200);
  assert.ok(Array.isArray(answer.body.sources));
  assert.ok(answer.body.sources.length >= 1);
  assert.match(String(answer.body.answer), /Later page/i);
  assert.match(String(answer.body.answer), /\[1\]/);
});

test('Vault attachments and derived commitments require the appropriate visibility', async () => {
  const post = (route, fields, extra = {}) => json(route, { method:'POST',
    headers:{'Content-Type':'application/json', ...extra}, body:JSON.stringify(fields) });
  const text = 'Please submit syntheticinvoice tomorrow.';
  const saved = await json('/api/attachments', {method:'POST',
    headers:{'Content-Type':'text/plain','x-file-name':'syntheticinvoice.txt','x-is-sensitive':'true'}, body:text});
  assert.equal(saved.response.status, 200);
  const file = {path:saved.body.file.path};
  assert.equal((await post('/api/read-file', file)).response.status, 404);
  assert.equal((await post('/api/open-file', file)).response.status, 404);
  assert.equal((await json('/api/find-file?q=syntheticinvoice')).body.found, false);
  const password = fs.readFileSync(path.join(fixture.userData,'vault.pin'),'utf8');
  const unlocked = await post('/api/vault/unlock',{password});
  const visible = await post('/api/read-file', file, {'x-vault-token':unlocked.body.token});
  assert.equal(visible.body.text, text);
  const fields = {form_name:'Temporary task', category:'Work', content:'Please review syntheticbrief tomorrow.'};
  await post('/api/records', fields);
  const first = await post('/api/commitments/scan', {});
  assert.ok(first.body.commitments.some(row => row.form_name === fields.form_name));
  await post('/api/records', {...fields, is_sensitive:true});
  await post('/api/records', fields);
  for (const url of ['/api/commitments', '/api/reminders', '/api/briefing/today', '/api/records']) {
    assert.doesNotMatch(JSON.stringify((await json(url)).body), /syntheticbrief/);
  }
});

test('deletion removes record events and index data', async () => {
  const saved = await json('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form_name: 'Delete me', content: 'Source: https://example.test/delete\nDelete me', category: 'Page' }) });
  assert.equal(saved.response.status, 200);
  const rows = await json('/api/records');
  const record = rows.body.find((item) => item.form_name === 'Delete me');
  const deleted = await json(`/api/records/${record.id}`, { method: 'DELETE' });
  assert.equal(deleted.response.status, 200);
  const database = db();
  assert.equal(database.prepare('SELECT count(*) n FROM records WHERE id = ?').get(record.id).n, 0);
  assert.equal(database.prepare('SELECT count(*) n FROM record_events WHERE record_id = ?').get(record.id).n, 0);
  assert.equal(database.prepare('SELECT count(*) n FROM chunks WHERE record_id = ?').get(record.id).n, 0);
  database.close();
});

test('export and import preserve the API contract', async () => {
  const exported = await json('/api/export');
  assert.equal(exported.response.status, 200);
  assert.ok(Array.isArray(exported.body.records));
  const imported = await json('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ records: [{ form_name: 'Imported note', content: 'Imported content', category: 'Notes', tags: '' }] }) });
  assert.equal(imported.response.status, 200);
  assert.match(imported.body.message, /imported/i);
});

test('autofill validation rejects invalid fields and accepts only trusted local origin', async () => {
  const invalid = await json('/api/autofill-profile/learn', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ field: 'email', value: 'not-an-email' }) });
  assert.equal(invalid.response.status, 200);
  assert.equal(invalid.body.updated, false);
  assert.equal(invalid.body.reason, 'invalid_email');
  for (const value of ['1------', '4111111111111111']) {
    const result = await json('/api/autofill-profile/learn', { method:'POST',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({field:'phone', value}) });
    assert.equal(result.body.reason, 'invalid_phone');
  }
  const hostile = await json('/api/records', { method: 'POST', headers: { 'Origin': 'https://evil.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ form_name: 'Blocked', content: 'Blocked', category: 'Notes' }) });
  assert.equal(hostile.response.status, 403);
});

test('sensitive-field filtering does not expose vault data or credentials', async () => {
  const records = await json('/api/records');
  assert.ok(records.body.every((record) => !String(record.content).includes('Secret value')));
  const exported = await json('/api/export');
  assert.ok(exported.body.records.every((record) => record.is_sensitive !== 1));
  assert.equal(fs.existsSync(path.join(fixture.dir, 'gmail-credentials.json')), false);
  assert.equal(fs.existsSync(path.join(fixture.dir, 'gmail-token.json')), false);
});

test('local-only access control accepts loopback, dashboard, and RaSh extension requests', async () => {
  const localhost = await fetch(`http://localhost:${fixture.port}/api/system`);
  assert.equal(localhost.status, 200);
  const loopback = await fetch(`http://127.0.0.1:${fixture.port}/api/system`);
  assert.equal(loopback.status, 200);
  const dashboard = await fetch(base + '/api/system', { headers: { Origin: `http://127.0.0.1:${fixture.port}` } });
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.headers.get('access-control-allow-origin'), `http://127.0.0.1:${fixture.port}`);
  const extension = await fetch(base + '/api/records', { headers: { Origin: fixture.extensionOrigin } });
  assert.equal(extension.status, 200);
  assert.equal(extension.headers.get('access-control-allow-origin'), fixture.extensionOrigin);
});

test('origin, host, and cross-site spoofing are rejected', async () => {
  const maliciousOrigin = await fetch(base + '/api/system', { headers: { Origin: 'https://evil.example' } });
  assert.equal(maliciousOrigin.status, 403);
  const forgedExtension = await fetch(base + '/api/system', { headers: { Origin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } });
  assert.equal(forgedExtension.status, 403);
  const forgedHost = await rawGet('/api/system', { Host: `evil.example:${fixture.port}` });
  assert.equal(forgedHost.statusCode, 403);
  const crossSite = await fetch(base + '/api/system', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(crossSite.status, 403);
  const sameSite = await fetch(base + '/api/system', { headers: { 'Sec-Fetch-Site': 'same-site' } });
  assert.equal(sameSite.status, 403);
  const nullOrigin = await fetch(base + '/api/system', { headers: { Origin: 'null' } });
  assert.equal(nullOrigin.status, 403);
});

test('missing Origin is allowed only for direct local clients, and invalid vault tokens do not unlock data', async () => {
  const direct = await fetch(base + '/api/system');
  assert.equal(direct.status, 200);
  const vault = await json('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form_name: 'Token test vault', content: 'Token test private value', category: 'Private', is_sensitive: 1 }) });
  assert.equal(vault.response.status, 200);
  const invalid = await fetch(base + '/api/records', { headers: { 'x-vault-token': 'not-a-real-token' } });
  assert.equal(invalid.status, 200);
  const rows = await invalid.json();
  const privateRow = rows.find((row) => row.form_name === 'Token test vault');
  assert.match(privateRow.content, /LOCKED/i);
});

test('migration restores the pre-schema snapshot and rolls back a partial merge', async () => {
  const filename = path.join(fixture.dir, 'migration.db');
  let scratch = new Database(filename);
  const shape = 'SELECT id,text,status,confidence,created_at,due_at,reminded_at FROM commitments ORDER BY id';
  scratch.exec(`CREATE TABLE commitments(id INTEGER PRIMARY KEY, record_id INTEGER, text TEXT, status TEXT DEFAULT 'open',
    confidence REAL DEFAULT 0.5, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    due_at TEXT, reminder_at TEXT, reminded_at TEXT, source_url TEXT);
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<5000)
    INSERT INTO commitments(record_id,text) SELECT 1,'Call 東京 tomorrow' FROM seq;
    INSERT INTO commitments(record_id,text) VALUES(1,'Call 大阪'),(2,'Call 東京 tomorrow'),
      (1,'I will pay $20'),(1,'They will pay $20'),(1,'I will pay €20'),
      (1,'Please call  東京 tomorrow!');
    UPDATE commitments SET reminded_at='2025-01-02', status='dismissed', confidence=0.9,
      due_at='2025-01-03', created_at='2025-01-01' WHERE id=10;
    CREATE TRIGGER interrupt BEFORE DELETE ON commitments WHEN OLD.id=100
    BEGIN SELECT RAISE(ABORT,'fixture interruption'); END;`);
  const template = db();
  scratch.exec(template.prepare("SELECT sql FROM sqlite_schema WHERE name='records'").get().sql);
  template.close();
  scratch.exec(`INSERT INTO records(id, form_name, content, record_key, last_updated)
    VALUES(1,'first','Call 東京 tomorrow','first','2025-01-01T12:00:00Z'),
          (2,'second','Call 東京 tomorrow','second','2025-02-01T12:00:00Z')`);
  const original = scratch.prepare(shape).all();
  scratch.close();
  function migrate(backup) {
    return require('node:child_process').spawnSync(process.execPath, [path.join(ROOT,'server.js')], {
      env: { ...process.env, RASH_DB_PATH: filename, RASH_USER_DATA_DIR: fixture.userData,
        RASH_COMMITMENT_BACKUP_PATH: backup, RASH_COMMITMENT_MIGRATION: '1' }, encoding:'utf8'
    });
  }
  const backup = path.join(fixture.dir,'pristine.db');
  assert.match(migrate(backup).stderr, /fixture interruption/);
  scratch = new Database(filename);
  assert.deepEqual(scratch.prepare(shape).all(), original);
  assert.equal(scratch.pragma('table_info(commitments)').some(c => c.name === 'canonical_key'), false);
  scratch.close();
  const restored = new Database(backup, { readonly:true });
  await restored.backup(path.join(fixture.dir, 'restored.db'));
  restored.close();
  scratch = new Database(path.join(fixture.dir, 'restored.db'));
  assert.deepEqual(scratch.prepare(shape).all(), original);
  scratch.close();
  scratch = new Database(filename);
  scratch.exec('DROP TRIGGER interrupt');
  scratch.close();
  const result = migrate(path.join(fixture.dir,'verified.db'));
  assert.equal(result.status, 0, result.stderr);
  scratch = new Database(filename);
  const rows = scratch.prepare(shape).all();
  assert.deepEqual(JSON.parse(result.stdout), { before: 5006, after: 6, removed: 5000,
    backupPath: path.join(fixture.dir, 'verified.db') });
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0], {...original[9], id: 1});
  const keys = scratch.prepare('SELECT id,canonical_key FROM commitments ORDER BY id LIMIT 2').all();
  const setKey = scratch.prepare('UPDATE commitments SET canonical_key=? WHERE id=?');
  setKey.run(null, keys[0].id);
  setKey.run(keys[0].canonical_key, keys[1].id);
  setKey.run(keys[1].canonical_key, keys[0].id);
  scratch.close();
  const rerun = migrate(path.join(fixture.dir,'before-rekey.db'));
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.equal(JSON.parse(rerun.stdout).removed, 0);
  const dir = fs.mkdtempSync(path.join(fixture.dir, 'migrated-server-'));
  const engine = await startFixtureServer(filename, dir);
  try {
    for (let i = 0; i < 3; i++) {
      const scan = await (await fetch(engine.base + '/api/commitments/scan', { method: 'POST' })).json();
      assert.equal(scan.added, 0);
      const item = scan.commitments.find(row => row.record_id === 2);
      const due = new Date('2025-02-01T12:00:00Z');
      due.setDate(due.getDate() + 1);
      due.setHours(23, 59, 59, 0);
      assert.equal(item.due_at, due.toISOString());
    }
    const dismissed = await (await fetch(engine.base + '/api/commitments?status=dismissed')).json();
    assert.equal(dismissed.commitments[0].reminded_at, original[9].reminded_at);
    scratch = new Database(filename, {readonly: true});
    assert.equal(scratch.prepare('SELECT COUNT(*) AS n FROM commitments').get().n, 6);
    scratch.close();
  } finally { await stopFixtureServer(engine.child); }
});

test('repeated scans preserve the anchored due date and acknowledgement', async () => {
  await json('/api/records', { method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({form_name:'Reminder fixture', content:'Please submit tomorrow', category:'Work'}) });
  const scan = () => json('/api/commitments/scan', { method:'POST' });
  const first = await scan();
  const item = first.body.commitments.find(c => c.form_name === 'Reminder fixture');
  assert.ok(item.reminder_at);
  await json('/api/reminders/'+item.id+'/ack', {method:'POST'});
  const second = await scan();
  assert.equal(second.body.added, 0);
  assert.equal(second.body.commitments.length, first.body.commitments.length);
  const same = second.body.commitments.find(c => c.id === item.id);
  assert.equal(same.due_at,item.due_at);
  assert.ok(same.reminded_at);
  for (const route of ['/api/commitments', '/api/briefing/today']) {
    const result = await json(route);
    assert.equal(result.response.status, 200);
    assert.equal(result.body.commitments.find(c => c.id === item.id).reminded_at, same.reminded_at);
  }
  assert.ok(!(await json('/api/reminders')).body.reminders.some(c => c.id === item.id));
});

test('conversational references return the expected source or a clear miss', async t => {
  const post = async (route, body) => (await json(route, {method:'POST',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)})).body;
  const ask = question => post('/api/ask', {question});
  await post('/api/records', {form_name:'File: clinic-guide.pdf', content:'Fixture clinic directions.', category:'Files'});
  await post('/api/records', {form_name:'Synthetic film', content:'Source: https://www.youtube.com/watch?v=fixture\nFestival recording.', category:'Page'});
  for (const [question, title] of [
    ['Where is that file I uploaded?', 'clinic-guide.pdf'],
    ['Where is the one I downloaded?', 'clinic-guide.pdf'],
    ['What was that video I watched?', 'Synthetic film']
  ]) {
    const start = performance.now();
    const result = await ask(question);
    assert.equal(result.source, 'memory');
    assert.deepEqual(result.sources.map(s => s.title), [title]);
    t.diagnostic(question + ' ' + Math.round(performance.now() - start) + ' ms');
  }
  assert.equal((await ask('Find me one, two, three')).kind, 'clarification');
  assert.equal((await ask('Show me the thing about the quasarxyz')).found, false);
});

test('natural lookup returns typed, deduplicated memories without code or Vault leakage', async t => {
  const post = async (route, body) => (await json(route, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)})).body;
  const records = [
    ['Linda Veneva', 'Source: https://example.test/linda\nPortrait of Linda Veneva, a ceramic artist.'],
    ['Real maal Claude interview', 'Source: https://www.youtube.com/watch?v=maal\nA conversation with Claude about real maal.'],
    ['Dental clinic visit', 'Source: https://example.test/clinic\nDental clinic directions and appointments.'],
    ['Dental clinic fees', 'Source: https://example.test/fees\nDental clinic pricing and opening hours.'],
    ['Dental clinic duplicate', 'Source: https://example.test/fees\nDental clinic pricing and opening hours.'],
    ['File: content.js', 'const clinic = "Linda Veneva real maal Claude dental clinic";'],
    ['File: smart-recall.js', 'const clinic = "Linda Veneva dental clinic";'],
    ['File: server.js', 'const clinic = "Linda Veneva dental clinic";'],
    ['File: Orchid launch.pptx', 'Orchid launch strategy and budget.'],
    ['File: Orchid portrait.png', 'Orchid portrait photo.'],
  ];
  for (const [form_name,content] of records) await post('/api/records',{form_name,content,category:'Test'});
  await post('/api/records',{form_name:'Vault-only zebravault',content:'Private zebravault memory',is_sensitive:1});
  const ask = (question, history) => post('/api/ask',{question,history});
  const cases = [
    ['Find Linda Veneva', ['Linda Veneva'], 'Page'],
    ['Find the real maal Claude video', ['Real maal Claude interview'], 'Video'],
    ['Show me the thing about the dental clinic', ['Dental clinic visit','Dental clinic fees'], 'Page'],
    ['Find Orchid launch', ['Orchid launch.pptx'], 'File'],
    ['Find the presentation about Orchid', ['Orchid launch.pptx'], 'File'],
    ['Find the Orchid image', ['Orchid portrait.png'], 'Image'],
  ];
  for (const [question,titles,type] of cases) {
    const start = performance.now();
    const result = await ask(question);
    assert.equal(result.found,true,question);
    const actualTitles = new Set(result.sources.map(s=>s.title));
    if (question.includes('dental clinic')) {
      assert.deepEqual(actualTitles, new Set(['Dental clinic visit', 'Dental clinic duplicate']), question);
      assert.equal(result.sources.filter(s => /Dental clinic (?:fees|duplicate)/.test(s.title)).length, 1, 'duplicate memories were not collapsed');
    } else assert.deepEqual(actualTitles,new Set(titles),question);
    assert.ok(result.sources.every(s=>s.type===type));
    assert.match(result.answer,/^I found (?:one|2) matching/);
    assert.doesNotMatch(result.answer,/content\.js|server\.js|smart-recall\.js|const clinic/);
    assert.ok(result.sources.every(s=>s.description && !/const clinic/.test(s.description)));
    t.diagnostic(question + ': ' + Math.round(performance.now()-start) + ' ms; precision=1 recall=1');
  }
  assert.equal((await ask('Find content.js')).sources[0]?.title,'content.js');
  assert.equal((await ask('Find zebravault')).found,false);
  assert.equal((await ask('Find nonexistentfixturexyz')).found,false);
  const general = await ask('Explain photosynthesis');
  assert.equal(general.source,'general');
  assert.equal((await ask('What did I save about this?')).kind,'clarification');
  const history=[{role:'assistant',text:'"Dental clinic visit", "Dental clinic fees"'}];
  assert.ok(['Dental clinic visit', 'Dental clinic fees', 'Dental clinic duplicate'].includes((await ask('Find the second one',history)).sources[0]?.title));
  assert.equal((await ask('Find the presentation with that name',[{role:'assistant',text:'"Orchid launch"'}])).sources[0]?.title,'Orchid launch.pptx');
  const stream = await (await fetch(base+'/api/ask/stream?question='+encodeURIComponent('Find Linda Veneva'))).text();
  const result = JSON.parse(stream.match(/event: done\ndata: (.+)/)[1]);
  assert.equal(result.sources[0]?.title,'Linda Veneva');
});

test('dashboard cards render one, multiple, missing, loading and failure states without internal metadata', async () => {
  const vm=require('node:vm');
  class Element {
    constructor(){this.children=[];this.textContent='';this.classList={remove(){}};this.listeners={};}
    appendChild(e){this.children.push(e);return e;}
    replaceChildren(){this.children=[];this.textContent='';}
    setAttribute(){}
    addEventListener(type,fn){this.listeners[type]=fn;}
  }
  const meta=new Element(),answer=new Element(),button=new Element();
  const context={document:{getElementById:()=>meta,createElement:()=>new Element(),body:new Element()},
    askAnswerText:answer,askResponseBox:new Element(),inputAsk:{value:'Find Linda Veneva'},
    btnAskSubmit:button,isVaultUnlocked:false,vaultToken:null,AbortSignal};
  const source=fs.readFileSync(path.join(ROOT,'app.js'),'utf8');
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('let askHistory ='),source.indexOf("if (btnAskSubmit) btnAskSubmit.addEventListener('click', handleAsk)")),context);
  const item={n:1,title:'Linda Veneva',type:'Page',description:'Ceramic artist.',when:'today',site:'example.test',urlOrPath:'https://example.test/linda'};
  context.renderAskResult({found:true,answer:'I found one matching page.',source_label:'internal route metadata',sources:[item]});
  assert.equal(meta.children.length,1);
  assert.equal(meta.children[0].children[0].textContent,'Linda Veneva');
  assert.equal(meta.children[0].children.at(-1).textContent,'Open');
  assert.doesNotMatch(JSON.stringify(meta),/internal route metadata/);
  context.renderAskResult({found:true,answer:'I found 2 matching pages.',sources:[item,{...item,n:2,title:'Clinic'}]});
  assert.equal(meta.children.length,2);
  context.renderAskResult({found:false,sources:[]});
  assert.match(answer.textContent,/No matching memory found/);
  assert.equal(meta.children.length,0);
  context.renderAskResult({error:'C:\\private\\internal.js'});
  assert.doesNotMatch(answer.textContent,/private|internal\.js/);
  let complete;
  context.fetch=()=>new Promise(resolve=>{complete=resolve;});
  const pending=context.handleAsk();
  assert.equal(button.disabled,true);
  assert.match(answer.textContent,/Checking your request/);
  assert.doesNotMatch(answer.textContent,/searching|matching memories/i);
  complete({ok:true,json:async()=>({found:true,answer:'I found one matching page.',sources:[item]})});
  await pending;
  assert.equal(button.disabled,false);
  context.fetch=async()=>{throw Error('offline');};
  await context.handleAsk();
  assert.match(answer.innerText,/local RaSh server/);
  assert.equal(meta.children.length,0);
  assert.equal(button.disabled,false);
});

test('capture preferences persist and enforce exact hosts and subdomains', async () => {
  const post = (url, body) => json(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await json('/api/digest/settings')).body.autofillEnabled,false);
  const folder=path.join(fixture.dir,'excluded');
  const saved=await post('/api/digest/settings',{captureSites:['example.test'],excludedSites:['private.example.test'],excludedFolders:[folder],autofillEnabled:true,confirmed:true});
  assert.equal(saved.response.status,200);
  assert.deepEqual((await json('/api/digest/settings')).body.excludedFolders,[folder]);
  for(const [host,status] of [['example.test',200],['news.example.test',200],['private.example.test',403],['sub.private.example.test',403],['notexample.test',403]]) {
    const result=await post('/api/records',{form_name:'Synthetic '+host,content:'Source: https://'+host+'/\nFixture',category:'Test'});
    assert.equal(result.response.status,status,host);
  }
  assert.equal((await post('/api/digest/settings',{excludedFolders:['relative/path']})).response.status,400);
  await post('/api/digest/settings',{captureSites:[],excludedSites:[],excludedFolders:[],autofillEnabled:false});
});

test('onboarding completes, resumes, skips and resets without network or credential storage', () => {
  const vm=require('node:vm'), saved=new Map();
  const source=fs.readFileSync(path.join(ROOT,'app.js'),'utf8');
  const code=source.slice(source.indexOf('function initializeSetupJourney()'),source.indexOf('async function initializeCapturePreferences()'));
  function boot() {
    const elements=new Map();
    const element=id=>{
      if(!elements.has(id)) elements.set(id,{hidden:false,checked:false,classList:{toggle(){}},addEventListener(type,fn){this[type]=fn;},querySelector(){return {focus(){}};}});
      return elements.get(id);
    };
    const panels=Array.from({length:6},(_,i)=>element('panel'+i));
    element('onboarding-journey').querySelectorAll=()=>panels;
    vm.runInNewContext(code,{document:{getElementById:element},onboardingCard:element('card'),localStorage:{getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)},fetch(){assert.fail('setup initiated network request');}});
    return element;
  }
  let get=boot();
  assert.equal(get('setup-progress').textContent,'Step 1 of 6');
  get('setup-next').click(); get('setup-next').click(); get('setup-private').click();
  get=boot(); assert.equal(get('setup-progress').textContent,'Step 4 of 6');
  get('setup-reduced-motion').change({target:{checked:true}});
  get=boot(); assert.equal(get('setup-reduced-motion').checked,true);
  get('setup-next').click();get('setup-next').click();get('setup-next').click();
  assert.equal(JSON.parse(saved.get('rash_setup_v1')).complete,true);
  get=boot();get('setup-reset').click();
  assert.equal(get('setup-progress').textContent,'Step 1 of 6');
  get('setup-skip').click();assert.equal(JSON.parse(saved.get('rash_setup_v1')).complete,true);
  assert.deepEqual(Object.keys(JSON.parse(saved.get('rash_setup_v1'))).sort(),['complete','reducedMotion','step']);
  const html=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
  assert.match(html,/disabled>Create an account — Coming soon/);
  assert.match(html,/disabled>Sign in — Coming soon/);
});

test('folder exclusion boundaries protect cached search and file access', () => {
  const vm=require('node:vm'),source=fs.readFileSync(path.join(ROOT,'server.js'),'utf8');
  const excluded=path.join(fixture.dir,'excluded');
  const sandbox={path,loadDigestSettings:()=>({excludedFolders:[excluded]})};
  vm.createContext(sandbox);
  vm.runInContext(source.slice(source.indexOf('function folderExcluded('),source.indexOf('function loadDigestSettings()')),sandbox);
  assert.equal(sandbox.folderExcluded(excluded),true);
  assert.equal(sandbox.folderExcluded(path.join(excluded,'nested','file.txt')),true);
  assert.equal(sandbox.folderExcluded(excluded+'-public/file.txt'),false);
  vm.runInContext(source.slice(source.indexOf('function finderFileAllowed('),source.indexOf('const CONTENT_FILE_MAX_BYTES')),sandbox);
  assert.equal(sandbox.finderFileAllowed(path.join(excluded,'already-indexed.txt')),false);
  const extraction=source.slice(source.indexOf('async function extractLocalFileText('),source.indexOf('async function indexFileContents('));
  vm.runInContext(extraction,sandbox);
  return sandbox.extractLocalFileText({path:path.join(excluded,'file.txt')}).then(text=>assert.equal(text,''));
});

test('real discovery and cached file APIs enforce folder exclusions across restart', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rash-folder-flow-'));
  const excluded=path.join(dir,'Documents','excluded');
  fs.mkdirSync(excluded,{recursive:true});
  const filename=path.join(excluded,'uniquefolderfixture.txt');
  fs.writeFileSync(filename,'Synthetic unique folder fixture.');
  fs.writeFileSync(path.join(dir,'digest-settings.json'),JSON.stringify({privacyVersion:1,approvedFolders:[path.join(dir,'Documents')],excludedFolders:[]}));
  let engine;
  const request=async(route,body)=>{
    const response=await fetch(engine.base+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    return {status:response.status,body:await response.json()};
  };
  try {
    engine=await startFixtureServer(path.join(dir,'synthetic.db'),dir,false);
    let found;
    for(let attempt=0;attempt<100;attempt++) {
      found=await request('/api/find-file?q=uniquefolderfixture');
      if(found.body.found) break;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal(found.body.found,true,'real discovery must index the fixture');
    assert.equal((await request('/api/read-file',{path:filename})).status,200);
    assert.equal((await request('/api/digest/settings',{excludedFolders:[excluded]})).status,200);
    assert.equal((await request('/api/find-file?q=uniquefolderfixture')).body.found,false);
    assert.equal((await request('/api/read-file',{path:filename})).status,404);
    assert.equal((await request('/api/open-file',{path:filename})).status,404);
    await stopFixtureServer(engine.child);
    engine=await startFixtureServer(path.join(dir,'synthetic.db'),dir,false);
    assert.deepEqual((await request('/api/digest/settings')).body.excludedFolders,[excluded]);
    assert.equal((await request('/api/find-file?q=uniquefolderfixture')).body.found,false);
    assert.equal((await request('/api/read-file',{path:filename})).status,404);
  } finally {
    if(engine) await stopFixtureServer(engine.child);
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('natural date listings stay local and never fall through to the answer model', async t => {
  const add = async (form_name, content) => (await json('/api/records', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({form_name,content,category:'Test'}) })).body;
  await add('Saved clinic notes', 'Dental clinic notes saved locally.');
  await add('Watched clinic video', 'Source: https://www.youtube.com/watch?v=local-week\nDental clinic video.');
  await add('Read clinic page', 'Source: https://example.test/clinic\nDental clinic page.');
  for (const [question, routePart, phrase] of [
    ['What did I save this week?', 'list:time-window', 'saved items this week'],
    ['Show what I saved today.', 'list:time-window', 'saved items today'],
    ['Find things I saved yesterday.', 'list:time-window', 'nothing matches'],
    ['What did I read this month?', 'list:time-window', 'pages this month'],
    ['Show the videos I watched this week.', 'list:time-window+video', 'videos this week'],
  ]) {
    const result = await json('/api/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({question}) });
    assert.match(result.body.route, new RegExp('^' + routePart.replace(/[+]/g,'\\+')));
    assert.doesNotMatch(result.body.route, /hybrid|model-unavailable/);
    if (phrase === 'nothing matches') assert.equal(result.body.found, false);
    else assert.match(result.body.answer || result.body.message, new RegExp(phrase));
    assert.ok(Array.isArray(result.body.sources));
    t.diagnostic(`${question}: ${result.body.route}`);
  }
  const miss = await json('/api/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({question:'What did I save last month?'}) });
  assert.equal(miss.body.found,false);
  assert.equal(miss.body.route.startsWith('list:'),true);
  const summary = await json('/api/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({question:'Summarize what I saved this week.'}) });
  assert.doesNotMatch(summary.body.route,/^list:/);
});

test('article history questions bypass selected-file context and the answer model', async t => {
  modelCalls.length = 0;
  const add = async (form_name, content) => (await json('/api/records', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({form_name,content,category:'Test'}) })).body;
  await add('Article history fixture', 'Source: https://example.test/article-history\nA synthetic article read locally.');
  for (const question of [
    'What was the last article I read?',
    'What was the latest article?',
    'What did I read recently?',
    'Show the article I read yesterday.'
  ]) {
    const result = await json('/api/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({question}) });
    assert.equal(result.body.route.startsWith('list:'), true, question);
    assert.doesNotMatch(result.body.answer || result.body.message || '', /selected file|Reading the selected file/i);
    assert.ok(Array.isArray(result.body.sources));
  }
  assert.equal(modelCalls.length, 0, 'article history listings must not call the model');
  const summary = await json('/api/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({question:'Summarize this selected article.'}) });
  assert.doesNotMatch(summary.body.route, /^list:/);
  assert.ok(modelCalls.length > 0, 'explicit summaries still use the model');
  t.diagnostic('article history route stayed local; selected article summary used the model');
});

test('onboarding waits for new extension activity on each retry', async () => {
  const pulse = origin => fetch(base + '/api/version?extension=pulse', { headers: { Origin: origin } });
  await pulse(fixture.extensionOrigin);
  let settled = false;
  const check = fetch(base + '/api/version?extension=check', { signal: AbortSignal.timeout(5000) })
    .then(r => r.json()).then(result => { settled = true; return result; });
  await pulse(base);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(settled, false, 'old activity and dashboard requests cannot confirm a retry');
  await pulse(fixture.extensionOrigin);
  assert.equal((await check).extensionConnected, true);
});

test('onboarding retry renders live states and disables the unpublished listing', async () => {
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const elements = new Map();
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, {
      dataset: {}, classList: { contains: () => true, add() {} },
      addEventListener(event, listener) { this[event] = listener; }
    });
    return elements.get(id);
  }
  let respond;
  vm.runInNewContext(source.match(/^const CHROME_EXTENSION_STORE_URL = .*$/m)[0] +
    source.slice(source.indexOf('const onboardingCard ='), source.indexOf('function syncView()')), {
    document: { getElementById }, localStorage: { getItem: () => 'true' }, AbortSignal,
    fetch: url => url.endsWith('extension=check') ? new Promise(resolve => { respond = resolve; })
      : Promise.resolve({ ok: true, json: async () => ({ version: 'fixture' }) })
  });
  const install = getElementById('btn-install-extension');
  assert.equal(install.disabled, true);
  assert.equal(install.click, undefined);
  const retry = getElementById('btn-retry-extension');
  const status = getElementById('onboarding-confirm-status');
  for (const [connected, expected] of [[true, 'Connected'], [false, 'Unavailable']]) {
    const checked = retry.click();
    assert.equal(status.textContent, 'Retrying…');
    assert.equal(retry.disabled, true);
    respond({ ok: true, json: async () => ({ extensionConnected: connected }) });
    await checked;
    assert.equal(status.textContent, expected);
    assert.equal(retry.disabled, false);
  }
});

test('extension capture handlers deliver synthetic selections and page text to the local API', async () => {
  const vm = require('node:vm');
  let pageMessage, command, enabled = false;
  const tab = {id: 1, title:'Selection fixture', url:'https://example.test/fixture'};
  const chrome = {
    runtime:{onInstalled:{addListener(){}}, onMessage:{addListener(fn){pageMessage = fn;}}},
    alarms:{create(){}, onAlarm:{addListener(){}}},
    commands:{onCommand:{addListener(fn){command = fn;}}},
    contextMenus:{onClicked:{addListener(){}}},
    tabs:{query:async()=>[tab]}, scripting:{executeScript:async()=>[{result:'Synthetic selected passage'}]},
    storage:{local:{get:async()=>({rashEnabled:enabled,rashPrivacyVersion:1})}}
  };
  const sandbox = {chrome, URL, console, fetch:(url, opts={})=>{
    const target = new URL(url);
    assert.equal(target.origin, 'http://127.0.0.1:3000');
    return fetch(base + target.pathname + target.search, {...opts,headers:{...opts.headers,Origin:fixture.extensionOrigin}});
  }};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT,'extension/background.js'),'utf8'),sandbox);
  const capture = () => new Promise(resolve => pageMessage({type:'RASH_CAPTURE',title:'Page fixture',
    content:'Source: '+tab.url+'\nSynthetic page text'}, {tab}, resolve));
  assert.equal((await capture()).reason,'off');
  enabled = true;
  assert.equal((await capture()).ok,true);
  vm.runInNewContext(fs.readFileSync(path.join(ROOT,'background.js'),'utf8'),sandbox);
  await command('quick-capture');
  const records = (await json('/api/records')).body;
  assert.ok(records.some(row=>row.content.includes('Synthetic page text')));
  assert.ok(records.some(row=>row.content === 'Synthetic selected passage'));
});

test('dashboard profile distinguishes empty, unavailable and saved data and clears it on lock', async () => {
  const vm = require('node:vm');
  const elements = new Map();
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, {
      value: '', open: false,
      addEventListener(name, callback) { this[name] = callback; },
      setAttribute(name, value) { this[name] = value; },
      removeAttribute(name) { delete this[name]; }
    });
    return elements.get(id);
  }
  const source = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const context = { document: { getElementById }, isAuthenticated: true, isVaultUnlocked: false };
  vm.runInNewContext(source.slice(source.indexOf('const AUTOFILL_PROFILE_FIELDS'),
    source.indexOf('// Final execution trigger')), context);
  const panel = getElementById('autofill-card');
  const fields = getElementById('profile-fields');
  const status = getElementById('autofill-status');
  const save = getElementById('btn-autofill-save');
  const name = getElementById('af-firstName');
  panel.open = true;
  await panel.toggle();
  assert.equal(fields.hidden, true);
  assert.equal(getElementById('profile-unlock').hidden, false);
  context.isVaultUnlocked = true;
  context.fetch = async () => ({ ok: false });
  await context.loadAutofillProfile();
  assert.equal(fields.disabled, true);
  assert.equal(getElementById('profile-retry').hidden, false);
  const reply = data => ({ ok: true, json: async () => data });
  context.fetch = async () => reply({});
  await getElementById('profile-retry').click();
  assert.match(status.textContent, /empty/);
  name.value = 'Fixture';
  fields.input({ target: name });
  context.fetch = async () => reply({ updated: false });
  await save.click();
  assert.equal(name['aria-invalid'], 'true');
  assert.equal(save.disabled, false);
  context.fetch = async () => reply({ updated: true });
  await save.click();
  assert.match(status.textContent, /saved on this device/);
  assert.equal(save.disabled, true);
  context.fetch = async () => reply({ firstName: 'Fixture', gender: 'Male' });
  await panel.toggle();
  assert.equal(name.value, 'Fixture');
  assert.equal(getElementById('af-gender').value, 'male');
  let finish;
  context.fetch = () => new Promise(resolve => { finish = resolve; });
  const pending = context.loadAutofillProfile();
  assert.match(status.textContent, /Loading/);
  context.isVaultUnlocked = false;
  await context.loadAutofillProfile();
  finish(reply({ firstName: 'Private fixture' }));
  await pending;
  assert.equal(name.value, '');
  assert.equal(fields.hidden, true);
  assert.doesNotMatch(status.textContent, /Fixture/i);
});

test('extension routes general, page, video and visual identity questions before page extraction', () => {
  const source = fs.readFileSync(path.join(ROOT, 'extension/content.js'), 'utf8');
  const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
  const context = { isFileRecallPhrase: () => false };
  require('node:vm').runInNewContext(section('  const RECALL_WORDS', '  // ---------- Reading the current page'), context);
  for (const q of ['Where is my YC video?', 'Where is the dinner clip?', 'Find the video I downloaded.']) {
    assert.equal(context.classifyQuestion(q), 'file');
    assert.equal(context.isFileRequest(q), true);
  }
  assert.equal(context.classifyQuestion('Explain gravity'), 'general');
  assert.equal(context.classifyQuestion('Who is Anuv Jain?',true),'page');
  assert.equal(context.classifyQuestion('Who is Anuv Jain?',false),'general');
  assert.equal(context.classifyQuestion('Singer?',false,'Anuv Jain'),'page');
  assert.equal(context.classifyQuestion('Singer?'),'clarification');
  assert.equal(context.classifyQuestion('Who is the red-shirt guy?'),'clarification');
  assert.equal(context.classifyQuestion('What should I do if my girlfriend wants to break up?'),'general');
  assert.equal(context.classifyQuestion('What did I watch last week?'),'memory');
  assert.equal(context.classifyQuestion("What's on this page?"), 'page');
  for (const q of ["Who's this guy?", 'red shirt guy?']) assert.equal(context.isVisualIdentityQuestion(q), true);
});

test('page request times out once and discards a late extension response', () => {
  const source = fs.readFileSync(path.join(ROOT, 'extension/content.js'), 'utf8');
  let expire, respond;
  const replies = [];
  const context = { setTimeout(fn) { expire = fn; return 1; }, clearTimeout() {},
    chrome: { runtime: { sendMessage(message, cb) { respond = cb; } } } };
  require('node:vm').runInNewContext(source.slice(source.indexOf('  function safeSend'), source.indexOf('  // ---------- Ask panel: open')), context);
  context.safeSend({type:'RASH_QUERY',mode:'page'}, reply => replies.push(reply));
  expire();
  respond({ok:true});
  assert.equal(replies.length, 1);
  assert.match(replies[0].error, /timed out.*try again/i);
});

test('page tracking waits for consent before extracting ordinary and Google search text', () => {
  const source = fs.readFileSync(path.join(ROOT, 'extension/content.js'), 'utf8');
  let accept, reads = 0;
  const context = { enabled:true, pageEnteredAt:0, DWELL_MS:0, PRIVATE_HOSTS:[], pendingCapture:null,
    location:{hostname:'www.google.com',href:'https://www.google.com/search?q=fixture'},
    pageNotReadable:()=>false,isSensitiveUrl:()=>false,trackingRule:(_,done)=>done('ask'),
    showTrackingConsent(track){accept=track;}, setTimeout(fn){fn();},captureConsentedPage(){reads++;} };
  require('node:vm').runInNewContext(source.slice(source.indexOf('  function capture()'), source.indexOf('  function captureConsentedPage')),context);
  context.capture();
  assert.equal(reads,0);
  accept();
  assert.equal(reads,1);
  context.isSensitiveUrl=()=>true;context.trackingRule=(_,done)=>done('always');context.setStatus=()=>{};
  context.capture();assert.equal(reads,1,'even Always track must not extract a sensitive page');
});

test('file finder matches named clips and restricts downloaded video listings', () => {
  const source = fs.readFileSync(path.join(ROOT,'server.js'),'utf8');
  const folder = path.join('fixture','Downloads');
  const context = {path, TEXT_FILE_EXTS:new Set(['.txt']),IMAGE_FILE_EXTS:new Set(),OFFICE_FILE_EXTS:new Set(),SPREADSHEET_FILE_EXTS:new Set(),finderFileAllowed:()=>true, fileContentIndex:new Map(),fileIndex:
    ['YC.mp4','dinner.mov','YC.txt','booking.pdf','WhatsApp_booking.txt'].map(name=>({name,folder,path:path.join(folder,name),size:32,modified:'2026-01-01'}))};
  require('node:vm').runInNewContext(source.slice(source.indexOf('const FINDER_STOP_WORDS'),source.indexOf('// Only the RaSh extension and')),context);
  assert.equal(context.searchFiles('Where is my YC video?')[0].name,'YC.mp4');
  assert.equal(context.searchFiles('Where is the dinner clip?')[0].name,'dinner.mov');
  assert.equal(context.searchFiles('Find the video I downloaded.').length,2);
  assert.equal(context.searchFiles('Find the dinner clip')[0].canRead,false);
  assert.equal(context.searchFiles('Show me the PDF I downloaded')[0].name,'booking.pdf');
  assert.equal(context.searchFiles('Find the WhatsApp booking file')[0].canRead,true);
  assert.equal(context.searchFiles('Find the nonexistent booking file').length,0);
});

test('attachment status preserves filename and type through failure and explicit retry', () => {
  const source = fs.readFileSync(path.join(ROOT, 'extension/content.js'),'utf8');
  const el = (tag, cls, textContent) => ({textContent, children:[], setAttribute(){},
    appendChild(child){this.children.push(child);},addEventListener(name,fn){this[name]=fn;}});
  let complete;
  const context = {el, answerEl:el(), busy:true, scrollToEnd(){}, removeThinking(){},
    setMascot(){}, headerMascot:{}, chooseDestination:fn=>fn(true),bufferToBase64:()=>'',safeSend(message,fn){
      assert.equal(message.name,'Fixture Note.txt');
      assert.equal(message.is_sensitive,true);
      complete=fn;
    }};
  require('node:vm').runInNewContext(source.slice(source.indexOf('  function saveAttachedFile'),source.indexOf('  attachBtn.addEventListener')),context);
  context.saveAttachedFile({name:'Fixture Note.txt',type:'text/plain',buffer:new ArrayBuffer(0)});
  const [name,type,status,retry]=context.answerEl.children[0].children;
  assert.equal(name.textContent,'Fixture Note.txt');
  assert.equal(type.textContent,'text/plain');
  assert.match(status.textContent,/Saving/);
  complete({ok:false,data:{error:'Disk full'}});
  assert.equal(status.textContent,'Disk full');
  assert.equal(context.busy,false);
  assert.equal(retry.hidden,false);
  retry.click();
  complete({ok:true,data:{success:true}});
  assert.match(status.textContent,/Saved successfully to Vault/);
  assert.equal(retry.hidden,true);
  assert.equal(context.busy,false);
});

test('named page answers and follow-ups quote only current evidence and cite the page', async () => {
  const page = {title:'Synthetic music article',url:'https://fixture.test/music',
    text:'Anuv Jain is an Indian singer-songwriter and composer.'};
  const ask = async (question, extra={}) => (await json('/api/ask', {method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({question,mode:'page',page:{...page,...extra}})})).body;
  modelCalls.length=0;
  for (const result of [await ask('Who is Anuv Jain?'),await ask('Singer?',{subject:'Anuv Jain'})]) {
    assert.equal(result.answer,page.text);
    assert.equal(result.source_label,'From this page');
    assert.equal(result.sources[0].urlOrPath,page.url);
  }
  for (const result of [await ask('Footballer?',{subject:'Anuv Jain'}),await ask('Who is Anuv Jain?',{text:'Another page.'})]) {
    assert.equal(result.found,false);
    assert.deepEqual(result.sources,[]);
  }
  assert.equal((await ask('Who is the red-shirt guy?')).kind,'clarification');
  assert.equal(modelCalls.length,0);
  const fabricated=await ask('Which medal did he win?');
  assert.equal(fabricated.found,false);
  assert.equal(fabricated.source,'page');
});

test('current-page identity extraction accepts a visible em-dash description and cites the page', async () => {
  const page = { title: 'Arijit Singh', url: 'https://fixture.test/arijit',
    text: 'Arijit Singh — Indian singer and composer.' };
  const result = await json('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Who is Arijit Singh?', mode: 'page', page }) });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.found, true);
  assert.equal(result.body.answer, page.text);
  assert.equal(result.body.source_label, 'From this page');
  assert.equal(result.body.sources[0].urlOrPath, page.url);
});

test('offline keyword recall matches cheap notebooks to a saved budget laptops page', async () => {
  const saved = await json('/api/records', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ form_name: 'Best budget laptops for students',
      content: 'Source: https://fixture.test/budget-laptops\nAcer Aspire and Lenovo IdeaPad options.', category: 'Shopping' }) });
  assert.equal(saved.response.status, 200);
  const result = await json('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Which cheap notebooks was I looking at?', mode: 'memory' }) });
  assert.equal(result.response.status, 200);
  assert.equal(result.body.found, true);
  assert.match(JSON.stringify(result.body.sources), /budget laptops/i);
});

test('before-that follows the previous saved-memory result chronologically', async () => {
  const add = async (form_name, content) => (await json('/api/records', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ form_name, content, category: 'Test' }) })).body;
  const earlier = await add('Chronology earlier saved article', 'Source: https://fixture.test/chronology-earlier\nChronology earlier saved article.');
  const later = await add('Chronology later saved article', 'Source: https://fixture.test/chronology-later\nChronology later saved article.');
  const writable = new Database(fixture.dbPath);
  const now = Date.now();
  writable.prepare('UPDATE record_events SET at = ? WHERE record_id = ?').run(new Date(now - 120000).toISOString(), earlier.id);
  writable.prepare('UPDATE record_events SET at = ? WHERE record_id = ?').run(new Date(now - 60000).toISOString(), later.id);
  writable.close();
  const history = [
    { role: 'user', text: 'What did I read recently?' },
    { role: 'assistant', text: 'You read "Chronology later saved article" most recently [1].' },
  ];
  const result = await json('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'before that?', history }) });
  assert.equal(result.response.status, 200);
  assert.match(result.body.route, /^time-order/);
  assert.equal(result.body.sources[0].title, 'Chronology earlier saved article');
  assert.match(result.body.answer, /Chronology earlier saved article/i);
});

test('tags retrieve saved evidence offline, exclusions hide previous captures and general questions omit them', async () => {
  const post=async(route,body)=>(await json(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).body;
  await post('/api/records',{form_name:'Synthetic observatory',tags:'zenithfixture',category:'Astronomy',
    content:'Source: https://notes.fixture.test/observatory\nGravity experiment.'});
  const find=()=>post('/api/ask',{mode:'memory',question:'Find zenithfixture'});
  assert.equal((await find()).sources[0].title,'Synthetic observatory');
  const general=await post('/api/ask',{question:'Explain gravity',history:[{role:'assistant',text:'Synthetic observatory'}]});
  assert.equal(general.source,'general');
  assert.deepEqual(general.sources,[]);
  try {
    await post('/api/digest/settings',{excludedSites:['fixture.test']});
    assert.equal((await find()).found,false);
    assert.equal((await post('/api/ask',{mode:'memory',question:'Find zenithfixture missingterm'})).found,false);
  } finally {await post('/api/digest/settings',{excludedSites:[]});}
  assert.equal((await find()).sources[0].title,'Synthetic observatory');
});

test('general and page panel requests discard superseded replies and show a local retry after disconnection', () => {
  const source=fs.readFileSync(path.join(ROOT,'extension/content.js'),'utf8');
  const pending=[],nodes=[],shown=[];
  const ctx={location:{href:'https://fixture.test/page'},panelOpen:true,queryTurn:1,busy:true,
    safeSend(message,done){pending.push({message,done});},removeThinking(){},addToHistory(items){shown.push(items);},
    resultToItems:res=>[res],el:(tag,cls,text)=>({text,children:[],setAttribute(){},appendChild(n){this.children.push(n);},
      addEventListener(event,fn){this[event]=fn;}}),answerEl:{appendChild(n){nodes.push(n);}},setMascot(){},headerMascot:{},scrollToEnd(){},
    pageNotReadable:()=>false,isSensitiveUrl:()=>false,isSummaryRequest:()=>false,buildPageText:()=> 'Evidence',scrubSensitive:t=>t,
    document:{title:'Fixture'},streamRequestSeq:0,assistantContextToken:'',recentHistoryForServer:()=>[],input:{},submitQuestion(){ctx.retried=ctx.input.value;}};
  require('node:vm').runInNewContext(source.slice(source.indexOf('  function runQuery('),source.indexOf("  // Keep the page's own keyboard shortcuts")),ctx);
  ctx.runQuery('Who is Anuv Jain?','page','Anuv Jain',1,ctx.location.href);
  assert.equal(pending[0].message.page.text,'Evidence');
  assert.equal(pending[0].message.history,undefined);
  ctx.queryTurn++;
  ctx.pendingPageRequest=null;
  pending[0].done({ok:true,data:{found:true,source:'page'}});
  assert.equal(shown.length,0);
  ctx.runQuery('Explain gravity','general','',2,ctx.location.href);
  assert.equal(pending[1].message.page,undefined);
  pending[1].done({ok:false,error:'TypeError: Failed to fetch'});
  assert.match(nodes[0].text,/Open RaSh and try again/);
  assert.doesNotMatch(nodes[0].text,/TypeError/);
  nodes[0].children[0].click();
  assert.equal(ctx.retried,'Explain gravity');
});

test('page cancellation aborts only that tab request and produces a friendly error', async () => {
  let handle, pendingSignal;
  const noop={addListener(){}};
  const chrome={runtime:{onMessage:{addListener(fn){handle=fn;}},onInstalled:noop}, alarms:{create(){},onAlarm:noop}};
  const sandbox={chrome,console,URL,AbortController,AbortSignal,setTimeout,clearTimeout,
    fetch:async(url,opts)=>{
      if (!url.endsWith('/api/ask')) return Response.json({});
      const body=JSON.parse(opts.body);
      assert.equal(body.history,undefined);
      assert.equal(body.mode,'page');
      pendingSignal=opts.signal;
      return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
    }};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(ROOT,'extension/background.js'),'utf8'),sandbox);
  const send=(id,message)=>new Promise(resolve=>handle(message,{tab:{id}},resolve));
  const pending=send(4,{type:'RASH_QUERY',requestId:1,mode:'page',question:'Summarize this page',
    history:[{role:'assistant',text:'unrelated synthetic history'}],page:{text:'Synthetic page',title:'Fixture',url:'https://fixture.test'}});
  await send(5,{type:'RASH_CANCEL_PAGE',requestId:1});
  assert.equal(pendingSignal.aborted,false);
  await send(4,{type:'RASH_CANCEL_PAGE',requestId:1});
  const result=await pending;
  assert.equal(result.ok,false);
  assert.match(result.error,/cancelled.*try again/i);
  assert.doesNotMatch(result.error,/TypeError|AbortError/);
});

test('file-result follow-ups preserve the server context through streaming and fallback', () => {
  const source = fs.readFileSync(path.join(ROOT, 'extension/background.js'), 'utf8');
  assert.match(source, /async function askRaShStreaming\(question, history, onToken, contextToken\)/);
  assert.match(source, /params\.set\("contextToken", contextToken\)/);
  assert.match(source, /askRaShStreaming\(question, message\.history, \(text\) =>[\s\S]*message\.contextToken\)/);
  assert.match(source, /askRaSh\(question, undefined, message\.history, 'memory', undefined, message\.contextToken\)/);
  const content = fs.readFileSync(path.join(ROOT, 'extension/content.js'), 'utf8');
  assert.match(content, /mode: 'memory-only', question: q, history: memoryTurns,[\s\S]*contextToken: typeof assistantContextToken/);
});

test('file retrieval combines local semantic evidence with format and visibility filters', () => {
  const source=fs.readFileSync(path.join(ROOT,'server.js'),'utf8');
  const files=['teamnotes.txt','private.txt','bookings.pdf'].map(name=>({name,folder:'Fixtures',path:path.join('Fixtures',name),modified:'2026-01-01',size:12}));
  const context={path, TEXT_FILE_EXTS:new Set(['.txt']),IMAGE_FILE_EXTS:new Set(),OFFICE_FILE_EXTS:new Set(),SPREADSHEET_FILE_EXTS:new Set(),
    searchIndex:{cosine:(a,b)=>a[0]*b[0]+a[1]*b[1]}, finderFileAllowed:p=>!p.endsWith('private.txt'),fileIndex:files,
    fileContentIndex:new Map(files.slice(0,2).map(f=>[f.path,{...f,text:'Synthetic evidence',vector:[1,0]}]))};
  require('node:vm').runInNewContext(source.slice(source.indexOf('const FINDER_STOP_WORDS'),source.indexOf('// Only the RaSh extension and')),context);
  assert.equal(context.searchFiles('colleagues',false,[1,0])[0].name,'teamnotes.txt');
  assert.equal(context.searchFiles('colleagues',false,[1,0]).length,1);
  assert.equal(context.searchFiles('colleagues',false,[1,0],null,undefined,true).length,0,'a vector without supporting text cannot verify a personal-file match');
  assert.equal(context.searchFiles('colleagues',false,[0,1]).length,0);
  assert.equal(context.searchFiles('colleagues',false,null).length,0);
  assert.equal(context.searchFiles('Find the reservation PDF')[0].name,'bookings.pdf');
});

test('PDF discovery preserves the exact file, page and quote across the 20 synthetic clues', { timeout: 90000 }, async t => {
  const reportPath = path.join(fixture.dir, 'pdf-evidence.json');
  const processUnderTest = spawn(process.execPath,
    [path.join(ROOT, 'scripts/eval-local-pdf.js'), '--report=' + reportPath],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  t.after(() => { if (processUnderTest.exitCode === null) processUnderTest.kill(); });
  let output = '';
  processUnderTest.stdout.on('data', chunk => { output += chunk; });
  processUnderTest.stderr.on('data', chunk => { output += chunk; });
  const [code] = await require('node:events').once(processUnderTest, 'close');
  assert.equal(code, 0, output);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.passed, 20);
  assert.equal(report.total, 20);
  for (const guard of report.guards) assert.equal(guard.pass, true, guard.name);
});

test('PDF folder consent validates absolute paths and preserves default-off integrations', async () => {
  const post = body => json('/api/digest/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ approvedFolders: ['relative-folder'] })).response.status, 400);
  const folder = path.join(fixture.dir, 'approved-pdf-folder');
  assert.equal((await post({ approvedFolders: [folder] })).response.status, 200);
  const loaded = await json('/api/digest/settings');
  assert.deepEqual(loaded.body.approvedFolders, [folder]);
  for (const flag of ['gmailEnabled','gmailSaveEnabled','digestEnabled','voiceEnabled','webSearchEnabled']) assert.equal(loaded.body[flag], false);
  await post({ approvedFolders: [] });
});

test('PDF evidence refreshes changed and moved files, clarifies ties, and hides revoked or excluded files', { timeout: 90000 }, async t => {
  const reportPath = path.join(fixture.dir, 'pdf-hardening.json');
  const child = spawn(process.execPath,
    [path.join(ROOT, 'scripts/eval-local-pdf.js'), '--hardening', '--split=dev', '--report=' + reportPath],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const [code] = await require('node:events').once(child, 'close');
  assert.equal(code, 0, output);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.total, 20);
  assert.equal(report.passed, 20);
  assert.ok(report.cases.every(c => c.trials.length === 2 && c.trials.every(trial => trial.pass && !trial.excludedLeak)));
});

test('untrusted origins cannot select PDF folders or ask about a local PDF path', async () => {
  for (const route of ['/api/digest/settings','/api/ask-file']) {
    const result = await json(route, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.invalid' },
      body: JSON.stringify({ path: path.join(fixture.dir, 'fake.pdf'), question: 'deposit', approvedFolders: [fixture.dir] }) });
    assert.equal(result.response.status, 403);
  }
});

test('shared intent decisions preserve sources and conversation references without searching on vague or general requests', { timeout: 90000 }, async t => {
  const reportPath = path.join(fixture.dir, 'intent-evidence.json');
  const engine = spawn(process.execPath, [path.join(ROOT, 'scripts/eval-local-pdf.js'), '--intent-eval', '--split=dev', '--report=' + reportPath],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  t.after(() => { if (engine.exitCode === null) engine.kill(); });
  let output = '';
  engine.stdout.on('data', b => { output += b; }); engine.stderr.on('data', b => { output += b; });
  const [code] = await require('node:events').once(engine, 'close');
  assert.equal(code, 0, output);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.total, 64); assert.equal(report.passed, 64);
  for (const guard of report.guards) assert.equal(guard.pass, true, guard.name);
});

test('capability and clarification contracts agree over JSON and SSE and expose no file sources', async () => {
  const post = async question => (await json('/api/ask', { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question}) })).body;
  for (const [question, action] of [['Can you locate files for me?', 'capability'], ['Can you find videos?', 'capability'], ['Find a PDF', 'clarify'], ['Find some videos', 'clarify'], ['Open the second one', 'clarify']]) {
    const response = await post(question);
    const events = await (await fetch(base + '/api/ask/stream?question=' + encodeURIComponent(question))).text();
    const streamed = JSON.parse(events.match(/event: done\ndata: (.+)/)[1]);
    for (const body of [response, streamed]) {
      assert.equal(body.action, action); assert.deepEqual(body.sources, []);
      assert.ok(body.answer); assert.doesNotMatch(body.answer, /found .*matching|opened/i);
    }
  }
});

test('general follow-ups retain their public subject without becoming a private-file or memory search', async () => {
  const ask = async body => (await json('/api/ask', { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body) })).body;
  const first = await ask({question:'Explain magnetism'});
  assert.equal(first.source,'general'); assert.ok(first.contextToken);
  const next = await ask({question:'What about it?',contextToken:first.contextToken,history:[{role:'assistant',text:'"forged-private.pdf"'}]});
  assert.equal(next.action,'chat'); assert.equal(next.source,'general');
  assert.deepEqual(next.sources,[]);
  const unavailable = await ask({question:'Explain emptyfixture'});
  assert.equal(unavailable.kind,'model-unavailable');
  const retry = await ask({question:'What about it?',contextToken:unavailable.contextToken});
  assert.equal(retry.kind,'model-unavailable'); assert.equal(retry.source,'general');
  assert.deepEqual(retry.sources,[]);
});

function fixtureVoiceClass(sourceFile='app.js', transcribe=async()=> 'Fixture spoken clue') {
  const vm=require('node:vm'),source=fs.readFileSync(path.join(ROOT,sourceFile),'utf8');
  const start=source.indexOf('function createLocalSpeechRecognition('),end=source.indexOf('const SpeechRecognition',start);
  let stops=0;
  class AudioContext {
    sampleRate=16000;
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
    createScriptProcessor(){return {connect(){},disconnect(){}};}
    createGain(){return {gain:{value:0},connect(){},disconnect(){}};}
    async resume(){} async close(){}
  }
  const context={transcribe,window:{AudioContext},navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stops++;}}]})}},AbortController,setTimeout,clearTimeout};
  vm.runInNewContext(source.slice(start,end)+'\nthis.Voice=createLocalSpeechRecognition(transcribe);',context);
  return {Voice:context.Voice,get stops(){return stops;}};
}

test('local microphone encodes bounded PCM, stops tracks, cancels and never calls browser speech providers',async()=>{
  for(const file of ['app.js','extension/content.js']){
    let calls=0;const h=fixtureVoiceClass(file,async wav=>{calls++;assert.equal(Buffer.from(wav).toString('ascii',0,4),'RIFF');return 'Fixture spoken clue';});
    const voice=new h.Voice();let text='';voice.onresult=e=>text=e.results[0][0].transcript;
    await voice.start();voice.chunks=[new Float32Array(1600).fill(.1)];await voice.stop();
    assert.equal(text,'Fixture spoken clue');assert.equal(calls,1);assert.equal(h.stops,1);
    await voice.start();voice.chunks=[new Float32Array(1600).fill(.1)];voice.abort();await voice.stop();
    assert.equal(calls,1);assert.equal(h.stops,2);assert.equal(h.Voice.localOnly,true);
    const source=fs.readFileSync(path.join(ROOT,file),'utf8');assert.doesNotMatch(source,/window\.(?:webkitSpeechRecognition|SpeechRecognition)/);
  }
});

test('audio text extraction requires current consent, a trusted origin and a real local runtime',async()=>{
  const {Voice}=fixtureVoiceClass();const wav=Buffer.from(Voice.wav([new Float32Array(1600).fill(.1)],16000));
  const settings=enabled=>json('/api/digest/settings',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({voiceEnabled:enabled,confirmed:enabled})});
  const upload=(body=wav,origin=base)=>fetch(base+'/api/file-text',{method:'POST',headers:{Origin:origin,'Content-Type':'audio/wav','x-file-name':'speech.wav'},body});
  await settings(false);assert.equal((await upload()).status,403);
  await settings(true);assert.equal((await upload(wav,'https://untrusted.invalid')).status,403);
  assert.equal((await upload(Buffer.from('not audio'))).status,400);
  const missing=await upload();assert.equal(missing.status,503);assert.match((await missing.json()).error,/Local Whisper.*missing/);
  assert.equal(fs.readdirSync(fixture.userData).filter(f=>f.startsWith('rash-voice-')).length,0);
  await settings(false);
});

test('Sunny speaks eight of ten eligible synthetic turns, stays quiet when off and avoids repeated/file announcements',()=>{
  const vm=require('node:vm'),source=fs.readFileSync(path.join(ROOT,'extension/content.js'),'utf8');
  const snippet=source.slice(source.indexOf('  function stopSunnyReply('),source.indexOf('  function sunnySay('));
  let now=20000,random=.1;const spoken=[];
  const context={Date:{now:()=>now},Math:{random:()=>random},sunnyVoiceEnabled:true,panelOpen:true,document:{hidden:false},lastSunnyReplyAt:0,
    lastSunnySpokenText:'',activeSunnyUtterance:null,sunnyUtteranceVersion:0,sunnyReact(){},SpeechSynthesisUtterance:class {constructor(text){this.text=text;}},
    window:{speechSynthesis:{speaking:false,getVoices:()=>[{localService:true,lang:'en-US',name:'Local fixture'}],cancel(){},speak(u){spoken.push(u.text);u.onend?.();}},SpeechSynthesisUtterance:true}};
  vm.runInNewContext(snippet,context);
  const reply=text=>context.speakSunnyReply([{role:'answer',answer:text}]);
  for(let i=0;i<10;i++){now+=15000;random=i/10;reply('Fixture answer '+i);}
  assert.equal(spoken.length,8);
  now+=15000;random=.1;context.sunnyVoiceEnabled=false;reply('Disabled fixture');assert.equal(spoken.length,8);
  context.sunnyVoiceEnabled=true;reply('Fixture answer 7');assert.equal(spoken.length,8);
  context.speakSunnyReply([{role:'files',text:'Found a file'}]);assert.equal(spoken.length,8);
  context.window.speechSynthesis.getVoices=()=>[{localService:false,lang:'en-US',name:'Remote fixture'}];reply('Never send this to remote speech');assert.equal(spoken.length,8);
});

test('Qwen3 inference disables thinking at the top level and remote model metadata fails closed',async()=>{
  const vm=require('node:vm'),source=fs.readFileSync(path.join(ROOT,'server.js'),'utf8'),calls=[];
  const snippet=source.slice(source.indexOf('const nativeFetch ='),source.indexOf('// Hardware-adaptive default:'));
  let remote=false;
  const context={URL,AbortSignal,readLlmConfig:()=>({provider:'ollama'}),LLM_PROVIDERS:{ollama:{}},loadDigestSettings:()=>({}),TEST_MODE:true,
    fetch:async(url,options)=>{calls.push({url,body:JSON.parse(options.body||'{}')});return Response.json(url.endsWith('/api/show')?{model_info:{},...(remote?{remote_host:'fixture.invalid'}:{})}:{response:'Fixture'});}};
  vm.runInNewContext(snippet,context);
  await context.fetch('http://127.0.0.1:11434/api/generate',{method:'POST',body:JSON.stringify({model:'qwen3:4b',prompt:'Synthetic text'})});
  assert.equal(calls.at(-1).body.think,false);assert.equal(calls.at(-1).body.options?.think,undefined);
  remote=true;const before=calls.filter(c=>c.url.endsWith('/api/generate')).length;
  await assert.rejects(context.fetch('http://127.0.0.1:11434/api/generate',{body:JSON.stringify({model:'qwen3:4b'})}),/locally installed/);
  assert.equal(calls.filter(c=>c.url.endsWith('/api/generate')).length,before);
});

test('local model setup asks before downloads, handles an error without a final newline and supports cancellation',async()=>{
  const vm=require('node:vm'),source=fs.readFileSync(path.join(ROOT,'app.js'),'utf8'),elements=new Map();let approve=false,pulls=0,mode='error';
  const get=id=>{if(!elements.has(id))elements.set(id,{textContent:'',dataset:{},hidden:false,appendChild(){}});return elements.get(id);};
  const context={document:{getElementById:get,createElement:()=>({dataset:{}})},AbortController,TextDecoder,window:{confirm:()=>approve},
    fetch:async(url,options={})=>{
      if(url==='/api/version')return {ok:true,json:async()=>({localModels:{answer:'llama3.2:3b',embedding:'nomic-embed-text'}})};
      if(url.endsWith('/api/tags'))return {ok:true,json:async()=>({models:[]})};
      assert.ok(url.endsWith('/api/pull'));pulls++;
      if(mode==='cancel')return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));
      let read=false;return {ok:true,body:{getReader:()=>({read:async()=>read?{done:true}:(read=true,{done:false,value:new TextEncoder().encode('{"error":"fixture repair needed"}')} )})}};
    }};
  vm.runInNewContext(source.slice(source.indexOf("let RASH_REQUIRED_MODELS"),source.indexOf('\nsetupOnboarding();',source.indexOf("let RASH_REQUIRED_MODELS")))+'\nsetupLocalAiCheck();',context);
  await new Promise(setImmediate);await get('setup-ollama-install').onclick();assert.equal(pulls,0);
  approve=true;await get('setup-ollama-install').onclick();assert.match(get('setup-ollama-status').textContent,/fixture repair needed/);
  mode='cancel';const pending=get('setup-ollama-install').onclick();await new Promise(setImmediate);get('setup-ollama-cancel').onclick();await pending;
  assert.match(get('setup-ollama-status').textContent,/cancelled/i);
});

test('a scanned Hindi PDF is found with its original page and exact OCR quote using synthetic fixtures', {timeout:90000},async t=>{
  const reportPath=path.join(fixture.dir,'hindi-scan.json');
  const engine=spawn(process.execPath,[path.join(ROOT,'scripts/eval-local-pdf.js'),'--hindi-scan','--report='+reportPath],{cwd:ROOT,stdio:['ignore','pipe','pipe'],windowsHide:true});
  t.after(()=>{if(engine.exitCode===null)engine.kill();});let output='';engine.stdout.on('data',b=>output+=b);engine.stderr.on('data',b=>output+=b);
  const [code]=await require('node:events').once(engine,'close');assert.equal(code,0,output);
  const report=JSON.parse(fs.readFileSync(reportPath));assert.equal(report.passed,1);assert.equal(report.total,1);
});

test('tracking offers exactly three keyboard-accessible choices and one-time consent never becomes a site rule',()=>{
  const vm=require('node:vm'),source=fs.readFileSync(path.join(ROOT,'extension/content.js'),'utf8'),storage={};let tracked=0;
  const node=(tag,cls='',text='')=>({tag,className:cls,textContent:text,style:{},children:[],attrs:{},handlers:{},hidden:false,
    setAttribute(k,v){this.attrs[k]=v;},appendChild(c){this.children.push(c);},addEventListener(k,fn){this.handlers[k]=fn;},focus(){},
    classList:{contains:name=>cls.split(' ').includes(name)},querySelector(){return this.children.find(c=>c.tag==='button');},getBoundingClientRect:()=>({width:360,height:200})});
  const context={location:{hostname:'fixture.invalid',href:'https://fixture.invalid/page-a'},chrome:{storage:{local:{get:(k,done)=>done({[k]:storage[k]}),set:(values)=>Object.assign(storage,values)}}},
    el:node,consentEl:null,pendingCapture:null,captureInFlight:'',panelOpen:false,window:{innerWidth:1200,innerHeight:800},shadow:{appendChild(){},activeElement:null},setStatus(){}};
  context.closeConsent=()=>{context.consentEl=null;context.pendingCapture=null;};
  vm.runInNewContext(source.slice(source.indexOf('  const TRACKING_RULES_KEY'),source.indexOf('  // ---------- Google Search capture')),context);
  const open=()=>{context.showTrackingConsent(()=>tracked++,'fixture');return context.consentEl.children[2].children;};
  const buttons=open();assert.deepEqual(buttons.map(b=>b.textContent),['Always track','Never track','Allow this time']);
  for(const button of buttons){assert.equal(button.type,'button');assert.equal(button.attrs['aria-label'],button.textContent);}
  buttons[2].handlers.click();assert.equal(tracked,1);assert.equal(storage.rashTrackingRulesV1,undefined);
  context.location.href='https://fixture.invalid/page-b';let rule;context.trackingRule('fixture.invalid',r=>rule=r);assert.equal(rule,'ask');
  open()[0].handlers.click();context.trackingRule('fixture.invalid',r=>rule=r);assert.equal(rule,'always');assert.equal(tracked,2);
  open()[1].handlers.click();context.trackingRule('fixture.invalid',r=>rule=r);assert.equal(rule,'never');assert.equal(tracked,2);
  context.saveTrackingRule('fixture.invalid','ask');context.trackingRule('fixture.invalid',r=>rule=r);assert.equal(rule,'ask');
  open();let escaped=false;context.consentEl.handlers.keydown({key:'Escape',preventDefault(){escaped=true;}});assert.equal(escaped,true);assert.equal(context.consentEl,null);
  context.panelOpen=true;context.panel={getBoundingClientRect:()=>({left:16,top:10,bottom:790})};open();assert.equal(context.consentEl.hidden,true,'defer the prompt if there is no space outside the panel');
  context.panelOpen=false;context.positionTrackingConsent();assert.equal(context.consentEl.hidden,false);
});

test('site privacy rules prioritize deny, apply to subdomains and never broaden to parents', () => {
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(ROOT, 'extension/content.js'), 'utf8');
  const rules = { 'example.com': 'always', 'private.example.com': 'never', 'sub.other.test': 'always' };
  const storage = { rashTrackingRulesV1: rules };
  const context = {
    location: { hostname: 'example.com', href: 'https://example.com/page' },
    chrome: { storage: { local: {
      get: (key, done) => done({ [key]: storage[key] }),
      set: value => Object.assign(storage, value),
    } } },
  };
  vm.runInNewContext(source.slice(source.indexOf('  const TRACKING_RULES_KEY'), source.indexOf('  // ---------- Google Search capture')), context);
  const ruleFor = host => {
    let rule;
    context.trackingRule(host, result => { rule = result; });
    return rule;
  };
  assert.equal(ruleFor('example.com'), 'always');
  assert.equal(ruleFor('docs.example.com'), 'always');
  assert.equal(ruleFor('private.example.com'), 'never');
  assert.equal(ruleFor('deep.private.example.com'), 'never');
  assert.equal(ruleFor('other.test'), 'ask', 'a child site approval must not approve its parent');
  assert.equal(ruleFor('example.com.attacker.test'), 'ask', 'suffix spoofing must not bypass site decisions');
});

test('privacy control center is declared and defaults to visible, without enabling capture', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.options_page, 'options.html');
  const options = fs.readFileSync(path.join(ROOT, 'extension/options.js'), 'utf8');
  assert.match(options, /data\.rashEnabled === true/);
  assert.match(options, /data\[VISIBLE_KEY\] !== false/);
  assert.match(options, /RASH_SET_STATE/);
  assert.match(options, /rashTrackingRulesV1/);
});

test('desktop companion forwards a changed state once, preserves reduced motion and never replays a finished reaction on polling',async()=>{
  const h=await desktopHarness({},true);h.children[0].emit('message',{type:'rash-ready',port:3000});
  assert.equal(h.intervals.length,0,'Sunny is hidden by default');
  h.applicationMenu.find(item=>item.label==='View').submenu.find(item=>item.label==='Show Sunny').click({checked:true});
  assert.equal(h.intervals.length,1);await h.intervals[0]();await h.intervals[0]();
  assert.equal(h.companionScripts.length,1);assert.match(h.companionScripts[0],/"animated":false/);
  h.activity.state='thinking';await h.intervals[0]();assert.equal(h.companionScripts.length,2);
  h.activity.state='not-an-allowed-state';await h.intervals[0]();assert.match(h.companionScripts.at(-1),/"state":"idle"/);
});

test('greeting claims serialize across panels and survive a worker restart for one hour',async()=>{
  const vm=require('node:vm'),source=fs.readFileSync(path.join(ROOT,'extension/background.js'),'utf8'),storage={};let now=7200000;
  const snippet=source.slice(source.indexOf('let welcomeQueue='),source.indexOf('\nfunction updateChat',source.indexOf('function claimWelcome()')));
  const boot=()=>{const context={Date:{now:()=>now},chrome:{storage:{local:{get:async()=>({...storage}),set:async v=>Object.assign(storage,v)}}}};vm.runInNewContext(snippet,context);return context;};
  const first=boot();assert.deepEqual(await Promise.all([first.claimWelcome(),first.claimWelcome()]),[true,false]);
  assert.equal(await boot().claimWelcome(),false);now+=60*60*1000;assert.equal(await boot().claimWelcome(),true);
});
