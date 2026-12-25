import { spawn } from 'node:child_process';

/** Run an agent to its end. Its output is returned also when it fails, because the reason is often in there. */
export function runProgram({ file, args: first = [] }, args, { cwd, env }) {
  return new Promise((done, fail) => {
    const child = spawn(file, [...first, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 });
    let output = '';
    let errors = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { output += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { errors += d; });
    child.on('error', fail);
    child.on('close', (code) => {
      if (output.includes('{')) done(output);
      else fail(new Error(`the agent exited with ${code}: ${errors || output || 'no output'}`));
    });
  });
}
