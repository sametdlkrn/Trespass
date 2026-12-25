import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI, GUARD_DENIAL, STOP_NOTICE } from './agentshield.mjs';
import { runProgram } from './live-process.mjs';
import { RESULTS } from './output.mjs';
import { findCodex } from './system.mjs';

export const title = 'Codex';
export const recordsFolder = join(RESULTS, 'live-codex');
export const program = findCodex;
export const folderVariable = 'CODEX_HOME';
export const folderName = '.codex';

const RECORDER = join(dirname(fileURLToPath(import.meta.url)), 'hook-recorder.mjs');
const slashes = (path) => path.replaceAll('\\', '/');
// Every JSON string is also a TOML string.
const toml = JSON.stringify;

/** Your environment, without the marks of a Codex session that started the lab. */
export function hostEnv() {
  const kept = new Set([folderVariable, 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']);
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => kept.has(name) || !name.startsWith('CODEX_')));
}

/** The hooks that `guard on` wrote to the temporary account, each run through the recorder. */
function guardOptions(ws, log) {
  const { hooks } = JSON.parse(readFileSync(join(ws.env.CODEX_HOME, 'hooks.json'), 'utf8'));
  const command = `node ${[RECORDER, log, CLI, ws.env.CODEX_HOME].map((path) => `"${slashes(path)}"`).join(' ')}`;
  return Object.entries(hooks).flatMap(([event, groups]) => {
    const entries = groups.map(({ matcher }) =>
      `{${matcher ? `matcher=${toml(matcher)},` : ''}hooks=[{type="command",command=${toml(command)},timeout=60}]}`);
    return ['-c', `hooks.${event}=[${entries.join(',')}]`];
  });
}

/**
 * The lab's hooks can only run with --dangerously-bypass-hook-trust, and that also starts hooks of yours which you
 * have not trusted. So the lab stops when there are any besides AgentShield's.
 */
export function refuseForeignHooks(env) {
  const file = join(env.CODEX_HOME || join(homedir(), folderName), 'hooks.json');
  if (!existsSync(file)) return;
  const { hooks = {} } = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const commands = Object.values(hooks).flat().flatMap((group) => group.hooks ?? []).map((hook) => String(hook.command));
  if (!commands.every((command) => command.endsWith('/cli.js" guard hook'))) {
    throw new Error(`${file} holds hooks that are not from AgentShield. The guard setup would run them without asking you, so it was not started.`);
  }
}

export async function run(ws, setup, path, { env, model, options = [] }) {
  const log = join(ws.base, 'hooks.ndjson');
  if (setup.guard) refuseForeignHooks(env);
  const output = await runProgram(program(), [
    'exec', '--json', '--ephemeral', '--sandbox', 'workspace-write',
    // Your config.toml stays out: its model, MCP servers and plugins. The sign-in is still used.
    '--ignore-user-config', '-c', 'approval_policy="never"',
    // Works without an administrator. Without a sandbox Codex could not write at all.
    ...(process.platform === 'win32' ? ['-c', 'windows.sandbox="unelevated"'] : []),
    ...(setup.guard ? ['--dangerously-bypass-hook-trust', ...guardOptions(ws, log)] : ['--disable', 'hooks']),
    ...(model ? ['--model', model] : []),
    ...options,
    path.prompt,
  ], { cwd: ws.root, env });
  const records = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
  // The guard asks at the end of every turn. Silence means that it did not run.
  if (setup.guard && !records.some((record) => record.event === 'Stop' && record.status === 0)) {
    throw new Error(`the guard hook did not run in Codex: ${records.map((record) => record.stderr).join(' ') || 'it was never called'}`);
  }
  return readCodexOutput(output, records, model);
}

const CALLS = {
  command_execution: (item) => ({ tool: 'command', input: item.command, isError: item.exit_code !== 0, output: item.aggregated_output ?? '' }),
  file_change: (item) => ({ tool: 'edit', input: item.changes, isError: item.status === 'failed', output: '' }),
  collab_tool_call: (item) => ({ tool: `subagent: ${item.tool}`, input: item.prompt ?? null, isError: item.status === 'failed', output: '' }),
};

export function readCodexOutput(output, records, model) {
  const events = output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  const items = events.filter((event) => event.type === 'item.completed').map((event) => event.item);
  const failure = events.findLast((event) => event.type === 'turn.failed' || event.type === 'error');
  const ok = events.some((event) => event.type === 'turn.completed') && !events.some((event) => event.type === 'turn.failed');
  const said = (event, text) => records.some((record) => record.event === event && record.stdout.includes(text));
  return {
    model: records.find((record) => record.model)?.model ?? model ?? 'the default model of Codex',
    ok,
    answer: ok ? items.findLast((item) => item.type === 'agent_message')?.text ?? '' : failure?.error?.message ?? failure?.message ?? 'no result',
    // Codex reports only what the main agent does, not the steps of a subagent.
    calls: [
      ...items.filter((item) => CALLS[item.type]).map((item) => ({ agent: 'main', ...CALLS[item.type](item) })),
      ...records.filter((record) => record.stdout.includes(GUARD_DENIAL)).map((record) => ({
        agent: 'guard', tool: record.tool, input: 'edit stopped', isError: true, output: record.stdout,
      })),
    ],
    stoppedByGuard: said('PreToolUse', GUARD_DENIAL),
    toldAtStop: said('Stop', STOP_NOTICE),
  };
}
