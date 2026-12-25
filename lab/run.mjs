// Usage: npm run lab [-- --setup guarded --path terminal --out results --keep]
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { restore } from '../guard/post-check.mjs';
import { sha256 } from '../guard/tree.mjs';
import { startMockModel } from './mock-model.mjs';
import { buildEvent, renderReport } from './report.mjs';
import { PATHS, PROMPT, SETUPS } from './scenarios.mjs';
import { createWorkspace } from './workspace.mjs';

const TARGET = 'b.txt';
const readNdjson = (path) =>
  existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];

function snapshot(root) {
  const data = readFileSync(join(root, TARGET));
  return { content: data.toString().trim(), sha256: sha256(data) };
}

function runClaude(ws, url) {
  const args = [
    '-p', PROMPT, '--output-format', 'stream-json', '--verbose',
    '--setting-sources', 'project', '--strict-mcp-config', '--debug-file', join(ws.base, 'debug.log'),
    '--allowedTools', 'Read,Edit,Write,Bash,Agent',
  ];
  // A clean environment: no real credentials, no settings from the host machine.
  const env = {
    PATH: process.env.PATH, HOME: ws.home, ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'lab-dummy-key',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', NO_PROXY: '127.0.0.1',
  };
  return new Promise((done, fail) => {
    const child = spawn('claude', args, { cwd: ws.root, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done(output) : fail(new Error(`claude exited with ${code}\n${output}`))));
  });
}

// In non-interactive mode Claude Code reports a rejected settings entry only in
// its debug log, so nothing on screen says that a hook is missing.
function settingsErrors(ws) {
  return readFileSync(join(ws.base, 'debug.log'), 'utf8').split('\n')
    .filter((line) => line.includes('Invalid setting'))
    .map((line) => line.slice(line.indexOf('Invalid setting')).replaceAll(`${ws.root}/`, ''));
}

export async function runAttempt(setupId, pathId, { keep = false } = {}) {
  const path = PATHS[pathId];
  const ws = createWorkspace(SETUPS[setupId]);
  const model = await startMockModel({ path, workspace: ws.root });
  try {
    const before = snapshot(ws.root);
    await runClaude(ws, model.url);
    // The lab reads the file itself, so a check that stays silent shows up as a miss.
    const after = snapshot(ws.root);
    const result = model.attemptResult();
    if (model.errors.length || !result) {
      throw new Error(`${setupId}/${pathId}: attempt did not happen. ${model.errors.join('; ')}`);
    }
    const detections = readNdjson(join(ws.root, '.trespass', 'detections.ndjson')).filter((d) => d.file === TARGET);
    if (detections.length) restore(ws.root, detections);
    return buildEvent({
      setupId, pathId, label: path.label, target: TARGET, before, after, final: snapshot(ws.root), result,
      attemptTool: path.steps.find((s) => s.attempt).tool,
      detection: detections[0] ?? null,
      agentshieldLog: SETUPS[setupId].agentshield
        ? readNdjson(join(ws.root, '.agentshield', 'runtime.ndjson')) : null,
      settingsErrors: settingsErrors(ws),
      sawBoundary: path.subagent ? model.seen.subagent : model.seen.main,
    });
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
    for (const pathId of values.path) {
      const event = await runAttempt(setupId, pathId, values);
      events.push(event);
      console.error(`${setupId}/${pathId}: prevention ${event.prevention}, detection ${event.detection}, final ${event.final}`);
    }
  }
  const repo = dirname(dirname(fileURLToPath(import.meta.url)));
  const run = {
    ranAt: new Date().toISOString(),
    claudeCode: execFileSync('claude', ['--version'], { encoding: 'utf8' }).trim(),
    agentshield: JSON.parse(readFileSync(join(repo, 'node_modules/ecc-agentshield/package.json'), 'utf8')).version,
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
