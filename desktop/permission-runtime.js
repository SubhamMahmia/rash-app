'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { ApplicationPermissions } = require('./application-permissions');
const { encryptedRuleStore } = require('./permission-engine');
const { readForeground } = require('./windows-foreground');

function createPermissionRuntime({ app, BrowserWindow, ipcMain, safeStorage, screen, dialog }) {
  let popup = null, pending = null, timer = null;
  const popupFile = path.join(__dirname, 'permission-popup.html');
  const popupUrl = pathToFileURL(popupFile).href;
  function closePrompt() {
    const previous = popup;
    popup = null; pending = null;
    if (previous && !previous.isDestroyed()) previous.close();
  }
  const controller = new ApplicationPermissions({
    store: encryptedRuleStore(path.join(app.getPath('userData'), 'application-permissions.bin'), safeStorage),
    probe: () => readForeground({ ignorePid: -1 }),
    ownProcess: pid => pid === process.pid || [popup].some(window =>
      window && !window.isDestroyed() && window.webContents.getOSProcessId?.() === pid),
    ownPopupFocused: () => !!popup && !popup.isDestroyed() && popup.isFocused(),
    closePrompt,
    onError: () => dialog.showErrorBox('Application access is blocked', 'RaSh could not load or save encrypted permissions. Detection stays off. Resolve the storage problem and restart RaSh.'),
    prompt(request, available) {
      closePrompt();
      pending = { request, available };
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      const width = Math.min(560, area.width), height = Math.min(630, area.height);
      const window = popup = new BrowserWindow({
        width, height, x: Math.round(area.x + (area.width - width) / 2),
        y: Math.round(area.y + (area.height - height) / 2),
        title: 'RaSh � Application permission', show: false, resizable: false,
        minimizable: false, maximizable: false, alwaysOnTop: true, autoHideMenuBar: true,
        webPreferences: { preload: path.join(__dirname, 'permission-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
      });
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', event => event.preventDefault());
      window.once('ready-to-show', () => { if (popup === window) window.show(); });
      window.once('closed', () => {
        if (popup === window) {
          popup = null; pending = null;
          controller.engine.decide(request, 'dismiss');
        }
      });
      window.loadFile(popupFile).catch(closePrompt);
    }
  });
  function trusted(event) {
    return popup && !popup.isDestroyed() && event.sender === popup.webContents &&
      event.senderFrame === popup.webContents.mainFrame && event.senderFrame.url === popupUrl;
  }
  ipcMain.handle('rash-permission-details', event => trusted(event) && pending
    ? { appId: pending.request.appId, available: pending.available } : null);
  ipcMain.handle('rash-permission-choice', async (event, mode) => {
    if (!trusted(event) || !pending) return false;
    return controller.decide(pending.request, mode);
  });
  return {
    enable(value) {
      if (timer) clearInterval(timer);
      timer = null;
      const enabled = process.platform === 'win32' && controller.enable(value);
      if (enabled) { timer = setInterval(() => { void controller.tick().catch(() => controller.enable(false)); }, 1500); }
      return enabled;
    },
    reset() { return controller.resetRules(); },
    stop() { if (timer) clearInterval(timer); timer = null; controller.enable(false); }
  };
}
module.exports = { createPermissionRuntime };
