'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');

const model = path.resolve('tessdata', 'eng.traineddata');
const expected = '5dc5d8d640a212c9d6184921ba103b186f50e0fed9ee716c53e6b312b400d747';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function provision() {
  if (!fs.existsSync(model)) {
    const response = await fetch('https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error('OCR download returned HTTP ' + response.status);
    const bytes = gunzipSync(Buffer.from(await response.arrayBuffer()), { maxOutputLength: 20_000_000 });
    assert.equal(digest(bytes), expected, 'OCR model checksum mismatch');
    fs.mkdirSync(path.dirname(model), { recursive: true });
    fs.writeFileSync(model, bytes, { flag: 'wx' });
  }
  assert.equal(digest(fs.readFileSync(model)), expected, 'OCR model checksum mismatch');
}
async function smoke() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'rash-smoke-'));
  const pick = net.createServer();
  await new Promise((resolve, reject) => { pick.once('error', reject); pick.listen(0, '127.0.0.1', resolve); });
  const port = pick.address().port;
  await new Promise((resolve, reject) => pick.close((error) => error ? reject(error) : resolve()));
  const child = spawn(process.execPath, ['server.js'], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: {
    ...process.env, RASH_TEST_MODE: '1', RASH_DESKTOP: '1', RASH_PORT: String(port), RASH_USER_DATA_DIR: data,
    RASH_DB_PATH: path.join(data, 'rash.db'),
  } });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server readiness timeout: ' + stderr)), 25000);
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error('Server exited: ' + code + ' ' + stderr)); });
      child.on('message', (msg) => { if (msg?.type === 'rash-ready' && msg.port === port) { clearTimeout(timer); resolve(); } });
    });
    const root = 'http://127.0.0.1:' + port;
    for (const resource of ['/', '/app.js', '/style.css']) {
      const response = await fetch(root + resource, { signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200, resource);
      assert.ok((await response.text()).length > 0, resource);
    }
    const blocked = await fetch(root, { headers: { Origin: 'https://untrusted.example' }, signal: AbortSignal.timeout(5000) });
    assert.equal(blocked.status, 403);
    assert.ok(fs.existsSync(path.join(data, 'rash.db')));
  } finally {
    if (child.exitCode == null && child.signalCode == null) {
      await new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
    }
    fs.rmSync(data, { force: true, recursive: true });
  }
}
function verify(target, arch) {
  assert.ok(target === 'mac' || target === 'win');
  const dist = path.resolve('dist');
  const names = fs.readdirSync(dist, { recursive: true });
  const ext = target === 'mac' ? '.dmg' : '.exe';
  const installer = fs.readdirSync(dist).find((name) => name.endsWith('-' + arch + ext) && name.startsWith('RaSh-'));
  assert.ok(installer, 'Missing expected installer');
  assert.ok(fs.statSync(path.join(dist, installer)).size > 1_000_000, 'Installer appears incomplete');
  const archives = names.filter((name) => path.basename(name) === 'app.asar');
  assert.ok(archives.length, 'Missing packaged application');
  const privatePath = /(?:^|\/)(?:rash\.db[^/]*|gmail-[^/]*\.json|vault\.pin|autofill-profile\.json|digest-settings\.json|\.env(?:\.[^/]+)?|rash-(?:inbox|attachments))(?:\/|$)/i;
  const check = (name) => assert.ok(!privatePath.test(name.replaceAll('\\', '/')), 'Unexpected user-data path in package: ' + name);
  names.forEach(check);
  for (const archive of archives) {
    const fd = fs.openSync(path.join(dist, archive), 'r');
    try {
      const prefix = Buffer.alloc(16);
      assert.equal(fs.readSync(fd, prefix, 0, 16, 0), 16);
      const length = prefix.readUInt32LE(12);
      assert.ok(length > 0 && length < 20_000_000, 'Invalid application archive index');
      const json = Buffer.alloc(length);
      assert.equal(fs.readSync(fd, json, 0, length, 16), length);
      const index = JSON.parse(json.toString()).files;
      const walk = (entries, prefix = '') => {
        for (const [name, entry] of Object.entries(entries)) {
          const item = prefix + name; check(item);
          if (entry.files) walk(entry.files, item + '/');
        }
      };
      walk(index);
      assert.ok(index.desktop?.files?.['main.js']);
      assert.ok(index.extension?.files?.['manifest.json']);
    } finally { fs.closeSync(fd); }
    const resourceModel = path.join(path.dirname(path.join(dist, archive)), 'tessdata', 'eng.traineddata');
    assert.equal(digest(fs.readFileSync(resourceModel)), expected, 'Packaged OCR data mismatch');
  }
  const sha = digest(fs.readFileSync(path.join(dist, installer)));
  fs.writeFileSync(path.join(dist, 'SHA256SUMS.txt'), sha + '  ' + installer + '\n');
  console.log('Verified installer, local data exclusions and packaged OCR model: ' + installer);
}
const [action, target, arch] = process.argv.slice(2);
(async () => {
  if (action === 'provision') await provision();
  else if (action === 'smoke') await smoke();
  else if (action === 'verify') verify(target, arch);
  else throw new Error('Expected provision, smoke or verify');
})().catch((error) => { console.error(error); process.exitCode = 1; });
