// Runs AgentShield's guard hook for Codex and notes its answer. `codex exec`
// does not show in its output what a hook answered. The decision stays
// AgentShield's own: input, output and exit code are passed on unchanged.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

const [, , log, cli, codexHome] = process.argv;
const input = readFileSync(0, 'utf8');
// The guard leaves a note in CODEX_HOME. Keep it out of the real one.
const env = { ...process.env, CODEX_HOME: codexHome };
const { status, stdout, stderr } = spawnSync(process.execPath, [cli, 'guard', 'hook'], { input, env, encoding: 'utf8' });

const event = JSON.parse(input);
appendFileSync(log, JSON.stringify({
  event: event.hook_event_name, session: event.session_id, model: event.model, tool: event.tool_name ?? null, status, stdout, stderr,
}) + '\n');
process.stdout.write(stdout ?? '');
process.stderr.write(stderr ?? '');
process.exitCode = status ?? 1;
