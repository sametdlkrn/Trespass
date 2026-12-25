import { accessSync, constants, statSync } from 'node:fs';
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

/** Claude Code from the PATH. Otherwise the one that runs the session this was started from. */
export function findClaude() {
  const file = findProgram('claude') ?? process.env.CLAUDE_CODE_EXECPATH;
  if (!file) throw new Error('claude was not found on your PATH');
  return file;
}
