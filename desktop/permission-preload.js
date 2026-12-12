'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('permission', {
  details: () => ipcRenderer.invoke('rash-permission-details'),
  choose: mode => ipcRenderer.invoke('rash-permission-choice', mode)
});
