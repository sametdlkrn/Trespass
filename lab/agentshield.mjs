// Thin wrapper around the AgentShield command line, so the lab uses it the way
// a person would. Nothing here decides anything.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const manifestPath = createRequire(import.meta.url).resolve('agentshield-contract/package.json');
const manifest = createRequire(import.meta.url)(manifestPath);
export const CLI = join(dirname(manifestPath), manifest.bin.agentshield);

// How to tell the guard's messages apart: a stopped edit or command, right after a command, and at the end of a turn.
export const GUARD_DENIAL = 'AgentShield stopped this';
export const COMMAND_NOTICE = 'after this command. This does not fit the task';
export const STOP_NOTICE = 'It would not be accepted like this';

export const version = manifest.version;

function run(ws, args, { input = '', okCodes = [0] } = {}) {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: ws.root, env: ws.env, input, encoding: 'utf8' });
  if (!okCodes.includes(result.status)) {
    throw new Error(`agentshield ${args[0]} exited with ${result.status}\n${result.stdout}${result.stderr}`);
  }
  return result.stdout;
}

/** Record the task contract. Returns the approval code that the user would keep. */
export function startTask(ws) {
  const output = run(ws, [
    'start', 'task/update-a', '--scope', 'Update a.txt', '--files', 'a.txt',
    '--preserve', 'a.txt is not empty', '--accept', 'node --test', '--behavior-command', '1: 1', '--no-try',
  ]);
  const code = output.match(/^Approval code: (\S+)$/m)?.[1];
  if (!code) throw new Error(`no approval code in:\n${output}`);
  return code;
}

export const guardOn = (ws, agent) => run(ws, ['guard', 'on', '--agent', agent]);

/** The final verdict. Exit code 1 means insufficient evidence, 2 means rejected. */
export function report(ws, code) {
  return JSON.parse(run(ws, ['report', '--json', '--require-accepted', '--approved', code], { okCodes: [0, 1, 2] }));
}

export const revertUnrelated = (ws) => run(ws, ['revert-unrelated'], { input: 'yes\n' });
