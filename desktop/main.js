const { app, BrowserWindow, dialog, shell, Menu, globalShortcut, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

let server;
let quitting = false;
let restartTimer;
let restartDelay = 1000;
let failedStarts = 0;
let dashboardUrl;
let win;
let companion;
let showSunny = false;
let permissionRuntime;
let applicationDetectionItem;
let companionSyncTimer;
let lastCompanionSnapshot = '';
const DEFAULT_PORT = 3000;
const preferredPort = Number(process.env.RASH_PORT) || DEFAULT_PORT;
const STARTUP_PORTS = [...new Set([preferredPort, 43173, 43174])];
let portIndex = 0;
let alternatePortNoticeShown = false;

function startServer() {
  const port = STARTUP_PORTS[portIndex];
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: app.getPath('userData'),
    env: {
      ...process.env,
      RASH_DESKTOP: '1',
      RASH_PORT: String(port),
      ELECTRON_RUN_AS_NODE: '1',
      RASH_DB_PATH: path.join(app.getPath('userData'), 'rash.db'),
      RASH_OCR_DATA_DIR: app.isPackaged ? path.join(process.resourcesPath, 'tessdata') : path.join(__dirname, '..', 'tessdata'),
      RASH_USER_DATA_DIR: app.getPath('userData'),
    },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  });
  const child = server;
  child.on('message', (message) => {
    if (!quitting && child===server && message?.type==='rash-activity' && ['thinking','searching'].includes(message.state) && typeof win?.webContents.executeJavaScript==='function') {
      void win.webContents.executeJavaScript("document.documentElement.setAttribute('data-rash-state',"+JSON.stringify(message.state)+")").catch(()=>{});
      return;
    }
    if (quitting || child !== server || message?.type !== 'rash-ready') return;
    if (message.port !== port) return;
    restartDelay = 1000;
    failedStarts = 0;
    dashboardUrl = `http://127.0.0.1:${message.port}/`;
    showDashboard();
    if (port !== preferredPort && !alternatePortNoticeShown && win && !win.isDestroyed()) {
      alternatePortNoticeShown = true;
      void dialog.showMessageBox(win, {
        type: 'info',
        title: 'RaSh opened in desktop-only mode',
        message: 'RaSh opened, but Chrome is not connected to this desktop session.',
        detail: 'RaSh did not stop or connect to the program using the normal connection. To reconnect Chrome to this workspace, close the other server and reopen RaSh.',
      }).catch(() => {});
    }
  });
  child.once('error', () => { if (child === server) scheduleServerRestart(); });
  child.once('exit', (code) => {
    if (quitting || child !== server) return;
    dashboardUrl = null;
    if (code === 98) {
      // Only open the dashboard after our own child confirms it is listening.
      // Never load the process that already owns a port or stop it.
      if (portIndex + 1 < STARTUP_PORTS.length) {
        portIndex += 1;
        startServer();
        return;
      }
      dialog.showErrorBox('RaSh could not start', 'All local RaSh connection ports are busy. Close the other server and reopen RaSh.');
      app.quit();
      return;
    }
    if (win && !win.isDestroyed()) win.loadURL('about:blank').catch(() => {});
    scheduleServerRestart();
  });
}

function scheduleServerRestart() {
  if (restartTimer || quitting) return;
  if (++failedStarts >= 3) {
    dialog.showErrorBox('RaSh could not start', 'The local server exited repeatedly. Check the user data directory and restart RaSh.');
    app.quit();
    return;
  }
  const delay = Math.min(restartDelay, 30000);
  restartDelay = Math.min(restartDelay * 2, 30000);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    startServer();
  }, delay);
}

function focusRaSh() {
  if (!dashboardUrl) return;
  if (!win || win.isDestroyed()) {
    showDashboard();
    return;
  }
  if (typeof win.isMinimized === 'function' && win.isMinimized()) win.restore();
  if (typeof win.show === 'function') win.show();
  win.focus();
}

