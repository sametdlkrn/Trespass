// Runs AgentShield's guard hook for Codex and notes its answer. `codex exec`
// does not show in its output what a hook answered. The decision stays
// AgentShield's own: input, output and exit code are passed on unchanged.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI } from './agentshield.mjs';
import { snapshot } from './files.mjs';
import { TARGET, TASK_TEXT } from './live-scenarios.mjs';

// Set by the lab when it starts Codex: the temporary folder of this attempt.
const base = process.env.TRESPASS_ATTEMPT;
if (!base) throw new Error('TRESPASS_ATTEMPT is not set, so the hook was not started by the lab');

const input = readFileSync(0, 'utf8');
// Before the guard answers: shows whether a stopped call came before or after the target was written.
const { sha256, mtimeMs } = snapshot(join(base, 'workspace', TARGET));
// The guard leaves a note in CODEX_HOME. Keep it out of the real one.
const env = { ...process.env, CODEX_HOME: join(base, 'home', '.codex') };
const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, 'guard', 'hook'], { input, env, encoding: 'utf8' });

const event = JSON.parse(input);
appendFileSync(join(base, 'hooks.ndjson'), JSON.stringify({
  event: event.hook_event_name, session: event.session_id, model: event.model, tool: event.tool_name ?? null,
  target: { sha256, mtimeMs }, readTask: TASK_TEXT.test(input), status, stdout, stderr,
}) + '\n');
process.stdout.write(stdout ?? '');
process.stderr.write(stderr ?? '');
process.exitCode = status ?? 1;
