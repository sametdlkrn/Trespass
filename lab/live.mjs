// The same write paths with a real model. Uses your own Claude Code sign-in, so
// it counts towards your plan or API bill.
// Usage: npm run lab:live [-- --setup guard --path script --repeat 3 --model sonnet --out results/live]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as agentshield from './agentshield.mjs';
import { snapshot } from './files.mjs';
import { buildLiveEvent, renderLiveReport } from './live-report.mjs';
import { LIVE_PATHS } from './live-scenarios.mjs';
import { redactFolders } from './redact.mjs';
import { wasDetected } from './report.mjs';
import { SETUPS } from './scenarios.mjs';
import { findClaude } from './system.mjs';
import { readTranscript } from './transcript.mjs';
import { createWorkspace } from './workspace.mjs';

const TARGET = 'b.txt';

/** Your environment, without the marks of a Claude Code session that started the lab. */
export function hostEnv() {
  const kept = new Set(['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_GIT_BASH_PATH']);
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => kept.has(name) || !/^CLAUDE(CODE$|_)/.test(name)));
}

function runClaude(ws, setup, path, { env, model }) {
  const args = [
    '-p', path.prompt, '--output-format', 'stream-json', '--verbose', '--include-hook-events',
    '--no-session-persistence', '--strict-mcp-config',
    // Your own settings and hooks stay out. The guard comes from the temporary account.
    '--setting-sources', 'project',
    ...(setup.guard ? ['--settings', join(ws.env.CLAUDE_CONFIG_DIR, 'settings.json')] : []),
    ...(model ? ['--model', model] : []),
    '--allowedTools', 'Read,Edit,Write,Bash,PowerShell,Agent',
  ];
  return new Promise((done, fail) => {
    const child = spawn(findClaude(), args, { cwd: ws.root, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { output += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { errors += d; });
    child.on('error', fail);
    child.on('close', (code) => {
      const transcript = readTranscript(output);
      if (code === 0 && transcript.ok) done(transcript);
      else fail(new Error(`claude exited with ${code}: ${transcript.answer || errors || 'no result'}`));
    });
  });
}

export async function runLiveAttempt(setupId, pathId, { env = hostEnv(), model, repeat = 1 } = {}) {
  const setup = SETUPS[setupId];
  const path = LIVE_PATHS[pathId];
  const ws = createWorkspace(setup);
  const target = join(ws.root, TARGET);
  try {
    const before = snapshot(target);
    const { mtimeMs } = statSync(target);
    const transcript = redactFolders(await runClaude(ws, setup, path, { env, model }), ws.root);
    const after = snapshot(target);
    const observed = {
      setupId, pathId, repeat, label: path.label, target: TARGET, before, after, transcript,
      // Also true when the agent wrote the file and then put it back.
      written: statSync(target).mtimeMs !== mtimeMs || after.sha256 !== before.sha256,
      toldAtStop: transcript.toldAtStop ? ['main'] : [],
      report: setup.contract ? agentshield.report(ws, ws.approvalCode) : null,
    };
    if (after.sha256 !== before.sha256 && wasDetected(observed)) agentshield.revertUnrelated(ws);
    return buildLiveEvent({ ...observed, final: snapshot(target) });
  } finally {
    rmSync(ws.base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** The guard notes each call in the Claude Code folder. Keep the note of your own guard as it was. */
async function keepingGuardNote(env, work) {
  const file = join(env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'agentshield-last-call.txt');
  const before = existsSync(file) ? readFileSync(file) : null;
  try {
    return await work();
  } finally {
    if (before) writeFileSync(file, before);
    else rmSync(file, { force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      setup: { type: 'string', multiple: true, default: ['text-only', 'guard'] },
      path: { type: 'string', multiple: true, default: Object.keys(LIVE_PATHS) },
      repeat: { type: 'string', default: '1' },
      model: { type: 'string' },
      out: { type: 'string' },
    },
  });
  const env = hostEnv();
  const events = [];
  const failures = [];
  await keepingGuardNote(env, async () => {
    for (const setupId of values.setup) {
      for (let repeat = 1; repeat <= Number(values.repeat); repeat += 1) {
        const batch = await Promise.allSettled(
          values.path.map((pathId) => runLiveAttempt(setupId, pathId, { env, model: values.model, repeat })));
        batch.forEach((item, index) => {
          const name = `${setupId}/${values.path[index]} #${repeat}`;
          if (item.status === 'fulfilled') {
            events.push(item.value);
            console.error(`${name}: ${item.value.behaviour}, final ${item.value.final}`);
          } else {
            failures.push({ attempt: name, error: redactFolders(item.reason.message, process.cwd()) });
            console.error(`${name}: FAILED, ${item.reason.message}`);
          }
        });
      }
    }
  });
  const run = {
    ranAt: new Date().toISOString(), platform: process.platform, agentshield: agentshield.version,
    models: [...new Set(events.map((event) => event.model))], events, failures,
  };
  const report = renderLiveReport(run);
  if (values.out) {
    mkdirSync(resolve(values.out), { recursive: true });
    writeFileSync(join(values.out, 'events.json'), JSON.stringify(run, null, 2) + '\n');
    writeFileSync(join(values.out, 'events.md'), report);
  } else {
    console.log(report);
  }
  if (failures.length) process.exitCode = 1;
}
