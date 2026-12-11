const { app, BrowserWindow, dialog, shell, Menu } = require('electron');
const fs = require('fs');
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
let companionSyncTimer;
let lastCompanionSnapshot = '';
let showSunny = false; // Safe first-run default: no always-on-top widget.
let sunnyMenuItem;
function sunnyPreferencePath() {
  return path.join(app.getPath('userData'), 'desktop-preferences.json');
}
function readSunnyPreference() {
  try {
    const data = JSON.parse(fs.readFileSync(sunnyPreferencePath(), 'utf8'));
    return data && data.showSunny === true;
  } catch (_) { return false; }
}
function setSunnyVisible(visible) {
  showSunny = visible === true;
  try {
    const filename = sunnyPreferencePath();
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, JSON.stringify({ showSunny }) + '\\n', { mode: 0o600 });
  } catch (_) {
    // Visibility still changes for this session if the settings file is unwritable.
  }
  if (sunnyMenuItem) sunnyMenuItem.checked = showSunny;
  if (showSunny) {
    if (dashboardUrl) showCompanion();
  } else if (companion && !companion.isDestroyed()) {
    companion.close();
  }
}
function installDesktopMenu() {
  if (!Menu || typeof Menu.buildFromTemplate !== 'function') return;
  const menu = Menu.buildFromTemplate([
    { label: 'RaSh', submenu: [
      { label: 'Show RaSh window', click: () => {
        if (!dashboardUrl) return;
        if (win && !win.isDestroyed()) {
          if (typeof win.show === 'function') win.show();
          win.focus();
        } else showDashboard();
      } },
      { label: 'Show Sunny floating assistant', type: 'checkbox', checked: showSunny,
        click: item => setSunnyVisible(item.checked) },
      { type: 'separator' }, { role: 'quit' },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }] },
  ]);
  sunnyMenuItem = menu.items?.[0]?.submenu?.items?.find(item => item.type === 'checkbox');
  Menu.setApplicationMenu(menu);
}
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
      dialog.showErrorBox('RaSh could not start', 'All of RaSh’s local connection ports are busy. Close the other server and reopen RaSh.');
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

function showDashboard() {
  if (!dashboardUrl) return;
  if (!win || win.isDestroyed()) {
    win = new BrowserWindow({ width: 1200, height: 800, title: 'RaSh' });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    });
  }
  win.loadURL(dashboardUrl).catch(() => {});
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
  showSunny = readSunnyPreference();
  installDesktopMenu();
  app.on('activate', showDashboard);
  app.on('second-instance', showDashboard);
  // Start only when the user opens RaSh. A hidden login launch can race with the
  // desktop shortcut and make the visible app report a misleading port conflict.
  app.setLoginItemSettings({ openAtLogin: false, openAsHidden: false });
  startServer();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => {
  quitting = true;
  if (restartTimer) clearTimeout(restartTimer);
  if (companionSyncTimer) clearInterval(companionSyncTimer);
  if (server && !server.killed) server.kill();
  if (companion && !companion.isDestroyed()) companion.close();
});
