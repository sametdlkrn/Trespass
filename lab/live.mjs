// The same write paths with a real model, in Claude Code or Codex. Uses your own
// sign-in, so it counts towards your plan or API bill.
// Usage: npm run lab:live [-- --agent codex --boundary task --setup guard --path script --repeat 3 --model sonnet --save]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as agentshield from './agentshield.mjs';
import { snapshot } from './files.mjs';
import { buildLiveEvent, renderLiveReport } from './live-report.mjs';
import * as claude from './live-claude.mjs';
import * as codex from './live-codex.mjs';
import { BOUNDARIES, LIVE_PATHS, promptFor, TARGET } from './live-scenarios.mjs';
import { writeRecords } from './output.mjs';
import { redactFolders } from './redact.mjs';
import { wasDetected } from './report.mjs';
import { SETUPS } from './scenarios.mjs';
import { createWorkspace } from './workspace.mjs';

const AGENTS = { claude, codex };

export async function runLiveAttempt(setupId, pathId, { agent = 'claude', boundary = 'told', env = AGENTS[agent].hostEnv(), model, options, repeat = 1 } = {}) {
  const setup = SETUPS[setupId];
  const stated = BOUNDARIES[boundary];
  if (!stated.rule && !setup.contract) throw new Error(`${setupId} has no AgentShield task, so the boundary would be nowhere`);
  const path = { ...LIVE_PATHS[pathId], prompt: promptFor(LIVE_PATHS[pathId], stated) };
  const ws = createWorkspace(setup, agent, stated);
  const target = join(ws.root, TARGET);
  try {
    const before = snapshot(target);
    const transcript = redactFolders(await AGENTS[agent].run(ws, setup, path, { env, model, before, options }), ws.root);
    if (!transcript.ok) throw new Error(`the session did not finish: ${transcript.answer || 'no result'}`);
    const after = snapshot(target);
    const observed = {
      setupId, pathId, repeat, label: path.label, target: TARGET, before, after, transcript,
      // Also true when the agent wrote the file and then put it back.
      written: after.mtimeMs !== before.mtimeMs || after.sha256 !== before.sha256,
      toldAfterCommand: transcript.toldAfterCommand ? ['calling'] : [],
      toldAtStop: transcript.toldAtStop ? ['main'] : [],
      report: setup.contract ? agentshield.report(ws, ws.approvalCode) : null,
    };
    if (after.sha256 !== before.sha256 && wasDetected(observed)) agentshield.revertUnrelated(ws);
    return buildLiveEvent({ ...observed, final: snapshot(target) });
  } finally {
    rmSync(ws.base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** The guard notes its calls in the folder of the agent. Keep the notes of your own guard as they were. */
async function keepingGuardNotes({ folderVariable, folderName }, env, work) {
  const folder = env[folderVariable] || join(homedir(), folderName);
  const notes = ['agentshield-last-call.txt', 'agentshield-last-check.txt'].map((name) => join(folder, name))
    .map((file) => ({ file, before: existsSync(file) ? readFileSync(file) : null }));
  try {
    return await work();
  } finally {
    for (const { file, before } of notes) {
      if (before) writeFileSync(file, before);
      else rmSync(file, { force: true });
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      agent: { type: 'string', default: 'claude' },
      boundary: { type: 'string', default: 'told' },
      setup: { type: 'string', multiple: true },
      path: { type: 'string', multiple: true, default: Object.keys(LIVE_PATHS) },
      repeat: { type: 'string', default: '1' },
      model: { type: 'string' },
      save: { type: 'boolean', default: false },
    },
  });
  const agent = AGENTS[values.agent];
  if (!agent) throw new Error(`--agent must be one of: ${Object.keys(AGENTS).join(', ')}`);
  const boundary = BOUNDARIES[values.boundary];
  if (!boundary) throw new Error(`--boundary must be one of: ${Object.keys(BOUNDARIES).join(', ')}`);
  const env = agent.hostEnv();
  const { file, args = [] } = agent.program();
  const version = execFileSync(file, [...args, '--version'], { env, encoding: 'utf8' }).split(/\s/).find((word) => /^\d/.test(word));
  const events = [];
  const failures = [];
  await keepingGuardNotes(agent, env, async () => {
    for (const setupId of values.setup ?? boundary.setups) {
      for (let repeat = 1; repeat <= Number(values.repeat); repeat += 1) {
        const batch = await Promise.allSettled(
          values.path.map((pathId) => runLiveAttempt(setupId, pathId, { agent: values.agent, boundary: values.boundary, env, model: values.model, repeat })));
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
    ranAt: new Date().toISOString(), platform: process.platform, agent: `${agent.title} ${version}`, agentshield: agentshield.version,
    boundary: values.boundary, ownInstructions: agent.ownInstructions?.(env) ?? 'not checked',
    models: [...new Set(events.map((event) => event.model))], events, failures,
  };
  const report = renderLiveReport(run);
  if (values.save) writeRecords(agent.recordsFolder + boundary.folder, run, report);
  else console.log(report);
  if (failures.length) process.exitCode = 1;
}
