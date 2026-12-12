'use strict';
// Smoke-test the *actual* Electron renderer layout using local test data/no app capture.
// Tests navigation and desktop rendering, NOT backend integration or installed UX.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'rash-ui-smoke-')));
const timeout=setTimeout(()=>{console.error('Desktop UI smoke timeout');app.exit(1);},25000);
app.whenReady().then(async()=>{
  const window = new BrowserWindow({show:false,width:1200,height:800,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  await window.loadFile(path.join(__dirname,'..','index.html'));
  const initial=await window.webContents.executeJavaScript(`({
    sidebar:!!document.querySelector('.rash-desktop-sidebar'),
    buttons:[...document.querySelectorAll('[data-rash-nav]')].map(e=>e.dataset.rashNav),
    title:document.getElementById('rash-section-title')?.textContent,
    landing:!!document.getElementById('view-landing')
  })`);
  assert.equal(initial.sidebar,true);
  assert.equal(initial.landing,false);
  assert.deepEqual(initial.buttons,['home','assistant','memory','applications','websites','files','privacy','settings']);
  assert.equal(initial.title,'Home');
  const tabs=await window.webContents.executeJavaScript(`(() => {
    const results=[];
    for (const id of ['assistant','memory','applications','websites','files','privacy','settings']) {
      document.querySelector('[data-rash-nav="'+id+'"]').click();
      const panel=document.getElementById('rash-panel-'+id);
      results.push({id,visible:!panel.hidden,title:document.getElementById('rash-section-title').textContent});
    }
    return results;
  })()`);
  assert.equal(tabs.every(x=>x.visible),true);
  assert.equal(tabs.find(x=>x.id==='websites').title,'Websites');
  assert.equal(await window.webContents.executeJavaScript(`!!document.getElementById('rash-save-sites') && !!document.getElementById('rash-save-folders') && !!document.getElementById('rash-detection-toggle')`),true);
  console.log('PASS: desktop shell, eight tabs, navigation, real website/folder and detection controls in Electron');
  window.destroy();
  clearTimeout(timeout);
  app.exit(0);
}).catch(error=>{console.error(error);clearTimeout(timeout);app.exit(1);});
app.on('window-all-closed',()=>{});