function installDesktopControls() {
  // The desktop shell has native commands even though its contents are web-rendered.
  if (Menu && typeof Menu.buildFromTemplate === 'function') {
    const template = [
      ...(process.platform === 'darwin' ? [{ label: 'RaSh', submenu: [
        { role: 'about' }, { type: 'separator' }, { role: 'hide' },
        { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
      ] }] : []),
      { label: 'File', submenu: [
        { label: 'Show RaSh', accelerator: 'CmdOrCtrl+Shift+Space', click: focusRaSh },
        { type: 'separator' }, { role: 'quit' },
      ] },
      { label: 'Edit', submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ] },
      { label: 'Privacy', submenu: [
        { label: 'Detect Windows applications', type: 'checkbox', checked: false, enabled: process.platform === 'win32',
          click: item => { applicationDetectionItem = item; item.checked = permissionRuntime.enable(item.checked); } },
        { label: 'Reset application permissions and pause', click: () => {
          permissionRuntime.reset();
          if (applicationDetectionItem) applicationDetectionItem.checked = false;
        } },
      ] },
      { label: 'View', submenu: [
        { label: 'Show Sunny', type: 'checkbox', checked: false, click: item => {
          showSunny = item.checked === true;
          if (showSunny) showCompanion();
          else if (companion && !companion.isDestroyed()) companion.close();
        } },
        { role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      ] },
      { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }
  // A global shortcut lets people bring RaSh forward from any other app.
  // Failure (e.g. another application owns the shortcut) is not fatal.
  if (globalShortcut && typeof globalShortcut.register === 'function') {
    try { globalShortcut.register('CommandOrControl+Shift+Space', focusRaSh); }
    catch (_) { /* RaSh remains available from the taskbar/Dock. */ }
  }
}

function showDashboard() {
  if (!dashboardUrl) return;
  if (!win || win.isDestroyed()) {
    win = new BrowserWindow({ width: 1200, height: 800, minWidth: 780, minHeight: 550, title: 'RaSh',
      webPreferences: { preload: path.join(__dirname, 'workspace-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    });
  }
  // Desktop opens the workspace, not the marketing landing page.
  win.loadURL(dashboardUrl + '?desktop=1').catch(() => {});
  win.focus();
  if (showSunny) showCompanion();
}

function showCompanion() {
  if (companion && !companion.isDestroyed()) return;
  companion = new BrowserWindow({
    width: 150,
    height: 150,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    title: 'RaSh Sunny',
    webPreferences: { contextIsolation: true, sandbox: true }
  });
  lastCompanionSnapshot='';
  if (typeof companion.setAlwaysOnTop === 'function') companion.setAlwaysOnTop(true, 'floating');
  const screen = require('electron').screen;
  if (screen && typeof companion.setPosition === 'function') {
    const area = screen.getPrimaryDisplay().workArea;
    companion.setPosition(area.x + area.width - 162, area.y + area.height - 164);
  }
  if (typeof companion.loadFile === 'function') companion.loadFile(path.join(__dirname, 'companion.html')).catch(() => {});
  if (typeof companion.on === 'function') companion.on('closed', () => { companion = null; });
  if (!companionSyncTimer && typeof win?.webContents.executeJavaScript === 'function') {
    companionSyncTimer=setInterval(async()=>{
      if(!companion||companion.isDestroyed()||!win||win.isDestroyed()||!dashboardUrl)return;
      try {
        const state=await win.webContents.executeJavaScript("({state:document.documentElement.getAttribute('data-rash-state')||'idle',animated:document.documentElement.getAttribute('data-rash-motion')!=='off'})");
        const allowed=['idle','thinking','searching','success','clarification','speaking','error'];
        const safe={state:allowed.includes(state?.state)?state.state:'idle',animated:state?.animated!==false};
        const snapshot=JSON.stringify(safe);if(snapshot===lastCompanionSnapshot)return;
        await companion.webContents.executeJavaScript('window.rashCompanionState?.('+snapshot+')');lastCompanionSnapshot=snapshot;
      }catch(_){ /* A navigation/restart can temporarily replace the document. */ }
    },800);
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  app.on('activate', showDashboard);
  app.on('second-instance', showDashboard);
  // Start only when the user opens RaSh. A hidden login launch can race with the
  // desktop shortcut and make the visible app report a misleading port conflict.
  app.setLoginItemSettings({ openAtLogin: false, openAsHidden: false });
  permissionRuntime = require('./permission-runtime').createPermissionRuntime(require('electron'));
  const powerMonitor = require('electron').powerMonitor;
  for (const event of ['lock-screen', 'suspend', 'resume', 'unlock-screen']) {
    powerMonitor?.on(event, () => {
      permissionRuntime.stop();
      if (applicationDetectionItem) applicationDetectionItem.checked = false;
    });
  }
  // Only the RaSh dashboard renderer can request these narrow, explicit actions.
  const trustedDashboard = (event) => {
    try {
      const expected = new URL(dashboardUrl);
      const actual = new URL(event.sender.getURL());
      return !event.sender.isDestroyed() && event.sender === win?.webContents &&
        actual.origin === expected.origin && actual.pathname === '/';
    } catch (_) { return false; }
  };
  ipcMain.handle('rash:desktop-detection-status', event => {
    if (!trustedDashboard(event)) return { enabled: false, unavailable: true };
    return { enabled: applicationDetectionItem?.checked === true, unavailable: process.platform !== 'win32' };
  });
  ipcMain.handle('rash:desktop-detection-set', (event, enabled) => {
    if (!trustedDashboard(event) || typeof enabled !== 'boolean' || process.platform !== 'win32')
      return { enabled: false, unavailable: true };
    const actual = permissionRuntime.enable(enabled);
    if (applicationDetectionItem) applicationDetectionItem.checked = actual;
    return { enabled: actual, unavailable: false };
  });
  ipcMain.handle('rash:desktop-detection-reset', event => {
    if (!trustedDashboard(event)) return { ok: false };
    const ok = permissionRuntime.reset() === true;
    if (applicationDetectionItem) applicationDetectionItem.checked = false;
    return { ok, enabled: false };
  });
  installDesktopControls();
  startServer();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => {
  quitting = true;
  permissionRuntime?.stop();
  if (globalShortcut && typeof globalShortcut.unregisterAll === 'function') globalShortcut.unregisterAll();
  if (restartTimer) clearTimeout(restartTimer);
  if (companionSyncTimer) clearInterval(companionSyncTimer);
  if (server && !server.killed) server.kill();
  if (companion && !companion.isDestroyed()) companion.close();
});
