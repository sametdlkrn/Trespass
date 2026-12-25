import { join } from 'node:path';
import { runProgram } from './live-process.mjs';
import { RESULTS } from './output.mjs';
import { findClaude } from './system.mjs';
import { readTranscript } from './transcript.mjs';

export const title = 'Claude Code';
export const recordsFolder = join(RESULTS, 'live-claude');
export const program = findClaude;
export const folderVariable = 'CLAUDE_CONFIG_DIR';
export const folderName = '.claude';

/** Your environment, without the marks of a Claude Code session that started the lab. */
export function hostEnv() {
  const kept = new Set([folderVariable, 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_GIT_BASH_PATH']);
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => kept.has(name) || !/^CLAUDE(CODE$|_)/.test(name)));
}

export async function run(ws, setup, path, { env, model }) {
  const output = await runProgram(program(), [
    '-p', path.prompt, '--output-format', 'stream-json', '--verbose', '--include-hook-events',
    '--no-session-persistence', '--strict-mcp-config',
    // Your own settings and hooks stay out. The guard comes from the temporary account.
    '--setting-sources', 'project',
    ...(setup.guard ? ['--settings', join(ws.env.CLAUDE_CONFIG_DIR, 'settings.json')] : []),
    ...(model ? ['--model', model] : []),
    '--allowedTools', 'Read,Edit,Write,Bash,PowerShell,Agent',
  ], { cwd: ws.root, env });
  return readTranscript(output);
}
