const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

let server;
let quitting = false;
let restartTimer;
let restartDelay = 1000;
let failedStarts = 0;
let dashboardUrl;
let win;

function startServer() {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: app.getPath('userData'),
    env: {
      ...process.env,
      RASH_DESKTOP: '1',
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
    if (quitting || child !== server || message?.type !== 'rash-ready') return;
    if (message.port !== (Number(process.env.RASH_PORT) || 3000)) return;
    restartDelay = 1000;
    failedStarts = 0;
    dashboardUrl = `http://127.0.0.1:${message.port}/`;
    showDashboard();
  });
  child.once('error', scheduleServerRestart);
  child.once('exit', (code) => {
    if (quitting || child !== server) return;
    dashboardUrl = null;
    if (code === 98) {
      dialog.showErrorBox('RaSh could not start', 'The local RaSh port is already in use. Close the other server and reopen RaSh.');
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
    win = new BrowserWindow({ width: 1200, height: 800, title: 'RaSh', webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } });
    win.webContents.on('will-navigate', (event, url) => {
      if (new URL(url).origin !== new URL(dashboardUrl).origin) event.preventDefault();
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    });
  }
  win.loadURL(dashboardUrl).catch(() => {});
  win.focus();
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  app.on('activate', showDashboard);
  app.on('second-instance', showDashboard);
  // Start only when the user opens RaSh. A hidden login launch can race with the
  // desktop shortcut and make the visible app report a misleading port conflict.
  startServer();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => {
  quitting = true;
  if (restartTimer) clearTimeout(restartTimer);
  if (server && !server.killed) server.kill();
});
