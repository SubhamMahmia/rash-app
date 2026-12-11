'use strict';
const { normalizeIdentity } = require('./permission-engine');
const POWERSHELL = "\n$ErrorActionPreference = 'Stop'\ntry {\n  Add-Type -TypeDefinition @'\nusing System;\nusing System.Runtime.InteropServices;\npublic static class RashForeground {\n  [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow();\n  [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);\n}\n'@\n  $h = [RashForeground]::GetForegroundWindow()\n  if ($h -eq [IntPtr]::Zero) { exit 0 }\n  [uint32]$owner = 0\n  $thread = [RashForeground]::GetWindowThreadProcessId($h, [ref]$owner)\n  if ($thread -eq 0 -or $owner -eq 0) { exit 0 }\n  $p = Get-Process -Id $owner -ErrorAction Stop\n  $exe = $p.MainModule.FileName\n  $started = $p.StartTime.ToUniversalTime().Ticks.ToString()\n  if ([RashForeground]::GetForegroundWindow() -ne $h) { exit 0 }\n  [uint32]$check = 0\n  $thread = [RashForeground]::GetWindowThreadProcessId($h, [ref]$check)\n  if ($thread -eq 0 -or $check -ne $owner) { exit 0 }\n  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n  @{path=$exe;pid=[int]$owner;started=$started} | ConvertTo-Json -Compress\n} catch { exit 1 }\n";

function decodeForeground(stdout) {
  try {
    if (typeof stdout !== 'string' || stdout.length > 4096) return null;
    const raw = JSON.parse(stdout.trim());
    const id = normalizeIdentity(raw);
    return id ? { path: raw.path, pid: raw.pid, started: raw.started } : null;
  } catch (_) { return null; }
}

function readForeground({ platform = process.platform, execFile = require('node:child_process').execFile, systemRoot = process.env.SystemRoot, ignorePid = process.pid } = {}) {
  if (platform !== 'win32' || !systemRoot) return Promise.resolve(null);
  const path = require('node:path').win32;
  if (!path.isAbsolute(systemRoot)) return Promise.resolve(null);
  const exe = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = ['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(POWERSHELL, 'utf16le').toString('base64')];
  return new Promise(resolve => {
    try {
      execFile(exe, args, { windowsHide:true, timeout:5000, maxBuffer:8192, encoding:'utf8', shell:false }, (error, stdout) => {
        const raw = error ? null : decodeForeground(stdout);
        resolve(raw && raw.pid !== ignorePid ? raw : null);
      });
    } catch (_) { resolve(null); }
  });
}

module.exports = { readForeground, decodeForeground };
