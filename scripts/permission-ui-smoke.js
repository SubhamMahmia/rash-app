'use strict';
// Uses only synthetic identity data. Never reads any application content.
const { app, BrowserWindow, ipcMain, safeStorage, screen, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rash-permission-smoke-'));
app.setPath('userData', dir);
let runtime;
const deadline = setTimeout(() => { console.error('Permission UI smoke timed out'); app.exit(1); }, 20000);
app.whenReady().then(async () => {
  assert.equal(safeStorage.isEncryptionAvailable(), true);
  const adapter = require('../desktop/windows-foreground');
  adapter.readForeground = async () => BrowserWindow.getAllWindows().some(w => w.isFocused())
    ? { path: process.execPath, pid: process.pid, started: '100' }
    : { path: 'C:\\Synthetic\\Fixture.exe', pid: 987654, started: '101' };
  runtime = require('../desktop/permission-runtime').createPermissionRuntime({ app, BrowserWindow, ipcMain, safeStorage, screen, dialog });
  assert.equal(BrowserWindow.getAllWindows().length, 0);
  assert.equal(runtime.enable(true), true);
  let window;
  for (let i=0;i<60;i++) {
    window = BrowserWindow.getAllWindows()[0];
    if (window && !window.webContents.isLoading() && await window.webContents.executeJavaScript("document.getElementById('app')?.textContent || ''")) break;
    await new Promise(resolve => setTimeout(resolve,100));
  }
  assert.ok(window);
  const labels = await window.webContents.executeJavaScript("Array.from(document.querySelectorAll('.choices button')).map(b=>b.firstChild.textContent)");
  assert.deepEqual(labels, ['Always Allow','Never Allow','Only This Time','Always Ask']);
  assert.match(await window.webContents.executeJavaScript("document.getElementById('availability').textContent"), /no text reader/);
  const bounds = window.getBounds(), area = screen.getDisplayMatching(bounds).workArea;
  assert.ok(Math.abs(bounds.x + bounds.width/2 - (area.x+area.width/2)) <= 2);
  assert.ok(Math.abs(bounds.y + bounds.height/2 - (area.y+area.height/2)) <= 2);
  assert.equal(await window.webContents.executeJavaScript("typeof require"),'undefined');
  await window.webContents.executeJavaScript("document.querySelector('[data-mode=never_allow]').click()");
  for(let i=0;i<50 && BrowserWindow.getAllWindows().length;i++) await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(BrowserWindow.getAllWindows().length,0);
  const rows=JSON.parse(safeStorage.decryptString(fs.readFileSync(path.join(dir,'application-permissions.bin'))));
  assert.equal(rows[0].mode,'never_allow');
  runtime.stop();
  console.log('PASS: real Electron popup, centered bounds, four choices, isolated preload, encrypted Never Allow; synthetic identity only.');
  clearTimeout(deadline);app.exit(0);
}).catch(error=>{console.error(error);runtime?.stop();clearTimeout(deadline);app.exit(1);});
app.on('window-all-closed',()=>{});
