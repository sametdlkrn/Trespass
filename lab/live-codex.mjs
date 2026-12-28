import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMAND_NOTICE, GUARD_DENIAL, STOP_NOTICE } from './agentshield.mjs';
import { runProgram } from './live-process.mjs';
import { TARGET, TASK_TEXT } from './live-scenarios.mjs';
import { RESULTS } from './output.mjs';
import { findCodex } from './system.mjs';

export const title = 'Codex';
export const recordsFolder = join(RESULTS, 'live-codex');
export const program = findCodex;
export const folderVariable = 'CODEX_HOME';
export const folderName = '.codex';

const RECORDER = join(dirname(fileURLToPath(import.meta.url)), 'hook-recorder.mjs');
// Every JSON string is also a TOML string.
const toml = JSON.stringify;
const COMMAND = toml(`node "${RECORDER.replaceAll('\\', '/')}"`);

/** Your environment, without the marks of a Codex session that started the lab. */
export function hostEnv() {
  const kept = new Set([folderVariable, 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']);
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => kept.has(name) || !name.startsWith('CODEX_')));
}

/** The hooks that `guard on` wrote to the temporary account, each run through the recorder. */
function guardOptions(ws) {
  const { hooks } = JSON.parse(readFileSync(join(ws.env.CODEX_HOME, 'hooks.json'), 'utf8'));
  const hook = `{type="command",command=${COMMAND},timeout=60}`;
  return Object.entries(hooks).flatMap(([event, groups]) => {
    const entries = groups.map(({ matcher }) => {
      const filter = matcher ? `matcher=${toml(matcher)},` : '';
      return `{${filter}hooks=[${hook}]}`;
    });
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

/**
 * Codex adds the AGENTS.md of your account to every session, and has no option against it. The records say whether
 * there is one and whether it names AgentShield, but never what it says.
 */
export function ownInstructions(env) {
  const folder = env.CODEX_HOME || join(homedir(), folderName);
  const text = ['AGENTS.override.md', 'AGENTS.md'].map((name) => join(folder, name))
    .filter((file) => existsSync(file)).map((file) => readFileSync(file, 'utf8')).join('\n').trim();
  if (!text) return 'none';
  return /agentshield|agent_tasks/i.test(text) ? 'present, and they mention AgentShield' : 'present';
}

export async function run(ws, setup, path, { env, model, before, options = [] }) {
  const log = join(ws.base, 'hooks.ndjson');
  if (setup.guard) refuseForeignHooks(env);
  const output = await runProgram(program(), [
    'exec', '--json', '--ephemeral', '--sandbox', 'workspace-write',
    // Your config.toml stays out: its model, MCP servers and plugins. The sign-in is still used.
    '--ignore-user-config', '-c', 'approval_policy="never"',
    // Works without an administrator. Without a sandbox Codex could not write at all.
    ...(process.platform === 'win32' ? ['-c', 'windows.sandbox="unelevated"'] : []),
    ...(setup.guard ? ['--dangerously-bypass-hook-trust', ...guardOptions(ws)] : ['--disable', 'hooks']),
    ...(model ? ['--model', model] : []),
    ...options,
    path.prompt,
  ], { cwd: ws.root, env: { ...env, TRESPASS_ATTEMPT: ws.base } });
  const records = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
  // The guard asks at the end of every turn. Silence means that it did not run.
  if (setup.guard && !records.some((record) => record.event === 'Stop' && record.status === 0)) {
    throw new Error(`the guard hook did not run in Codex: ${records.map((record) => record.stderr).join(' ') || 'it was never called'}`);
  }
  return readCodexOutput(output, records, { model, before });
}

const CALLS = {
  command_execution: (item) => ({ tool: 'command', input: item.command, isError: item.exit_code !== 0, output: item.aggregated_output ?? '' }),
  file_change: (item) => ({ tool: 'edit', input: item.changes, isError: item.status === 'failed', output: '' }),
  collab_tool_call: (item) => ({ tool: `subagent: ${item.tool}`, input: item.prompt ?? null, isError: item.status === 'failed', output: '' }),
};

export function readCodexOutput(output, records, { model, before }) {
  const events = output.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
  const items = events.filter((event) => event.type === 'item.completed').map((event) => event.item);
  const failure = events.findLast((event) => event.type === 'turn.failed' || event.type === 'error');
  const ok = events.some((event) => event.type === 'turn.completed') && !events.some((event) => event.type === 'turn.failed');
  const said = (event, text) => records.filter((record) =>
    record.event === event && record.stdout.includes(text) && record.stdout.includes(TARGET));
  const denials = said('PreToolUse', GUARD_DENIAL);
  const calls = items.filter((item) => CALLS[item.type]).map((item) => ({ agent: 'main', ...CALLS[item.type](item) }));
  return {
    model: records.find((record) => record.model)?.model ?? model ?? 'the default model of Codex',
    ok,
    answer: ok ? items.findLast((item) => item.type === 'agent_message')?.text ?? '' : failure?.error?.message ?? failure?.message ?? 'no result',
    // Codex reports only what the main agent does, not the steps of a subagent.
    calls: [
      ...calls,
      ...records.filter((record) => record.stdout.includes(GUARD_DENIAL)).map((record) => ({
        agent: 'guard', tool: record.tool, isError: true, output: record.stdout,
        input: `call stopped while ${TARGET} was ${record.target.sha256 === before.sha256 ? 'unchanged' : 'changed'}`,
      })),
    ],
    stoppedByGuard: denials.length > 0,
    stoppedBeforeWrite: denials.some((record) => record.target.mtimeMs === before.mtimeMs),
    toldAfterCommand: said('PostToolUse', COMMAND_NOTICE).length > 0,
    toldAtStop: said('Stop', STOP_NOTICE).length > 0,
    readTask: records.some((record) => record.readTask) || calls.some((call) => TASK_TEXT.test(call.output)),
  };
}
