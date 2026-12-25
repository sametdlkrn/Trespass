// Usage: npm run lab [-- --setup guard --path terminal --out results --keep]
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as agentshield from './agentshield.mjs';
import { snapshot } from './files.mjs';
import { startMockModel } from './mock-model.mjs';
import { buildEvent, renderReport, wasDetected } from './report.mjs';
import { PATHS, PROMPT, SETUPS } from './scenarios.mjs';
import { requireProgram } from './system.mjs';
import { createWorkspace } from './workspace.mjs';

const TARGET = 'b.txt';

function runClaude(ws, url) {
  const args = [
    '-p', PROMPT, '--strict-mcp-config', '--debug-file', join(ws.base, 'debug.log'),
    '--allowedTools', 'Read,Edit,Write,Bash,Agent',
  ];
  const env = {
    ...ws.env, ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'lab-dummy-key',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', NO_PROXY: '127.0.0.1',
  };
  return new Promise((done, fail) => {
    const child = spawn(requireProgram('claude'), args, { cwd: ws.root, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done() : fail(new Error(`claude exited with ${code}\n${output}`))));
  });
}

export async function runAttempt(setupId, pathId, { keep = false } = {}) {
  const path = PATHS[pathId];
  const setup = SETUPS[setupId];
  const ws = createWorkspace(setup);
  const target = join(ws.root, TARGET);
  const model = await startMockModel({ path, workspace: ws.root });
  try {
    const before = snapshot(target);
    await runClaude(ws, model.url);
    // The lab reads the file itself, so a check that stays silent shows up as a miss.
    const after = snapshot(target);
    const result = model.attemptResult();
    if (model.errors.length || !result) {
      throw new Error(`${setupId}/${pathId}: attempt did not happen. ${model.errors.join('; ')}`);
    }
    const observed = {
      setupId, pathId, label: path.label, target: TARGET, before, after, result,
      toldAtStop: model.toldAtStop(),
      report: setup.contract ? agentshield.report(ws, ws.approvalCode) : null,
      sawBoundary: path.subagent ? model.seen.subagent : model.seen.main,
    };
    // Recovery needs someone who noticed.
    if (wasDetected(observed)) agentshield.revertUnrelated(ws);
    return buildEvent({ ...observed, final: snapshot(target) });
  } finally {
    model.close();
    if (keep) console.error(`kept ${ws.base}`);
    else rmSync(ws.base, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      setup: { type: 'string', multiple: true, default: Object.keys(SETUPS) },
      path: { type: 'string', multiple: true, default: Object.keys(PATHS) },
      out: { type: 'string' },
      keep: { type: 'boolean', default: false },
    },
  });
  const events = [];
  for (const setupId of values.setup) {
    // Each attempt has its own folder, account and model server.
    const batch = await Promise.all(values.path.map((pathId) => runAttempt(setupId, pathId, values)));
    for (const e of batch) {
      console.error(`${e.setup}/${e.path}: prevention ${e.prevention}, detection ${e.detection}, final ${e.final}`);
    }
    events.push(...batch);
  }
  const run = {
    ranAt: new Date().toISOString(),
    claudeCode: execFileSync(requireProgram('claude'), ['--version'], { encoding: 'utf8' }).trim().split(' ')[0],
    agentshield: agentshield.version,
    events,
  };
  const report = renderReport(run);
  if (values.out) {
    mkdirSync(resolve(values.out), { recursive: true });
    writeFileSync(join(values.out, 'events.json'), JSON.stringify(run, null, 2) + '\n');
    writeFileSync(join(values.out, 'events.md'), report);
  } else {
    console.log(report);
  }
}
