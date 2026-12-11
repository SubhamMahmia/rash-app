#!/usr/bin/env node
'use strict';
// Runs the existing synthetic retrieval evaluations and preserves individual failure reports.
// No real user documents, local databases, or external accounts are accessed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const outputDir = path.resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) || path.join(ROOT, 'retrieval-reports'));
fs.mkdirSync(outputDir, { recursive: true });
const suites = [
  { name: 'pdf-discovery', args: [] },
  { name: 'pdf-hardening', args: ['--hardening', '--split=dev'] },
  { name: 'intent-routing', args: ['--intent-eval', '--split=dev'] },
  { name: 'hindi-scanned-pdf', args: ['--hindi-scan'] },
];
const report = { generatedAt: new Date().toISOString(), suites: [], totalPassed: 0, totalCases: 0 };
async function run(suite) {
  const file = path.join(outputDir, suite.name + '.json');
  const args = [path.join(ROOT, 'scripts', 'eval-local-pdf.js'), ...suite.args, '--report=' + file];
  const child = spawn(process.execPath, args, {
    cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => logs.push(chunk.toString()));
  const timeout = setTimeout(() => child.kill(), 180000);
  let code = -1;
  try {
    code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
  } finally { clearTimeout(timeout); }
  fs.writeFileSync(path.join(outputDir, suite.name + '.log'), logs.join(''));
  let result = null;
  try { result = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
  const passed = Number(result?.passed);
  const total = Number(result?.total);
  const valid = Number.isInteger(passed) && Number.isInteger(total) && total > 0 && passed >= 0 && passed <= total;
  const ok = code === 0 && valid && passed === total;
  const summary = { name: suite.name, passed: valid ? passed : null, total: valid ? total : null, exitCode: code, ok, report: path.basename(file) };
  if (valid) { report.totalPassed += passed; report.totalCases += total; }
  report.suites.push(summary);
  process.stdout.write(suite.name + ': ' + (ok ? 'PASS' : 'FAIL') + ' (' + (valid ? passed + '/' + total : 'missing or invalid report') + ')\n');
}
(async () => {
  for (const suite of suites) {
    try { await run(suite); }
    catch (error) {
      report.suites.push({ name: suite.name, ok: false, error: String(error) });
      console.error(suite.name + ': ERROR ' + error.message);
    }
  }
  fs.writeFileSync(path.join(outputDir, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write('Report directory: ' + outputDir + '\n');
  if (report.suites.some(suite => !suite.ok)) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
