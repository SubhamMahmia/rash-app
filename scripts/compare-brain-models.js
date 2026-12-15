#!/usr/bin/env node
// Compare two locally installed Ollama answer models against the same RaSh memory fixtures.
// Each run uses scripts/eval-ask.js, which creates a disposable database.
// Usage: node scripts/compare-brain-models.js [baseline-model] [candidate-model]
// Example: node scripts/compare-brain-models.js llama3.2:3b qwen3.5:9b
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const models = process.argv.slice(2);
if (models.length > 2 || models.some(m => !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,100}$/.test(m))) {
  console.error('Usage: node scripts/compare-brain-models.js [baseline-model] [candidate-model]');
  process.exit(2);
}
const [baseline, candidate] = [models[0] || 'llama3.2:3b', models[1] || 'qwen3.5:9b'];
if (baseline === candidate) {
  console.error('Select two different models.');
  process.exit(2);
}
const api = 'http://127.0.0.1:11434';
async function main() {
  let tags;
  try {
    const response = await fetch(api + '/api/tags', { signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error('Ollama HTTP ' + response.status);
    tags = (await response.json()).models || [];
  } catch (e) {
    console.error('Ollama is not reachable at ' + api + ': ' + e.message);
    console.error('Start Ollama on your own laptop; this benchmark cannot run in GitHub Actions without local model hardware.');
    process.exitCode = 2;
    return;
  }
  const installed = new Set(tags.map(m => m.name));
  const missing = [baseline, candidate].filter(m => !installed.has(m) && !installed.has(m + ':latest'));
  if (missing.length) {
    console.error('Missing local models: ' + missing.join(', '));
    console.error('Download each explicitly with: ollama pull <model>');
    process.exitCode = 2;
    return;
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rash-brain-bench-'));
  const summary = [];
  try {
    for (const model of [baseline, candidate]) {
      const report = path.join(temp, summary.length + '.json');
      console.log('\n=== RaSh memory evaluation: ' + model + ' ===');
      const run = spawnSync(process.execPath, [
        path.join(__dirname, 'eval-ask.js'),
        '--answer-model=' + model,
        '--report=' + report
      ], { cwd: path.join(__dirname, '..'), stdio: 'inherit', env: process.env });
      if (run.error) throw run.error;
      if (!fs.existsSync(report)) {
        throw new Error('No evaluation report from ' + model + ' (exit code ' + run.status + ')');
      }
      const result = JSON.parse(fs.readFileSync(report, 'utf8'));
      summary.push({ model, score: result.passed + '/' + result.total,
        accuracyPct: Number((100 * result.passed / result.total).toFixed(1)),
        medianSeconds: Number((result.medianMs / 1000).toFixed(2)),
        slowestSeconds: Number((result.slowestMs / 1000).toFixed(2)),
        failures: result.cases.filter(c => !c.pass).map(c => ({ question: c.q, reason: c.why })),
        testExitCode: run.status });
    }
    console.log('\n=== Side-by-side results (synthetic memory tests) ===');
    console.table(summary.map(({ model, score, accuracyPct, medianSeconds, slowestSeconds, testExitCode }) =>
      ({ model, score, accuracyPct, medianSeconds, slowestSeconds, testExitCode })));
    const destination = path.resolve(process.cwd(), 'brain-model-comparison.json');
    fs.writeFileSync(destination, JSON.stringify({
      note: 'Local synthetic memory benchmark only; not an overall intelligence or privacy score.',
      generatedAt: new Date().toISOString(),
      results: summary
    }, null, 2));
    console.log('Comparison saved: ' + destination);
    if (summary.some(s => s.testExitCode !== 0)) process.exitCode = 1;
  } catch (e) {
    console.error('Benchmark failed: ' + e.message);
    process.exitCode = 2;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 2; });
