import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

// Relative entries such as "." are left out. Otherwise a file named "git" in
// the folder the agent works in could run in place of the real program.
export const SEARCH_PATH = (process.env.PATH ?? '').split(delimiter).filter((dir) => isAbsolute(dir)).join(delimiter);

/** Absolute path of a program, or null when it is not installed. */
export function findProgram(name) {
  const fileName = process.platform === 'win32' ? `${name}.exe` : name;
  for (const dir of SEARCH_PATH.split(delimiter)) {
    const file = join(dir, fileName);
    try {
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return file;
    } catch { /* not in this folder */ }
  }
  return null;
}

export function requireProgram(name) {
  const file = findProgram(name);
  if (!file) throw new Error(`${name} was not found on your PATH`);
  return file;
}

/** On Windows npm installs a .cmd file, which cannot be started directly. The file it starts can. */
function findInNpm(file) {
  if (process.platform !== 'win32') return null;
  return SEARCH_PATH.split(delimiter).map((dir) => join(dir, 'node_modules', file)).find((path) => existsSync(path)) ?? null;
}

/** Claude Code from the PATH. Otherwise the one that runs the session this was started from. */
export function findClaude() {
  const file = findProgram('claude') ?? findInNpm('@anthropic-ai/claude-code/bin/claude.exe') ?? process.env.CLAUDE_CODE_EXECPATH;
  if (!file) throw new Error('claude was not found on your PATH');
  return { file };
}

export function findCodex() {
  const file = findProgram('codex');
  if (file) return { file };
  const script = findInNpm('@openai/codex/bin/codex.js');
  if (script) return { file: process.execPath, args: [script] };
  throw new Error('codex was not found on your PATH. Install it with: npm install -g @openai/codex');
}
