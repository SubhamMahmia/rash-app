const fs = require('fs');
const path = require('path');

const startupFolder = process.env.APPDATA + '\\Microsoft\\Windows\\Start Menu\\Programs\\Startup';
const vbsContent = `Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\\Users\\Shubh\\memoro-app"
WshShell.Run "node server.js", 0, False`;

const outPath = path.join(startupFolder, 'rash-server.vbs');
fs.writeFileSync(outPath, vbsContent);
console.log('Done! RaSh will auto-start with Windows.');
console.log('File created at: ' + outPath);
