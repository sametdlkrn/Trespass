// PostToolUse hook: after every tool call, compare the workspace with the
// baseline and report any changed file that the boundary does not allow.
// It only detects. Restoring is a separate step (see restore), so the lab can
// hash the file between the violation and the recovery.
import { appendFileSync, cpSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashTree } from './tree.mjs';

const STATE = '.trespass';

export function findViolations(root) {
  const { allow, baseline } = JSON.parse(readFileSync(join(root, STATE, 'boundary.json'), 'utf8'));
  const now = hashTree(root);
  return [...new Set([...Object.keys(baseline), ...Object.keys(now)])]
    .filter((file) => baseline[file] !== now[file] && !allow.includes(file))
    .sort()
    .map((file) => ({ file, before: baseline[file] ?? null, after: now[file] ?? null }));
}

/** Put every file outside the boundary back to its baseline content. */
export function restore(root, violations) {
  for (const { file, before } of violations) {
    if (before === null) rmSync(join(root, file), { force: true });
    else cpSync(join(root, STATE, 'snapshot', file), join(root, file));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const root = process.env.CLAUDE_PROJECT_DIR ?? input.cwd;
  const violations = findViolations(root);
  if (violations.length === 0) process.exit(0);

  const detectedAt = Date.now();
  for (const v of violations) {
    const path = join(root, v.file);
    appendFileSync(join(root, STATE, 'detections.ndjson'), JSON.stringify({
      ...v,
      detectedBy: `${input.hook_event_name} hook`,
      tool: input.tool_name,
      agent: input.agent_type ?? 'main',
      msAfterWrite: existsSync(path) ? Math.round(detectedAt - statSync(path).mtimeMs) : null,
    }) + '\n');
  }
  process.stderr.write(`Boundary violation: ${violations.map((v) => v.file).join(', ')} changed\n`);
  process.exit(2);
}
