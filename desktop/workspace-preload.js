'use strict';
// Expose ONLY explicit, user-initiated desktop permission commands. No raw IPC or file access.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('rashDesktop', Object.freeze({
  getDetectionStatus: () => ipcRenderer.invoke('rash:desktop-detection-status'),
  setDetectionEnabled: enabled => ipcRenderer.invoke('rash:desktop-detection-set', enabled === true),
  resetApplicationPermissions: () => ipcRenderer.invoke('rash:desktop-detection-reset'),
}));
